import { integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const admin = sqliteTable('admin', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	username: text('username').notNull().unique(),
	passwordHash: text('password_hash').notNull(),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

export const quiz = sqliteTable('quiz', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	title: text('title').notNull(),
	description: text('description').notNull(),
	password: text('password'),
	timeLimitSeconds: integer('time_limit_seconds'),
	shuffleQuestions: integer('shuffle_questions', { mode: 'boolean' }).notNull().default(false),
	questionsPerAttempt: integer('questions_per_attempt'),
	maxAttempts: integer('max_attempts').default(1),
	maxParticipants: integer('max_participants'),
	allowBackNavigation: integer('allow_back_navigation', { mode: 'boolean' })
		.notNull()
		.default(true),
	questionDisplayMode: text('question_display_mode', {
		enum: ['one_at_a_time', 'all_on_one_page']
	})
		.notNull()
		.default('one_at_a_time'),
	revealAnswersAfter: text('reveal_answers_after', {
		enum: ['immediate', 'never']
	})
		.notNull()
		.default('immediate'),
	/** When true, questions are scored by their point values instead of a raw correct count. */
	scoringEnabled: integer('scoring_enabled', { mode: 'boolean' }).notNull().default(false),
	intakeFormSchema: text('intake_form_schema', { mode: 'json' }).notNull(),
	status: text('status', { enum: ['draft', 'scheduled', 'active', 'expired', 'archived'] })
		.notNull()
		.default('draft'),
	isPublic: integer('is_public', { mode: 'boolean' }).notNull().default(true),
	isVisibleAfterExpiry: integer('is_visible_after_expiry', { mode: 'boolean' })
		.notNull()
		.default(true),
	activateAt: integer('activate_at', { mode: 'timestamp' }),
	expireAt: integer('expire_at', { mode: 'timestamp' }),
	createdAt: integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date()),
	updatedAt: integer('updated_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});

export const questionGroup = sqliteTable('question_group', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	quizId: text('quiz_id')
		.notNull()
		.references(() => quiz.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	/** Random questions sampled from this group per attempt. Null = serve all. */
	pickCount: integer('pick_count'),
	/** Optional description shown with the group's questions on the take page. */
	description: text('description'),
	/** Keep the description pinned at the top while scrolling the group's questions. */
	pinDescription: integer('pin_description', { mode: 'boolean' }).notNull().default(false),
	orderIndex: integer('order_index').notNull().default(0)
});

export const question = sqliteTable('question', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	quizId: text('quiz_id')
		.notNull()
		.references(() => quiz.id, { onDelete: 'cascade' }),
	/** Null = ungrouped question, always served. */
	groupId: text('group_id').references(() => questionGroup.id, { onDelete: 'set null' }),
	/**
	 * For sub-questions of a composite: id of the parent `composite` question
	 * that carries the shared context (passage/media). Null for standalone
	 * questions and for composite parents themselves. Foreign keys are not
	 * enforced at runtime, so deletes must clean up children explicitly.
	 */
	parentId: text('parent_id'),
	type: text('type', {
		enum: ['mcq_single', 'mcq_multi', 'true_false', 'writing', 'ordering', 'composite']
	}).notNull(),
	text: text('text').notNull(),
	mediaUrl: text('media_url'),
	options: text('options', { mode: 'json' }),
	correctAnswer: text('correct_answer', { mode: 'json' }).notNull(),
	explanation: text('explanation'),
	codeSnippet: text('code_snippet'),
	/** Points awarded when an auto-graded answer is correct (all-or-nothing). */
	score: integer('score').notNull().default(1),
	/** Maximum points a reviewer can assign to a response. Writing questions only. */
	maxScore: integer('max_score'),
	orderIndex: integer('order_index').notNull()
});

/**
 * Manual grading state for writing (essay) answers, which cannot be
 * auto-graded. One row per writing answer per attempt; a reviewer moves the
 * row from `pending_review` to `graded` with a score and optional feedback.
 */
export const answerReview = sqliteTable(
	'answer_review',
	{
		id: text('id')
			.primaryKey()
			.$defaultFn(() => crypto.randomUUID()),
		attemptId: text('attempt_id')
			.notNull()
			.references(() => attempt.id, { onDelete: 'cascade' }),
		questionId: text('question_id').notNull(),
		status: text('status', { enum: ['pending_review', 'graded'] })
			.notNull()
			.default('pending_review'),
		/** Manually assigned score (0..question.maxScore); null while pending. */
		score: real('score'),
		/** Optional reviewer feedback shown to the participant. */
		feedback: text('feedback'),
		gradedAt: integer('graded_at', { mode: 'timestamp' }),
		createdAt: integer('created_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(table) => [
		uniqueIndex('answer_review_attempt_question_unique').on(table.attemptId, table.questionId)
	]
);

export const attempt = sqliteTable('attempt', {
	id: text('id')
		.primaryKey()
		.$defaultFn(() => crypto.randomUUID()),
	quizId: text('quiz_id')
		.notNull()
		.references(() => quiz.id, { onDelete: 'cascade' }),
	participantKey: text('participant_key').notNull(),
	intakeFormData: text('intake_form_data', { mode: 'json' }).notNull(),
	/** The question ids served in this attempt, in the order they were shown. Null for legacy attempts = all quiz questions. */
	questionIds: text('question_ids', { mode: 'json' }).$type<string[]>(),
	answers: text('answers', { mode: 'json' }).notNull(),
	/**
	 * Auto-graded score: weighted points earned when the quiz has scoring
	 * enabled, otherwise the number of correct answers. Writing points are
	 * added on read from review rows.
	 */
	score: integer('score').notNull(),
	/** Number of correct auto-graded answers (null for legacy attempts = use score). */
	correctCount: integer('correct_count'),
	/**
	 * Maximum auto-graded points available for weighted-scoring attempts;
	 * null when scoring is disabled (then each auto question is worth 1 point).
	 */
	maxScore: integer('max_score'),
	totalQuestions: integer('total_questions').notNull(),
	timeTakenSeconds: integer('time_taken_seconds').notNull(),
	submittedAt: integer('submitted_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date())
});
