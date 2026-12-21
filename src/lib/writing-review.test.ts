import { describe, it, expect } from 'vitest';
import { finalPercentage, finalScore, finalTotal, summarizeWritingReviews } from './writing-review';

describe('writing-review scoring', () => {
	it('computes weighted totals using the stored max score', () => {
		const attempt = {
			score: 8,
			maxScore: 10,
			totalQuestions: 2,
			writing: {
				status: 'graded' as const,
				totalCount: 1,
				pendingCount: 0,
				score: 7,
				maxScore: 10
			}
		};

		expect(finalScore(attempt)).toBe(15);
		expect(finalTotal(attempt)).toBe(20);
		expect(finalPercentage(attempt)).toBe(75);
	});

	it('falls back to one point per auto question for legacy attempts', () => {
		const attempt = { score: 2, totalQuestions: 4 };
		expect(finalTotal(attempt)).toBe(4);
		expect(finalPercentage(attempt)).toBe(50);
	});

	it('summarizes mixed pending and graded writing reviews', () => {
		const summary = summarizeWritingReviews([
			{ status: 'graded', score: 6, maxScore: 10 },
			{ status: 'pending_review', score: null, maxScore: 5 }
		]);

		expect(summary).toEqual({
			status: 'pending',
			totalCount: 2,
			pendingCount: 1,
			score: 6,
			maxScore: 15
		});
	});
});
