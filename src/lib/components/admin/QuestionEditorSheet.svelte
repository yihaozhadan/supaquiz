<script lang="ts">
	import { type SubmitFunction } from '$app/forms';
	import { enhanceAttachment } from '#lib/enhance-attachment.ts';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import { DEFAULT_QUESTION_SCORE, DEFAULT_WRITING_MAX_SCORE } from '#lib/constants.ts';
	import { mediaKind } from '#lib/media.ts';
	import {
		Plus,
		Trash2,
		Upload,
		FileImage,
		X,
		Loader2,
		Code,
		Link,
		ChevronUp,
		ChevronDown,
		FileAudio,
		FileVideo,
		File as FileIcon,
		Images
	} from '@lucide/svelte';

	type QuestionType =
		'mcq_single' | 'mcq_multi' | 'true_false' | 'writing' | 'ordering' | 'composite';

	interface Option {
		id: string;
		text: string;
		isCorrect: boolean;
	}

	interface QuestionData {
		id?: string;
		type: QuestionType;
		text: string;
		explanation?: string;
		codeSnippet?: string;
		mediaUrl?: string | null;
		options?: Option[];
		correctAnswer?: string | string[];
		/** Points awarded when an auto-graded answer is correct. */
		score?: number;
		/** Maximum points a reviewer can assign; writing questions only. */
		maxScore?: number | null;
		orderIndex?: number;
		groupId?: string | null;
		/** For sub-questions: id of the parent composite question. */
		parentId?: string | null;
	}

	/** A file-library entry that can be picked as question media. */
	interface LibraryItem {
		key: string;
		name: string;
		/** Value stored in `question.mediaUrl` when picked. */
		mediaUrl: string;
		kind: 'image' | 'audio' | 'video' | 'other';
		folder: string | null;
		quizTitle: string | null;
		source?: 'upload' | 'external';
	}

	let {
		open = $bindable(false),
		quizId,
		question = null,
		orderIndex = 0,
		groups = [],
		composites = [],
		library = []
	}: {
		open?: boolean;
		quizId: string;
		question?: QuestionData | null;
		orderIndex?: number;
		groups?: { id: string; name: string }[];
		/** Composite questions that can parent a sub-question. */
		composites?: { id: string; text: string }[];
		/** File library entries offered by the media picker. */
		library?: LibraryItem[];
	} = $props();

	const isEdit = $derived(!!question?.id);

	// Form state
	let type = $state<QuestionType>('mcq_single');
	let groupId = $state<string>('none');
	let parentId = $state<string>('none');
	let text = $state('');
	let explanation = $state('');
	let codeSnippet = $state('');
	let options = $state<Option[]>([]);
	let trueFalseAnswer = $state<'true' | 'false'>('true');
	/** Points for auto-graded questions; kept as a string for the number input. */
	let scoreInput = $state(String(DEFAULT_QUESTION_SCORE));
	/** Max points for writing questions; kept as a string for the number input. */
	let maxScoreInput = $state(String(DEFAULT_WRITING_MAX_SCORE));
	let mediaUrl = $state<string | null>(null);
	let mediaUrlInput = $state('');
	let mediaFileName = $state<string | null>(null);
	let mediaFile = $state<File | null>(null);
	let removeMedia = $state(false);
	let isDragging = $state(false);
	let mediaError = $state<string | null>(null);
	let imageLoadError = $state(false);
	let isSubmitting = $state(false);
	let submitError = $state<string | null>(null);
	let fileInput = $state<HTMLInputElement | null>(null);
	let libraryOpen = $state(false);
	let libraryQuery = $state('');

	const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50MB
	const ALLOWED_MIME_TYPES = [
		'image/jpeg',
		'image/png',
		'image/gif',
		'image/webp',
		'audio/mpeg',
		'audio/wav',
		'audio/ogg',
		'video/mp4',
		'video/webm',
		'video/ogg'
	];

	const typeOptions: { value: QuestionType; label: string }[] = [
		{ value: 'mcq_single', label: 'Single Choice' },
		{ value: 'mcq_multi', label: 'Multiple Choice' },
		{ value: 'true_false', label: 'True / False' },
		{ value: 'writing', label: 'Writing (Essay)' },
		{ value: 'ordering', label: 'Ordering' },
		{ value: 'composite', label: 'Composite (shared context)' }
	];

	const typeBadgeVariant: Record<QuestionType, 'default' | 'secondary' | 'outline'> = {
		mcq_single: 'default',
		mcq_multi: 'secondary',
		true_false: 'outline',
		writing: 'default',
		ordering: 'secondary',
		composite: 'outline'
	};

	function orderingOptionsFor(question: QuestionData): Option[] {
		const baseOptions = question.options?.length
			? question.options.map((o) => ({ ...o, isCorrect: false }))
			: [
					{ id: crypto.randomUUID(), text: '', isCorrect: false },
					{ id: crypto.randomUUID(), text: '', isCorrect: false }
				];
		const correctIds = Array.isArray(question.correctAnswer)
			? question.correctAnswer.map(String)
			: [];
		if (correctIds.length === 0) return baseOptions;

		const byId = new Map(baseOptions.map((o) => [String(o.id), o]));
		const ordered = correctIds.map((id) => byId.get(id)).filter((o): o is Option => Boolean(o));
		const used = new Set(ordered.map((o) => o.id));
		return [...ordered, ...baseOptions.filter((o) => !used.has(o.id))];
	}

	// Reset form when sheet opens or question changes
	$effect(() => {
		if (open) {
			if (question) {
				type = question.type;
				groupId = question.groupId ?? 'none';
				parentId = question.parentId ?? 'none';
				text = question.text;
				explanation = question.explanation || '';
				codeSnippet = question.codeSnippet || '';
				mediaUrl = question.mediaUrl || null;
				mediaUrlInput = question.mediaUrl || '';
				mediaFileName = question.mediaUrl ? question.mediaUrl.split('/').pop() || null : null;
				mediaFile = null;
				removeMedia = false;
				mediaError = null;
				imageLoadError = false;
				scoreInput =
					question.score != null ? String(question.score) : String(DEFAULT_QUESTION_SCORE);
				if (fileInput) {
					fileInput.value = '';
				}

				if (question.type === 'mcq_single' || question.type === 'mcq_multi') {
					const baseOptions = question.options?.length
						? question.options.map((o) => ({ ...o }))
						: [
								{ id: crypto.randomUUID(), text: '', isCorrect: false },
								{ id: crypto.randomUUID(), text: '', isCorrect: false }
							];
					const correct = question.correctAnswer;
					const correctIds = new Set(
						Array.isArray(correct) ? correct.map(String) : correct != null ? [String(correct)] : []
					);
					options = baseOptions.map((o) => ({
						...o,
						isCorrect: correctIds.has(String(o.id)) || correctIds.has(String(o.text))
					}));
				} else if (question.type === 'ordering') {
					options = orderingOptionsFor(question);
				} else if (question.type === 'true_false') {
					trueFalseAnswer =
						question.correctAnswer != null && String(question.correctAnswer) === 'false'
							? 'false'
							: 'true';
				} else if (question.type === 'writing') {
					maxScoreInput =
						question.maxScore != null
							? String(question.maxScore)
							: String(DEFAULT_WRITING_MAX_SCORE);
				}
			} else {
				resetForm();
			}
			submitError = null;
		}
	});

	// When type changes, ensure proper default fields
	$effect(() => {
		if (
			open &&
			(type === 'mcq_single' || type === 'mcq_multi' || type === 'ordering') &&
			options.length === 0
		) {
			options = [
				{ id: crypto.randomUUID(), text: '', isCorrect: false },
				{ id: crypto.randomUUID(), text: '', isCorrect: false }
			];
		}
	});

	function resetForm() {
		type = 'mcq_single';
		groupId = 'none';
		parentId = 'none';
		text = '';
		explanation = '';
		codeSnippet = '';
		options = [
			{ id: crypto.randomUUID(), text: '', isCorrect: false },
			{ id: crypto.randomUUID(), text: '', isCorrect: false }
		];
		trueFalseAnswer = 'true';
		scoreInput = String(DEFAULT_QUESTION_SCORE);
		maxScoreInput = String(DEFAULT_WRITING_MAX_SCORE);
		mediaUrl = null;
		mediaUrlInput = '';
		mediaFileName = null;
		mediaFile = null;
		removeMedia = false;
		mediaError = null;
		imageLoadError = false;
		if (fileInput) {
			fileInput.value = '';
		}
	}

	function addOption() {
		options = [...options, { id: crypto.randomUUID(), text: '', isCorrect: false }];
	}

	function removeOption(index: number) {
		if (options.length <= 2) return;
		options = options.filter((_, i) => i !== index);
	}

	function updateOptionText(index: number, value: string) {
		options = options.map((opt, i) => (i === index ? { ...opt, text: value } : opt));
	}

	function moveOption(index: number, direction: 'up' | 'down') {
		const target = direction === 'up' ? index - 1 : index + 1;
		if (target < 0 || target >= options.length) return;
		const next = [...options];
		[next[index], next[target]] = [next[target], next[index]];
		options = next;
	}

	function setSingleCorrect(index: number) {
		options = options.map((opt, i) => ({ ...opt, isCorrect: i === index }));
	}

	function toggleMultiCorrect(index: number) {
		options = options.map((opt, i) => (i === index ? { ...opt, isCorrect: !opt.isCorrect } : opt));
	}

	function handleFileSelect(file: File | null) {
		mediaError = null;
		if (!file) return;

		if (file.size > MAX_FILE_SIZE) {
			mediaError = `File exceeds 50MB limit (${(file.size / (1024 * 1024)).toFixed(1)}MB)`;
			return;
		}

		if (file.type && !ALLOWED_MIME_TYPES.includes(file.type)) {
			mediaError = `File type ${file.type || 'unknown'} is not allowed. Supported: images, audio, video.`;
			return;
		}

		mediaFile = file;
		mediaFileName = file.name;
		mediaUrl = null; // preview will be replaced
		mediaUrlInput = '';
		removeMedia = false;
		imageLoadError = false;
	}

	function handleMediaUrlChange() {
		const value = mediaUrlInput.trim();
		mediaError = null;
		imageLoadError = false;

		if (!value) {
			mediaUrlInput = '';
			mediaUrl = null;
			mediaFileName = null;
			if (question?.mediaUrl) removeMedia = true;
			return;
		}

		if (!/^https?:\/\//i.test(value) && !value.startsWith('/')) {
			mediaError = 'Enter a valid http(s) URL';
			mediaUrlInput = mediaUrl ?? '';
			return;
		}

		mediaUrlInput = value;
		mediaUrl = value;
		mediaFileName = value.split(/[?#]/)[0].split('/').pop() || value;
		mediaFile = null;
		removeMedia = false;
		if (fileInput) {
			fileInput.value = '';
		}
	}

	function handleFileInput(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		handleFileSelect(input.files?.[0] ?? null);
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		isDragging = false;
		const file = e.dataTransfer?.files?.[0] ?? null;
		handleFileSelect(file);
	}

	function handleDragOver(e: DragEvent) {
		e.preventDefault();
		isDragging = true;
	}

	function handleDragLeave(e: DragEvent) {
		e.preventDefault();
		isDragging = false;
	}

	function clearMedia() {
		mediaFile = null;
		mediaFileName = null;
		mediaUrl = null;
		mediaUrlInput = '';
		mediaError = null;
		imageLoadError = false;
		if (fileInput) {
			fileInput.value = '';
		}
		if (question?.mediaUrl) {
			removeMedia = true;
		}
	}

	const libraryKindIcons: Record<LibraryItem['kind'], typeof FileImage> = {
		image: FileImage,
		audio: FileAudio,
		video: FileVideo,
		other: FileIcon
	};

	const filteredLibrary = $derived.by(() => {
		const q = libraryQuery.toLowerCase().trim();
		const list = !q
			? library
			: library.filter(
					(e) =>
						e.name.toLowerCase().includes(q) ||
						e.mediaUrl.toLowerCase().includes(q) ||
						(e.folder ?? '').toLowerCase().includes(q) ||
						(e.quizTitle ?? '').toLowerCase().includes(q)
				);
		return list.map((e) => ({ ...e, icon: libraryKindIcons[e.kind] }));
	});

	function applyLibraryEntry(entry: LibraryItem) {
		mediaUrl = entry.mediaUrl;
		mediaUrlInput = entry.mediaUrl;
		mediaFileName = entry.name;
		mediaFile = null;
		removeMedia = false;
		mediaError = null;
		imageLoadError = false;
		libraryOpen = false;
		libraryQuery = '';
		if (fileInput) {
			fileInput.value = '';
		}
	}

	const mediaIsImage = $derived(
		(mediaFile && mediaFile.type.startsWith('image/')) ||
			(mediaUrl && !mediaFile && mediaKind(mediaUrl) === 'image')
	);

	const correctAnswerValue = $derived.by(() => {
		if (type === 'mcq_single' || type === 'mcq_multi') {
			return JSON.stringify(options.filter((o) => o.isCorrect).map((o) => o.id));
		} else if (type === 'ordering') {
			return JSON.stringify(options.map((o) => o.id));
		} else if (type === 'true_false') {
			return trueFalseAnswer;
		} else {
			// Writing questions are graded manually and have no correct answer.
			return '';
		}
	});

	const optionsJson = $derived.by(() => {
		if (type !== 'mcq_single' && type !== 'mcq_multi' && type !== 'ordering') return '';
		return JSON.stringify(
			options.map(({ id, text, isCorrect }) => ({
				id,
				text,
				isCorrect: type === 'ordering' ? false : isCorrect
			}))
		);
	});

	const canSubmit = $derived.by(() => {
		if (!text.trim()) return false;
		if (type === 'mcq_single' || type === 'mcq_multi') {
			if (options.length < 2) return false;
			if (options.some((o) => !o.text.trim())) return false;
			if (!options.some((o) => o.isCorrect)) return false;
		} else if (type === 'ordering') {
			if (options.length < 2) return false;
			if (options.some((o) => !o.text.trim())) return false;
		}
		// writing: graded manually by reviewers — only a valid max score is needed
		return true;
	});

	function handleSubmitSuccess() {
		isSubmitting = false;
		open = false;
	}

	const handleSubmit: SubmitFunction = () => {
		isSubmitting = true;
		submitError = null;
		return async ({ result, update }) => {
			isSubmitting = false;
			if (result.type === 'failure') {
				const data = await result.data;
				submitError = (data as { error?: string })?.error || 'Failed to save question';
			} else {
				await update();
				await refreshAll();
				handleSubmitSuccess();
			}
		};
	};
</script>

<Sheet.Root bind:open>
	<Sheet.Content side="right" class="w-full overflow-y-auto p-0 sm:max-w-xl">
		<Sheet.Header class="sticky top-0 z-10 border-b bg-background">
			<div class="flex items-center gap-2">
				<Sheet.Title>{isEdit ? 'Edit Question' : 'Add Question'}</Sheet.Title>
				{#if isEdit}
					<Badge variant={typeBadgeVariant[type]}>
						{typeOptions.find((t) => t.value === type)?.label}
					</Badge>
				{/if}
			</div>
			<Sheet.Description>
				{isEdit ? 'Update the question details below.' : 'Create a new question for this quiz.'}
			</Sheet.Description>
		</Sheet.Header>

		{#if submitError}
			<div
				role="alert"
				class="mx-4 mt-4 rounded-lg border border-destructive/20 bg-destructive/10 px-4 py-3 text-sm text-destructive"
			>
				{submitError}
			</div>
		{/if}

		<form
			method="POST"
			action={isEdit ? '?/updateQuestion' : '?/createQuestion'}
			enctype="multipart/form-data"
			{@attach enhanceAttachment(handleSubmit)}
			class="flex flex-col gap-5 p-4"
		>
			<input type="hidden" name="quizId" value={quizId} />
			{#if question?.id}
				<input type="hidden" name="id" value={question.id} />
			{/if}
			<input type="hidden" name="orderIndex" value={orderIndex} />
			<input type="hidden" name="groupId" value={groupId === 'none' ? '' : groupId} />
			<input type="hidden" name="parentId" value={parentId === 'none' ? '' : parentId} />
			<input type="hidden" name="options" value={optionsJson} />
			<input type="hidden" name="correctAnswer" value={correctAnswerValue} />
			{#if removeMedia}
				<input type="hidden" name="removeMedia" value="on" />
			{/if}
			<!-- The visible URL input is unbound from the form; submit the
			     validated mediaUrl so library picks and URL edits stay in sync. -->
			<input type="hidden" name="mediaUrl" value={mediaUrl ?? ''} />

			<!-- Type Selector -->
			<div class="space-y-2">
				<Label for="question-type">Question Type</Label>
				<Select.Root
					type="single"
					name="type"
					value={type}
					onValueChange={(v) => {
						type = v as QuestionType;
						// Composite parents cannot themselves be sub-questions.
						if (type === 'composite') parentId = 'none';
					}}
				>
					<Select.Trigger id="question-type" class="w-full">
						{typeOptions.find((t) => t.value === type)?.label}
					</Select.Trigger>
					<Select.Content>
						{#each typeOptions as opt (opt.value)}
							<Select.Item value={opt.value}>{opt.label}</Select.Item>
						{/each}
					</Select.Content>
				</Select.Root>
			</div>

			<!-- Group Selector (composite parents may be grouped; sub-questions inherit the composite's group) -->
			{#if groups.length > 0 && parentId === 'none'}
				<div class="space-y-2">
					<Label for="question-group">Group (optional)</Label>
					<Select.Root type="single" value={groupId} onValueChange={(v) => (groupId = v)}>
						<Select.Trigger id="question-group" class="w-full">
							{groupId === 'none'
								? 'No group'
								: (groups.find((g) => g.id === groupId)?.name ?? 'No group')}
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="none">No group</Select.Item>
							{#each groups as group (group.id)}
								<Select.Item value={group.id}>{group.name}</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					<p class="text-xs text-muted-foreground">
						Questions and composite blocks in a group may be randomly sampled per attempt; a
						composite counts as one item.
					</p>
				</div>
			{/if}

			<!-- Composite parent selector: attach this question as a sub-question -->
			{#if type !== 'composite' && composites.length > 0}
				<div class="space-y-2">
					<Label for="question-parent">Composite parent (optional)</Label>
					<Select.Root type="single" value={parentId} onValueChange={(v) => (parentId = v)}>
						<Select.Trigger id="question-parent" class="w-full">
							{parentId === 'none'
								? 'Standalone question'
								: (composites.find((c) => c.id === parentId)?.text ?? 'Standalone question')}
						</Select.Trigger>
						<Select.Content>
							<Select.Item value="none">Standalone question</Select.Item>
							{#each composites as composite (composite.id)}
								<Select.Item value={composite.id}>
									{composite.text.length > 60 ? composite.text.slice(0, 60) + '…' : composite.text}
								</Select.Item>
							{/each}
						</Select.Content>
					</Select.Root>
					<p class="text-xs text-muted-foreground">
						Sub-questions are always served together with their composite's shared context and count
						as one question for sampling.
					</p>
				</div>
			{/if}

			{#if type === 'composite'}
				<div
					class="rounded-lg border border-border bg-muted/30 px-3 py-2 text-xs text-muted-foreground"
				>
					This is a composite context block — a shared passage shown above its sub-questions. It has
					no answer of its own. Add sub-questions and set their composite parent to this question.
				</div>
			{/if}

			<!-- Question Text -->
			<div class="space-y-2">
				<Label for="question-text">
					{type === 'composite' ? 'Context text' : 'Question Text'}
					<span class="text-destructive">*</span>
				</Label>
				<Textarea
					id="question-text"
					name="text"
					bind:value={text}
					rows={type === 'composite' ? 5 : 3}
					required
					placeholder={type === 'composite'
						? 'Shared passage or instructions shown above the sub-questions...'
						: 'Enter your question...'}
				/>
			</div>

			<!-- Type-specific answer section -->
			{#if type === 'mcq_single' || type === 'mcq_multi'}
				<div class="space-y-3">
					<div class="flex items-center justify-between">
						<Label>Options <span class="text-destructive">*</span></Label>
						<span class="text-xs text-muted-foreground">
							{type === 'mcq_single' ? 'Select one correct answer' : 'Check all correct answers'}
						</span>
					</div>
					<div class="space-y-2">
						{#each options as option, index (option.id)}
							<div class="flex items-center gap-2">
								{#if type === 'mcq_single'}
									<button
										type="button"
										role="radio"
										aria-checked={option.isCorrect}
										aria-label={`Mark option ${index + 1} as correct`}
										onclick={() => setSingleCorrect(index)}
										class="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-2 transition-colors {option.isCorrect
											? 'border-primary bg-primary'
											: 'border-input hover:border-primary/50'}"
									>
										{#if option.isCorrect}
											<span class="size-2 rounded-full bg-primary-foreground"></span>
										{/if}
									</button>
								{:else}
									<button
										type="button"
										role="checkbox"
										aria-checked={option.isCorrect}
										aria-label={`Mark option ${index + 1} as correct`}
										onclick={() => toggleMultiCorrect(index)}
										class="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded border-2 transition-colors {option.isCorrect
											? 'border-primary bg-primary text-primary-foreground'
											: 'border-input hover:border-primary/50'}"
									>
										{#if option.isCorrect}
											<svg
												class="size-3"
												viewBox="0 0 12 12"
												fill="none"
												stroke="currentColor"
												stroke-width="2"
											>
												<path d="M2 6l3 3 5-6" stroke-linecap="round" stroke-linejoin="round" />
											</svg>
										{/if}
									</button>
								{/if}
								<Input
									type="text"
									value={option.text}
									oninput={(e) =>
										updateOptionText(index, (e.currentTarget as HTMLInputElement).value)}
									placeholder={`Option ${index + 1}`}
									class="flex-1"
									required
								/>
								{#if options.length > 2}
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										onclick={() => removeOption(index)}
										aria-label={`Remove option ${index + 1}`}
									>
										<Trash2 class="size-4 text-destructive" />
									</Button>
								{/if}
							</div>
						{/each}
					</div>
					<Button type="button" variant="outline" size="sm" onclick={addOption} class="w-full">
						<Plus class="size-4" />
						Add Option
					</Button>
				</div>
			{:else if type === 'ordering'}
				<div class="space-y-3">
					<div class="flex items-center justify-between gap-3">
						<Label>Items in correct order <span class="text-destructive">*</span></Label>
						<span class="text-right text-xs text-muted-foreground">
							Participants will arrange a shuffled copy
						</span>
					</div>
					<ol class="space-y-2">
						{#each options as option, index (option.id)}
							<li class="flex items-center gap-2">
								<span
									class="flex size-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/50 text-xs font-semibold text-muted-foreground"
									aria-hidden="true"
								>
									{index + 1}
								</span>
								<Input
									type="text"
									value={option.text}
									oninput={(e) =>
										updateOptionText(index, (e.currentTarget as HTMLInputElement).value)}
									placeholder={`Item ${index + 1}`}
									aria-label={`Ordering item ${index + 1}`}
									class="flex-1"
									required
								/>
								<div class="flex shrink-0 flex-col gap-0.5">
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										disabled={index === 0}
										onclick={() => moveOption(index, 'up')}
										aria-label={`Move item ${index + 1} up`}
										class="h-5 cursor-pointer"
									>
										<ChevronUp class="size-3.5" />
									</Button>
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										disabled={index === options.length - 1}
										onclick={() => moveOption(index, 'down')}
										aria-label={`Move item ${index + 1} down`}
										class="h-5 cursor-pointer"
									>
										<ChevronDown class="size-3.5" />
									</Button>
								</div>
								{#if options.length > 2}
									<Button
										type="button"
										variant="ghost"
										size="icon-sm"
										onclick={() => removeOption(index)}
										aria-label={`Remove item ${index + 1}`}
										class="cursor-pointer"
									>
										<Trash2 class="size-4 text-destructive" />
									</Button>
								{/if}
							</li>
						{/each}
					</ol>
					<Button type="button" variant="outline" size="sm" onclick={addOption} class="w-full">
						<Plus class="size-4" />
						Add Item
					</Button>
					<p class="text-xs text-muted-foreground">
						The sequence shown here is the correct answer. Ordering is scored all-or-nothing.
					</p>
				</div>
			{:else if type === 'true_false'}
				<div class="space-y-2">
					<Label>Correct Answer <span class="text-destructive">*</span></Label>
					<div class="flex gap-3">
						<button
							type="button"
							role="radio"
							aria-checked={trueFalseAnswer === 'true'}
							onclick={() => (trueFalseAnswer = 'true')}
							class="flex-1 cursor-pointer rounded-lg border-2 px-4 py-3 text-sm font-medium transition-colors {trueFalseAnswer ===
							'true'
								? 'border-primary bg-primary/5 text-primary'
								: 'border-input hover:border-primary/50'}"
						>
							True
						</button>
						<button
							type="button"
							role="radio"
							aria-checked={trueFalseAnswer === 'false'}
							onclick={() => (trueFalseAnswer = 'false')}
							class="flex-1 cursor-pointer rounded-lg border-2 px-4 py-3 text-sm font-medium transition-colors {trueFalseAnswer ===
							'false'
								? 'border-primary bg-primary/5 text-primary'
								: 'border-input hover:border-primary/50'}"
						>
							False
						</button>
					</div>
				</div>
			{:else if type === 'writing'}
				<div class="space-y-2">
					<Label for="writing-max-score">Max Score</Label>
					<Input
						id="writing-max-score"
						name="maxScore"
						type="number"
						min={1}
						max={1000}
						step={1}
						bind:value={maxScoreInput}
						class="w-28"
					/>
					<p class="text-xs text-muted-foreground">
						Writing answers cannot be auto-graded. Participant essays go to the grading queue, where
						a reviewer awards a score up to the max and optional feedback. Participants see
						&ldquo;pending review&rdquo; until then.
					</p>
				</div>
			{/if}

			{#if type !== 'writing' && type !== 'composite'}
				<!-- Points -->
				<div class="space-y-2">
					<Label for="question-score">Points</Label>
					<Input
						id="question-score"
						name="score"
						type="number"
						min={1}
						max={1000}
						step={1}
						bind:value={scoreInput}
						class="w-28"
						required
					/>
					<p class="text-xs text-muted-foreground">
						Points awarded when the answer is fully correct. Multiple choice and ordering questions
						are scored all-or-nothing — no partial credit.
					</p>
				</div>
			{/if}

			<!-- Explanation -->
			<div class="space-y-2">
				<Label for="question-explanation">Explanation (optional)</Label>
				<Textarea
					id="question-explanation"
					name="explanation"
					bind:value={explanation}
					rows={2}
					placeholder="Shown to participants after answering (if reveal is enabled)"
				/>
			</div>

			<!-- Media Upload -->
			<div class="space-y-2">
				<Label>Media Attachment (optional)</Label>
				<!-- The file input is always rendered so the selected file stays
				     attached to the form even after the preview replaces the drop zone. -->
				<input
					bind:this={fileInput}
					type="file"
					name="media"
					class="sr-only"
					accept="image/*,audio/*,video/*"
					onchange={handleFileInput}
				/>
				{#if mediaIsImage && !imageLoadError}
					<div class="relative overflow-hidden rounded-lg border border-border bg-muted/30">
						<img
							src={mediaFile ? URL.createObjectURL(mediaFile) : mediaUrl!}
							alt="Media preview"
							class="max-h-48 w-full object-contain"
							onerror={() => {
								if (!mediaFile) imageLoadError = true;
							}}
						/>
						<button
							type="button"
							onclick={clearMedia}
							class="absolute top-2 right-2 cursor-pointer rounded-md bg-background/80 p-1 backdrop-blur-sm hover:bg-background"
							aria-label="Remove media"
						>
							<X class="size-4" />
						</button>
					</div>
				{:else if mediaFile || mediaUrl}
					<div class="flex items-center gap-3 rounded-lg border border-border bg-muted/30 p-3">
						<FileImage class="size-8 shrink-0 text-muted-foreground" />
						<div class="min-w-0 flex-1">
							<p class="truncate text-sm font-medium text-foreground">
								{mediaFileName || mediaUrl?.split('/').pop()}
							</p>
							<p class="text-xs text-muted-foreground">
								{#if imageLoadError}
									Image failed to load — re-upload to restore
								{:else}
									Current media file
								{/if}
							</p>
						</div>
						<button
							type="button"
							onclick={clearMedia}
							class="cursor-pointer text-muted-foreground hover:text-destructive"
							aria-label="Remove media"
						>
							<X class="size-4" />
						</button>
					</div>
				{:else}
					<div
						role="button"
						tabindex="0"
						ondragover={handleDragOver}
						ondragleave={handleDragLeave}
						ondrop={handleDrop}
						onclick={() => fileInput?.click()}
						onkeydown={(e) => {
							if (e.key === 'Enter' || e.key === ' ') {
								e.preventDefault();
								fileInput?.click();
							}
						}}
						class="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors {isDragging
							? 'border-primary bg-primary/5'
							: 'border-input hover:border-primary/50 hover:bg-muted/30'}"
					>
						<Upload class="size-6 text-muted-foreground" />
						<p class="text-sm text-foreground">
							<span class="font-medium">Click to upload</span> or drag and drop
						</p>
						<p class="text-xs text-muted-foreground">Images, audio, or video (max 50MB)</p>
					</div>
				{/if}
				{#if !mediaFile}
					<div class="space-y-1.5">
						<div class="relative">
							<Link class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
							<Input
								type="text"
								bind:value={mediaUrlInput}
								onchange={handleMediaUrlChange}
								placeholder="https://example.com/image.png or /images/…"
								class="pl-9"
								aria-label="Media URL"
							/>
						</div>
						<p class="text-xs text-muted-foreground">
							Or paste a URL or library path (e.g. /images/…) to use existing media.
						</p>
					</div>
				{/if}
				<!-- File library picker: choose an uploaded file or a registered
				     external URL from the media library. -->
				<div class="space-y-2">
					<Button
						type="button"
						variant="outline"
						size="sm"
						class="w-full cursor-pointer"
						onclick={() => (libraryOpen = !libraryOpen)}
						aria-expanded={libraryOpen}
					>
						<Images class="size-4" />
						{libraryOpen ? 'Hide library' : 'Browse file library'}
					</Button>
					{#if libraryOpen}
						<div class="rounded-lg border border-border bg-muted/20 p-3">
							{#if library.length === 0}
								<p class="py-4 text-center text-xs text-muted-foreground">
									The library is empty. Upload files or register external URLs on the
									<a href={resolve('/admin/files')} class="text-primary underline">Files</a> page.
								</p>
							{:else}
								<Input
									type="text"
									bind:value={libraryQuery}
									placeholder="Search library..."
									class="mb-2 h-8 text-sm"
									aria-label="Search file library"
								/>
								<div
									class="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto pr-1 sm:grid-cols-4"
									role="listbox"
									aria-label="File library"
								>
									{#each filteredLibrary as entry (entry.key)}
										<button
											type="button"
											role="option"
											aria-selected={mediaUrl === entry.mediaUrl}
											onclick={() => applyLibraryEntry(entry)}
											class="group flex cursor-pointer flex-col overflow-hidden rounded-md border bg-background text-left transition-colors {mediaUrl ===
											entry.mediaUrl
												? 'border-primary ring-1 ring-primary'
												: 'border-border hover:border-primary/50'}"
											title={entry.mediaUrl}
										>
											<span
												class="flex aspect-video w-full items-center justify-center overflow-hidden bg-muted"
											>
												{#if entry.kind === 'image'}
													<img
														src={entry.mediaUrl}
														alt={entry.name}
														loading="lazy"
														class="h-full w-full object-cover"
													/>
												{:else}
													<entry.icon class="size-6 text-muted-foreground" />
												{/if}
											</span>
											<span class="w-full truncate px-1.5 py-1 text-xs text-foreground">
												{entry.name}
											</span>
										</button>
									{:else}
										<p class="col-span-full py-3 text-center text-xs text-muted-foreground">
											No library entries match "{libraryQuery}".
										</p>
									{/each}
								</div>
							{/if}
						</div>
					{/if}
				</div>
				{#if mediaError}
					<p role="alert" class="text-xs text-destructive">{mediaError}</p>
				{/if}
			</div>

			<!-- Code Snippet -->
			<div class="space-y-2">
				<Label for="code-snippet" class="flex items-center gap-1.5">
					<Code class="size-3.5" />
					Code Snippet (optional)
				</Label>
				<Textarea
					id="code-snippet"
					name="codeSnippet"
					bind:value={codeSnippet}
					rows={4}
					placeholder="Paste code here..."
					class="font-mono text-sm"
				/>
				{#if codeSnippet.trim()}
					<div class="rounded-lg border border-border bg-muted/30 p-3">
						<p class="mb-2 text-xs font-medium text-muted-foreground">Preview</p>
						<pre
							class="max-h-32 overflow-y-auto font-mono text-xs break-words whitespace-pre-wrap text-foreground">{codeSnippet}</pre>
					</div>
				{/if}
			</div>

			<Sheet.Footer class="sticky bottom-0 -mx-4 mt-auto -mb-4 border-t bg-background">
				<Button
					type="button"
					variant="outline"
					onclick={() => (open = false)}
					disabled={isSubmitting}
				>
					Cancel
				</Button>
				<Button type="submit" disabled={!canSubmit || isSubmitting}>
					{#if isSubmitting}
						<Loader2 class="size-4 animate-spin" />
					{/if}
					{isEdit ? 'Save Changes' : 'Add Question'}
				</Button>
			</Sheet.Footer>
		</form>
	</Sheet.Content>
</Sheet.Root>
