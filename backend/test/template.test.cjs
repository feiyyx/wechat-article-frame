const { concurrentRequests } = require('./helpers/concurrent-requests.cjs');
const assert = require('node:assert/strict');
const {
	describe,
	it,
	before,
	after,
	afterEach,
} = require('mocha');
const files = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { randomUUID } = require('node:crypto');
const sharp = require('sharp');
const mm = require('egg-mock');
const { ImageRepository } = require('../dist/app/lib/image-repository');
const { TemplateRepository } = require('../dist/app/lib/template-repository');
const { templateInput } = require('../dist/app/lib/template-fields');

const input = {
	formatVersion: 1,
	type: 'template',
	name: '常用模板',
	title: '模板预览',
	summary: '',
	author: '作者',
	previewDate: '2026-10-16',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	content:
		'<p style="color:#176b50">固定页头</p><h2>示例标题</h2><p>示例正文</p><hr><p>固定页尾</p>',
};
describe('template persistence API', () => {
	let directory;
	let app;
	let originalDirectory;
	async function start() {
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	}
	async function write(method, url, data, status) {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		const client = app.httpRequest();
		const request = client[method](url)
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token)
			.send(data);
		return status === undefined ? request : request.expect(status);
	}
	before(async () => {
		originalDirectory = process.env.DATA_DIR;
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-template-api-'));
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
			if (originalDirectory === undefined) {
				delete process.env.DATA_DIR;
			} else {
				process.env.DATA_DIR = originalDirectory;
			}
			await files.rm(directory, { recursive: true, force: true });
		}
	});
	it('persists header, example, footer and a real shared image, updates revision and reopens after restart', async () => {
		const png = await sharp({
			create: {
				width: 100,
				height: 30,
				channels: 4,
				background: '#176b50',
			},
		})
			.png()
			.toBuffer();
		const resource = await new ImageRepository(directory).upload(png);
		const body = {
			...input,
			resources: [resource],
			content:
				input.content +
				`<p><img src="/api/images/${resource.id}" width="100" alt="模板图片"></p>`,
		};
		const created = (await write('post', '/api/templates', body, 201)).body.data;
		assert.equal(created.type, 'template');
		assert.equal(created.revision, 1);
		const updated = (
			await write(
				'put',
				`/api/templates/${created.id}`,
				{ ...body, name: '更新模板', revision: 1 },
				200,
			)
		).body.data;
		assert.equal(updated.revision, 2);
		assert.equal(updated.createdAt, created.createdAt);
		assert.ok(Date.parse(updated.updatedAt) > Date.parse(created.updatedAt));
		assert.deepEqual(
			JSON.parse(
				await files.readFile(
					join(directory, 'templates', created.id, 'template.json'),
					'utf8',
				),
			),
			updated,
		);
		await assert.rejects(files.stat(join(directory, 'articles', created.id)), {
			code: 'ENOENT',
		});
		await app.close();
		await start();
		const read = await app.httpRequest().get(`/api/templates/${created.id}`).expect(200);
		assert.deepEqual(read.body.data, updated);
		assert.equal(read.headers['cache-control'], 'no-store');
		assert.match(read.body.data.content, /固定页头/);
		assert.match(read.body.data.content, /固定页尾/);
		assert.deepEqual(await files.readFile(join(directory, resource.path)), png);
		await app.httpRequest().get(`/api/images/${resource.id}`).expect(200);
	});
	it('uses request-scoped CBS and rejects stale or concurrent revisions without overwriting the winner', async () => {
		const ctx = app.mockContext({}, { mockCtxStorage: false, reuseCtxStorage: false });
		assert.equal(ctx.business.template.ctx, ctx);
		assert.equal(ctx.business.template.service.template, ctx.service.template);
		const created = (await write('post', '/api/templates', input, 201)).body.data;
		const results = await concurrentRequests(app, () => {
			return [
				write(
					'put',
					`/api/templates/${created.id}`,
					{ ...input, name: '第一份更新', revision: 1 },
					undefined,
				),
				write(
					'put',
					`/api/templates/${created.id}`,
					{ ...input, name: '第二份更新', revision: 1 },
					undefined,
				),
			];
		});
		assert.deepEqual(
			results
				.map((r) => {
					return r.status;
				})
				.sort(),
			[200, 409],
		);
		assert.equal(
			results.find((r) => {
				return r.status === 409;
			}).body.error.code,
			'TEMPLATE_CONFLICT',
		);
		const saved = await new TemplateRepository(directory).read(created.id);
		assert.equal(saved.revision, 2);
	});
	it('separates namespaces and rejects article or draft payloads in template writes and the reverse', async () => {
		const articleBody = { ...input, type: 'article' };
		const article = (await write('post', '/api/articles', articleBody, 201)).body.data;
		const template = (await write('post', '/api/templates', input, 201)).body.data;
		const original = await files.readFile(
			join(directory, 'articles', article.id, 'article.json'),
		);
		await write('post', '/api/templates', articleBody, 400);
		await write(
			'post',
			'/api/templates',
			{
				...input,
				type: 'article-draft',
				sourceArticleId: null,
				sourceArticleRevision: null,
			},
			400,
		);
		await write('post', '/api/articles', input, 400);
		await write('put', `/api/templates/${template.id}`, { ...articleBody, revision: 1 }, 400);
		await write('put', `/api/articles/${article.id}`, { ...input, revision: 1 }, 400);
		await app.httpRequest().get(`/api/templates/${article.id}`).expect(404);
		await app.httpRequest().get(`/api/articles/${template.id}`).expect(404);
		await write('put', `/api/templates/${article.id}`, { ...input, revision: 1 }, 404);
		await write('put', `/api/articles/${template.id}`, { ...articleBody, revision: 1 }, 404);
		await write(
			'put',
			`/api/templates/${template.id}`,
			{ ...input, content: '<p>只更新模板</p>', revision: 1 },
			200,
		);
		assert.deepEqual(
			await files.readFile(join(directory, 'articles', article.id, 'article.json')),
			original,
		);
	});
	it('protects create and update with CSRF and rejects unknown versions, fields and malformed IDs', async () => {
		await app.httpRequest().post('/api/templates').send(input).expect(403);
		const created = (await write('post', '/api/templates', input, 201)).body.data;
		await app
			.httpRequest()
			.put(`/api/templates/${created.id}`)
			.send({ ...input, revision: 1 })
			.expect(403);
		await write('post', '/api/templates', { ...input, formatVersion: 2 }, 400);
		await write('post', '/api/templates', { ...input, styleVersion: 2 }, 400);
		await write('post', '/api/templates', { ...input, name: '' }, 400);
		await write('post', '/api/templates', { ...input, id: created.id }, 400);
		await write('put', `/api/templates/${created.id}`, input, 400);
		await app.httpRequest().get('/api/templates/not-an-id').expect(400);
		await app.httpRequest().get(`/api/templates/${created.id}?deleted=true`).expect(409);
	});
	it('cleans executable HTML while retaining supported layout and refuses unresolved or missing image bytes', async () => {
		const created = (
			await write(
				'post',
				'/api/templates',
				{
					...input,
					content:
						'<script>bad()</script><p onclick="bad()" style="font-size:20px;color:red">保留内容</p>',
				},
				201,
			)
		).body.data;
		assert.doesNotMatch(created.content, /script|onclick/);
		assert.match(created.content, /font-size:\s*20px/);
		await write(
			'post',
			'/api/templates',
			{ ...input, content: '<img src="data:image/png;base64,AAAA">' },
			422,
		);
		const resource = await new ImageRepository(directory).upload(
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
		await files.rm(join(directory, resource.path));
		await write(
			'post',
			'/api/templates',
			{ ...input, content: `<img src="/api/images/${resource.id}">`, resources: [resource] },
			404,
		);
	});
	it('does not follow unsafe directories or accept a file with another ID or document type', async () => {
		const created = (await write('post', '/api/templates', input, 201)).body.data;
		const file = join(directory, 'templates', created.id, 'template.json');
		await files.writeFile(file, JSON.stringify({ ...created, type: 'article' }));
		await app.httpRequest().get(`/api/templates/${created.id}`).expect(422);
		await files.writeFile(file, JSON.stringify({ ...created, id: randomUUID() }));
		await app.httpRequest().get(`/api/templates/${created.id}`).expect(422);
		await files.writeFile(file, JSON.stringify(created));
		const alias = randomUUID();
		await files.symlink(
			join(directory, 'templates', created.id),
			join(directory, 'templates', alias),
		);
		await app.httpRequest().get(`/api/templates/${alias}`).expect(503);
	});
	it('keeps the prior JSON intact when an atomic update cannot replace it', async () => {
		const created = (await write('post', '/api/templates', input, 201)).body.data;
		const file = join(directory, 'templates', created.id, 'template.json');
		const original = await files.readFile(file);
		const broken = new TemplateRepository(directory, {
			...files,
			rename: async () => {
				throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
			},
		});
		await assert.rejects(
			broken.update(created.id, templateInput(created), created.revision, async (content) => {
				return content;
			}),
			{ code: 'ENOSPC' },
		);
		assert.deepEqual(await files.readFile(file), original);
		assert.deepEqual(await files.readdir(join(directory, 'templates', created.id)), [
			'template.json',
		]);
	});
	it('refuses writes to deleted templates instead of implicitly restoring them', async () => {
		const created = (await write('post', '/api/templates', input, 201)).body.data;
		const deleted = await new TemplateRepository(directory).setDeleted(
			created.id,
			created.revision,
			true,
		);
		const result = await write(
			'put',
			`/api/templates/${created.id}`,
			{ ...input, revision: 1 },
			409,
		);
		assert.equal(result.body.error.code, 'TEMPLATE_CONFLICT');
		const current = await write(
			'put',
			`/api/templates/${created.id}`,
			{ ...input, revision: deleted.revision },
			410,
		);
		assert.equal(current.body.error.code, 'TEMPLATE_DELETED');
		await app.httpRequest().get(`/api/templates/${created.id}`).expect(410);
	});
});
