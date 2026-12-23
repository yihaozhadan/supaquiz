import { describe, it, expect, beforeEach, vi } from 'vitest';
import { db } from './db';
import { quiz, question } from './db/schema';
import {
	toggleQuizStatus,
	createQuestion,
	updateQuestion,
	createQuiz,
	updateQuiz,
	normalizeCorrectAnswer
} from './quiz-actions';
import { MAX_QUESTIONS_PER_QUIZ } from '#lib/constants.ts';

// bun:test's `vi` lacks `mocked()`; install an identity shim so these tests
// run under both Vitest and Bun's test runner.
(vi as unknown as Record<string, unknown>).mocked ??= (x: unknown) => x;

type QuizRow = typeof quiz.$inferSelect;
type QuestionRow = typeof question.$inferSelect;
// Drizzle's fluent query builders are impractical to construct by hand; the
// mocks below reproduce only the chain steps the code under test uses.
type SelectChain = ReturnType<typeof db.select>;
type UpdateChain = ReturnType<typeof db.update>;
type InsertChain = ReturnType<typeof db.insert>;

// Mock the database
vi.mock('./db', () => ({
	db: {
		query: {
			quiz: {
				findFirst: vi.fn(),
				findMany: vi.fn()
			},
			question: {
				findMany: vi.fn(),
				findFirst: vi.fn()
			},
			questionGroup: {
				findFirst: vi.fn(),
				findMany: vi.fn()
			}
		},
		select: vi.fn(),
		from: vi.fn(),
		where: vi.fn(),
		update: vi.fn(),
		set: vi.fn(),
		insert: vi.fn(),
		values: vi.fn(),
		returning: vi.fn(),
		delete: vi.fn()
	}
}));

describe('Quiz Constraints', () => {
	beforeEach(() => {
		vi.clearAllMocks();
		vi.mocked(db.query.question.findMany).mockResolvedValue([]);
		vi.mocked(db.query.questionGroup.findMany).mockResolvedValue([]);
	});

	describe('Max 5 Active Quizzes', () => {
		it('should allow activation when less than 5 active quizzes', async () => {
			const mockQuiz = {
				id: '123e4567-e89b-12d3-a456-426614174000',
				maxParticipants: 100,
				status: 'draft'
			};

			vi.mocked(db.query.quiz.findFirst).mockResolvedValue(
				mockQuiz as unknown as QuizRow | undefined
			);
			vi.mocked(db.select).mockReturnValue({
				from: vi.fn().mockReturnValue({
					where: vi.fn().mockResolvedValue([{ count: 3 }])
				})
			} as unknown as SelectChain);
			vi.mocked(db.update).mockReturnValue({
				set: vi.fn().mockReturnValue({
					where: vi.fn().mockReturnValue({
						returning: vi.fn().mockResolvedValue([mockQuiz])
					})
				})
			} as unknown as UpdateChain);

			const formData = new FormData();
			formData.append('id', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('status', 'active');

			const result = await toggleQuizStatus(formData);

			expect(result.success).toBe(true);
		});

		it('should reject activation when 5 or more active quizzes exist', async () => {
			const mockQuiz = {
				id: '123e4567-e89b-12d3-a456-426614174000',
				maxParticipants: 100,
				status: 'draft'
			};

			vi.mocked(db.query.quiz.findFirst).mockResolvedValue(
				mockQuiz as unknown as QuizRow | undefined
			);
			vi.mocked(db.select).mockReturnValue({
				from: vi.fn().mockReturnValue({
					where: vi.fn().mockResolvedValue([{ count: 5 }])
				})
			} as unknown as SelectChain);

			const formData = new FormData();
			formData.append('id', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('status', 'active');

			const result = await toggleQuizStatus(formData);

			expect(result.success).toBe(false);
			expect(result.error).toBe('Maximum 5 active quizzes allowed');
		});

		it('should allow activation when max_participants is not set (no limit)', async () => {
			const mockQuiz = {
				id: '123e4567-e89b-12d3-a456-426614174000',
				maxParticipants: null,
				status: 'draft'
			};

			vi.mocked(db.query.quiz.findFirst).mockResolvedValue(
				mockQuiz as unknown as QuizRow | undefined
			);
			vi.mocked(db.select).mockReturnValue({
				from: vi.fn().mockReturnValue({
					where: vi.fn().mockResolvedValue([{ count: 2 }])
				})
			} as unknown as SelectChain);
			vi.mocked(db.update).mockReturnValue({
				set: vi.fn().mockReturnValue({
					where: vi.fn().mockReturnValue({
						returning: vi.fn().mockResolvedValue([mockQuiz])
					})
				})
			} as unknown as UpdateChain);

			const formData = new FormData();
			formData.append('id', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('status', 'active');

			const result = await toggleQuizStatus(formData);

			expect(result.success).toBe(true);
		});
	});

	describe('Max Questions per Quiz', () => {
		it('should allow adding question when below the pool limit', async () => {
			vi.mocked(db.query.question.findMany).mockResolvedValue([]);

			const formData = new FormData();
			formData.append('quizId', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('type', 'mcq_single');
			formData.append('text', 'Test question?');
			formData.append('correctAnswer', JSON.stringify('option1'));
			formData.append('orderIndex', '0');

			vi.mocked(db.insert).mockReturnValue({
				values: vi.fn().mockReturnValue({
					returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174001' }])
				})
			} as unknown as InsertChain);

			const result = await createQuestion(formData);

			expect(result.success).toBe(true);
		});

		it('should accept ordering questions with an ordered correctAnswer array', async () => {
			vi.mocked(db.query.question.findMany).mockResolvedValue([]);
			const optionA = '123e4567-e89b-12d3-a456-426614174101';
			const optionB = '123e4567-e89b-12d3-a456-426614174102';
			const optionC = '123e4567-e89b-12d3-a456-426614174103';

			const formData = new FormData();
			formData.append('quizId', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('type', 'ordering');
			formData.append('text', 'Put these events in order');
			formData.append(
				'options',
				JSON.stringify([
					{ id: optionA, text: 'First', isCorrect: false },
					{ id: optionB, text: 'Second', isCorrect: false },
					{ id: optionC, text: 'Third', isCorrect: false }
				])
			);
			formData.append('correctAnswer', JSON.stringify([optionA, optionB, optionC]));
			formData.append('orderIndex', '0');

			vi.mocked(db.insert).mockReturnValue({
				values: vi.fn().mockReturnValue({
					returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174001' }])
				})
			} as unknown as InsertChain);

			const result = await createQuestion(formData);

			expect(result.success).toBe(true);
		});

		it('parses a question score and defaults it when omitted', async () => {
			vi.mocked(db.query.question.findMany).mockResolvedValue([]);

			const valuesMock = vi.fn().mockReturnValue({
				returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174001' }])
			});
			vi.mocked(db.insert).mockReturnValue({ values: valuesMock } as unknown as InsertChain);

			const formData = new FormData();
			formData.append('quizId', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('type', 'mcq_single');
			formData.append('text', 'Weighted question?');
			formData.append('correctAnswer', JSON.stringify('option1'));
			formData.append('score', '5');
			formData.append('orderIndex', '0');

			const result = await createQuestion(formData);

			expect(result.success).toBe(true);
			expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ score: 5 }));
		});

		it('keeps the stored score when updateQuestion omits it', async () => {
			const setMock = vi.fn().mockReturnValue({
				where: vi.fn().mockReturnValue({
					returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174001' }])
				})
			});
			vi.mocked(db.update).mockReturnValue({ set: setMock } as unknown as UpdateChain);
			vi.mocked(db.query.question.findFirst).mockResolvedValue({
				quizId: '123e4567-e89b-12d3-a456-426614174000',
				mediaUrl: null
			} as unknown as QuestionRow | undefined);

			const formData = new FormData();
			formData.append('id', '123e4567-e89b-12d3-a456-426614174001');
			formData.append('type', 'mcq_single');
			formData.append('text', 'Updated question?');
			formData.append('correctAnswer', JSON.stringify('option1'));

			const result = await updateQuestion(formData);

			expect(result.success).toBe(true);
			const setArg = setMock.mock.calls[0][0] as Record<string, unknown>;
			expect(setArg.score).toBeUndefined();
		});

		it(`should reject adding question when ${MAX_QUESTIONS_PER_QUIZ} questions exist`, async () => {
			const mockQuestions = Array.from({ length: MAX_QUESTIONS_PER_QUIZ }, (_, i) => ({
				id: `123e4567-e89b-12d3-a456-426614174${String(i).padStart(3, '0')}`,
				quizId: '123e4567-e89b-12d3-a456-426614174000'
			}));

			vi.mocked(db.query.question.findMany).mockResolvedValue(
				mockQuestions as unknown as QuestionRow[]
			);

			const formData = new FormData();
			formData.append('quizId', '123e4567-e89b-12d3-a456-426614174000');
			formData.append('type', 'mcq_single');
			formData.append('text', 'Test question?');
			formData.append('correctAnswer', JSON.stringify('option1'));
			formData.append('orderIndex', String(MAX_QUESTIONS_PER_QUIZ));

			const result = await createQuestion(formData);

			expect(result.success).toBe(false);
			expect(result.error).toBe(`Maximum ${MAX_QUESTIONS_PER_QUIZ} questions per quiz`);
		});
	});
});

describe('Quiz Scoring Settings', () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it('parses scoringEnabled from the create form', async () => {
		const valuesMock = vi.fn().mockReturnValue({
			returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174000' }])
		});
		vi.mocked(db.insert).mockReturnValue({ values: valuesMock } as unknown as InsertChain);

		const formData = new FormData();
		formData.append('title', 'Weighted Quiz');
		formData.append('description', 'Desc');
		formData.append('scoringEnabled', 'on');

		const result = await createQuiz(formData);

		expect(result.success).toBe(true);
		expect(valuesMock).toHaveBeenCalledWith(expect.objectContaining({ scoringEnabled: true }));
	});

	it('updates scoringEnabled to false when unchecked', async () => {
		const setMock = vi.fn().mockReturnValue({
			where: vi.fn().mockReturnValue({
				returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174000' }])
			})
		});
		vi.mocked(db.update).mockReturnValue({ set: setMock } as unknown as UpdateChain);

		const formData = new FormData();
		formData.append('id', '123e4567-e89b-12d3-a456-426614174000');
		formData.append('scoringEnabled', '');

		const result = await updateQuiz(formData);

		expect(result.success).toBe(true);
		expect(setMock.mock.calls[0][0]).toMatchObject({ scoringEnabled: false });
	});

	it('leaves scoringEnabled unchanged when omitted from a partial update', async () => {
		const setMock = vi.fn().mockReturnValue({
			where: vi.fn().mockReturnValue({
				returning: vi.fn().mockResolvedValue([{ id: '123e4567-e89b-12d3-a456-426614174000' }])
			})
		});
		vi.mocked(db.update).mockReturnValue({ set: setMock } as unknown as UpdateChain);

		const formData = new FormData();
		formData.append('id', '123e4567-e89b-12d3-a456-426614174000');

		const result = await updateQuiz(formData);

		expect(result.success).toBe(true);
		expect((setMock.mock.calls[0][0] as Record<string, unknown>).scoringEnabled).toBeUndefined();
	});
});

describe('normalizeCorrectAnswer', () => {
	it('normalizes ordering answers as arrays', () => {
		expect(normalizeCorrectAnswer('ordering', '["a","b","c"]')).toEqual(['a', 'b', 'c']);
		expect(normalizeCorrectAnswer('ordering', ['a', 'b', 'c'])).toEqual(['a', 'b', 'c']);
		expect(normalizeCorrectAnswer('ordering', null)).toEqual([]);
	});
});
