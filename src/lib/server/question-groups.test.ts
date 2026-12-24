import { describe, it, expect, beforeAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { quiz, question, questionGroup } from './db/schema';
import {
	createQuestionGroup,
	createQuestion,
	deleteQuestionGroup,
	listQuestionGroups,
	reorderQuestions,
	updateQuestionGroup
} from './quiz-actions';
import { MAX_QUESTION_GROUPS_PER_QUIZ } from '#lib/constants.ts';
import { resolveSessionQuestions } from './session-questions';

/**
 * Integration test for question groups. Unlike the mocked unit tests, this
 * exercises the real drizzle schema against the in-memory SQLite database
 * used by the test env.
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
		CREATE TABLE question_group (
			id text PRIMARY KEY NOT NULL,
			quiz_id text NOT NULL REFERENCES quiz(id) ON DELETE cascade,
			name text NOT NULL,
			pick_count integer,
			description text,
			pin_description integer DEFAULT false NOT NULL,
			order_index integer DEFAULT 0 NOT NULL
		);
		CREATE TABLE question (
			id text PRIMARY KEY NOT NULL,
			quiz_id text NOT NULL REFERENCES quiz(id) ON DELETE cascade,
			group_id text REFERENCES question_group(id),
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
	`);
});

async function seedQuiz() {
	const [row] = await db
		.insert(quiz)
		.values({ title: 'Group Test Quiz', description: 'd', intakeFormSchema: [] })
		.returning();
	return row;
}

function questionFormData(fields: Record<string, string>) {
	const fd = new FormData();
	for (const [key, value] of Object.entries(fields)) fd.append(key, value);
	return fd;
}

describe('question groups', () => {
	it('creates, lists, and deletes a group', async () => {
		const q = await seedQuiz();

		const fd = new FormData();
		fd.append('quizId', q.id);
		fd.append('name', 'Geography');
		fd.append('pickCount', '2');
		const created = await createQuestionGroup(fd);

		expect(created.success).toBe(true);
		const groups = await listQuestionGroups(q.id);
		expect(groups).toHaveLength(1);
		expect(groups[0]).toMatchObject({ name: 'Geography', pickCount: 2, quizId: q.id });
		// Description and pinning default to unset when the form omits them.
		expect(groups[0]).toMatchObject({ description: null, pinDescription: false });

		await deleteQuestionGroup(groups[0].id);
		expect(await listQuestionGroups(q.id)).toHaveLength(0);
	});

	it('stores and updates a group description with the pin option', async () => {
		const q = await seedQuiz();

		const fd = new FormData();
		fd.append('quizId', q.id);
		fd.append('name', 'Reading');
		fd.append('description', '  Read each passage, then answer its questions.  ');
		fd.append('pinDescription', 'on');
		const created = await createQuestionGroup(fd);

		expect(created.success).toBe(true);
		const groups = await listQuestionGroups(q.id);
		expect(groups[0]).toMatchObject({
			name: 'Reading',
			description: 'Read each passage, then answer its questions.',
			pinDescription: true
		});

		// Update clears the description and unpins the group.
		const updateFd = new FormData();
		updateFd.append('id', groups[0].id);
		updateFd.append('name', 'Reading');
		updateFd.append('description', '   ');
		const updated = await updateQuestionGroup(updateFd);

		expect(updated.success).toBe(true);
		const [after] = await listQuestionGroups(q.id);
		expect(after).toMatchObject({ description: null, pinDescription: false });
	});

	it('assigns a question to a group and rejects foreign groups', async () => {
		const q1 = await seedQuiz();
		const q2 = await seedQuiz();

		const g1 = await db
			.insert(questionGroup)
			.values({ quizId: q1.id, name: 'G1', orderIndex: 0 })
			.returning();
		const g2 = await db
			.insert(questionGroup)
			.values({ quizId: q2.id, name: 'G2', orderIndex: 0 })
			.returning();

		const ok = await createQuestion(
			questionFormData({
				quizId: q1.id,
				groupId: g1[0].id,
				type: 'writing',
				text: 'Grouped question',
				maxScore: '8',
				orderIndex: '0'
			})
		);
		expect(ok.success).toBe(true);
		if (ok.success) {
			expect(ok.question?.groupId).toBe(g1[0].id);
			expect(ok.question?.maxScore).toBe(8);
			expect(ok.question?.correctAnswer).toBe('');
		}

		const foreign = await createQuestion(
			questionFormData({
				quizId: q1.id,
				groupId: g2[0].id,
				type: 'writing',
				text: 'Foreign group',
				orderIndex: '1'
			})
		);
		expect(foreign.success).toBe(false);
	});

	it('assigns a composite parent to a group without grouping its sub-questions', async () => {
		const q = await seedQuiz();
		const [g] = await db
			.insert(questionGroup)
			.values({ quizId: q.id, name: 'Reading', orderIndex: 0 })
			.returning();

		const parent = await createQuestion(
			questionFormData({
				quizId: q.id,
				groupId: g.id,
				type: 'composite',
				text: 'Shared passage',
				orderIndex: '0'
			})
		);
		expect(parent.success).toBe(true);
		if (parent.success) expect(parent.question?.groupId).toBe(g.id);

		const child = await createQuestion(
			questionFormData({
				quizId: q.id,
				parentId: parent.success ? (parent.question?.id ?? '') : '',
				type: 'writing',
				text: 'Sub-question',
				maxScore: '5',
				orderIndex: '1'
			})
		);
		expect(child.success).toBe(true);
		if (child.success) {
			expect(child.question?.parentId).toBe(parent.success ? parent.question?.id : null);
			expect(child.question?.groupId).toBeNull();
		}
	});

	it('keeps composite group membership when reordering questions', async () => {
		const q = await seedQuiz();
		const [g] = await db
			.insert(questionGroup)
			.values({ quizId: q.id, name: 'Composites', orderIndex: 0 })
			.returning();

		const parent = await createQuestion(
			questionFormData({
				quizId: q.id,
				groupId: g.id,
				type: 'composite',
				text: 'Passage A',
				orderIndex: '0'
			})
		);
		const child = await createQuestion(
			questionFormData({
				quizId: q.id,
				parentId: parent.success ? (parent.question?.id ?? '') : '',
				type: 'writing',
				text: 'Sub A',
				orderIndex: '1'
			})
		);
		expect(parent.success && child.success).toBe(true);
		if (!parent.success || !child.success || !parent.question || !child.question) return;

		const result = await reorderQuestions(q.id, [
			{ id: child.question.id, groupId: g.id, parentId: parent.question.id },
			{ id: parent.question.id, groupId: g.id, parentId: null }
		]);
		expect(result.success).toBe(true);

		const rows = await db.query.question.findMany({ where: eq(question.quizId, q.id) });
		const byId = new Map(rows.map((row) => [row.id, row]));
		expect(byId.get(parent.question.id)?.groupId).toBe(g.id);
		expect(byId.get(child.question.id)?.groupId).toBeNull();
		expect(byId.get(child.question.id)?.parentId).toBe(parent.question.id);
	});

	it('deleting a group unassigns its questions instead of deleting them', async () => {
		const q = await seedQuiz();
		const [g] = await db
			.insert(questionGroup)
			.values({ quizId: q.id, name: 'G', orderIndex: 0 })
			.returning();
		const [qn] = await db
			.insert(question)
			.values({
				quizId: q.id,
				groupId: g.id,
				type: 'writing',
				text: 'Q',
				correctAnswer: '',
				orderIndex: 0
			})
			.returning();

		await deleteQuestionGroup(g.id);

		const remaining = await db.query.question.findFirst({ where: eq(question.id, qn.id) });
		expect(remaining).toBeDefined();
		expect(remaining?.groupId).toBeNull();
	});

	it('rejects creating groups past the per-quiz limit', async () => {
		const q = await seedQuiz();
		await db.insert(questionGroup).values(
			Array.from({ length: MAX_QUESTION_GROUPS_PER_QUIZ }, (_, i) => ({
				quizId: q.id,
				name: `G${i}`,
				orderIndex: i
			}))
		);

		const fd = new FormData();
		fd.append('quizId', q.id);
		fd.append('name', 'One too many');
		const result = await createQuestionGroup(fd);
		expect(result.success).toBe(false);
	});

	it('reorders questions and assigns group membership', async () => {
		const q = await seedQuiz();
		const [g1, g2] = await db
			.insert(questionGroup)
			.values([
				{ quizId: q.id, name: 'G1', orderIndex: 0 },
				{ quizId: q.id, name: 'G2', orderIndex: 1 }
			])
			.returning();
		const [q1, q2, q3] = await db
			.insert(question)
			.values([
				{ quizId: q.id, type: 'writing', text: 'a', correctAnswer: '', orderIndex: 0 },
				{ quizId: q.id, type: 'writing', text: 'b', correctAnswer: '', orderIndex: 1 },
				{
					quizId: q.id,
					groupId: g1.id,
					type: 'writing',
					text: 'c',
					correctAnswer: '',
					orderIndex: 2
				}
			])
			.returning();

		const result = await reorderQuestions(q.id, [
			{ id: q2.id, groupId: g2.id },
			{ id: q3.id, groupId: null },
			{ id: q1.id, groupId: g2.id }
		]);
		expect(result.success).toBe(true);

		const rows = await db.query.question.findMany({
			where: eq(question.quizId, q.id),
			orderBy: [question.orderIndex]
		});
		expect(rows.map((r) => [r.id, r.groupId])).toEqual([
			[q2.id, g2.id],
			[q3.id, null],
			[q1.id, g2.id]
		]);

		// Rejects incomplete or foreign payloads.
		expect((await reorderQuestions(q.id, [{ id: q1.id, groupId: null }])).success).toBe(false);
		expect(
			(
				await reorderQuestions(q.id, [
					{ id: q1.id, groupId: null },
					{ id: q2.id, groupId: null },
					{ id: q3.id, groupId: 'not-a-real-group' }
				])
			).success
		).toBe(false);
	});

	it('serves ungrouped questions plus the per-group pick count per attempt', async () => {
		const q = await seedQuiz();
		const [g] = await db
			.insert(questionGroup)
			.values({ quizId: q.id, name: 'G', pickCount: 1, orderIndex: 0 })
			.returning();

		await db.insert(question).values([
			{ quizId: q.id, type: 'writing', text: 'u1', correctAnswer: '', orderIndex: 0 },
			{ quizId: q.id, type: 'writing', text: 'u2', correctAnswer: '', orderIndex: 1 },
			{
				quizId: q.id,
				groupId: g.id,
				type: 'writing',
				text: 'g1',
				correctAnswer: '',
				orderIndex: 2
			},
			{
				quizId: q.id,
				groupId: g.id,
				type: 'writing',
				text: 'g2',
				correctAnswer: '',
				orderIndex: 3
			}
		]);

		const session = {
			quizId: q.id,
			participantKey: 'p',
			intakeFormData: {},
			sessionId: crypto.randomUUID(),
			startedAt: Date.now()
		};

		const served = await resolveSessionQuestions(session);
		// 2 ungrouped + 1 sampled from the group
		expect(served).toHaveLength(3);

		// Subsequent resolves for the same session return the cached order.
		const again = await resolveSessionQuestions(session);
		expect(again).toEqual(served);
	});
});
