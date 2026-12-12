const { concurrentRequests } = require('./helpers/concurrent-requests.cjs');
const assert = require('node:assert/strict');
const {
	describe,
	before,
	after,
	afterEach,
	it,
} = require('mocha');
const files = require('node:fs/promises');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const mm = require('egg-mock');
const { draftInput } = require('../dist/app/lib/draft-fields');
const { articleInput } = require('../dist/app/lib/article-fields');

const input = {
	formatVersion: 1,
	type: 'article-draft',
	name: '',
	title: '草稿预览',
	summary: '',
	author: '作者',
	previewDate: '2026-10-11',
	content: '<h2 style="color:red">草稿标题</h2><p>正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	sourceArticleId: null,
	sourceArticleRevision: null,
};
function toArticle(document, name = '来源文章') {
	const { sourceArticleId, sourceArticleRevision, ...fields } = document;
	assert.ok(sourceArticleId === null || typeof sourceArticleId === 'string');
	assert.ok(sourceArticleRevision === null || Number.isInteger(sourceArticleRevision));
	return { ...fields, type: 'article', name };
}

describe('server working draft API', () => {
	let directory;
	let app;
	let originalDirectory;
	async function start() {
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	}
	async function write(method, path, body, expected) {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		const request = app.httpRequest();
		const pending = request[method](path)
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token)
			.set('Accept', 'application/json')
			.send(body);
		return expected === undefined ? pending : pending.expect(expected);
	}
	before(async () => {
		originalDirectory = process.env.DATA_DIR;
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-draft-api-'));
		process.env.DATA_DIR = directory;
		await start();
	});
	afterEach(() => {
		mm.restore();
	});
	after(async () => {
		try {
			await app.close();
			assert.equal(app.server?.listening ?? false, false);
		} finally {
			if (originalDirectory === undefined) {
				delete process.env.DATA_DIR;
			} else {
				process.env.DATA_DIR = originalDirectory;
			}
			await files.rm(directory, { recursive: true, force: true });
		}
	});
	it('persists unnamed independent snapshots, updates the same ID and reads them after restart', async () => {
		const ctx = app.mockContext({}, { mockCtxStorage: false, reuseCtxStorage: false });
		assert.equal(ctx.business.draft.ctx, ctx);
		assert.equal(ctx.business.draft.service.draft, ctx.service.draft);
		const saved = (await write('post', '/api/drafts', input, 201)).body.data;
		assert.equal(saved.name, '');
		assert.equal(saved.type, 'article-draft');
		assert.equal(saved.sourceArticleId, null);
		const updated = (
			await write(
				'put',
				`/api/drafts/${saved.id}`,
				{
					...draftInput(saved),
					content: '<p style="color:#e47198">可恢复的草稿</p>',
					revision: 1,
				},
				200,
			)
		).body.data;
		assert.equal(updated.revision, 2);
		assert.equal(updated.id, saved.id);
		assert.equal(updated.createdAt, saved.createdAt);
		assert.deepEqual(
			JSON.parse(
				await files.readFile(join(directory, 'drafts', saved.id, 'draft.json'), 'utf8'),
			),
			updated,
		);
		await app.close();
		await start();
		const read = await app.httpRequest().get(`/api/drafts/${saved.id}`).expect(200);
		assert.deepEqual(read.body.data, updated);
		assert.equal(read.headers['cache-control'], 'no-store');
		assert.deepEqual(
			(await app.httpRequest().get('/api/articles').expect(200)).body.data.articles,
			[],
		);
	});
	it('returns associated active draft metadata on article reads and serializes simultaneous first saves', async () => {
		const article = (await write('post', '/api/articles', toArticle(input, '单草稿验收'), 201))
			.body.data;
		const path = `/api/articles/${article.id}`;
		assert.deepEqual((await app.httpRequest().get(path).expect(200)).body.draftState, {
			status: 'available',
			drafts: [],
			issues: [],
		});
		const linked = {
			...input,
			sourceArticleId: article.id,
			sourceArticleRevision: article.revision,
		};
		const results = await concurrentRequests(app, () => {
			return [write('post', '/api/drafts', linked), write('post', '/api/drafts', linked)];
		});
		assert.deepEqual(
			results
				.map((result) => {
					return result.status;
				})
				.sort(),
			[201, 409],
		);
		assert.equal(
			results.find((result) => {
				return result.status === 409;
			}).body.error.code,
			'DRAFT_EXISTS',
		);
		const state = (await app.httpRequest().get(path).expect(200)).body.draftState;
		assert.equal(state.drafts.length, 1);
		assert.equal(state.drafts[0].sourceArticleId, article.id);
		assert.equal('content' in state.drafts[0], false);
		assert.deepEqual((await app.httpRequest().get(`${path}/drafts`).expect(200)).body.data, {
			drafts: state.drafts,
			issues: state.issues,
		});
		const persisted = JSON.parse(
			await files.readFile(join(directory, 'articles', article.id, 'article.json'), 'utf8'),
		);
		assert.equal('draftState' in persisted, false);
		await write('delete', `/api/drafts/${state.drafts[0].id}`, { revision: 1 }, 200);
		assert.equal(
			(await app.httpRequest().get(path).expect(200)).body.draftState.drafts.length,
			0,
		);
	});
	it('an unreadable draft directory keeps the article readable and marks only the association as unavailable', async () => {
		const article = (
			await write('post', '/api/articles', toArticle(input, '草稿目录故障'), 201)
		).body.data;
		const path = `/api/articles/${article.id}`;
		const { ApiError } = require('../dist/app/lib/api-error');
		app.mockService('draft', 'forArticle', async () => {
			throw new ApiError(
				503,
				'STORAGE_ERROR',
				'草稿读写失败，请检查服务器数据目录权限和磁盘空间后重试。',
			);
		});
		const read = await app.httpRequest().get(path).expect(200);
		assert.equal(read.body.data.id, article.id);
		assert.equal(read.body.data.content, article.content);
		assert.equal(read.body.draftState.status, 'unavailable');
		assert.match(read.body.draftState.message, /草稿状态暂时无法读取/);
		assert.equal('drafts' in read.body.draftState, false);
		const preview = await app.httpRequest().get('/api/articles').expect(200);
		assert.equal(
			preview.body.data.articles.some((item) => {
				return item.id === article.id;
			}),
			true,
		);
	});
	it('confirmed overwrite reuses the draft ID and checks both revisions before explicitly rebasing its source', async () => {
		const article = (await write('post', '/api/articles', toArticle(input, '覆盖来源'), 201))
			.body.data;
		const draft = (
			await write(
				'post',
				'/api/drafts',
				{ ...input, sourceArticleId: article.id, sourceArticleRevision: 1 },
				201,
			)
		).body.data;
		const updatedArticle = (
			await write(
				'put',
				`/api/articles/${article.id}`,
				{ ...articleInput(article), content: '<p>文章的第二版</p>', revision: 1 },
				200,
			)
		).body.data;
		const path = `/api/drafts/${draft.id}/overwrite`;
		const body = {
			...draftInput(draft),
			content: '<p>确认覆盖的新草稿</p>',
			sourceArticleRevision: updatedArticle.revision,
			revision: draft.revision,
		};
		await app.httpRequest().put(path).send(body).expect(403);
		const updated = (await write('put', path, body, 200)).body.data;
		assert.equal(updated.id, draft.id);
		assert.equal(updated.createdAt, draft.createdAt);
		assert.equal(updated.revision, 2);
		assert.equal(updated.sourceArticleRevision, 2);
		assert.deepEqual(
			(await app.httpRequest().get(`/api/articles/${article.id}`).expect(200)).body.data,
			updatedArticle,
		);
		const bytes = await files.readFile(
			join(directory, 'drafts', draft.id, 'draft.json'),
			'utf8',
		);
		await write('put', path, body, 409);
		await write('put', path, { ...body, revision: 2, sourceArticleRevision: 1 }, 409);
		assert.equal(
			await files.readFile(join(directory, 'drafts', draft.id, 'draft.json'), 'utf8'),
			bytes,
		);
		assert.equal(
			(await app.httpRequest().get(`/api/articles/${article.id}/drafts`)).body.data.drafts
				.length,
			1,
		);
	});
	it('binds an unlinked retained draft once, rejects another article and preserves legacy copies', async () => {
		const article = (
			await write('post', '/api/articles', toArticle(input, '未关联草稿来源'), 201)
		).body.data;
		const draft = (await write('post', '/api/drafts', input, 201)).body.data;
		const body = {
			...draftInput(draft),
			sourceArticleId: article.id,
			sourceArticleRevision: 1,
			revision: 1,
		};
		const bound = (await write('put', `/api/drafts/${draft.id}/overwrite`, body, 200)).body
			.data;
		await write(
			'post',
			'/api/drafts',
			{ ...input, sourceArticleId: article.id, sourceArticleRevision: 1 },
			409,
		);
		const other = (await write('post', '/api/articles', toArticle(input, '另一篇文章'), 201))
			.body.data;
		await write(
			'put',
			`/api/drafts/${draft.id}/overwrite`,
			{ ...body, sourceArticleId: other.id, revision: 2 },
			409,
		);
		const legacy = {
			...bound,
			id: '00000000-0000-4000-8000-000000000098',
			updatedAt: '2026-10-10T00:00:00.000Z',
			revision: 1,
		};
		const legacyPath = join(directory, 'drafts', legacy.id, 'draft.json');
		await files.mkdir(join(directory, 'drafts', legacy.id));
		const bytes = JSON.stringify(legacy);
		await files.writeFile(legacyPath, bytes);
		const state = (
			await app.httpRequest().get(`/api/articles/${article.id}/drafts`).expect(200)
		).body.data;
		assert.equal(state.drafts[0].id, draft.id);
		assert.equal(state.drafts.length, 2);
		await write('put', `/api/drafts/${legacy.id}/overwrite`, { ...body, revision: 1 }, 409);
		const protectedCopy = await write(
			'put',
			`/api/drafts/${legacy.id}`,
			{ ...draftInput(legacy), content: '<p>不得覆盖副本</p>', revision: 1 },
			409,
		);
		assert.equal(protectedCopy.body.error.code, 'DRAFT_RETAINED');
		assert.equal(await files.readFile(legacyPath, 'utf8'), bytes);
	});
	it('keeps the source revision fixed and protects changed, deleted and missing articles when saving draft content back', async () => {
		const article = (await write('post', '/api/articles', toArticle(input), 201)).body.data;
		const sourcePath = join(directory, 'articles', article.id, 'article.json');
		const before = await files.readFile(sourcePath, 'utf8');
		const draft = (
			await write(
				'post',
				'/api/drafts',
				{
					...input,
					sourceArticleId: article.id,
					sourceArticleRevision: article.revision,
					content: '<p>独立工作副本</p>',
				},
				201,
			)
		).body.data;
		const updated = (
			await write(
				'put',
				`/api/drafts/${draft.id}`,
				{ ...draftInput(draft), content: '<p>草稿自己的第二次修改</p>', revision: 1 },
				200,
			)
		).body.data;
		assert.equal(await files.readFile(sourcePath, 'utf8'), before);
		await write(
			'put',
			`/api/drafts/${draft.id}`,
			{ ...draftInput(updated), sourceArticleRevision: 2, revision: 2 },
			409,
		);
		const newest = (
			await write(
				'put',
				`/api/articles/${article.id}`,
				{ ...articleInput(article), content: '<p>其他窗口的新文章</p>', revision: 1 },
				200,
			)
		).body.data;
		await write(
			'put',
			`/api/articles/${article.id}`,
			{ ...toArticle(draftInput(updated)), revision: updated.sourceArticleRevision },
			409,
		);
		const deleted = (
			await write('delete', `/api/articles/${article.id}`, { revision: newest.revision }, 200)
		).body.data;
		await write(
			'put',
			`/api/articles/${article.id}`,
			{ ...toArticle(draftInput(updated)), revision: deleted.revision },
			410,
		);
		await files.rename(
			join(directory, 'articles', article.id),
			join(directory, 'missing-source-fixture'),
		);
		assert.equal(
			(await app.httpRequest().get(`/api/drafts/${draft.id}`).expect(200)).body.data.content,
			updated.content,
		);
		await write(
			'put',
			`/api/articles/${article.id}`,
			{ ...toArticle(draftInput(updated)), revision: updated.sourceArticleRevision },
			404,
		);
		const continued = (
			await write(
				'put',
				`/api/drafts/${draft.id}`,
				{
					...draftInput(updated),
					content: '<p>来源消失后仍可继续保存</p>',
					revision: updated.revision,
				},
				200,
			)
		).body.data;
		assert.equal(continued.sourceArticleRevision, article.revision);
		const newArticle = (
			await write(
				'post',
				'/api/articles',
				toArticle(draftInput(continued), '从草稿另存的新文章'),
				201,
			)
		).body.data;
		assert.notEqual(newArticle.id, article.id);
		assert.equal(
			(await app.httpRequest().get(`/api/drafts/${draft.id}`)).body.data.revision,
			continued.revision,
		);
	});
	it('strictly validates source pairs, document fields, revisions, query flags and CSRF', async () => {
		await app.httpRequest().post('/api/drafts').send(input).expect(403);
		for (const patch of [
			{ type: 'article' },
			{ name: 'x'.repeat(121) },
			{ formatVersion: 2 },
			{ sourceArticleId: '00000000-0000-4000-8000-000000000001' },
			{ sourceArticleRevision: 1 },
			{ sourceArticleId: '../invalid', sourceArticleRevision: 1 },
			{ id: 'from-client' },
			{ revision: 1 },
			{ deletedAt: null },
			{ resources: [{ id: 'unavailable' }] },
		]) {
			await write('post', '/api/drafts', { ...input, ...patch }, 400);
		}
		const saved = (await write('post', '/api/drafts', input, 201)).body.data;
		const path = `/api/drafts/${saved.id}`;
		for (const [method, suffix, body] of [
			['put', '', { ...input, revision: 1 }],
			['delete', '', { revision: 1 }],
			['post', '/restore', { revision: 1 }],
		]) {
			const request = app.httpRequest();
			await request[method](path + suffix)
				.send(body)
				.expect(403);
		}
		await write('put', path, { ...input, revision: 0 }, 400);
		await write('delete', path, { revision: 1, sourceArticleId: null }, 400);
		for (const query of ['?deleted=1', '?deleted=true&deleted=false', '?unknown=true']) {
			await app
				.httpRequest()
				.get('/api/drafts' + query)
				.expect(400);
			await app
				.httpRequest()
				.get(path + query)
				.expect(400);
		}
		await app.httpRequest().get('/api/drafts/invalid-id').expect(400);
		await app.httpRequest().get('/api/drafts/00000000-0000-4000-8000-000000000099').expect(404);
	});
	it('rejects stale updates and soft-deletes/restores a draft without changing its source or cleaning images', async () => {
		const article = (await write('post', '/api/articles', toArticle(input), 201)).body.data;
		const sourcePath = join(directory, 'articles', article.id, 'article.json');
		const before = await files.readFile(sourcePath, 'utf8');
		await files.mkdir(join(directory, 'images'), { recursive: true });
		const image = join(directory, 'images', 'pool-fixture.png');
		await files.writeFile(image, 'shared pool');
		const saved = (
			await write(
				'post',
				'/api/drafts',
				{ ...input, sourceArticleId: article.id, sourceArticleRevision: article.revision },
				201,
			)
		).body.data;
		const path = `/api/drafts/${saved.id}`;
		const updated = (
			await write('put', path, { ...draftInput(saved), name: '草稿新版', revision: 1 }, 200)
		).body.data;
		await write('put', path, { ...draftInput(saved), name: '旧草稿覆盖', revision: 1 }, 409);
		const deleted = (await write('delete', path, { revision: updated.revision }, 200)).body
			.data;
		await app.httpRequest().get(path).expect(410);
		await write('put', path, { ...draftInput(updated), revision: deleted.revision }, 410);
		const snapshot = (
			await app
				.httpRequest()
				.get(path + '?deleted=true')
				.expect(200)
		).body.data;
		assert.equal(snapshot.name, updated.name);
		assert.deepEqual(
			(await write('delete', path, { revision: deleted.revision }, 200)).body.data,
			deleted,
		);
		const trash = (await app.httpRequest().get('/api/drafts?deleted=true').expect(200)).body
			.data;
		assert.ok(
			trash.drafts.some((record) => {
				return record.id === saved.id && !('content' in record);
			}),
		);
		const restored = (
			await write('post', path + '/restore', { revision: deleted.revision }, 200)
		).body.data;
		assert.equal(restored.deletedAt, null);
		assert.equal(restored.revision, 4);
		assert.equal(await files.readFile(sourcePath, 'utf8'), before);
		assert.equal(await files.readFile(image, 'utf8'), 'shared pool');
	});
	it('cleans HTML but leaves current and previous drafts intact when local images cannot be persisted', async () => {
		const saved = (
			await write(
				'post',
				'/api/drafts',
				{ ...input, content: '<p onclick="bad()">可读文字</p><script>bad()</script>' },
				201,
			)
		).body.data;
		assert.ok(saved.content.includes('可读文字'));
		assert.ok(!/onclick|<script/.test(saved.content));
		const path = join(directory, 'drafts', saved.id, 'draft.json');
		const before = await files.readFile(path, 'utf8');
		for (const source of [
			'blob:https://example.com/image',
			'data:image/png;base64,AAAA',
			'file:///private/image.png',
			'/api/images/unavailable',
		]) {
			const result = await write(
				'put',
				`/api/drafts/${saved.id}`,
				{
					...draftInput(saved),
					content: `<p>含图草稿<img src="${source}"></p>`,
					revision: 1,
				},
				422,
			);
			assert.equal(result.body.error.code, 'IMAGE_NOT_PERSISTED');
			assert.equal(await files.readFile(path, 'utf8'), before);
		}
	});
	it('reports individual broken records and storage failures without exposing paths or losing healthy snapshots', async () => {
		const healthy = (await write('post', '/api/drafts', input, 201)).body.data;
		const brokenId = '00000000-0000-4000-8000-000000000001';
		await files.mkdir(join(directory, 'drafts', brokenId));
		await files.writeFile(join(directory, 'drafts', brokenId, 'draft.json'), '{broken');
		const result = (await app.httpRequest().get('/api/drafts').expect(200)).body.data;
		assert.ok(
			result.drafts.some((record) => {
				return record.id === healthy.id;
			}),
		);
		assert.ok(
			result.issues.some((issue) => {
				return issue.id === brokenId && issue.code === 'INVALID_DOCUMENT';
			}),
		);
		const original = app.config.storage.directory;
		try {
			app.config.storage.directory = join(directory, 'drafts', brokenId, 'draft.json');
			const failure = await write('post', '/api/drafts', input, 503);
			assert.equal(failure.body.error.code, 'STORAGE_ERROR');
			assert.equal(JSON.stringify(failure.body).includes(directory), false);
		} finally {
			app.config.storage.directory = original;
		}
		assert.equal(
			(await app.httpRequest().get(`/api/drafts/${healthy.id}`)).body.data.content,
			healthy.content,
		);
		assert.equal(
			await files.readFile(join(directory, 'drafts', brokenId, 'draft.json'), 'utf8'),
			'{broken',
		);
	});
});
