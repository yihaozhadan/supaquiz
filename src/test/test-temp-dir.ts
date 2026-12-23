import { mkdtemp, mkdir } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * bun:test runs all test files in a single module registry and snapshots mock
 * module exports when they are first evaluated, so the `$app/env/private`
 * mock can only point at one DATA_DIR at a time and whichever test file
 * triggered it first wins. Both filesystem test files therefore share this
 * fixed directory under Bun — and must assign it at module top level, before
 * any test runs. Vitest isolates files, so it keeps a private mkdtemp dir.
 */
export const BUN_TEST_DATA_DIR = join(tmpdir(), 'supaquiz-test-data');

export function isBunTest(): boolean {
	return typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined';
}

/** Eager value for `tempDir` at module top level (see above). */
export function eagerTestTempDir(): string {
	return isBunTest() ? BUN_TEST_DATA_DIR : '';
}

export async function createTestTempDir(): Promise<string> {
	if (isBunTest()) {
		await mkdir(BUN_TEST_DATA_DIR, { recursive: true });
		return BUN_TEST_DATA_DIR;
	}
	return mkdtemp(join(tmpdir(), 'supaquiz-'));
}
