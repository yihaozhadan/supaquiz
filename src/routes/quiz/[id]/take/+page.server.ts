import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '$lib/server/db';
import { question, quiz } from '$lib/server/db/schema';
import {
	checkQuizAvailability,
	gradePreviewAttempt,
	submitAttempt
} from '$lib/server/quiz-attempts';
import { normalizeQuestion } from '$lib/server/quiz-actions';
import { clearQuizSession, getQuizSession } from '$lib/server/quiz-session';
import { clearSessionQuestions, resolveSessionQuestions } from '$lib/server/session-questions';
import { clearDraft, getDraft } from '$lib/server/draft-store';
import { savePreviewAttempt } from '$lib/server/preview-store';
import { verifySession } from '$lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

function seededShuffle<T>(items: T[], seed: string): T[] {
	const result = [...items];
	let hash = 2166136261;
	for (let i = 0; i < seed.length; i++) {
		hash ^= seed.charCodeAt(i);
		hash = Math.imul(hash, 16777619);
	}
	for (let i = result.length - 1; i > 0; i--) {
		hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
		hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
		const random = ((hash ^= hash >>> 16) >>> 0) / 4294967296;
		const j = Math.floor(random * (i + 1));
		[result[i], result[j]] = [result[j], result[i]];
	}
	return result;
}

function shuffleOrderingOptions<T extends { id?: string }>(
	items: T[],
	seed: string,
	correctAnswer: unknown
): T[] {
	const result = seededShuffle(items, seed);
	const correctIds = Array.isArray(correctAnswer) ? correctAnswer.map(String) : [];
	if (
		result.length > 1 &&
		correctIds.length === result.length &&
		result.every((item, index) => item.id === correctIds[index])
	) {
		[result[0], result[1]] = [result[1], result[0]];
	}
	return result;
}

export const load: PageServerLoad = async ({ params, cookies, url }) => {
	const session = await getQuizSession(cookies, params.id);
	const previewParam = url.searchParams.get('preview') === '1' ? '?preview=1' : '';
	if (!session) redirect(303, `/quiz/${params.id}${previewParam}`);

	const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, params.id) });
	if (!quizData) error(404, 'Quiz not found');

	// Preview sessions (admins only) bypass availability so drafts and
	// scheduled quizzes can be exercised before publishing.
	if (session.preview) {
		if (!(await verifySession(cookies))) redirect(303, `/quiz/${params.id}`);
	} else {
		const availability = await checkQuizAvailability(quizData);
		if (!availability.available) redirect(303, `/quiz/${params.id}`);
	}

	const questions = await db.query.question.findMany({ where: eq(question.quizId, params.id) });
	const questionsById = new Map(questions.map((q) => [q.id, q]));

	const questionOrder = await resolveSessionQuestions(session);
	const orderedQuestions = questionOrder
		.map((id) => questionsById.get(id))
		.filter((q): q is NonNullable<typeof q> => Boolean(q))
		.map((q) => {
			const normalized = normalizeQuestion(q);
			const optionItems = normalized.options
				? (normalized.options as { id?: string; text: string }[]).map((o) => ({
						id: o.id,
						text: o.text
					}))
				: null;
			return {
				id: normalized.id,
				type: normalized.type,
				text: normalized.text,
				mediaUrl: normalized.mediaUrl,
				options:
					normalized.type === 'ordering' && optionItems
						? shuffleOrderingOptions(
								optionItems,
								`${session.sessionId ?? session.participantKey}:${normalized.id}`,
								normalized.correctAnswer
							)
						: optionItems,
				codeSnippet: normalized.codeSnippet
			};
		});

	const draft = getDraft(params.id, session.participantKey);

	return {
		quiz: {
			id: quizData.id,
			title: quizData.title,
			timeLimitSeconds: quizData.timeLimitSeconds,
			allowBackNavigation: quizData.allowBackNavigation,
			questionDisplayMode: quizData.questionDisplayMode
		},
		preview: session.preview === true,
		questions: orderedQuestions,
		startedAt: session.startedAt,
		draftAnswers: draft ?? {}
	};
};

export const actions: Actions = {
	submit: async ({ request, params, cookies }) => {
		const session = await getQuizSession(cookies, params.id);
		if (!session) return fail(400, { error: 'Session expired. Please start the quiz again.' });

		const formData = await request.formData();
		const answersRaw = formData.get('answers');
		let answers: Record<string, unknown> = {};
		try {
			answers = answersRaw ? JSON.parse(String(answersRaw)) : {};
		} catch {
			return fail(400, { error: 'Invalid submission data' });
		}

		const timeTakenSeconds = Math.max(0, Math.round((Date.now() - session.startedAt) / 1000));
		const questionOrder = await resolveSessionQuestions(session);

		if (session.preview) {
			if (!(await verifySession(cookies))) {
				return fail(403, { error: 'Preview requires an admin session' });
			}

			const result = await gradePreviewAttempt(params.id, answers, questionOrder);
			if (!result.success) {
				return fail(400, { error: result.error });
			}

			const previewId = `preview-${crypto.randomUUID()}`;
			savePreviewAttempt({
				id: previewId,
				quizId: params.id,
				participantKey: session.participantKey,
				intakeFormData: session.intakeFormData,
				questionIds: questionOrder,
				answers,
				score: result.grading.score,
				totalQuestions: result.grading.totalQuestions,
				timeTakenSeconds,
				submittedAt: new Date()
			});

			clearQuizSession(cookies, params.id);
			clearDraft(params.id, session.participantKey);
			if (session.sessionId) clearSessionQuestions(session.sessionId);

			redirect(303, `/quiz/${params.id}/results/${previewId}`);
		}

		const result = await submitAttempt({
			quizId: params.id,
			participantKey: session.participantKey,
			intakeFormData: session.intakeFormData,
			answers,
			timeTakenSeconds,
			questionIds: questionOrder
		});

		if (!result.success) {
			return fail(400, { error: result.error });
		}

		clearQuizSession(cookies, params.id);
		clearDraft(params.id, session.participantKey);
		if (session.sessionId) clearSessionQuestions(session.sessionId);

		redirect(303, `/quiz/${params.id}/results/${result.attempt.id}`);
	}
};
