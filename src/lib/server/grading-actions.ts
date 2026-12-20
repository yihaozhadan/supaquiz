/**
 * Manual grading workflow for writing (essay) answers.
 *
 * Every writing answer gets an `answer_review` row when the attempt is
 * submitted. These helpers backfill any missing rows, list the grading
 * queue (across quizzes, filterable by status) and persist reviewer
 * decisions (score + optional feedback).
 */

import { eq } from 'drizzle-orm';
import { db } from './db';
import { answerReview, attempt, question, quiz } from './db/schema';
import { writingGradeSchema } from './validations';
import { parseIntake } from './intake';
import { writingMaxScore } from '#lib/writing-review.ts';

export type GradingQueueFilter = 'pending' | 'graded' | 'all';

export interface GradingQueueItem {
	reviewId: string;
	attemptId: string;
	quizId: string;
	quizTitle: string;
	participantName: string;
	participantEmail: string;
	submittedAt: Date | null;
	questionId: string;
	questionText: string;
	/** The participant's free-text answer; null when they left it blank. */
	answer: string | null;
	status: 'pending_review' | 'graded';
	score: number | null;
	maxScore: number;
	feedback: string | null;
	gradedAt: Date | null;
}

/**
 * Create pending review rows for served writing answers that lack one.
 * Attempts submitted before writing questions existed (including answers
 * migrated from the old fitb type) have no rows; without this backfill
 * they would never surface in the grading queue.
 */
export async function ensureWritingReviewRows(): Promise<number> {
	const writingQuestions = await db
		.select({ id: question.id, quizId: question.quizId })
		.from(question)
		.where(eq(question.type, 'writing'));
	if (writingQuestions.length === 0) return 0;

	const writingByQuiz = new Map<string, string[]>();
	for (const q of writingQuestions) {
		const list = writingByQuiz.get(q.quizId) ?? [];
		list.push(q.id);
		writingByQuiz.set(q.quizId, list);
	}

	const attempts = await db
		.select({ id: attempt.id, quizId: attempt.quizId, questionIds: attempt.questionIds })
		.from(attempt);
	if (attempts.length === 0) return 0;

	const existing = await db
		.select({ attemptId: answerReview.attemptId, questionId: answerReview.questionId })
		.from(answerReview);
	const existingPairs = new Set(existing.map((r) => `${r.attemptId}:${r.questionId}`));

	const missing: { attemptId: string; questionId: string }[] = [];
	for (const a of attempts) {
		const writingIds = writingByQuiz.get(a.quizId);
		if (!writingIds || writingIds.length === 0) continue;
		// Legacy attempts lack the served list and fall back to the full pool.
		const served = new Set(Array.isArray(a.questionIds) ? a.questionIds : writingIds);
		for (const qid of writingIds) {
			if (served.has(qid) && !existingPairs.has(`${a.id}:${qid}`)) {
				missing.push({ attemptId: a.id, questionId: qid });
			}
		}
	}

	if (missing.length > 0) {
		await db.insert(answerReview).values(missing);
	}
	return missing.length;
}

/** Number of writing answers still awaiting review (for the admin badge). */
export async function getPendingGradingCount(): Promise<number> {
	const rows = await db
		.select({ id: answerReview.id })
		.from(answerReview)
		.where(eq(answerReview.status, 'pending_review'));
	return rows.length;
}

/**
 * List writing answers awaiting (or having completed) review across all
 * quizzes, newest submissions first with pending items on top.
 */
export async function getGradingQueue(
	filter: GradingQueueFilter = 'pending'
): Promise<GradingQueueItem[]> {
	await ensureWritingReviewRows();

	const rows = await db
		.select({
			reviewId: answerReview.id,
			attemptId: answerReview.attemptId,
			status: answerReview.status,
			score: answerReview.score,
			feedback: answerReview.feedback,
			gradedAt: answerReview.gradedAt,
			quizId: quiz.id,
			quizTitle: quiz.title,
			intakeFormData: attempt.intakeFormData,
			submittedAt: attempt.submittedAt,
			answers: attempt.answers,
			questionId: question.id,
			questionText: question.text,
			maxScore: question.maxScore
		})
		.from(answerReview)
		.innerJoin(attempt, eq(answerReview.attemptId, attempt.id))
		.innerJoin(quiz, eq(attempt.quizId, quiz.id))
		.innerJoin(question, eq(answerReview.questionId, question.id))
		.orderBy(answerReview.createdAt);

	const parsed = rows
		.map((row): GradingQueueItem => {
			const { name, email } = parseIntake(row.intakeFormData);
			const rawAnswer = (row.answers as Record<string, unknown> | null)?.[row.questionId];
			return {
				reviewId: row.reviewId,
				attemptId: row.attemptId,
				quizId: row.quizId,
				quizTitle: row.quizTitle,
				participantName: name,
				participantEmail: email,
				submittedAt: row.submittedAt,
				questionId: row.questionId,
				questionText: row.questionText,
				answer: typeof rawAnswer === 'string' && rawAnswer.trim() ? rawAnswer : null,
				status: row.status === 'graded' ? 'graded' : 'pending_review',
				score: row.score,
				maxScore: writingMaxScore(row.maxScore),
				feedback: row.feedback,
				gradedAt: row.gradedAt
			};
		})
		.filter(
			(item) =>
				// The URL filter uses 'pending', while row status is 'pending_review'.
				filter === 'all' || item.status === (filter === 'pending' ? 'pending_review' : filter)
		);

	// Pending first, then oldest submissions first so the queue works FIFO.
	parsed.sort((a, b) => {
		if (a.status !== b.status) return a.status === 'pending_review' ? -1 : 1;
		const at = a.submittedAt?.getTime() ?? 0;
		const bt = b.submittedAt?.getTime() ?? 0;
		return at - bt;
	});

	return parsed;
}

/** Persist a reviewer decision for one writing answer. */
export async function gradeWritingAnswer(input: unknown) {
	const parsed = writingGradeSchema.safeParse(input);
	if (!parsed.success) {
		return { success: false as const, error: 'Invalid grading data' };
	}
	const { id, score, feedback } = parsed.data;

	const [row] = await db
		.select({
			id: answerReview.id,
			questionId: answerReview.questionId,
			maxScore: question.maxScore
		})
		.from(answerReview)
		.innerJoin(question, eq(answerReview.questionId, question.id))
		.where(eq(answerReview.id, id));

	if (!row) {
		return { success: false as const, error: 'Answer not found' };
	}

	const maxScore = writingMaxScore(row.maxScore);
	if (score > maxScore) {
		return { success: false as const, error: `Score must be at most ${maxScore}` };
	}

	await db
		.update(answerReview)
		.set({
			status: 'graded',
			score,
			feedback: feedback?.trim() ? feedback.trim() : null,
			gradedAt: new Date()
		})
		.where(eq(answerReview.id, id));

	return { success: true as const };
}
