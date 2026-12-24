import { describe, it, expect, beforeEach, vi } from 'vitest';

const insertedQuizzes: Record<string, unknown>[] = [];
const insertedQuestions: Record<string, unknown>[] = [];
const insertedGroups: Record<string, unknown>[] = [];

vi.mock('./db', () => ({
	db: {
		insert: vi.fn(),
		query: {
			quiz: { findFirst: vi.fn() },
			question: { findMany: vi.fn() }
		}
	}
}));

vi.mock('./storage', () => ({
	copyQuestionMedia: vi.fn()
}));

import { db } from './db';
import { copyQuestionMedia } from './storage';
import { importQuiz, exportQuiz } from './import-export';
import { getQuizById } from './quiz-actions';
import { questionGroup } from './db/schema';

// bun:test's `vi` lacks `mocked()`; install an identity shim so these tests
// run under both Vitest and Bun's test runner.
(vi as unknown as Record<string, unknown>).mocked ??= (x: unknown) => x;

vi.mock('./quiz-actions', () => ({
	getQuizById: vi.fn()
}));

type InsertRow = Record<string, unknown>;

/**
 * Stub db.insert so imported rows are captured per table: quiz inserts get a
 * fresh id from returning(), group inserts are routed by table identity,
 * and question arrays land in insertedQuestions.
 */
function stubDbInsert() {
	vi.mocked(db.insert).mockImplementation(((table: unknown) => ({
		values: vi.fn((values: InsertRow | InsertRow[]) => {
			if (Array.isArray(values)) {
				if (table === questionGroup) insertedGroups.push(...values);
				else insertedQuestions.push(...values);
				return { returning: vi.fn().mockResolvedValue(values) };
			}
			insertedQuizzes.push(values);
			return {
				returning: vi.fn().mockResolvedValue([{ ...values, id: 'new-quiz-id' }])
			};
		})
	})) as unknown as typeof db.insert);
}

describe('Quiz Import/Export', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		insertedQuizzes.length = 0;
		insertedQuestions.length = 0;
		insertedGroups.length = 0;
	});

	describe('exportQuiz', () => {
		it('returns null when quiz not found', async () => {
			vi.mocked(getQuizById).mockResolvedValue(null);
			const result = await exportQuiz('missing-id');
			expect(result).toBeNull();
		});

		it('serializes quiz fields and questions', async () => {
			vi.mocked(getQuizById).mockResolvedValue({
				id: 'quiz-1',
				title: 'My Quiz',
				description: 'Desc',
				password: null,
				timeLimitSeconds: null,
				shuffleQuestions: false,
				maxAttempts: 1,
				maxParticipants: 10,
				allowBackNavigation: true,
				revealAnswersAfter: 'immediate',
				scoringEnabled: true,
				intakeFormSchema: [],
				isPublic: true,
				status: 'draft',
				questions: [
					{
						id: 'q1',
						quizId: 'quiz-1',
						type: 'true_false',
						text: 'Is this true?',
						mediaUrl: null,
						options: null,
						correctAnswer: 'true',
						explanation: null,
						codeSnippet: null,
						score: 5,
						orderIndex: 0,
						groupId: 'g1'
					}
				],
				groups: [
					{
						id: 'g1',
						quizId: 'quiz-1',
						name: 'Basics',
						pickCount: 1,
						description: 'Start with the fundamentals.',
						pinDescription: true,
						orderIndex: 0
					}
				]
			} as unknown as Awaited<ReturnType<typeof getQuizById>>);

			const result = await exportQuiz('quiz-1');

			expect(result?.version).toBe(1);
			expect(result?.quiz.title).toBe('My Quiz');
			expect(result?.quiz.scoringEnabled).toBe(true);
			expect(result?.questions).toHaveLength(1);
			expect(result?.questions[0].text).toBe('Is this true?');
			expect(result?.questions[0].score).toBe(5);
			expect(result?.questions[0].groupName).toBe('Basics');
			expect(result?.groups).toEqual([
				{
					name: 'Basics',
					pickCount: 1,
					description: 'Start with the fundamentals.',
					pinDescription: true,
					orderIndex: 0
				}
			]);
			// Quiz/question ids and status should not be present in export
			if (!result) throw new Error('expected an export');
			expect('id' in result.quiz).toBe(false);
			expect('id' in result.questions[0]).toBe(false);
		});
	});

	describe('importQuiz', () => {
		it('rejects invalid JSON', async () => {
			const result = await importQuiz('not json');
			expect(result.success).toBe(false);
		});

		it('rejects JSON that does not match the export schema', async () => {
			const result = await importQuiz(JSON.stringify({ foo: 'bar' }));
			expect(result.success).toBe(false);
		});

		it('imports a valid export, creating a draft quiz and its questions', async () => {
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Roundtrip Quiz',
					description: 'Desc',
					password: null,
					timeLimitSeconds: null,
					shuffleQuestions: false,
					maxAttempts: 1,
					maxParticipants: 10,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					scoringEnabled: true,
					intakeFormSchema: [],
					isPublic: true
				},
				questions: [
					{
						type: 'mcq_single',
						text: 'Pick one',
						mediaUrl: null,
						options: [
							{ text: 'A', isCorrect: true },
							{ text: 'B', isCorrect: false }
						],
						correctAnswer: 'A',
						explanation: null,
						codeSnippet: null,
						score: 7,
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			if (!result.success) return;
			expect(result.quiz.id).toBe('new-quiz-id');
			expect(result.warnings).toHaveLength(0);
			expect(insertedQuizzes[0]).toMatchObject({
				title: 'Roundtrip Quiz',
				status: 'draft',
				scoringEnabled: true
			});
			expect(insertedQuestions[0]).toMatchObject({
				quizId: 'new-quiz-id',
				text: 'Pick one',
				score: 7
			});
		});

		it('defaults scoringEnabled and score for exports predating scoring', async () => {
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Legacy Export',
					description: 'Desc',
					shuffleQuestions: false,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true
				},
				questions: [
					{
						type: 'true_false',
						text: 'Legacy question',
						mediaUrl: null,
						options: null,
						correctAnswer: 'true',
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			expect(insertedQuizzes[0]).toMatchObject({ scoringEnabled: false });
			expect(insertedQuestions[0]).toMatchObject({ score: 1 });
		});

		it('imports ordering questions with their sequence intact', async () => {
			stubDbInsert();

			const optionA = '123e4567-e89b-12d3-a456-426614174101';
			const optionB = '123e4567-e89b-12d3-a456-426614174102';
			const exportData = {
				version: 1,
				quiz: {
					title: 'Ordering Quiz',
					description: 'Desc',
					shuffleQuestions: false,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true,
					isVisibleAfterExpiry: true
				},
				questions: [
					{
						type: 'ordering',
						text: 'Arrange the steps',
						mediaUrl: null,
						options: [
							{ id: optionA, text: 'First', isCorrect: false },
							{ id: optionB, text: 'Second', isCorrect: false }
						],
						correctAnswer: [optionA, optionB],
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			expect(insertedQuestions[0]).toMatchObject({
				type: 'ordering',
				correctAnswer: [optionA, optionB]
			});
		});

		it('imports legacy fitb questions as writing with an empty correct answer', async () => {
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Legacy Quiz',
					description: 'Desc',
					shuffleQuestions: false,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true
				},
				questions: [
					{
						type: 'fitb',
						text: 'Capital of France?',
						mediaUrl: null,
						options: null,
						correctAnswer: 'Paris',
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			expect(insertedQuestions[0]).toMatchObject({
				type: 'writing',
				text: 'Capital of France?',
				correctAnswer: ''
			});
		});

		it('warns when a referenced media file is missing', async () => {
			vi.mocked(copyQuestionMedia).mockResolvedValue(null);
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Quiz With Media',
					description: 'Desc',
					password: null,
					timeLimitSeconds: null,
					shuffleQuestions: false,
					maxAttempts: 1,
					maxParticipants: 10,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true
				},
				questions: [
					{
						type: 'writing',
						text: 'Fill in',
						mediaUrl: '/uploads/quizzes/old-id/some.png',
						options: null,
						correctAnswer: '',
						maxScore: 10,
						explanation: null,
						codeSnippet: null,
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			if (!result.success) return;
			expect(result.warnings).toHaveLength(1);
			expect(insertedQuestions[0].mediaUrl).toBeNull();
		});

		it('round-trips grouped composite questions via parentIndex', async () => {
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Composite Quiz',
					description: 'Desc',
					shuffleQuestions: false,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true,
					isVisibleAfterExpiry: true
				},
				questions: [
					{
						type: 'composite',
						text: 'Read the passage',
						mediaUrl: null,
						options: null,
						correctAnswer: '',
						codeSnippet: 'const x = 1;',
						orderIndex: 0,
						groupName: 'Reading'
					},
					{
						type: 'mcq_single',
						text: 'Sub-question one',
						mediaUrl: null,
						options: [
							{ text: 'A', isCorrect: true },
							{ text: 'B', isCorrect: false }
						],
						correctAnswer: 'A',
						orderIndex: 1,
						parentIndex: 0
					}
				],
				groups: [
					{
						name: 'Reading',
						pickCount: null,
						description: 'Passage instructions.',
						pinDescription: false,
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			expect(insertedGroups).toHaveLength(1);
			expect(insertedQuestions).toHaveLength(2);
			const [parent, child] = insertedQuestions;
			expect(parent).toMatchObject({
				type: 'composite',
				parentId: null,
				groupId: insertedGroups[0].id
			});
			expect(child).toMatchObject({
				type: 'mcq_single',
				parentId: parent.id,
				groupId: null
			});
		});

		it('warns and unlinks sub-questions with an invalid parentIndex', async () => {
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Bad Composite Quiz',
					description: 'Desc',
					shuffleQuestions: false,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true
				},
				questions: [
					{
						type: 'mcq_single',
						text: 'Orphaned sub-question',
						mediaUrl: null,
						options: [
							{ text: 'A', isCorrect: true },
							{ text: 'B', isCorrect: false }
						],
						correctAnswer: 'A',
						orderIndex: 0,
						parentIndex: 5
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			if (!result.success) return;
			expect(insertedQuestions[0].parentId).toBeNull();
			expect(result.warnings.some((w) => w.includes('composite parent'))).toBe(true);
		});

		it('recreates groups and re-links questions by group name', async () => {
			stubDbInsert();

			const exportData = {
				version: 1,
				quiz: {
					title: 'Grouped Quiz',
					description: 'Desc',
					shuffleQuestions: false,
					allowBackNavigation: true,
					revealAnswersAfter: 'immediate',
					intakeFormSchema: [],
					isPublic: true,
					isVisibleAfterExpiry: true
				},
				questions: [
					{
						type: 'writing',
						text: 'Grouped question',
						mediaUrl: null,
						options: null,
						correctAnswer: '',
						orderIndex: 0,
						groupName: 'Basics'
					},
					{
						type: 'writing',
						text: 'Orphaned question',
						mediaUrl: null,
						options: null,
						correctAnswer: '',
						orderIndex: 1,
						groupName: 'Missing Group'
					}
				],
				groups: [
					{
						name: 'Basics',
						pickCount: 2,
						description: 'Round-tripped description.',
						pinDescription: true,
						orderIndex: 0
					}
				]
			};

			const result = await importQuiz(JSON.stringify(exportData));

			expect(result.success).toBe(true);
			if (!result.success) return;
			expect(insertedGroups).toHaveLength(1);
			expect(insertedGroups[0]).toMatchObject({
				quizId: 'new-quiz-id',
				name: 'Basics',
				pickCount: 2,
				description: 'Round-tripped description.',
				pinDescription: true
			});
			expect(insertedQuestions[0].groupId).toBe(insertedGroups[0].id);
			expect(insertedQuestions[1].groupId).toBeNull();
			expect(result.warnings.some((w) => w.includes('Missing Group'))).toBe(true);
		});
	});
});
