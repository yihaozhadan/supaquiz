export type MediaKind = 'image' | 'audio' | 'video' | 'other';

/** URL path prefix serving each media kind (uuid identifies the file). */
const PUBLIC_PREFIX: Record<MediaKind, string> = {
	image: 'images',
	audio: 'sound',
	video: 'video',
	other: 'other'
};

const PREFIX_KIND: Record<string, MediaKind> = {
	images: 'image',
	sound: 'audio',
	video: 'video',
	other: 'other'
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when `id` is a uuid-shaped file id (the basename of an uploaded file). */
export function isMediaUuid(id: string): boolean {
	return UUID_RE.test(id);
}

/**
 * Public root-relative URL path for an uploaded media file, e.g.
 * `/images/<uuid>`. The path carries no extension — the server resolves the
 * uuid back to the stored file and its real content type.
 */
export function publicMediaPath(kind: MediaKind, uuid: string): string {
	return `/${PUBLIC_PREFIX[kind]}/${uuid}`;
}

export interface PublicMediaRef {
	kind: MediaKind;
	uuid: string;
}

/**
 * Parse a public media path (`/images/<uuid>`, `/sound/<uuid>`, `/video/<uuid>`,
 * `/other/<uuid>`) into its kind and file uuid. Returns null for anything else.
 */
export function parsePublicMediaPath(path: string): PublicMediaRef | null {
	const match = path.split(/[?#]/)[0].match(/^\/(images|video|sound|other)\/([^/]+)$/);
	if (!match || !isMediaUuid(match[2])) return null;
	return { kind: PREFIX_KIND[match[1]], uuid: match[2].toLowerCase() };
}

/** Classify a media URL by its public path prefix or file extension. */
export function mediaKind(url: string): MediaKind {
	const path = url.split(/[?#]/)[0];
	// Public media paths carry no extension, so the prefix is authoritative.
	// Only root-relative paths qualify — absolute URLs keep extension-based
	// classification so external links are not misread by their path prefix.
	if (path.startsWith('/')) {
		const pub = parsePublicMediaPath(path);
		if (pub) return pub.kind;
	}
	const ext = path.split('.').pop()?.toLowerCase() ?? '';
	if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) return 'image';
	if (['mp3', 'wav', 'ogg'].includes(ext)) return 'audio';
	if (['mp4', 'webm', 'ogv'].includes(ext)) return 'video';
	return 'other';
}

/**
 * Canonical identity for media reference counting. Local files key on their
 * uuid filename so legacy `/uploads/...` paths and public `/images/...` (etc.)
 * paths pointing at the same file compare equal. External URLs key on the URL
 * itself (query/hash stripped).
 */
export function mediaReferenceKey(mediaUrl: string): string {
	const clean = mediaUrl.split(/[?#]/)[0];
	const pub = parsePublicMediaPath(clean);
	if (pub) return `uuid:${pub.uuid}`;
	if (clean.startsWith('/')) {
		const base = clean.split('/').pop() ?? '';
		const dot = base.lastIndexOf('.');
		const stem = dot > 0 ? base.slice(0, dot) : base;
		if (isMediaUuid(stem)) return `uuid:${stem.toLowerCase()}`;
		return clean.replace(/^\/+/, '');
	}
	return clean;
}
