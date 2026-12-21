/**
 * Pure helpers for manual review state of writing (essay) answers.
 * Writing answers cannot be auto-graded: each one gets an `answer_review` row
 * that moves from `pending_review` to `graded` with a manual score and
 * optional feedback. These helpers aggregate those rows into attempt-level
 * review state and final scores, and are kept free of DB/IO concerns so they
 * can run on both server and client (and be unit tested).
 */

import { DEFAULT_WRITING_MAX_SCORE } from '#lib/constants.ts';

/** Aggregate manual-review state for the writing answers of one attempt. */
export interface WritingReviewInfo {
	/**
	 * `none` — the attempt has no writing answers;
	 * `pending` — at least one writing answer awaits review;
	 * `graded` — every writing answer has been graded.
	 */
	status: 'none' | 'pending' | 'graded';
	/** Number of writing answers covered by review rows. */
	totalCount: number;
	/** Number of writing answers still awaiting review. */
	pendingCount: number;
	/** Sum of manually assigned scores (graded answers only). */
	score: number;
	/** Sum of the maximum scores across all writing answers. */
	maxScore: number;
}

/** Per-answer manual review detail for one writing answer. */
export interface WritingAnswerReview {
	questionId: string;
	status: 'pending_review' | 'graded';
	/** Manually assigned score; null while pending. */
	score: number | null;
	maxScore: number;
	feedback: string | null;
}

/** A review row narrowed to what the aggregation helpers need. */
export interface WritingReviewInput {
	status: string;
	score: number | null;
	maxScore: number;
}

/** Resolve the effective maximum score for a writing question. */
export function writingMaxScore(maxScore: number | null | undefined): number {
	return maxScore ?? DEFAULT_WRITING_MAX_SCORE;
}

/** Aggregate per-answer review rows into attempt-level review state. */
export function summarizeWritingReviews(reviews: WritingReviewInput[]): WritingReviewInfo {
	let pendingCount = 0;
	let score = 0;
	let maxScore = 0;

	for (const review of reviews) {
		maxScore += review.maxScore;
		if (review.status === 'graded') {
			score += review.score ?? 0;
		} else {
			pendingCount += 1;
		}
	}

	return {
		status: reviews.length === 0 ? 'none' : pendingCount > 0 ? 'pending' : 'graded',
		totalCount: reviews.length,
		pendingCount,
		score,
		maxScore
	};
}

/** An attempt's score including manually graded writing points. */
export function finalScore(attempt: { score: number; writing?: WritingReviewInfo | null }): number {
	return attempt.score + (attempt.writing?.score ?? 0);
}

/**
 * The maximum points available for an attempt.
 * - Weighted scoring quizzes store `maxScore`, the sum of auto-graded
 *   question points; writing questions contribute their configured maximums.
 * - Legacy / correct-count quizzes have no `maxScore`: auto-graded questions
 *   are worth 1 point each and are counted in `totalQuestions`, while writing
 *   questions contribute their configured maximum scores instead.
 */
export function finalTotal(attempt: {
	totalQuestions: number;
	maxScore?: number | null;
	writing?: WritingReviewInfo | null;
}): number {
	const writing = attempt.writing;
	const writingMax = writing?.totalCount ? writing.maxScore : 0;
	if (attempt.maxScore != null) return attempt.maxScore + writingMax;
	return attempt.totalQuestions - (writing?.totalCount ?? 0) + writingMax;
}

/** Percentage of the final (auto + manual) score, rounded to one decimal. */
export function finalPercentage(attempt: {
	score: number;
	totalQuestions: number;
	maxScore?: number | null;
	writing?: WritingReviewInfo | null;
}): number {
	const total = finalTotal(attempt);
	return total > 0 ? Math.round((finalScore(attempt) / total) * 1000) / 10 : 0;
}
