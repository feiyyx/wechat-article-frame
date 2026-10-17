const assert = require('node:assert/strict');
const {
	describe,
	it,
	before,
	after,
	afterEach,
} = require('mocha');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const mm = require('egg-mock');
const sharp = require('sharp');
const { ArticleRepository } = require('../dist/app/lib/article-repository');
const { TemplateRepository } = require('../dist/app/lib/template-repository');
const { ImageRepository } = require('../dist/app/lib/image-repository');
const { articleInput } = require('../dist/app/lib/article-fields');
const { templateInput } = require('../dist/app/lib/template-fields');
const { articleFromTemplate, templateFromArticle } = require('../dist/app/lib/document-reuse');
const input = {
	formatVersion: 1,
	type: 'template',
	name: '复用模板',
	title: '独立预览信息',
	summary: '摘要',
	author: '作者',
	previewDate: '2026-10-16',
	content: '<p style="color:#176b50">页头</p><h2>示例标题</h2><p>正文</p><hr><p>页尾</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};
describe('independent template/article reuse', () => {
	let directory, previous, app;
	async function start() {
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	}
	async function write(method, url, body, status) {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		const client = app.httpRequest();
		const request = client[method](url)
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token)
			.send(body);
		return status ? request.expect(status) : request;
	}
	async function template(body = input) {
		return (await write('post', '/api/templates', body, 201)).body.data;
	}
	async function create(source, name) {
		return (
			await write(
				'post',
				`/api/templates/${source.id}/articles`,
				{ name, revision: source.revision },
				201,
			)
		).body.data;
	}
	before(async () => {
		previous = process.env.DATA_DIR;
		directory = await fs.mkdtemp(join(tmpdir(), 'wechat-template-reuse-'));
		process.env.DATA_DIR = directory;
		await start();
	});
	afterEach(() => {
		return mm.restore();
	});
	after(async () => {
		try {
			await app.close();
		} finally {
			if (previous === undefined) {
				delete process.env.DATA_DIR;
			} else {
				process.env.DATA_DIR = previous;
			}
			await fs.rm(directory, { recursive: true, force: true });
		}
	});
	it('projects an unsaved article snapshot into a new template without changing the source article file', async () => {
		const source = (
			await write('post', '/api/articles', { ...input, type: 'article', name: '原文章' }, 201)
		).body.data;
		const file = join(directory, 'articles', source.id, 'article.json');
		const bytes = await fs.readFile(file);
		const snapshot = {
			...articleInput(source),
			content: '<h2 style="color:red">未保存的格式与内容</h2>',
		};
		const saved = await template(templateFromArticle(snapshot, '从文章另存的模板'));
		assert.notEqual(saved.id, source.id);
		assert.equal(saved.type, 'template');
		assert.equal(saved.revision, 1);
		assert.match(saved.content, /未保存的格式与内容/);
		assert.equal('id' in templateFromArticle(source, '新模板'), false);
		assert.equal('revision' in templateFromArticle(source, '新模板'), false);
		assert.deepEqual(await fs.readFile(file), bytes);
	});
	it('creates two saved independent articles and later template updates affect only future creations', async () => {
		const source = await template();
		const file = join(directory, 'templates', source.id, 'template.json');
		const bytes = await fs.readFile(file);
		const first = await create(source, '第一篇');
		const second = await create(source, '第二篇');
		assert.equal(new Set([source.id, first.id, second.id]).size, 3);
		for (const article of [first, second]) {
			assert.equal(article.type, 'article');
			assert.equal(article.revision, 1);
			assert.equal(article.deletedAt, null);
			assert.equal(article.content, source.content);
			assert.equal(article.styleVersion, source.styleVersion);
			assert.equal(article.author, source.author);
			assert.equal('sourceArticleId' in article, false);
			await fs.stat(join(directory, 'articles', article.id, 'article.json'));
		}
		assert.deepEqual(await fs.readFile(file), bytes);
		await write(
			'put',
			`/api/articles/${first.id}`,
			{ ...articleInput(first), content: '<p>第一篇自己修改</p>', revision: 1 },
			200,
		);
		assert.equal(
			(await new ArticleRepository(directory).read(second.id)).content,
			source.content,
		);
		const updated = (
			await write(
				'put',
				`/api/templates/${source.id}`,
				{ ...templateInput(source), content: '<p>模板新版</p>', revision: 1 },
				200,
			)
		).body.data;
		const future = await create(updated, '后续文章');
		assert.equal(future.content, updated.content);
		assert.equal(
			(await new ArticleRepository(directory).read(first.id)).content,
			'<p>第一篇自己修改</p>',
		);
		assert.equal(
			(await new ArticleRepository(directory).read(second.id)).content,
			source.content,
		);
	});
	it('shares immutable image references, replaces an article image independently and keeps images after template deletion', async () => {
		const images = new ImageRepository(directory);
		const bytes = await sharp({
			create: {
				width: 30,
				height: 10,
				channels: 4,
				background: '#176b50',
			},
		})
			.png()
			.toBuffer();
		const resource = await images.upload(bytes);
		const source = await template({
			...input,
			content: `<p><img src="/api/images/${resource.id}" width="30" alt="共享图"></p>`,
			resources: [resource],
		});
		const first = await create(source, '含图文章甲');
		const second = await create(source, '含图文章乙');
		assert.deepEqual(first.resources, [resource]);
		assert.deepEqual(second.resources, [resource]);
		const replacement = await images.upload(
			await sharp({
				create: {
					width: 20,
					height: 20,
					channels: 3,
					background: 'white',
				},
			})
				.png()
				.toBuffer(),
		);
		await write(
			'put',
			`/api/articles/${first.id}`,
			{
				...articleInput(first),
				content: `<img src="/api/images/${replacement.id}">`,
				resources: [replacement],
				revision: 1,
			},
			200,
		);
		await write('delete', `/api/templates/${source.id}`, { revision: 1 }, 200);
		assert.deepEqual((await new ArticleRepository(directory).read(second.id)).resources, [
			resource,
		]);
		assert.deepEqual(await fs.readFile(join(directory, resource.path)), bytes);
		await app.httpRequest().get(`/api/images/${resource.id}`).expect(200);
		await app.httpRequest().get(`/api/images/${replacement.id}`).expect(200);
	});
	it('requires CSRF, an explicit source revision and a valid article name; rejects overrides and foreign namespace IDs', async () => {
		const source = await template();
		await app
			.httpRequest()
			.post(`/api/templates/${source.id}/articles`)
			.send({ name: '文章', revision: 1 })
			.expect(403);
		for (const body of [
			{ name: '缺修订' },
			{ name: '', revision: 1 },
			{ name: 'x'.repeat(121), revision: 1 },
			{ name: '不能覆盖', revision: 1, content: '<p>伪造正文</p>' },
			{ name: '不能指定 ID', revision: 1, id: randomUUID() },
		]) {
			await write('post', `/api/templates/${source.id}/articles`, body, 400);
		}
		await write('post', '/api/templates/invalid/articles', { name: '文章', revision: 1 }, 400);
		const article = await create(source, '真实文章');
		await write(
			'post',
			`/api/templates/${article.id}/articles`,
			{ name: '错误来源', revision: 1 },
			404,
		);
	});
	it('rejects stale, deleted, corrupt and resource-missing sources without publishing an article', async () => {
		const source = await template();
		await write(
			'patch',
			`/api/templates/${source.id}/name`,
			{ name: '新版名称', revision: 1 },
			200,
		);
		const before = await fs.readdir(join(directory, 'articles'));
		await write(
			'post',
			`/api/templates/${source.id}/articles`,
			{ name: '旧版创建', revision: 1 },
			409,
		);
		await write('delete', `/api/templates/${source.id}`, { revision: 2 }, 200);
		await write(
			'post',
			`/api/templates/${source.id}/articles`,
			{ name: '已删除创建', revision: 3 },
			410,
		);
		const bad = await template();
		await fs.writeFile(
			join(directory, 'templates', bad.id, 'template.json'),
			JSON.stringify({ ...bad, type: 'article' }),
		);
		await write(
			'post',
			`/api/templates/${bad.id}/articles`,
			{ name: '坏类型创建', revision: 1 },
			422,
		);
		const image = await new ImageRepository(directory).upload(
			await sharp({
				create: {
					width: 2,
					height: 2,
					channels: 3,
					background: 'white',
				},
			})
				.png()
				.toBuffer(),
		);
		const missing = await template({
			...input,
			content: `<img src="/api/images/${image.id}">`,
			resources: [image],
		});
		await fs.rm(join(directory, image.path));
		await write(
			'post',
			`/api/templates/${missing.id}/articles`,
			{ name: '缺图创建', revision: 1 },
			404,
		);
		assert.deepEqual(await fs.readdir(join(directory, 'articles')), before);
		await new TemplateRepository(directory).rename(missing.id, '异常后仍可操作', 1);
	});
	it('holds the source revision until article publication so a concurrent delete cannot interrupt the snapshot', async () => {
		const source = await template();
		let began;
		let release;
		const started = new Promise((resolve) => {
			began = resolve;
		});
		const gate = new Promise((resolve) => {
			release = resolve;
		});
		app.mockService('article', 'create', async (document) => {
			began();
			await gate;
			return new ArticleRepository(directory).create(document);
		});
		const creation = create(source, '先完成创建');
		await started;
		let deleted = false;
		const deletion = write('delete', `/api/templates/${source.id}`, { revision: 1 }, 200).then(
			(result) => {
				deleted = true;
				return result;
			},
		);
		await new Promise((resolve) => {
			return setImmediate(resolve);
		});
		assert.equal(deleted, false);
		release();
		const article = await creation;
		const removal = await deletion;
		assert.equal(removal.body.data.revision, 2);
		assert.equal(
			(await new ArticleRepository(directory).read(article.id)).content,
			source.content,
		);
	});
	it('rolls back failed article publication, preserves the template and releases its revision lock', async () => {
		const source = await template();
		const file = join(directory, 'templates', source.id, 'template.json');
		const bytes = await fs.readFile(file);
		const repository = new TemplateRepository(directory);
		const broken = new ArticleRepository(directory, {
			...fs,
			rename: async () => {
				throw Object.assign(new Error('full'), { code: 'ENOSPC' });
			},
		});
		const id = randomUUID();
		const now = new Date().toISOString();
		await assert.rejects(
			repository.atRevision(source.id, 1, (template) => {
				return broken.create({
					...articleFromTemplate(template, '失败创建'),
					id,
					deletedAt: null,
					revision: 1,
					createdAt: now,
					updatedAt: now,
				});
			}),
			{ code: 'ENOSPC' },
		);
		await assert.rejects(fs.stat(join(directory, 'articles', id)), { code: 'ENOENT' });
		assert.deepEqual(await fs.readFile(file), bytes);
		assert.deepEqual(await fs.readdir(join(directory, '.staging')), []);
		await create(source, '失败后重试创建');
	});
	it('reopens independent articles and template state after a backend restart', async () => {
		const source = await template();
		const article = await create(source, '重启恢复');
		await app.close();
		await start();
		assert.deepEqual(
			(await app.httpRequest().get(`/api/articles/${article.id}`).expect(200)).body.data,
			article,
		);
		assert.equal(
			(await app.httpRequest().get(`/api/templates/${source.id}`).expect(200)).body.data
				.revision,
			1,
		);
	});
});
