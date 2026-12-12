const { concurrentRequests } = require('./helpers/concurrent-requests.cjs');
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
const sharp = require('sharp');
const mm = require('egg-mock');
const { TemplateRepository } = require('../dist/app/lib/template-repository');
const { ImageRepository } = require('../dist/app/lib/image-repository');
const { templateInput } = require('../dist/app/lib/template-fields');
const input = {
	formatVersion: 1,
	type: 'template',
	name: '管理模板',
	title: '预览标题',
	summary: '',
	author: '',
	previewDate: null,
	content: '<h2>页头</h2><p>示例内容</p><p>页尾</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};
describe('template library management', () => {
	let directory, app, previous;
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
	async function create(body = input) {
		return (await write('post', '/api/templates', body, 201)).body.data;
	}
	before(async () => {
		previous = process.env.DATA_DIR;
		directory = await fs.mkdtemp(join(tmpdir(), 'wechat-template-management-'));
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
	it('lists metadata in modification order and renames only name/time/revision', async () => {
		const first = await create();
		const second = await create({ ...input, name: '第二个模板' });
		const renamed = (
			await write(
				'patch',
				`/api/templates/${first.id}/name`,
				{ name: ' 新名称 ', revision: 1 },
				200,
			)
		).body.data;
		assert.equal(renamed.name, '新名称');
		assert.equal(renamed.revision, 2);
		assert.equal(renamed.content, undefined);
		const read = (await app.httpRequest().get(`/api/templates/${first.id}`).expect(200)).body
			.data;
		assert.equal(read.content, first.content);
		assert.equal(read.title, first.title);
		assert.equal(read.createdAt, first.createdAt);
		assert.deepEqual(read.resources, first.resources);
		const listed = await app.httpRequest().get('/api/templates').expect(200);
		assert.equal(listed.headers['cache-control'], 'no-store');
		const rows = listed.body.data.templates;
		assert.ok(
			rows.findIndex((r) => {
				return r.id === first.id;
			}) <
				rows.findIndex((r) => {
					return r.id === second.id;
				}),
		);
		assert.ok(
			rows.every((r) => {
				return r.type === 'template' && !('content' in r) && r.deletedAt === null;
			}),
		);
	});
	it('copies into a new document, retains immutable shared image bytes and keeps copy edits independent', async () => {
		const bytes = await sharp({
			create: {
				width: 40,
				height: 20,
				channels: 4,
				background: '#176b50',
			},
		})
			.png()
			.toBuffer();
		const resource = await new ImageRepository(directory).upload(bytes);
		const source = await create({
			...input,
			resources: [resource],
			content: input.content + `<img src="/api/images/${resource.id}" alt="共享图">`,
		});
		const copy = (
			await write('post', `/api/templates/${source.id}/duplicate`, { revision: 1 }, 201)
		).body.data;
		assert.notEqual(copy.id, source.id);
		assert.equal(copy.revision, 1);
		assert.equal(copy.deletedAt, null);
		assert.equal(copy.content, source.content);
		assert.deepEqual(copy.resources, [resource]);
		await write(
			'put',
			`/api/templates/${copy.id}`,
			{
				...templateInput(copy),
				content: '<p>只改副本</p>',
				resources: [],
				revision: 1,
			},
			200,
		);
		assert.equal(
			(await new TemplateRepository(directory).read(source.id)).content,
			source.content,
		);
		const deleted = (await write('delete', `/api/templates/${source.id}`, { revision: 1 }, 200))
			.body.data;
		assert.equal(deleted.revision, 2);
		assert.ok(deleted.deletedAt);
		assert.deepEqual(await fs.readFile(join(directory, resource.path)), bytes);
		await app.httpRequest().get(`/api/images/${resource.id}`).expect(200);
		assert.deepEqual(
			(await new TemplateRepository(directory).read(source.id, true)).resources,
			[resource],
		);
		await write('post', `/api/templates/${source.id}/restore`, { revision: 2 }, 200);
		assert.deepEqual(await fs.readFile(join(directory, resource.path)), bytes);
	});
	it('requires explicit deleted reads, restores the same ID and refuses old writes or implicit restoration', async () => {
		const source = await create();
		const deleted = (await write('delete', `/api/templates/${source.id}`, { revision: 1 }, 200))
			.body.data;
		assert.equal(
			(await app.httpRequest().get('/api/templates')).body.data.templates.some((r) => {
				return r.id === source.id;
			}),
			false,
		);
		const removed = (await app.httpRequest().get('/api/templates?deleted=true').expect(200))
			.body.data.templates;
		assert.equal(
			removed.find((r) => {
				return r.id === source.id;
			}).deletedAt,
			deleted.deletedAt,
		);
		await app.httpRequest().get(`/api/templates/${source.id}`).expect(410);
		assert.equal(
			(await app.httpRequest().get(`/api/templates/${source.id}?deleted=true`).expect(200))
				.body.data.content,
			source.content,
		);
		await write(
			'patch',
			`/api/templates/${source.id}/name`,
			{ name: '不能改已删除', revision: 2 },
			410,
		);
		await write('post', `/api/templates/${source.id}/duplicate`, { revision: 2 }, 410);
		await write('put', `/api/templates/${source.id}`, { ...input, revision: 1 }, 409);
		await write('post', `/api/templates/${source.id}/restore`, { revision: 1 }, 409);
		const restored = (
			await write('post', `/api/templates/${source.id}/restore`, { revision: 2 }, 200)
		).body.data;
		assert.equal(restored.id, source.id);
		assert.equal(restored.deletedAt, null);
		assert.equal(restored.revision, 3);
		assert.equal(
			(await write('post', `/api/templates/${source.id}/restore`, { revision: 3 }, 200)).body
				.data.revision,
			3,
		);
		await app.httpRequest().get(`/api/templates/${source.id}?deleted=true`).expect(409);
		await write('delete', `/api/templates/${source.id}`, { revision: 2 }, 409);
	});
	it('serializes rename/delete at one revision so a stale request cannot change the winner', async () => {
		const source = await create();
		const results = await concurrentRequests(app, () => {
			return [
				write('patch', `/api/templates/${source.id}/name`, {
					name: '并发重命名',
					revision: 1,
				}),
				write('delete', `/api/templates/${source.id}`, { revision: 1 }),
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
		const winner = results.find((r) => {
			return r.status === 200;
		}).body.data;
		const stored = await new TemplateRepository(directory).read(source.id, !!winner.deletedAt);
		assert.equal(stored.revision, 2);
		assert.equal(stored.name, winner.name);
		assert.equal(stored.deletedAt, winner.deletedAt);
	});
	it('enforces CSRF, strict query/body validation and template-only mutation IDs', async () => {
		const source = await create();
		for (const [method, url, body] of [
			['patch', `/api/templates/${source.id}/name`, { name: '改名', revision: 1 }],
			['delete', `/api/templates/${source.id}`, { revision: 1 }],
			['post', `/api/templates/${source.id}/duplicate`, { revision: 1 }],
			['post', `/api/templates/${source.id}/restore`, { revision: 1 }],
		]) {
			const client = app.httpRequest();
			await client[method](url).send(body).expect(403);
		}
		await write('patch', `/api/templates/${source.id}/name`, { name: '', revision: 1 }, 400);
		await write(
			'patch',
			`/api/templates/${source.id}/name`,
			{ name: '改名', revision: 1, content: '不允许' },
			400,
		);
		await write('post', `/api/templates/${source.id}/duplicate`, {}, 400);
		await app.httpRequest().get('/api/templates?deleted=true&deleted=false').expect(400);
		await app.httpRequest().get('/api/templates?other=1').expect(400);
		await app.httpRequest().get(`/api/templates/${source.id}?deleted=bad`).expect(400);
		const article = (await write('post', '/api/articles', { ...input, type: 'article' }, 201))
			.body.data;
		const file = join(directory, 'articles', article.id, 'article.json');
		const original = await fs.readFile(file);
		await write('delete', `/api/templates/${article.id}`, { revision: 1 }, 404);
		await write('post', `/api/templates/${article.id}/duplicate`, { revision: 1 }, 404);
		assert.deepEqual(await fs.readFile(file), original);
	});
	it('keeps original bytes when rename, delete, restore or copy publication fails', async () => {
		const source = await create();
		const file = join(directory, 'templates', source.id, 'template.json');
		const io = {
			...fs,
			rename: async () => {
				throw Object.assign(new Error('full'), { code: 'ENOSPC' });
			},
		};
		const broken = new TemplateRepository(directory, io);
		const original = await fs.readFile(file);
		await assert.rejects(broken.rename(source.id, '不能写入', 1), { code: 'ENOSPC' });
		await assert.rejects(broken.setDeleted(source.id, 1, true), { code: 'ENOSPC' });
		await assert.rejects(
			broken.duplicate(source.id, 1, async (body) => {
				return body;
			}),
			{ code: 'ENOSPC' },
		);
		assert.deepEqual(await fs.readFile(file), original);
		const deleted = await new TemplateRepository(directory).setDeleted(source.id, 1, true);
		const removed = await fs.readFile(file);
		await assert.rejects(broken.setDeleted(source.id, deleted.revision, false), {
			code: 'ENOSPC',
		});
		assert.deepEqual(await fs.readFile(file), removed);
		assert.deepEqual(await fs.readdir(join(directory, '.staging')), []);
	});
	it('reports corrupted or wrong-type files separately and retains healthy/deleted templates through restart', async () => {
		const healthy = await create();
		const removed = await create({ ...input, name: '重启后恢复' });
		await write('delete', `/api/templates/${removed.id}`, { revision: 1 }, 200);
		const bad = randomUUID();
		await fs.mkdir(join(directory, 'templates', bad));
		await fs.writeFile(
			join(directory, 'templates', bad, 'template.json'),
			JSON.stringify({ ...healthy, id: bad, type: 'article' }),
		);
		await app.close();
		await start();
		const active = (await app.httpRequest().get('/api/templates').expect(200)).body.data;
		assert.ok(
			active.templates.some((r) => {
				return r.id === healthy.id;
			}),
		);
		assert.ok(
			active.issues.some((r) => {
				return r.id === bad;
			}),
		);
		const deleted = (
			await app.httpRequest().get('/api/templates?deleted=true').expect(200)
		).body.data.templates.find((r) => {
			return r.id === removed.id;
		});
		assert.ok(deleted.deletedAt);
		await write(
			'post',
			`/api/templates/${removed.id}/restore`,
			{ revision: deleted.revision },
			200,
		);
		assert.equal(
			(await app.httpRequest().get(`/api/templates/${removed.id}`).expect(200)).body.data
				.content,
			removed.content,
		);
		await fs.stat(join(directory, 'templates', bad, 'template.json'));
	});
	it('rejects a copy with missing local bytes without publishing a partial template', async () => {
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
		const source = await create({
			...input,
			content: `<p><img src="/api/images/${resource.id}"></p>`,
			resources: [resource],
		});
		await fs.rm(join(directory, resource.path));
		const before = await fs.readdir(join(directory, 'templates'));
		await write('post', `/api/templates/${source.id}/duplicate`, { revision: 1 }, 404);
		assert.deepEqual(await fs.readdir(join(directory, 'templates')), before);
		await write('delete', `/api/templates/${source.id}`, { revision: 1 }, 200);
		await write('post', `/api/templates/${source.id}/restore`, { revision: 2 }, 200);
	});
});
