import { error } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db.ts';
import { answerReview, question, quiz } from '#lib/server/db/schema.ts';
import {
	getAttemptById,
	resolveParticipantKey,
	type IntakeFormField
} from '#lib/server/quiz-attempts.ts';
import { normalizeQuestion } from '#lib/server/quiz-actions.ts';
import { getParticipantId } from '#lib/server/quiz-session.ts';
import { getPreviewAttempt } from '#lib/server/preview-store.ts';
import { verifySession } from '#lib/server/auth.ts';
import { isWritingType } from '#lib/server/grading.ts';
import {
	finalPercentage,
	finalScore,
	finalTotal,
	summarizeWritingReviews,
	writingMaxScore,
	type WritingAnswerReview
} from '#lib/writing-review.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, cookies }) => {
	let attemptData = await getAttemptById(params.attemptId);
	let isPreview = false;

	if (!attemptData || attemptData.quizId !== params.id) {
		// Preview attempts live only in memory and are visible to admins.
		const previewAttempt = getPreviewAttempt(params.attemptId);
		if (
			previewAttempt &&
			previewAttempt.quizId === params.id &&
			Boolean(await verifySession(cookies))
		) {
			attemptData = previewAttempt;
			isPreview = true;
		}
	}
	if (!attemptData || attemptData.quizId !== params.id) error(404, 'Attempt not found');

	const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, params.id) });
	if (!quizData) error(404, 'Quiz not found');

	function safeParse<T>(value: unknown): T | null {
		if (value == null || value === '') return null;
		if (typeof value === 'string') {
			try {
				return JSON.parse(value);
			} catch {
				return null;
			}
		}
		return value as T;
	}

	const intakeFormSchema = safeParse<IntakeFormField[]>(quizData.intakeFormSchema) ?? [];
	const intakeFormData = safeParse<Record<string, unknown>>(attemptData.intakeFormData) ?? {};

	if (!isPreview) {
		const participantId = getParticipantId(cookies);
		if (!participantId) error(401, 'Participant session required');

		const expectedParticipantKey = resolveParticipantKey(
			intakeFormSchema,
			intakeFormData,
			participantId
		);

		if (expectedParticipantKey !== attemptData.participantKey) {
			error(403, 'You are not authorized to view this attempt');
		}
	}

	const revealAnswers = quizData.revealAnswersAfter === 'immediate';

	// Load the quiz's questions once: they are needed both to answer-review
	// writing answers and (optionally) to reveal every answer afterwards.
	const rawQuestions = await db.query.question.findMany({
		where: eq(question.quizId, params.id),
		orderBy: [question.orderIndex]
	});
	const byId = new Map(rawQuestions.map((q) => [q.id, q]));
	// Attempts record the questions that were served (a random subset when
	// the quiz is configured that way). Legacy attempts lack the list and
	// fall back to the full pool.
	const servedIds = Array.isArray(attemptData.questionIds)
		? attemptData.questionIds
		: rawQuestions.map((q) => q.id);

	// Manual-review state for the served writing answers. Preview attempts
	// (and attempts predating the review table) have no rows, so those
	// answers surface as pending review.
	const reviewRows = new Map<string, typeof answerReview.$inferSelect>();
	if (!isPreview) {
		const rows = await db.query.answerReview.findMany({
			where: eq(answerReview.attemptId, attemptData.id)
		});
		for (const r of rows) reviewRows.set(r.questionId, r);
	}
	const writingReviews: WritingAnswerReview[] = servedIds
		.map((id) => byId.get(id))
		.filter((q): q is NonNullable<typeof q> => q != null && isWritingType(q.type))
		.map((q) => {
			const row = reviewRows.get(q.id);
			return {
				questionId: q.id,
				status: row?.status === 'graded' ? 'graded' : 'pending_review',
				score: row?.score ?? null,
				maxScore: writingMaxScore(q.maxScore),
				feedback: row?.feedback ?? null
			};
		});
	const writing = summarizeWritingReviews(writingReviews);

	let questions: {
		id: string;
		text: string;
		type: string;
		mediaUrl: string | null;
		codeSnippet: string | null;
		options: { id?: string; text: string }[] | null;
		correctAnswer: string | string[];
		explanation: string | null;
		parentId: string | null;
	}[] = [];
	let compositeContexts: {
		id: string;
		text: string;
		mediaUrl: string | null;
		codeSnippet: string | null;
	}[] = [];

	if (revealAnswers) {
		questions = servedIds
			.map((id) => byId.get(id))
			.filter((q): q is NonNullable<typeof q> => Boolean(q))
			.map((q) => {
				const normalized = normalizeQuestion(q);
				return {
					id: normalized.id,
					text: normalized.text,
					type: normalized.type,
					mediaUrl: normalized.mediaUrl,
					codeSnippet: normalized.codeSnippet,
					options: normalized.options as { id?: string; text: string }[] | null,
					correctAnswer: normalized.correctAnswer as string | string[],
					explanation: normalized.explanation,
					parentId: normalized.parentId
				};
			});

		// Composite parents are not part of the served ids (they carry no
		// answer), so their context is looked up separately for display.
		const parentIds = new Set(
			questions.map((q) => q.parentId).filter((id): id is string => id != null)
		);
		compositeContexts = [...parentIds].flatMap((id) => {
			const q = byId.get(id);
			if (!q || q.type !== 'composite') return [];
			const normalized = normalizeQuestion(q);
			return [
				{
					id: normalized.id,
					text: normalized.text,
					mediaUrl: normalized.mediaUrl,
					codeSnippet: normalized.codeSnippet
				}
			];
		});
	}

	const attemptScores = {
		score: attemptData.score,
		maxScore: attemptData.maxScore ?? null,
		totalQuestions: attemptData.totalQuestions,
		writing: writing.status === 'none' ? undefined : writing
	};

	return {
		quizId: quizData.id,
		quizTitle: quizData.title,
		isPreview,
		attempt: {
			score: attemptData.score,
			// Legacy attempts predate correct_count; their score was the correct count.
			correctCount: attemptData.correctCount ?? attemptData.score,
			maxScore: attemptData.maxScore ?? null,
			totalQuestions: attemptData.totalQuestions,
			timeTakenSeconds: attemptData.timeTakenSeconds,
			answers: attemptData.answers as Record<string, unknown>
		},
		percentage: finalPercentage(attemptScores),
		finalScore: finalScore(attemptScores),
		finalTotal: finalTotal(attemptScores),
		writing:
			writing.status === 'none'
				? null
				: {
						status: writing.status,
						totalCount: writing.totalCount,
						pendingCount: writing.pendingCount,
						score: writing.score,
						maxScore: writing.maxScore
					},
		writingReviews,
		revealAnswers,
		questions,
		compositeContexts
	};
};
