import { defineConfig } from '@playwright/test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const e2eDataDir = mkdtempSync(path.join(tmpdir(), 'supaquiz-e2e-'));
process.on('exit', () => {
	rmSync(e2eDataDir, { recursive: true, force: true });
});
const e2eDatabasePath = path.join(e2eDataDir, 'supaquiz-test.db');

export default defineConfig({
	// The suite shares one SQLite database and the app enforces a global
	// 5-active-quizzes cap; parallel workers race on that cap and leak active
	// quizzes when a test fails mid-flow. Serial workers keep runs deterministic.
	workers: 1,
	webServer: {
		command: 'bun run build && bunx drizzle-kit migrate && bun run preview',
		port: 4173,
		timeout: 180_000,
		reuseExistingServer: false,
		env: {
			DATABASE_URL: e2eDatabasePath,
			ADMIN_USER: 'admin',
			ADMIN_PASS_HASH:
				'JGFyZ29uMmlkJHY9MTkkbT02NTUzNix0PTMscD00JEI1NkdoMHVNVUQ2dnQ2Z0hOcGtWRUEkWEZRV3RqdFg2YkV6ejJHclZ2SHpYVWRXWmd3Qk5XbzQrVHR1SnlReTEzUQ==',
			SESSION_SECRET: 'test-secret-key-for-e2e-testing',
			PORT: '4173',
			DATA_DIR: e2eDataDir,
			MAX_FILE_SIZE: '52428800'
		}
	},
	testMatch: '**/*.e2e.{ts,js}'
});
