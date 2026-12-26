import {
	getQuizById,
	updateQuiz,
	toggleQuizStatus,
	moveQuestion,
	reorderQuestions,
	deleteQuestion,
	createQuestion,
	updateQuestion,
	createQuestionGroup,
	updateQuestionGroup,
	deleteQuestionGroup
} from '#lib/server/quiz-actions.ts';
import { redirect, fail } from '@sveltejs/kit';
import { listLibraryEntries } from '#lib/server/file-actions.ts';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const [quiz, library] = await Promise.all([getQuizById(params.id), listLibraryEntries()]);
	if (!quiz) {
		redirect(302, '/admin/quizzes');
	}

	return { quiz, library };
};

export const actions: Actions = {
	update: async ({ request }) => {
		const result = await updateQuiz(await request.formData());
		if (!result.success) {
			return result;
		}
		return { success: true, message: 'Quiz updated successfully' };
	},
	publish: async ({ request }) => {
		const formData = await request.formData();
		const id = formData.get('id') as string;

		const updateResult = await updateQuiz(formData);
		if (!updateResult.success) {
			return updateResult;
		}

		const toggleFormData = new FormData();
		toggleFormData.append('id', id);
		toggleFormData.append('status', 'active');
		const toggleResult = await toggleQuizStatus(toggleFormData);
		if (!toggleResult.success) {
			return toggleResult;
		}
		return { success: true, message: 'Quiz published successfully' };
	},
	createQuestion: async ({ request }) => {
		const result = await createQuestion(await request.formData());
		if (!result.success) {
			return fail(400, { error: result.error });
		}
		return { success: true, message: 'Question created successfully' };
	},
	updateQuestion: async ({ request }) => {
		const result = await updateQuestion(await request.formData());
		if (!result.success) {
			return fail(400, { error: result.error });
		}
		return { success: true, message: 'Question updated successfully' };
	},
	moveQuestion: async ({ request }) => {
		const formData = await request.formData();
		const questionId = formData.get('questionId') as string;
		const direction = formData.get('direction') as 'up' | 'down';
		const result = await moveQuestion(questionId, direction);
		if (!result.success) {
			return result;
		}
		return { success: true, message: 'Question moved successfully' };
	},
	reorderQuestions: async ({ request }) => {
		const formData = await request.formData();
		const quizId = formData.get('quizId') as string;
		let items: { id: string; groupId: string | null; parentId?: string | null }[];
		try {
			items = JSON.parse(String(formData.get('items') ?? '[]'));
		} catch {
			return fail(400, { error: 'Invalid question order' });
		}
		if (!Array.isArray(items)) {
			return fail(400, { error: 'Invalid question order' });
		}
		const result = await reorderQuestions(quizId, items);
		if (!result.success) {
			return fail(400, { error: result.error });
		}
		return { success: true, message: 'Question order saved' };
	},
	deleteQuestion: async ({ request }) => {
		const formData = await request.formData();
		const id = formData.get('id') as string;
		await deleteQuestion(id);
		return { success: true, message: 'Question deleted successfully' };
	},
	createGroup: async ({ request }) => {
		const result = await createQuestionGroup(await request.formData());
		if (!result.success) {
			return fail(400, { error: result.error });
		}
		return { success: true, message: 'Group created successfully' };
	},
	updateGroup: async ({ request }) => {
		const result = await updateQuestionGroup(await request.formData());
		if (!result.success) {
			return fail(400, { error: result.error });
		}
		return { success: true, message: 'Group updated successfully' };
	},
	deleteGroup: async ({ request }) => {
		const formData = await request.formData();
		const id = formData.get('id') as string;
		await deleteQuestionGroup(id);
		return { success: true, message: 'Group deleted — its questions are now ungrouped' };
	}
};
