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
const { archiveFixture, mutateArchive } = require('./helpers/archive.cjs');

describe('article package import API', () => {
	let directory;
	let originalDirectory;
	let app;
	before(async () => {
		originalDirectory = process.env.DATA_DIR;
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-archive-import-api-'));
		process.env.DATA_DIR = directory;
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	});
	afterEach(() => {
		mm.restore();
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
	async function restore(bytes, expected = 201, contentType = 'application/octet-stream') {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		return app
			.httpRequest()
			.post('/api/archives/import')
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token)
			.set('Accept', 'application/json')
			.set('Content-Type', contentType)
			.send(bytes)
			.expect(expected);
	}
	it('imports an exported package into a fresh data directory as an editable article with new immutable resources', async () => {
		const fixture = await archiveFixture();
		const result = await restore(fixture.archive);
		const saved = result.body.data;
		assert.notEqual(saved.id, fixture.document.id);
		assert.equal(saved.type, 'article');
		assert.equal(saved.revision, 1);
		assert.equal(saved.deletedAt, null);
		assert.equal(saved.title, fixture.document.title);
		assert.equal(saved.summary, fixture.document.summary);
		assert.equal(saved.author, fixture.document.author);
		assert.equal(saved.previewDate, fixture.document.previewDate);
		assert.equal(saved.resources.length, 1);
		assert.notEqual(saved.resources[0].id, fixture.resource.id);
		assert.equal(saved.resources[0].mime, fixture.resource.mime);
		assert.equal((saved.content.match(/\/api\/images\//g) || []).length, 2);
		assert.match(saved.content, /width="240"/);
		assert.match(saved.content, /text-align:\s*center/);
		assert.match(saved.content, /https:\/\/example.com\/external.png/);
		assert.equal(saved.content.includes(fixture.resource.id), false);
		assert.equal(saved.content.includes('src="images/'), false);
		assert.deepEqual(
			await files.readFile(join(directory, saved.resources[0].path)),
			fixture.bytes,
		);
		const reopened = await app.httpRequest().get(`/api/articles/${saved.id}`).expect(200);
		assert.deepEqual(reopened.body.data, saved);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('each repeated import creates independent article and resource IDs without modifying the first copy', async () => {
		const fixture = await archiveFixture();
		const first = (await restore(fixture.archive)).body.data;
		const path = join(directory, 'articles', first.id, 'article.json');
		const old = await files.readFile(path);
		const second = (await restore(fixture.archive)).body.data;
		assert.notEqual(first.id, second.id);
		assert.notEqual(first.resources[0].id, second.resources[0].id);
		assert.deepEqual(await files.readFile(path), old);
		assert.deepEqual(
			await files.readFile(join(directory, first.resources[0].path)),
			fixture.bytes,
		);
	});
	it('preserves every optimized animated frame and original byte without a second lossy compression', async () => {
		const fixture = await archiveFixture({ format: 'gif', animated: true, height: 64 });
		const saved = (await restore(fixture.archive)).body.data;
		assert.equal(saved.resources[0].frames, 2);
		assert.equal(saved.resources[0].mime, 'image/gif');
		assert.deepEqual(
			await files.readFile(join(directory, saved.resources[0].path)),
			fixture.bytes,
		);
	});
	it('resets package deletion and source revisions while sanitizing unsafe HTML and preserving supported formatting', async () => {
		const fixture = await archiveFixture({ image: false });
		const unsafe = mutateArchive(fixture.archive, ({ document }) => {
			document.deletedAt = '2026-10-12T00:00:00.000Z';
			document.revision = 99;
			document.content =
				'<h2 style="color:red" onclick="attack()">保留标题</h2><script>attack()</script><p><a href="javascript:attack()">文字</a></p><iframe src="https://example.com/private"></iframe>';
		});
		const saved = (await restore(unsafe)).body.data;
		assert.equal(saved.deletedAt, null);
		assert.equal(saved.revision, 1);
		assert.match(saved.content, /保留标题/);
		assert.match(saved.content, /color:\s*red/);
		assert.equal(/script|onclick|javascript|iframe/i.test(saved.content), false);
	});
	it('routes template packages to the template namespace and never creates an article of the wrong type', async () => {
		const before = (await app.httpRequest().get('/api/articles').expect(200)).body.data.articles
			.length;
		const fixture = await archiveFixture({ type: 'template', image: false });
		const result = await restore(fixture.archive);
		assert.equal(result.body.data.type, 'template');
		await app.httpRequest().get(`/api/templates/${result.body.data.id}`).expect(200);
		await app.httpRequest().get(`/api/articles/${result.body.data.id}`).expect(404);
		assert.equal(
			(await app.httpRequest().get('/api/articles').expect(200)).body.data.articles.length,
			before,
		);
	});
	it('requires CSRF and binary media, rejects invalid packages and exposes an actionable storage error without disk paths', async () => {
		const fixture = await archiveFixture({ image: false });
		await app
			.httpRequest()
			.post('/api/archives/import')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/octet-stream')
			.send(fixture.archive)
			.expect(403);
		assert.equal(
			(await restore(Buffer.from('not a zip'), 422)).body.error.code,
			'INVALID_ARCHIVE',
		);
		assert.equal(
			(await restore({ file: 'no' }, 415, 'application/json')).body.error.code,
			'INVALID_ARCHIVE_REQUEST',
		);
		app.mockService('archive', 'restore', async () => {
			const { ApiError } = require('../dist/app/lib/api-error');
			throw new ApiError(
				503,
				'IMPORT_STORAGE_ERROR',
				'导入失败，请检查数据目录权限和磁盘空间。',
			);
		});
		const result = await restore(fixture.archive, 503);
		assert.equal(result.body.error.code, 'IMPORT_STORAGE_ERROR');
		assert.equal(JSON.stringify(result.body).includes(directory), false);
	});
	it('rejects physically corrupt but correctly hashed images without exposing a partial document or new resources', async () => {
		const fixture = await archiveFixture();
		const before = (await app.httpRequest().get('/api/articles').expect(200)).body.data;
		const oldFiles = (await files.readdir(join(directory, 'images'))).sort();
		const bad = mutateArchive(fixture.archive, ({ entries }) => {
			entries[fixture.resource.path] = Buffer.alloc(fixture.bytes.length);
		});
		assert.equal((await restore(bad, 422)).body.error.code, 'ARCHIVE_INVALID_RESOURCE');
		assert.deepEqual(
			(await app.httpRequest().get('/api/articles').expect(200)).body.data,
			before,
		);
		assert.deepEqual((await files.readdir(join(directory, 'images'))).sort(), oldFiles);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
});
