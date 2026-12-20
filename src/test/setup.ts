import '@testing-library/jest-dom';
import { vi } from 'vitest';

// Mock SvelteKit's $app/env/private module
vi.mock('$app/env/private', () => ({
	ADMIN_USER: 'test-admin',
	ADMIN_PASS_HASH: 'test-pass-hash',
	COOKIE_SECURE: 'false',
	DATA_DIR: './data',
	DATABASE_URL: ':memory:',
	SESSION_SECRET: 'test-secret-key-for-testing'
}));
