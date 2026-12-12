import { expect, test } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { captureProof } from '../src/component/editor/delivery-proof';
import { checkColumn } from '../src/component/editor/column-checks';

// Offline experiment only. Keep this small suggestion set out of production bundles.
const suggestions = [
	{ expression: /工做草稿/, code: 'term', advice: '改为“工作草稿”。' },
	{
		expression: /草稿保存后.*文章.*自动更新/,
		code: 'scope',
		advice: '改为“保存草稿不会改动来源文章”。',
	},
	{
		expression: /本机快照.*另一台电脑自动恢复/,
		code: 'scope',
		advice: '换设备时，请使用服务器草稿或完整文档包。',
	},
	{
		expression: /复制正文.*自动上传到公众号/,
		code: 'scope',
		advice: '请按占位顺序重新添加图片。',
	},
	{ expression: /绝对不会丢失/, code: 'promise', advice: '说明备份时间窗口，避免绝对承诺。' },
];
const corpus = JSON.parse(
	readFileSync(join(__dirname, 'fixtures/editorial-review.json'), 'utf8'),
) as { text: string; problem: string; decision: string }[];
const proofs = corpus.map((row) => {
	return captureProof({
		title: '编辑周刊第 8 期',
		author: '编辑部',
		summary: '本期使用提示',
		content: `<p>${row.text}</p><p>编辑部</p>`,
	});
});
function inspect(index: number, assisted: boolean) {
	const proof = proofs[index]!;
	const notes = checkColumn(proof, '编辑部').map((issue) => {
		return { code: 'pending', advice: issue.message };
	});
	if (assisted) {
		for (const item of suggestions) {
			if (item.expression.test(proof.body.text)) {
				notes.push({ code: item.code, advice: item.advice });
			}
		}
	}
	return notes;
}
function review(assisted: boolean) {
	let hits = 0,
		falseAlarms = 0,
		misses = 0;
	const rows = corpus.map((row, i) => {
		const notes = inspect(i, assisted);
		const hit = notes.some((note) => {
			return note.code === row.problem;
		});
		if (hit) {
			hits++;
		} else if (row.problem !== 'none') {
			misses++;
		}
		falseAlarms += notes.filter((note) => {
			return note.code !== row.problem;
		}).length;
		return notes.map((note) => {
			return note.advice;
		});
	});
	return {
		hits,
		falseAlarms,
		misses,
		rows,
	};
}
test('X03 compares local suggestions with the real column checks on a labeled offline corpus', () => {
	const baseline = review(false),
		extra = review(true);
	expect(baseline).toMatchObject({ hits: 2, falseAlarms: 1, misses: 6 });
	expect(extra).toMatchObject({ hits: 7, falseAlarms: 2, misses: 1 });
	expect(extra.rows[9]).toEqual([]);
	expect(extra.rows[7]).toHaveLength(1);
	const measurements: number[][] = [[], []];
	for (let round = 0; round < 25; round++) {
		for (const assisted of round % 2 ? [true, false] : [false, true]) {
			const start = performance.now();
			for (let n = 0; n < 500; n++) {
				review(assisted);
			}
			measurements[Number(assisted)]!.push((performance.now() - start) / 500);
		}
	}
	const timing = measurements.map((list) => {
		list.sort((a, b) => {
			return a - b;
		});
		return { medianMs: list[12], p95Ms: list[23] };
	});
	console.log('X03', JSON.stringify({ baseline, extra, timing }));
	expect(
		corpus.every((row) => {
			return row.decision.length > 0;
		}),
	).toBe(true);
});
