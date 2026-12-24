<script lang="ts">
	import {
		Card,
		CardContent,
		CardHeader,
		CardTitle,
		CardDescription
	} from '#lib/components/ui/card/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button, buttonVariants } from '#lib/components/ui/button/index.ts';
	import QuestionMedia from '#lib/components/QuestionMedia.svelte';
	import CodeSnippet from '#lib/components/CodeSnippet.svelte';
	import { buildCompositeBlocks } from '#lib/question-selection.ts';
	import { paginationRange } from '#lib/pagination.ts';
	import { resolve } from '$app/paths';
	import {
		CheckCircle2,
		ChevronLeft,
		ChevronRight,
		Eye,
		Hourglass,
		Trophy,
		XCircle
	} from '@lucide/svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const QUESTIONS_PER_PAGE = 10;

	let currentPage = $state(1);
	let reviewSection = $state<HTMLDivElement>();

	// Answer review is paginated by serving block: a composite (shared
	// context + sub-questions) stays together on one page.
	const blocks = $derived(buildCompositeBlocks(data.questions, data.compositeContexts));
	const globalIndexById = $derived(new Map(data.questions.map((q, i) => [q.id, i])));

	let pageCount = $derived(Math.ceil(blocks.length / QUESTIONS_PER_PAGE));
	let pagedBlocks = $derived(
		blocks.slice((currentPage - 1) * QUESTIONS_PER_PAGE, currentPage * QUESTIONS_PER_PAGE)
	);
	let pageItems = $derived(paginationRange(currentPage, pageCount));
	let autoQuestionCount = $derived(data.attempt.totalQuestions - (data.writing?.totalCount ?? 0));

	function reviewFor(questionId: string) {
		return data.writingReviews.find((r) => r.questionId === questionId) ?? null;
	}

	function goToPage(page: number) {
		currentPage = Math.min(Math.max(1, page), pageCount);
		reviewSection?.scrollIntoView({ behavior: 'smooth', block: 'start' });
	}

	function formatDuration(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		return m > 0 ? `${m}m ${s}s` : `${s}s`;
	}

	function isCorrect(question: (typeof data.questions)[number]): boolean {
		const answer = data.attempt.answers[question.id];
		if (question.type === 'ordering') {
			return (
				Array.isArray(answer) &&
				Array.isArray(question.correctAnswer) &&
				answer.length === question.correctAnswer.length &&
				question.correctAnswer.every((c, index) => (answer as string[])[index] === c)
			);
		}
		if (Array.isArray(question.correctAnswer)) {
			return (
				Array.isArray(answer) &&
				answer.length === question.correctAnswer.length &&
				question.correctAnswer.every((c) => (answer as string[]).includes(c))
			);
		}
		if (typeof answer === 'string' && typeof question.correctAnswer === 'string') {
			return answer.trim().toLowerCase() === question.correctAnswer.trim().toLowerCase();
		}
		return false;
	}

	function optionText(question: (typeof data.questions)[number], id: string): string {
		return question.options?.find((o) => o.id === id)?.text ?? id;
	}

	function formatAnswer(question: (typeof data.questions)[number], answer: unknown): string {
		if (answer == null || answer === '') return 'No answer';
		if (Array.isArray(answer)) {
			const separator = question.type === 'ordering' ? ' → ' : ', ';
			return answer.map((id) => optionText(question, String(id))).join(separator) || 'No answer';
		}
		if (question.type === 'mcq_single') return optionText(question, String(answer));
		if (question.type === 'true_false') return String(answer) === 'true' ? 'True' : 'False';
		return String(answer);
	}

	function formatCorrectAnswer(question: (typeof data.questions)[number]): string {
		return formatAnswer(question, question.correctAnswer);
	}

	function questionNumber(question: (typeof data.questions)[number]): number {
		return (globalIndexById.get(question.id) ?? 0) + 1;
	}
</script>

<svelte:head>
	<title>Results — {data.quizTitle}</title>
</svelte:head>

<div class="mx-auto max-w-2xl px-4 py-10">
	{#if data.isPreview}
		<div
			class="mb-4 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm text-primary"
		>
			<Eye class="size-4 shrink-0" />
			<span>Preview result — this attempt was not recorded.</span>
		</div>
	{/if}
	<Card>
		<CardHeader class="text-center">
			<div class="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary">
				<Trophy class="size-6 text-primary-foreground" />
			</div>
			<CardTitle class="text-2xl">Quiz Complete!</CardTitle>
			<CardDescription>{data.quizTitle}</CardDescription>
		</CardHeader>
		<CardContent class="space-y-4 text-center">
			<div class="text-4xl font-bold">{data.percentage}%</div>
			<p class="text-muted-foreground">
				You scored {data.finalScore} out of {data.finalTotal}
			</p>
			{#if autoQuestionCount > 0}
				<p class="text-sm text-muted-foreground">
					Correct answers: {data.attempt.correctCount} of {autoQuestionCount}
				</p>
			{/if}
			{#if data.writing && data.writing.status === 'pending'}
				<div
					class="mx-auto flex w-fit items-center gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-sm text-amber-700 dark:text-amber-400"
				>
					<Hourglass class="size-4 shrink-0" />
					<span>
						{data.writing.pendingCount} of {data.writing.totalCount} writing
						{data.writing.pendingCount === 1 ? 'answer is' : 'answers are'} pending review — your final
						score may increase once graded.
					</span>
				</div>
			{/if}
			<p class="text-sm text-muted-foreground">
				Time taken: {formatDuration(data.attempt.timeTakenSeconds)}
			</p>
		</CardContent>
	</Card>

	{#if data.revealAnswers && blocks.length > 0}
		<div class="mt-8 space-y-4" bind:this={reviewSection}>
			<h2 class="text-lg font-semibold">Answer Review</h2>
			{#each pagedBlocks as block (block.id)}
				{#if block.isComposite && block.context}
					<Card class="border-dashed">
						<CardHeader>
							<CardTitle class="text-base leading-snug text-muted-foreground">
								Shared context
							</CardTitle>
						</CardHeader>
						<CardContent class="space-y-2 text-sm">
							<p class="leading-relaxed">{block.context.text}</p>
							<QuestionMedia mediaUrl={block.context.mediaUrl} />
							<CodeSnippet code={block.context.codeSnippet} />
						</CardContent>
					</Card>
				{/if}
				{#each block.questions as question (question.id)}
					{const correct = $derived(isCorrect(question))}
					{const review = $derived(question.type === 'writing' ? reviewFor(question.id) : null)}
					{const number = $derived(questionNumber(question))}
					<Card>
						<CardHeader>
							<div class="flex items-start justify-between gap-2">
								<CardTitle class="text-base leading-snug">
									<span class="text-muted-foreground">{number}.</span>
									{question.text}
								</CardTitle>
								{#if review}
									{#if review.status === 'graded'}
										<Badge variant="secondary" class="shrink-0 gap-1">
											<CheckCircle2 class="h-3.5 w-3.5" />
											{review.score} / {review.maxScore}
										</Badge>
									{:else}
										<Badge variant="outline" class="shrink-0 gap-1">
											<Hourglass class="h-3.5 w-3.5" />
											Pending review
										</Badge>
									{/if}
								{:else if correct}
									<Badge variant="secondary" class="shrink-0 gap-1">
										<CheckCircle2 class="h-3.5 w-3.5" />
										Correct
									</Badge>
								{:else}
									<Badge variant="destructive" class="shrink-0 gap-1">
										<XCircle class="h-3.5 w-3.5" />
										Incorrect
									</Badge>
								{/if}
							</div>
						</CardHeader>
						<CardContent class="space-y-2 text-sm">
							<QuestionMedia mediaUrl={question.mediaUrl} />
							<CodeSnippet code={question.codeSnippet} />
							<p>
								<span class="font-medium">Your answer:</span>
								{formatAnswer(question, data.attempt.answers[question.id])}
							</p>
							{#if review?.feedback}
								<p>
									<span class="font-medium">Feedback:</span>
									{review.feedback}
								</p>
							{/if}
							{#if question.type !== 'writing'}
								<p>
									<span class="font-medium">
										{question.type === 'ordering' ? 'Correct order:' : 'Correct answer:'}
									</span>
									{formatCorrectAnswer(question)}
								</p>
							{/if}
							{#if question.explanation}
								<p class="text-muted-foreground">{question.explanation}</p>
							{/if}
						</CardContent>
					</Card>
				{/each}
			{/each}
			{#if pageCount > 1}
				<nav class="flex items-center justify-center gap-1.5 pt-2" aria-label="Answer review pages">
					<Button
						variant="outline"
						size="sm"
						class="min-h-9 gap-1"
						disabled={currentPage === 1}
						onclick={() => goToPage(currentPage - 1)}
					>
						<ChevronLeft class="size-4" />
						Previous
					</Button>
					{#each pageItems as item, index (index)}
						{#if item === 'ellipsis'}
							<span class="px-1 text-muted-foreground">…</span>
						{:else}
							<Button
								variant={item === currentPage ? 'default' : 'outline'}
								size="sm"
								class="min-h-9 min-w-9"
								aria-current={item === currentPage ? 'page' : undefined}
								onclick={() => goToPage(item)}
							>
								{item}
							</Button>
						{/if}
					{/each}
					<Button
						variant="outline"
						size="sm"
						class="min-h-9 gap-1"
						disabled={currentPage === pageCount}
						onclick={() => goToPage(currentPage + 1)}
					>
						Next
						<ChevronRight class="size-4" />
					</Button>
				</nav>
			{/if}
		</div>
	{/if}

	<div class="mt-8 flex justify-center gap-3">
		{#if data.isPreview}
			<a
				href={resolve('/admin/quizzes/[id]/edit', { id: data.quizId })}
				class={buttonVariants({ variant: 'outline', class: 'min-h-11' })}
			>
				Back to quiz editor
			</a>
		{/if}

		<a
			href={resolve('/(public)/quizzes')}
			class={buttonVariants({ variant: 'outline', class: 'min-h-11' })}
		>
			Browse more quizzes
		</a>
	</div>
</div>
