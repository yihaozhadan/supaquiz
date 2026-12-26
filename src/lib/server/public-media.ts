import { readFile } from 'fs/promises';
import { error } from '@sveltejs/kit';
import type { MediaKind } from '../media';
import { MIME_MAP } from './mime-types';
import { findUploadByUuid } from './storage';

/**
 * Serve an uploaded media file by its public-path uuid. The kind-prefixed
 * routes (/images, /video, /sound, /other) call this with their segment; the
 * uuid resolves to `<uuid>.<ext>` somewhere under the uploads directory.
 *
 * Uuids are immutable — a given uuid always maps to the same bytes — so
 * responses are cached aggressively.
 */
export async function servePublicMedia(kind: MediaKind, uuid: string): Promise<Response> {
	const file = await findUploadByUuid(kind, uuid);
	if (!file) {
		throw error(404, 'Not found');
	}

	try {
		const data = await readFile(file.absolutePath);
		const contentType = MIME_MAP[file.ext] ?? 'application/octet-stream';
		return new Response(data, {
			headers: {
				'Content-Type': contentType,
				'Cache-Control': 'public, max-age=31536000, immutable'
			}
		});
	} catch {
		throw error(404, 'File not found');
	}
}
