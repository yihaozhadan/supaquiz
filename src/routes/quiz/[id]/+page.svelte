<script lang="ts">
	import { type SubmitFunction } from '$app/forms';
	import { enhanceAttachment } from '#lib/enhance-attachment.ts';
	import {
		Card,
		CardContent,
		CardHeader,
		CardTitle,
		CardDescription
	} from '#lib/components/ui/card/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import QuestionMedia from '#lib/components/QuestionMedia.svelte';
	import { buildCompositeBlocks } from '#lib/question-selection.ts';
	import { Clock, Eye, FileQuestion, Lock, Loader2, ShieldAlert } from '@lucide/svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let isSubmitting = $state(false);

	const handleSubmit: SubmitFunction = () => {
		isSubmitting = true;
		return async ({ update }) => {
			await update();
			isSubmitting = false;
		};
	};

	const blockedMessages: Record<string, string> = {
		not_started: 'This quiz has not started yet. Please check back later.',
		expired: 'This quiz has expired and is no longer accepting submissions.',
		full: 'This quiz has reached its maximum number of participants.',
		inactive: 'This quiz is not currently active.'
	};

	const blockedMessage = $derived.by(() => {
		if (data.availability.available) return null;
		if (data.availability.reason === 'not_started' && data.quiz.activateAt) {
			return `This quiz is scheduled to open on ${new Date(data.quiz.activateAt).toLocaleString()}.`;
		}
		return blockedMessages[data.availability.reason] ?? 'This quiz is not available.';
	});

	const passwordVerified = $derived(data.passwordVerified || form?.passwordOk === true);

	const trueFalseOptions = [
		{ id: 'true', text: 'True' },
		{ id: 'false', text: 'False' }
	];

	function isCorrectOption(
		question: (typeof data.questions)[number],
		option: { id: string; text: string; isCorrect?: boolean }
	): boolean {
		if (question.type === 'true_false') {
			return question.correctAnswer === option.id;
		}
		if (Array.isArray(question.correctAnswer)) {
			return question.correctAnswer.includes(option.id);
		}
		return question.correctAnswer === option.id;
	}

	// View-only mode lists every question; composite parents become a shared
	// context card and their sub-questions keep answering independently.
	const viewBlocks = $derived(
		buildCompositeBlocks(
			data.questions.filter((q) => q.type !== 'composite'),
			data.questions.filter((q) => q.type === 'composite')
		)
	);
	const viewNumberById = $derived(
		new Map(
			data.questions.filter((q) => q.type !== 'composite').map((q, i) => [q.id, i + 1] as const)
		)
	);
</script>

<svelte:head>
	<title>{data.quiz.title} — SupaQuiz</title>
</svelte:head>

<div class="mx-auto flex min-h-screen max-w-lg flex-col justify-center px-4 py-10">
	{#if data.preview}
		<div
			class="mb-4 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm text-primary"
		>
			<Eye class="size-4 shrink-0" />
			<span>Preview mode — submissions won't be recorded.</span>
		</div>
	{/if}
	{#if !data.availability.available && !data.viewOnly}
		<Card>
			<CardHeader class="text-center">
				<div class="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-muted">
					<ShieldAlert class="size-6 text-muted-foreground" />
				</div>
				<CardTitle>{data.quiz.title}</CardTitle>
				<CardDescription>
					{blockedMessage}
				</CardDescription>
			</CardHeader>
		</Card>
	{:else if data.passwordRequired && !passwordVerified}
		<Card>
			<CardHeader class="text-center">
				<div class="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary">
					<Lock class="size-6 text-primary-foreground" />
				</div>
				<CardTitle>{data.quiz.title}</CardTitle>
				<CardDescription>This quiz is password protected.</CardDescription>
			</CardHeader>
			<CardContent>
				<form
					method="POST"
					action="?/password"
					class="space-y-4"
					{@attach enhanceAttachment(handleSubmit)}
				>
					<div class="space-y-2">
						<Label for="password">Password</Label>
						<Input
							id="password"
							name="password"
							type="password"
							required
							placeholder="Enter quiz password"
							disabled={isSubmitting}
						/>
					</div>

					{#if form?.passwordError}
						<div
							role="alert"
							class="rounded-md border border-destructive/20 bg-destructive/10 px-4 py-3 text-center text-sm text-destructive"
						>
							{form.passwordError}
						</div>
					{/if}

					<Button type="submit" class="min-h-11 w-full" disabled={isSubmitting}>
						{#if isSubmitting}
							<Loader2 class="size-4 animate-spin" />
						{/if}
						Continue
					</Button>
				</form>
			</CardContent>
		</Card>
	{:else if data.viewOnly}
		<div class="space-y-6">
			<Card>
				<CardHeader class="text-center">
					<div
						class="mx-auto mb-2 flex h-12 w-12 items-center justify-center rounded-xl bg-primary"
					>
						<Eye class="size-6 text-primary-foreground" />
					</div>
					<CardTitle class="text-2xl">{data.quiz.title}</CardTitle>
					<CardDescription>{data.quiz.description}</CardDescription>
					<div
						class="flex flex-wrap items-center justify-center gap-x-4 gap-y-1.5 pt-2 text-sm text-muted-foreground"
					>
						<span class="inline-flex items-center gap-1.5">
							<FileQuestion class="h-4 w-4" />
							{data.quiz.questionCount}
							{data.quiz.questionCount === 1 ? 'question' : 'questions'}
						</span>
						{#if data.quiz.timeLimitSeconds}
							<span class="inline-flex items-center gap-1.5">
								<Clock class="h-4 w-4" />
								{Math.round(data.quiz.timeLimitSeconds / 60)} min
							</span>
						{/if}
					</div>
				</CardHeader>
				<CardContent>
					<div class="rounded-md bg-muted p-4 text-center text-sm text-muted-foreground">
						This quiz has expired and is no longer accepting submissions. The creator has made the
						questions and answers visible for reference.
					</div>
				</CardContent>
			</Card>

			{#each viewBlocks as block (block.id)}
				{#if block.isComposite && block.context}
					<Card class="border-dashed">
						<CardHeader>
							<CardTitle class="text-base text-muted-foreground">Shared context</CardTitle>
							<CardDescription>{block.context.text}</CardDescription>
						</CardHeader>
						<CardContent class="space-y-4">
							<QuestionMedia mediaUrl={block.context.mediaUrl} />
							{#if block.context.codeSnippet}
								<pre class="overflow-x-auto rounded-md bg-muted p-3 text-sm"><code
										>{block.context.codeSnippet}</code
									></pre>
							{/if}
						</CardContent>
					</Card>
				{/if}
				{#each block.questions as question (question.id)}
					{@render questionCard(question, viewNumberById.get(question.id) ?? 0)}
				{/each}
			{/each}
		</div>
	{:else}
		<Card>
			<CardHeader>
				<CardTitle class="text-2xl">{data.quiz.title}</CardTitle>
				<CardDescription>{data.quiz.description}</CardDescription>
				<div
					class="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 text-sm text-muted-foreground"
				>
					<span class="inline-flex items-center gap-1.5">
						<FileQuestion class="h-4 w-4" />
						{data.quiz.questionCount}
						{data.quiz.questionCount === 1 ? 'question' : 'questions'}
					</span>
					{#if data.quiz.timeLimitSeconds}
						<span class="inline-flex items-center gap-1.5">
							<Clock class="h-4 w-4" />
							{Math.round(data.quiz.timeLimitSeconds / 60)} min
						</span>
					{/if}
				</div>
				{#if data.quiz.questionCount < data.quiz.poolQuestionCount}
					<p class="pt-1 text-xs text-muted-foreground">
						Questions are randomly selected from a pool of {data.quiz.poolQuestionCount}.
					</p>
				{/if}
			</CardHeader>
			<CardContent>
				<form
					method="POST"
					action="?/intake"
					class="space-y-4"
					{@attach enhanceAttachment(handleSubmit)}
				>
					{#if data.preview}
						<input type="hidden" name="preview" value="1" />
					{/if}
					{#each data.quiz.intakeFormSchema as field (field.name)}
						<div class="space-y-2">
							<Label for={field.name}>
								{field.name}{field.required ? ' *' : ''}
							</Label>
							<Input
								id={field.name}
								name={field.name}
								type={field.type === 'email'
									? 'email'
									: field.type === 'number'
										? 'number'
										: 'text'}
								required={field.required}
								disabled={isSubmitting}
							/>
						</div>
					{/each}

					{#if form?.intakeError}
						<div
							role="alert"
							class="rounded-md border border-destructive/20 bg-destructive/10 px-4 py-3 text-center text-sm text-destructive"
						>
							{form.intakeError}
						</div>
					{/if}

					<Button type="submit" class="min-h-11 w-full" disabled={isSubmitting}>
						{#if isSubmitting}
							<Loader2 class="size-4 animate-spin" />
						{/if}
						Start Quiz
					</Button>
				</form>
			</CardContent>
		</Card>
	{/if}
</div>

{#snippet questionCard(question: (typeof data.questions)[number], number: number)}
	<Card>
		<CardHeader>
			<CardTitle class="text-lg">Question {number}</CardTitle>
			<CardDescription>{question.text}</CardDescription>
		</CardHeader>
		<CardContent class="space-y-4">
			<QuestionMedia mediaUrl={question.mediaUrl} />

			{#if question.codeSnippet}
				<pre class="overflow-x-auto rounded-md bg-muted p-3 text-sm"><code
						>{question.codeSnippet}</code
					></pre>
			{/if}

			{#if question.type === 'writing'}
				<div class="space-y-2">
					<Label>Answer</Label>
					<p class="rounded-md border p-3 text-sm text-muted-foreground">
						Writing answers are graded manually, so no correct answer is published.
					</p>
				</div>
			{:else if question.type === 'true_false'}
				<div class="space-y-2">
					{#each trueFalseOptions as option (option.id)}
						<label
							class="flex items-center gap-3 rounded-md border p-3 {isCorrectOption(
								question,
								option
							)
								? 'border-green-500 bg-green-500/10'
								: 'border-border'}"
						>
							<input
								type="radio"
								checked={isCorrectOption(question, option)}
								disabled
								class="h-4 w-4"
							/>
							<span>{option.text}</span>
						</label>
					{/each}
				</div>
			{:else if question.type === 'ordering' && question.options}
				<div class="space-y-2">
					<Label>Correct order</Label>
					<ol class="space-y-2">
						{#each Array.isArray(question.correctAnswer) ? question.correctAnswer : [] as optionId, index (optionId)}
							{const option = $derived(question.options?.find((o) => o.id === optionId))}
							<li
								class="flex items-center gap-3 rounded-md border border-green-500 bg-green-500/10 p-3"
							>
								<span
									class="flex size-6 shrink-0 items-center justify-center rounded-full bg-green-500/15 text-xs font-semibold text-green-700 dark:text-green-300"
								>
									{index + 1}
								</span>
								<span>{option?.text ?? optionId}</span>
							</li>
						{/each}
					</ol>
				</div>
			{:else if question.options}
				<div class="space-y-2">
					{#each question.options as option (option.id)}
						<label
							class="flex items-center gap-3 rounded-md border p-3 {isCorrectOption(
								question,
								option
							)
								? 'border-green-500 bg-green-500/10'
								: 'border-border'}"
						>
							<input
								type={question.type === 'mcq_multi' ? 'checkbox' : 'radio'}
								checked={isCorrectOption(question, option)}
								disabled
								class="h-4 w-4"
							/>
							<span>{option.text}</span>
						</label>
					{/each}
				</div>
			{/if}

			{#if question.explanation}
				<div class="text-sm text-muted-foreground">
					<strong>Explanation:</strong>
					{question.explanation}
				</div>
			{/if}
		</CardContent>
	</Card>
{/snippet}
