import { fail } from '@sveltejs/kit';
import {
	listFiles,
	getQuizOptions,
	getQuizTitlesFor,
	deleteFile
} from '#lib/server/file-actions.ts';
import {
	addExternalMedia,
	removeExternalMedia,
	setEntryMeta,
	externalEntryKey,
	uploadEntryKey
} from '#lib/server/media-library.ts';
import { saveLibraryMedia } from '#lib/server/storage.ts';
import type { PageServerLoad, Actions } from './$types';

/** Default folder shown when an entry has no explicit folder assignment. */
function defaultFolder(
	f: { source: 'upload' | 'external'; quizId: string | null; relativePath: string },
	quizTitle: string | null
): string {
	if (f.source === 'external') return 'External URLs';
	if (f.relativePath.startsWith('uploads/library/')) return 'Library';
	return quizTitle ?? 'Other files';
}

function isEntryKey(key: string | null): key is string {
	return !!key && (key.startsWith('file:') || key.startsWith('ext:'));
}

export const load: PageServerLoad = async () => {
	const [files, quizzes] = await Promise.all([listFiles(), getQuizOptions()]);
	const quizTitleMap = await getQuizTitlesFor(files);

	const mapped = files.map((f) => {
		const quizTitle = f.quizId ? (quizTitleMap.get(f.quizId) ?? null) : null;
		return {
			key: f.key,
			source: f.source,
			relativePath: f.relativePath,
			urlPath: f.urlPath,
			name: f.name,
			note: f.note,
			size: f.size,
			uploadedAt: f.uploadedAt,
			kind: f.kind,
			mimeType: f.mimeType,
			url: f.url,
			folder: f.folder ?? defaultFolder(f, quizTitle),
			folderExplicit: f.folder !== null,
			quizId: f.quizId,
			questionId: f.questionId,
			orphaned: f.orphaned,
			quizTitle
		};
	});

	const folders = [...new Set(mapped.map((f) => f.folder))].sort((a, b) => a.localeCompare(b));

	return { files: mapped, quizzes, folders };
};

export const actions: Actions = {
	delete: async ({ request }) => {
		try {
			const formData = await request.formData();
			const key = formData.get('key') as string | null;
			if (!isEntryKey(key)) {
				return fail(400, { error: 'Missing or invalid file key' });
			}
			if (key.startsWith('ext:')) {
				await removeExternalMedia(key.slice(4));
			} else {
				await deleteFile(key.slice(5));
				// Clear any name/note/folder metadata left behind for the deleted file.
				await setEntryMeta(key, { name: '', note: '', folder: '' });
			}
			return { success: true, message: 'File deleted successfully' };
		} catch (error) {
			console.error('Error deleting file:', error);
			const message = error instanceof Error ? error.message : 'Failed to delete file';
			return fail(500, { error: message });
		}
	},
	upload: async ({ request }) => {
		try {
			const formData = await request.formData();
			const file = formData.get('file') as File | null;
			if (!file || file.size === 0) {
				return fail(400, { error: 'No file selected' });
			}

			const mediaUrl = await saveLibraryMedia(file);
			const name = (formData.get('name') as string | null)?.trim() || file.name;
			const note = (formData.get('note') as string | null) ?? '';
			const folder = (formData.get('folder') as string | null) ?? '';

			// mediaUrl is `/uploads/library/<uuid>.<ext>`; the entry key uses the
			// DATA_DIR-relative path without the leading slash.
			const entryKey = uploadEntryKey(mediaUrl.replace(/^\/+/, ''));
			await setEntryMeta(entryKey, { name, note, folder });

			return { success: true, message: 'File uploaded to the library' };
		} catch (error) {
			console.error('Error uploading file:', error);
			const message = error instanceof Error ? error.message : 'Failed to upload file';
			return fail(400, { error: message });
		}
	},
	addExternal: async ({ request }) => {
		try {
			const formData = await request.formData();
			const url = formData.get('url') as string | null;
			const name = formData.get('name') as string | null;
			const note = formData.get('note') as string | null;
			const folder = formData.get('folder') as string | null;
			if (!url) {
				return fail(400, { error: 'Missing URL' });
			}
			const entry = await addExternalMedia(url, name ?? undefined);
			await setEntryMeta(externalEntryKey(entry.id), {
				name: name ?? '',
				note: note ?? '',
				folder: folder ?? ''
			});
			return { success: true, message: 'External media added to the library' };
		} catch (error) {
			console.error('Error adding external media:', error);
			const message = error instanceof Error ? error.message : 'Failed to add external media';
			return fail(400, { error: message });
		}
	},
	updateMeta: async ({ request }) => {
		try {
			const formData = await request.formData();
			const key = formData.get('key') as string | null;
			if (!isEntryKey(key)) {
				return fail(400, { error: 'Missing or invalid file key' });
			}
			await setEntryMeta(key, {
				name: (formData.get('name') as string | null) ?? '',
				note: (formData.get('note') as string | null) ?? '',
				folder: (formData.get('folder') as string | null) ?? ''
			});
			return { success: true, message: 'File details updated' };
		} catch (error) {
			console.error('Error updating file details:', error);
			const message = error instanceof Error ? error.message : 'Failed to update file details';
			return fail(500, { error: message });
		}
	}
};
