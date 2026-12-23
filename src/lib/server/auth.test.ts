import { describe, it, expect, beforeEach, beforeAll, vi, type Mock } from 'vitest';
import type { Cookies } from '@sveltejs/kit';
import type * as authModule from './auth';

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

// Mock SvelteKit's private env module (unresolvable under bun:test, and this
// file evaluates before the filesystem test files register their own mock).
vi.mock('$app/env/private', () => ({
	ADMIN_USER: 'test-admin',
	ADMIN_PASS_HASH: 'test-pass-hash',
	COOKIE_SECURE: 'false',
	DATA_DIR: './data',
	DATABASE_URL: ':memory:',
	SESSION_SECRET: 'test-secret-key-for-testing'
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

// `./auth` is imported dynamically inside beforeAll: bun:test links static
// import graphs before vi.mock calls run, and `$app/env/private` cannot be
// resolved at link time.
let auth: typeof authModule;

describe('Session Helpers', () => {
	let cookies: Cookies;
	let getCookie: Mock;
	let setCookie: Mock;
	let deleteCookie: Mock;

	beforeAll(async () => {
		auth = await import('./auth');
	});

	beforeEach(() => {
		getCookie = vi.fn();
		setCookie = vi.fn();
		deleteCookie = vi.fn();
		cookies = { get: getCookie, set: setCookie, delete: deleteCookie } as unknown as Cookies;
	});

	describe('createSession', () => {
		it('should create a session cookie with valid JWT', async () => {
			await auth.createSession('testuser', cookies);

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
			await auth.createSession('testuser', cookies);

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

			const result = await auth.verifySession(cookies);

			expect(result).toBeNull();
		});

		it('should return null for invalid token', async () => {
			getCookie.mockReturnValue('invalid-token');

			const result = await auth.verifySession(cookies);

			expect(result).toBeNull();
		});

		it('should return null for malformed token', async () => {
			getCookie.mockReturnValue('not-a-jwt');

			const result = await auth.verifySession(cookies);

			expect(result).toBeNull();
		});
	});

	describe('deleteSession', () => {
		it('should delete the session cookie', () => {
			auth.deleteSession(cookies);

			expect(deleteCookie).toHaveBeenCalledWith('admin_session', {
				httpOnly: true,
				path: '/',
				secure: false,
				sameSite: 'lax'
			});
		});
	});
});
