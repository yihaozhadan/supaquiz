import { z } from 'zod';
import { MAX_QUESTIONS_PER_QUIZ, MAX_QUESTION_GROUPS_PER_QUIZ } from '#lib/constants.ts';

export const intakeFormFieldSchema = z.object({
	name: z.string().min(1).max(100),
	type: z.enum(['text', 'email', 'number', 'select']),
	required: z.boolean()
});

export const quizCreateSchema = z.object({
	title: z.string().min(1).max(200),
	description: z.string().min(1).max(2000),
	password: z.string().min(0).max(100).optional(),
	timeLimitSeconds: z.number().int().min(0).optional(),
	shuffleQuestions: z.boolean().default(false),
	questionsPerAttempt: z.number().int().min(1).nullable().default(null),
	maxAttempts: z.number().int().min(1).nullable().default(1),
	maxParticipants: z.number().int().min(1).nullable().default(null),
	allowBackNavigation: z.boolean().default(true),
	questionDisplayMode: z.enum(['one_at_a_time', 'all_on_one_page']).default('one_at_a_time'),
	revealAnswersAfter: z.enum(['immediate', 'never']).default('immediate'),
	scoringEnabled: z.boolean().default(false),
	intakeFormSchema: z.array(intakeFormFieldSchema).default([]),
	status: z.enum(['draft', 'scheduled', 'active', 'expired', 'archived']).default('draft'),
	isPublic: z.boolean().default(true),
	isVisibleAfterExpiry: z.boolean().default(true),
	activateAt: z.coerce.date().nullable().optional(),
	expireAt: z.coerce.date().nullable().optional()
});

export const quizUpdateSchema = quizCreateSchema.partial().extend({
	id: z.uuid(),
	// Override the create default so a partial update omitting the flag keeps it unchanged.
	scoringEnabled: z.boolean().optional()
});

export const questionOptionSchema = z.object({
	id: z.uuid().optional(),
	text: z.string().min(1).max(500),
	isCorrect: z.boolean()
});

export const questionGroupCreateSchema = z.object({
	quizId: z.uuid(),
	name: z.string().min(1).max(100),
	/** Random questions sampled from this group per attempt; null = all. */
	pickCount: z.number().int().min(1).nullable().default(null),
	/** Optional description shown with the group's questions on the take page. */
	description: z.string().max(2000).nullable().default(null),
	/** Keep the description pinned at the top while scrolling the group's questions. */
	pinDescription: z.boolean().default(false)
});

export const questionGroupUpdateSchema = z.object({
	id: z.uuid(),
	name: z.string().min(1).max(100),
	pickCount: z.number().int().min(1).nullable().default(null),
	description: z.string().max(2000).nullable().default(null),
	pinDescription: z.boolean().default(false)
});

export const questionCreateSchema = z.object({
	quizId: z.uuid(),
	groupId: z.uuid().nullable().optional(),
	/**
	 * For sub-questions: id of the parent `composite` question. Composite
	 * parents may be grouped as a single unit, but cannot themselves be
	 * sub-questions (enforced in the server actions, which also force
	 * sub-question groupId to null).
	 */
	parentId: z.uuid().nullable().optional(),
	type: z.enum(['mcq_single', 'mcq_multi', 'true_false', 'writing', 'ordering', 'composite']),
	text: z.string().min(1).max(2000),
	mediaUrl: z
		.string()
		.max(500)
		.refine((v) => /^https?:\/\//i.test(v) || v.startsWith('/'), {
			message: 'Media URL must be an absolute path or an http(s) URL'
		})
		.optional(),
	options: z.array(questionOptionSchema).optional(),
	correctAnswer: z.union([
		z.string(), // For true_false; writing stores an empty string
		z.array(z.string()) // For mcq_multi and ordering
	]),
	/** Points awarded when an auto-graded answer is correct (all-or-nothing). */
	score: z.number().int().min(1).max(1000).default(1),
	/** Maximum points a reviewer can assign; only meaningful for writing questions. */
	maxScore: z.number().int().min(1).max(1000).nullable().optional(),
	explanation: z.string().max(2000).optional(),
	codeSnippet: z.string().max(10000).optional(),
	orderIndex: z.number().int().min(0)
});

export const questionUpdateSchema = questionCreateSchema.partial().extend({
	id: z.uuid(),
	// Override the create default so a partial update omitting the score keeps it unchanged.
	score: z.number().int().min(1).max(1000).optional()
});

export const quizStatusToggleSchema = z.object({
	id: z.uuid(),
	status: z.enum(['draft', 'active', 'archived'])
});

/** Reviewer input when grading a writing answer: a score plus optional feedback. */
export const writingGradeSchema = z.object({
	id: z.uuid(),
	score: z.coerce.number().min(0).max(1000),
	feedback: z.string().max(2000).optional()
});

export const quizExportQuestionSchema = z.object({
	type: z.enum(['mcq_single', 'mcq_multi', 'true_false', 'writing', 'ordering', 'composite']),
	text: z.string().min(1).max(2000),
	mediaUrl: z.string().max(500).nullable().optional(),
	options: z.array(questionOptionSchema).nullable().optional(),
	correctAnswer: z.union([z.string(), z.array(z.string())]),
	/**
	 * For sub-questions: index into the exported `questions` array of the
	 * parent `composite` question. Null/absent for standalone questions.
	 */
	parentIndex: z.number().int().min(0).nullable().optional(),
	score: z.number().int().min(1).max(1000).default(1),
	maxScore: z.number().int().min(1).max(1000).nullable().optional(),
	explanation: z.string().max(2000).nullable().optional(),
	codeSnippet: z.string().max(10000).nullable().optional(),
	orderIndex: z.number().int().min(0),
	groupName: z.string().max(100).nullable().optional()
});

export const quizExportGroupSchema = z.object({
	name: z.string().min(1).max(100),
	pickCount: z.number().int().min(1).nullable().optional(),
	description: z.string().max(2000).nullable().optional(),
	pinDescription: z.boolean().default(false),
	orderIndex: z.number().int().min(0).default(0)
});

export const quizExportSchema = z.object({
	version: z.literal(1),
	quiz: z.object({
		title: z.string().min(1).max(200),
		description: z.string().min(1).max(2000),
		password: z.string().nullable().optional(),
		timeLimitSeconds: z.number().int().min(0).nullable().optional(),
		shuffleQuestions: z.boolean().default(false),
		questionsPerAttempt: z.number().int().min(1).nullable().default(null),
		maxAttempts: z.number().int().min(1).nullable().default(1),
		maxParticipants: z.number().int().min(1).nullable().default(null),
		allowBackNavigation: z.boolean().default(true),
		questionDisplayMode: z.enum(['one_at_a_time', 'all_on_one_page']).default('one_at_a_time'),
		revealAnswersAfter: z.enum(['immediate', 'never']).default('immediate'),
		scoringEnabled: z.boolean().default(false),
		intakeFormSchema: z.array(intakeFormFieldSchema).default([]),
		isPublic: z.boolean().default(true),
		isVisibleAfterExpiry: z.boolean().default(true)
	}),
	questions: z.array(quizExportQuestionSchema).max(MAX_QUESTIONS_PER_QUIZ),
	groups: z.array(quizExportGroupSchema).max(MAX_QUESTION_GROUPS_PER_QUIZ).optional()
});
