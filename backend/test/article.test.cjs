const assert = require('node:assert/strict');
const {
	describe,
	before,
	after,
	afterEach,
	it,
} = require('mocha');
const files = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const mm = require('egg-mock');
const { articleInput } = require('../dist/app/lib/article-document');

const input = {
	formatVersion: 1,
	type: 'article',
	name: '第一篇文章',
	title: '预览标题',
	summary: '摘要',
	author: '测试作者',
	previewDate: '2026-10-10',
	content:
		'<h2 style="color:red">正文标题</h2><p style="margin-bottom:12.5px">正文</p><img src="https://example.com/image.png">',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};

describe('article persistence API', () => {
	let directory;
	let app;
	let originalDirectory;
	async function start() {
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	}
	async function authorization() {
		const response = await app.httpRequest().get('/api/csrf-token').expect(200);
		assert.equal(response.body.success, true);
		return { token: response.body.data.token, cookies: response.headers['set-cookie'] };
	}
	async function write(method, path, body, expected) {
		const auth = await authorization();
		const request = app.httpRequest()[method](path);
		return request
			.set('Cookie', auth.cookies)
			.set('x-csrf-token', auth.token)
			.set('Accept', 'application/json')
			.send(body)
			.expect(expected);
	}
	before(async () => {
		originalDirectory = process.env.DATA_DIR;
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-article-api-'));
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
	it('F06 persists a confirmed revision across restart without publishing or silently recording a newer version', async () => {
		const article = (await write('post', '/api/articles', input, 201)).body.data;
		const path = `/api/articles/${article.id}/deliveries`;
		assert.deepEqual((await app.httpRequest().get(path).expect(200)).body.data.items, []);
		const row = (await write('post', path, { revision: 1, method: 'clipboard' }, 201)).body
			.data;
		assert.deepEqual(row.article, article);
		await write(
			'put',
			`/api/articles/${article.id}`,
			{ ...input, revision: 1, content: '<p>新内容</p>' },
			200,
		);
		await write('post', path, { revision: 1, method: 'clipboard' }, 409);
		await app.close();
		await start();
		const list = (await app.httpRequest().get(path).expect(200)).body.data;
		assert.equal(list.items.length, 1);
		assert.equal(list.items[0].articleRevision, 1);
		const snapshot = (await app.httpRequest().get(`${path}/${row.id}`).expect(200)).body.data;
		assert.deepEqual(snapshot.article, article);
		assert.equal(snapshot.method, 'clipboard');
		const live = (await app.httpRequest().get(`/api/articles/${article.id}`).expect(200)).body
			.data;
		assert.equal(live.revision, 2);
		assert.equal(live.status, 'draft');
	});
	it('creates, updates and reopens metadata and formatted content after an app restart', async () => {
		const created = (await write('post', '/api/articles', input, 201)).body.data;
		assert.equal(created.revision, 1);
		assert.equal(created.type, 'article');
		const updated = (
			await write(
				'put',
				`/api/articles/${created.id}`,
				{ ...input, content: '<p style="color:#e47198">重启后恢复</p>', revision: 1 },
				200,
			)
		).body.data;
		assert.equal(updated.revision, 2);
		assert.equal(updated.createdAt, created.createdAt);
		assert.equal(updated.author, input.author);
		assert.equal(updated.previewDate, input.previewDate);
		assert.deepEqual(
			JSON.parse(
				await files.readFile(
					join(directory, 'articles', created.id, 'article.json'),
					'utf8',
				),
			),
			updated,
		);
		await app.close();
		assert.equal(app.server?.listening ?? false, false);
		await start();
		const read = await app.httpRequest().get(`/api/articles/${created.id}`).expect(200);
		assert.deepEqual(read.body.data, updated);
		assert.equal(read.headers['cache-control'], 'no-store');
	});
	it('keeps real request-scoped CBS injection and rejects conflicting revisions', async () => {
		const ctx = app.mockContext({}, { mockCtxStorage: false, reuseCtxStorage: false });
		assert.equal(ctx.business.article.ctx, ctx);
		assert.equal(ctx.business.article.service.article, ctx.service.article);
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		await write(
			'put',
			`/api/articles/${saved.id}`,
			{ ...input, name: '新版', revision: 1 },
			200,
		);
		const result = await write(
			'put',
			`/api/articles/${saved.id}`,
			{ ...input, name: '旧版覆盖', revision: 1 },
			409,
		);
		assert.equal(result.body.error.code, 'ARTICLE_CONFLICT');
		assert.equal(
			(await app.httpRequest().get(`/api/articles/${saved.id}`)).body.data.name,
			'新版',
		);
	});
	it('validates names, versions, type, resources and server-controlled fields at the API entrance', async () => {
		for (const patch of [
			{ name: ' ' },
			{ formatVersion: 2 },
			{ styleVersion: 2 },
			{ type: 'template' },
			{ id: 'client-specified' },
			{ deletedAt: null },
			{ resources: [{ id: 'fake-image' }] },
		]) {
			const response = await write('post', '/api/articles', { ...input, ...patch }, 400);
			assert.equal(response.body.error.code, 'INVALID_PARAMETER');
		}
	});
	it('requires a real CSRF token and does not disable protection for JSON writes', async () => {
		const response = await app
			.httpRequest()
			.post('/api/articles')
			.set('Accept', 'application/json')
			.send(input)
			.expect(403);
		assert.equal(response.body.success, false);
		assert.equal(response.body.error.code, 'HTTP_403');
	});
	it('removes executable HTML but rejects unsaved images before they can silently disappear', async () => {
		const saved = (
			await write(
				'post',
				'/api/articles',
				{
					...input,
					content:
						'<p onclick="bad()" style="color:red">可读文字</p><script>bad()</script><a href="javascript:bad()">链接文字</a>',
				},
				201,
			)
		).body.data;
		assert.ok(saved.content.includes('可读文字'));
		assert.ok(!/onclick|<script|javascript:/.test(saved.content));
		for (const source of [
			'data:image/png;base64,AAAA',
			'blob:https://example.com/image',
			'file:///private/image.png',
			'/api/images/unavailable',
		]) {
			const response = await write(
				'put',
				`/api/articles/${saved.id}`,
				{
					...articleInput(saved),
					content: `<p>新内容<img src="${source}"></p>`,
					revision: 1,
				},
				422,
			);
			assert.equal(response.body.error.code, 'IMAGE_NOT_PERSISTED');
		}
		assert.equal(
			(await app.httpRequest().get(`/api/articles/${saved.id}`)).body.data.content,
			saved.content,
		);
	});
	it('returns clear results for malformed IDs, missing documents and invalid stored versions', async () => {
		assert.equal(
			(await app.httpRequest().get('/api/articles/not-an-id').expect(400)).body.error.code,
			'INVALID_PARAMETER',
		);
		assert.equal(
			(
				await app
					.httpRequest()
					.get('/api/articles/00000000-0000-4000-8000-000000000000')
					.expect(404)
			).body.error.code,
			'ARTICLE_NOT_FOUND',
		);
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		await files.writeFile(
			join(directory, 'articles', saved.id, 'article.json'),
			JSON.stringify({ ...saved, formatVersion: 99 }),
		);
		assert.equal(
			(await app.httpRequest().get(`/api/articles/${saved.id}`).expect(422)).body.error.code,
			'UNSUPPORTED_DOCUMENT_VERSION',
		);
	});
	it('storage failures return 503 without exposing paths or changing existing document bytes', async () => {
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		const path = join(directory, 'articles', saved.id, 'article.json');
		const before = await files.readFile(path, 'utf8');
		const invalidRoot = join(directory, 'not-a-directory');
		await files.writeFile(invalidRoot, 'storage failure fixture');
		const previous = app.config.storage.directory;
		try {
			app.config.storage.directory = invalidRoot;
			const result = await write('post', '/api/articles', input, 503);
			assert.equal(result.body.error.code, 'STORAGE_ERROR');
			assert.equal(JSON.stringify(result.body).includes(directory), false);
			assert.equal(await files.readFile(path, 'utf8'), before);
		} finally {
			app.config.storage.directory = previous;
		}
	});
	it('lists new, edited and renamed metadata after restart without sending the body', async () => {
		const created = (await write('post', '/api/articles', input, 201)).body.data;
		const updated = (
			await write(
				'put',
				`/api/articles/${created.id}`,
				{ ...articleInput(created), content: '<p>继续创作</p>', revision: 1 },
				200,
			)
		).body.data;
		const renamed = (
			await write(
				'patch',
				`/api/articles/${created.id}/name`,
				{ name: '  列表中的新名称  ', revision: 2 },
				200,
			)
		).body.data;
		assert.equal(renamed.name, '列表中的新名称');
		assert.equal(renamed.revision, 3);
		assert.equal('content' in renamed, false);
		await app.close();
		await start();
		const result = await app.httpRequest().get('/api/articles').expect(200);
		assert.equal(result.headers['cache-control'], 'no-store');
		assert.equal(result.body.data.articles[0].id, created.id);
		assert.equal(result.body.data.articles[0].name, renamed.name);
		assert.equal(
			result.body.data.articles.some((article) => {
				return 'content' in article;
			}),
			false,
		);
		const detail = (await app.httpRequest().get(`/api/articles/${created.id}`).expect(200)).body
			.data;
		assert.equal(detail.content, updated.content);
		assert.equal(detail.title, updated.title);
	});
	it('protects rename with CSRF, strict name/revision validation, conflicts and missing-document errors', async () => {
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		const path = `/api/articles/${saved.id}/name`;
		await app.httpRequest().patch(path).send({ name: '未经校验', revision: 1 }).expect(403);
		for (const body of [
			{ name: ' ', revision: 1 },
			{ name: 'x'.repeat(121), revision: 1 },
			{ name: '名称' },
			{ name: '名称', revision: 0 },
			{ name: '名称', revision: 1, content: '<p>覆盖</p>' },
		]) {
			await write('patch', path, body, 400);
		}
		await write('patch', path, { name: '改名成功', revision: 1 }, 200);
		assert.equal(
			(await write('patch', path, { name: '冲突', revision: 1 }, 409)).body.error.code,
			'ARTICLE_CONFLICT',
		);
		assert.equal(
			(
				await write(
					'patch',
					'/api/articles/00000000-0000-4000-8000-000000000000/name',
					{ name: '已不存在', revision: 1 },
					404,
				)
			).body.error.code,
			'ARTICLE_NOT_FOUND',
		);
		assert.equal(
			(await app.httpRequest().get(`/api/articles/${saved.id}`)).body.data.name,
			'改名成功',
		);
	});
	it('reports individual invalid documents while healthy ones open and reports a whole directory failure', async () => {
		const healthy = (await write('post', '/api/articles', input, 201)).body.data;
		const badId = '00000000-0000-4000-8000-000000000099';
		await files.mkdir(join(directory, 'articles', badId));
		await files.writeFile(join(directory, 'articles', badId, 'article.json'), '{broken');
		const result = (await app.httpRequest().get('/api/articles').expect(200)).body.data;
		assert.ok(
			result.articles.some((article) => {
				return article.id === healthy.id;
			}),
		);
		assert.ok(
			result.issues.some((issue) => {
				return issue.id === badId && issue.code === 'INVALID_DOCUMENT';
			}),
		);
		await app.httpRequest().get(`/api/articles/${healthy.id}`).expect(200);
		const previous = app.config.storage.directory;
		try {
			app.config.storage.directory = join(directory, 'articles', badId, 'article.json');
			const failure = await app.httpRequest().get('/api/articles').expect(503);
			assert.equal(failure.body.success, false);
			assert.equal(JSON.stringify(failure.body).includes(directory), false);
		} finally {
			app.config.storage.directory = previous;
		}
		assert.equal(
			await files.readFile(join(directory, 'articles', badId, 'article.json'), 'utf8'),
			'{broken',
		);
	});
	it('creates isolated server copies and keeps the source unchanged', async () => {
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		const path = `/api/articles/${saved.id}/duplicate`;
		const copy = (await write('post', path, { revision: 1 }, 201)).body.data;
		assert.notEqual(copy.id, saved.id);
		assert.equal(copy.name, saved.name + ' 副本');
		assert.equal(copy.content, saved.content);
		assert.equal(copy.deletedAt, null);
		assert.equal(copy.revision, 1);
		await write(
			'put',
			`/api/articles/${copy.id}`,
			{ ...articleInput(copy), content: '<p>副本修改</p>', revision: 1 },
			200,
		);
		assert.deepEqual(
			(await app.httpRequest().get(`/api/articles/${saved.id}`)).body.data,
			saved,
		);
		await write('post', `/api/articles/${copy.id}/duplicate`, { revision: 1 }, 409);
	});
	it('retains deleted files across restart, supports explicit read-only viewing and restores the same article', async () => {
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		const path = `/api/articles/${saved.id}`;
		const deleted = (await write('delete', path, { revision: 1 }, 200)).body.data;
		assert.equal(deleted.revision, 2);
		assert.ok(deleted.deletedAt);
		assert.deepEqual((await write('delete', path, { revision: 2 }, 200)).body.data, deleted);
		await app.close();
		await start();
		await app.httpRequest().get(path).expect(410);
		const snapshot = (
			await app
				.httpRequest()
				.get(path + '?deleted=true')
				.expect(200)
		).body.data;
		assert.equal(snapshot.content, saved.content);
		const normal = (await app.httpRequest().get('/api/articles').expect(200)).body.data;
		assert.equal(
			normal.articles.some((article) => {
				return article.id === saved.id;
			}),
			false,
		);
		const trash = (await app.httpRequest().get('/api/articles?deleted=true').expect(200)).body
			.data;
		assert.ok(
			trash.articles.some((article) => {
				return (
					article.id === saved.id &&
					article.deletedAt === deleted.deletedAt &&
					!('content' in article)
				);
			}),
		);
		await write('put', path, { ...input, revision: 1 }, 409);
		await write('put', path, { ...input, revision: 2 }, 410);
		await write(
			'put',
			path,
			{
				...input,
				content: '<p><img src="blob:https://example.com/temporary"></p>',
				revision: 1,
			},
			409,
		);
		await write(
			'put',
			path,
			{
				...input,
				content: '<p><img src="blob:https://example.com/temporary"></p>',
				revision: 2,
			},
			410,
		);
		await write('patch', path + '/name', { name: '不可覆盖', revision: 2 }, 410);
		await write('post', path + '/duplicate', { revision: 2 }, 410);
		const restored = (await write('post', path + '/restore', { revision: 2 }, 200)).body.data;
		assert.equal(restored.deletedAt, null);
		assert.equal(restored.revision, 3);
		assert.deepEqual(
			(await write('post', path + '/restore', { revision: 3 }, 200)).body.data,
			restored,
		);
		await write('put', path, { ...input, revision: 1 }, 409);
		assert.equal(
			(await app.httpRequest().get(path).expect(200)).body.data.content,
			saved.content,
		);
		assert.equal(
			JSON.parse(
				await files.readFile(join(directory, 'articles', saved.id, 'article.json'), 'utf8'),
			).deletedAt,
			null,
		);
	});
	it('protects copy, delete and restore with CSRF, strict revision bodies and strict deletion queries', async () => {
		const saved = (await write('post', '/api/articles', input, 201)).body.data;
		for (const [method, suffix] of [
			['post', '/duplicate'],
			['delete', ''],
			['post', '/restore'],
		]) {
			const path = `/api/articles/${saved.id}${suffix}`;
			await app.httpRequest()[method](path).send({ revision: 1 }).expect(403);
			for (const body of [{}, { revision: 0 }, { revision: 1, deletedAt: null }]) {
				await write(method, path, body, 400);
			}
		}
		for (const query of ['?deleted=1', '?deleted=true&deleted=false', '?unexpected=true']) {
			await app
				.httpRequest()
				.get('/api/articles' + query)
				.expect(400);
			await app.httpRequest().get(`/api/articles/${saved.id}${query}`).expect(400);
		}
		await write(
			'delete',
			'/api/articles/00000000-0000-4000-8000-000000000000',
			{ revision: 1 },
			404,
		);
		await write(
			'put',
			`/api/articles/${saved.id}`,
			{ ...input, revision: 1, deletedAt: null },
			400,
		);
	});
});
