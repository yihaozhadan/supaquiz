<script lang="ts">
	import { type SubmitFunction } from '$app/forms';
	import { enhanceAttachment } from '#lib/enhance-attachment.ts';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import EmptyState from '#lib/components/admin/EmptyState.svelte';
	import { toasts } from '#lib/components/admin/toast.ts';
	import { Card, CardContent } from '#lib/components/ui/card/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { CheckCircle2, ChevronDown, ChevronRight, Hourglass } from '@lucide/svelte';
	import { SvelteSet } from 'svelte/reactivity';

	let { data, form } = $props();

	const filters = [
		{ value: 'pending', label: 'Pending' },
		{ value: 'graded', label: 'Graded' },
		{ value: 'all', label: 'All' }
	] as const;

	let submittingId = $state<string | null>(null);

	const collapsedReviews = new SvelteSet<string>();

	function toggleReviewCollapsed(reviewId: string) {
		if (collapsedReviews.has(reviewId)) collapsedReviews.delete(reviewId);
		else collapsedReviews.add(reviewId);
	}

	$effect(() => {
		if (form?.error) toasts.error(form.error);
		if (form?.success) {
			toasts.success(String(form.success));
			submittingId = null;
		}
	});

	function formatDate(date: Date | string | null): string {
		if (!date) return '—';
		return new Date(date).toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function gradeSubmit(reviewId: string): SubmitFunction {
		return () => {
			submittingId = reviewId;
			return async ({ result, update }) => {
				if (result.type === 'success') {
					await update();
					await refreshAll();
				} else {
					submittingId = null;
				}
			};
		};
	}
</script>

<PageHeader
	title="Grading"
	description="Manually review writing answers and award scores with optional feedback"
>
	{#if data.pendingCount > 0}
		<Badge variant="outline" class="gap-1.5">
			<Hourglass class="size-3.5" />
			{data.pendingCount} pending
		</Badge>
	{/if}
</PageHeader>

<div class="mb-6 flex items-center gap-2">
	{#each filters as filter (filter.value)}
		<a
			href={resolve(`/admin/grading?filter=${filter.value}`)}
			class="rounded-md border px-3 py-1.5 text-sm font-medium transition-colors {data.filter ===
			filter.value
				? 'border-primary bg-primary text-primary-foreground'
				: 'border-border text-muted-foreground hover:bg-muted'}"
			aria-current={data.filter === filter.value ? 'page' : undefined}
		>
			{filter.label}
		</a>
	{/each}
</div>

{#if data.queue.length === 0}
	<EmptyState
		title={data.filter === 'pending' ? 'Nothing to grade' : 'No answers found'}
		description={data.filter === 'pending'
			? 'Writing answers will appear here as soon as participants submit them.'
			: 'Try a different filter to see more answers.'}
	/>
{:else}
	<div class="space-y-4">
		{#each data.queue as item (item.reviewId)}
			{const collapsed = $derived(collapsedReviews.has(item.reviewId))}
			<Card>
				<CardContent class="space-y-4 p-4">
					<div class="flex flex-wrap items-start justify-between gap-2">
						<div class="flex min-w-0 items-start gap-2">
							<button
								type="button"
								onclick={() => toggleReviewCollapsed(item.reviewId)}
								aria-expanded={!collapsed}
								aria-label="{collapsed ? 'Expand' : 'Collapse'} review for {item.questionText}"
								class="mt-0.5 shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
							>
								{#if collapsed}
									<ChevronRight class="size-4" />
								{:else}
									<ChevronDown class="size-4" />
								{/if}
							</button>
							<div class="min-w-0">
								<p class="text-sm font-medium text-foreground">
									{item.questionText}
								</p>
								<p class="mt-1 text-xs text-muted-foreground">
									{item.quizTitle} ·
									{item.participantName}{item.participantEmail ? ` (${item.participantEmail})` : ''} ·
									submitted {formatDate(item.submittedAt)}
								</p>
							</div>
						</div>
						{#if item.status === 'graded'}
							<Badge variant="secondary" class="shrink-0 gap-1">
								<CheckCircle2 class="size-3.5" />
								{item.score} / {item.maxScore}
							</Badge>
						{:else}
							<Badge variant="outline" class="shrink-0 gap-1">
								<Hourglass class="size-3.5" />
								Pending
							</Badge>
						{/if}
					</div>

					{#if !collapsed}
						<div class="rounded-lg border border-border bg-muted/30 p-3">
							<p class="mb-1 text-xs font-medium text-muted-foreground">Participant answer</p>
							{#if item.answer}
								<p class="text-sm whitespace-pre-wrap text-foreground">{item.answer}</p>
							{:else}
								<p class="text-sm text-muted-foreground italic">No answer provided</p>
							{/if}
						</div>

						<form
							method="POST"
							action="?/grade"
							{@attach enhanceAttachment(gradeSubmit(item.reviewId))}
							class="space-y-3"
						>
							<input type="hidden" name="id" value={item.reviewId} />
							<div class="flex flex-wrap items-end gap-3">
								<div class="space-y-1.5">
									<Label for="score-{item.reviewId}">
										Score (0–{item.maxScore})
									</Label>
									<Input
										id="score-{item.reviewId}"
										name="score"
										type="number"
										min={0}
										max={item.maxScore}
										step="any"
										required
										value={item.score ?? ''}
										placeholder="0"
										class="w-28"
									/>
								</div>
								<div class="min-w-[200px] flex-1 space-y-1.5">
									<Label for="feedback-{item.reviewId}">Feedback (optional)</Label>
									<Textarea
										id="feedback-{item.reviewId}"
										name="feedback"
										rows={2}
										value={item.feedback ?? ''}
										placeholder="Shown to the participant alongside their score..."
									/>
								</div>
								<Button
									type="submit"
									disabled={submittingId === item.reviewId}
									class="cursor-pointer"
								>
									{item.status === 'graded' ? 'Update grade' : 'Submit grade'}
								</Button>
							</div>
							{#if item.status === 'graded' && item.gradedAt}
								<p class="text-xs text-muted-foreground">Last graded {formatDate(item.gradedAt)}</p>
							{/if}
						</form>
					{/if}
				</CardContent>
			</Card>
		{/each}
	</div>
{/if}
