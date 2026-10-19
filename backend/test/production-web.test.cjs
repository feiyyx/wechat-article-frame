const assert = require('node:assert/strict');
const {
	describe,
	it,
	before,
	after,
} = require('mocha');
const fs = require('node:fs/promises');
const { join, resolve } = require('node:path');
const { tmpdir } = require('node:os');
const { randomUUID } = require('node:crypto');
const mm = require('egg-mock');
const { clientRoute } = require('../dist/app/middleware/web_client');
const webClient = require('../dist/app/middleware/web_client').default;
describe('production same-origin client and API serving', () => {
	let root, app, previousData, previousPublic;
	const html =
		'<!doctype html><html><body><div id="app">production client</div><script defer src="/assets/main.hash.js"></script></body></html>';
	before(async () => {
		root = await fs.mkdtemp(join(tmpdir(), 'wechat-production-web-'));
		previousData = process.env.DATA_DIR;
		previousPublic = process.env.PUBLIC_DIR;
		process.env.DATA_DIR = join(root, 'data');
		process.env.PUBLIC_DIR = join(root, 'public');
		await fs.mkdir(join(root, 'public/assets/tinymce/langs'), { recursive: true });
		await fs.mkdir(join(root, 'public/api'), { recursive: true });
		await fs.writeFile(join(root, 'public/index.html'), html);
		await fs.writeFile(
			join(root, 'public/assets/main.hash.js'),
			'window.productionClient = true;',
		);
		await fs.writeFile(
			join(root, 'public/assets/tinymce/tinymce.min.js'),
			'window.productionTiny = true;',
		);
		await fs.writeFile(
			join(root, 'public/assets/tinymce/langs/zh-CN.js'),
			'window.productionLanguage = true;',
		);
		await fs.writeFile(
			join(root, 'public/favicon.svg'),
			'<svg xmlns="http://www.w3.org/2000/svg"/>',
		);
		await fs.writeFile(join(root, 'public/.env'), 'private-canary');
		await fs.writeFile(join(root, 'public/api/missing'), 'must-not-be-served');
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'prod' });
		await app.ready();
	});
	after(async () => {
		try {
			await app.close();
		} finally {
			if (previousData === undefined) {
				delete process.env.DATA_DIR;
			} else {
				process.env.DATA_DIR = previousData;
			}
			if (previousPublic === undefined) {
				delete process.env.PUBLIC_DIR;
			} else {
				process.env.PUBLIC_DIR = previousPublic;
			}
			await fs.rm(root, { recursive: true, force: true });
		}
	});
	it('refreshes root, editor, saved preview and list routes through the same uncached production shell', async () => {
		for (const route of [
			'/',
			'/index.html',
			'/editor?kind=article',
			'/editor?kind=template&id=' + randomUUID(),
			'/preview',
			'/preview/' + randomUUID(),
			'/preview/not-an-id',
			'/articles',
			'/drafts',
			'/templates',
			'/dev/editor-compatibility',
		]) {
			const result = await app
				.httpRequest()
				.get(route)
				.set('Accept', 'text/html')
				.expect(200);
			assert.equal(result.text, html);
			assert.match(result.headers['content-type'], /text\/html/);
			assert.equal(result.headers['cache-control'], 'no-store');
		}
	});
	it('serves application, TinyMCE language resources and favicon from the production directory', async () => {
		for (const path of [
			'/assets/main.hash.js',
			'/assets/tinymce/tinymce.min.js',
			'/assets/tinymce/langs/zh-CN.js',
			'/favicon.svg',
		]) {
			const response = await app.httpRequest().get(path).expect(200);
			assert.match(
				response.headers['content-type'],
				path.endsWith('.js') ? /javascript/ : /image\/svg\+xml/,
			);
			assert.ok(response.headers.etag);
		}
	});
	it('keeps unknown API paths JSON 404 even with HTML Accept or a same-named file in the client directory', async () => {
		for (const path of ['/api', '/api/missing', '/api/nonexistent.js']) {
			const result = await app.httpRequest().get(path).set('Accept', 'text/html').expect(404);
			assert.equal(result.body.error.code, 'NOT_FOUND');
			assert.match(result.headers['content-type'], /application\/json/);
			assert.equal(result.headers['cache-control'], 'no-store');
		}
	});
	it('does not turn missing assets, private-looking files, unknown routes or non-HTML requests into a successful page', async () => {
		for (const path of [
			'/assets/missing.js',
			'/assets/tinymce/missing',
			'/.env',
			'/backend/config/config.prod.js',
			'/data/articles/example/article.json',
			'/not-a-page',
		]) {
			const result = await app.httpRequest().get(path).set('Accept', 'text/html').expect(404);
			assert.notEqual(result.text, html);
			assert.equal(result.text.includes('private-canary'), false);
		}
		await app.httpRequest().get('/editor').set('Accept', 'application/json').expect(404);
	});
	it('serves HEAD routes without response bodies and keeps health on the API', async () => {
		const head = await app.httpRequest().head('/editor').set('Accept', 'text/html').expect(200);
		assert.equal(head.text, undefined);
		assert.equal(Number(head.headers['content-length']), Buffer.byteLength(html));
		const health = await app.httpRequest().get('/api/health').expect(200);
		assert.equal(health.body.data.status, 'ok');
		assert.match(health.headers['content-type'], /application\/json/);
	});
	it('fails at startup when the production shell is absent and limits client fallback to known route shapes', () => {
		assert.throws(
			() => {
				return webClient({ indexFile: join(root, 'missing/index.html') });
			},
			{ code: 'ENOENT' },
		);
		for (const path of [
			'/api/missing',
			'/assets/missing',
			'/templates/extra',
			'/preview/a/b',
		]) {
			assert.equal(clientRoute(path), false);
		}
	});
});
