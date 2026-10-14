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
const { randomUUID, createHash } = require('node:crypto');
const mm = require('egg-mock');
const { unzipSync } = require('fflate');
const { JSDOM } = require('jsdom');
const { imageBytes } = require('./helpers/image.cjs');
const {
	archiveManifestSchema,
	archiveDocumentSchema,
} = require('../dist/app/lib/archive-document');
const { articleInput } = require('../dist/app/lib/article-fields');

const input = {
	formatVersion: 1,
	type: 'article',
	name: '便携文章',
	title: '独立标题',
	summary: '文章摘要',
	author: '作者',
	previewDate: '2026-10-14',
	content: '<h2 style="color:red">正文标题</h2><p>未保存正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};
function binaryParser(response, callback) {
	const chunks = [];
	response.on('data', (chunk) => {
		chunks.push(chunk);
	});
	response.on('end', () => {
		callback(null, Buffer.concat(chunks));
	});
	response.on('error', callback);
}
function unpack(response, type = 'article') {
	assert.match(response.headers['content-type'], /^application\/zip/);
	assert.equal(response.headers['cache-control'], 'no-store');
	assert.equal(response.headers['x-content-type-options'], 'nosniff');
	assert.equal(response.headers['x-archive-format-version'], '1');
	const entries = unzipSync(response.body);
	const json = (path) => {
		return JSON.parse(Buffer.from(entries[path]).toString());
	};
	const manifest = archiveManifestSchema.parse(json('manifest.json'));
	const document = archiveDocumentSchema.parse(json(`${type}.json`));
	assert.equal(manifest.complete, true);
	assert.equal(manifest.documentType, type);
	assert.equal(document.deletedAt, null);
	assert.equal(document.revision, 1);
	for (const file of manifest.files) {
		assert.equal(file.size, entries[file.path].length);
		assert.equal(file.sha256, createHash('sha256').update(entries[file.path]).digest('hex'));
	}
	assert.deepEqual(
		Object.keys(entries).sort(),
		[
			'manifest.json',
			...manifest.files.map((file) => {
				return file.path;
			}),
		].sort(),
	);
	return { entries, manifest, document };
}
describe('portable document export API', () => {
	let directory;
	let app;
	let originalDirectory;
	async function write(path, body, expected = 200, binary = false, method = 'post') {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		const request = app.httpRequest()[method](path);
		if (path === '/api/archives/export' && expected === 200) {
			request.buffer(true).parse(binaryParser);
		}
		return request
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token)
			.set('Accept', 'application/json')
			.set('Content-Type', binary ? 'application/octet-stream' : 'application/json')
			.send(body)
			.expect(expected);
	}
	async function upload(format = 'png') {
		const bytes = await imageBytes(format);
		const { resource } = (await write('/api/images', bytes, 201, true)).body.data;
		return { resource, bytes };
	}
	async function savedZip(path) {
		return app.httpRequest().get(path).buffer(true).parse(binaryParser).expect(200);
	}
	before(async () => {
		originalDirectory = process.env.DATA_DIR;
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-archive-api-'));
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
	it('packages only referenced resources once, retains optimized image bytes and styles, and declares external dependencies', async () => {
		const image = await upload();
		const unused = await upload('gif');
		const html = `<h2 style="color:red">图片正文</h2><p style="text-align:center"><img src="/api/images/${image.resource.id}" width="240" alt="透明图"></p><p><img src="/api/images/${image.resource.id}" width="160"><img src="https://example.com/external.png"><img src="https://example.com/external.png"></p><script>unsafe()</script>`;
		const original = await files.readdir(join(directory, 'images'));
		const response = await write('/api/archives/export', {
			...input,
			content: html,
			resources: [image.resource, unused.resource],
		});
		const { entries, manifest, document } = unpack(response);
		assert.deepEqual(document.resources, [image.resource]);
		assert.deepEqual(Buffer.from(entries[image.resource.path]), image.bytes);
		assert.equal(entries[unused.resource.path], undefined);
		assert.deepEqual(manifest.externalImages, ['https://example.com/external.png']);
		assert.equal(response.headers['x-archive-images'], '1');
		assert.equal(response.headers['x-archive-external-images'], '1');
		assert.equal(document.content.includes('/api/images'), false);
		assert.equal(document.content.includes('script'), false);
		assert.equal((document.content.match(/src="images\//g) || []).length, 2);
		assert.match(document.content, /width="240"/);
		assert.match(document.content, /text-align:\s*center/);
		assert.match(Buffer.from(entries['styles.css']).toString(), /\.article-body.*font-family/);
		const dom = new JSDOM(Buffer.from(entries['preview.html']).toString());
		try {
			assert.equal(
				dom.window.document.querySelector('link').getAttribute('href'),
				'styles.css',
			);
			assert.equal(
				dom.window.document.querySelector('img').getAttribute('src'),
				image.resource.path,
			);
			assert.equal(dom.window.document.querySelector('title').textContent, input.title);
		} finally {
			dom.window.close();
		}
		assert.match(Buffer.from(entries['README.txt']).toString(), /外链图片：1.*仅保留 URL/);
		assert.deepEqual(await files.readdir(join(directory, 'images')), original);
	});
	it('exports current unsaved content without advancing or overwriting the saved article', async () => {
		const saved = (await write('/api/articles', input, 201)).body.data;
		const path = join(directory, 'articles', saved.id, 'article.json');
		const before = await files.readFile(path);
		const stat = await files.stat(path);
		const current = unpack(
			await write('/api/archives/export', {
				...articleInput(saved),
				content: '<p>导出未保存修改</p>',
			}),
		);
		const persisted = unpack(await savedZip(`/api/articles/${saved.id}/export`));
		assert.match(current.document.content, /未保存修改/);
		assert.match(persisted.document.content, /未保存正文/);
		assert.notEqual(current.document.id, saved.id);
		assert.notEqual(persisted.document.id, saved.id);
		assert.deepEqual(await files.readFile(path), before);
		assert.equal((await files.stat(path)).mtimeMs, stat.mtimeMs);
	});
	it('uses the shared format for templates, safely escaping title and filenames', async () => {
		const { document, entries, manifest } = unpack(
			await write('/api/archives/export', {
				...input,
				type: 'template',
				name: '模/板\n备份',
				title: '<img src=x onerror=alert(1)>',
				content: '<p>模板正文</p>',
			}),
			'template',
		);
		assert.equal(document.type, 'template');
		assert.equal(manifest.documentPath, 'template.json');
		assert.equal(entries['article.json'], undefined);
		const dom = new JSDOM(Buffer.from(entries['preview.html']).toString());
		try {
			assert.equal(dom.window.document.querySelectorAll('img').length, 0);
		} finally {
			dom.window.close();
		}
	});
	it('requires CSRF, known versions and strict exchange fields, refusing private draft/recovery identifiers', async () => {
		await app
			.httpRequest()
			.post('/api/archives/export')
			.set('Accept', 'application/json')
			.send(input)
			.expect(403);
		for (const fields of [
			{ formatVersion: 2 },
			{ styleVersion: 2 },
			{ type: 'article-draft' },
			{ sourceArticleId: randomUUID() },
			{ id: randomUUID() },
			{ deletedAt: new Date().toISOString() },
			{ recoveryId: randomUUID() },
		]) {
			const response = await write('/api/archives/export', { ...input, ...fields }, 400);
			assert.equal(response.body.error.code, 'INVALID_PARAMETER');
		}
	});
	it('refuses every unresolved local or temporary source instead of issuing a complete archive', async () => {
		for (const src of [
			'blob:http://localhost/missing',
			'data:image/png;base64,iVBORw0KGgo=',
			'file:///tmp/a.png',
			'images/a.png',
			`https://example.com/image.png#wf-image-import=${randomUUID()}`,
			`/api/images/${randomUUID()}`,
		]) {
			const response = await write(
				'/api/archives/export',
				{ ...input, content: `<p><img src="${src}"></p>` },
				422,
			);
			assert.equal(response.body.error.code, 'IMAGE_NOT_PERSISTED');
		}
	});
	it('reports all missing resources and never emits partial archive bytes', async () => {
		const first = (await upload()).resource;
		const second = (await upload()).resource;
		await files.rm(join(directory, first.path));
		await files.rm(join(directory, second.path));
		const response = await write(
			'/api/archives/export',
			{
				...input,
				resources: [first, second],
				content: `<p><img src="/api/images/${first.id}"><img src="/api/images/${second.id}"></p>`,
			},
			422,
		);
		assert.match(response.headers['content-type'], /json/);
		assert.equal(response.body.error.code, 'ARCHIVE_INCOMPLETE');
		assert.deepEqual(
			response.body.error.details.missing.map((item) => {
				return item.id;
			}),
			[first.id, second.id],
		);
		assert.equal(JSON.stringify(response.body).includes(directory), false);
	});
	it('does not trust forged descriptors, truncated files, resource symlinks or package paths', async () => {
		const { resource } = await upload();
		const send = (descriptor) => {
			return write(
				'/api/archives/export',
				{
					...input,
					resources: [descriptor],
					content: `<p><img src="/api/images/${resource.id}"></p>`,
				},
				422,
			);
		};
		assert.equal(
			(await send({ ...resource, width: resource.width + 1 })).body.error.code,
			'ARCHIVE_INCOMPLETE',
		);
		await files.writeFile(join(directory, resource.path), Buffer.from('short'));
		assert.equal((await send(resource)).body.error.code, 'ARCHIVE_INCOMPLETE');
		const other = (await upload()).resource;
		await files.rm(join(directory, resource.path));
		await files.symlink(join(directory, other.path), join(directory, resource.path));
		assert.equal(
			(await send(resource)).body.error.details.missing[0].code,
			'STORAGE_UNSAFE_PATH',
		);
		await write(
			'/api/archives/export',
			{ ...input, resources: [{ ...resource, path: '../outside.png' }] },
			400,
		);
	});
	it('honors missing/deleted saved articles and removes deployment deletion state on explicit deleted export', async () => {
		await app.httpRequest().get(`/api/articles/${randomUUID()}/export`).expect(404);
		await app.httpRequest().get('/api/articles/not-a-uuid/export').expect(400);
		const saved = (await write('/api/articles', input, 201)).body.data;
		await write(
			`/api/articles/${saved.id}`,
			{ revision: saved.revision },
			200,
			false,
			'delete',
		);
		await app.httpRequest().get(`/api/articles/${saved.id}/export`).expect(410);
		const result = unpack(await savedZip(`/api/articles/${saved.id}/export?deleted=true`));
		assert.equal(result.document.deletedAt, null);
		await app
			.httpRequest()
			.get(`/api/articles/${saved.id}/export?deleted=true&deleted=false`)
			.expect(400);
		const stored = JSON.parse(
			await files.readFile(join(directory, 'articles', saved.id, 'article.json')),
		);
		assert.ok(stored.deletedAt);
		assert.equal(stored.revision, 2);
	});
	it('verifies genuine image bytes before claiming completeness even when corrupted bytes retain the stored length', async () => {
		const { resource } = await upload();
		await files.writeFile(join(directory, resource.path), Buffer.alloc(resource.size));
		const response = await write(
			'/api/archives/export',
			{
				...input,
				resources: [resource],
				content: `<p><img src="/api/images/${resource.id}"></p>`,
			},
			422,
		);
		assert.equal(response.body.error.code, 'ARCHIVE_INCOMPLETE');
		assert.equal(response.body.error.details.missing[0].code, 'INVALID_IMAGE');
	});
	it('rejects oversized resource totals before reading image bytes and retains the CBS injection chain', async () => {
		const { resource } = await upload();
		const resources = Array.from({ length: 13 }, () => {
			const id = randomUUID();
			return {
				...resource,
				id,
				path: `images/${id}.png`,
				size: 10 * 1024 * 1024,
			};
		});
		let reads = 0;
		app.mockService('image', 'read', async () => {
			reads++;
			throw new Error('should not read');
		});
		const response = await write(
			'/api/archives/export',
			{
				...input,
				resources,
				content: resources
					.map((image) => {
						return `<img src="/api/images/${image.id}">`;
					})
					.join(''),
			},
			413,
		);
		assert.equal(response.body.error.code, 'ARCHIVE_TOO_LARGE');
		assert.equal(reads, 0);
		const ctx = app.mockContext();
		assert.equal(ctx.business.archive.ctx, ctx);
		assert.equal(ctx.business.archive.service.archive, ctx.service.archive);
	});
});
