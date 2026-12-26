import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { readFileSync, rmSync, existsSync } from 'fs';
import { join } from 'path';
import { createTestTempDir, eagerTestTempDir } from '../../test/test-temp-dir';

// Assigned at module top level: the env module is evaluated on first import,
// which can happen before hooks run.
let tempDir = eagerTestTempDir();

vi.mock('$app/env/private', () => ({
	get DATA_DIR() {
		return tempDir;
	},
	SESSION_SECRET: 'test-secret',
	DATABASE_URL: ':memory:'
}));

function storeFile(): string {
	return join(tempDir, 'media-library.json');
}

describe('media-library', () => {
	beforeAll(async () => {
		tempDir = await createTestTempDir();
	});

	afterAll(() => {
		rmSync(tempDir, { recursive: true, force: true });
	});

	describe('addExternalMedia', () => {
		it('registers an external URL with a name derived from the URL', async () => {
			const { addExternalMedia } = await import('./media-library');
			const entry = await addExternalMedia('https://cdn.example.com/assets/photo.png');

			expect(entry.url).toBe('https://cdn.example.com/assets/photo.png');
			expect(entry.name).toBe('photo.png');
			expect(entry.id).toBeTruthy();
			expect(existsSync(storeFile())).toBe(true);
		});

		it('uses the provided name when given', async () => {
			const { addExternalMedia } = await import('./media-library');
			const entry = await addExternalMedia('https://example.com/v.mp4', 'Intro video');
			expect(entry.name).toBe('Intro video');
		});

		it('deduplicates URLs', async () => {
			const { addExternalMedia, listExternalMedia } = await import('./media-library');
			const before = (await listExternalMedia()).length;
			const entry = await addExternalMedia('https://cdn.example.com/assets/photo.png');
			const after = await listExternalMedia();

			expect(after.length).toBe(before);
			expect(after.find((e) => e.url === entry.url)?.id).toBe(entry.id);
		});

		it('rejects non-http(s) URLs', async () => {
			const { addExternalMedia } = await import('./media-library');
			await expect(addExternalMedia('ftp://example.com/x.png')).rejects.toThrow(
				'valid http(s) URL'
			);
			await expect(addExternalMedia('notaurl')).rejects.toThrow('valid http(s) URL');
		});
	});

	describe('removeExternalMedia', () => {
		it('removes the entry and its folder assignment', async () => {
			const {
				addExternalMedia,
				removeExternalMedia,
				setEntryFolder,
				listExternalMedia,
				getFolderAssignments
			} = await import('./media-library');
			const entry = await addExternalMedia('https://example.com/to-delete.png', 'temp');
			await setEntryFolder(`ext:${entry.id}`, 'Old folder');

			await removeExternalMedia(entry.id);

			const remaining = await listExternalMedia();
			expect(remaining.find((e) => e.id === entry.id)).toBeUndefined();
			const assignments = await getFolderAssignments();
			expect(assignments[`ext:${entry.id}`]).toBeUndefined();
		});
	});

	describe('setEntryMeta', () => {
		it('sets name, note, and folder; clears them with empty strings', async () => {
			const { setEntryMeta, getEntryMeta, getFolderAssignments } = await import('./media-library');
			const key = 'file:uploads/library/test.png';

			await setEntryMeta(key, {
				name: 'Hero image',
				note: 'Used on landing page',
				folder: 'Assets'
			});

			const meta = await getEntryMeta();
			expect(meta[key]).toEqual({ name: 'Hero image', note: 'Used on landing page' });
			const assignments = await getFolderAssignments();
			expect(assignments[key]).toBe('Assets');

			await setEntryMeta(key, { name: '', note: '', folder: '' });
			expect((await getEntryMeta())[key]).toBeUndefined();
			expect((await getFolderAssignments())[key]).toBeUndefined();
		});

		it('updates fields independently', async () => {
			const { setEntryMeta, getEntryMeta, getFolderAssignments } = await import('./media-library');
			const key = 'ext:partial-update';

			await setEntryMeta(key, { name: 'Keep me', folder: 'Videos' });
			await setEntryMeta(key, { note: 'Just a note' });

			const meta = await getEntryMeta();
			expect(meta[key]).toEqual({ name: 'Keep me', note: 'Just a note' });
			expect((await getFolderAssignments())[key]).toBe('Videos');
		});
	});

	describe('folders', () => {
		it('sets, reads, and clears folder assignments', async () => {
			const { setEntryFolder, getFolderAssignments } = await import('./media-library');

			await setEntryFolder('file:uploads/quizzes/q1/a.png', 'Diagram');
			let assignments = await getFolderAssignments();
			expect(assignments['file:uploads/quizzes/q1/a.png']).toBe('Diagram');

			// persisted to disk
			const onDisk = JSON.parse(readFileSync(storeFile(), 'utf-8'));
			expect(onDisk.folders['file:uploads/quizzes/q1/a.png']).toBe('Diagram');

			await setEntryFolder('file:uploads/quizzes/q1/a.png', '');
			assignments = await getFolderAssignments();
			expect(assignments['file:uploads/quizzes/q1/a.png']).toBeUndefined();
		});
	});
});
