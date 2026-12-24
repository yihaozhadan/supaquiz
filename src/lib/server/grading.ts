/**
 * Pure grading logic for quiz questions.
 * Kept free of DB/IO concerns so it can be unit tested in isolation.
 */

export type QuestionType =
	'mcq_single' | 'mcq_multi' | 'true_false' | 'writing' | 'ordering' | 'composite';

/** True when a question is a composite container (shared context, not answerable). */
export function isCompositeType(type: QuestionType | string): boolean {
	return type === 'composite';
}

export interface GradableQuestion {
	id: string;
	type: QuestionType;
	correctAnswer: string | string[];
	/** Points awarded for a correct answer; defaults to 1 when omitted. */
	score?: number;
}

/** True when a question type cannot be auto-graded and needs manual review. */
export function isWritingType(type: QuestionType): boolean {
	return type === 'writing';
}

/**
 * Grade a single answer against a question's correct answer definition.
 * - mcq_single / true_false: correctAnswer is a single option id/value (string).
 * - mcq_multi: correctAnswer is an array of option ids/values; the given answer
 *   must match the same set exactly (all-or-nothing — no partial credit).
 * - ordering: correctAnswer is an array of option ids in the correct sequence;
 *   the given answer must match that sequence exactly (all-or-nothing).
 * - writing: free-text answers are never auto-graded — callers must exclude
 *   writing questions and route them to manual review instead. If one reaches
 *   this function it is reported as incorrect.
 */
export function gradeAnswer(question: GradableQuestion, answer: unknown): boolean {
	switch (question.type) {
		case 'mcq_single':
		case 'true_false': {
			if (typeof answer !== 'string') return false;
			const correct = question.correctAnswer;
			return typeof correct === 'string' && answer === correct;
		}
		case 'mcq_multi': {
			if (!Array.isArray(answer)) return false;
			const correct = Array.isArray(question.correctAnswer) ? question.correctAnswer : [];
			if (answer.length !== correct.length) return false;
			const answerSet = new Set(answer);
			return correct.every((c) => answerSet.has(c));
		}
		case 'ordering': {
			if (!Array.isArray(answer) || !Array.isArray(question.correctAnswer)) return false;
			const correct = question.correctAnswer;
			return answer.length === correct.length && correct.every((c, index) => answer[index] === c);
		}
		default:
			return false;
	}
}

export interface GradeQuizOptions {
	/**
	 * When true, `score` is the sum of points earned using each question's
	 * `score` (default 1). When false/omitted, `score` is the correct count —
	 * preserving the original correct-count behavior.
	 */
	scoringEnabled?: boolean;
}

export interface GradingResult {
	/** Weighted points earned when scoring is enabled; otherwise the correct count. */
	score: number;
	/** Number of correct answers, always tracked alongside the score. */
	correctCount: number;
	/** Maximum points available across the auto-graded questions. */
	maxScore: number;
	totalQuestions: number;
	results: Record<string, boolean>;
}

/**
 * Grade a full set of answers against a quiz's questions.
 * `answers` is keyed by question id; missing answers are graded as incorrect.
 * Writing questions cannot be auto-graded — callers must filter them out with
 * {@link isWritingType} and route those answers to manual review instead.
 */
export function gradeQuiz(
	questions: GradableQuestion[],
	answers: Record<string, unknown>,
	options: GradeQuizOptions = {}
): GradingResult {
	const results: Record<string, boolean> = {};
	let correctCount = 0;
	let points = 0;
	let maxScore = 0;

	for (const question of questions) {
		const pointsPerQuestion = question.score ?? 1;
		maxScore += pointsPerQuestion;
		const isCorrect = gradeAnswer(question, answers[question.id]);
		results[question.id] = isCorrect;
		if (isCorrect) {
			correctCount += 1;
			points += pointsPerQuestion;
		}
	}

	return {
		score: options.scoringEnabled ? points : correctCount,
		correctCount,
		maxScore,
		totalQuestions: questions.length,
		results
	};
}
