import { describe, it, expect, beforeAll } from 'vitest';
import { db } from './db';
import { quiz, question, attempt } from './db/schema';
import { getGradingQueue, getPendingGradingCount, gradeWritingAnswer } from './grading-actions';

/**
 * Integration test for the writing-answer grading queue. Exercises the real
 * drizzle schema against the in-memory SQLite database used by the test env,
 * including the lazy backfill of review rows for attempts submitted before
 * the review table existed.
 */
beforeAll(() => {
	const client = db.$client;
	client.exec(`
		CREATE TABLE quiz (
			id text PRIMARY KEY NOT NULL,
			title text NOT NULL,
			description text NOT NULL,
			password text,
			time_limit_seconds integer,
			shuffle_questions integer DEFAULT false NOT NULL,
			questions_per_attempt integer,
			max_attempts integer DEFAULT 1,
			max_participants integer,
			allow_back_navigation integer DEFAULT true NOT NULL,
			question_display_mode text DEFAULT 'one_at_a_time' NOT NULL,
			reveal_answers_after text DEFAULT 'immediate' NOT NULL,
			scoring_enabled integer DEFAULT false NOT NULL,
			intake_form_schema text NOT NULL,
			status text DEFAULT 'draft' NOT NULL,
			is_public integer DEFAULT true NOT NULL,
			is_visible_after_expiry integer DEFAULT true NOT NULL,
			activate_at integer,
			expire_at integer,
			created_at integer NOT NULL,
			updated_at integer NOT NULL
		);
		CREATE TABLE question (
			id text PRIMARY KEY NOT NULL,
			quiz_id text NOT NULL REFERENCES quiz(id) ON DELETE cascade,
			group_id text,
			type text NOT NULL,
			text text NOT NULL,
			media_url text,
			options text,
			correct_answer text NOT NULL,
			explanation text,
			code_snippet text,
			score integer DEFAULT 1 NOT NULL,
			max_score integer,
			parent_id text,
			order_index integer NOT NULL
		);
		CREATE TABLE attempt (
			id text PRIMARY KEY NOT NULL,
			quiz_id text NOT NULL REFERENCES quiz(id) ON DELETE cascade,
			participant_key text NOT NULL,
			intake_form_data text NOT NULL,
			question_ids text,
			answers text NOT NULL,
			score integer NOT NULL,
			correct_count integer,
			max_score integer,
			total_questions integer NOT NULL,
			time_taken_seconds integer NOT NULL,
			submitted_at integer NOT NULL
		);
		CREATE TABLE answer_review (
			id text PRIMARY KEY NOT NULL,
			attempt_id text NOT NULL REFERENCES attempt(id) ON DELETE cascade,
			question_id text NOT NULL,
			status text DEFAULT 'pending_review' NOT NULL,
			score real,
			feedback text,
			graded_at integer,
			created_at integer NOT NULL
		);
	`);
});

/** Seed a quiz with one writing question and one submitted attempt. */
async function seedAttempt(overrides: { questionIds?: string[] } = {}) {
	const [q] = await db
		.insert(quiz)
		.values({ title: 'Writing Quiz', description: 'd', intakeFormSchema: [] })
		.returning();
	const [qn] = await db
		.insert(question)
		.values({
			quizId: q.id,
			type: 'writing',
			text: 'Write an essay',
			correctAnswer: '',
			maxScore: 10,
			orderIndex: 0
		})
		.returning();
	// json-mode columns take the raw value; drizzle serializes on insert.
	const [a] = await db
		.insert(attempt)
		.values({
			quizId: q.id,
			participantKey: 'Test|test@example.com',
			intakeFormData: { name: 'Test', email: 'test@example.com' },
			questionIds: overrides.questionIds ?? [qn.id],
			answers: { [qn.id]: 'My essay answer' },
			score: 0,
			totalQuestions: 1,
			timeTakenSeconds: 120
		})
		.returning();
	return { quiz: q, question: qn, attempt: a };
}

describe('grading queue', () => {
	it('lists backfilled pending rows and filters by status', async () => {
		const { attempt: a, question: qn } = await seedAttempt();

		// The attempt predates review rows; the queue backfills them.
		const pending = await getGradingQueue('pending');
		const ours = pending.filter((i) => i.attemptId === a.id);
		expect(ours).toHaveLength(1);
		expect(ours[0]).toMatchObject({
			status: 'pending_review',
			questionId: qn.id,
			maxScore: 10,
			answer: 'My essay answer',
			participantName: 'Test',
			participantEmail: 'test@example.com'
		});

		// The pending filter must not leak graded rows, and must match the
		// 'pending_review' row status (regression: filter 'pending' never
		// matched and the page always looked empty).
		const graded = await getGradingQueue('graded');
		expect(graded.some((i) => i.attemptId === a.id)).toBe(false);

		const all = await getGradingQueue('all');
		expect(all.some((i) => i.attemptId === a.id)).toBe(true);

		expect(await getPendingGradingCount()).toBe(1);
	});

	it('moves rows to graded when a reviewer submits a score', async () => {
		const { attempt: a } = await seedAttempt();
		const backfilled = await getGradingQueue('pending'); // triggers backfill
		const row = backfilled.find((i) => i.attemptId === a.id);
		expect(row).toBeDefined();

		const result = await gradeWritingAnswer({ id: row!.reviewId, score: 8, feedback: 'Nice' });
		expect(result.success).toBe(true);

		const pendingAfter = await getGradingQueue('pending');
		expect(pendingAfter.some((i) => i.attemptId === a.id)).toBe(false);

		const gradedAfter = await getGradingQueue('graded');
		const gradedOurs = gradedAfter.find((i) => i.attemptId === a.id);
		expect(gradedOurs).toMatchObject({
			status: 'graded',
			score: 8,
			maxScore: 10,
			feedback: 'Nice'
		});
		expect(gradedOurs?.gradedAt).toBeInstanceOf(Date);
	});

	it('rejects scores above the question maximum', async () => {
		const { attempt: a } = await seedAttempt();
		const backfilled = await getGradingQueue('pending'); // triggers backfill
		const row = backfilled.find((i) => i.attemptId === a.id);

		const result = await gradeWritingAnswer({ id: row!.reviewId, score: 11 });
		expect(result).toEqual({ success: false, error: 'Score must be at most 10' });
		expect((await getGradingQueue('pending')).some((i) => i.attemptId === a.id)).toBe(true);
	});

	it('skips writing questions that were not served to an attempt', async () => {
		// questionIds present but the writing question is not among them.
		const { attempt: a } = await seedAttempt({ questionIds: ['other-question'] });
		const queue = await getGradingQueue('all');
		expect(queue.some((i) => i.attemptId === a.id)).toBe(false);
	});
});
