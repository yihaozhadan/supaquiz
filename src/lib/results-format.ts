/**
 * Pure helpers for formatting attempt summaries as CSV/JSON.
 * Kept in a shared (non-server) module so they can be imported from
 * client components without pulling in the database.
 */

import {
	finalPercentage,
	finalScore,
	finalTotal,
	type WritingReviewInfo
} from '#lib/writing-review.ts';

export interface AttemptSummary {
	id: string;
	quizId: string;
	participantName: string;
	participantEmail: string;
	intakeFormData: unknown;
	answers: unknown;
	/** Auto-graded score: weighted points when scoring is enabled, else correct count. */
	score: number;
	/** Number of correct auto-graded answers; null for legacy attempts. */
	correctCount?: number | null;
	/** Maximum auto-graded points when scoring is enabled; null otherwise. */
	maxScore?: number | null;
	/** Number of served questions, writing answers included. */
	totalQuestions: number;
	timeTakenSeconds: number;
	submittedAt: Date | string;
	/** Manual-review state of the attempt's writing answers; null when it has none. */
	writing?: WritingReviewInfo | null;
}

function escapeCsv(value: string | number): string {
	const str = String(value);
	if (/[",\n\r]/.test(str)) {
		return `"${str.replace(/"/g, '""')}"`;
	}
	return str;
}

/** Review status label used in exports; 'n/a' when the attempt has no writing answers. */
function reviewStatusLabel(writing: WritingReviewInfo | null): string {
	if (!writing || writing.totalCount === 0) return 'n/a';
	return writing.pendingCount > 0 ? 'pending' : 'graded';
}

/**
 * Convert an array of attempt summaries to a CSV string.
 * Columns: Participant, Email, Score, Total, Percentage, Correct,
 * Writing Score, Writing Max, Review, Time (s), Submitted At.
 *
 * `Score`/`Writing Score` are the auto-graded and manually graded points;
 * the percentage uses both so exports reflect the final standing. `Correct`
 * is the number of fully correct auto-graded answers.
 */
export function attemptsToCsv(attempts: AttemptSummary[]): string {
	const headers = [
		'Participant',
		'Email',
		'Score',
		'Total',
		'Percentage',
		'Correct',
		'Writing Score',
		'Writing Max',
		'Review',
		'Time (s)',
		'Submitted At'
	];

	const rows = attempts.map((a) => {
		const writing = a.writing ?? null;
		const scores = {
			score: a.score,
			maxScore: a.maxScore ?? null,
			totalQuestions: a.totalQuestions,
			writing: writing ?? undefined
		};
		return [
			a.participantName,
			a.participantEmail,
			finalScore(scores),
			finalTotal(scores),
			finalPercentage(scores),
			a.correctCount ?? a.score,
			writing?.score ?? 0,
			writing?.maxScore ?? 0,
			reviewStatusLabel(writing),
			a.timeTakenSeconds,
			new Date(a.submittedAt).toISOString()
		]
			.map(escapeCsv)
			.join(',');
	});

	return [headers.join(','), ...rows].join('\n');
}

export function attemptsToJson(attempts: AttemptSummary[]): string {
	const serializable = attempts.map((a) => ({
		id: a.id,
		quizId: a.quizId,
		participantName: a.participantName,
		participantEmail: a.participantEmail,
		intakeFormData: a.intakeFormData,
		answers: a.answers,
		score: a.score,
		correctCount: a.correctCount ?? null,
		maxScore: a.maxScore ?? null,
		totalQuestions: a.totalQuestions,
		writing: a.writing ?? null,
		timeTakenSeconds: a.timeTakenSeconds,
		submittedAt: new Date(a.submittedAt).toISOString()
	}));
	return JSON.stringify(serializable, null, 2);
}
