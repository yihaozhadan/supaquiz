import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdir, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { rmSync, existsSync } from 'fs';
import { createTestTempDir, eagerTestTempDir } from '../../test/test-temp-dir';

// Assigned at module top level: bun:test snapshots the mocked DATA_DIR getter
// the first time the env module is evaluated, which can happen before hooks.
let tempDir = eagerTestTempDir();

vi.mock('$app/env/private', () => ({
	get DATA_DIR() {
		return tempDir;
	},
	SESSION_SECRET: 'test-secret',
	DATABASE_URL: ':memory:'
}));

describe('storage cleanup', () => {
	// A single temp dir for the whole file: storage.ts resolves DATA_DIR once at
	// module load, and bun:test has no vi.resetModules() to re-import it.
	beforeAll(async () => {
		tempDir = await createTestTempDir();
	});

	afterAll(() => {
		rmSync(tempDir, { recursive: true, force: true });
	});

	describe('deleteQuestionMedia', () => {
		it('deletes a file and removes empty parent directories', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const filePath = join(tempDir, 'uploads', 'quizzes', 'quiz-1', 'image.png');
			await mkdir(join(tempDir, 'uploads', 'quizzes', 'quiz-1'), { recursive: true });
			await writeFile(filePath, 'data');

			await deleteQuestionMedia('/uploads/quizzes/quiz-1/image.png');

			expect(existsSync(filePath)).toBe(false);
			expect(existsSync(join(tempDir, 'uploads', 'quizzes', 'quiz-1'))).toBe(false);
		});

		it('removes empty directories up to but not including the uploads root', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const filePath = join(tempDir, 'uploads', 'quizzes', 'quiz-1', 'image.png');
			await mkdir(join(tempDir, 'uploads', 'quizzes', 'quiz-1'), { recursive: true });
			await writeFile(filePath, 'data');

			await deleteQuestionMedia('/uploads/quizzes/quiz-1/image.png');

			expect(existsSync(filePath)).toBe(false);
			expect(existsSync(join(tempDir, 'uploads', 'quizzes', 'quiz-1'))).toBe(false);
			expect(existsSync(join(tempDir, 'uploads', 'quizzes'))).toBe(false);
			expect(existsSync(join(tempDir, 'uploads'))).toBe(true);
		});

		it('does not delete sibling files or non-empty parent directories', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const dir = join(tempDir, 'uploads', 'quizzes', 'quiz-1');
			const targetFile = join(dir, 'image.png');
			const siblingFile = join(dir, 'sibling.png');
			await mkdir(dir, { recursive: true });
			await writeFile(targetFile, 'data');
			await writeFile(siblingFile, 'data');

			await deleteQuestionMedia('/uploads/quizzes/quiz-1/image.png');

			expect(existsSync(targetFile)).toBe(false);
			expect(existsSync(siblingFile)).toBe(true);
			expect(existsSync(dir)).toBe(true);
		});

		it('does not throw when the file is already missing', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			await expect(
				deleteQuestionMedia('/uploads/quizzes/quiz-1/missing.png')
			).resolves.toBeUndefined();
		});

		it('rejects paths outside UPLOADS_DIR to prevent traversal', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const secretFile = join(tempDir, 'secret.txt');
			await writeFile(secretFile, 'secret');

			await deleteQuestionMedia('/../secret.txt');

			expect(existsSync(secretFile)).toBe(true);
		});

		it('rejects absolute paths outside the data directory', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const secretFile = join(tmpdir(), 'supaquiz-secret.txt');
			await writeFile(secretFile, 'secret');

			await deleteQuestionMedia(secretFile);

			expect(existsSync(secretFile)).toBe(true);
			rmSync(secretFile, { force: true });
		});

		it('deletes a file referenced by its public /images/<uuid> path', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const uuid = '123e4567-e89b-42d3-a456-426614174000';
			const filePath = join(tempDir, 'uploads', 'quizzes', 'quiz-1', `${uuid}.png`);
			await mkdir(join(tempDir, 'uploads', 'quizzes', 'quiz-1'), { recursive: true });
			await writeFile(filePath, 'data');

			await deleteQuestionMedia(`/images/${uuid}`);

			expect(existsSync(filePath)).toBe(false);
		});

		it('ignores a public path whose kind does not match the file', async () => {
			const { deleteQuestionMedia } = await import('./storage');
			const uuid = '123e4567-e89b-42d3-a456-426614174001';
			const filePath = join(tempDir, 'uploads', 'library', `${uuid}.png`);
			await mkdir(join(tempDir, 'uploads', 'library'), { recursive: true });
			await writeFile(filePath, 'data');

			await deleteQuestionMedia(`/video/${uuid}`);

			expect(existsSync(filePath)).toBe(true);
		});
	});

	describe('getMediaPath', () => {
		it('returns the absolute path for a media URL', async () => {
			const { getMediaPath } = await import('./storage');
			const mediaPath = await getMediaPath('/uploads/quizzes/quiz-1/image.png');
			expect(mediaPath).toBe(join(tempDir, 'uploads', 'quizzes', 'quiz-1', 'image.png'));
		});

		it('resolves public media paths by uuid', async () => {
			const { getMediaPath } = await import('./storage');
			const uuid = '123e4567-e89b-42d3-a456-426614174002';
			const filePath = join(tempDir, 'uploads', 'library', `${uuid}.webp`);
			await mkdir(join(tempDir, 'uploads', 'library'), { recursive: true });
			await writeFile(filePath, 'data');

			const mediaPath = await getMediaPath(`/images/${uuid}`);
			expect(mediaPath).toBe(filePath);
		});
	});

	describe('copyQuestionMedia', () => {
		it('copies a media file and returns a new public media URL', async () => {
			const { copyQuestionMedia } = await import('./storage');
			const srcDir = join(tempDir, 'uploads', 'quizzes', 'old-quiz');
			await mkdir(srcDir, { recursive: true });
			await writeFile(join(srcDir, 'image.png'), 'data');

			const newUrl = await copyQuestionMedia('/uploads/quizzes/old-quiz/image.png', 'new-quiz');

			expect(newUrl).toMatch(/^\/images\/[0-9a-f-]{36}$/);
			const uuid = newUrl!.split('/').pop()!;
			const newPath = join(tempDir, 'uploads', 'quizzes', 'new-quiz', `${uuid}.png`);
			expect(existsSync(newPath)).toBe(true);
		});

		it('copies a file referenced by a public media path', async () => {
			const { copyQuestionMedia } = await import('./storage');
			const uuid = '123e4567-e89b-42d3-a456-426614174003';
			const srcDir = join(tempDir, 'uploads', 'library');
			await mkdir(srcDir, { recursive: true });
			await writeFile(join(srcDir, `${uuid}.mp3`), 'data');

			const newUrl = await copyQuestionMedia(`/sound/${uuid}`, 'new-quiz');

			expect(newUrl).toMatch(/^\/sound\/[0-9a-f-]{36}$/);
			const newUuid = newUrl!.split('/').pop()!;
			expect(existsSync(join(tempDir, 'uploads', 'quizzes', 'new-quiz', `${newUuid}.mp3`))).toBe(
				true
			);
		});

		it('returns null when the source file is missing', async () => {
			const { copyQuestionMedia } = await import('./storage');
			const result = await copyQuestionMedia('/uploads/quizzes/missing/image.png', 'new-quiz');
			expect(result).toBeNull();
		});
	});

	describe('saveQuestionMedia', () => {
		it('stores the file and returns its public media URL', async () => {
			const { saveQuestionMedia } = await import('./storage');
			const file = new File([new Uint8Array([1, 2, 3])], 'photo.png', { type: 'image/png' });

			const mediaUrl = await saveQuestionMedia('quiz-1', file);

			expect(mediaUrl).toMatch(/^\/images\/[0-9a-f-]{36}$/);
			const uuid = mediaUrl.split('/').pop()!;
			expect(existsSync(join(tempDir, 'uploads', 'quizzes', 'quiz-1', `${uuid}.png`))).toBe(true);
		});
	});
});
