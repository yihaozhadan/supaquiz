<script lang="ts">
	import { toasts } from '#lib/components/admin/toast.ts';
	import { resolve } from '$app/paths';

	let { data, form } = $props();

	$effect(() => {
		if (form?.error) toasts.error(form.error);
		if (form?.success) toasts.success('Question saved');
	});

	const quiz = $derived(data.quiz);
	let questionType = $state('mcq_single');
	let parentId = $state('');
	let options = $state([{ id: crypto.randomUUID(), text: '', isCorrect: false }]);

	const compositeParents = $derived(quiz.questions.filter((q) => q.type === 'composite'));

	function addOption() {
		options = [...options, { id: crypto.randomUUID(), text: '', isCorrect: false }];
	}

	function removeOption(index: number) {
		options = options.filter((_, i) => i !== index);
	}

	function updateOption(index: number, field: 'text' | 'isCorrect', value: string | boolean) {
		options = options.map((opt, i) => (i === index ? { ...opt, [field]: value } : opt));
	}

	function setSingleCorrect(index: number) {
		options = options.map((opt, i) => ({ ...opt, isCorrect: i === index }));
	}

	function moveOption(index: number, direction: 'up' | 'down') {
		const target = direction === 'up' ? index - 1 : index + 1;
		if (target < 0 || target >= options.length) return;
		const next = [...options];
		[next[index], next[target]] = [next[target], next[index]];
		options = next;
	}
</script>

<div class="mb-6">
	<a
		href={resolve('/admin/quizzes/[id]/edit', { id: quiz.id })}
		class="text-blue-600 hover:text-blue-800"
	>
		← Back to Quiz Editor
	</a>
</div>

<h1 class="mb-6 text-2xl font-bold text-foreground">Add Question to: {quiz.title}</h1>

<form method="POST" action="?/create" class="space-y-6">
	<input type="hidden" name="quizId" value={quiz.id} />
	<input type="hidden" name="orderIndex" value={quiz.questions.length} />

	<div class="border border-border bg-card px-4 py-5 shadow sm:rounded-lg sm:p-6">
		<div class="space-y-4">
			<div>
				<label for="type" class="block text-sm font-medium text-foreground">Question Type</label>
				<select
					bind:value={questionType}
					name="type"
					id="type"
					class="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
				>
					<option value="mcq_single">Multiple Choice (Single Answer)</option>
					<option value="mcq_multi">Multiple Choice (Multiple Answers)</option>
					<option value="true_false">True/False</option>
					<option value="writing">Writing (Essay)</option>
					<option value="ordering">Ordering</option>
					<option value="composite">Composite (shared context)</option>
				</select>
			</div>

			{#if quiz.groups?.length && (questionType === 'composite' || !parentId)}
				<div>
					<label for="groupId" class="block text-sm font-medium text-foreground">
						Group (optional)
					</label>
					<select
						name="groupId"
						id="groupId"
						class="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
					>
						<option value="">No group</option>
						{#each quiz.groups as group (group.id)}
							<option value={group.id}>{group.name}</option>
						{/each}
					</select>
				</div>
			{/if}

			{#if questionType !== 'composite' && compositeParents.length > 0}
				<div>
					<label for="parentId" class="block text-sm font-medium text-foreground">
						Composite parent (optional)
					</label>
					<select
						bind:value={parentId}
						name="parentId"
						id="parentId"
						class="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
					>
						<option value="">Standalone question</option>
						{#each compositeParents as parent (parent.id)}
							<option value={parent.id}>
								{parent.text.length > 60 ? parent.text.slice(0, 60) + '…' : parent.text}
							</option>
						{/each}
					</select>
					<p class="mt-1 text-xs text-muted-foreground">
						Sub-questions are served with their composite's shared context.
					</p>
				</div>
			{/if}
			{#if questionType === 'composite'}
				<p class="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
					Composite context block — shared passage shown above its sub-questions. It has no answer
					of its own.
				</p>
			{/if}

			<div>
				<label for="text" class="block text-sm font-medium text-foreground">
					{questionType === 'composite' ? 'Context Text' : 'Question Text'}
				</label>
				<textarea
					name="text"
					id="text"
					rows="3"
					required
					class="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
				></textarea>
			</div>

			<div>
				<label for="explanation" class="block text-sm font-medium text-foreground">
					Explanation (optional)
				</label>
				<textarea
					name="explanation"
					id="explanation"
					rows="2"
					class="mt-1 block w-full rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
				></textarea>
			</div>

			{#if questionType === 'mcq_single' || questionType === 'mcq_multi'}
				<div>
					<span class="mb-2 block text-sm font-medium text-foreground">Options</span>
					<div class="space-y-2">
						{#each options as option, index (option.id)}
							<div class="flex items-center space-x-2">
								{#if questionType === 'mcq_single'}
									<input
										type="radio"
										name="correctAnswer"
										value={option.id}
										checked={option.isCorrect}
										onchange={() => setSingleCorrect(index)}
										class="h-4 w-4 border-border text-primary focus:ring-ring"
									/>
								{:else}
									<input
										type="checkbox"
										checked={option.isCorrect}
										onchange={(e) =>
											updateOption(
												index,
												'isCorrect',
												(e.currentTarget as HTMLInputElement).checked
											)}
										class="h-4 w-4 rounded border-border text-primary focus:ring-ring"
									/>
								{/if}
								<input
									type="text"
									name={`options[${index}].text`}
									value={option.text}
									oninput={(e) =>
										updateOption(index, 'text', (e.currentTarget as HTMLInputElement).value)}
									placeholder="Option text"
									class="flex-1 rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
								/>
								<input type="hidden" name={`options[${index}].id`} value={option.id} />
								{#if options.length > 2}
									<button
										type="button"
										onclick={() => removeOption(index)}
										class="text-red-600 hover:text-red-800"
									>
										Remove
									</button>
								{/if}
							</div>
						{/each}
					</div>
					<button
						type="button"
						onclick={addOption}
						class="mt-2 text-sm font-medium text-blue-600 hover:text-blue-800"
					>
						+ Add Option
					</button>
					<input
						type="hidden"
						name="correctAnswer"
						value={JSON.stringify(options.filter((o) => o.isCorrect).map((o) => o.id))}
					/>
				</div>
			{:else if questionType === 'ordering'}
				<div>
					<span class="mb-2 block text-sm font-medium text-foreground">Items in correct order</span>
					<div class="space-y-2">
						{#each options as option, index (option.id)}
							<div class="flex items-center space-x-2">
								<span class="w-6 text-center text-sm text-muted-foreground">{index + 1}</span>
								<input
									type="text"
									value={option.text}
									oninput={(e) =>
										updateOption(index, 'text', (e.currentTarget as HTMLInputElement).value)}
									placeholder="Item text"
									aria-label={`Ordering item ${index + 1}`}
									class="flex-1 rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
								/>
								<button
									type="button"
									disabled={index === 0}
									onclick={() => moveOption(index, 'up')}
									class="text-blue-600 hover:text-blue-800 disabled:opacity-30"
								>
									Up
								</button>
								<button
									type="button"
									disabled={index === options.length - 1}
									onclick={() => moveOption(index, 'down')}
									class="text-blue-600 hover:text-blue-800 disabled:opacity-30"
								>
									Down
								</button>
								{#if options.length > 2}
									<button
										type="button"
										onclick={() => removeOption(index)}
										class="text-red-600 hover:text-red-800"
									>
										Remove
									</button>
								{/if}
							</div>
						{/each}
					</div>
					<button
						type="button"
						onclick={addOption}
						class="mt-2 text-sm font-medium text-blue-600 hover:text-blue-800"
					>
						+ Add Item
					</button>
					<input
						type="hidden"
						name="options"
						value={JSON.stringify(options.map((o) => ({ ...o, isCorrect: false })))}
					/>
					<input
						type="hidden"
						name="correctAnswer"
						value={JSON.stringify(options.map((o) => o.id))}
					/>
					<p class="mt-2 text-xs text-muted-foreground">
						The sequence shown here is the correct answer. Ordering is scored all-or-nothing.
					</p>
				</div>
			{:else if questionType === 'true_false'}
				<div>
					<span class="mb-2 block text-sm font-medium text-foreground">Correct Answer</span>
					<div class="flex space-x-4">
						<label class="flex items-center">
							<input
								type="radio"
								name="correctAnswer"
								value="true"
								class="h-4 w-4 border-border text-primary focus:ring-ring"
							/>
							<span class="ml-2 text-foreground">True</span>
						</label>
						<label class="flex items-center">
							<input
								type="radio"
								name="correctAnswer"
								value="false"
								class="h-4 w-4 border-border text-primary focus:ring-ring"
							/>
							<span class="ml-2 text-foreground">False</span>
						</label>
					</div>
				</div>
			{:else if questionType === 'writing'}
				<div>
					<label for="writingMaxScore" class="block text-sm font-medium text-foreground">
						Max Score
					</label>
					<input
						type="number"
						name="maxScore"
						id="writingMaxScore"
						min="1"
						max="1000"
						step="1"
						value="10"
						class="mt-1 block w-28 rounded-md border border-border bg-background px-3 py-2 text-foreground shadow-sm focus:border-ring focus:ring-2 focus:ring-ring focus:outline-none sm:text-sm"
					/>
					<p class="mt-2 text-xs text-muted-foreground">
						Writing answers are graded manually: participants' essays appear in the grading queue
						where a reviewer awards a score up to the max plus optional feedback.
					</p>
				</div>
			{/if}
		</div>
	</div>

	<div class="flex justify-end space-x-3">
		<a
			href={resolve('/admin/quizzes/[id]/edit', { id: quiz.id })}
			class="rounded-md bg-muted px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted/80"
		>
			Cancel
		</a>
		<button
			type="submit"
			class="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
		>
			Add Question
		</button>
	</div>
</form>
