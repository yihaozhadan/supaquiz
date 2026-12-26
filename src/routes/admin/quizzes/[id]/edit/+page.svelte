<script lang="ts">
	import { flushSync } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { type SubmitFunction } from '$app/forms';
	import { enhanceAttachment } from '#lib/enhance-attachment.ts';
	import { refreshAll } from '$app/navigation';
	import { beforeNavigate } from '$app/navigation';
	import { page } from '$app/state';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as Tabs from '#lib/components/ui/tabs/index.ts';
	import {
		Card,
		CardHeader,
		CardTitle,
		CardContent,
		CardDescription
	} from '#lib/components/ui/card/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Separator } from '#lib/components/ui/separator/index.ts';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.ts';
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import EmptyState from '#lib/components/admin/EmptyState.svelte';
	import QuestionEditorSheet from '#lib/components/admin/QuestionEditorSheet.svelte';
	import { toasts } from '#lib/components/admin/toast.ts';
	import { getEffectiveStatus, validateSchedule, QUIZ_STATUS_LABELS } from '#lib/quiz-status.ts';
	import { MAX_QUESTIONS_PER_QUIZ, MAX_QUESTION_GROUPS_PER_QUIZ } from '#lib/constants.ts';
	import {
		ArrowLeft,
		Plus,
		Trash2,
		ChevronUp,
		ChevronDown,
		Save,
		X,
		Rocket,
		AlertTriangle,
		ListChecks,
		Settings,
		FileInput,
		GripVertical,
		Pencil,
		Eye,
		ChevronRight,
		Folder,
		FolderOpen,
		Pin
	} from '@lucide/svelte';

	let { data, form } = $props();

	$effect(() => {
		if (form?.error) toasts.error(form.error);
		if (form?.success) toasts.success(form?.message ?? 'Saved successfully');
	});

	$effect(() => {
		if (page.url.searchParams.get('imported') === '1') {
			const warningCount = Number(page.url.searchParams.get('warnings') || 0);
			toasts.success(
				warningCount > 0
					? `Quiz imported with ${warningCount} warning(s) — some media files were missing`
					: 'Quiz imported successfully'
			);
		}
	});

	const quiz = $derived(data.quiz);

	const groupQuestionCounts = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const q of quiz.questions) {
			if (q.groupId) counts[q.groupId] = (counts[q.groupId] ?? 0) + 1;
		}
		return counts;
	});

	// Local state for the per-group "pin description" switches. The server
	// value wins again after a save reloads the quiz data.
	let groupPinOverrides = $state<Record<string, boolean>>({});
	let newGroupPin = $state(false);

	function isGroupPinned(group: QuizGroup): boolean {
		return groupPinOverrides[group.id] ?? group.pinDescription;
	}

	type QuizQuestion = (typeof quiz.questions)[number];
	type QuizGroup = NonNullable<typeof quiz.groups>[number];
	type CompositeTreeItem = {
		type: 'composite';
		question: QuizQuestion;
		children: QuizQuestion[];
	};
	type GroupMember = QuizQuestion | CompositeTreeItem;
	type TreeItem =
		| { type: 'group'; group: QuizGroup; members: GroupMember[] }
		| { type: 'question'; question: QuizQuestion }
		| CompositeTreeItem;
	type MovableTreeItem = Extract<TreeItem, { type: 'question' | 'composite' }>;

	function isCompositeTreeItem(item: GroupMember | TreeItem): item is CompositeTreeItem {
		return 'children' in item;
	}

	// File-explorer style tree: a group renders where its first member sits in
	// the flat question order; empty groups collect at the end so they stay
	// reachable as drop targets. Composite questions render as a single unit
	// with their sub-questions nested underneath, and may sit inside a group.
	function buildQuestionTree(questions: QuizQuestion[], groups: QuizGroup[]): TreeItem[] {
		const items: TreeItem[] = [];
		const groupById = Object.fromEntries(groups.map((g) => [g.id, g]));
		const compositeIds = new Set(questions.filter((q) => q.type === 'composite').map((q) => q.id));
		const childrenByParent: Record<string, QuizQuestion[]> = {};
		const roots: QuizQuestion[] = [];
		for (const q of questions) {
			if (q.parentId && compositeIds.has(q.parentId)) {
				(childrenByParent[q.parentId] ??= []).push(q);
			} else {
				roots.push(q);
			}
		}
		const itemByGroupId: Record<string, Extract<TreeItem, { type: 'group' }>> = {};
		const groupItemFor = (group: QuizGroup) => {
			let item = itemByGroupId[group.id];
			if (!item) {
				item = { type: 'group', group, members: [] };
				itemByGroupId[group.id] = item;
				items.push(item);
			}
			return item;
		};
		const compositeItemFor = (q: QuizQuestion): CompositeTreeItem => ({
			type: 'composite',
			question: q,
			children: childrenByParent[q.id] ?? []
		});
		for (const q of roots) {
			const group = q.groupId ? groupById[q.groupId] : undefined;
			if (q.type === 'composite') {
				const composite = compositeItemFor(q);
				if (group) groupItemFor(group).members.push(composite);
				else items.push(composite);
				continue;
			}
			if (!group) {
				items.push({ type: 'question', question: q });
				continue;
			}
			groupItemFor(group).members.push(q);
		}
		for (const g of groups) {
			if (!itemByGroupId[g.id]) groupItemFor(g);
		}
		return items;
	}

	// Writable derived: the tree recomputes when server data reloads, but local
	// reassignment (drag-and-drop) overrides it until the next reload.
	let questionTree = $derived.by(() => buildQuestionTree(quiz.questions, quiz.groups ?? []));

	// Every visible question slot, top to bottom, ignoring group headers and
	// composite sub-questions (a composite occupies a single slot).
	const flatQuestionSlots = $derived.by(() => {
		const slots: { id: string; itemIndex: number; memberIndex: number | null }[] = [];
		questionTree.forEach((item, i) => {
			if (item.type === 'question' || item.type === 'composite') {
				slots.push({ id: item.question.id, itemIndex: i, memberIndex: null });
			} else {
				item.members.forEach((member, j) =>
					slots.push({
						id: isCompositeTreeItem(member) ? member.question.id : member.id,
						itemIndex: i,
						memberIndex: j
					})
				);
			}
		});
		return slots;
	});
	const flatIndexById = $derived<Record<string, number>>(
		Object.fromEntries(flatQuestionSlots.map((s, i) => [s.id, i]))
	);

	const collapsedGroups = new SvelteSet<string>();

	function toggleGroupCollapsed(groupId: string) {
		if (collapsedGroups.has(groupId)) collapsedGroups.delete(groupId);
		else collapsedGroups.add(groupId);
	}

	type DropLocation =
		{ kind: 'root'; index: number } | { kind: 'group'; itemIndex: number; memberIndex: number };

	let draggingQuestionId = $state<string | null>(null);
	let dropLocation = $state<DropLocation | null>(null);
	let questionTreeEl = $state<HTMLDivElement | null>(null);

	function locateQuestion(id: string): { itemIndex: number; memberIndex: number | null } | null {
		for (let i = 0; i < questionTree.length; i++) {
			const item = questionTree[i];
			if (item.type === 'question' || item.type === 'composite') {
				if (item.question.id === id) return { itemIndex: i, memberIndex: null };
			} else {
				const memberIndex = item.members.findIndex((member) =>
					isCompositeTreeItem(member) ? member.question.id === id : member.id === id
				);
				if (memberIndex !== -1) return { itemIndex: i, memberIndex };
			}
		}
		return null;
	}

	// Moves a question (or a whole composite unit) to a drop location in the
	// tree. A root location inserts an ungrouped entry; a group location
	// inserts among that group's members — composites may join groups.
	function moveQuestionTo(id: string, loc: DropLocation) {
		const src = locateQuestion(id);
		if (!src) return;

		const asRootItem = (member: GroupMember): MovableTreeItem =>
			isCompositeTreeItem(member) ? member : { type: 'question', question: member };
		const asGroupMember = (item: MovableTreeItem): GroupMember =>
			item.type === 'composite' ? item : item.question;

		// Clone the tree shallowly so reassignment is the only state update.
		const tree = questionTree.map((item) =>
			item.type === 'group'
				? { ...item, members: [...item.members] }
				: item.type === 'composite'
					? { ...item, children: [...item.children] }
					: { ...item }
		);

		let movedRoot: MovableTreeItem;
		let movedMember: GroupMember | null = null;
		if (src.memberIndex == null) {
			const item = tree[src.itemIndex];
			if (item.type === 'group') return;
			movedRoot = item;
			tree.splice(src.itemIndex, 1);
		} else {
			const item = tree[src.itemIndex];
			if (item.type !== 'group') return;
			const member = item.members.splice(src.memberIndex, 1)[0];
			if (!member) return;
			movedMember = member;
			movedRoot = asRootItem(member);
		}
		if (!movedRoot) return;

		if (loc.kind === 'root') {
			const index = loc.index - (src.memberIndex == null && src.itemIndex < loc.index ? 1 : 0);
			tree.splice(index, 0, movedRoot);
		} else {
			let itemIndex = loc.itemIndex;
			if (src.memberIndex == null && src.itemIndex < itemIndex) itemIndex--;
			const target = tree[itemIndex];
			if (!target || target.type !== 'group') return;
			let memberIndex = loc.memberIndex;
			if (src.memberIndex != null && src.itemIndex === itemIndex && src.memberIndex < memberIndex) {
				memberIndex--;
			}
			target.members.splice(memberIndex, 0, movedMember ?? asGroupMember(movedRoot));
		}

		questionTree = tree;
	}

	// Chevron buttons move a question one visible slot up/down within its own
	// container — group members stay in their group, ungrouped questions at root.
	function moveQuestionInTree(id: string, direction: 'up' | 'down') {
		const index = flatIndexById[id];
		if (index == null) return;
		const target = flatQuestionSlots[direction === 'up' ? index - 1 : index + 1];
		const src = flatQuestionSlots[index];
		if (!target || !src || (src.memberIndex == null) !== (target.memberIndex == null)) return;
		const offset = direction === 'down' ? 1 : 0;
		moveQuestionTo(
			id,
			target.memberIndex == null
				? { kind: 'root', index: target.itemIndex + offset }
				: {
						kind: 'group',
						itemIndex: target.itemIndex,
						memberIndex: target.memberIndex + offset
					}
		);
		persistQuestionOrder();
	}

	// Reorders a sub-question inside its composite; the new order is persisted
	// as part of the next full-order write.
	function moveCompositeChild(parentId: string, childId: string, direction: 'up' | 'down') {
		const tree = questionTree.map((item) => {
			if (item.type === 'group') {
				return {
					...item,
					members: item.members.map((member) =>
						isCompositeTreeItem(member) ? { ...member, children: [...member.children] } : member
					)
				};
			}
			if (item.type === 'composite') return { ...item, children: [...item.children] };
			return item;
		});
		const findComposite = (items: TreeItem[]): CompositeTreeItem | null => {
			for (const item of items) {
				if (item.type === 'composite') {
					if (item.question.id === parentId) return item;
				} else if (item.type === 'group') {
					for (const member of item.members) {
						if (isCompositeTreeItem(member) && member.question.id === parentId) return member;
					}
				}
			}
			return null;
		};
		const item = findComposite(tree);
		if (!item) return;
		const index = item.children.findIndex((c) => c.id === childId);
		const target = direction === 'up' ? index - 1 : index + 1;
		if (index < 0 || target < 0 || target >= item.children.length) return;
		[item.children[index], item.children[target]] = [item.children[target], item.children[index]];
		questionTree = tree;
		persistQuestionOrder();
	}

	let persistOrderChain: Promise<void> = Promise.resolve();

	// Serializes order writes so rapid drags can't interleave server-side.
	function persistQuestionOrder() {
		const payload: { id: string; groupId: string | null; parentId: string | null }[] = [];
		const pushComposite = (composite: CompositeTreeItem, groupId: string | null) => {
			// The composite unit is written as parent followed by its
			// sub-questions so their relative order is preserved.
			payload.push({ id: composite.question.id, groupId, parentId: null });
			for (const child of composite.children) {
				payload.push({ id: child.id, groupId: null, parentId: composite.question.id });
			}
		};
		for (const item of questionTree) {
			if (item.type === 'question') {
				payload.push({
					id: item.question.id,
					groupId: null,
					parentId: item.question.parentId ?? null
				});
			} else if (item.type === 'composite') {
				pushComposite(item, null);
			} else {
				for (const member of item.members) {
					if (isCompositeTreeItem(member)) {
						pushComposite(member, item.group.id);
					} else {
						payload.push({
							id: member.id,
							groupId: item.group.id,
							parentId: member.parentId ?? null
						});
					}
				}
			}
		}
		persistOrderChain = persistOrderChain.then(() => sendQuestionOrder(payload));
	}

	async function sendQuestionOrder(
		payload: { id: string; groupId: string | null; parentId: string | null }[]
	) {
		try {
			const body = new FormData();
			body.set('quizId', quiz.id);
			body.set('items', JSON.stringify(payload));
			const res = await fetch('?/reorderQuestions', {
				method: 'POST',
				headers: { 'x-sveltekit-action': 'true' },
				body
			});
			const result = await res.json().catch(() => null);
			if (!res.ok || result?.type === 'failure') {
				toasts.error(result?.data?.error ?? 'Failed to save question order');
			}
			await refreshAll();
		} catch {
			toasts.error('Failed to save question order');
		}
	}

	function handleQuestionDragStart(e: DragEvent, id: string) {
		e.dataTransfer?.setData('text/plain', id);
		if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
		draggingQuestionId = id;
	}

	function handleQuestionDragOver(e: DragEvent, itemIndex: number, memberIndex: number | null) {
		e.preventDefault();
		e.stopPropagation();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
		const before = e.clientY < rect.top + rect.height / 2;
		if (memberIndex == null) {
			dropLocation = { kind: 'root', index: itemIndex + (before ? 0 : 1) };
		} else {
			dropLocation = { kind: 'group', itemIndex, memberIndex: memberIndex + (before ? 0 : 1) };
		}
	}

	function handleGroupDragOver(e: DragEvent, itemIndex: number, memberCount: number) {
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		dropLocation = { kind: 'group', itemIndex, memberIndex: memberCount };
	}

	function handleEdgeDragOver(e: DragEvent, index: number) {
		e.preventDefault();
		if (e.dataTransfer) e.dataTransfer.dropEffect = 'move';
		dropLocation = { kind: 'root', index };
	}

	function handleQuestionDrop(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		const id = e.dataTransfer?.getData('text/plain') ?? draggingQuestionId;
		if (id && dropLocation) {
			moveQuestionTo(id, dropLocation);
			persistQuestionOrder();
		}
		clearDragState();
	}

	function handleTreeDragLeave(e: DragEvent) {
		if (!questionTreeEl?.contains(e.relatedTarget as Node)) dropLocation = null;
	}

	function clearDragState() {
		draggingQuestionId = null;
		dropLocation = null;
	}

	const isRootDropAt = (index: number) =>
		dropLocation?.kind === 'root' && dropLocation.index === index;
	const isGroupDropAt = (itemIndex: number, memberIndex: number) =>
		dropLocation?.kind === 'group' &&
		dropLocation.itemIndex === itemIndex &&
		dropLocation.memberIndex === memberIndex;

	// The form fields are a one-time snapshot of the loaded quiz: later data
	// refreshes (e.g. after a save) must not clobber in-progress edits, so the
	// reads happen once inside this helper instead of reactively.
	// datetime-local inputs work in local time; toISOString() would show UTC.
	function toLocalInputValue(value: Date | string | null): string {
		if (!value) return '';
		const d = new Date(value);
		const pad = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
	}

	function initialFormState() {
		return {
			title: quiz.title,
			description: quiz.description,
			password: quiz.password || '',
			timeLimitMinutes:
				quiz.timeLimitSeconds != null
					? String(Math.round((quiz.timeLimitSeconds / 60) * 100) / 100)
					: '',
			maxAttempts: quiz.maxAttempts?.toString() || '1',
			unlimitedAttempts: quiz.maxAttempts == null,
			maxParticipants: quiz.maxParticipants?.toString() || '',
			questionsPerAttempt: quiz.questionsPerAttempt?.toString() || '',
			shuffleQuestions: quiz.shuffleQuestions,
			allowBackNavigation: quiz.allowBackNavigation,
			isVisibleAfterExpiry: quiz.isVisibleAfterExpiry ?? true,
			questionDisplayMode: quiz.questionDisplayMode,
			revealAnswersAfter: quiz.revealAnswersAfter,
			scoringEnabled: quiz.scoringEnabled,
			activateAt: toLocalInputValue(quiz.activateAt),
			expireAt: toLocalInputValue(quiz.expireAt)
		};
	}

	const initialForm = initialFormState();

	let title = $state(initialForm.title);
	let description = $state(initialForm.description);
	let password = $state(initialForm.password);
	let timeLimitMinutes = $state(initialForm.timeLimitMinutes);

	const timeLimitSecondsValue = $derived(
		timeLimitMinutes !== '' && Number.isFinite(Number(timeLimitMinutes))
			? String(Math.round(Number(timeLimitMinutes) * 60))
			: ''
	);
	let maxAttempts = $state(initialForm.maxAttempts);
	let unlimitedAttempts = $state(initialForm.unlimitedAttempts);
	let maxParticipants = $state(initialForm.maxParticipants);
	let questionsPerAttempt = $state(initialForm.questionsPerAttempt);
	let shuffleQuestions = $state(initialForm.shuffleQuestions);
	let allowBackNavigation = $state(initialForm.allowBackNavigation);
	let isVisibleAfterExpiry = $state(initialForm.isVisibleAfterExpiry);
	let questionDisplayMode = $state(initialForm.questionDisplayMode);
	let revealAnswersAfter = $state(initialForm.revealAnswersAfter);
	let scoringEnabled = $state(initialForm.scoringEnabled);
	let activateAt = $state(initialForm.activateAt);
	let expireAt = $state(initialForm.expireAt);

	const scheduleError = $derived(validateSchedule(activateAt || null, expireAt || null));

	// Live preview of the lifecycle status the current form values produce.
	const effectiveStatus = $derived(
		getEffectiveStatus({ status: quiz.status, activateAt, expireAt })
	);

	// Status the quiz would have if published with the current schedule.
	const publishStatus = $derived(getEffectiveStatus({ status: 'active', activateAt, expireAt }));

	const statusBadgeConfig: Record<
		string,
		{ variant: 'default' | 'secondary' | 'destructive' | 'outline'; class?: string }
	> = {
		draft: { variant: 'secondary' },
		scheduled: {
			variant: 'outline',
			class:
				'border-sky-300 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950 dark:text-sky-300'
		},
		active: { variant: 'default' },
		expired: { variant: 'destructive' },
		archived: { variant: 'outline', class: 'text-muted-foreground' }
	};

	const scheduleHint = $derived.by(() => {
		if (quiz.status === 'draft') {
			return activateAt || expireAt
				? 'The activation window applies once the quiz is published.'
				: null;
		}
		if (quiz.status === 'archived') return null;
		if (effectiveStatus === 'scheduled' && activateAt) {
			return `Scheduled — the quiz becomes active on ${new Date(activateAt).toLocaleString()}.`;
		}
		if (effectiveStatus === 'expired') {
			return 'This window has passed — the quiz is expired and view-only for the public.';
		}
		if (activateAt && expireAt) {
			return `Active from ${new Date(activateAt).toLocaleString()} until ${new Date(
				expireAt
			).toLocaleString()}.`;
		}
		if (expireAt) return `Active until ${new Date(expireAt).toLocaleString()}.`;
		if (activateAt) return `Active since ${new Date(activateAt).toLocaleString()}.`;
		return null;
	});

	interface IntakeField {
		name: string;
		type: 'text' | 'email' | 'number' | 'select';
		required: boolean;
	}

	let intakeFields = $state<IntakeField[]>([]);

	$effect(() => {
		const parsed =
			typeof quiz.intakeFormSchema === 'string'
				? JSON.parse(quiz.intakeFormSchema)
				: quiz.intakeFormSchema;
		intakeFields = Array.isArray(parsed) ? parsed : [];
	});

	let activeTab = $state('details');
	let hasUnsavedChanges = $state(false);
	let isSaving = $state(false);
	let lastSavedAt = $state<Date | null>(null);
	let deleteDialogOpen = $state(false);
	let questionToDelete = $state<{
		id: string;
		text: string;
		type: string;
		childCount: number;
	} | null>(null);

	// Question editor sheet state
	interface EditingQuestion {
		id?: string;
		type: QuizQuestion['type'];
		text: string;
		explanation: string;
		codeSnippet: string;
		mediaUrl: string | null;
		options: { id: string; text: string; isCorrect: boolean }[];
		correctAnswer?: string | string[];
		score?: number;
		maxScore?: number | null;
		orderIndex: number;
		groupId: string | null;
		parentId: string | null;
	}

	let questionSheetOpen = $state(false);
	let editingQuestion = $state<EditingQuestion | null>(null);

	function openAddQuestion() {
		editingQuestion = null;
		questionSheetOpen = true;
	}

	function openEditQuestion(q: QuizQuestion) {
		editingQuestion = {
			id: q.id,
			type: q.type,
			text: q.text,
			explanation: q.explanation || '',
			codeSnippet: q.codeSnippet || '',
			mediaUrl: q.mediaUrl || null,
			options: q.options
				? (Array.isArray(q.options) ? q.options : JSON.parse(q.options as string)).map(
						(o: { id?: string; text: string; isCorrect: boolean }) => ({
							id: o.id || crypto.randomUUID(),
							text: o.text,
							isCorrect: o.isCorrect
						})
					)
				: [],
			correctAnswer: q.correctAnswer as string | string[],
			score: q.score ?? 1,
			maxScore: q.maxScore ?? null,
			orderIndex: q.orderIndex,
			groupId: q.groupId ?? null,
			parentId: q.parentId ?? null
		};
		questionSheetOpen = true;
	}

	function markChanged() {
		hasUnsavedChanges = true;
	}

	function addIntakeField() {
		intakeFields = [...intakeFields, { name: '', type: 'text', required: false }];
		markChanged();
	}

	function removeIntakeField(index: number) {
		intakeFields = intakeFields.filter((_, i) => i !== index);
		markChanged();
	}

	function moveIntakeField(index: number, direction: 'up' | 'down') {
		if (direction === 'up' && index > 0) {
			const fields = [...intakeFields];
			[fields[index - 1], fields[index]] = [fields[index], fields[index - 1]];
			intakeFields = fields;
		} else if (direction === 'down' && index < intakeFields.length - 1) {
			const fields = [...intakeFields];
			[fields[index], fields[index + 1]] = [fields[index + 1], fields[index]];
			intakeFields = fields;
		}
		markChanged();
	}

	const intakeFormJson = $derived(JSON.stringify(intakeFields));

	const questionTypeConfig: Record<
		string,
		{ label: string; variant: 'default' | 'secondary' | 'outline' }
	> = {
		mcq_single: { label: 'Single Choice', variant: 'default' },
		mcq_multi: { label: 'Multiple Choice', variant: 'secondary' },
		true_false: { label: 'True/False', variant: 'outline' },
		writing: { label: 'Writing', variant: 'default' },
		ordering: { label: 'Ordering', variant: 'secondary' },
		composite: { label: 'Composite', variant: 'outline' }
	};

	// Composite parents offered as sub-question parents in the editor sheet.
	const compositeOptions = $derived(
		quiz.questions.filter((q) => q.type === 'composite').map((q) => ({ id: q.id, text: q.text }))
	);

	// Sub-question count per composite parent, for delete warnings.
	const compositeChildCounts = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const q of quiz.questions) {
			if (q.parentId) counts[q.parentId] = (counts[q.parentId] ?? 0) + 1;
		}
		return counts;
	});

	function handleDeleteClick(q: QuizQuestion) {
		questionToDelete = {
			id: q.id,
			text: q.text,
			type: q.type,
			childCount: q.type === 'composite' ? (compositeChildCounts[q.id] ?? 0) : 0
		};
		deleteDialogOpen = true;
	}

	let mainForm = $state<HTMLFormElement | null>(null);

	const fieldToTab: Record<string, string> = {
		title: 'details',
		description: 'details',
		timeLimitMinutes: 'settings',
		maxAttempts: 'settings',
		maxParticipants: 'settings',
		activateAt: 'settings',
		expireAt: 'settings'
	};

	function revealInvalidField(e: Event) {
		const name = (e.target as HTMLInputElement).name;
		const tab = fieldToTab[name];
		if (tab && tab !== activeTab) {
			flushSync(() => (activeTab = tab));
		}
	}

	$effect(() => {
		if (!hasUnsavedChanges) return;
		const interval = setInterval(() => {
			if (hasUnsavedChanges && !isSaving && mainForm) {
				mainForm.requestSubmit();
			}
		}, 60000);
		return () => clearInterval(interval);
	});

	$effect(() => {
		if (!hasUnsavedChanges) return;
		const handler = (e: BeforeUnloadEvent) => {
			e.preventDefault();
			e.returnValue = '';
		};
		window.addEventListener('beforeunload', handler);
		return () => window.removeEventListener('beforeunload', handler);
	});

	beforeNavigate(({ cancel, shallow, type }) => {
		if (shallow && type === 'goto') return;

		if (hasUnsavedChanges) {
			if (!confirm('You have unsaved changes. Leave anyway?')) {
				cancel();
			}
		}
	});

	// Form submit handlers, attached via {@attach enhanceAttachment(...)}.

	const handleUpdateSubmit: SubmitFunction = ({ cancel }) => {
		if (scheduleError) {
			toasts.error(scheduleError);
			cancel();
			return;
		}
		isSaving = true;
		return async ({ update }) => {
			// reset: false — the inputs are bound to $state that survives the
			// save; SvelteKit's default form reset would blank every field
			// (triggering "please fill out this field" on the next save).
			await update({ reset: false });
			isSaving = false;
			hasUnsavedChanges = false;
			lastSavedAt = new Date();
		};
	};

	function updateGroupSubmit(groupId: string): SubmitFunction {
		return () => {
			return async ({ result, update }) => {
				// reset: false — keep the row's values visible; resetting would
				// blank the (required) name input until the next data reload.
				await update({ reset: false });
				// Drop only this group's local switch override so the saved
				// server value shows. Clearing every override would discard
				// pending "pin to top" toggles on other groups, and clearing
				// on a failed save would revert the toggle even though nothing
				// was persisted.
				if (result.type === 'success') {
					groupPinOverrides = Object.fromEntries(
						Object.entries(groupPinOverrides).filter(([id]) => id !== groupId)
					);
				}
			};
		};
	}

	const handleCreateGroupSubmit: SubmitFunction = () => {
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success') newGroupPin = false;
		};
	};

	const handleDeleteQuestionSubmit: SubmitFunction = () => {
		return async ({ update }) => {
			await update();
			deleteDialogOpen = false;
			questionToDelete = null;
		};
	};
</script>

<PageHeader title="Edit Quiz" description={quiz.title}>
	<Badge
		variant={statusBadgeConfig[effectiveStatus]?.variant}
		class={statusBadgeConfig[effectiveStatus]?.class}
	>
		{QUIZ_STATUS_LABELS[effectiveStatus]}
	</Badge>
	<Button href="/quiz/{quiz.id}?preview=1" target="_blank" variant="outline" size="sm">
		<Eye class="size-4" />
		Preview
	</Button>
	<Button href="/admin/quizzes" variant="outline" size="sm">
		<ArrowLeft class="size-4" />
		Back
	</Button>
</PageHeader>

{#if hasUnsavedChanges}
	<div
		class="mb-4 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-700"
	>
		<AlertTriangle class="size-4 shrink-0" />
		<span>You have unsaved changes.</span>
		{#if lastSavedAt}
			<span class="text-muted-foreground">Last saved: {lastSavedAt.toLocaleTimeString()}</span>
		{/if}
	</div>
{/if}

<form
	bind:this={mainForm}
	method="POST"
	action="?/update"
	oninvalidcapture={revealInvalidField}
	{@attach enhanceAttachment(handleUpdateSubmit)}
>
	<input type="hidden" name="id" value={quiz.id} />
	<input type="hidden" name="intakeFormSchema" value={intakeFormJson} />
	<input type="hidden" name="shuffleQuestions" value={shuffleQuestions ? 'on' : ''} />
	<input type="hidden" name="allowBackNavigation" value={allowBackNavigation ? 'on' : ''} />
	<input type="hidden" name="isVisibleAfterExpiry" value={isVisibleAfterExpiry ? 'on' : ''} />
	<input type="hidden" name="scoringEnabled" value={scoringEnabled ? 'on' : ''} />

	<Tabs.Root bind:value={activeTab} class="gap-4">
		<Tabs.List>
			<Tabs.Trigger value="details">Details</Tabs.Trigger>
			<Tabs.Trigger value="questions">
				<ListChecks class="size-4" />
				Questions
			</Tabs.Trigger>
			<Tabs.Trigger value="intake">
				<FileInput class="size-4" />
				Intake Form
			</Tabs.Trigger>
			<Tabs.Trigger value="settings">
				<Settings class="size-4" />
				Settings
			</Tabs.Trigger>
		</Tabs.List>

		<!-- Details Tab -->
		<Tabs.Content value="details">
			<Card>
				<CardHeader>
					<CardTitle>Basic Information</CardTitle>
					<CardDescription>Basic details about your quiz.</CardDescription>
				</CardHeader>
				<CardContent class="space-y-4">
					<div class="space-y-2">
						<label for="title" class="text-sm font-medium text-foreground">Title</label>
						<Input
							type="text"
							name="title"
							id="title"
							bind:value={title}
							required
							oninput={markChanged}
						/>
					</div>

					<div class="space-y-2">
						<label for="description" class="text-sm font-medium text-foreground">Description</label>
						<Textarea
							name="description"
							id="description"
							rows={3}
							bind:value={description}
							required
							oninput={markChanged}
						/>
					</div>

					<div class="space-y-2">
						<label for="password" class="text-sm font-medium text-foreground">
							Password (optional)
						</label>
						<Input
							type="text"
							name="password"
							id="password"
							bind:value={password}
							oninput={markChanged}
							placeholder="Leave empty for no password"
						/>
					</div>
				</CardContent>
			</Card>
		</Tabs.Content>

		<!-- Questions Tab -->
		<Tabs.Content value="questions">
			<Card>
				<CardHeader>
					<div class="flex items-center justify-between">
						<div>
							<CardTitle>Questions</CardTitle>
							<CardDescription>Add and reorder questions for this quiz.</CardDescription>
						</div>
						<Badge variant="secondary" class="font-mono">
							{quiz.questions.length} / {MAX_QUESTIONS_PER_QUIZ}
						</Badge>
					</div>
				</CardHeader>
				<CardContent>
					{#if quiz.questions.length === 0}
						<EmptyState
							title="No questions yet"
							description="Add your first question to get started."
							actionLabel="Add Question"
						>
							<Button onclick={openAddQuestion} variant="default">
								<Plus class="size-4" />
								Add Question
							</Button>
						</EmptyState>
					{:else}
						<div
							class="space-y-2"
							role="list"
							bind:this={questionTreeEl}
							ondragleave={handleTreeDragLeave}
						>
							{#if draggingQuestionId}
								<div
									role="region"
									aria-label="Move question to the top"
									class="rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 text-center text-xs text-primary"
									ondragover={(e) => handleEdgeDragOver(e, 0)}
									ondrop={handleQuestionDrop}
								>
									Drop here to move to the top
								</div>
							{/if}
							{#each questionTree as item, i (item.type === 'group' ? `g-${item.group.id}` : item.question.id)}
								{#if isRootDropAt(i)}
									<div class="pointer-events-none h-0.5 rounded-full bg-primary"></div>
								{/if}
								{#if item.type === 'question'}
									{@render questionRow(item.question, i, null, null)}
								{:else if item.type === 'composite'}
									{@render compositeRow(item, i, null, null)}
								{:else}
									{@render groupSection(item, i)}
								{/if}
							{/each}
							{#if isRootDropAt(questionTree.length)}
								<div class="pointer-events-none h-0.5 rounded-full bg-primary"></div>
							{/if}
							{#if draggingQuestionId}
								<div
									role="region"
									aria-label="Ungroup question and move to the end"
									class="rounded-lg border border-dashed border-primary/50 bg-primary/5 px-3 py-1.5 text-center text-xs text-primary"
									ondragover={(e) => handleEdgeDragOver(e, questionTree.length)}
									ondrop={handleQuestionDrop}
								>
									Drop here to ungroup / move to the end
								</div>
							{/if}
						</div>
						<Separator class="my-4" />
						<Button
							onclick={openAddQuestion}
							variant="outline"
							class="w-full"
							disabled={quiz.questions.length >= MAX_QUESTIONS_PER_QUIZ}
						>
							<Plus class="size-4" />
							Add Question
						</Button>
					{/if}
				</CardContent>
			</Card>

			<!-- Question Groups Card -->
			<Card class="mt-4">
				<CardHeader>
					<div class="flex items-center justify-between">
						<div>
							<CardTitle>Question Groups</CardTitle>
							<CardDescription>
								Organize questions into sections. Set a pick count to serve a random subset from a
								group each attempt — ungrouped questions are always served.
							</CardDescription>
						</div>
						<Badge variant="secondary" class="font-mono">
							{quiz.groups?.length ?? 0} / {MAX_QUESTION_GROUPS_PER_QUIZ}
						</Badge>
					</div>
				</CardHeader>
				<CardContent class="space-y-3">
					{#each quiz.groups ?? [] as group (group.id)}
						<div class="space-y-2 rounded-lg border border-border bg-muted/30 p-3">
							<div class="flex flex-wrap items-center gap-2">
								<Input
									type="text"
									name="name"
									form="update-group-{group.id}"
									value={group.name}
									required
									class="min-w-40 flex-1"
									aria-label="Group name"
								/>
								<div class="flex items-center gap-1.5">
									<Input
										type="number"
										name="pickCount"
										form="update-group-{group.id}"
										min="1"
										max={groupQuestionCounts[group.id] ?? undefined}
										value={group.pickCount ?? ''}
										placeholder="All"
										class="w-20"
										aria-label="Questions picked per attempt"
									/>
									<span class="text-xs whitespace-nowrap text-muted-foreground">
										of {groupQuestionCounts[group.id] ?? 0} picked
									</span>
								</div>
								<div class="ml-auto flex items-center gap-1">
									<Button type="submit" form="update-group-{group.id}" variant="ghost" size="sm">
										Save
									</Button>

									<Button
										type="submit"
										form="update-group-{group.id}"
										formaction="?/deleteGroup"
										variant="ghost"
										size="icon-sm"
										onclick={(e) => {
											if (!confirm('Delete this group? Its questions will become ungrouped.')) {
												e.preventDefault();
											}
										}}
									>
										<Trash2 class="size-4 text-destructive" />
										<span class="sr-only">Delete group</span>
									</Button>
								</div>
							</div>
							<div class="flex flex-wrap items-center gap-2">
								<Input
									type="text"
									name="description"
									form="update-group-{group.id}"
									value={group.description ?? ''}
									maxlength={2000}
									placeholder="Description (optional) — shown with the group's questions"
									class="min-w-40 flex-1"
									aria-label="Group description"
								/>
								<div class="flex items-center gap-2 pr-1">
									<Switch
										checked={isGroupPinned(group)}
										onCheckedChange={(v: boolean) => {
											groupPinOverrides[group.id] = v;
											groupPinOverrides = { ...groupPinOverrides };
										}}
										aria-label="Pin description to the top while scrolling"
									/>
									<input
										type="hidden"
										name="pinDescription"
										form="update-group-{group.id}"
										value={isGroupPinned(group) ? 'on' : ''}
									/>
									<span class="text-xs whitespace-nowrap text-muted-foreground">Pin to top</span>
								</div>
							</div>
						</div>
					{:else}
						<p class="text-sm text-muted-foreground">
							No groups yet. Create one to organize questions or serve random subsets.
						</p>
					{/each}
					<Separator />
					<div class="flex flex-wrap items-center gap-2">
						<Input
							type="text"
							name="name"
							form="create-group-form"
							placeholder="New group name (e.g. Geography)"
							required
							class="min-w-40 flex-1"
							aria-label="New group name"
						/>
						<Input
							type="number"
							name="pickCount"
							form="create-group-form"
							min="1"
							placeholder="Pick all"
							class="w-28"
							aria-label="Questions picked per attempt"
						/>
						<Button
							type="submit"
							form="create-group-form"
							variant="outline"
							size="sm"
							disabled={(quiz.groups?.length ?? 0) >= MAX_QUESTION_GROUPS_PER_QUIZ}
						>
							<Plus class="size-4" />
							Add Group
						</Button>
					</div>
					<div class="flex flex-wrap items-center gap-2">
						<Input
							type="text"
							name="description"
							form="create-group-form"
							maxlength={2000}
							placeholder="Description (optional) — shown with the group's questions"
							class="min-w-40 flex-1"
							aria-label="New group description"
						/>
						<div class="flex items-center gap-2 pr-1">
							<Switch
								bind:checked={newGroupPin}
								aria-label="Pin description to the top while scrolling"
							/>
							<input
								type="hidden"
								name="pinDescription"
								form="create-group-form"
								value={newGroupPin ? 'on' : ''}
							/>
							<span class="text-xs whitespace-nowrap text-muted-foreground">Pin to top</span>
						</div>
					</div>
					{#if (quiz.groups?.length ?? 0) >= MAX_QUESTION_GROUPS_PER_QUIZ}
						<p class="text-xs text-muted-foreground">
							Group limit reached — a quiz can have at most {MAX_QUESTION_GROUPS_PER_QUIZ} groups.
						</p>
					{/if}
					<p class="text-xs text-muted-foreground">
						Pick count: randomly serve that many of the group's questions per attempt. Leave empty
						to serve every question in the group. The description appears above the group's
						questions on the take page; pin it to keep it visible while scrolling.
					</p>
				</CardContent>
			</Card>
		</Tabs.Content>

		<!-- Intake Form Tab -->
		<Tabs.Content value="intake">
			<Card>
				<CardHeader>
					<CardTitle>Intake Form</CardTitle>
					<CardDescription>
						Fields to collect from participants before starting the quiz.
					</CardDescription>
				</CardHeader>
				<CardContent>
					{#if intakeFields.length === 0}
						<EmptyState
							title="No intake fields"
							description="Add fields to collect participant information before the quiz."
						/>
					{:else}
						<div class="space-y-3">
							{#each intakeFields as field, index (index)}
								<div class="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-4">
									<div class="flex flex-col gap-1">
										<button
											type="button"
											disabled={index === 0}
											onclick={() => moveIntakeField(index, 'up')}
											class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
										>
											<ChevronUp class="size-4" />
										</button>
										<button
											type="button"
											disabled={index === intakeFields.length - 1}
											onclick={() => moveIntakeField(index, 'down')}
											class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
										>
											<ChevronDown class="size-4" />
										</button>
									</div>

									<div class="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
										<div class="space-y-1.5">
											<label
												for={`intake-name-${index}`}
												class="text-xs font-medium text-muted-foreground"
											>
												Field Name
											</label>
											<Input
												id={`intake-name-${index}`}
												type="text"
												value={field.name}
												placeholder="e.g. Full Name"
												oninput={(e) => {
													intakeFields[index].name = (e.currentTarget as HTMLInputElement).value;
													intakeFields = [...intakeFields];
													markChanged();
												}}
											/>
										</div>
										<div class="space-y-1.5">
											<label
												for={`intake-type-${index}`}
												class="text-xs font-medium text-muted-foreground"
											>
												Type
											</label>
											<Select.Root
												type="single"
												value={field.type}
												onValueChange={(v: string) => {
													intakeFields[index].type = v as IntakeField['type'];
													intakeFields = [...intakeFields];
													markChanged();
												}}
											>
												<Select.Trigger id={`intake-type-${index}`} class="w-full">
													{field.type === 'text'
														? 'Text'
														: field.type === 'email'
															? 'Email'
															: field.type === 'number'
																? 'Number'
																: 'Select'}
												</Select.Trigger>
												<Select.Content>
													<Select.Item value="text">Text</Select.Item>
													<Select.Item value="email">Email</Select.Item>
													<Select.Item value="number">Number</Select.Item>
													<Select.Item value="select">Select</Select.Item>
												</Select.Content>
											</Select.Root>
										</div>
										<div class="flex items-center gap-2 pt-6">
											<Switch
												id={`intake-required-${index}`}
												checked={field.required}
												onCheckedChange={(v: boolean) => {
													intakeFields[index].required = v;
													intakeFields = [...intakeFields];
													markChanged();
												}}
											/>
											<label for={`intake-required-${index}`} class="text-sm text-foreground">
												Required
											</label>
										</div>
									</div>

									<Button variant="ghost" size="icon-sm" onclick={() => removeIntakeField(index)}>
										<Trash2 class="size-4 text-destructive" />
										<span class="sr-only">Remove field</span>
									</Button>
								</div>
							{/each}
						</div>
						<Separator class="my-4" />
					{/if}
					<Button variant="outline" onclick={addIntakeField} class="w-full">
						<Plus class="size-4" />
						Add Field
					</Button>
				</CardContent>
			</Card>
		</Tabs.Content>

		<!-- Settings Tab -->
		<Tabs.Content value="settings">
			<Card>
				<CardHeader>
					<CardTitle>Quiz Settings</CardTitle>
					<CardDescription>Configure how the quiz behaves.</CardDescription>
				</CardHeader>
				<CardContent class="space-y-5">
					<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
						<div class="space-y-2">
							<label for="timeLimitMinutes" class="text-sm font-medium text-foreground">
								Time Limit (minutes)
							</label>
							<Input
								type="number"
								name="timeLimitMinutes"
								id="timeLimitMinutes"
								bind:value={timeLimitMinutes}
								min="0"
								step="any"
								placeholder="No limit"
								oninput={markChanged}
							/>
							<input type="hidden" name="timeLimitSeconds" value={timeLimitSecondsValue} />
						</div>
						<div class="space-y-2">
							<label for="maxAttempts" class="text-sm font-medium text-foreground">
								Max Attempts
							</label>
							<Input
								type="number"
								name="maxAttempts"
								id="maxAttempts"
								bind:value={maxAttempts}
								min="1"
								required
								disabled={unlimitedAttempts}
								placeholder={unlimitedAttempts ? 'Unlimited' : ''}
								oninput={markChanged}
							/>
							{#if unlimitedAttempts}
								<input type="hidden" name="maxAttempts" value="" />
							{/if}
						</div>
						<div class="space-y-2">
							<label for="maxParticipants" class="text-sm font-medium text-foreground">
								Max Participants
							</label>
							<Input
								type="number"
								name="maxParticipants"
								id="maxParticipants"
								bind:value={maxParticipants}
								min="1"
								placeholder="No limit"
								oninput={markChanged}
							/>
						</div>
						<div class="space-y-2">
							<label for="questionsPerAttempt" class="text-sm font-medium text-foreground">
								Questions per Attempt
							</label>
							<Input
								type="number"
								name="questionsPerAttempt"
								id="questionsPerAttempt"
								bind:value={questionsPerAttempt}
								min="1"
								max={quiz.questions.length || undefined}
								placeholder="All questions"
								oninput={markChanged}
							/>
							<p class="text-xs text-muted-foreground">
								Randomly select this many questions from the pool for each attempt. Leave empty to
								serve all {quiz.questions.length || ''} questions.
							</p>
						</div>
						<div class="space-y-2">
							<label for="revealAnswersAfter" class="text-sm font-medium text-foreground">
								Reveal Answers
							</label>
							<Select.Root type="single" bind:value={revealAnswersAfter}>
								<Select.Trigger class="w-full">
									{revealAnswersAfter === 'immediate' ? 'Immediate' : 'Never'}
								</Select.Trigger>
								<Select.Content>
									<Select.Item value="immediate">Immediate</Select.Item>
									<Select.Item value="never">Never</Select.Item>
								</Select.Content>
							</Select.Root>
							<input type="hidden" name="revealAnswersAfter" value={revealAnswersAfter} />
						</div>
						<div class="space-y-2">
							<label for="questionDisplayMode" class="text-sm font-medium text-foreground">
								Question Display
							</label>
							<Select.Root type="single" bind:value={questionDisplayMode}>
								<Select.Trigger class="w-full">
									{questionDisplayMode === 'all_on_one_page' ? 'All on one page' : 'One at a time'}
								</Select.Trigger>
								<Select.Content>
									<Select.Item value="one_at_a_time">One at a time</Select.Item>
									<Select.Item value="all_on_one_page">All on one page</Select.Item>
								</Select.Content>
							</Select.Root>
							<input type="hidden" name="questionDisplayMode" value={questionDisplayMode} />
						</div>
					</div>

					<Separator />

					<div class="space-y-2">
						<div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
							<div class="space-y-2">
								<label for="activateAt" class="text-sm font-medium text-foreground">
									Activation Date (optional)
								</label>
								<Input
									type="datetime-local"
									name="activateAt"
									id="activateAt"
									bind:value={activateAt}
									max={expireAt || undefined}
									oninput={markChanged}
								/>
								<p class="text-xs text-muted-foreground">
									A future date publishes the quiz as Scheduled.
								</p>
							</div>
							<div class="space-y-2">
								<label for="expireAt" class="text-sm font-medium text-foreground">
									Expiration Date (optional)
								</label>
								<Input
									type="datetime-local"
									name="expireAt"
									id="expireAt"
									bind:value={expireAt}
									min={activateAt || undefined}
									oninput={markChanged}
								/>
								<p class="text-xs text-muted-foreground">
									Once passed, the quiz becomes Expired and view-only.
								</p>
							</div>
						</div>
						{#if scheduleError}
							<p class="text-sm font-medium text-destructive">{scheduleError}</p>
						{:else if scheduleHint}
							<p class="text-xs text-muted-foreground">{scheduleHint}</p>
						{/if}
					</div>

					<Separator />

					<div class="space-y-4">
						<div class="flex items-center justify-between">
							<div>
								<p class="text-sm font-medium text-foreground">Shuffle Questions</p>
								<p class="text-xs text-muted-foreground">
									Randomize question order for each participant
								</p>
							</div>
							<Switch
								bind:checked={shuffleQuestions}
								onCheckedChange={markChanged}
								name="shuffleQuestions"
							/>
						</div>
						<div class="flex items-center justify-between">
							<div>
								<p class="text-sm font-medium text-foreground">Allow Back Navigation</p>
								<p class="text-xs text-muted-foreground">
									Let participants go back to previous questions
								</p>
							</div>
							<Switch
								bind:checked={allowBackNavigation}
								onCheckedChange={markChanged}
								name="allowBackNavigation"
							/>
						</div>
						<div class="flex items-center justify-between">
							<div>
								<p class="text-sm font-medium text-foreground">Unlimited Attempts</p>
								<p class="text-xs text-muted-foreground">
									Let participants retake the quiz without an attempt limit
								</p>
							</div>
							<Switch bind:checked={unlimitedAttempts} onCheckedChange={markChanged} />
						</div>
						<div class="flex items-center justify-between">
							<div>
								<p class="text-sm font-medium text-foreground">Visible After Expiry</p>
								<p class="text-xs text-muted-foreground">
									Allow public browsing of questions and answers after the quiz expires
								</p>
							</div>
							<Switch
								bind:checked={isVisibleAfterExpiry}
								onCheckedChange={markChanged}
								name="isVisibleAfterExpiry"
							/>
						</div>
						<div class="flex items-center justify-between">
							<div>
								<p class="text-sm font-medium text-foreground">Points Scoring</p>
								<p class="text-xs text-muted-foreground">
									Award each question its configured points instead of counting correct answers
								</p>
							</div>
							<Switch
								bind:checked={scoringEnabled}
								onCheckedChange={markChanged}
								name="scoringEnabled"
							/>
						</div>
					</div>
				</CardContent>
			</Card>
		</Tabs.Content>
	</Tabs.Root>

	<!-- Sticky Footer -->
	<div
		class="sticky bottom-0 -mx-4 mt-6 border-t border-border bg-background/95 px-4 py-3 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:-mx-6 sm:px-6"
	>
		<div class="flex items-center justify-between gap-3">
			<div class="text-sm text-muted-foreground">
				{#if isSaving}
					<span class="flex items-center gap-1.5">
						<Save class="size-4 animate-pulse" />
						Saving...
					</span>
				{:else if hasUnsavedChanges}
					<span class="text-amber-600">Unsaved changes</span>
				{:else if lastSavedAt}
					<span class="text-emerald-600">All changes saved</span>
				{/if}
			</div>
			<div class="flex items-center gap-2">
				<Button href="/admin/quizzes" variant="outline" size="sm">
					<X class="size-4" />
					Cancel
				</Button>
				<Button type="submit" size="sm" disabled={isSaving || Boolean(scheduleError)}>
					<Save class="size-4" />
					Save
				</Button>
				<span
					title={quiz.questions.length === 0
						? 'Add at least one question before publishing'
						: scheduleError
							? scheduleError
							: publishStatus === 'scheduled'
								? 'Publish now — the quiz stays Scheduled until the activation date'
								: publishStatus === 'expired'
									? 'Publish now — the window has already passed, so the quiz will be Expired'
									: undefined}
				>
					<Button
						type="submit"
						formaction="?/publish"
						size="sm"
						variant="default"
						disabled={isSaving || quiz.questions.length === 0 || Boolean(scheduleError)}
					>
						<Rocket class="size-4" />
						{publishStatus === 'scheduled' ? 'Schedule' : 'Publish'}
					</Button>
				</span>
			</div>
		</div>
	</div>
</form>

{#each quiz.groups ?? [] as group (group.id)}
	<form
		id="update-group-{group.id}"
		method="POST"
		action="?/updateGroup"
		{@attach enhanceAttachment(updateGroupSubmit(group.id))}
	>
		<input type="hidden" name="id" value={group.id} />
	</form>
{/each}
<form
	id="create-group-form"
	method="POST"
	action="?/createGroup"
	{@attach enhanceAttachment(handleCreateGroupSubmit)}
>
	<input type="hidden" name="quizId" value={quiz.id} />
</form>

{#snippet questionRow(
	q: QuizQuestion,
	itemIndex: number,
	memberIndex: number | null,
	groupSize: number | null
)}
	{const flatIndex = $derived(flatIndexById[q.id] ?? 0)}
	{const prevSlot = $derived(flatQuestionSlots[flatIndex - 1])}
	{const nextSlot = $derived(flatQuestionSlots[flatIndex + 1])}
	{const canMoveUp = $derived(
		memberIndex == null ? prevSlot?.memberIndex === null : memberIndex > 0
	)}
	{const canMoveDown = $derived(
		memberIndex == null ? nextSlot?.memberIndex === null : memberIndex < (groupSize ?? 0) - 1
	)}
	<div
		role="listitem"
		draggable="true"
		ondragstart={(e) => handleQuestionDragStart(e, q.id)}
		ondragover={(e) => handleQuestionDragOver(e, itemIndex, memberIndex)}
		ondrop={handleQuestionDrop}
		ondragend={clearDragState}
		class="flex items-start gap-3 rounded-lg border border-border bg-muted/30 p-4 transition-colors hover:bg-muted/50 {draggingQuestionId ===
		q.id
			? 'opacity-40'
			: ''}"
	>
		<GripVertical class="mt-0.5 size-4 shrink-0 cursor-grab text-muted-foreground" />
		<div class="flex flex-col gap-1">
			<button
				type="button"
				disabled={!canMoveUp}
				onclick={() => moveQuestionInTree(q.id, 'up')}
				class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
			>
				<ChevronUp class="size-4" />
				<span class="sr-only">Move question up</span>
			</button>
			<button
				type="button"
				disabled={!canMoveDown}
				onclick={() => moveQuestionInTree(q.id, 'down')}
				class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
			>
				<ChevronDown class="size-4" />
				<span class="sr-only">Move question down</span>
			</button>
		</div>

		<div class="min-w-0 flex-1">
			<div class="mb-1 flex items-center gap-2">
				<span class="text-sm font-medium text-muted-foreground">Q{flatIndex + 1}</span>
				<Badge variant={questionTypeConfig[q.type]?.variant || 'default'}>
					{questionTypeConfig[q.type]?.label || q.type}
				</Badge>
				{#if q.type !== 'writing' && (scoringEnabled || (q.score ?? 1) !== 1)}
					<Badge variant="outline" class="text-xs">
						{q.score ?? 1}
						{(q.score ?? 1) === 1 ? 'pt' : 'pts'}
					</Badge>
				{/if}
				{#if q.mediaUrl}
					<Badge variant="outline" class="text-xs">Media</Badge>
				{/if}
				{#if q.codeSnippet}
					<Badge variant="outline" class="text-xs">Code</Badge>
				{/if}
			</div>
			<p class="line-clamp-2 text-sm text-foreground">{q.text}</p>
		</div>

		<div class="flex shrink-0 items-center gap-1">
			<Button variant="ghost" size="icon-sm" onclick={() => openEditQuestion(q)}>
				<Pencil class="size-4" />
				<span class="sr-only">Edit question</span>
			</Button>
			<Button variant="ghost" size="icon-sm" onclick={() => handleDeleteClick(q)}>
				<Trash2 class="size-4 text-destructive" />
				<span class="sr-only">Delete question</span>
			</Button>
		</div>
	</div>
{/snippet}

{#snippet compositeRow(
	item: CompositeTreeItem,
	itemIndex: number,
	memberIndex: number | null,
	groupSize: number | null
)}
	{const flatIndex = $derived(flatIndexById[item.question.id] ?? 0)}
	{const prevSlot = $derived(flatQuestionSlots[flatIndex - 1])}
	{const nextSlot = $derived(flatQuestionSlots[flatIndex + 1])}
	{const canMoveUp = $derived(
		memberIndex == null ? prevSlot?.memberIndex === null : memberIndex > 0
	)}
	{const canMoveDown = $derived(
		memberIndex == null ? nextSlot?.memberIndex === null : memberIndex < (groupSize ?? 0) - 1
	)}
	<div
		role="listitem"
		draggable="true"
		ondragstart={(e) => handleQuestionDragStart(e, item.question.id)}
		ondragover={(e) => handleQuestionDragOver(e, itemIndex, memberIndex)}
		ondrop={handleQuestionDrop}
		ondragend={clearDragState}
		class="rounded-lg border border-border bg-muted/30 transition-colors {draggingQuestionId ===
		item.question.id
			? 'opacity-40'
			: ''}"
	>
		<div class="flex items-start gap-3 p-4">
			<GripVertical class="mt-0.5 size-4 shrink-0 cursor-grab text-muted-foreground" />
			<div class="flex flex-col gap-1">
				<button
					type="button"
					disabled={!canMoveUp}
					onclick={() => moveQuestionInTree(item.question.id, 'up')}
					class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
				>
					<ChevronUp class="size-4" />
					<span class="sr-only">Move composite up</span>
				</button>
				<button
					type="button"
					disabled={!canMoveDown}
					onclick={() => moveQuestionInTree(item.question.id, 'down')}
					class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
				>
					<ChevronDown class="size-4" />
					<span class="sr-only">Move composite down</span>
				</button>
			</div>

			<div class="min-w-0 flex-1">
				<div class="mb-1 flex flex-wrap items-center gap-2">
					<span class="text-sm font-medium text-muted-foreground">Q{flatIndex + 1}</span>
					<Badge variant={questionTypeConfig[item.question.type]?.variant || 'default'}>
						{questionTypeConfig[item.question.type]?.label || item.question.type}
					</Badge>
					<Badge variant="secondary" class="text-xs">
						{item.children.length}
						{item.children.length === 1 ? 'sub-question' : 'sub-questions'}
					</Badge>
					{#if item.question.mediaUrl}
						<Badge variant="outline" class="text-xs">Media</Badge>
					{/if}
					{#if item.question.codeSnippet}
						<Badge variant="outline" class="text-xs">Code</Badge>
					{/if}
				</div>
				<p class="line-clamp-2 text-sm text-foreground">{item.question.text}</p>
			</div>

			<div class="flex shrink-0 items-center gap-1">
				<Button variant="ghost" size="icon-sm" onclick={() => openEditQuestion(item.question)}>
					<Pencil class="size-4" />
					<span class="sr-only">Edit composite</span>
				</Button>
				<Button variant="ghost" size="icon-sm" onclick={() => handleDeleteClick(item.question)}>
					<Trash2 class="size-4 text-destructive" />
					<span class="sr-only">Delete composite</span>
				</Button>
			</div>
		</div>

		{#if item.children.length > 0}
			<div class="space-y-1 border-t border-border/60 px-4 pt-3 pb-4 pl-14">
				{#each item.children as child, childIndex (child.id)}
					{@render childRow(child, item.question.id, childIndex, item.children.length)}
				{/each}
			</div>
		{:else}
			<p class="px-4 pb-3 pl-14 text-xs text-muted-foreground">
				No sub-questions yet — add questions and set their composite parent to this one.
			</p>
		{/if}
	</div>
{/snippet}

{#snippet childRow(q: QuizQuestion, parentId: string, childIndex: number, childCount: number)}
	<div class="flex items-start gap-2 rounded-md border border-border/60 bg-background/60 p-3">
		<div class="flex shrink-0 flex-col gap-0.5">
			<button
				type="button"
				disabled={childIndex === 0}
				onclick={() => moveCompositeChild(parentId, q.id, 'up')}
				class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
			>
				<ChevronUp class="size-3.5" />
				<span class="sr-only">Move sub-question up</span>
			</button>
			<button
				type="button"
				disabled={childIndex === childCount - 1}
				onclick={() => moveCompositeChild(parentId, q.id, 'down')}
				class="text-muted-foreground hover:text-foreground disabled:cursor-not-allowed disabled:opacity-30"
			>
				<ChevronDown class="size-3.5" />
				<span class="sr-only">Move sub-question down</span>
			</button>
		</div>
		<div class="min-w-0 flex-1">
			<div class="mb-0.5 flex flex-wrap items-center gap-2">
				<Badge variant={questionTypeConfig[q.type]?.variant || 'default'} class="text-xs">
					{questionTypeConfig[q.type]?.label || q.type}
				</Badge>
				{#if q.type !== 'writing' && q.type !== 'composite' && (scoringEnabled || (q.score ?? 1) !== 1)}
					<Badge variant="outline" class="text-xs">
						{q.score ?? 1}
						{(q.score ?? 1) === 1 ? 'pt' : 'pts'}
					</Badge>
				{/if}
			</div>
			<p class="line-clamp-2 text-sm text-foreground">{q.text}</p>
		</div>
		<div class="flex shrink-0 items-center gap-1">
			<Button variant="ghost" size="icon-sm" onclick={() => openEditQuestion(q)}>
				<Pencil class="size-4" />
				<span class="sr-only">Edit sub-question</span>
			</Button>
			<Button variant="ghost" size="icon-sm" onclick={() => handleDeleteClick(q)}>
				<Trash2 class="size-4 text-destructive" />
				<span class="sr-only">Delete sub-question</span>
			</Button>
		</div>
	</div>
{/snippet}

{#snippet groupSection(item: Extract<TreeItem, { type: 'group' }>, itemIndex: number)}
	{const count = $derived(item.members.length)}
	{const collapsed = $derived(collapsedGroups.has(item.group.id))}
	<div
		role="listitem"
		class="rounded-lg border border-border bg-muted/40 transition-shadow {dropLocation?.kind ===
			'group' && dropLocation.itemIndex === itemIndex
			? 'ring-2 ring-primary'
			: ''}"
		ondragover={(e) => handleGroupDragOver(e, itemIndex, count)}
		ondrop={handleQuestionDrop}
	>
		<div class="flex items-center gap-2 px-3 py-2.5">
			<button
				type="button"
				onclick={() => toggleGroupCollapsed(item.group.id)}
				aria-expanded={!collapsed}
				aria-label="{collapsed ? 'Expand' : 'Collapse'} group {item.group.name}"
				class="cursor-pointer text-muted-foreground hover:text-foreground"
			>
				{#if collapsed}
					<ChevronRight class="size-4" />
				{:else}
					<ChevronDown class="size-4" />
				{/if}
			</button>
			{#if collapsed}
				<Folder class="size-4 shrink-0 text-muted-foreground" />
			{:else}
				<FolderOpen class="size-4 shrink-0 text-muted-foreground" />
			{/if}
			<span class="truncate text-sm font-medium text-foreground">{item.group.name}</span>
			{#if item.group.pinDescription}
				<span title="Description pinned to top on the take page" class="inline-flex shrink-0">
					<Pin class="size-3 text-muted-foreground" aria-hidden="true" />
					<span class="sr-only">Description pinned to top</span>
				</span>
			{/if}
			<Badge variant="secondary" class="text-xs">
				{count}
				{count === 1 ? 'question' : 'questions'}
			</Badge>
			{#if item.group.pickCount}
				<Badge variant="outline" class="text-xs">picks {item.group.pickCount}</Badge>
			{/if}
		</div>
		{#if item.group.description}
			<p
				class="truncate px-3 pb-2 pl-10 text-xs text-muted-foreground"
				title={item.group.description}
			>
				{item.group.description}
			</p>
		{/if}
		{#if !collapsed}
			<div class="space-y-2 pr-3 pb-3 pl-10" role="group">
				{#each item.members as member, j (isCompositeTreeItem(member) ? `c-${member.question.id}` : member.id)}
					{#if isGroupDropAt(itemIndex, j)}
						<div class="pointer-events-none h-0.5 rounded-full bg-primary"></div>
					{/if}
					{#if isCompositeTreeItem(member)}
						{@render compositeRow(member, itemIndex, j, count)}
					{:else}
						{@render questionRow(member, itemIndex, j, count)}
					{/if}
				{/each}
				{#if count > 0 && isGroupDropAt(itemIndex, count)}
					<div class="pointer-events-none h-0.5 rounded-full bg-primary"></div>
				{/if}
				{#if count === 0}
					<p class="text-xs text-muted-foreground">
						Drag questions or composites here to add them to this group.
					</p>
				{/if}
			</div>
		{/if}
	</div>
{/snippet}

<!-- Delete Question Dialog -->
<AlertDialog.Root bind:open={deleteDialogOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>Delete Question</AlertDialog.Title>
			<AlertDialog.Description>
				Are you sure you want to delete this question? This action cannot be undone.
				{#if questionToDelete && questionToDelete.childCount > 0}
					<br /><br />
					This will also delete its {questionToDelete.childCount}
					{questionToDelete.childCount === 1 ? 'sub-question' : 'sub-questions'}.
				{/if}
				<br /><br />
				<span class="font-medium text-foreground">"{questionToDelete?.text}"</span>
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel onclick={() => (questionToDelete = null)}>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action>
				<form
					method="POST"
					action="?/deleteQuestion"
					{@attach enhanceAttachment(handleDeleteQuestionSubmit)}
				>
					<input type="hidden" name="id" value={questionToDelete?.id} />
					<button type="submit" class="w-full text-destructive">Delete</button>
				</form>
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<!-- Question Editor Sheet -->
<QuestionEditorSheet
	bind:open={questionSheetOpen}
	quizId={quiz.id}
	question={editingQuestion}
	orderIndex={quiz.questions.length}
	groups={quiz.groups ?? []}
	composites={compositeOptions}
	library={data.library}
/>
