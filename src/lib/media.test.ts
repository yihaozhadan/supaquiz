import { describe, it, expect } from 'vitest';
import { mediaKind, mediaReferenceKey, parsePublicMediaPath, publicMediaPath } from './media';

const UUID = '123e4567-e89b-42d3-a456-426614174000';

describe('mediaKind', () => {
	it('classifies image extensions', () => {
		for (const url of [
			'/uploads/a.jpg',
			'/uploads/b.jpeg',
			'/uploads/c.PNG',
			'/uploads/d.gif',
			'https://cdn.example.com/e.webp'
		]) {
			expect(mediaKind(url)).toBe('image');
		}
	});

	it('classifies audio and video extensions', () => {
		expect(mediaKind('/uploads/a.mp3')).toBe('audio');
		expect(mediaKind('/uploads/b.wav')).toBe('audio');
		expect(mediaKind('/uploads/c.ogg')).toBe('audio');
		expect(mediaKind('/uploads/d.mp4')).toBe('video');
		expect(mediaKind('/uploads/e.webm')).toBe('video');
		expect(mediaKind('/uploads/f.ogv')).toBe('video');
	});

	it('ignores query strings and fragments', () => {
		expect(mediaKind('/uploads/a.jpg?v=2#frag')).toBe('image');
		expect(mediaKind('/uploads/b.mp4?token=xyz')).toBe('video');
	});

	it('falls back to other for unknown or missing extensions', () => {
		expect(mediaKind('/uploads/a.pdf')).toBe('other');
		expect(mediaKind('/uploads/noext')).toBe('other');
		expect(mediaKind('')).toBe('other');
	});

	it('classifies public media paths by prefix', () => {
		expect(mediaKind(`/images/${UUID}`)).toBe('image');
		expect(mediaKind(`/sound/${UUID}`)).toBe('audio');
		expect(mediaKind(`/video/${UUID}`)).toBe('video');
		expect(mediaKind(`/other/${UUID}`)).toBe('other');
	});
});

describe('publicMediaPath / parsePublicMediaPath', () => {
	it('round-trips kind and uuid', () => {
		expect(publicMediaPath('image', UUID)).toBe(`/images/${UUID}`);
		expect(publicMediaPath('audio', UUID)).toBe(`/sound/${UUID}`);
		expect(publicMediaPath('video', UUID)).toBe(`/video/${UUID}`);
		expect(publicMediaPath('other', UUID)).toBe(`/other/${UUID}`);
		expect(parsePublicMediaPath(`/images/${UUID}`)).toEqual({ kind: 'image', uuid: UUID });
		expect(parsePublicMediaPath(`/sound/${UUID}`)).toEqual({ kind: 'audio', uuid: UUID });
	});

	it('rejects non-uuid ids and other paths', () => {
		expect(parsePublicMediaPath('/images/not-a-uuid')).toBeNull();
		expect(parsePublicMediaPath('/images/')).toBeNull();
		expect(parsePublicMediaPath('/uploads/a.png')).toBeNull();
		expect(parsePublicMediaPath('https://x.com/images/' + UUID)).toBeNull();
	});
});

describe('mediaReferenceKey', () => {
	it('unifies public paths and legacy uploads paths for the same file', () => {
		expect(mediaReferenceKey(`/images/${UUID}`)).toBe(`uuid:${UUID}`);
		expect(mediaReferenceKey(`/uploads/quizzes/q1/${UUID}.png`)).toBe(`uuid:${UUID}`);
		expect(mediaReferenceKey(`/uploads/library/${UUID}.mp3`)).toBe(`uuid:${UUID}`);
	});

	it('keeps non-uuid local paths and external URLs distinct', () => {
		expect(mediaReferenceKey('/uploads/quizzes/q1/photo.png')).toBe('uploads/quizzes/q1/photo.png');
		expect(mediaReferenceKey('https://cdn.example.com/a.png?v=1')).toBe(
			'https://cdn.example.com/a.png'
		);
	});
});
