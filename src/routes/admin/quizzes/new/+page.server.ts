import { createQuiz } from '#lib/server/quiz-actions.ts';
import { redirect } from '@sveltejs/kit';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	return {};
};

export const actions: Actions = {
	default: async ({ request }) => {
		const result = await createQuiz(await request.formData());
		if (result.success && result.quiz) {
			redirect(302, `/admin/quizzes/${result.quiz.id}/edit`);
		}
		return result;
	}
};
