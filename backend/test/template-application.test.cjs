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
const { TemplateRepository } = require('../dist/app/lib/template-repository');
const { ArticleRepository } = require('../dist/app/lib/article-repository');
const { ImageRepository } = require('../dist/app/lib/image-repository');
const input = {
	formatVersion: 1,
	type: 'template',
	name: '正文替换模板',
	title: '模板标题',
	summary: '',
	author: '模板作者',
	previewDate: null,
	content: '<h2 style="color: #176b50">模板页头</h2><p>模板正文</p><hr><p>模板页尾</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};
describe('read-only template application preparation', () => {
	let directory, previous, app;
	async function template(fields = {}) {
		const now = new Date().toISOString();
		return new TemplateRepository(directory).create({
			...input,
			...fields,
			id: randomUUID(),
			revision: 1,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		});
	}
	async function read(source, query = 'revision=1', status = 200) {
		return app
			.httpRequest()
			.get(`/api/templates/${source.id}/application?${query}`)
			.expect(status);
	}
	before(async () => {
		previous = process.env.DATA_DIR;
		directory = await fs.mkdtemp(join(tmpdir(), 'wechat-template-application-'));
		process.env.DATA_DIR = directory;
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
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
	it('returns a sanitized revision-locked snapshot with verified images without writing any document or image', async () => {
		const image = await new ImageRepository(directory).upload(
			await sharp({
				create: {
					width: 40,
					height: 20,
					channels: 4,
					background: '#176b50',
				},
			})
				.png()
				.toBuffer(),
		);
		const source = await template({
			content: `${input.content}<p><img src="/api/images/${image.id}" width="20"></p>`,
			resources: [image],
		});
		const now = new Date().toISOString();
		const article = {
			...input,
			type: 'article',
			id: randomUUID(),
			name: '原文章',
			revision: 1,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
		};
		await new ArticleRepository(directory).create(article);
		const files = [
			join(directory, 'templates', source.id, 'template.json'),
			join(directory, 'articles', article.id, 'article.json'),
			join(directory, image.path),
			join(directory, 'images', `${image.id}.json`),
		];
		const before = await Promise.all(
			files.map((file) => {
				return fs.readFile(file);
			}),
		);
		const result = await read(source);
		assert.equal(result.headers['cache-control'], 'no-store');
		assert.equal(result.body.data.id, source.id);
		assert.equal(result.body.data.revision, 1);
		assert.match(result.body.data.content, /模板页尾/);
		assert.match(result.body.data.content, new RegExp(image.id));
		assert.deepEqual(result.body.data.resources, [image]);
		assert.deepEqual(
			await Promise.all(
				files.map((file) => {
					return fs.readFile(file);
				}),
			),
			before,
		);
		assert.deepEqual(await fs.readdir(join(directory, 'articles')), [article.id]);
	});
	it('requires one canonical revision and rejects malformed IDs, duplicates and unknown query fields', async () => {
		const source = await template();
		for (const query of [
			'',
			'revision=0',
			'revision=-1',
			'revision=1.1',
			'revision=01',
			'revision=1e0',
			'revision=Infinity',
			'revision=9007199254740992',
			'revision=1&revision=1',
			'revision=1&deleted=true',
		]) {
			await read(source, query, 400);
		}
		await read({ id: 'invalid' }, 'revision=1', 400);
		await read({ id: randomUUID() }, 'revision=1', 404);
	});
	it('rejects changed and deleted templates and never writes a new article', async () => {
		const source = await template();
		const repository = new TemplateRepository(directory);
		await repository.rename(source.id, '新版名称', 1);
		assert.equal((await read(source, 'revision=1', 409)).body.error.code, 'TEMPLATE_CONFLICT');
		await repository.setDeleted(source.id, 2, true);
		assert.equal((await read(source, 'revision=3', 410)).body.error.code, 'TEMPLATE_DELETED');
		assert.equal((await repository.read(source.id, true)).revision, 3);
	});
	it('rejects missing, corrupt, or mismatched image resources while preserving template bytes', async () => {
		const pool = new ImageRepository(directory);
		for (const mode of ['missing', 'corrupt', 'mismatch']) {
			const image = await pool.upload(
				await sharp({
					create: {
						width: 40,
						height: 20,
						channels: 4,
						background: '#176b50',
					},
				})
					.png()
					.toBuffer(),
			);
			const source = await template({
				content: `<p><img src="/api/images/${image.id}"></p>`,
				resources: [mode === 'mismatch' ? { ...image, width: 41 } : image],
			});
			const file = join(directory, 'templates', source.id, 'template.json'),
				before = await fs.readFile(file);
			if (mode === 'missing') {
				await fs.rm(join(directory, image.path));
			}
			if (mode === 'corrupt') {
				await fs.writeFile(join(directory, image.path), Buffer.alloc(image.size));
			}
			await read(source, 'revision=1', mode === 'missing' ? 404 : 422);
			assert.deepEqual(await fs.readFile(file), before);
			await new TemplateRepository(directory).rename(source.id, '失败后可继续管理', 1);
		}
	});
	it('reports resource storage failures without publishing or changing the template', async () => {
		const source = await template();
		app.mockService('image', 'validate', async () => {
			throw Object.assign(new Error('unreadable'), { status: 503 });
		});
		await read(source, 'revision=1', 503);
		assert.equal((await new TemplateRepository(directory).read(source.id)).revision, 1);
	});
});
