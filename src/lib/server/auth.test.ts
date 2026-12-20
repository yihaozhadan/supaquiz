import { describe, it, expect, beforeEach, vi, type Mock } from 'vitest';
import { createSession, verifySession, deleteSession } from './auth';
import type { Cookies } from '@sveltejs/kit';

// Mock jose to avoid crypto issues in test environment
vi.mock('jose', () => ({
	SignJWT: class {
		constructor(payload: Record<string, string>) {
			this.payload = payload;
		}
		setProtectedHeader() {
			return this;
		}
		setIssuedAt() {
			return this;
		}
		setExpirationTime() {
			return this;
		}
		async sign() {
			return 'mock-jwt-token';
		}
		payload: Record<string, string>;
	},
	jwtVerify: vi.fn()
}));

// Mock the db module to avoid database initialization in tests
vi.mock('./db', () => ({
	db: {
		query: {
			admin: {
				findFirst: vi.fn()
			}
		}
	}
}));

describe('Session Helpers', () => {
	let cookies: Cookies;
	let getCookie: Mock;
	let setCookie: Mock;
	let deleteCookie: Mock;

	beforeEach(() => {
		getCookie = vi.fn();
		setCookie = vi.fn();
		deleteCookie = vi.fn();
		cookies = { get: getCookie, set: setCookie, delete: deleteCookie } as unknown as Cookies;
	});

	describe('createSession', () => {
		it('should create a session cookie with valid JWT', async () => {
			await createSession('testuser', cookies);

			expect(setCookie).toHaveBeenCalledWith(
				'admin_session',
				expect.any(String),
				expect.objectContaining({
					httpOnly: true,
					path: '/',
					sameSite: 'lax'
				})
			);
		});

		it('should set cookie with correct expiry', async () => {
			await createSession('testuser', cookies);

			expect(setCookie).toHaveBeenCalledWith(
				'admin_session',
				expect.any(String),
				expect.objectContaining({
					maxAge: 24 * 60 * 60 // 24 hours in seconds
				})
			);
		});
	});

	describe('verifySession', () => {
		it('should return null when no session cookie exists', async () => {
			getCookie.mockReturnValue(undefined);

			const result = await verifySession(cookies);

			expect(result).toBeNull();
		});

		it('should return null for invalid token', async () => {
			getCookie.mockReturnValue('invalid-token');

			const result = await verifySession(cookies);

			expect(result).toBeNull();
		});

		it('should return null for malformed token', async () => {
			getCookie.mockReturnValue('not-a-jwt');

			const result = await verifySession(cookies);

			expect(result).toBeNull();
		});
	});

	describe('deleteSession', () => {
		it('should delete the session cookie', () => {
			deleteSession(cookies);

			expect(deleteCookie).toHaveBeenCalledWith('admin_session', {
				httpOnly: true,
				path: '/',
				secure: false,
				sameSite: 'lax'
			});
		});
	});
});
