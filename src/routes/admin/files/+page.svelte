<script lang="ts">
	import { type SubmitFunction } from '$app/forms';
	import { enhanceAttachment } from '#lib/enhance-attachment.ts';
	import { refreshAll } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Card } from '#lib/components/ui/card/index.ts';
	import { DataTable } from '#lib/components/ui/data-table/index.ts';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as ToggleGroup from '#lib/components/ui/toggle-group/index.ts';
	import * as AlertDialog from '#lib/components/ui/alert-dialog/index.ts';
	import PageHeader from '#lib/components/admin/PageHeader.svelte';
	import EmptyState from '#lib/components/admin/EmptyState.svelte';
	import { toasts } from '#lib/components/admin/toast.ts';
	import {
		LayoutGrid,
		List,
		Search,
		Trash2,
		FileImage,
		FileAudio,
		FileVideo,
		File as FileIcon,
		AlertTriangle,
		FolderOpen,
		Link2,
		Pencil,
		Upload,
		X,
		ArrowUp,
		ArrowDown,
		Copy,
		Check
	} from '@lucide/svelte';

	let { data, form } = $props();

	$effect(() => {
		if (form?.error) toasts.error(form.error);
		if (form?.success) toasts.success(String(form.success));
	});

	type FileKind = 'image' | 'audio' | 'video' | 'other';
	type FileSource = 'upload' | 'external';

	interface FileItem {
		key: string;
		source: FileSource;
		relativePath: string;
		urlPath: string;
		name: string;
		note: string | null;
		size: number | null;
		uploadedAt: Date | string;
		kind: FileKind;
		mimeType: string;
		url: string | null;
		publicUrl: string | null;
		uuid: string | null;
		folder: string;
		folderExplicit: boolean;
		quizId: string | null;
		questionId: string | null;
		orphaned: boolean;
		quizTitle: string | null;
	}

	let searchQuery = $state('');
	let quizFilter = $state('all');
	let kindFilter = $state('all');
	let folderFilter = $state('all');
	let viewMode = $state<'grid' | 'list'>('grid');
	let sortColumn = $state<string | null>(null);
	let sortDirection = $state<'asc' | 'desc' | null>(null);
	let currentPage = $state(1);
	let pageSize = $state(10);
	// Grid-view sorting (the list view sorts via DataTable column headers).
	let sortBy = $state<'date' | 'name' | 'size' | 'kind'>('date');
	let sortDir = $state<'asc' | 'desc'>('desc');

	let deleteDialogOpen = $state(false);
	let fileToDelete = $state<FileItem | null>(null);
	let detailsDialogOpen = $state(false);
	let fileToEdit = $state<FileItem | null>(null);
	let editName = $state('');
	let editNote = $state('');
	let editFolder = $state('');
	let uploadDialogOpen = $state(false);
	let uploadName = $state('');
	let uploadNote = $state('');
	let uploadFolder = $state('');
	let addUrlDialogOpen = $state(false);
	let addUrl = $state('');
	let addName = $state('');
	let addNote = $state('');
	let addFolder = $state('');

	const handleDeleteSubmit: SubmitFunction = () => {
		return async ({ result }) => {
			if (result.type === 'success') {
				deleteDialogOpen = false;
				fileToDelete = null;
				await refreshAll();
			}
		};
	};

	const handleDetailsSubmit: SubmitFunction = () => {
		return async ({ result }) => {
			if (result.type === 'success') {
				detailsDialogOpen = false;
				fileToEdit = null;
				await refreshAll();
			} else if (result.type === 'failure') {
				const data = await result.data;
				toasts.error((data as { error?: string })?.error || 'Failed to update file details');
			}
		};
	};

	const handleUploadSubmit: SubmitFunction = () => {
		return async ({ result }) => {
			if (result.type === 'success') {
				uploadDialogOpen = false;
				uploadName = '';
				uploadNote = '';
				uploadFolder = '';
				await refreshAll();
			} else if (result.type === 'failure') {
				const data = await result.data;
				toasts.error((data as { error?: string })?.error || 'Failed to upload file');
			}
		};
	};

	const handleAddSubmit: SubmitFunction = () => {
		return async ({ result }) => {
			if (result.type === 'success') {
				addUrlDialogOpen = false;
				addUrl = '';
				addName = '';
				addNote = '';
				addFolder = '';
				await refreshAll();
			} else if (result.type === 'failure') {
				const data = await result.data;
				toasts.error((data as { error?: string })?.error || 'Failed to add external media');
			}
		};
	};

	const kindIcons: Record<FileKind, typeof FileImage> = {
		image: FileImage,
		audio: FileAudio,
		video: FileVideo,
		other: FileIcon
	};

	const kindLabels: Record<FileKind, string> = {
		image: 'Image',
		audio: 'Audio',
		video: 'Video',
		other: 'File'
	};

	const sortOptions: { value: typeof sortBy; label: string }[] = [
		{ value: 'date', label: 'Date' },
		{ value: 'name', label: 'Name' },
		{ value: 'size', label: 'Size' },
		{ value: 'kind', label: 'Type' }
	];

	function compareFiles(a: FileItem, b: FileItem): number {
		let cmp: number;
		switch (sortBy) {
			case 'name':
				cmp = a.name.localeCompare(b.name);
				break;
			case 'size':
				cmp = (a.size ?? -1) - (b.size ?? -1);
				break;
			case 'kind':
				cmp = a.kind.localeCompare(b.kind) || a.name.localeCompare(b.name);
				break;
			case 'date':
			default:
				cmp = new Date(a.uploadedAt).getTime() - new Date(b.uploadedAt).getTime();
				break;
		}
		return sortDir === 'asc' ? cmp : -cmp;
	}

	function matchesSearch(f: FileItem, q: string): boolean {
		if (
			f.name.toLowerCase().includes(q) ||
			(f.quizTitle ?? '').toLowerCase().includes(q) ||
			f.folder.toLowerCase().includes(q) ||
			f.relativePath.toLowerCase().includes(q) ||
			(f.publicUrl ?? '').toLowerCase().includes(q) ||
			(f.uuid ?? '').toLowerCase().includes(q)
		) {
			return true;
		}
		// UUIDs paste with or without dashes — compare dash-insensitive when the
		// query looks like a (partial) hex uuid.
		if (f.uuid && /^[0-9a-f-]{4,}$/i.test(q)) {
			const compactQ = q.replace(/-/g, '').toLowerCase();
			if (f.uuid.replace(/-/g, '').toLowerCase().includes(compactQ)) return true;
		}
		return false;
	}

	let filteredFiles = $derived(
		data.files
			.filter((f) => {
				const q = searchQuery.toLowerCase().trim();
				const searchMatches = !q || matchesSearch(f, q);
				const matchesQuiz = quizFilter === 'all' || f.quizId === quizFilter;
				const matchesKind = kindFilter === 'all' || f.kind === kindFilter;
				const matchesFolder = folderFilter === 'all' || f.folder === folderFilter;
				return searchMatches && matchesQuiz && matchesKind && matchesFolder;
			})
			.sort(compareFiles)
	);

	let folderCounts = $derived.by(() => {
		const counts: Record<string, number> = {};
		for (const f of data.files) counts[f.folder] = (counts[f.folder] ?? 0) + 1;
		return counts;
	});

	let orphanCount = $derived(data.files.filter((f) => f.orphaned).length);
	let totalSize = $derived(data.files.reduce((sum, f) => sum + (f.size ?? 0), 0));
	let hasActiveFilters = $derived(
		searchQuery !== '' || quizFilter !== 'all' || kindFilter !== 'all' || folderFilter !== 'all'
	);

	let columns = [
		{ id: 'name', header: 'Name', sortable: true },
		{ id: 'kind', header: 'Type', sortable: true, class: 'w-28' },
		{ id: 'size', header: 'Size', sortable: true, class: 'w-28' },
		{ id: 'folder', header: 'Folder', sortable: true, class: 'w-40' },
		{ id: 'quizTitle', header: 'Quiz', sortable: true, class: 'w-48' },
		{ id: 'uploadedAt', header: 'Uploaded', sortable: true, class: 'w-36' },
		{ id: 'actions', header: '', class: 'w-24 text-right', headerClass: 'text-right' }
	];

	function formatSize(bytes: number | null): string {
		if (bytes == null) return '—';
		if (bytes < 1024) return `${bytes} B`;
		if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
		if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
		return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
	}

	function formatDate(date: Date | string): string {
		return new Date(date).toLocaleDateString(undefined, {
			year: 'numeric',
			month: 'short',
			day: 'numeric',
			hour: '2-digit',
			minute: '2-digit'
		});
	}

	function rawUrl(f: FileItem): ResolvedPathname {
		// urlPath is DATA_DIR-relative (`uploads/...`); the /uploads/[...path]
		// route expects the path relative to the uploads directory.
		return resolve('/uploads/[...path]', { path: f.urlPath.slice('uploads/'.length) });
	}

	function previewUrl(f: FileItem): string {
		return f.source === 'external' && f.url ? f.url : rawUrl(f);
	}

	let copiedPublicUrl = $state(false);

	async function copyPublicUrl() {
		const url = fileToEdit?.publicUrl;
		if (!url) return;
		try {
			await navigator.clipboard.writeText(url);
			copiedPublicUrl = true;
			setTimeout(() => (copiedPublicUrl = false), 1500);
		} catch {
			toasts.error('Failed to copy URL');
		}
	}

	function handleDeleteClick(file: FileItem) {
		fileToDelete = file;
		deleteDialogOpen = true;
	}

	function handleEditClick(file: FileItem) {
		fileToEdit = file;
		editName = file.name;
		editNote = file.note ?? '';
		editFolder = file.folderExplicit ? file.folder : '';
		detailsDialogOpen = true;
	}

	function handleUploadClick() {
		uploadName = '';
		uploadNote = '';
		uploadFolder = '';
		uploadDialogOpen = true;
	}

	let previewFile = $state<FileItem | null>(null);

	function isPreviewable(f: FileItem): boolean {
		return f.kind === 'image' || f.kind === 'video' || f.kind === 'audio';
	}

	function openPreview(file: FileItem) {
		if (isPreviewable(file)) previewFile = file;
	}
</script>

<PageHeader
	title="Files"
	description="Browse and manage media files and external URLs across quizzes"
>
	<div class="flex items-center gap-3">
		<div class="hidden items-center gap-3 text-sm text-muted-foreground sm:flex">
			<span>{data.files.length} file{data.files.length === 1 ? '' : 's'}</span>
			<span aria-hidden="true">&middot;</span>
			<span>{formatSize(totalSize)}</span>
			{#if orphanCount > 0}
				<span aria-hidden="true">&middot;</span>
				<Badge
					variant="outline"
					class="gap-1 border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400"
				>
					<AlertTriangle class="size-3" />
					{orphanCount} orphaned
				</Badge>
			{/if}
		</div>
		<Button variant="outline" size="sm" class="cursor-pointer" onclick={handleUploadClick}>
			<Upload class="size-4" />
			Upload
		</Button>
		<Button
			variant="outline"
			size="sm"
			class="cursor-pointer"
			onclick={() => (addUrlDialogOpen = true)}
		>
			<Link2 class="size-4" />
			Add external URL
		</Button>
	</div>
</PageHeader>

<!-- Toolbar: filters + view toggle -->
<div class="mb-4 flex flex-wrap items-center gap-3">
	<div class="relative max-w-sm min-w-[200px] flex-1">
		<Search class="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
		<Input
			type="text"
			placeholder="Search name, folder, quiz, or UUID..."
			class="pl-9"
			bind:value={searchQuery}
			oninput={() => {
				currentPage = 1;
			}}
		/>
	</div>

	<Select.Root
		type="single"
		bind:value={quizFilter}
		onValueChange={() => {
			currentPage = 1;
		}}
	>
		<Select.Trigger class="w-44">
			{quizFilter === 'all'
				? 'All Quizzes'
				: (data.quizzes.find((q) => q.id === quizFilter)?.title ?? 'All Quizzes')}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="all">All Quizzes</Select.Item>
			{#each data.quizzes as q (q.id)}
				<Select.Item value={q.id}>{q.title}</Select.Item>
			{/each}
		</Select.Content>
	</Select.Root>

	<Select.Root
		type="single"
		bind:value={kindFilter}
		onValueChange={() => {
			currentPage = 1;
		}}
	>
		<Select.Trigger class="w-36">
			{kindFilter === 'all' ? 'All Types' : kindLabels[kindFilter as FileKind]}
		</Select.Trigger>
		<Select.Content>
			<Select.Item value="all">All Types</Select.Item>
			<Select.Item value="image">Image</Select.Item>
			<Select.Item value="audio">Audio</Select.Item>
			<Select.Item value="video">Video</Select.Item>
			<Select.Item value="other">Other</Select.Item>
		</Select.Content>
	</Select.Root>

	<ToggleGroup.Root
		type="single"
		bind:value={viewMode}
		variant="outline"
		class="ml-auto"
		aria-label="View mode"
	>
		<ToggleGroup.Item value="grid" aria-label="Grid view">
			<LayoutGrid class="size-4" />
		</ToggleGroup.Item>
		<ToggleGroup.Item value="list" aria-label="List view">
			<List class="size-4" />
		</ToggleGroup.Item>
	</ToggleGroup.Root>
</div>

<!-- Folder chips -->
{#if data.folders.length > 0}
	<div class="mb-6 flex flex-wrap items-center gap-2" role="group" aria-label="Filter by folder">
		<button
			type="button"
			onclick={() => {
				folderFilter = 'all';
				currentPage = 1;
			}}
			class="cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors {folderFilter ===
			'all'
				? 'border-primary bg-primary text-primary-foreground'
				: 'border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground'}"
			aria-pressed={folderFilter === 'all'}
		>
			All files
			<span class="ml-1 opacity-70">{data.files.length}</span>
		</button>
		{#each data.folders as folder (folder)}
			<button
				type="button"
				onclick={() => {
					folderFilter = folder;
					currentPage = 1;
				}}
				class="inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors {folderFilter ===
				folder
					? 'border-primary bg-primary text-primary-foreground'
					: 'border-border bg-background text-muted-foreground hover:border-primary/50 hover:text-foreground'}"
				aria-pressed={folderFilter === folder}
			>
				<FolderOpen class="size-3" />
				<span class="max-w-40 truncate">{folder}</span>
				<span class="opacity-70">{folderCounts[folder] ?? 0}</span>
			</button>
		{/each}
	</div>
{/if}

<!-- Grid sort controls (list view sorts via column headers) -->
{#if viewMode === 'grid' && filteredFiles.length > 1}
	<div class="mb-4 flex items-center gap-2">
		<span class="text-xs text-muted-foreground">Sort by</span>
		<Select.Root type="single" bind:value={sortBy}>
			<Select.Trigger class="h-8 w-32 text-xs">
				{sortOptions.find((s) => s.value === sortBy)?.label}
			</Select.Trigger>
			<Select.Content>
				{#each sortOptions as opt (opt.value)}
					<Select.Item value={opt.value}>{opt.label}</Select.Item>
				{/each}
			</Select.Content>
		</Select.Root>
		<Button
			variant="outline"
			size="icon-sm"
			class="cursor-pointer"
			onclick={() => (sortDir = sortDir === 'asc' ? 'desc' : 'asc')}
			aria-label={sortDir === 'asc' ? 'Sort descending' : 'Sort ascending'}
		>
			{#if sortDir === 'asc'}
				<ArrowUp class="size-4" />
			{:else}
				<ArrowDown class="size-4" />
			{/if}
		</Button>
	</div>
{/if}

{#if filteredFiles.length === 0}
	<EmptyState
		icon={FolderOpen}
		title={hasActiveFilters ? 'No files match your filters' : 'No files yet'}
		description={hasActiveFilters
			? 'Try adjusting your search or filter criteria.'
			: 'Upload media for quiz questions or register external URLs — they will appear here.'}
	/>
{:else if viewMode === 'grid'}
	<!-- Grid view -->
	<div class="grid grid-cols-1 gap-4 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
		{#each filteredFiles as file (file.key)}
			{const Icon = $derived(kindIcons[file.kind])}
			<Card
				class="group relative overflow-hidden transition-shadow duration-200 hover:shadow-md
					{file.orphaned ? 'ring-1 ring-amber-300 dark:ring-amber-700' : ''}"
			>
				<!-- Preview area -->
				<button
					type="button"
					class="relative flex aspect-video w-full items-center justify-center overflow-hidden bg-muted {isPreviewable(
						file
					)
						? 'cursor-zoom-in'
						: 'cursor-default'}"
					onclick={() => openPreview(file)}
					aria-label={isPreviewable(file) ? `Preview ${file.name}` : undefined}
				>
					{#if file.kind === 'image'}
						<img
							src={previewUrl(file)}
							alt={file.name}
							loading="lazy"
							class="h-full w-full object-cover transition-transform duration-200 group-hover:scale-105"
						/>
					{:else}
						<span class="flex flex-col items-center gap-2 py-6 text-muted-foreground">
							<Icon class="size-10" />
							<span class="text-xs tracking-wide uppercase">{kindLabels[file.kind]}</span>
						</span>
					{/if}

					{#if file.orphaned}
						<span
							class="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:ring-amber-700"
							title="Not referenced by any question"
						>
							<AlertTriangle class="size-3" />
							Orphaned
						</span>
					{/if}

					{#if file.source === 'external'}
						<span
							class="absolute right-2 bottom-2 inline-flex items-center gap-1 rounded-full bg-background/80 px-2 py-0.5 text-xs font-medium text-muted-foreground ring-1 ring-border backdrop-blur-sm"
							title="External URL — referenced, not stored locally"
						>
							<Link2 class="size-3" />
							External
						</span>
					{/if}
				</button>

				<!-- File info -->
				<div class="space-y-1 p-3">
					<p class="truncate text-sm font-medium text-foreground" title={file.name}>{file.name}</p>
					<div class="flex items-center justify-between text-xs text-muted-foreground">
						<span>{formatSize(file.size)}</span>
						<span>{new Date(file.uploadedAt).toLocaleDateString()}</span>
					</div>
					<p class="truncate text-xs text-muted-foreground" title={file.folder}>
						{file.folder}
					</p>
					{#if file.quizTitle}
						<p class="truncate text-xs text-muted-foreground" title={file.quizTitle}>
							{file.quizTitle}
						</p>
					{/if}
					{#if file.note}
						<p class="line-clamp-2 text-xs text-muted-foreground italic" title={file.note}>
							{file.note}
						</p>
					{/if}
				</div>

				<!-- Hover actions -->
				<div
					class="absolute top-2 right-2 flex gap-1 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
				>
					<Button
						variant="secondary"
						size="icon-sm"
						class="cursor-pointer shadow-sm"
						onclick={() => handleEditClick(file)}
						aria-label="Edit file details"
					>
						<Pencil class="size-4" />
					</Button>
					<Button
						variant="destructive"
						size="icon-sm"
						class="cursor-pointer shadow-sm"
						onclick={() => handleDeleteClick(file)}
						aria-label="Delete file"
					>
						<Trash2 class="size-4" />
					</Button>
				</div>
			</Card>
		{/each}
	</div>
{:else}
	<!-- List view -->
	<DataTable
		{columns}
		data={filteredFiles}
		bind:sortColumn
		bind:sortDirection
		bind:pageSize
		bind:currentPage
	>
		{#snippet cell({ row: file, column })}
			{const Icon = $derived(kindIcons[file.kind])}
			{#if column.id === 'name'}
				<div class="flex min-w-0 items-center gap-2">
					<Icon class="size-4 shrink-0 text-muted-foreground" />
					<div class="min-w-0">
						<div class="flex items-center gap-2">
							<span class="truncate font-medium text-foreground" title={file.name}>
								{file.name}
							</span>
							{#if file.source === 'external'}
								<Badge variant="secondary" class="shrink-0 gap-1">
									<Link2 class="size-3" />
									External
								</Badge>
							{/if}
							{#if file.orphaned}
								<Badge
									variant="outline"
									class="shrink-0 gap-1 border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-400"
								>
									<AlertTriangle class="size-3" />
									Orphaned
								</Badge>
							{/if}
						</div>
						{#if file.note}
							<p class="truncate text-xs text-muted-foreground italic" title={file.note}>
								{file.note}
							</p>
						{/if}
						{#if isPreviewable(file)}
							<button
								type="button"
								class="cursor-pointer text-xs text-muted-foreground transition-colors hover:text-primary"
								onclick={() => openPreview(file)}
							>
								Preview
							</button>
						{/if}
					</div>
				</div>
			{:else if column.id === 'kind'}
				<Badge variant="secondary">{kindLabels[file.kind]}</Badge>
			{:else if column.id === 'size'}
				<span class="font-mono text-sm">{formatSize(file.size)}</span>
			{:else if column.id === 'folder'}
				<span class="truncate text-foreground" title={file.folder}>{file.folder}</span>
			{:else if column.id === 'quizTitle'}
				{#if file.quizTitle}
					<span class="truncate text-foreground" title={file.quizTitle}>{file.quizTitle}</span>
				{:else}
					<span class="text-muted-foreground italic">—</span>
				{/if}
			{:else if column.id === 'uploadedAt'}
				{formatDate(file.uploadedAt)}
			{:else if column.id === 'actions'}
				<div class="flex justify-end gap-1">
					<Button
						variant="ghost"
						size="icon-sm"
						class="cursor-pointer"
						onclick={() => handleEditClick(file)}
						aria-label="Edit file details"
					>
						<Pencil class="size-4" />
					</Button>
					<Button
						variant="ghost"
						size="icon-sm"
						class="cursor-pointer text-destructive hover:bg-destructive/10 hover:text-destructive"
						onclick={() => handleDeleteClick(file)}
						aria-label="Delete file"
					>
						<Trash2 class="size-4" />
					</Button>
				</div>
			{/if}
		{/snippet}
	</DataTable>
{/if}

<datalist id="folder-names">
	{#each data.folders as folder (folder)}
		<option value={folder}></option>
	{/each}
</datalist>

<!-- Delete confirmation dialog -->
<AlertDialog.Root bind:open={deleteDialogOpen}>
	<AlertDialog.Content>
		<AlertDialog.Header>
			<AlertDialog.Title>
				Delete {fileToDelete?.source === 'external' ? 'URL' : 'File'}
			</AlertDialog.Title>
			<AlertDialog.Description>
				Are you sure you want to delete "{fileToDelete?.name}"?
				{#if fileToDelete?.source === 'external'}
					The external URL will be removed from the library — the remote file itself is not
					affected.
				{:else if fileToDelete?.orphaned}
					This file is not referenced by any question.
				{:else}
					This file is referenced by a quiz question and will no longer display.
				{/if}
				This action cannot be undone.
			</AlertDialog.Description>
		</AlertDialog.Header>
		<AlertDialog.Footer>
			<AlertDialog.Cancel onclick={() => (fileToDelete = null)}>Cancel</AlertDialog.Cancel>
			<AlertDialog.Action>
				<form method="POST" action="?/delete" {@attach enhanceAttachment(handleDeleteSubmit)}>
					<input type="hidden" name="key" value={fileToDelete?.key} />
					<button type="submit" class="w-full">Delete</button>
				</form>
			</AlertDialog.Action>
		</AlertDialog.Footer>
	</AlertDialog.Content>
</AlertDialog.Root>

<!-- Edit file details dialog (rename, note, folder) -->
{#if detailsDialogOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<div
			class="absolute inset-0 bg-black/50"
			onclick={() => (detailsDialogOpen = false)}
			onkeydown={(e) => e.key === 'Escape' && (detailsDialogOpen = false)}
			role="button"
			tabindex="-1"
			aria-label="Close dialog"
		></div>
		<div
			class="relative w-full max-w-md rounded-lg border border-border bg-background p-6 shadow-lg"
			role="dialog"
			aria-modal="true"
			aria-labelledby="details-dialog-title"
		>
			<h2 id="details-dialog-title" class="text-lg font-semibold text-foreground">
				Edit File Details
			</h2>
			<p class="mt-1 truncate text-sm text-muted-foreground" title={fileToEdit?.url ?? ''}>
				{fileToEdit?.source === 'external' ? fileToEdit?.url : fileToEdit?.relativePath}
			</p>
			{#if fileToEdit?.publicUrl}
				<div class="mt-1 flex items-center gap-1.5">
					<code
						class="min-w-0 flex-1 truncate rounded bg-muted px-1.5 py-0.5 text-xs"
						title={fileToEdit.publicUrl}
					>
						{fileToEdit.publicUrl}
					</code>
					<Button
						variant="ghost"
						size="icon-sm"
						class="shrink-0 cursor-pointer"
						onclick={copyPublicUrl}
						aria-label="Copy public URL"
						title="Copy public URL"
					>
						{#if copiedPublicUrl}
							<Check class="size-3.5 text-green-600" />
						{:else}
							<Copy class="size-3.5" />
						{/if}
					</Button>
				</div>
			{/if}
			<form
				method="POST"
				action="?/updateMeta"
				{@attach enhanceAttachment(handleDetailsSubmit)}
				class="mt-4 flex flex-col gap-3"
			>
				<input type="hidden" name="key" value={fileToEdit?.key} />
				<div class="space-y-1.5">
					<label for="edit-name" class="text-sm font-medium text-foreground">Name</label>
					<Input
						id="edit-name"
						name="name"
						type="text"
						bind:value={editName}
						placeholder="Display name"
					/>
					<p class="text-xs text-muted-foreground">
						Clearing the name restores the original file name.
					</p>
				</div>
				<div class="space-y-1.5">
					<label for="edit-note" class="text-sm font-medium text-foreground">Note (optional)</label>
					<Textarea
						id="edit-note"
						name="note"
						bind:value={editNote}
						rows={2}
						placeholder="Add a note about this file..."
					/>
				</div>
				<div class="space-y-1.5">
					<label for="edit-folder" class="text-sm font-medium text-foreground">
						Folder (optional)
					</label>
					<Input
						id="edit-folder"
						name="folder"
						type="text"
						bind:value={editFolder}
						placeholder="Folder name"
						list="folder-names"
						autocomplete="off"
					/>
					<p class="text-xs text-muted-foreground">Clear to return to the default folder.</p>
				</div>
				<div class="mt-2 flex justify-end gap-2">
					<Button
						type="button"
						variant="outline"
						class="cursor-pointer"
						onclick={() => (detailsDialogOpen = false)}
					>
						Cancel
					</Button>
					<Button type="submit" class="cursor-pointer">Save</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Upload file dialog -->
{#if uploadDialogOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<div
			class="absolute inset-0 bg-black/50"
			onclick={() => (uploadDialogOpen = false)}
			onkeydown={(e) => e.key === 'Escape' && (uploadDialogOpen = false)}
			role="button"
			tabindex="-1"
			aria-label="Close dialog"
		></div>
		<div
			class="relative w-full max-w-md rounded-lg border border-border bg-background p-6 shadow-lg"
			role="dialog"
			aria-modal="true"
			aria-labelledby="upload-dialog-title"
		>
			<h2 id="upload-dialog-title" class="text-lg font-semibold text-foreground">Upload File</h2>
			<p class="mt-1 text-sm text-muted-foreground">
				Add an image, audio, or video file (max 50MB) to the library.
			</p>
			<form
				method="POST"
				action="?/upload"
				enctype="multipart/form-data"
				{@attach enhanceAttachment(handleUploadSubmit)}
				class="mt-4 flex flex-col gap-3"
			>
				<div class="space-y-1.5">
					<label for="upload-file" class="text-sm font-medium text-foreground">
						File <span class="text-destructive">*</span>
					</label>
					<Input
						id="upload-file"
						name="file"
						type="file"
						accept="image/*,audio/*,video/*"
						required
					/>
				</div>
				<div class="space-y-1.5">
					<label for="upload-name" class="text-sm font-medium text-foreground">
						Name (optional)
					</label>
					<Input
						id="upload-name"
						name="name"
						type="text"
						bind:value={uploadName}
						placeholder="Defaults to the uploaded file name"
					/>
				</div>
				<div class="space-y-1.5">
					<label for="upload-note" class="text-sm font-medium text-foreground">
						Note (optional)
					</label>
					<Textarea
						id="upload-note"
						name="note"
						bind:value={uploadNote}
						rows={2}
						placeholder="Add a note about this file..."
					/>
				</div>
				<div class="space-y-1.5">
					<label for="upload-folder" class="text-sm font-medium text-foreground">
						Folder (optional)
					</label>
					<Input
						id="upload-folder"
						name="folder"
						type="text"
						bind:value={uploadFolder}
						placeholder="e.g. Marketing assets"
						list="folder-names"
						autocomplete="off"
					/>
				</div>
				<div class="mt-2 flex justify-end gap-2">
					<Button
						type="button"
						variant="outline"
						class="cursor-pointer"
						onclick={() => (uploadDialogOpen = false)}
					>
						Cancel
					</Button>
					<Button type="submit" class="cursor-pointer">Upload</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Add external URL dialog -->
{#if addUrlDialogOpen}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<div
			class="absolute inset-0 bg-black/50"
			onclick={() => (addUrlDialogOpen = false)}
			onkeydown={(e) => e.key === 'Escape' && (addUrlDialogOpen = false)}
			role="button"
			tabindex="-1"
			aria-label="Close dialog"
		></div>
		<div
			class="relative w-full max-w-md rounded-lg border border-border bg-background p-6 shadow-lg"
			role="dialog"
			aria-modal="true"
			aria-labelledby="add-url-dialog-title"
		>
			<h2 id="add-url-dialog-title" class="text-lg font-semibold text-foreground">
				Add External URL
			</h2>
			<p class="mt-1 text-sm text-muted-foreground">
				Register an image, audio, or video URL hosted on another server. The file is referenced by
				URL — it is not copied into local storage.
			</p>
			<form
				method="POST"
				action="?/addExternal"
				{@attach enhanceAttachment(handleAddSubmit)}
				class="mt-4 flex flex-col gap-3"
			>
				<div class="space-y-1.5">
					<label for="ext-url" class="text-sm font-medium text-foreground">
						Media URL <span class="text-destructive">*</span>
					</label>
					<Input
						id="ext-url"
						name="url"
						type="url"
						bind:value={addUrl}
						placeholder="https://example.com/image.png"
						required
					/>
				</div>
				<div class="space-y-1.5">
					<label for="ext-name" class="text-sm font-medium text-foreground">Name (optional)</label>
					<Input
						id="ext-name"
						name="name"
						type="text"
						bind:value={addName}
						placeholder="Defaults to the file name from the URL"
					/>
				</div>
				<div class="space-y-1.5">
					<label for="ext-note" class="text-sm font-medium text-foreground">Note (optional)</label>
					<Textarea
						id="ext-note"
						name="note"
						bind:value={addNote}
						rows={2}
						placeholder="Add a note about this file..."
					/>
				</div>
				<div class="space-y-1.5">
					<label for="ext-folder" class="text-sm font-medium text-foreground">
						Folder (optional)
					</label>
					<Input
						id="ext-folder"
						name="folder"
						type="text"
						bind:value={addFolder}
						placeholder="e.g. Marketing assets"
						list="folder-names"
						autocomplete="off"
					/>
				</div>
				<div class="mt-2 flex justify-end gap-2">
					<Button
						type="button"
						variant="outline"
						class="cursor-pointer"
						onclick={() => (addUrlDialogOpen = false)}
					>
						Cancel
					</Button>
					<Button type="submit" class="cursor-pointer">Add URL</Button>
				</div>
			</form>
		</div>
	</div>
{/if}

<!-- Media preview dialog -->
{#if previewFile}
	<div class="fixed inset-0 z-50 flex items-center justify-center p-4">
		<div
			class="absolute inset-0 bg-black/70"
			onclick={() => (previewFile = null)}
			onkeydown={(e) => e.key === 'Escape' && (previewFile = null)}
			role="button"
			tabindex="-1"
			aria-label="Close preview"
		></div>
		<div
			class="relative w-full max-w-4xl rounded-lg border border-border bg-background p-4 shadow-lg"
			role="dialog"
			aria-modal="true"
			aria-labelledby="preview-dialog-title"
		>
			<div class="mb-3 flex items-center justify-between gap-4">
				<div class="min-w-0">
					<h2 id="preview-dialog-title" class="truncate text-sm font-semibold text-foreground">
						{previewFile.name}
					</h2>
					{#if previewFile.source === 'external'}
						<p class="truncate text-xs text-muted-foreground" title={previewFile.url ?? ''}>
							{previewFile.url}
						</p>
					{/if}
				</div>
				<Button
					variant="ghost"
					size="icon-sm"
					class="cursor-pointer"
					onclick={() => (previewFile = null)}
					aria-label="Close preview"
				>
					<X class="size-4" />
				</Button>
			</div>
			{#if previewFile.kind === 'image'}
				<img
					src={previewUrl(previewFile)}
					alt={previewFile.name}
					class="mx-auto max-h-[75vh] max-w-full rounded-md object-contain"
				/>
			{:else if previewFile.kind === 'video'}
				<!-- previewUrl is a dynamic upload/external URL, not an app route -->
				<!-- svelte-ignore a11y_media_has_caption -->
				<video
					src={previewUrl(previewFile)}
					controls
					class="mx-auto max-h-[75vh] max-w-full rounded-md bg-black"
				></video>
			{:else}
				<div class="flex flex-col items-center gap-4 py-8">
					<FileAudio class="size-12 text-muted-foreground" />
					<!-- previewUrl is a dynamic upload/external URL, not an app route -->
					<audio src={previewUrl(previewFile)} controls class="w-full max-w-lg"></audio>
				</div>
			{/if}
		</div>
	</div>
{/if}
