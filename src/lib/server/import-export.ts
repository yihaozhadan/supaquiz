import { db } from './db';
import { quiz, question, questionGroup } from './db/schema';
import { getQuizById } from './quiz-actions';
import { quizExportSchema } from './validations';
import { copyQuestionMedia } from './storage';

export interface QuizExportData {
	version: 1;
	quiz: {
		title: string;
		description: string;
		password: string | null;
		timeLimitSeconds: number | null;
		shuffleQuestions: boolean;
		questionsPerAttempt: number | null;
		maxAttempts: number | null;
		maxParticipants: number | null;
		allowBackNavigation: boolean;
		questionDisplayMode: 'one_at_a_time' | 'all_on_one_page';
		revealAnswersAfter: 'immediate' | 'never';
		/** Whether attempts are scored by per-question points instead of correct count. */
		scoringEnabled: boolean;
		intakeFormSchema: unknown;
		isPublic: boolean;
		isVisibleAfterExpiry: boolean;
	};
	questions: Array<{
		type: string;
		text: string;
		mediaUrl: string | null;
		options: unknown;
		correctAnswer: unknown;
		explanation: string | null;
		codeSnippet: string | null;
		/** Points awarded when an auto-graded answer is correct. */
		score: number;
		/** Maximum points for writing questions; null otherwise. */
		maxScore: number | null;
		orderIndex: number;
		groupName: string | null;
		/**
		 * For sub-questions: index into this `questions` array of the parent
		 * `composite` question. Null for standalone questions and composite
		 * parents themselves.
		 */
		parentIndex: number | null;
	}>;
	/** Question groups, referenced from questions by name. */
	groups?: Array<{
		name: string;
		pickCount: number | null;
		description: string | null;
		pinDescription: boolean;
		orderIndex: number;
	}>;
}

/**
 * Serialize a quiz and its questions to a plain, JSON-friendly export object.
 * Media is referenced by its relative `DATA_DIR` path; the file itself is
 * not bundled (v1). Fields that only make sense for a specific quiz instance
 * (id, status, timestamps, activation window) are intentionally omitted.
 */
export async function exportQuiz(id: string): Promise<QuizExportData | null> {
	const quizData = await getQuizById(id);
	if (!quizData) return null;

	const groupNameById = new Map(quizData.groups.map((g) => [g.id, g.name]));
	const indexById = new Map(quizData.questions.map((q, i) => [q.id, i]));

	return {
		version: 1,
		quiz: {
			title: quizData.title,
			description: quizData.description,
			password: quizData.password,
			timeLimitSeconds: quizData.timeLimitSeconds,
			shuffleQuestions: quizData.shuffleQuestions,
			questionsPerAttempt: quizData.questionsPerAttempt,
			maxAttempts: quizData.maxAttempts,
			maxParticipants: quizData.maxParticipants,
			allowBackNavigation: quizData.allowBackNavigation,
			questionDisplayMode: quizData.questionDisplayMode,
			revealAnswersAfter: quizData.revealAnswersAfter,
			scoringEnabled: quizData.scoringEnabled ?? false,
			intakeFormSchema: quizData.intakeFormSchema,
			isPublic: quizData.isPublic,
			isVisibleAfterExpiry: quizData.isVisibleAfterExpiry
		},
		questions: quizData.questions.map((q) => ({
			type: q.type,
			text: q.text,
			mediaUrl: q.mediaUrl,
			options: q.options,
			correctAnswer: q.correctAnswer,
			explanation: q.explanation,
			codeSnippet: q.codeSnippet,
			score: q.score ?? 1,
			maxScore: q.maxScore ?? null,
			orderIndex: q.orderIndex,
			groupName: q.groupId ? (groupNameById.get(q.groupId) ?? null) : null,
			parentIndex: q.parentId != null ? (indexById.get(q.parentId) ?? null) : null
		})),
		groups: quizData.groups.map((g) => ({
			name: g.name,
			pickCount: g.pickCount,
			description: g.description ?? null,
			pinDescription: g.pinDescription ?? false,
			orderIndex: g.orderIndex
		}))
	};
}

/**
 * Import a quiz from previously-exported JSON. Generates new IDs for the
 * quiz and its questions, copies referenced media files into storage under
 * the new quiz id, and always creates the quiz in `draft` status so it must
 * be reviewed and explicitly activated. If a referenced media file cannot
 * be found on disk, the question is imported without media and a warning
 * is returned.
 */
/**
 * Tolerate exports from older versions in which free-text answers used the
 * retired `fitb` type: map them onto `writing` and drop their (no longer
 * meaningful) correct answer.
 */
function normalizeLegacyQuestionTypes(parsedJson: unknown): unknown {
	if (
		typeof parsedJson !== 'object' ||
		parsedJson === null ||
		!Array.isArray((parsedJson as { questions?: unknown }).questions)
	) {
		return parsedJson;
	}
	const obj = parsedJson as { questions: unknown[] };
	return {
		...obj,
		questions: obj.questions.map((q) => {
			if (typeof q !== 'object' || q === null) return q;
			const record = q as Record<string, unknown>;
			if (record.type !== 'fitb') return q;
			return { ...record, type: 'writing', correctAnswer: '' };
		})
	};
}

export async function importQuiz(jsonText: string) {
	let parsedJson: unknown;
	try {
		parsedJson = JSON.parse(jsonText);
	} catch {
		return { success: false as const, error: 'File is not valid JSON' };
	}

	const parsed = quizExportSchema.safeParse(normalizeLegacyQuestionTypes(parsedJson));
	if (!parsed.success) {
		return { success: false as const, error: 'Invalid quiz export format' };
	}

	const { quiz: quizFields, questions, groups } = parsed.data;

	const newQuiz = await db
		.insert(quiz)
		.values({
			...quizFields,
			status: 'draft'
		})
		.returning();

	const warnings: string[] = [];

	// Recreate groups first so questions can reference them by name.
	const groupIdByName = new Map<string, string>();
	if (groups && groups.length > 0) {
		const newGroupIds = groups.map(() => crypto.randomUUID());
		await db.insert(questionGroup).values(
			groups.map((g, i) => ({
				id: newGroupIds[i],
				quizId: newQuiz[0].id,
				name: g.name,
				pickCount: g.pickCount ?? null,
				description: g.description ?? null,
				pinDescription: g.pinDescription ?? false,
				orderIndex: g.orderIndex
			}))
		);
		groups.forEach((g, i) => groupIdByName.set(g.name, newGroupIds[i]));
	}

	if (questions.length > 0) {
		// Ids are pre-generated so sub-question parentIndex references can be
		// resolved to the new parent ids in a single insert.
		const newQuestionIds = questions.map(() => crypto.randomUUID());
		const questionValues = [];
		for (const [index, q] of questions.entries()) {
			let mediaUrl: string | null = null;
			if (q.mediaUrl) {
				if (/^https?:\/\//i.test(q.mediaUrl)) {
					// Externally hosted media needs no local copy.
					mediaUrl = q.mediaUrl;
				} else {
					mediaUrl = await copyQuestionMedia(q.mediaUrl, newQuiz[0].id);
					if (!mediaUrl) {
						warnings.push(`Media file missing for question: "${q.text.slice(0, 60)}"`);
					}
				}
			}
			if (q.groupName && !groupIdByName.has(q.groupName)) {
				warnings.push(`Unknown group "${q.groupName}" for question: "${q.text.slice(0, 60)}"`);
			}

			// Resolve the composite parent: parentIndex must point at a
			// `composite` question that is not itself a sub-question.
			let parentId: string | null = null;
			if (q.parentIndex != null) {
				const parent = questions[q.parentIndex];
				if (
					parent &&
					parent.type === 'composite' &&
					parent.parentIndex == null &&
					q.type !== 'composite'
				) {
					parentId = newQuestionIds[q.parentIndex];
				} else {
					warnings.push(`Invalid composite parent for question: "${q.text.slice(0, 60)}"`);
				}
			}

			questionValues.push({
				id: newQuestionIds[index],
				quizId: newQuiz[0].id,
				// Composite parents keep their group assignment so the whole
				// composite samples as one unit; sub-questions stay ungrouped.
				groupId:
					parentId != null ? null : q.groupName ? (groupIdByName.get(q.groupName) ?? null) : null,
				parentId,
				type: q.type,
				text: q.text,
				mediaUrl,
				options: q.options ?? null,
				correctAnswer: q.type === 'composite' ? '' : q.correctAnswer,
				explanation: q.explanation ?? null,
				codeSnippet: q.codeSnippet ?? null,
				score: q.score ?? 1,
				maxScore: q.maxScore ?? null,
				orderIndex: q.orderIndex
			});
		}
		await db.insert(question).values(questionValues);
	}

	return { success: true as const, quiz: newQuiz[0], warnings };
}
