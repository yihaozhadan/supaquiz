import {
	getQuizzes,
	deleteQuiz,
	duplicateQuiz,
	toggleQuizStatus
} from '#lib/server/quiz-actions.ts';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	const quizzes = await getQuizzes();
	return { quizzes };
};

export const actions: Actions = {
	delete: async ({ request }) => {
		const formData = await request.formData();
		const id = formData.get('id') as string;
		return await deleteQuiz(id);
	},
	duplicate: async ({ request }) => {
		const formData = await request.formData();
		const id = formData.get('id') as string;
		return await duplicateQuiz(id);
	},
	toggleStatus: async ({ request }) => {
		const formData = await request.formData();
		const result = await toggleQuizStatus(formData);
		return result;
	}
};
