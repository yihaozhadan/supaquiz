/**
 * Pure helpers for deciding which questions a participant is served and in
 * what order. Kept free of DB/IO concerns so it can be unit tested.
 */

/** Fisher-Yates shuffle; returns a new array, leaving the input untouched. */
export function shuffleArray<T>(items: readonly T[]): T[] {
	const result = [...items];
	for (let i = result.length - 1; i > 0; i--) {
		const j = Math.floor(Math.random() * (i + 1));
		[result[i], result[j]] = [result[j], result[i]];
	}
	return result;
}

/** A question in the pool. `groupId` is null/undefined for ungrouped questions. */
export interface AttemptQuestion {
	id: string;
	groupId?: string | null;
	/**
	 * Set on sub-questions of a composite: the id of the parent `composite`
	 * question carrying the shared context. Children always serve together
	 * with their composite, which counts as a single unit for sampling,
	 * shuffling, and the per-attempt subset cap.
	 */
	parentId?: string | null;
	/** Question type; only `composite` parents get special handling. */
	type?: string;
}

/** Per-group sampling configuration. */
export interface QuestionGroupSampling {
	id: string;
	/**
	 * Random questions served from this group per attempt. Null/undefined or
	 * values >= the group size serve every question in the group.
	 */
	pickCount?: number | null;
}

export interface QuestionOrderOptions {
	/** Randomize the order of the served questions. */
	shuffle: boolean;
	/**
	 * When set and smaller than the served pool, a random subset of this many
	 * questions is served each attempt. Applied after per-group sampling, so
	 * it caps the combined pool of ungrouped questions and group samples.
	 * A composite question counts as one item. Null/undefined or values >=
	 * the pool size serve every question.
	 */
	subsetSize?: number | null;
	/**
	 * Per-group sampling. Each listed group contributes `pickCount` random
	 * questions (or all of them when unset). Ungrouped questions — and
	 * questions pointing at a group not listed here — are always served.
	 */
	groups?: readonly QuestionGroupSampling[];
}

/**
 * A composite question and its sub-questions, treated as one atomic unit
 * for sampling and ordering. `members` holds the served question ids in
 * display order: for a composite these are its sub-question ids (the parent
 * context row itself is not answerable and is never served); for a regular
 * question it is just the question's own id.
 */
interface QuestionUnit {
	/** Id of the unit's anchor: the composite parent id, or the question id. */
	id: string;
	groupId: string | null;
	members: string[];
}

/**
 * Group the pool into serving units. Sub-questions (parentId pointing at a
 * composite question in the pool) are folded into their parent's unit and
 * never form units of their own; composite parents with no sub-questions
 * serve nothing and are dropped. Orphaned sub-questions whose parent is
 * missing or not a composite fall back to standalone units.
 */
function buildUnits(questions: readonly AttemptQuestion[]): QuestionUnit[] {
	const byId = new Map(questions.map((q) => [q.id, q]));
	const childrenByParent = new Map<string, AttemptQuestion[]>();
	const roots: AttemptQuestion[] = [];

	for (const q of questions) {
		const parent = q.parentId != null ? byId.get(q.parentId) : undefined;
		if (parent && parent.parentId == null && parent.type === 'composite') {
			const list = childrenByParent.get(parent.id) ?? [];
			list.push(q);
			childrenByParent.set(parent.id, list);
		} else {
			roots.push(q);
		}
	}

	const units: QuestionUnit[] = [];
	for (const root of roots) {
		if (root.type === 'composite') {
			const children = childrenByParent.get(root.id) ?? [];
			if (children.length === 0) continue;
			units.push({
				id: root.id,
				groupId: root.groupId ?? null,
				members: children.map((c) => c.id)
			});
		} else {
			units.push({ id: root.id, groupId: root.groupId ?? null, members: [root.id] });
		}
	}
	return units;
}

/**
 * Apply group sampling, the global subset cap, and shuffling to the unit
 * pool, returning the selected units in serving order.
 */
function selectUnits(
	units: readonly QuestionUnit[],
	options: QuestionOrderOptions
): QuestionUnit[] {
	let selected = [...units];

	const groups = options.groups ?? [];
	if (groups.length > 0) {
		const groupById = new Map(groups.map((g) => [g.id, g]));
		const included = new Set<string>();

		// Ungrouped units (or ones pointing at an unknown group) always serve.
		for (const unit of units) {
			if (unit.groupId == null || !groupById.has(unit.groupId)) included.add(unit.id);
		}

		for (const group of groups) {
			const memberUnits = units.filter((u) => u.groupId === group.id);
			const pick = group.pickCount;
			if (pick != null && pick > 0 && pick < memberUnits.length) {
				for (const unit of shuffleArray(memberUnits).slice(0, pick)) included.add(unit.id);
			} else {
				for (const unit of memberUnits) included.add(unit.id);
			}
		}

		selected = units.filter((u) => included.has(u.id));
	}

	const subset = options.subsetSize;
	if (subset != null && subset > 0 && subset < selected.length) {
		const sampled = new Set(
			shuffleArray(selected)
				.slice(0, subset)
				.map((u) => u.id)
		);
		selected = selected.filter((u) => sampled.has(u.id));
	}
	if (options.shuffle) {
		selected = shuffleArray(selected);
	}
	return selected;
}

/**
 * Build the ordered list of question ids for one attempt.
 * Sampling is always uniform-random; the order of the served questions
 * follows the pool order unless `shuffle` is enabled. Composite questions
 * are atomic: either all of their sub-questions are served (contiguously,
 * in configured order, right where the composite sits) or none are. The
 * returned ids are the answerable questions only — composite parent rows
 * carry context, not answers, and are never included.
 */
export function selectQuestionOrder(
	questions: readonly AttemptQuestion[],
	options: QuestionOrderOptions
): string[] {
	return selectUnits(buildUnits(questions), options).flatMap((unit) => unit.members);
}

/**
 * How many serving units an attempt produces, computed without expanding
 * them. Mirrors {@link selectQuestionOrder}: a composite counts as one
 * unit regardless of how many sub-questions it has.
 */
export function servedUnitCount(
	questions: readonly AttemptQuestion[],
	options: QuestionOrderOptions
): number {
	return selectUnits(buildUnits(questions), options).length;
}

/**
 * Group metadata used to render sections on the take page.
 */
export interface SectionGroup {
	id: string;
	name: string;
	description: string | null;
	pinDescription: boolean;
}

/**
 * One renderable block on the take page: either a single question or a
 * composite (shared context plus its sub-questions). `id` is the question
 * id for singles and the composite parent's id for composites; `groupId`
 * is the group the block belongs to (a composite takes its parent's).
 */
export interface QuestionBlock<Q, C = unknown> {
	id: string;
	groupId: string | null;
	/** The composite context row; null for single questions. */
	context: C | null;
	/** Sub-questions of a composite, or the single question itself. */
	questions: Q[];
	isComposite: boolean;
}

/**
 * Group an ordered list of served questions into take-page blocks. The
 * input must be in serving order (composite sub-questions contiguous).
 * `contexts` maps composite parent id -> context payload; sub-questions
 * whose context is missing degrade to single-question blocks.
 */
export function buildCompositeBlocks<
	Q extends { id: string; parentId?: string | null; groupId?: string | null },
	C extends { id: string; groupId?: string | null }
>(questions: readonly Q[], contexts: ReadonlyMap<string, C> | readonly C[]): QuestionBlock<Q, C>[] {
	const contextById: ReadonlyMap<string, C> =
		contexts instanceof Map
			? contexts
			: new Map((contexts as readonly C[]).map((c) => [c.id, c] as const));
	const childrenByParent = new Map<string, Q[]>();
	for (const q of questions) {
		if (q.parentId != null && contextById.has(q.parentId)) {
			const list = childrenByParent.get(q.parentId) ?? [];
			list.push(q);
			childrenByParent.set(q.parentId, list);
		}
	}

	const emitted = new Set<string>();
	const blocks: QuestionBlock<Q, C>[] = [];
	for (const q of questions) {
		const parentId = q.parentId ?? null;
		const context = parentId != null ? contextById.get(parentId) : undefined;
		if (context) {
			if (emitted.has(context.id)) continue;
			emitted.add(context.id);
			blocks.push({
				id: context.id,
				groupId: context.groupId ?? null,
				context,
				questions: childrenByParent.get(context.id) ?? [],
				isComposite: true
			});
		} else {
			blocks.push({
				id: q.id,
				groupId: q.groupId ?? null,
				context: null,
				questions: [q],
				isComposite: false
			});
		}
	}
	return blocks;
}

/**
 * One section of the one-page take view: a group (null = ungrouped questions,
 * rendered without a header) and its served questions, numbered in display
 * order.
 */
export interface QuestionSection<T> {
	group: SectionGroup | null;
	questions: (T & { number: number })[];
}

/**
 * Group served questions into take-page sections so each group's questions
 * appear together on the one-page view: ungrouped questions first, then each
 * group in the given order. The served order inside a section is preserved.
 * Returns null when no served question belongs to a known group, so the
 * caller can fall back to the flat list.
 */
export function buildQuestionSections<
	T extends { id: string; groupId?: string | null },
	G extends SectionGroup
>(questions: readonly T[], groups: readonly G[]): QuestionSection<T>[] | null {
	const groupById = new Map(groups.map((g) => [g.id, g]));
	const hasGrouped = questions.some((q) => q.groupId != null && groupById.has(q.groupId));
	if (!hasGrouped) return null;

	const sections: QuestionSection<T>[] = [];
	let number = 0;

	const ungrouped = questions.filter((q) => q.groupId == null || !groupById.has(q.groupId));
	if (ungrouped.length > 0) {
		sections.push({
			group: null,
			questions: ungrouped.map((q) => ({ ...q, number: ++number }))
		});
	}

	for (const g of groups) {
		const members = questions.filter((q) => q.groupId === g.id);
		if (members.length === 0) continue;
		sections.push({
			group: {
				id: g.id,
				name: g.name,
				description: g.description,
				pinDescription: g.pinDescription
			},
			questions: members.map((q) => ({ ...q, number: ++number }))
		});
	}

	return sections;
}

/**
 * How many questions an attempt serves, computed from aggregate counts only
 * (no id list needed). Mirrors the sampling rules of selectQuestionOrder:
 * ungrouped questions always serve, each group contributes min(pick, size),
 * and the global subset caps the combined pool. Counts are in serving
 * units — a composite question counts as one regardless of its
 * sub-question count.
 */
export function servedQuestionCount(params: {
	/** Ungrouped questions, plus any pointing at groups not listed below. */
	ungroupedCount: number;
	groups: readonly { size: number; pickCount?: number | null }[];
	subsetSize?: number | null;
}): number {
	let served = params.ungroupedCount;
	for (const group of params.groups) {
		const pick = group.pickCount;
		served += pick != null && pick > 0 && pick < group.size ? pick : group.size;
	}
	const cap = params.subsetSize;
	if (cap != null && cap > 0 && cap < served) return cap;
	return served;
}
