import { error, fail, redirect } from '@sveltejs/kit';
import { db } from '#lib/server/db.ts';
import { question, questionGroup, quiz } from '#lib/server/db/schema.ts';
import { asc, eq } from 'drizzle-orm';
import {
	checkQuizAvailability,
	countAttemptsForParticipant,
	resolveParticipantKey,
	verifyQuizPassword,
	type IntakeFormField
} from '#lib/server/quiz-attempts.ts';
import { normalizeQuestion } from '#lib/server/quiz-actions.ts';
import {
	createQuizSession,
	getOrCreateParticipantId,
	isPasswordVerified,
	markPasswordVerified
} from '#lib/server/quiz-session.ts';
import { verifySession } from '#lib/server/auth.ts';
import { selectQuestionOrder, servedUnitCount } from '#lib/question-selection.ts';
import { saveSessionQuestions } from '#lib/server/session-questions.ts';
import type { Actions, PageServerLoad } from './$types';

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

async function loadQuizMeta(id: string) {
	const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, id) });
	if (!quizData) return null;
	const questions = await db.query.question.findMany({
		where: eq(question.quizId, id),
		orderBy: [question.orderIndex],
		columns: { id: true, groupId: true, parentId: true, type: true }
	});
	const groups = await db.query.questionGroup.findMany({
		where: eq(questionGroup.quizId, id),
		orderBy: [asc(questionGroup.orderIndex)]
	});
	// The served count is deterministic even though sampling is random.
	// Counts are in serving units: a composite question counts once, its
	// sub-questions ride along with it.
	const servedCount = servedUnitCount(questions, {
		shuffle: false,
		subsetSize: quizData.questionsPerAttempt,
		groups
	});
	// The pool size in serving units: standalone questions plus composites
	// that have sub-questions (empty composites serve nothing).
	const poolCount = servedUnitCount(questions, { shuffle: false });
	return { ...quizData, questionCount: poolCount, servedCount };
}

export const load: PageServerLoad = async ({ params, cookies, url }) => {
	const quizData = await loadQuizMeta(params.id);
	if (!quizData) error(404, 'Quiz not found');

	// Admins can preview a quiz regardless of status/schedule via ?preview=1.
	const preview = url.searchParams.get('preview') === '1' && Boolean(await verifySession(cookies));

	const availability = preview
		? ({ available: true } as const)
		: await checkQuizAvailability(quizData);
	const passwordRequired = !preview && Boolean(quizData.password);
	const passwordVerified = passwordRequired ? isPasswordVerified(cookies, quizData.id) : true;

	const viewOnly =
		!availability.available &&
		availability.reason === 'expired' &&
		quizData.isPublic &&
		quizData.isVisibleAfterExpiry;

	let questions: {
		id: string;
		text: string;
		type: string;
		options: { id: string; text: string; isCorrect: boolean }[] | null;
		correctAnswer: string | string[];
		explanation: string | null;
		mediaUrl: string | null;
		codeSnippet: string | null;
		parentId: string | null;
	}[] = [];

	if (viewOnly) {
		const raw = await db.query.question.findMany({
			where: eq(question.quizId, params.id),
			orderBy: [question.orderIndex]
		});
		questions = raw.map((q) => {
			const normalized = normalizeQuestion(q);
			return {
				id: normalized.id,
				text: normalized.text,
				type: normalized.type,
				options: normalized.options
					? (normalized.options as { id: string; text: string; isCorrect: boolean }[])
					: null,
				correctAnswer: normalized.correctAnswer as string | string[],
				explanation: normalized.explanation,
				mediaUrl: normalized.mediaUrl,
				codeSnippet: normalized.codeSnippet,
				parentId: normalized.parentId ?? null
			};
		});
	}

	return {
		quiz: {
			id: quizData.id,
			title: quizData.title,
			description: quizData.description,
			questionCount: quizData.servedCount,
			poolQuestionCount: quizData.questionCount,
			timeLimitSeconds: quizData.timeLimitSeconds,
			maxAttempts: quizData.maxAttempts,
			activateAt: quizData.activateAt,
			expireAt: quizData.expireAt,
			intakeFormSchema: safeParse<IntakeFormField[]>(quizData.intakeFormSchema) ?? []
		},
		availability,
		passwordRequired,
		passwordVerified,
		preview,
		viewOnly,
		questions
	};
};

export const actions: Actions = {
	password: async ({ request, params, cookies }) => {
		const quizData = await db.query.quiz.findFirst({ where: eq(quiz.id, params.id) });
		if (!quizData) error(404, 'Quiz not found');

		const formData = await request.formData();
		const password = String(formData.get('password') ?? '');

		if (!verifyQuizPassword(quizData.password, password)) {
			return fail(400, { passwordError: 'Incorrect password' });
		}

		markPasswordVerified(cookies, quizData.id);
		return { passwordOk: true };
	},

	intake: async ({ request, params, cookies }) => {
		const quizData = await loadQuizMeta(params.id);
		if (!quizData) error(404, 'Quiz not found');

		const formData = await request.formData();
		const preview = formData.get('preview') === '1' && Boolean(await verifySession(cookies));

		if (!preview && quizData.password && !isPasswordVerified(cookies, quizData.id)) {
			return fail(403, { intakeError: 'Password verification required' });
		}

		if (!preview) {
			const availability = await checkQuizAvailability(quizData);
			if (!availability.available) {
				return fail(400, { intakeError: 'This quiz is not currently available' });
			}
		}

		const intakeFormSchema = safeParse<IntakeFormField[]>(quizData.intakeFormSchema) ?? [];
		const intakeFormData: Record<string, unknown> = {};

		for (const field of intakeFormSchema) {
			const value = String(formData.get(field.name) ?? '').trim();
			if (field.required && !value) {
				return fail(400, { intakeError: `${field.name} is required` });
			}
			if (value) intakeFormData[field.name] = value;
		}

		const participantId = getOrCreateParticipantId(cookies);
		const participantKey = resolveParticipantKey(intakeFormSchema, intakeFormData, participantId);

		if (!preview && quizData.maxAttempts != null) {
			const attemptsSoFar = await countAttemptsForParticipant(quizData.id, participantKey);
			if (attemptsSoFar >= quizData.maxAttempts) {
				return fail(400, {
					intakeError: 'You have reached the maximum number of attempts for this quiz'
				});
			}
		}

		const questions = await db.query.question.findMany({
			where: eq(question.quizId, quizData.id),
			orderBy: [question.orderIndex]
		});
		const groups = await db.query.questionGroup.findMany({
			where: eq(questionGroup.quizId, quizData.id),
			orderBy: [asc(questionGroup.orderIndex)]
		});

		const questionOrder = selectQuestionOrder(questions, {
			shuffle: quizData.shuffleQuestions,
			subsetSize: quizData.questionsPerAttempt,
			groups
		});

		const sessionId = crypto.randomUUID();
		saveSessionQuestions(sessionId, questionOrder);

		await createQuizSession(cookies, {
			quizId: quizData.id,
			participantKey,
			intakeFormData,
			sessionId,
			startedAt: Date.now(),
			preview
		});

		redirect(303, `/quiz/${quizData.id}/take`);
	}
};
