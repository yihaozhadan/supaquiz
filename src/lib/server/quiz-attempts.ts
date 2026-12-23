import { and, count, countDistinct, eq } from 'drizzle-orm';
import { db } from './db';
import { answerReview, attempt, question, quiz } from './db/schema';
import { normalizeCorrectAnswer, normalizeQuestion } from './quiz-actions';
import { gradeQuiz, isWritingType, type GradableQuestion } from './grading';
import { getEffectiveStatus, type StoredQuizStatus } from '#lib/quiz-status.ts';

export interface IntakeFormField {
	name: string;
	type: 'text' | 'email' | 'number' | 'select';
	required: boolean;
}

export type QuizAvailability =
	| { available: true }
	| { available: false; reason: 'not_found' | 'not_started' | 'expired' | 'full' | 'inactive' };

/** Fetch a quiz along with its questions, ordered for display. */
export async function getQuizForTaking(id: string) {
	const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, id) });
	if (!quizData) return null;

	const questions = await db.query.question.findMany({
		where: eq(question.quizId, id),
		orderBy: [question.orderIndex]
	});

	return { ...quizData, questions: questions.map(normalizeQuestion) };
}

/**
 * Lazily evaluate whether a quiz can currently be accessed by participants.
 * Activation/expiration and participant caps are checked on every request
 * rather than via a background job.
 */
export async function checkQuizAvailability(quizData: {
	id: string;
	status: StoredQuizStatus;
	activateAt: Date | null;
	expireAt: Date | null;
	maxParticipants: number | null;
}): Promise<QuizAvailability> {
	const effectiveStatus = getEffectiveStatus(quizData);

	if (effectiveStatus === 'expired') {
		return { available: false, reason: 'expired' };
	}
	if (effectiveStatus === 'scheduled') {
		return { available: false, reason: 'not_started' };
	}
	if (effectiveStatus !== 'active') {
		return { available: false, reason: 'inactive' };
	}

	const attemptCount = await db
		.select({ count: countDistinct(attempt.participantKey) })
		.from(attempt)
		.where(eq(attempt.quizId, quizData.id));

	if (quizData.maxParticipants != null && attemptCount[0].count >= quizData.maxParticipants) {
		return { available: false, reason: 'full' };
	}

	return { available: true };
}

/** Compare a submitted password against the quiz's stored password. */
export function verifyQuizPassword(storedPassword: string | null, submitted: string): boolean {
	if (!storedPassword) return true;
	return submitted.trim() === storedPassword;
}

/**
 * Determine the key used to track a participant across attempts.
 * Prefers the value of an "email" intake field (case-insensitive, trimmed);
 * falls back to a per-browser fingerprint cookie value otherwise.
 */
export function resolveParticipantKey(
	intakeFormSchema: IntakeFormField[],
	intakeFormData: Record<string, unknown>,
	fallbackParticipantId: string
): string {
	const emailField = intakeFormSchema.find((f) => f.type === 'email');
	if (emailField) {
		const value = intakeFormData[emailField.name];
		if (typeof value === 'string' && value.trim()) {
			return value.trim().toLowerCase();
		}
	}
	return fallbackParticipantId;
}

export async function countAttemptsForParticipant(
	quizId: string,
	participantKey: string
): Promise<number> {
	const result = await db
		.select({ count: count() })
		.from(attempt)
		.where(and(eq(attempt.quizId, quizId), eq(attempt.participantKey, participantKey)));
	return result[0].count;
}

export interface SubmitAttemptInput {
	quizId: string;
	participantKey: string;
	intakeFormData: Record<string, unknown>;
	answers: Record<string, unknown>;
	timeTakenSeconds: number;
	/**
	 * The question ids served for this attempt (from the quiz session).
	 * Grading and the stored total are scoped to this set so a configured
	 * random subset never counts unserved questions.
	 */
	questionIds: string[];
}

/**
 * Grade and persist a quiz attempt. Re-validates availability and the
 * max-attempts constraint server-side so a stale client session cannot
 * bypass them.
 */
export async function submitAttempt(input: SubmitAttemptInput) {
	const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, input.quizId) });
	if (!quizData) {
		return { success: false as const, error: 'Quiz not found' };
	}

	const availability = await checkQuizAvailability(quizData);
	if (!availability.available) {
		return { success: false as const, error: 'This quiz is no longer accepting submissions' };
	}

	const attemptsSoFar = await countAttemptsForParticipant(input.quizId, input.participantKey);
	if (quizData.maxAttempts != null && attemptsSoFar >= quizData.maxAttempts) {
		return { success: false as const, error: 'Maximum attempts reached for this quiz' };
	}

	const servedIds = new Set(input.questionIds);
	const questions = (
		await db.query.question.findMany({ where: eq(question.quizId, input.quizId) })
	).filter((q) => servedIds.has(q.id));

	// Writing answers cannot be auto-graded: they are excluded from the
	// automatic score and get a pending `answer_review` row instead.
	const autoQuestions = questions.filter((q) => !isWritingType(q.type));
	const writingQuestions = questions.filter((q) => isWritingType(q.type));

	const gradable: GradableQuestion[] = autoQuestions.map((q) => ({
		id: q.id,
		type: q.type,
		correctAnswer: normalizeCorrectAnswer(q.type, q.correctAnswer),
		score: q.score ?? 1
	}));

	const grading = gradeQuiz(gradable, input.answers, {
		scoringEnabled: quizData.scoringEnabled
	});

	const inserted = await db
		.insert(attempt)
		.values({
			quizId: input.quizId,
			participantKey: input.participantKey,
			intakeFormData: input.intakeFormData,
			questionIds: input.questionIds,
			answers: input.answers,
			score: grading.score,
			correctCount: grading.correctCount,
			// Only weighted quizzes store the auto-graded max points; disabled
			// quizzes keep the legacy 1-point-per-question total.
			maxScore: quizData.scoringEnabled ? grading.maxScore : null,
			// The stored total counts every served question, writing ones
			// included; writing points are added on read from review rows.
			totalQuestions: questions.length,
			timeTakenSeconds: input.timeTakenSeconds
		})
		.returning();

	const insertedAttempt = inserted[0];

	if (writingQuestions.length > 0) {
		await db.insert(answerReview).values(
			writingQuestions.map((q) => ({
				attemptId: insertedAttempt.id,
				questionId: q.id
			}))
		);
	}

	return {
		success: true as const,
		attempt: insertedAttempt,
		revealAnswersAfter: quizData.revealAnswersAfter
	};
}

/**
 * Grade a set of answers for a quiz without persisting anything.
 * Used for admin previews: availability and attempt limits are not
 * enforced because a preview is the owner checking their own quiz.
 * Writing questions are excluded from the automatic score and reported as
 * a pending-review count since previews are never persisted for review.
 */
export async function gradePreviewAttempt(
	quizId: string,
	answers: Record<string, unknown>,
	questionIds?: string[]
) {
	const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, quizId) });
	if (!quizData) {
		return { success: false as const, error: 'Quiz not found' };
	}

	const servedIds = questionIds ? new Set(questionIds) : null;
	const questions = (
		await db.query.question.findMany({ where: eq(question.quizId, quizId) })
	).filter((q) => !servedIds || servedIds.has(q.id));
	const autoQuestions = questions.filter((q) => !isWritingType(q.type));
	const gradable: GradableQuestion[] = autoQuestions.map((q) => ({
		id: q.id,
		type: q.type,
		correctAnswer: normalizeCorrectAnswer(q.type, q.correctAnswer),
		score: q.score ?? 1
	}));

	const grading = gradeQuiz(gradable, answers, {
		scoringEnabled: quizData.scoringEnabled
	});
	return {
		success: true as const,
		grading,
		scoringEnabled: quizData.scoringEnabled,
		// Served count including writing questions; writing ones need manual
		// review that a preview cannot exercise, so they surface as pending.
		totalQuestions: questions.length
	};
}

export async function getAttemptById(id: string) {
	return db.query.attempt.findFirst({ where: eq(attempt.id, id) });
}
