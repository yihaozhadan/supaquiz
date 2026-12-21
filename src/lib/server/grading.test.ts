import { describe, it, expect } from 'vitest';
import { gradeAnswer, gradeQuiz } from './grading';

describe('gradeAnswer', () => {
	it('grades mcq_single correctly', () => {
		const question = { id: 'q1', type: 'mcq_single' as const, correctAnswer: 'opt-2' };
		expect(gradeAnswer(question, 'opt-2')).toBe(true);
		expect(gradeAnswer(question, 'opt-1')).toBe(false);
		expect(gradeAnswer(question, undefined)).toBe(false);
	});

	it('grades true_false correctly', () => {
		const question = { id: 'q1', type: 'true_false' as const, correctAnswer: 'true' };
		expect(gradeAnswer(question, 'true')).toBe(true);
		expect(gradeAnswer(question, 'false')).toBe(false);
	});

	it('grades mcq_multi correctly regardless of order', () => {
		const question = { id: 'q1', type: 'mcq_multi' as const, correctAnswer: ['a', 'b'] };
		expect(gradeAnswer(question, ['b', 'a'])).toBe(true);
		expect(gradeAnswer(question, ['a'])).toBe(false);
		expect(gradeAnswer(question, ['a', 'b', 'c'])).toBe(false);
		expect(gradeAnswer(question, 'a')).toBe(false);
	});

	it('never auto-grades writing answers', () => {
		const question = { id: 'q1', type: 'writing' as const, correctAnswer: '' };
		expect(gradeAnswer(question, 'any free text')).toBe(false);
		expect(gradeAnswer(question, '')).toBe(false);
		expect(gradeAnswer(question, undefined)).toBe(false);
	});

	it('grades ordering only when the exact sequence matches', () => {
		const question = { id: 'q1', type: 'ordering' as const, correctAnswer: ['a', 'b', 'c'] };
		expect(gradeAnswer(question, ['a', 'b', 'c'])).toBe(true);
		expect(gradeAnswer(question, ['a', 'c', 'b'])).toBe(false);
		expect(gradeAnswer(question, ['b', 'a', 'c'])).toBe(false);
		expect(gradeAnswer(question, ['a', 'b'])).toBe(false);
		expect(gradeAnswer(question, ['a', 'b', 'c', 'd'])).toBe(false);
		expect(gradeAnswer(question, 'a,b,c')).toBe(false);
	});
});

describe('gradeQuiz', () => {
	it('scores multiple questions and reports missing answers as incorrect', () => {
		const questions = [
			{ id: 'q1', type: 'mcq_single' as const, correctAnswer: 'a' },
			{ id: 'q2', type: 'true_false' as const, correctAnswer: 'true' }
		];
		const result = gradeQuiz(questions, { q1: 'a', q2: 'wrong' });

		expect(result.score).toBe(1);
		expect(result.correctCount).toBe(1);
		expect(result.maxScore).toBe(2);
		expect(result.totalQuestions).toBe(2);
		expect(result.results).toEqual({ q1: true, q2: false });
	});

	it('uses weighted points and tracks the correct count when scoring is enabled', () => {
		const questions = [
			{ id: 'q1', type: 'mcq_single' as const, correctAnswer: 'a', score: 5 },
			{ id: 'q2', type: 'true_false' as const, correctAnswer: 'true', score: 2 },
			{ id: 'q3', type: 'mcq_single' as const, correctAnswer: 'b' } // defaults to 1
		];
		const result = gradeQuiz(
			questions,
			{ q1: 'a', q2: 'wrong', q3: 'b' },
			{ scoringEnabled: true }
		);

		expect(result.score).toBe(6); // 5 + 0 + 1
		expect(result.correctCount).toBe(2);
		expect(result.maxScore).toBe(8);
		expect(result.totalQuestions).toBe(3);
	});

	it('keeps correct-count scoring when scoring is disabled', () => {
		const questions = [
			{ id: 'q1', type: 'mcq_single' as const, correctAnswer: 'a', score: 5 },
			{ id: 'q2', type: 'true_false' as const, correctAnswer: 'true', score: 2 }
		];
		const result = gradeQuiz(questions, { q1: 'a', q2: 'wrong' });

		expect(result.score).toBe(1);
		expect(result.correctCount).toBe(1);
		expect(result.maxScore).toBe(7);
	});

	it('awards no partial credit for weighted mcq_multi and ordering', () => {
		const questions = [
			{ id: 'q1', type: 'mcq_multi' as const, correctAnswer: ['a', 'b'], score: 4 },
			{ id: 'q2', type: 'ordering' as const, correctAnswer: ['x', 'y', 'z'], score: 3 }
		];
		const result = gradeQuiz(
			questions,
			{ q1: ['a'], q2: ['x', 'y', 'z'] },
			{ scoringEnabled: true }
		);

		expect(result.score).toBe(3);
		expect(result.correctCount).toBe(1);
		expect(result.maxScore).toBe(7);
	});

	it('reports writing questions as incorrect when they reach auto-grading', () => {
		// Callers must filter writing questions out with isWritingType; if one
		// slips through it must never count as correct.
		const questions = [
			{ id: 'q1', type: 'writing' as const, correctAnswer: '' },
			{ id: 'q2', type: 'mcq_single' as const, correctAnswer: 'a' }
		];
		const result = gradeQuiz(questions, { q1: 'essay text', q2: 'a' });

		expect(result.score).toBe(1);
		expect(result.results).toEqual({ q1: false, q2: true });
	});
});
