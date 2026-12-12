const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { randomUUID } = require('node:crypto');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'waf-scan-'));
fs.chmodSync(root, 0o755);
const write = (namespace, filename, item) => {
	const dir = path.join(root, namespace, item.id);
	fs.mkdirSync(dir, { recursive: true });
	fs.writeFileSync(path.join(dir, filename + '.json'), JSON.stringify(item));
};
const now = '2026-12-12T00:00:00.000Z';
const article = {
	id: randomUUID(),
	name: '本地测量',
	title: '测试',
	author: '',
	summary: '',
	previewDate: null,
	revision: 1,
	resources: [],
	styleVersion: 1,
	formatVersion: 1,
	type: 'article',
	content: '<p>' + '示例段落'.repeat(500) + '</p>',
	createdAt: now,
	updatedAt: now,
	status: 'draft',
	deletedAt: null,
};
write('articles', 'article', article);
async function probe(root, id) {
	const path = require('node:path');
	const assert = require('node:assert/strict');
	const { DraftRepository } = require(path.resolve('backend/dist/app/lib/draft-repository'));
	const { ArticleRepository } = require(path.resolve('backend/dist/app/lib/article-repository'));
	const { persistentArticleContent } = require(
		path.resolve('backend/dist/app/lib/article-content'),
	);
	const cold = [],
		reads = [],
		queries = [];
	for (let i = 0; i < 34; i++) {
		const start = performance.now();
		const doc = await new ArticleRepository(root).read(id);
		const content = persistentArticleContent(doc.content, doc.resources);
		const qstart = performance.now();
		const result = await new DraftRepository(root).forArticle(id);
		const end = performance.now();
		assert.equal(result.drafts.length, 1);
		assert.equal(result.issues.length, 0);
		assert.equal(content, doc.content);
		if (i === 0) {
			cold.push(end - qstart, end - start);
		}
		if (i >= 4) {
			queries.push(end - qstart);
			reads.push(end - start);
		}
	}
	const stats = (rows) => {
		rows.sort((a, b) => {
			return a - b;
		});
		return [(rows[14] + rows[15]) / 2, rows[28]];
	};
	console.log(
		JSON.stringify(
			[...cold, ...stats(queries), ...stats(reads)].map((n) => {
				return +n.toFixed(1);
			}),
		),
	);
}
const image = 'wechat-article-frame:node26';
console.log(
	'草稿数 / 环境 / 轮次 / 首次关联、首次读取、关联中位、关联 P95、读取中位、读取 P95（ms）',
);
try {
	let n = 0;
	for (const size of [24, 120, 480]) {
		for (; n < size; n++) {
			write('drafts', 'draft', {
				...article,
				id: randomUUID(),
				type: 'article-draft',
				sourceArticleId: n === 0 ? article.id : null,
				sourceArticleRevision: n === 0 ? 1 : null,
			});
		}
		for (const kind of ['native', 'mounted']) {
			for (let round = 1; round <= 2; round++) {
				const code = `(${probe.toString()})(${JSON.stringify(kind === 'native' ? root : '/fixtures')},${JSON.stringify(article.id)})`;
				const args =
					kind === 'native'
						? ['-e', code]
						: [
								'run',
								'--rm',
								'--network',
								'none',
								'--mount',
								`type=bind,source=${root},target=/fixtures,readonly`,
								image,
								'node',
								'-e',
								code,
							];
				const result = execFileSync(kind === 'native' ? process.execPath : 'docker', args, {
					encoding: 'utf8',
				});
				console.log(size, kind, round, result.trim());
			}
		}
	}
} finally {
	fs.rmSync(root, { recursive: true, force: true });
}
