import { readdir, stat, unlink, rmdir } from 'fs/promises';
import type { Dirent } from 'fs';
import { join, relative, dirname, sep, posix } from 'path';
import { DATA_DIR as DATA_DIR_ENV } from '$app/env/private';
import { db } from './db';
import { quiz, question } from './db/schema';
import { inArray } from 'drizzle-orm';
import { EXT_TO_MIME, type FileKind } from './mime-types';
import { isMediaUuid, mediaKind, mediaReferenceKey, publicMediaPath } from '../media';
import {
	listExternalMedia,
	getFolderAssignments,
	getEntryMeta,
	uploadEntryKey,
	externalEntryKey
} from './media-library';

// Resolved lazily so tests can point DATA_DIR at a temp dir per file.
function dataDir(): string {
	return DATA_DIR_ENV || './data';
}

function uploadsDir(): string {
	return join(dataDir(), 'uploads');
}

export interface FileEntry {
	/** Stable client-side identity: `file:<relativePath>` or `ext:<id>`. */
	key: string;
	/** 'upload' = file on disk under DATA_DIR/uploads; 'external' = registered URL. */
	source: 'upload' | 'external';
	/** Path relative to DATA_DIR, using POSIX separators (e.g. `uploads/quizzes/<id>/...`). Empty for external entries. */
	relativePath: string;
	/** URL-safe path for the admin raw endpoint (without leading slash). Empty for external entries. */
	urlPath: string;
	name: string;
	/** Admin note attached via the library metadata, if any. */
	note: string | null;
	/** Absolute filesystem path. Null for external entries. */
	absolutePath: string | null;
	/** File size in bytes; null for external entries (unknown). */
	size: number | null;
	/** Last modification time (ms since epoch). */
	uploadedAt: Date;
	kind: FileKind;
	/** MIME type inferred from extension. */
	mimeType: string;
	/** External http(s) URL; null for uploaded files. */
	url: string | null;
	/** Public URL path (`/images/<uuid>` etc.) for uploaded files; null otherwise. */
	publicUrl: string | null;
	/** File uuid (basename of `<uuid>.<ext>`); the entry id for external files. */
	uuid: string | null;
	/** User-assigned folder name, or null when the entry uses its default folder. */
	folder: string | null;
	/** Quiz id parsed from the upload path, if present. */
	quizId: string | null;
	/** Question id parsed from the upload path, if present. */
	questionId: string | null;
	/** True when no question.mediaUrl references this file. */
	orphaned: boolean;
}

export interface QuizOption {
	id: string;
	title: string;
}

function extOf(filename: string): string {
	const idx = filename.lastIndexOf('.');
	return idx >= 0 ? filename.slice(idx + 1).toLowerCase() : '';
}

function classify(ext: string): { mime: string; kind: FileKind } {
	return EXT_TO_MIME[ext] ?? { mime: 'application/octet-stream', kind: 'other' };
}

/** Recursively walk a directory and yield absolute file paths. */
async function walk(dir: string): Promise<string[]> {
	let entries: Dirent[];
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch (err) {
		console.error(`Failed to read directory ${dir}:`, err);
		return [];
	}

	const results: string[] = [];
	for (const entry of entries) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			results.push(...(await walk(full)));
		} else if (entry.isFile()) {
			results.push(full);
		}
	}
	return results;
}

function toPosix(p: string): string {
	return p.split(sep).join(posix.sep);
}

/**
 * List all uploaded files, enriched with quiz/question associations and orphan status.
 * Orphaned = no `question.mediaUrl` references the file's relative path.
 */
export async function listFiles(): Promise<FileEntry[]> {
	const [filePaths, questions, external, assignments, entryMeta] = await Promise.all([
		walk(uploadsDir()),
		db.select().from(question),
		listExternalMedia(),
		getFolderAssignments(),
		getEntryMeta()
	]);

	// Build a set of referenced media keys: local files key on their uuid
	// filename (so legacy `/uploads/...` paths and public `/images/...` paths
	// match), external entries key on their URL.
	const referenced = new Set<string>();
	for (const q of questions) {
		if (!q.mediaUrl) continue;
		referenced.add(mediaReferenceKey(q.mediaUrl));
	}

	// File uuid when the basename is `<uuid>.<ext>`, else null.
	const uuidOf = (baseName: string) => {
		const dot = baseName.lastIndexOf('.');
		const stem = dot > 0 ? baseName.slice(0, dot) : baseName;
		return isMediaUuid(stem) ? stem.toLowerCase() : null;
	};
	// Reference key for an uploaded file: its uuid when present, otherwise its
	// DATA_DIR-relative path — matching mediaReferenceKey on the question side.
	const fileKey = (relToData: string, baseName: string) => {
		const uuid = uuidOf(baseName);
		return uuid ? `uuid:${uuid}` : relToData;
	};

	const entries: FileEntry[] = [];
	for (const abs of filePaths) {
		const relToData = toPosix(relative(dataDir(), abs));
		const relToUploads = toPosix(relative(uploadsDir(), abs));
		const name = relToUploads.split(posix.sep).pop() ?? relToUploads;
		const ext = extOf(name);
		const { mime, kind } = classify(ext);

		let info: { quizId: string; questionId: string | null; fileName: string } | null = null;
		// Parse quiz/question IDs from the upload path.
		// New flat structure: quizzes/<quizId>/<file>
		// Old nested structure: quizzes/<quizId>/questions/<questionId>/<file>
		const parts = relToUploads.split(posix.sep);
		if (parts.length === 3 && parts[0] === 'quizzes') {
			info = { quizId: parts[1], questionId: null, fileName: parts[2] };
		} else if (parts.length === 5 && parts[0] === 'quizzes' && parts[2] === 'questions') {
			info = { quizId: parts[1], questionId: parts[3], fileName: parts[4] };
		}

		let stats;
		try {
			stats = await stat(abs);
		} catch {
			continue;
		}

		const key = uploadEntryKey(relToData);
		const meta = entryMeta[key];
		const fileUuid = uuidOf(name);
		entries.push({
			key,
			source: 'upload',
			relativePath: relToData,
			urlPath: relToData,
			name: meta?.name ?? name,
			note: meta?.note ?? null,
			absolutePath: abs,
			size: stats.size,
			uploadedAt: stats.mtime,
			kind,
			mimeType: mime,
			url: null,
			publicUrl: fileUuid ? publicMediaPath(kind, fileUuid) : null,
			uuid: fileUuid,
			folder: assignments[key] ?? null,
			quizId: info?.quizId ?? null,
			questionId: info?.questionId ?? null,
			orphaned: !referenced.has(fileKey(relToData, name))
		});
	}

	for (const ext of external) {
		const kind = mediaKind(ext.url);
		const extOfUrl = extOf(ext.url.split(/[?#]/)[0]);
		const { mime } = classify(extOfUrl);
		const key = externalEntryKey(ext.id);
		const meta = entryMeta[key];
		entries.push({
			key,
			source: 'external',
			relativePath: '',
			urlPath: '',
			name: meta?.name ?? ext.name,
			note: meta?.note ?? null,
			absolutePath: null,
			size: null,
			uploadedAt: new Date(ext.createdAt),
			kind,
			mimeType: mime,
			url: ext.url,
			publicUrl: null,
			uuid: ext.id,
			folder: assignments[key] ?? null,
			quizId: null,
			questionId: null,
			orphaned: !referenced.has(mediaReferenceKey(ext.url))
		});
	}

	// Newest first
	entries.sort((a, b) => b.uploadedAt.getTime() - a.uploadedAt.getTime());
	return entries;
}

/** Lightweight quiz list for filter dropdown. */
export async function getQuizOptions(): Promise<QuizOption[]> {
	const quizzes = await db.select({ id: quiz.id, title: quiz.title }).from(quiz);
	return quizzes;
}

/** Resolve quiz titles for a set of quiz ids. */
export async function getQuizTitlesFor(entries: FileEntry[]): Promise<Map<string, string>> {
	const ids = new Set<string>();
	for (const e of entries) if (e.quizId) ids.add(e.quizId);
	if (ids.size === 0) return new Map();
	const quizzes = await db
		.select({ id: quiz.id, title: quiz.title })
		.from(quiz)
		.where(inArray(quiz.id, [...ids]));
	return new Map(quizzes.map((q) => [q.id, q.title]));
}

/**
 * Delete a single file by its relative path (relative to DATA_DIR).
 * Validates the path stays within UPLOADS_DIR to prevent traversal.
 * Removes empty parent directories after deletion.
 */
export async function deleteFile(relativePath: string): Promise<void> {
	const target = join(dataDir(), relativePath);
	const normalizedUploads = uploadsDir();
	const normalizedTarget = join(target); // Normalize to resolve .. and .

	if (
		normalizedTarget !== normalizedUploads &&
		!normalizedTarget.startsWith(normalizedUploads + sep)
	) {
		throw new Error('Invalid file path');
	}

	try {
		await unlink(target);
	} catch {
		// File may already be gone; continue to clean up empty dirs
	}

	// Clean up empty parent directories up to (but not including) UPLOADS_DIR.
	// rmdir fails on non-empty directories, which stops the walk correctly.
	let dir = dirname(target);
	while (dir !== normalizedUploads && dir.startsWith(normalizedUploads + sep)) {
		try {
			await rmdir(dir);
		} catch {
			break; // directory not empty, stop cleanup
		}
		dir = dirname(dir);
	}
}

/** Entry shape consumed by the question editor's media picker. */
export interface LibraryPickerEntry {
	key: string;
	name: string;
	/** Value to store in `question.mediaUrl` when this entry is picked. */
	mediaUrl: string;
	kind: FileKind;
	mimeType: string;
	folder: string | null;
	size: number | null;
	uploadedAt: Date;
	quizTitle: string | null;
	orphaned: boolean;
}

/**
 * List every library entry (uploads + external URLs) in a form ready for the
 * question editor's media picker.
 */
export async function listLibraryEntries(): Promise<LibraryPickerEntry[]> {
	const files = await listFiles();
	const quizTitleMap = await getQuizTitlesFor(files);
	return files.map((f) => ({
		key: f.key,
		name: f.name,
		// Uploaded files are referenced by their public path (`/images/<uuid>`
		// etc.); external entries keep their registered http(s) URL. Entries
		// without a uuid filename fall back to the legacy /uploads/ path.
		mediaUrl: f.source === 'external' ? (f.url as string) : (f.publicUrl ?? `/${f.urlPath}`),
		kind: f.kind,
		mimeType: f.mimeType,
		folder: f.folder,
		size: f.size,
		uploadedAt: f.uploadedAt,
		quizTitle: f.quizId ? (quizTitleMap.get(f.quizId) ?? null) : null,
		orphaned: f.orphaned
	}));
}

/** Resolve the absolute path for a raw file request, with traversal protection. */
export function resolveRawPath(relativePath: string): string | null {
	const target = join(dataDir(), relativePath);
	const normalizedUploads = uploadsDir();
	const normalizedTarget = join(target); // Normalize to resolve .. and .
	if (
		normalizedTarget !== normalizedUploads &&
		!normalizedTarget.startsWith(normalizedUploads + sep)
	) {
		return null;
	}
	return target;
}
