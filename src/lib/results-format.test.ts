import { describe, it, expect } from 'vitest';
import { attemptsToCsv, attemptsToJson, type AttemptSummary } from './results-format';

function makeAttempt(overrides: Partial<AttemptSummary> = {}): AttemptSummary {
	return {
		id: 'att-1',
		quizId: 'quiz-1',
		participantName: 'Alice',
		participantEmail: 'alice@example.com',
		intakeFormData: [],
		answers: {},
		score: 4,
		totalQuestions: 5,
		timeTakenSeconds: 120,
		submittedAt: new Date('2026-01-15T10:30:00.000Z'),
		...overrides
	};
}

const HEADER =
	'Participant,Email,Score,Total,Percentage,Correct,Writing Score,Writing Max,Review,Time (s),Submitted At';

describe('results-format', () => {
	describe('attemptsToCsv', () => {
		it('includes header row and one row per attempt', () => {
			const csv = attemptsToCsv([makeAttempt(), makeAttempt({ id: 'att-2' })]);
			const lines = csv.split('\n');
			expect(lines).toHaveLength(3);
			expect(lines[0]).toBe(HEADER);
		});

		it('computes percentage rounded to one decimal', () => {
			const csv = attemptsToCsv([makeAttempt({ score: 1, totalQuestions: 3 })]);
			const lines = csv.split('\n');
			// 1/3 = 33.333... -> 33.3
			expect(lines[1]).toContain(',33.3,');
		});

		it('handles zero total questions without dividing by zero', () => {
			const csv = attemptsToCsv([makeAttempt({ score: 0, totalQuestions: 0 })]);
			const lines = csv.split('\n');
			expect(lines[1]).toContain(',0,');
		});

		it('escapes values containing commas and quotes', () => {
			const csv = attemptsToCsv([
				makeAttempt({ participantName: 'Doe, John', participantEmail: 'j"a"m@example.com' })
			]);
			const lines = csv.split('\n');
			// Comma -> quoted; quotes -> doubled and quoted
			expect(lines[1].startsWith('"Doe, John",')).toBe(true);
			expect(lines[1]).toContain('"j""a""m@example.com"');
		});

		it('includes manual writing score, max and review status', () => {
			const csv = attemptsToCsv([
				makeAttempt({
					score: 4,
					totalQuestions: 6,
					writing: {
						status: 'pending',
						totalCount: 2,
						pendingCount: 1,
						score: 7,
						maxScore: 20
					}
				})
			]);
			const lines = csv.split('\n');
			expect(lines[0]).toBe(HEADER);
			// Final score folds in the graded writing points:
			// (4 + 7) / (6 - 2 auto + 20 writing max) = 11 / 24 -> 45.8%
			expect(lines[1]).toContain('11,24,45.8,4,7,20,pending');
		});

		it('marks attempts without writing answers as n/a', () => {
			const csv = attemptsToCsv([makeAttempt()]);
			const lines = csv.split('\n');
			expect(lines[1]).toContain('4,5,80,4,0,0,n/a');
		});

		it('uses weighted max score for the total and percentage', () => {
			const csv = attemptsToCsv([
				makeAttempt({ score: 8, correctCount: 1, maxScore: 10, totalQuestions: 2 })
			]);
			const lines = csv.split('\n');
			// 8/10 = 80%, with 1 fully correct answer
			expect(lines[1]).toContain(',8,10,80,1,0,0,n/a');
		});

		it('returns only header for empty input', () => {
			const csv = attemptsToCsv([]);
			expect(csv).toBe(HEADER);
		});
	});

	describe('attemptsToJson', () => {
		it('produces valid JSON with expected fields', () => {
			const json = attemptsToJson([makeAttempt()]);
			const parsed = JSON.parse(json);
			expect(parsed).toHaveLength(1);
			expect(parsed[0]).toMatchObject({
				id: 'att-1',
				participantName: 'Alice',
				participantEmail: 'alice@example.com',
				score: 4,
				totalQuestions: 5,
				writing: null,
				timeTakenSeconds: 120,
				submittedAt: '2026-01-15T10:30:00.000Z'
			});
		});

		it('includes the writing review summary when present', () => {
			const json = attemptsToJson([
				makeAttempt({
					writing: {
						status: 'graded',
						totalCount: 1,
						pendingCount: 0,
						score: 8,
						maxScore: 10
					}
				})
			]);
			const parsed = JSON.parse(json);
			expect(parsed[0].writing).toEqual({
				status: 'graded',
				totalCount: 1,
				pendingCount: 0,
				score: 8,
				maxScore: 10
			});
		});

		it('includes correct count and weighted max score', () => {
			const json = attemptsToJson([
				makeAttempt({ score: 8, correctCount: 1, maxScore: 10, totalQuestions: 2 })
			]);
			const parsed = JSON.parse(json);
			expect(parsed[0]).toMatchObject({ score: 8, correctCount: 1, maxScore: 10 });
		});

		it('returns an array for empty input', () => {
			const json = attemptsToJson([]);
			expect(JSON.parse(json)).toEqual([]);
		});
	});
});
