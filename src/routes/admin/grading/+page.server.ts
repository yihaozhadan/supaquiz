import { fail } from '@sveltejs/kit';
import {
	getGradingQueue,
	getPendingGradingCount,
	gradeWritingAnswer,
	type GradingQueueFilter
} from '#lib/server/grading-actions.ts';
import type { PageServerLoad, Actions } from './$types';

function parseFilter(value: string | null): GradingQueueFilter {
	if (value === 'graded' || value === 'all') return value;
	return 'pending';
}

export const load: PageServerLoad = async ({ url }) => {
	const filter = parseFilter(url.searchParams.get('filter'));
	const [queue, pendingCount] = await Promise.all([
		getGradingQueue(filter),
		getPendingGradingCount()
	]);

	return { queue, pendingCount, filter };
};

export const actions: Actions = {
	grade: async ({ request }) => {
		const formData = await request.formData();
		const result = await gradeWritingAnswer({
			id: formData.get('id'),
			score: formData.get('score'),
			feedback: formData.get('feedback') ?? undefined
		});
		if (!result.success) {
			return fail(400, { error: result.error });
		}
		return { success: 'Answer graded' };
	}
};
