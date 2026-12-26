import { mkdir, writeFile, unlink, rmdir, readFile, readdir } from 'fs/promises';
import { join, dirname, sep, basename, relative } from 'path';
import { DATA_DIR as DATA_DIR_ENV } from '$app/env/private';
import { EXT_TO_MIME } from './mime-types';
import { isMediaUuid, parsePublicMediaPath, publicMediaPath, type MediaKind } from '../media';

// Resolved lazily so tests can point DATA_DIR at a temp dir per file.
function dataDir(): string {
	return DATA_DIR_ENV || './data';
}

function uploadsDir(): string {
	return join(dataDir(), 'uploads');
}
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

function kindForExt(ext: string): MediaKind {
	return EXT_TO_MIME[ext]?.kind ?? 'other';
}

function extOfFileName(fileName: string): string {
	const idx = fileName.lastIndexOf('.');
	return idx >= 0 ? fileName.slice(idx + 1).toLowerCase() : '';
}

function toPosixPath(p: string): string {
	return p.split(sep).join('/');
}

/** Public media URL (`/images/<uuid>` etc.) for a stored `<uuid>.<ext>` file. */
function publicUrlFor(fileName: string): string {
	const ext = extOfFileName(fileName);
	return publicMediaPath(kindForExt(ext), fileName.slice(0, -(ext.length + 1)));
}

export interface ResolvedMediaFile {
	/** Absolute filesystem path of the media file. */
	absolutePath: string;
	/** Path relative to DATA_DIR with POSIX separators (e.g. `uploads/quizzes/...`). */
	relativePath: string;
	fileName: string;
	ext: string;
}

/** Recursively find an uploaded file whose basename is `<uuid>.<ext>`. */
async function findFileByUuid(dir: string, uuid: string): Promise<string | null> {
	let entries;
	try {
		entries = await readdir(dir, { withFileTypes: true });
	} catch {
		return null;
	}
	for (const entry of entries) {
		const full = join(dir, entry.name);
		if (entry.isDirectory()) {
			const found = await findFileByUuid(full, uuid);
			if (found) return found;
		} else if (entry.isFile()) {
			const dot = entry.name.lastIndexOf('.');
			const stem = dot > 0 ? entry.name.slice(0, dot) : entry.name;
			if (stem.toLowerCase() === uuid) return full;
		}
	}
	return null;
}

/**
 * Find an uploaded file by its public-path uuid. Returns null when no file
 * matches or the resolved kind does not match the requested prefix.
 */
export async function findUploadByUuid(
	kind: MediaKind,
	uuid: string
): Promise<ResolvedMediaFile | null> {
	if (!isMediaUuid(uuid)) return null;
	const abs = await findFileByUuid(uploadsDir(), uuid.toLowerCase());
	if (!abs) return null;
	const fileName = basename(abs);
	const ext = extOfFileName(fileName);
	if (kindForExt(ext) !== kind) return null;
	return {
		absolutePath: abs,
		relativePath: toPosixPath(relative(dataDir(), abs)),
		fileName,
		ext
	};
}

/**
 * Resolve a stored mediaUrl to a file on disk. Handles both the legacy
 * `/uploads/...` paths and the public `/images|video|sound|other/<uuid>`
 * paths. Returns null for external URLs, unknown paths, and traversal
 * attempts.
 */
export async function resolveLocalMedia(mediaUrl: string): Promise<ResolvedMediaFile | null> {
	const clean = mediaUrl.split(/[?#]/)[0];
	if (/^https?:/i.test(clean)) return null;

	const pub = parsePublicMediaPath(clean);
	if (pub) {
		return findUploadByUuid(pub.kind, pub.uuid);
	}

	if (clean.startsWith('/') || clean.startsWith('uploads/')) {
		const rel = clean.replace(/^\/+/, '');
		const target = join(dataDir(), rel);
		const normalizedUploads = uploadsDir();
		const normalizedTarget = join(target);
		if (
			normalizedTarget !== normalizedUploads &&
			!normalizedTarget.startsWith(normalizedUploads + sep)
		) {
			return null;
		}
		const fileName = basename(target);
		return {
			absolutePath: target,
			relativePath: toPosixPath(rel),
			fileName,
			ext: extOfFileName(fileName)
		};
	}

	return null;
}

export async function ensureUploadDir() {
	try {
		await mkdir(uploadsDir(), { recursive: true });
	} catch {
		// Directory might already exist
	}
}

/**
 * Save an uploaded media file for a quiz question.
 *
 * Files are stored at: `uploads/quizzes/<quizId>/<fileUuid>.<ext>`
 * The quizId grouping keeps related files together without deep UUID nesting.
 * The returned mediaUrl is the public path (`/images/<uuid>` etc.) served by
 * the kind-prefixed media routes.
 */
export async function saveQuestionMedia(quizId: string, file: File): Promise<string> {
	await ensureUploadDir();

	// Validate file size
	if (file.size > MAX_FILE_SIZE) {
		throw new Error('File size exceeds 50MB limit');
	}

	// Validate MIME type
	if (!ALLOWED_MIME_TYPES.includes(file.type)) {
		throw new Error(`File type ${file.type} is not allowed`);
	}

	// Generate UUID filename
	const fileExt = file.name.split('.').pop() || 'bin';
	const fileName = `${crypto.randomUUID()}.${fileExt}`;
	const quizDir = join(uploadsDir(), 'quizzes', quizId);

	await mkdir(quizDir, { recursive: true });
	const filePath = join(quizDir, fileName);

	const arrayBuffer = await file.arrayBuffer();
	const buffer = Buffer.from(arrayBuffer);
	await writeFile(filePath, buffer);

	return publicUrlFor(fileName);
}

/**
 * Save a file uploaded directly to the media library (not tied to a quiz).
 *
 * Files are stored at: `uploads/library/<fileUuid>.<ext>`
 * The returned mediaUrl is the public path (`/images/<uuid>` etc.).
 */
export async function saveLibraryMedia(
	file: File
): Promise<{ mediaUrl: string; relativePath: string }> {
	await ensureUploadDir();

	if (file.size > MAX_FILE_SIZE) {
		throw new Error('File size exceeds 50MB limit');
	}
	if (!ALLOWED_MIME_TYPES.includes(file.type)) {
		throw new Error(`File type ${file.type} is not allowed`);
	}

	const fileExt = file.name.split('.').pop() || 'bin';
	const fileName = `${crypto.randomUUID()}.${fileExt}`;
	const libraryDir = join(uploadsDir(), 'library');

	await mkdir(libraryDir, { recursive: true });
	const arrayBuffer = await file.arrayBuffer();
	await writeFile(join(libraryDir, fileName), Buffer.from(arrayBuffer));

	return { mediaUrl: publicUrlFor(fileName), relativePath: `uploads/library/${fileName}` };
}

/**
 * Delete a media file from disk and clean up empty parent directories.
 * Walks upward from the file's parent, removing empty directories until
 * reaching the uploads root or a non-empty directory. Accepts both legacy
 * `/uploads/...` paths and public `/images|video|sound|other/<uuid>` paths.
 */
export async function deleteQuestionMedia(mediaUrl: string): Promise<void> {
	const resolved = await resolveLocalMedia(mediaUrl);
	if (!resolved) {
		console.warn(`Media URL does not resolve to an uploaded file: ${mediaUrl}`);
		return;
	}

	const absolutePath = resolved.absolutePath;
	try {
		await unlink(absolutePath);
	} catch {
		// File may already be gone; continue to clean up empty dirs
	}

	// Clean up empty parent directories up to (but not including) UPLOADS_DIR
	const normalizedUploads = uploadsDir();
	let dir = dirname(absolutePath);
	while (dir !== normalizedUploads && dir.startsWith(normalizedUploads + sep)) {
		try {
			await rmdir(dir); // fails if not empty — that's what we want
		} catch {
			break; // directory not empty, stop cleanup
		}
		dir = dirname(dir);
	}
}

/**
 * Copy an existing question media file (referenced by an old quiz's mediaUrl)
 * into the storage location for a new quiz, used during quiz import.
 *
 * Accepts legacy `/uploads/...` paths and public `/images|video|sound|other/<uuid>`
 * paths. Returns the new public mediaUrl, or `null` if the source file could
 * not be found (e.g. it was not included alongside an imported JSON export).
 */
export async function copyQuestionMedia(
	oldMediaUrl: string,
	newQuizId: string
): Promise<string | null> {
	const source = await resolveLocalMedia(oldMediaUrl);
	if (!source) return null;

	let data: Buffer;
	try {
		data = await readFile(source.absolutePath);
	} catch {
		return null;
	}

	const fileExt = source.ext || 'bin';
	const fileName = `${crypto.randomUUID()}.${fileExt}`;
	const quizDir = join(uploadsDir(), 'quizzes', newQuizId);

	await mkdir(quizDir, { recursive: true });
	await writeFile(join(quizDir, fileName), data);

	return publicUrlFor(fileName);
}

/** Resolve a stored mediaUrl to its absolute filesystem path, or null. */
export async function getMediaPath(mediaUrl: string): Promise<string | null> {
	const resolved = await resolveLocalMedia(mediaUrl);
	return resolved?.absolutePath ?? null;
}
