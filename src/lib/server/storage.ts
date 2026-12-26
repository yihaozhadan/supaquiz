import { mkdir, writeFile, unlink, rmdir, readFile } from 'fs/promises';
import { join, dirname, sep } from 'path';
import { DATA_DIR as DATA_DIR_ENV } from '$app/env/private';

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
 * The stored mediaUrl is the path relative to DATA_DIR (with leading slash).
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

	// Return relative path for storage in database
	return `/uploads/quizzes/${quizId}/${fileName}`;
}

/**
 * Save a file uploaded directly to the media library (not tied to a quiz).
 *
 * Files are stored at: `uploads/library/<fileUuid>.<ext>`
 * The stored mediaUrl is the path relative to DATA_DIR (with leading slash).
 */
export async function saveLibraryMedia(file: File): Promise<string> {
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

	return `/uploads/library/${fileName}`;
}

/**
 * Delete a media file from disk and clean up empty parent directories.
 * Walks upward from the file's parent, removing empty directories until
 * reaching the uploads root or a non-empty directory.
 */
export async function deleteQuestionMedia(mediaUrl: string): Promise<void> {
	const absolutePath = join(dataDir(), mediaUrl);

	// Safety: ensure the path is inside UPLOADS_DIR
	const normalizedUploads = uploadsDir();
	if (absolutePath !== normalizedUploads && !absolutePath.startsWith(normalizedUploads + sep)) {
		console.warn(`Invalid mediaUrl path outside UPLOADS_DIR: ${mediaUrl}`);
		return;
	}

	try {
		await unlink(absolutePath);
	} catch {
		// File may already be gone; continue to clean up empty dirs
	}

	// Clean up empty parent directories up to (but not including) UPLOADS_DIR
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
 * Returns the new relative mediaUrl, or `null` if the source file could not
 * be found (e.g. it was not included alongside an imported JSON export).
 */
export async function copyQuestionMedia(
	oldMediaUrl: string,
	newQuizId: string
): Promise<string | null> {
	const absoluteOld = join(dataDir(), oldMediaUrl);

	let data: Buffer;
	try {
		data = await readFile(absoluteOld);
	} catch {
		return null;
	}

	const fileExt = oldMediaUrl.split('.').pop() || 'bin';
	const fileName = `${crypto.randomUUID()}.${fileExt}`;
	const quizDir = join(uploadsDir(), 'quizzes', newQuizId);

	await mkdir(quizDir, { recursive: true });
	await writeFile(join(quizDir, fileName), data);

	return `/uploads/quizzes/${newQuizId}/${fileName}`;
}

export function getMediaPath(mediaUrl: string): string {
	// Convert stored URL to absolute path if needed
	return join(dataDir(), mediaUrl);
}
