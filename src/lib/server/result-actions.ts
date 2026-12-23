import { and, avg, eq, inArray, max, min, count, desc } from 'drizzle-orm';
import { db } from './db';
import { answerReview, attempt, question } from './db/schema';
import { attemptsToCsv, attemptsToJson, type AttemptSummary } from '#lib/results-format.ts';
import {
	summarizeWritingReviews,
	writingMaxScore,
	type WritingAnswerReview,
	type WritingReviewInput
} from '#lib/writing-review.ts';
import { parseIntake } from './intake';
import { ensureWritingReviewRows } from './grading-actions';

export type { AttemptSummary };
export { attemptsToCsv, attemptsToJson };

export interface AttemptMetrics {
	totalAttempts: number;
	averageScore: number;
	highestScore: number;
	lowestScore: number;
}

function mapAttempt(
	row: typeof attempt.$inferSelect,
	writing: ReturnType<typeof summarizeWritingReviews> | null
): AttemptSummary {
	const parsed = parseIntake(row.intakeFormData);
	return {
		id: row.id,
		quizId: row.quizId,
		participantName: parsed.name,
		participantEmail: parsed.email,
		intakeFormData: parsed.raw,
		answers: row.answers,
		score: row.score,
		correctCount: row.correctCount,
		maxScore: row.maxScore,
		totalQuestions: row.totalQuestions,
		timeTakenSeconds: row.timeTakenSeconds,
		submittedAt: row.submittedAt,
		writing: writing && writing.totalCount > 0 ? writing : null
	};
}

export async function getAttemptsByQuiz(quizId: string): Promise<AttemptSummary[]> {
	// Backfill pending review rows for legacy attempts whose writing answers
	// predate (or were migrated into) the review table.
	await ensureWritingReviewRows();

	const rows = await db
		.select()
		.from(attempt)
		.where(eq(attempt.quizId, quizId))
		.orderBy(desc(attempt.submittedAt));

	if (rows.length === 0) return [];

	// Aggregate the manual review state of each attempt's writing answers.
	const attemptIds = rows.map((r) => r.id);
	const reviewRows = await db
		.select({
			attemptId: answerReview.attemptId,
			status: answerReview.status,
			score: answerReview.score,
			maxScore: question.maxScore
		})
		.from(answerReview)
		.innerJoin(question, eq(answerReview.questionId, question.id))
		.where(inArray(answerReview.attemptId, attemptIds));

	const reviewsByAttempt = new Map<string, WritingReviewInput[]>();
	for (const r of reviewRows) {
		const list = reviewsByAttempt.get(r.attemptId) ?? [];
		list.push({ status: r.status, score: r.score, maxScore: writingMaxScore(r.maxScore) });
		reviewsByAttempt.set(r.attemptId, list);
	}

	return rows.map((row) => {
		const reviews = reviewsByAttempt.get(row.id);
		return mapAttempt(row, reviews ? summarizeWritingReviews(reviews) : null);
	});
}

export async function getAttemptMetrics(quizId: string): Promise<AttemptMetrics> {
	try {
		const [totals] = await db
			.select({
				total: count(),
				avgScore: avg(attempt.score),
				maxScore: max(attempt.score),
				minScore: min(attempt.score)
			})
			.from(attempt)
			.where(eq(attempt.quizId, quizId));

		return {
			totalAttempts: totals?.total ?? 0,
			averageScore: totals?.avgScore != null ? Math.round(Number(totals.avgScore) * 100) / 100 : 0,
			highestScore: totals?.maxScore != null ? Number(totals.maxScore) : 0,
			lowestScore: totals?.minScore != null ? Number(totals.minScore) : 0
		};
	} catch (error) {
		console.error('Error fetching attempt metrics:', error);
		return {
			totalAttempts: 0,
			averageScore: 0,
			highestScore: 0,
			lowestScore: 0
		};
	}
}

export async function deleteAttempts(quizId: string, attemptIds: string[]) {
	if (attemptIds.length === 0) {
		return { success: true as const, deleted: 0 };
	}
	return await db.transaction(async (tx) => {
		const [countResult] = await tx
			.select({ count: count() })
			.from(attempt)
			.where(and(eq(attempt.quizId, quizId), inArray(attempt.id, attemptIds)));
		const deletedCount = countResult?.count ?? 0;
		await tx
			.delete(attempt)
			.where(and(eq(attempt.quizId, quizId), inArray(attempt.id, attemptIds)));
		return { success: true as const, deleted: deletedCount };
	});
}

/** A per-answer writing review, tagged with the attempt it belongs to. */
export interface AttemptWritingReview extends WritingAnswerReview {
	attemptId: string;
}

/**
 * Per-answer manual review state for every writing answer of a quiz's
 * attempts. Callers should run {@link getAttemptsByQuiz} (which backfills
 * missing rows) first so legacy attempts are included.
 */
export async function getWritingReviewsByQuiz(quizId: string): Promise<AttemptWritingReview[]> {
	const rows = await db
		.select({
			attemptId: answerReview.attemptId,
			questionId: answerReview.questionId,
			status: answerReview.status,
			score: answerReview.score,
			maxScore: question.maxScore,
			feedback: answerReview.feedback
		})
		.from(answerReview)
		.innerJoin(question, eq(answerReview.questionId, question.id))
		.where(eq(question.quizId, quizId));

	return rows.map((r) => ({
		attemptId: r.attemptId,
		questionId: r.questionId,
		status: r.status === 'graded' ? 'graded' : 'pending_review',
		score: r.score,
		maxScore: writingMaxScore(r.maxScore),
		feedback: r.feedback
	}));
}
