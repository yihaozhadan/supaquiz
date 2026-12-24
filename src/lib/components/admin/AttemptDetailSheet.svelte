<script lang="ts">
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Separator } from '#lib/components/ui/separator/index.ts';
	import QuestionMedia from '#lib/components/QuestionMedia.svelte';
	import { Check, X, Clock, Hourglass, User, Mail, Trophy, Percent } from '@lucide/svelte';
	import {
		finalPercentage,
		finalScore,
		finalTotal,
		type WritingAnswerReview,
		type WritingReviewInfo
	} from '#lib/writing-review.ts';
	import { buildCompositeBlocks } from '#lib/question-selection.ts';

	type QuestionType =
		'mcq_single' | 'mcq_multi' | 'true_false' | 'writing' | 'ordering' | 'composite';

	interface QuestionOption {
		id?: string;
		text: string;
		isCorrect: boolean;
	}

	interface DetailQuestion {
		id: string;
		type: QuestionType;
		text: string;
		mediaUrl: string | null;
		options: QuestionOption[] | null;
		correctAnswer: unknown;
		explanation: string | null;
		orderIndex: number;
		/** Set on sub-questions: id of the parent composite context row. */
		parentId?: string | null;
	}

	interface AttemptDetailData {
		id: string;
		participantName: string;
		participantEmail: string;
		intakeFormData: unknown;
		answers: unknown;
		score: number;
		correctCount?: number | null;
		maxScore?: number | null;
		totalQuestions: number;
		timeTakenSeconds: number;
		submittedAt: Date | string;
		/** Manual review state of the attempt's writing answers, if any. */
		writing?: WritingReviewInfo | null;
		/** Per-answer review state for the attempt's writing answers. */
		reviews?: WritingAnswerReview[] | null;
		questions: DetailQuestion[];
	}

	let {
		open = $bindable(false),
		attempt = null,
		revealAnswers = false
	}: {
		open?: boolean;
		attempt?: AttemptDetailData | null;
		revealAnswers?: boolean;
	} = $props();

	function formatTime(seconds: number): string {
		if (seconds < 60) return `${seconds}s`;
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		return s > 0 ? `${m}m ${s}s` : `${m}m`;
	}

	function formatDateTime(date: Date | string): string {
		return new Date(date).toLocaleString();
	}

	/**
	 * Normalize the stored answers payload into a map of questionId -> answer value.
	 * Tolerates object, array-of-{questionId,value}, and array-of-{questionId,answer} shapes.
	 */
	function normalizeAnswers(answers: unknown): Record<string, unknown> {
		if (answers == null) return {};
		if (typeof answers === 'object' && !Array.isArray(answers)) {
			return answers as Record<string, unknown>;
		}
		if (Array.isArray(answers)) {
			const map: Record<string, unknown> = {};
			for (const entry of answers) {
				if (entry && typeof entry === 'object') {
					const rec = entry as Record<string, unknown>;
					const qid = rec.questionId ?? rec.question_id ?? rec.id;
					const val = rec.answer ?? rec.value ?? rec.response;
					if (qid != null) map[String(qid)] = val;
				}
			}
			return map;
		}
		return {};
	}

	function optionText(options: QuestionOption[] | null, optionId: unknown): string {
		if (!options || optionId == null) return String(optionId ?? '');
		const found = options.find((o) => o.id === optionId);
		return found ? found.text : String(optionId);
	}

	function formatAnswer(question: DetailQuestion, answer: unknown): string {
		if (answer == null || answer === '') return '—';
		if (question.type === 'mcq_multi' || question.type === 'ordering') {
			const ids = Array.isArray(answer) ? answer : [answer];
			const separator = question.type === 'ordering' ? ' → ' : ', ';
			return (
				ids
					.map((id) => optionText(question.options, id))
					.filter(Boolean)
					.join(separator) || '—'
			);
		}
		if (question.type === 'mcq_single') {
			return optionText(question.options, answer);
		}
		return String(answer);
	}

	function formatCorrect(question: DetailQuestion): string {
		const correct = question.correctAnswer;
		if (correct == null) return '—';
		if (question.type === 'mcq_multi' || question.type === 'ordering') {
			const ids = Array.isArray(correct) ? correct : [correct];
			const separator = question.type === 'ordering' ? ' → ' : ', ';
			return (
				ids
					.map((id) => optionText(question.options, id))
					.filter(Boolean)
					.join(separator) || '—'
			);
		}
		if (question.type === 'mcq_single') {
			return optionText(question.options, correct);
		}
		return String(correct);
	}

	/** Best-effort guess whether the participant's answer is correct, for the breakdown. */
	function isAnswerCorrect(question: DetailQuestion, answer: unknown): boolean {
		const correct = question.correctAnswer;
		if (answer == null) return false;
		// Writing answers are never auto-graded; their badge reflects review state.
		if (question.type === 'writing') return false;
		if (question.type === 'true_false') {
			return String(answer).toLowerCase() === String(correct).toLowerCase();
		}
		if (question.type === 'mcq_single') {
			return String(answer) === String(correct);
		}
		if (question.type === 'ordering') {
			const a = Array.isArray(answer) ? answer.map(String) : [];
			const c = Array.isArray(correct) ? correct.map(String) : [];
			return a.length === c.length && a.every((v, i) => v === c[i]);
		}
		if (question.type === 'mcq_multi') {
			const a = Array.isArray(answer) ? [...answer].map(String).sort() : [String(answer)];
			const c = Array.isArray(correct) ? [...correct].map(String).sort() : [String(correct)];
			return a.length === c.length && a.every((v, i) => v === c[i]);
		}
		return false;
	}

	let intakeEntries = $derived.by(() => {
		const raw = attempt?.intakeFormData;
		if (raw == null) return [];
		if (Array.isArray(raw)) {
			return raw
				.filter(
					(e): e is { field: string; value: string } =>
						!!e && typeof e === 'object' && 'field' in e && 'value' in e
				)
				.map((e) => ({ field: e.field, value: String(e.value) }));
		}
		if (typeof raw === 'object') {
			return Object.entries(raw as Record<string, unknown>).map(([field, value]) => ({
				field,
				value: String(value)
			}));
		}
		return [];
	});

	let answersMap = $derived(normalizeAnswers(attempt?.answers));
	let sortedQuestions = $derived(
		[...(attempt?.questions ?? [])].sort((a, b) => a.orderIndex - b.orderIndex)
	);
	// Composite parents carry shared context (no answer of their own); their
	// sub-questions render under a context card, matching the take page.
	let questionBlocks = $derived(
		buildCompositeBlocks(
			sortedQuestions.filter((q) => q.type !== 'composite'),
			sortedQuestions.filter((q) => q.type === 'composite')
		)
	);
	// Display numbering counts answerable questions only.
	let questionNumberById = $derived(
		new Map(
			sortedQuestions.filter((q) => q.type !== 'composite').map((q, i) => [q.id, i + 1] as const)
		)
	);
	let percentage = $derived(
		attempt
			? finalPercentage({
					score: attempt.score,
					maxScore: attempt.maxScore ?? null,
					totalQuestions: attempt.totalQuestions,
					writing: attempt.writing ?? undefined
				})
			: 0
	);
	let correctCount = $derived(attempt ? (attempt.correctCount ?? attempt.score) : 0);
	let autoQuestionCount = $derived(
		attempt ? attempt.totalQuestions - (attempt.writing?.totalCount ?? 0) : 0
	);

	function reviewFor(questionId: string): WritingAnswerReview | null {
		return attempt?.reviews?.find((r) => r.questionId === questionId) ?? null;
	}
</script>

{#snippet answerRow(q: DetailQuestion)}
	{const answer = $derived(answersMap[q.id])}
	{const correct = $derived(isAnswerCorrect(q, answer))}
	{const review = $derived(q.type === 'writing' ? reviewFor(q.id) : null)}
	<li class="rounded-lg border border-border p-3">
		<div class="flex items-start justify-between gap-2">
			<p class="text-sm font-medium text-foreground">
				<span class="text-muted-foreground">{questionNumberById.get(q.id) ?? ''}.</span>
				{q.text}
			</p>
			{#if review}
				{#if review.status === 'graded'}
					<Badge variant="default" class="shrink-0">
						<Check class="mr-1 size-3" />{review.score} / {review.maxScore}
					</Badge>
				{:else}
					<Badge variant="outline" class="shrink-0">
						<Hourglass class="mr-1 size-3" />Pending review
					</Badge>
				{/if}
			{:else if revealAnswers}
				<Badge variant={correct ? 'default' : 'destructive'} class="shrink-0">
					{#if correct}
						<Check class="mr-1 size-3" />Correct
					{:else}
						<X class="mr-1 size-3" />Incorrect
					{/if}
				</Badge>
			{/if}
		</div>
		{#if q.mediaUrl}
			<div class="mt-2">
				<QuestionMedia mediaUrl={q.mediaUrl} />
			</div>
		{/if}
		<div class="mt-2 space-y-1 text-sm">
			<div class="flex gap-2">
				<span class="shrink-0 text-muted-foreground">Answer:</span>
				<span class="text-foreground">{formatAnswer(q, answer)}</span>
			</div>
			{#if review?.feedback}
				<div class="flex gap-2">
					<span class="shrink-0 text-muted-foreground">Feedback:</span>
					<span class="text-foreground">{review.feedback}</span>
				</div>
			{/if}
			{#if q.type !== 'writing' && revealAnswers}
				<div class="flex gap-2">
					<span class="shrink-0 text-muted-foreground">Correct:</span>
					<span class="font-medium text-foreground">
						{formatCorrect(q)}
					</span>
				</div>
				{#if q.explanation}
					<div class="flex gap-2">
						<span class="shrink-0 text-muted-foreground">Explanation:</span>
						<span class="text-foreground">{q.explanation}</span>
					</div>
				{/if}
			{/if}
		</div>
	</li>
{/snippet}

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="overflow-y-auto sm:max-w-xl">
		<Sheet.Header>
			<Sheet.Title>Attempt Details</Sheet.Title>
			<Sheet.Description>
				Submitted {attempt ? formatDateTime(attempt.submittedAt) : ''}
			</Sheet.Description>
		</Sheet.Header>

		{#if attempt}
			<div class="space-y-6 px-4 pb-6">
				<!-- Score summary -->
				<div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
					<div class="rounded-lg border border-border bg-muted/40 p-3 text-center">
						<Trophy class="mx-auto size-4 text-muted-foreground" />
						<p class="mt-1 text-xs text-muted-foreground">Score</p>
						<p class="text-lg font-bold text-foreground">
							{finalScore(attempt)}/{finalTotal(attempt)}
						</p>
					</div>
					<div class="rounded-lg border border-border bg-muted/40 p-3 text-center">
						<Check class="mx-auto size-4 text-muted-foreground" />
						<p class="mt-1 text-xs text-muted-foreground">Correct</p>
						<p class="text-lg font-bold text-foreground">
							{correctCount}/{autoQuestionCount}
						</p>
					</div>
					<div class="rounded-lg border border-border bg-muted/40 p-3 text-center">
						<Percent class="mx-auto size-4 text-muted-foreground" />
						<p class="mt-1 text-xs text-muted-foreground">Percentage</p>
						<p class="text-lg font-bold text-foreground">{percentage}%</p>
					</div>
					<div class="rounded-lg border border-border bg-muted/40 p-3 text-center">
						<Clock class="mx-auto size-4 text-muted-foreground" />
						<p class="mt-1 text-xs text-muted-foreground">Time</p>
						<p class="text-lg font-bold text-foreground">
							{formatTime(attempt.timeTakenSeconds)}
						</p>
					</div>
				</div>

				<!-- Participant info -->
				<div class="space-y-2">
					<h3 class="text-sm font-semibold text-foreground">Participant</h3>
					<div class="space-y-1.5 text-sm">
						<div class="flex items-center gap-2 text-foreground">
							<User class="size-4 text-muted-foreground" />
							{attempt.participantName}
						</div>
						{#if attempt.participantEmail}
							<div class="flex items-center gap-2 text-foreground">
								<Mail class="size-4 text-muted-foreground" />
								{attempt.participantEmail}
							</div>
						{/if}
					</div>
					{#if intakeEntries.length > 0}
						<dl class="mt-2 space-y-1 text-sm">
							{#each intakeEntries as entry (entry.field)}
								<div class="flex justify-between gap-4">
									<dt class="text-muted-foreground">{entry.field}</dt>
									<dd class="text-right text-foreground">{entry.value}</dd>
								</div>
							{/each}
						</dl>
					{/if}
				</div>

				<Separator />

				<!-- Answer breakdown -->
				<div class="space-y-4">
					<h3 class="text-sm font-semibold text-foreground">Answer Breakdown</h3>
					{#if sortedQuestions.filter((q) => q.type !== 'composite').length === 0}
						<p class="text-sm text-muted-foreground">No questions available for this quiz.</p>
					{:else}
						<ol class="space-y-4">
							{#each questionBlocks as block (block.id)}
								{#if block.isComposite && block.context}
									<li class="rounded-lg border border-dashed border-border bg-muted/30 p-3">
										<p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
											Shared context
										</p>
										<p class="mt-1 text-sm text-foreground">{block.context.text}</p>
										{#if block.context.mediaUrl}
											<div class="mt-2">
												<QuestionMedia mediaUrl={block.context.mediaUrl} />
											</div>
										{/if}
									</li>
								{/if}
								{#each block.questions as q (q.id)}
									{@render answerRow(q)}
								{/each}
							{/each}
						</ol>
					{/if}
				</div>
			</div>
		{/if}
	</Sheet.Content>
</Sheet.Root>
