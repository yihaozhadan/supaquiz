import { expect, test, type Page } from '@playwright/test';

async function login(page: Page) {
	await page.goto('/admin/login');
	await page.fill('input[name="username"]', 'admin');
	await page.fill('input[name="password"]', 'password123');
	await page.locator('form').evaluate((form) => (form as HTMLFormElement).submit());
	await page.waitForLoadState('networkidle');
	await expect(page).toHaveURL('/admin');
}

async function createQuizWithQuestion(page: Page, title: string) {
	await page.goto('/admin/quizzes/new');
	await page.fill('input[name="title"]', title);
	await page.fill('textarea[name="description"]', 'End-to-end quiz flow test');
	await page.fill('input[name="maxParticipants"]', '100');
	await page.fill('input[name="maxAttempts"]', '1');
	await page.locator('form.space-y-6').evaluate((form) => (form as HTMLFormElement).submit());
	await page.waitForLoadState('networkidle');
	await expect(page).toHaveURL(/\/admin\/quizzes\/.*\/edit/);

	const quizId = page.url().match(/\/admin\/quizzes\/([^/]+)\/edit/)?.[1];
	if (!quizId) throw new Error('Failed to determine quiz id after creation');

	// Switch to Questions tab and add a single MCQ question.
	await page.click('[data-slot="tabs-trigger"]:has-text("Questions")');
	await page.waitForLoadState('networkidle');

	await page.click('button:has-text("Add Question")');
	await expect(page.locator('[data-slot="sheet-content"]')).toBeVisible({ timeout: 5000 });

	await page.fill('textarea[name="text"]', 'What is 2 + 2?');
	await page.fill('input[placeholder="Option 1"]', '3');
	await page.fill('input[placeholder="Option 2"]', '4');
	await page.locator('[role="radio"]').nth(1).click();

	await page.click('button[type="submit"]:has-text("Add Question")');
	await page.waitForLoadState('networkidle');
	await expect(page.locator('[data-slot="sheet-content"]')).toBeHidden({ timeout: 10000 });

	// Activate the quiz so it is publicly accessible.
	await page.goto('/admin/quizzes');
	const row = page.locator('tr', { hasText: title });
	await row.locator('[data-slot="dropdown-menu-trigger"]').click();
	await page.click('[data-slot="dropdown-menu-content"] button:has-text("Activate")');
	await page.waitForLoadState('networkidle');

	return quizId;
}

/**
 * Archive a quiz after its test so it doesn't count against the global
 * 5-active-quizzes cap for the remaining tests in this run.
 */
async function archiveQuiz(page: Page, title: string) {
	await login(page);
	await page.goto('/admin/quizzes');
	const row = page.locator('tr', { hasText: title });
	await row.locator('[data-slot="dropdown-menu-trigger"]').click();
	await page.click('[data-slot="dropdown-menu-content"] button:has-text("Archive")');
	await page.waitForLoadState('networkidle');
}

test.describe('Public quiz flow', () => {
	// Quizzes created by the currently running test. They are archived after
	// every test - including failed ones - so a mid-flow failure can never
	// leak an active quiz against the global 5-active-quizzes cap.
	const createdTitles: string[] = [];

	test.afterEach(async ({ page }) => {
		// Cleanup must never mask the original test result, and a broken page
		// state shouldn't stall the suite for the default 30s per step.
		page.setDefaultTimeout(10_000);
		for (const title of createdTitles.splice(0)) {
			try {
				await archiveQuiz(page, title);
			} catch {
				// Best-effort: leave the quiz as-is if archiving fails.
			}
		}
	});

	test('participant can access, take, and submit a quiz to see results', async ({
		page,
		browser
	}) => {
		await login(page);
		const title = `E2E Flow Quiz ${Date.now()}`;
		createdTitles.push(title);
		const quizId = await createQuizWithQuestion(page, title);

		// Use a fresh context so we exercise the flow as an anonymous participant.
		const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
		const participant = await context.newPage();
		try {
			await participant.goto(`/quiz/${quizId}`);
			await expect(participant.locator('h1, [data-slot="card-title"]')).toContainText(title);

			// No intake fields configured by default, so submit the intake form directly.
			await participant.getByRole('button', { name: 'Start Quiz' }).click();
			await expect(participant).toHaveURL(`/quiz/${quizId}/take`);

			// Answer the single question and submit.
			await participant.getByText('4', { exact: true }).click();
			await participant.getByRole('button', { name: 'Submit Quiz' }).click();

			await expect(participant).toHaveURL(new RegExp(`/quiz/${quizId}/results/.+`));
			await expect(participant.locator('body')).toContainText('Quiz Complete');
			await expect(participant.locator('body')).toContainText('1 out of 1');
		} finally {
			await context.close();
		}
	});

	test('participant can answer an ordering question with accessible controls', async ({
		page,
		browser
	}) => {
		await login(page);
		const title = `E2E Ordering Quiz ${Date.now()}`;
		createdTitles.push(title);

		await page.goto('/admin/quizzes/new');
		await page.fill('input[name="title"]', title);
		await page.fill('textarea[name="description"]', 'Ordering question flow test');
		await page.fill('input[name="maxParticipants"]', '100');
		await page.fill('input[name="maxAttempts"]', '1');
		await page.locator('form.space-y-6').evaluate((form) => (form as HTMLFormElement).submit());
		await page.waitForLoadState('networkidle');
		await expect(page).toHaveURL(/\/admin\/quizzes\/.*\/edit/);
		const quizId = page.url().match(/\/admin\/quizzes\/([^/]+)\/edit/)?.[1];
		if (!quizId) throw new Error('Failed to determine quiz id after creation');

		await page.click('[data-slot="tabs-trigger"]:has-text("Questions")');
		await page.click('button:has-text("Add Question")');
		await expect(page.locator('[data-slot="sheet-content"]')).toBeVisible({ timeout: 5000 });
		await page.locator('[data-slot="sheet-content"] [data-slot="select-trigger"]').first().click();
		await page.click('[role="option"]:has-text("Ordering")');
		await page.fill('textarea[name="text"]', 'Put these steps in order');
		await page.fill('input[placeholder="Item 1"]', 'First');
		await page.fill('input[placeholder="Item 2"]', 'Second');
		await page.click('button:has-text("Add Item")');
		await page.fill('input[placeholder="Item 3"]', 'Third');
		await page.click('button[type="submit"]:has-text("Add Question")');
		await expect(page.locator('[data-slot="sheet-content"]')).toBeHidden({ timeout: 10000 });

		await page.goto('/admin/quizzes');
		const row = page.locator('tr', { hasText: title });
		await row.locator('[data-slot="dropdown-menu-trigger"]').click();
		await page.click('[data-slot="dropdown-menu-content"] button:has-text("Activate")');
		await page.waitForLoadState('networkidle');

		const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
		const participant = await context.newPage();
		try {
			await participant.goto(`/quiz/${quizId}`);
			await participant.getByRole('button', { name: 'Start Quiz' }).click();
			await expect(participant).toHaveURL(`/quiz/${quizId}/take`);

			const rows = participant.locator('ol[aria-label="Items to arrange in order"] > li');
			await expect(rows).toHaveCount(3);
			const correctOrder = ['First', 'Second', 'Third'];
			for (let targetIndex = 0; targetIndex < correctOrder.length; targetIndex++) {
				const wanted = correctOrder[targetIndex];
				let currentIndex = await rows.evaluateAll(
					(elements, text) =>
						elements.findIndex((element) =>
							(element as HTMLElement).innerText.includes(text as string)
						),
					wanted
				);
				while (currentIndex > targetIndex) {
					await participant.getByLabel(`Move ${wanted} up`).click();
					currentIndex--;
				}
			}
			await expect(rows.nth(0)).toContainText('First');
			await expect(rows.nth(1)).toContainText('Second');
			await expect(rows.nth(2)).toContainText('Third');

			await participant.getByRole('button', { name: 'Submit Quiz' }).click();
			await expect(participant).toHaveURL(new RegExp(`/quiz/${quizId}/results/.+`));
			await expect(participant.locator('body')).toContainText('1 out of 1');
			await expect(participant.locator('body')).toContainText('Correct order:');
			await expect(participant.locator('body')).toContainText('First');
			await expect(participant.locator('body')).toContainText('Second');
			await expect(participant.locator('body')).toContainText('Third');
		} finally {
			await context.close();
		}
	});

	test('participant sees the group description above grouped questions', async ({
		page,
		browser
	}) => {
		await login(page);
		const title = `E2E Group Description Quiz ${Date.now()}`;
		createdTitles.push(title);

		await page.goto('/admin/quizzes/new');
		await page.fill('input[name="title"]', title);
		await page.fill('textarea[name="description"]', 'Group description flow test');
		await page.fill('input[name="maxParticipants"]', '100');
		await page.fill('input[name="maxAttempts"]', '1');
		await page.locator('form.space-y-6').evaluate((form) => (form as HTMLFormElement).submit());
		await page.waitForLoadState('networkidle');
		await expect(page).toHaveURL(/\/admin\/quizzes\/.*\/edit/);
		const quizId = page.url().match(/\/admin\/quizzes\/([^/]+)\/edit/)?.[1];
		if (!quizId) throw new Error('Failed to determine quiz id after creation');

		// Create a group with a description pinned to the top.
		await page.click('[data-slot="tabs-trigger"]:has-text("Questions")');
		await page.fill('input[placeholder="New group name (e.g. Geography)"]', 'Geography');
		await page.fill('input[form="create-group-form"][name="description"]', 'Capitals of the world');
		await page.getByLabel('Pin description to the top while scrolling').click();
		await page.click('button:has-text("Add Group")');
		await page.waitForLoadState('networkidle');

		// The group form re-renders the page, so re-open the Questions tab.
		await page.click('[data-slot="tabs-trigger"]:has-text("Questions")');

		// Add a question assigned to the group.
		await page.click('button:has-text("Add Question")');
		await expect(page.locator('[data-slot="sheet-content"]')).toBeVisible({ timeout: 5000 });
		await page.fill('textarea[name="text"]', 'What is the capital of France?');
		await page.fill('input[placeholder="Option 1"]', 'London');
		await page.fill('input[placeholder="Option 2"]', 'Paris');
		await page.locator('[role="radio"]').nth(1).click();
		await page.locator('#question-group').click();
		await page.click('[role="option"]:has-text("Geography")');
		await page.click('button[type="submit"]:has-text("Add Question")');
		await expect(page.locator('[data-slot="sheet-content"]')).toBeHidden({ timeout: 10000 });

		await page.goto('/admin/quizzes');
		const row = page.locator('tr', { hasText: title });
		await row.locator('[data-slot="dropdown-menu-trigger"]').click();
		await page.click('[data-slot="dropdown-menu-content"] button:has-text("Activate")');
		await page.waitForLoadState('networkidle');

		const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
		const participant = await context.newPage();
		try {
			// Take the quiz in the default one-at-a-time mode: the pinned group
			// description must appear above the question.
			await participant.goto(`/quiz/${quizId}`);
			await participant.getByRole('button', { name: 'Start Quiz' }).click();
			await expect(participant).toHaveURL(`/quiz/${quizId}/take`);

			const description = participant.getByText('Capitals of the world');
			await expect(description).toBeVisible();
			await expect(description.locator('xpath=..')).toHaveCSS('position', 'sticky');
			await expect(participant.locator('body')).toContainText(/geography/i);

			await participant.getByText('Paris', { exact: true }).click();
			await participant.getByRole('button', { name: 'Submit Quiz' }).click();
			await expect(participant).toHaveURL(new RegExp(`/quiz/${quizId}/results/.+`));
			await expect(participant.locator('body')).toContainText('1 out of 1');
		} finally {
			await context.close();
		}
	});

	test('blocks access to an inactive (draft) quiz', async ({ page, browser }) => {
		await login(page);
		const title = `E2E Draft Quiz ${Date.now()}`;
		createdTitles.push(title);
		await page.goto('/admin/quizzes/new');
		await page.fill('input[name="title"]', title);
		await page.fill('textarea[name="description"]', 'Should remain in draft');
		await page.fill('input[name="maxParticipants"]', '10');
		await page.fill('input[name="maxAttempts"]', '1');
		await page.locator('form.space-y-6').evaluate((form) => (form as HTMLFormElement).submit());
		await page.waitForLoadState('networkidle');
		await expect(page).toHaveURL(/\/admin\/quizzes\/.*\/edit/);
		const quizId = page.url().match(/\/admin\/quizzes\/([^/]+)\/edit/)?.[1];

		const context = await browser.newContext({ baseURL: new URL(page.url()).origin });
		const participant = await context.newPage();
		try {
			await participant.goto(`/quiz/${quizId}`);
			await expect(participant.locator('body')).toContainText('not currently active');
		} finally {
			await context.close();
		}
	});
});
