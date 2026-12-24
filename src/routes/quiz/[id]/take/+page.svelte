<script lang="ts">
	import { type SubmitFunction } from '$app/forms';
	import { enhanceAttachment } from '#lib/enhance-attachment.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Card, CardContent, CardHeader, CardTitle } from '#lib/components/ui/card/index.ts';
	import QuestionMedia from '#lib/components/QuestionMedia.svelte';
	import type { SectionGroup } from '#lib/question-selection.ts';
	import {
		ChevronDown,
		ChevronLeft,
		ChevronRight,
		ChevronUp,
		Clock,
		Eye,
		GripVertical,
		Loader2
	} from '@lucide/svelte';
	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	// Snapshots taken once at mount: the saved draft and the countdown start
	// value must not be recomputed when `data` refreshes (autosave, preview
	// navigation), which would clobber the participant's in-progress edits or
	// reset the timer.
	function initialAnswers(): Record<string, unknown> {
		return { ...data.draftAnswers };
	}

	function initialTimeLeft(): number | null {
		return data.quiz.timeLimitSeconds
			? Math.max(0, data.quiz.timeLimitSeconds - Math.round((Date.now() - data.startedAt) / 1000))
			: null;
	}

	let currentIndex = $state(0);
	let answers = $state<Record<string, unknown>>(initialAnswers());
	let isSubmitting = $state(false);
	let submitForm: HTMLFormElement;

	const handleSubmit: SubmitFunction = () => {
		isSubmitting = true;
		return async ({ update }) => {
			await update();
			isSubmitting = false;
		};
	};

	// Serving blocks: a single question, or a composite (shared context plus
	// its sub-questions) which is always one step/page item.
	const blocks = $derived(data.blocks);
	const totalBlocks = $derived(blocks.length);
	const currentBlock = $derived(blocks[currentIndex]);
	const showAllOnOnePage = $derived(data.quiz.questionDisplayMode === 'all_on_one_page');
	// Group of the current block (one-at-a-time mode), used to render its
	// description above the block. null when ungrouped or unknown.
	const currentGroup = $derived(
		currentBlock?.groupId ? (data.groups.find((g) => g.id === currentBlock.groupId) ?? null) : null
	);
	// Served composite blocks per group: when a group has several composites,
	// each one repeats the group description as a top sticker on the one-page
	// view so the shared instructions stay visible next to every passage.
	const compositeCountByGroup = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const block of blocks) {
			if (block.isComposite && block.groupId) {
				counts[block.groupId] = (counts[block.groupId] ?? 0) + 1;
			}
		}
		return counts;
	});
	function compositeGroupSticker(block: (typeof data.blocks)[number]): SectionGroup | null {
		if (!showAllOnOnePage || !block.isComposite || !block.groupId) return null;
		const group = data.groups.find((g) => g.id === block.groupId) ?? null;
		if (!group?.description || (compositeCountByGroup[block.groupId] ?? 0) < 2) return null;
		return group;
	}

	let timeLeft = $state(initialTimeLeft());

	function formatTime(seconds: number): string {
		const m = Math.floor(seconds / 60);
		const s = seconds % 60;
		return `${m}:${s.toString().padStart(2, '0')}`;
	}

	function setSingleAnswer(questionId: string, value: string) {
		answers[questionId] = value;
	}

	let advanceTimer: ReturnType<typeof setTimeout> | null = null;

	function selectSingleOption(questionId: string, optionId: string) {
		setSingleAnswer(questionId, optionId);
		if (showAllOnOnePage || currentIndex >= totalBlocks - 1) return;
		if (advanceTimer) clearTimeout(advanceTimer);
		const fromIndex = currentIndex;
		advanceTimer = setTimeout(() => {
			advanceTimer = null;
			if (currentIndex === fromIndex) goNext();
		}, 300);
	}

	$effect(() => {
		return () => {
			if (advanceTimer) clearTimeout(advanceTimer);
		};
	});

	function toggleMultiAnswer(questionId: string, optionId: string, checked: boolean) {
		const current = Array.isArray(answers[questionId])
			? [...(answers[questionId] as string[])]
			: [];
		if (checked) {
			if (!current.includes(optionId)) current.push(optionId);
		} else {
			const idx = current.indexOf(optionId);
			if (idx >= 0) current.splice(idx, 1);
		}
		answers[questionId] = current;
	}

	const trueFalseOptions = [
		{ id: 'true', text: 'True' },
		{ id: 'false', text: 'False' }
	];

	type OrderingQuestion = (typeof data.questions)[number];

	function orderingOptionIds(question: OrderingQuestion): string[] {
		return (question.options ?? [])
			.map((option) => option.id)
			.filter((id): id is string => typeof id === 'string' && id.length > 0);
	}

	function validOrderingAnswer(question: OrderingQuestion, value: unknown): value is string[] {
		if (!Array.isArray(value)) return false;
		const optionIds = orderingOptionIds(question);
		if (value.length !== optionIds.length) return false;
		return (
			value.every((id) => typeof id === 'string' && optionIds.includes(id)) &&
			optionIds.every((id) => value.includes(id))
		);
	}

	function initializeOrderingAnswers() {
		for (const question of data.questions) {
			if (question.type === 'ordering' && !validOrderingAnswer(question, answers[question.id])) {
				answers[question.id] = orderingOptionIds(question);
			}
		}
	}
	initializeOrderingAnswers();

	function getOrderingIds(question: OrderingQuestion): string[] {
		const value = answers[question.id];
		return validOrderingAnswer(question, value) ? [...value] : orderingOptionIds(question);
	}

	function getOrderingItems(question: OrderingQuestion) {
		const byId = new Map(
			(question.options ?? [])
				.filter((option) => typeof option.id === 'string')
				.map((option) => [option.id as string, option])
		);
		return getOrderingIds(question)
			.map((id) => byId.get(id))
			.filter((option): option is NonNullable<typeof option> => Boolean(option));
	}

	function moveOrderingItem(question: OrderingQuestion, index: number, direction: 'up' | 'down') {
		const ids = getOrderingIds(question);
		const target = direction === 'up' ? index - 1 : index + 1;
		if (target < 0 || target >= ids.length) return;
		[ids[index], ids[target]] = [ids[target], ids[index]];
		answers[question.id] = ids;
	}

	function moveOrderingItemTo(question: OrderingQuestion, fromIndex: number, toIndex: number) {
		const ids = getOrderingIds(question);
		if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= ids.length) return;
		const [moved] = ids.splice(fromIndex, 1);
		ids.splice(Math.max(0, Math.min(toIndex, ids.length)), 0, moved);
		answers[question.id] = ids;
	}

	let draggedOrderingItem = $state<{ questionId: string; index: number } | null>(null);

	function handleOrderingDragStart(question: OrderingQuestion, index: number, event: DragEvent) {
		draggedOrderingItem = { questionId: question.id, index };
		event.dataTransfer?.setData('text/plain', String(index));
		if (event.dataTransfer) event.dataTransfer.effectAllowed = 'move';
	}

	function handleOrderingDrop(question: OrderingQuestion, targetIndex: number, event: DragEvent) {
		event.preventDefault();
		if (draggedOrderingItem?.questionId === question.id) {
			moveOrderingItemTo(question, draggedOrderingItem.index, targetIndex);
		}
		draggedOrderingItem = null;
	}

	function goNext() {
		if (currentIndex < totalBlocks - 1) currentIndex += 1;
	}
	function goPrev() {
		if (currentIndex > 0) currentIndex -= 1;
	}

	function doSubmit() {
		submitForm.requestSubmit();
	}

	async function autosave() {
		try {
			await fetch(`/quiz/${data.quiz.id}/take/draft`, {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ answers })
			});
		} catch {
			// Best-effort; ignore network errors.
		}
	}

	$effect(() => {
		const interval = setInterval(autosave, 30000);
		return () => clearInterval(interval);
	});

	$effect(() => {
		if (timeLeft === null) return;
		if (timeLeft <= 0) {
			doSubmit();
			return;
		}
		const timer = setTimeout(() => {
			timeLeft = (timeLeft as number) - 1;
		}, 1000);
		return () => clearTimeout(timer);
	});
</script>

<svelte:head>
	<title>{data.quiz.title} — SupaQuiz</title>
</svelte:head>

<div class="mx-auto max-w-2xl px-4 py-8">
	{#if data.preview}
		<div
			class="mb-4 flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm text-primary"
		>
			<Eye class="size-4 shrink-0" />
			<span>Preview mode — this attempt won't be recorded.</span>
		</div>
	{/if}
	<div class="mb-4 flex items-center justify-between">
		<h1 class="text-lg font-semibold">{data.quiz.title}</h1>
		{#if timeLeft !== null}
			<span
				class={[
					'inline-flex items-center gap-1.5 rounded-md bg-muted px-3 py-1.5 text-sm font-medium',
					{ 'text-destructive': timeLeft < 60 }
				]}
			>
				<Clock class="h-4 w-4" />
				{formatTime(timeLeft)}
			</span>
		{/if}
	</div>

	{#snippet questionBody(question: (typeof data.questions)[number])}
		<QuestionMedia mediaUrl={question.mediaUrl} />

		{#if question.codeSnippet}
			<pre class="overflow-x-auto rounded-md bg-muted p-4 text-sm"><code
					>{question.codeSnippet}</code
				></pre>
		{/if}

		{#if question.type === 'mcq_single' || question.type === 'true_false'}
			<div class="space-y-2">
				{#each (question.type === 'true_false' ? trueFalseOptions : question.options) ?? [] as option (option.id)}
					<label
						class="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-4 py-2.5 hover:bg-muted/50"
					>
						<input
							type="radio"
							name={`q-${question.id}`}
							value={option.id}
							checked={answers[question.id] === option.id}
							onchange={() => selectSingleOption(question.id, option.id as string)}
							class="h-4 w-4"
						/>
						<span>{option.text}</span>
					</label>
				{/each}
			</div>
		{:else if question.type === 'mcq_multi'}
			<div class="space-y-2">
				{#each question.options ?? [] as option (option.id)}
					<label
						class="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border px-4 py-2.5 hover:bg-muted/50"
					>
						<input
							type="checkbox"
							checked={Array.isArray(answers[question.id]) &&
								(answers[question.id] as string[]).includes(option.id as string)}
							onchange={(e) =>
								toggleMultiAnswer(question.id, option.id as string, e.currentTarget.checked)}
							class="h-4 w-4"
						/>
						<span>{option.text}</span>
					</label>
				{/each}
			</div>
		{:else if question.type === 'ordering'}
			<div class="space-y-3">
				<p class="text-sm text-muted-foreground">
					Drag items into the correct sequence, or use the up and down buttons.
				</p>
				<ol class="space-y-2" aria-label="Items to arrange in order">
					{#each getOrderingItems(question) as option, index (option.id)}
						<li
							draggable="true"
							ondragstart={(e) => handleOrderingDragStart(question, index, e)}
							ondragover={(e) => {
								if (draggedOrderingItem?.questionId === question.id) e.preventDefault();
							}}
							ondrop={(e) => handleOrderingDrop(question, index, e)}
							ondragend={() => (draggedOrderingItem = null)}
							class="flex min-h-11 items-center gap-2 rounded-md border border-border bg-background px-3 py-2 transition-colors {draggedOrderingItem?.questionId ===
								question.id && draggedOrderingItem.index === index
								? 'opacity-50'
								: 'hover:border-primary/40 hover:bg-muted/40'}"
						>
							<GripVertical
								class="size-4 shrink-0 cursor-grab text-muted-foreground"
								aria-hidden="true"
							/>
							<span
								class="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs font-semibold text-muted-foreground"
								aria-hidden="true"
							>
								{index + 1}
							</span>
							<span class="min-w-0 flex-1 text-sm leading-snug">{option.text}</span>
							<div class="flex shrink-0 items-center gap-1">
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									disabled={index === 0}
									onclick={() => moveOrderingItem(question, index, 'up')}
									aria-label={`Move ${option.text} up`}
									class="cursor-pointer"
								>
									<ChevronUp class="size-4" />
								</Button>
								<Button
									type="button"
									variant="ghost"
									size="icon-sm"
									disabled={index === getOrderingItems(question).length - 1}
									onclick={() => moveOrderingItem(question, index, 'down')}
									aria-label={`Move ${option.text} down`}
									class="cursor-pointer"
								>
									<ChevronDown class="size-4" />
								</Button>
							</div>
						</li>
					{/each}
				</ol>
			</div>
		{:else if question.type === 'writing'}
			<div class="space-y-2">
				<Textarea
					placeholder="Write your answer..."
					value={(answers[question.id] as string) ?? ''}
					oninput={(e) => setSingleAnswer(question.id, e.currentTarget.value)}
					class="min-h-40"
				/>
				<p class="text-xs text-muted-foreground">
					This answer is reviewed manually — your score may update after review.
				</p>
			</div>
		{/if}
	{/snippet}

	{#snippet blockCard(
		block: (typeof data.blocks)[number],
		number: number,
		total: number,
		sticker: SectionGroup | null
	)}
		{#if block.isComposite && block.context}
			<Card>
				<CardHeader>
					{#if sticker}
						<div
							class="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2"
							data-testid="composite-group-sticker"
						>
							<p class="text-xs font-semibold tracking-wide text-primary uppercase">
								{sticker.name}
							</p>
							<p class="mt-0.5 text-sm leading-snug text-foreground/90">
								{sticker.description}
							</p>
						</div>
					{/if}
					<span class="text-sm text-muted-foreground">
						Question {number} of {total}
					</span>
					<CardTitle class="text-lg leading-snug">{block.context.text}</CardTitle>
				</CardHeader>
				<CardContent class="space-y-4">
					<QuestionMedia mediaUrl={block.context.mediaUrl} />
					{#if block.context.codeSnippet}
						<pre class="overflow-x-auto rounded-md bg-muted p-4 text-sm"><code
								>{block.context.codeSnippet}</code
							></pre>
					{/if}
					<div class="space-y-6 border-t border-border pt-4">
						{#each block.questions as sub, subIndex (sub.id)}
							<div class="space-y-3">
								<div>
									<span class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
										{number}.{subIndex + 1}
									</span>
									<p class="mt-0.5 text-base leading-snug font-medium text-foreground">
										{sub.text}
									</p>
								</div>
								{@render questionBody(sub)}
							</div>
						{/each}
					</div>
				</CardContent>
			</Card>
		{:else}
			{@render singleCard(block.questions[0], number, total)}
		{/if}
	{/snippet}

	{#snippet singleCard(question: (typeof data.questions)[number], number: number, total: number)}
		<Card>
			<CardHeader>
				<span class="text-sm text-muted-foreground">
					Question {number} of {total}
				</span>
				<CardTitle class="text-lg leading-snug">{question.text}</CardTitle>
			</CardHeader>
			<CardContent class="space-y-4">
				{@render questionBody(question)}
			</CardContent>
		</Card>
	{/snippet}

	{#snippet groupBanner(group: SectionGroup, sticky: boolean)}
		<div
			class={[
				'mb-4 rounded-lg border border-border bg-background/95 px-4 py-2.5 shadow-sm backdrop-blur supports-[backdrop-filter]:bg-background/80',
				{ sticky, 'top-0': sticky, 'z-10': sticky }
			]}
		>
			<p class="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
				{group.name}
			</p>
			<p class="mt-0.5 text-sm leading-snug text-foreground/90">{group.description}</p>
		</div>
	{/snippet}

	{#if showAllOnOnePage}
		{#if data.sections}
			<div class="space-y-10">
				{#each data.sections as section (section.group?.id ?? 'ungrouped')}
					<section aria-label={section.group ? `Section: ${section.group.name}` : 'Questions'}>
						{#if section.group}
							<div class="mb-4">
								<h2 class="text-base font-semibold text-foreground">{section.group.name}</h2>
								{#if section.group.description && !section.group.pinDescription}
									<p class="mt-1 text-sm text-muted-foreground">{section.group.description}</p>
								{/if}
							</div>
							{#if section.group.description && section.group.pinDescription}
								{@render groupBanner(section.group, true)}
							{/if}
						{/if}
						<div class="space-y-6">
							{#each section.questions as block (block.id)}
								{@render blockCard(block, block.number, totalBlocks, compositeGroupSticker(block))}
							{/each}
						</div>
					</section>
				{/each}
			</div>
		{:else}
			<div class="space-y-6">
				{#each blocks as block, index (block.id)}
					{@render blockCard(block, index + 1, totalBlocks, compositeGroupSticker(block))}
				{/each}
			</div>
		{/if}

		{#if form?.error}
			<div
				role="alert"
				class="mt-4 rounded-md border border-destructive/20 bg-destructive/10 px-4 py-3 text-center text-sm text-destructive"
			>
				{form.error}
			</div>
		{/if}

		<div class="mt-6 flex justify-end">
			<Button class="min-h-11" disabled={isSubmitting} onclick={doSubmit}>
				{#if isSubmitting}
					<Loader2 class="h-4 w-4 animate-spin" />
				{/if}
				Submit Quiz
			</Button>
		</div>
	{:else}
		<div class="mb-6 h-2 w-full overflow-hidden rounded-full bg-muted">
			<div
				class="h-full bg-primary transition-all"
				style={`width: ${((currentIndex + 1) / totalBlocks) * 100}%`}
			></div>
		</div>

		{#if currentBlock}
			{#if currentGroup?.description}
				{@render groupBanner(currentGroup, currentGroup.pinDescription)}
			{/if}
			{@render blockCard(
				currentBlock,
				currentIndex + 1,
				totalBlocks,
				compositeGroupSticker(currentBlock)
			)}

			{#if form?.error}
				<div
					role="alert"
					class="mt-4 rounded-md border border-destructive/20 bg-destructive/10 px-4 py-3 text-center text-sm text-destructive"
				>
					{form.error}
				</div>
			{/if}

			<div class="mt-6 flex items-center justify-between">
				<Button
					variant="outline"
					class="min-h-11"
					disabled={!data.quiz.allowBackNavigation || currentIndex === 0}
					onclick={goPrev}
				>
					<ChevronLeft class="h-4 w-4" />
					Previous
				</Button>

				{#if currentIndex < totalBlocks - 1}
					<Button class="min-h-11" onclick={goNext}>
						Next
						<ChevronRight class="h-4 w-4" />
					</Button>
				{:else}
					<Button class="min-h-11" disabled={isSubmitting} onclick={doSubmit}>
						{#if isSubmitting}
							<Loader2 class="h-4 w-4 animate-spin" />
						{/if}
						Submit Quiz
					</Button>
				{/if}
			</div>
		{/if}
	{/if}

	<form
		bind:this={submitForm}
		method="POST"
		action="?/submit"
		class="hidden"
		{@attach enhanceAttachment(handleSubmit)}
	>
		<input type="hidden" name="answers" value={JSON.stringify(answers)} />
	</form>
</div>
