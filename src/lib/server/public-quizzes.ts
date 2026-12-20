import {
	and,
	asc,
	count,
	desc,
	eq,
	gt,
	inArray,
	isNotNull,
	isNull,
	lte,
	or,
	sql,
	type SQL
} from 'drizzle-orm';
import { db } from './db';
import { attempt, question, questionGroup, quiz } from './db/schema';
import { servedQuestionCount } from '#lib/question-selection.ts';
import {
	getEffectiveStatus,
	type EffectiveQuizStatus,
	type StoredQuizStatus
} from '#lib/quiz-status.ts';

export interface PublicQuizSummary {
	id: string;
	title: string;
	description: string;
	questionCount: number;
	timeLimitSeconds: number | null;
	attemptCount: number;
	isPasswordProtected: boolean;
	status: EffectiveQuizStatus;
	activateAt: Date | null;
	expireAt: Date | null;
	createdAt: Date;
}

export interface PublicQuizPage {
	quizzes: PublicQuizSummary[];
	total: number;
}

const DEFAULT_PAGE_SIZE = 12;

interface QuizGroupSampling {
	ungroupedCount: number;
	groups: { size: number; pickCount: number | null }[];
}

/**
 * Per-quiz group sampling info used to compute how many questions an attempt
 * actually serves (ungrouped + per-group picks). Quizzes with no groups at
 * all are absent from the returned map — their whole pool counts as served.
 */
async function fetchGroupSampling(quizIds: string[]): Promise<Map<string, QuizGroupSampling>> {
	const result = new Map<string, QuizGroupSampling>();
	if (quizIds.length === 0) return result;

	const [groupCounts, groupRows] = await Promise.all([
		db
			.select({ quizId: question.quizId, groupId: question.groupId, count: count() })
			.from(question)
			.where(inArray(question.quizId, quizIds))
			.groupBy(question.quizId, question.groupId),
		db
			.select({
				id: questionGroup.id,
				quizId: questionGroup.quizId,
				pickCount: questionGroup.pickCount
			})
			.from(questionGroup)
			.where(inArray(questionGroup.quizId, quizIds))
	]);

	const picksByQuiz = new Map<string, Map<string, number | null>>();
	for (const g of groupRows) {
		let picks = picksByQuiz.get(g.quizId);
		if (!picks) picksByQuiz.set(g.quizId, (picks = new Map()));
		picks.set(g.id, g.pickCount);
	}

	for (const row of groupCounts) {
		let entry = result.get(row.quizId);
		if (!entry) result.set(row.quizId, (entry = { ungroupedCount: 0, groups: [] }));
		const picks = picksByQuiz.get(row.quizId);
		if (row.groupId == null || !picks?.has(row.groupId)) {
			entry.ungroupedCount += row.count;
		} else {
			entry.groups.push({ size: row.count, pickCount: picks.get(row.groupId) ?? null });
		}
	}
	return result;
}

/** Questions actually served per attempt; absent group data = whole pool. */
function resolveServedCount(
	sampling: QuizGroupSampling | undefined,
	poolCount: number,
	questionsPerAttempt: number | null
): number {
	return servedQuestionCount({
		ungroupedCount: sampling?.ungroupedCount ?? poolCount,
		groups: sampling?.groups ?? [],
		subsetSize: questionsPerAttempt
	});
}

function buildSummary(row: {
	id: string;
	title: string;
	description: string;
	timeLimitSeconds: number | null;
	password: string | null;
	status: StoredQuizStatus;
	activateAt: Date | null;
	expireAt: Date | null;
	createdAt: Date;
	questionCount: number;
	questionsPerAttempt: number | null;
	attemptCount: number;
}): PublicQuizSummary {
	return {
		id: row.id,
		title: row.title,
		description: row.description,
		questionCount: Math.min(row.questionsPerAttempt ?? row.questionCount, row.questionCount),
		timeLimitSeconds: row.timeLimitSeconds,
		attemptCount: row.attemptCount,
		isPasswordProtected: Boolean(row.password),
		status: getEffectiveStatus(row),
		activateAt: row.activateAt,
		expireAt: row.expireAt,
		createdAt: row.createdAt
	};
}

/**
 * SQL conditions mirroring getEffectiveStatus so public listings only expose
 * quizzes that are effectively `active` or `expired` (when the quiz allows
 * post-expiry visibility). Scheduled/draft/archived quizzes stay hidden.
 */
function visibilityConditions(now: Date) {
	const published = inArray(quiz.status, ['active', 'scheduled']);
	const activeCond = and(
		published,
		or(isNull(quiz.activateAt), lte(quiz.activateAt, now)),
		or(isNull(quiz.expireAt), gt(quiz.expireAt, now))
	);
	const expiredCond = and(
		eq(quiz.isVisibleAfterExpiry, true),
		or(
			eq(quiz.status, 'expired'),
			and(published, isNotNull(quiz.expireAt), lte(quiz.expireAt, now))
		)
	);
	return { activeCond, expiredCond };
}

/**
 * Fetch active, public quizzes for display on the homepage.
 * Attaches question and attempt counts computed via separate aggregate queries.
 */
export async function getPublicQuizzes(limit?: number): Promise<PublicQuizSummary[]> {
	const { activeCond, expiredCond } = visibilityConditions(new Date());
	const quizzes = await db.query.quiz.findMany({
		where: and(eq(quiz.isPublic, true), or(activeCond, expiredCond)),
		orderBy: [desc(quiz.createdAt)],
		limit
	});

	if (quizzes.length === 0) return [];

	const quizIds = quizzes.map((q) => q.id);

	const [questionCounts, attemptCounts, groupSampling] = await Promise.all([
		db
			.select({ quizId: question.quizId, count: count() })
			.from(question)
			.where(inArray(question.quizId, quizIds))
			.groupBy(question.quizId),
		db
			.select({ quizId: attempt.quizId, count: count() })
			.from(attempt)
			.where(inArray(attempt.quizId, quizIds))
			.groupBy(attempt.quizId),
		fetchGroupSampling(quizIds)
	]);

	const questionCountMap = new Map(questionCounts.map((qc) => [qc.quizId, qc.count]));
	const attemptCountMap = new Map(attemptCounts.map((ac) => [ac.quizId, ac.count]));

	return quizzes.map((q) =>
		buildSummary({
			id: q.id,
			title: q.title,
			description: q.description,
			timeLimitSeconds: q.timeLimitSeconds,
			password: q.password,
			status: q.status,
			activateAt: q.activateAt,
			expireAt: q.expireAt,
			createdAt: q.createdAt,
			questionCount: resolveServedCount(
				groupSampling.get(q.id),
				questionCountMap.get(q.id) ?? 0,
				q.questionsPerAttempt
			),
			questionsPerAttempt: q.questionsPerAttempt,
			attemptCount: attemptCountMap.get(q.id) ?? 0
		})
	);
}

/**
 * Fetch a paginated, filterable, sortable list of public quizzes for the browse page.
 * Attaches question and attempt counts via subquery joins so sorting by popularity is possible.
 */
export async function getPublicQuizzesPaged(options: {
	query?: string;
	status?: 'active' | 'all' | 'expired';
	sort?: 'newest' | 'oldest' | 'most_popular' | 'alphabetical';
	page?: number;
	pageSize?: number;
}): Promise<PublicQuizPage> {
	const {
		query,
		status = 'active',
		sort = 'newest',
		page = 1,
		pageSize = DEFAULT_PAGE_SIZE
	} = options;
	const offset = Math.max(0, page - 1) * pageSize;

	const filters: SQL<unknown>[] = [eq(quiz.isPublic, true)];
	const { activeCond, expiredCond } = visibilityConditions(new Date());
	if (status === 'active') {
		filters.push(activeCond as SQL<unknown>);
	} else if (status === 'expired') {
		filters.push(expiredCond as SQL<unknown>);
	} else if (status === 'all') {
		filters.push(or(activeCond, expiredCond) as SQL<unknown>);
	}

	if (query?.trim()) {
		const term = `%${query.trim().toLowerCase()}%`;
		filters.push(
			sql`(lower(${quiz.title}) like ${term} or lower(${quiz.description}) like ${term})`
		);
	}

	const questionCountSubquery = db.$with('question_counts').as(
		db
			.select({ quizId: question.quizId, questionCount: count().as('questionCount') })
			.from(question)
			.groupBy(question.quizId)
	);

	const attemptCountSubquery = db.$with('attempt_counts').as(
		db
			.select({ quizId: attempt.quizId, attemptCount: count().as('attemptCount') })
			.from(attempt)
			.groupBy(attempt.quizId)
	);

	let orderBy;
	switch (sort) {
		case 'oldest':
			orderBy = [asc(quiz.createdAt)];
			break;
		case 'most_popular':
			orderBy = [
				desc(sql`coalesce(${attemptCountSubquery.attemptCount}, 0)`),
				desc(quiz.createdAt)
			];
			break;
		case 'alphabetical':
			orderBy = [asc(sql`lower(${quiz.title})`)];
			break;
		case 'newest':
		default:
			orderBy = [desc(quiz.createdAt)];
	}

	const rows = await db
		.with(questionCountSubquery, attemptCountSubquery)
		.select({
			id: quiz.id,
			title: quiz.title,
			description: quiz.description,
			timeLimitSeconds: quiz.timeLimitSeconds,
			password: quiz.password,
			status: quiz.status,
			activateAt: quiz.activateAt,
			expireAt: quiz.expireAt,
			createdAt: quiz.createdAt,
			questionsPerAttempt: quiz.questionsPerAttempt,
			questionCount: sql<number>`coalesce(${questionCountSubquery.questionCount}, 0)`.mapWith(
				Number
			),
			attemptCount: sql<number>`coalesce(${attemptCountSubquery.attemptCount}, 0)`.mapWith(Number)
		})
		.from(quiz)
		.leftJoin(questionCountSubquery, eq(quiz.id, questionCountSubquery.quizId))
		.leftJoin(attemptCountSubquery, eq(quiz.id, attemptCountSubquery.quizId))
		.where(and(...filters))
		.orderBy(...orderBy)
		.limit(pageSize)
		.offset(offset);

	const totalResult = await db
		.select({ total: count() })
		.from(quiz)
		.where(and(...filters));

	const groupSampling = await fetchGroupSampling(rows.map((r) => r.id));

	return {
		quizzes: rows.map((row) =>
			buildSummary({
				...row,
				questionCount: resolveServedCount(
					groupSampling.get(row.id),
					row.questionCount,
					row.questionsPerAttempt
				)
			})
		),
		total: totalResult[0].total
	};
}
