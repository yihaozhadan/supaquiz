import { describe, it, expect } from 'vitest';
import {
	buildCompositeBlocks,
	buildQuestionSections,
	selectQuestionOrder,
	servedUnitCount,
	shuffleArray
} from './question-selection';

const pool = Array.from({ length: 10 }, (_, i) => `q${i}`);
const questionPool = pool.map((id) => ({ id }));

describe('shuffleArray', () => {
	it('returns a new array with the same members', () => {
		const result = shuffleArray(pool);
		expect(result).toHaveLength(pool.length);
		expect(new Set(result)).toEqual(new Set(pool));
		expect(result).not.toBe(pool);
	});

	it('does not mutate the input', () => {
		const input = [...pool];
		shuffleArray(input);
		expect(input).toEqual(pool);
	});
});

describe('selectQuestionOrder', () => {
	it('returns all ids in pool order by default', () => {
		expect(selectQuestionOrder(questionPool, { shuffle: false })).toEqual(pool);
	});

	it('serves a random subset of the requested size', () => {
		const result = selectQuestionOrder(questionPool, { shuffle: false, subsetSize: 4 });
		expect(result).toHaveLength(4);
		expect(new Set(result).size).toBe(4);
		for (const id of result) expect(pool).toContain(id);
	});

	it('keeps pool order within the subset when shuffle is off', () => {
		const result = selectQuestionOrder(questionPool, { shuffle: false, subsetSize: 5 });
		const indices = result.map((id) => pool.indexOf(id));
		expect(indices).toEqual([...indices].sort((a, b) => a - b));
	});

	it('serves all questions when subsetSize meets or exceeds the pool', () => {
		expect(selectQuestionOrder(questionPool, { shuffle: false, subsetSize: 10 })).toEqual(pool);
		expect(selectQuestionOrder(questionPool, { shuffle: false, subsetSize: 50 })).toEqual(pool);
	});

	it('ignores non-positive subset sizes', () => {
		expect(selectQuestionOrder(questionPool, { shuffle: false, subsetSize: 0 })).toEqual(pool);
	});

	it('shuffles the subset when shuffle is on', () => {
		const result = selectQuestionOrder(questionPool, { shuffle: true, subsetSize: 4 });
		expect(result).toHaveLength(4);
		expect(new Set(result).size).toBe(4);
		for (const id of result) expect(pool).toContain(id);
	});

	it('produces different subsets across attempts', () => {
		const seen = new Set(
			Array.from({ length: 20 }, () =>
				selectQuestionOrder(questionPool, { shuffle: false, subsetSize: 3 }).join(',')
			)
		);
		expect(seen.size).toBeGreaterThan(1);
	});
});

describe('selectQuestionOrder with groups', () => {
	const grouped = [
		{ id: 'u1' },
		{ id: 'a1', groupId: 'gA' },
		{ id: 'u2' },
		{ id: 'a2', groupId: 'gA' },
		{ id: 'a3', groupId: 'gA' },
		{ id: 'a4', groupId: 'gA' },
		{ id: 'b1', groupId: 'gB' },
		{ id: 'b2', groupId: 'gB' },
		{ id: 'b3', groupId: 'gB' },
		{ id: 'u3' }
	];
	const ungroupedIds = ['u1', 'u2', 'u3'];
	const groupAIds = ['a1', 'a2', 'a3', 'a4'];
	const groupBIds = ['b1', 'b2', 'b3'];

	it('serves all questions when groups have no pick count', () => {
		const result = selectQuestionOrder(grouped, {
			shuffle: false,
			groups: [{ id: 'gA' }, { id: 'gB' }]
		});
		expect(result).toEqual(grouped.map((q) => q.id));
	});

	it('samples pickCount questions from each group and always serves ungrouped', () => {
		const result = selectQuestionOrder(grouped, {
			shuffle: false,
			groups: [
				{ id: 'gA', pickCount: 2 },
				{ id: 'gB', pickCount: 1 }
			]
		});
		expect(result).toHaveLength(3 + 2 + 1);
		expect(ungroupedIds.every((id) => result.includes(id))).toBe(true);
		expect(result.filter((id) => groupAIds.includes(id))).toHaveLength(2);
		expect(result.filter((id) => groupBIds.includes(id))).toHaveLength(1);
	});

	it('serves the whole group when pickCount meets or exceeds group size', () => {
		const result = selectQuestionOrder(grouped, {
			shuffle: false,
			groups: [
				{ id: 'gA', pickCount: 4 },
				{ id: 'gB', pickCount: 99 }
			]
		});
		expect(result).toEqual(grouped.map((q) => q.id));
	});

	it('ignores non-positive pick counts', () => {
		const result = selectQuestionOrder(grouped, {
			shuffle: false,
			groups: [{ id: 'gA', pickCount: 0 }, { id: 'gB' }]
		});
		expect(result).toEqual(grouped.map((q) => q.id));
	});

	it('treats questions referencing unknown groups as ungrouped', () => {
		const questions = [
			{ id: 'x1', groupId: 'ghost' },
			{ id: 'a1', groupId: 'gA' }
		];
		const result = selectQuestionOrder(questions, {
			shuffle: false,
			groups: [{ id: 'gA', pickCount: 1 }]
		});
		expect(result).toContain('x1');
	});

	it('applies the global subset cap to the combined pool after group sampling', () => {
		const result = selectQuestionOrder(grouped, {
			shuffle: false,
			subsetSize: 4,
			groups: [
				{ id: 'gA', pickCount: 2 },
				{ id: 'gB', pickCount: 2 }
			]
		});
		expect(result).toHaveLength(4);
		expect(new Set(result).size).toBe(4);
	});

	it('varies the sampled members across attempts', () => {
		const seen = new Set(
			Array.from({ length: 30 }, () =>
				selectQuestionOrder(grouped, {
					shuffle: false,
					groups: [{ id: 'gA', pickCount: 2 }, { id: 'gB' }]
				}).join(',')
			)
		);
		expect(seen.size).toBeGreaterThan(1);
	});
});

describe('selectQuestionOrder with composites', () => {
	// Composite parent "c1" carries shared context; c1a/c1b are its
	// sub-questions. The parent itself is never served.
	const compositePool = [
		{ id: 'q1' },
		{ id: 'c1', type: 'composite' },
		{ id: 'c1a', parentId: 'c1' },
		{ id: 'c1b', parentId: 'c1' },
		{ id: 'q2' }
	];

	it('serves sub-questions contiguously and never the parent', () => {
		expect(selectQuestionOrder(compositePool, { shuffle: false })).toEqual([
			'q1',
			'c1a',
			'c1b',
			'q2'
		]);
	});

	it('keeps the composite atomic under the global subset cap', () => {
		// 3 units (q1, composite c1, q2); capping at 2 units either includes
		// the whole composite or excludes it entirely.
		const result = selectQuestionOrder(compositePool, { shuffle: false, subsetSize: 2 });
		expect(result.includes('c1a')).toBe(result.includes('c1b'));
		expect(result).not.toContain('c1');
	});

	it('counts a composite as one unit for servedUnitCount', () => {
		expect(servedUnitCount(compositePool, { shuffle: false })).toBe(3);
		expect(servedUnitCount(compositePool, { shuffle: false, subsetSize: 2 })).toBe(2);
	});

	it('treats composites as single units for group sampling', () => {
		const pool = [
			{ id: 'c1', type: 'composite', groupId: 'gA' },
			{ id: 'c1a', parentId: 'c1' },
			{ id: 'c1b', parentId: 'c1' },
			{ id: 'a2', groupId: 'gA' }
		];
		// Group gA has 2 units (composite + a2); pickCount 1 serves exactly one.
		const result = selectQuestionOrder(pool, {
			shuffle: false,
			groups: [{ id: 'gA', pickCount: 1 }]
		});
		const isComposite = result.includes('c1a');
		if (isComposite) {
			expect(result).toEqual(['c1a', 'c1b']);
		} else {
			expect(result).toEqual(['a2']);
		}
	});

	it('drops composite parents that have no sub-questions', () => {
		const pool = [{ id: 'c1', type: 'composite' }, { id: 'q1' }];
		expect(selectQuestionOrder(pool, { shuffle: false })).toEqual(['q1']);
		expect(servedUnitCount(pool, { shuffle: false })).toBe(1);
	});

	it('serves orphaned sub-questions as standalone when the parent is missing', () => {
		const pool = [{ id: 'orphan', parentId: 'ghost' }, { id: 'q1' }];
		expect(selectQuestionOrder(pool, { shuffle: false })).toEqual(['orphan', 'q1']);
	});
});

describe('buildCompositeBlocks', () => {
	it('groups sub-questions under their composite context', () => {
		const questions = [
			{ id: 'q1', parentId: null },
			{ id: 'c1a', parentId: 'c1' },
			{ id: 'c1b', parentId: 'c1' },
			{ id: 'q2', parentId: null }
		];
		const contexts = [{ id: 'c1', text: 'Passage' }];
		const blocks = buildCompositeBlocks(questions, contexts);
		expect(blocks).toHaveLength(3);
		expect(blocks[0]).toMatchObject({ id: 'q1', isComposite: false });
		expect(blocks[1]).toMatchObject({
			id: 'c1',
			isComposite: true,
			context: { id: 'c1', text: 'Passage' }
		});
		expect(blocks[1].questions.map((q) => q.id)).toEqual(['c1a', 'c1b']);
		expect(blocks[2]).toMatchObject({ id: 'q2', isComposite: false });
	});

	it('degrades children to single blocks when the context is missing', () => {
		const questions = [{ id: 'c1a', parentId: 'c1' }];
		const blocks = buildCompositeBlocks(questions, []);
		expect(blocks).toHaveLength(1);
		expect(blocks[0].isComposite).toBe(false);
		expect(blocks[0].questions.map((q) => q.id)).toEqual(['c1a']);
	});
});

describe('buildQuestionSections', () => {
	const groups = [
		{ id: 'gA', name: 'Geography', description: 'Capitals and flags.', pinDescription: true },
		{ id: 'gB', name: 'Science', description: null, pinDescription: false }
	];

	it('returns null when no question belongs to a known group', () => {
		expect(buildQuestionSections([{ id: 'q1', groupId: null }], groups)).toBeNull();
		expect(buildQuestionSections([{ id: 'q1', groupId: 'gone' }], groups)).toBeNull();
		expect(buildQuestionSections([{ id: 'q1' }], [])).toBeNull();
	});

	it('puts ungrouped questions first, then groups in order, numbered in display order', () => {
		const questions = [
			{ id: 'q1', groupId: 'gA' },
			{ id: 'q2', groupId: null },
			{ id: 'q3', groupId: 'gB' },
			{ id: 'q4', groupId: 'gA' },
			{ id: 'q5', groupId: 'gone' }
		];
		const sections = buildQuestionSections(questions, groups);
		expect(sections).not.toBeNull();
		expect(sections!.map((s) => s.group?.id ?? null)).toEqual([null, 'gA', 'gB']);
		// q5 points at an unknown group, so it counts as ungrouped.
		expect(sections![0].questions.map((q) => [q.id, q.number])).toEqual([
			['q2', 1],
			['q5', 2]
		]);
		expect(sections![1].questions.map((q) => [q.id, q.number])).toEqual([
			['q1', 3],
			['q4', 4]
		]);
		expect(sections![2].questions.map((q) => [q.id, q.number])).toEqual([['q3', 5]]);
		expect(sections![1].group).toEqual({
			id: 'gA',
			name: 'Geography',
			description: 'Capitals and flags.',
			pinDescription: true
		});
	});

	it('skips groups without served questions and keeps served order inside a section', () => {
		const sections = buildQuestionSections(
			[
				{ id: 'q1', groupId: 'gB' },
				{ id: 'q2', groupId: 'gB' }
			],
			groups
		);
		expect(sections).toHaveLength(1);
		expect(sections![0].group?.id).toBe('gB');
		expect(sections![0].questions.map((q) => q.id)).toEqual(['q1', 'q2']);
	});

	it('omits the ungrouped section when every served question is grouped', () => {
		const sections = buildQuestionSections([{ id: 'q1', groupId: 'gA' }], groups);
		expect(sections).toHaveLength(1);
		expect(sections![0].group?.id).toBe('gA');
	});
});
