import { readFile, writeFile, mkdir } from 'fs/promises';
import { join, dirname } from 'path';
import { DATA_DIR as DATA_DIR_ENV } from '$app/env/private';

// Resolved lazily so tests can point DATA_DIR at a temp dir per file.
function dataDir(): string {
	return DATA_DIR_ENV || './data';
}

function storePath(): string {
	return join(dataDir(), 'media-library.json');
}

/**
 * An external media URL registered in the file library. The file is referenced
 * by URL only — nothing is copied into DATA_DIR.
 */
export interface ExternalMediaEntry {
	id: string;
	/** Full http(s) URL of the remote media file. */
	url: string;
	/** Display name; defaults to the last URL path segment. */
	name: string;
	createdAt: string;
}

/** Editable metadata for a library entry (name override and note). */
export interface EntryMeta {
	/** Display-name override; absent = derived from file name / URL. */
	name?: string;
	/** Free-form admin note shown in the library. */
	note?: string;
}

interface MediaLibraryStore {
	version: 1;
	external: ExternalMediaEntry[];
	/**
	 * Virtual folder assignments keyed by entry key:
	 * `file:<relativePath>` for uploaded files, `ext:<id>` for external entries.
	 * Entries without an assignment fall back to their default folder.
	 */
	folders: Record<string, string>;
	/** Per-entry metadata overrides keyed by entry key. */
	meta: Record<string, EntryMeta>;
}

const EMPTY_STORE: MediaLibraryStore = { version: 1, external: [], folders: {}, meta: {} };

async function loadStore(): Promise<MediaLibraryStore> {
	try {
		const raw = await readFile(storePath(), 'utf-8');
		const parsed = JSON.parse(raw) as Partial<MediaLibraryStore>;
		return {
			version: 1,
			external: Array.isArray(parsed.external) ? parsed.external : [],
			folders: parsed.folders && typeof parsed.folders === 'object' ? parsed.folders : {},
			meta: parsed.meta && typeof parsed.meta === 'object' ? parsed.meta : {}
		};
	} catch {
		return { ...EMPTY_STORE };
	}
}

async function saveStore(store: MediaLibraryStore): Promise<void> {
	const path = storePath();
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, JSON.stringify(store, null, 2), 'utf-8');
}

/** Entry key used for folder assignments and client-side identity. */
export function uploadEntryKey(relativePath: string): string {
	return `file:${relativePath}`;
}

export function externalEntryKey(id: string): string {
	return `ext:${id}`;
}

function nameFromUrl(url: string): string {
	try {
		const parsed = new URL(url);
		const segment = parsed.pathname.split('/').filter(Boolean).pop();
		return segment ? decodeURIComponent(segment) : parsed.hostname;
	} catch {
		return url;
	}
}

/**
 * Register an external media URL in the library. The URL is validated as
 * http(s) and deduplicated — registering the same URL twice returns the
 * existing entry.
 */
export async function addExternalMedia(url: string, name?: string): Promise<ExternalMediaEntry> {
	const trimmed = url.trim();
	if (!/^https?:\/\//i.test(trimmed)) {
		throw new Error('Enter a valid http(s) URL');
	}

	const store = await loadStore();
	const existing = store.external.find((e) => e.url === trimmed);
	if (existing) return existing;

	const entry: ExternalMediaEntry = {
		id: crypto.randomUUID(),
		url: trimmed,
		name: name?.trim() || nameFromUrl(trimmed),
		createdAt: new Date().toISOString()
	};
	store.external.push(entry);
	await saveStore(store);
	return entry;
}

/** Remove an external entry by id. Folder assignments and metadata are cleaned up. */
export async function removeExternalMedia(id: string): Promise<void> {
	const store = await loadStore();
	const key = externalEntryKey(id);
	store.external = store.external.filter((e) => e.id !== id);
	delete store.folders[key];
	delete store.meta[key];
	await saveStore(store);
}

/** All registered external entries. */
export async function listExternalMedia(): Promise<ExternalMediaEntry[]> {
	const store = await loadStore();
	return store.external;
}

/** Folder assignments for every entry key that has one. */
export async function getFolderAssignments(): Promise<Record<string, string>> {
	const store = await loadStore();
	return store.folders;
}

/**
 * Assign an entry to a folder. An empty folder clears the assignment so the
 * entry falls back to its default folder.
 */
export async function setEntryFolder(entryKey: string, folder: string): Promise<void> {
	const store = await loadStore();
	const trimmed = folder.trim();
	if (trimmed) {
		store.folders[entryKey] = trimmed;
	} else {
		delete store.folders[entryKey];
	}
	await saveStore(store);
}

/** Metadata overrides for every entry key that has one. */
export async function getEntryMeta(): Promise<Record<string, EntryMeta>> {
	const store = await loadStore();
	return store.meta;
}

export interface EntryMetaPatch {
	/** New display name; empty string clears the override. */
	name?: string;
	/** New note; empty string clears it. */
	note?: string;
	/** New folder; empty string clears the assignment. */
	folder?: string;
}

/**
 * Update an entry's display name, note, and/or folder in one write. Empty
 * strings clear the corresponding override so the entry falls back to its
 * derived name, no note, and default folder.
 */
export async function setEntryMeta(entryKey: string, patch: EntryMetaPatch): Promise<void> {
	const store = await loadStore();
	const meta: EntryMeta = { ...(store.meta[entryKey] ?? {}) };

	if (patch.name !== undefined) {
		const value = patch.name.trim();
		if (value) meta.name = value;
		else delete meta.name;
	}
	if (patch.note !== undefined) {
		const value = patch.note.trim();
		if (value) meta.note = value;
		else delete meta.note;
	}
	if (patch.folder !== undefined) {
		const value = patch.folder.trim();
		if (value) store.folders[entryKey] = value;
		else delete store.folders[entryKey];
	}

	if (meta.name || meta.note) {
		store.meta[entryKey] = meta;
	} else {
		delete store.meta[entryKey];
	}
	await saveStore(store);
}
