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
const { randomUUID } = require('node:crypto');
const mm = require('egg-mock');
const { articleInput } = require('../dist/app/lib/article-fields');
const { draftInput } = require('../dist/app/lib/draft-fields');
const { imageLimits } = require('../dist/app/lib/image-resource');
const { imageBytes } = require('./helpers/image.cjs');

const input = {
	formatVersion: 1,
	type: 'article',
	name: '含图文章',
	title: '图片标题',
	summary: '',
	author: '',
	previewDate: null,
	content: '<p>图片正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};

describe('image upload and document reference API', () => {
	let directory;
	let app;
	let originalDirectory;
	async function start() {
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	}
	async function write(method, path, body, expected, binary = false) {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		const request = app.httpRequest()[method](path);
		return request
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token)
			.set('Accept', 'application/json')
			.set('Content-Type', binary ? 'application/octet-stream' : 'application/json')
			.send(body)
			.expect(expected);
	}
	async function upload(format = 'png', options) {
		const bytes = await imageBytes(format, options);
		return { ...(await write('post', '/api/images', bytes, 201, true)).body.data, bytes };
	}
	function withImage(resource, content) {
		return {
			...input,
			content:
				content ??
				`<p>持久化图片<img src="/api/images/${resource.id}" style="width:320px;height:auto" alt="透明图片"></p>`,
			resources: [resource],
		};
	}
	before(async () => {
		originalDirectory = process.env.DATA_DIR;
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-image-api-'));
		process.env.DATA_DIR = directory;
		await start();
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
	it('uses request-scoped CBS and publishes only image bytes plus server-selected metadata', async () => {
		const ctx = app.mockContext({}, { mockCtxStorage: false, reuseCtxStorage: false });
		assert.equal(ctx.business.image.ctx, ctx);
		assert.equal(ctx.business.image.service.image, ctx.service.image);
		const { resource, url, bytes } = await upload();
		assert.equal(url, `/api/images/${resource.id}`);
		assert.match(resource.path, /^images\/[0-9a-f-]+\.png$/);
		assert.equal(resource.size, bytes.length);
		const read = await app.httpRequest().get(url).expect(200);
		assert.deepEqual(read.body, bytes);
		assert.match(read.headers['content-type'], /^image\/png/);
		assert.equal(read.headers['x-content-type-options'], 'nosniff');
		assert.equal(read.headers['cache-control'], 'private, max-age=31536000, immutable');
		assert.equal(read.headers['content-disposition'], `inline; filename="${resource.id}.png"`);
		assert.deepEqual(await files.readFile(join(directory, resource.path)), bytes);
		assert.deepEqual(
			JSON.parse(await files.readFile(join(directory, 'images', `${resource.id}.json`))),
			resource,
		);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('requires CSRF for binary uploads and rejects wrong media types, malformed bytes and oversized requests', async () => {
		const bytes = await imageBytes();
		const csrf = await app
			.httpRequest()
			.post('/api/images')
			.set('Accept', 'application/json')
			.set('Content-Type', 'application/octet-stream')
			.send(bytes)
			.expect(403);
		assert.equal(csrf.body.error.code, 'HTTP_403');
		assert.equal(
			(await write('post', '/api/images', { bytes: 'not binary' }, 415)).body.error.code,
			'INVALID_IMAGE_REQUEST',
		);
		assert.equal(
			(await write('post', '/api/images', Buffer.from('<svg/>'), 422, true)).body.error.code,
			'INVALID_IMAGE',
		);
		assert.equal(
			(
				await write(
					'post',
					'/api/images',
					Buffer.alloc(imageLimits.outputBytes + 1),
					413,
					true,
				)
			).body.error.code,
			'IMAGE_TOO_LARGE',
		);
	});
	it('returns a complete reusable resource descriptor without caching, uploading or exposing bytes', async () => {
		const { resource, bytes } = await upload();
		const original = await files.readdir(join(directory, 'images'));
		const response = await app
			.httpRequest()
			.get(`/api/images/${resource.id.toUpperCase()}/metadata`)
			.expect(200);
		assert.deepEqual(response.body, { success: true, data: resource });
		assert.equal(response.headers['cache-control'], 'no-store');
		assert.match(response.headers['content-type'], /^application\/json/);
		assert.deepEqual(await files.readdir(join(directory, 'images')), original);
		assert.deepEqual(await files.readFile(join(directory, resource.path)), bytes);
		assert.equal(JSON.stringify(response.body).includes(directory), false);
	});
	it('refuses metadata reuse for missing, incomplete, forged or unsafe resource files', async () => {
		await app.httpRequest().get('/api/images/not-a-uuid/metadata').expect(400);
		await app.httpRequest().get('/api/images/%2e%2e%2fsecret/metadata').expect(400);
		await app.httpRequest().get(`/api/images/${randomUUID()}/metadata`).expect(404);
		const missing = (await upload()).resource;
		await files.rm(join(directory, missing.path));
		const missingResponse = await app
			.httpRequest()
			.get(`/api/images/${missing.id}/metadata`)
			.expect(404);
		assert.equal(missingResponse.body.error.code, 'IMAGE_NOT_FOUND');
		const incomplete = (await upload()).resource;
		await files.writeFile(join(directory, incomplete.path), Buffer.from('short'));
		const incompleteResponse = await app
			.httpRequest()
			.get(`/api/images/${incomplete.id}/metadata`)
			.expect(422);
		assert.equal(incompleteResponse.body.error.code, 'INVALID_IMAGE_RESOURCE');
		const forged = (await upload()).resource;
		await files.writeFile(
			join(directory, 'images', `${forged.id}.json`),
			JSON.stringify({ ...forged, path: '../outside.png' }),
		);
		const forgedResponse = await app
			.httpRequest()
			.get(`/api/images/${forged.id}/metadata`)
			.expect(422);
		assert.equal(forgedResponse.body.error.code, 'INVALID_IMAGE_RESOURCE');
		const unsafe = (await upload()).resource;
		await files.rm(join(directory, unsafe.path));
		await files.symlink(join(directory, incomplete.path), join(directory, unsafe.path));
		const unsafeResponse = await app
			.httpRequest()
			.get(`/api/images/${unsafe.id}/metadata`)
			.expect(503);
		assert.equal(unsafeResponse.body.error.code, 'STORAGE_UNSAFE_PATH');
		assert.equal(JSON.stringify(unsafeResponse.body).includes(directory), false);
	});
	it('retains animated bytes and permits long narrow images within the documented pixel bounds', async () => {
		for (const format of ['gif', 'webp']) {
			const { resource, url, bytes } = await upload(format, { animated: true });
			assert.equal(resource.frames, 2);
			assert.equal(resource.height, 16);
			assert.deepEqual((await app.httpRequest().get(url).expect(200)).body, bytes);
		}
		const { resource } = await upload('png', { width: 10, height: 10000 });
		assert.equal(resource.width, 10);
		assert.equal(resource.height, 10000);
	});
	it('persists stable references in articles and drafts and reopens identical resources after restart', async () => {
		const { resource, url, bytes } = await upload();
		const article = (await write('post', '/api/articles', withImage(resource), 201)).body.data;
		const draft = (
			await write(
				'post',
				'/api/drafts',
				{
					...withImage(resource),
					type: 'article-draft',
					name: '',
					sourceArticleId: null,
					sourceArticleRevision: null,
				},
				201,
			)
		).body.data;
		assert.deepEqual(article.resources, [resource]);
		assert.deepEqual(draft.resources, [resource]);
		await app.close();
		await start();
		assert.deepEqual(
			(await app.httpRequest().get(`/api/articles/${article.id}`).expect(200)).body.data,
			article,
		);
		assert.deepEqual(
			(await app.httpRequest().get(`/api/drafts/${draft.id}`).expect(200)).body.data,
			draft,
		);
		assert.deepEqual((await app.httpRequest().get(url).expect(200)).body, bytes);
	});
	it('keeps shared images intact when sources are copied, edited, soft-deleted and restored', async () => {
		const { resource, url, bytes } = await upload();
		const article = (await write('post', '/api/articles', withImage(resource), 201)).body.data;
		const copy = (
			await write('post', `/api/articles/${article.id}/duplicate`, { revision: 1 }, 201)
		).body.data;
		const draft = (
			await write(
				'post',
				'/api/drafts',
				{
					...withImage(resource),
					type: 'article-draft',
					sourceArticleId: article.id,
					sourceArticleRevision: 1,
				},
				201,
			)
		).body.data;
		assert.deepEqual(copy.resources, [resource]);
		await write(
			'put',
			`/api/articles/${article.id}`,
			{
				...articleInput(article),
				resources: [],
				content: '<p>原文移除图片</p>',
				revision: 1,
			},
			200,
		);
		await write('delete', `/api/articles/${article.id}`, { revision: 2 }, 200);
		await write('delete', `/api/drafts/${draft.id}`, { revision: 1 }, 200);
		assert.deepEqual((await app.httpRequest().get(url).expect(200)).body, bytes);
		assert.deepEqual(
			(await app.httpRequest().get(`/api/articles/${copy.id}`).expect(200)).body.data
				.resources,
			[resource],
		);
		await write('post', `/api/drafts/${draft.id}/restore`, { revision: 2 }, 200);
		assert.deepEqual(
			(await app.httpRequest().get(`/api/drafts/${draft.id}`).expect(200)).body.data
				.resources,
			[resource],
		);
		assert.deepEqual((await app.httpRequest().get(url).expect(200)).body, bytes);
	});
	it('rejects mismatched, duplicate, forged and incomplete references while keeping the previous save unchanged', async () => {
		const { resource } = await upload();
		const article = (await write('post', '/api/articles', withImage(resource), 201)).body.data;
		const original = await files.readFile(
			join(directory, 'articles', article.id, 'article.json'),
		);
		const missingId = randomUUID();
		for (const [patch, status, code] of [
			[{ resources: [] }, 422, 'IMAGE_NOT_PERSISTED'],
			[{ content: '<p>无图片</p>' }, 422, 'IMAGE_NOT_PERSISTED'],
			[{ resources: [resource, resource] }, 400, 'INVALID_PARAMETER'],
			[{ resources: [{ ...resource, path: '../secret.png' }] }, 400, 'INVALID_PARAMETER'],
			[
				{ resources: [{ ...resource, size: resource.size + 1 }] },
				422,
				'INVALID_IMAGE_RESOURCE',
			],
			[
				{
					resources: [{ ...resource, id: missingId, path: `images/${missingId}.png` }],
					content: `<img src="/api/images/${missingId}">`,
				},
				404,
				'IMAGE_NOT_FOUND',
			],
			[
				{ content: '<img src="blob:https://example.com/pending">', resources: [] },
				422,
				'IMAGE_NOT_PERSISTED',
			],
		]) {
			const result = await write(
				'put',
				`/api/articles/${article.id}`,
				{ ...articleInput(article), ...patch, revision: 1 },
				status,
			);
			assert.equal(result.body.error.code, code);
			assert.deepEqual(
				await files.readFile(join(directory, 'articles', article.id, 'article.json')),
				original,
			);
		}
	});
	it('validates image manifests when updating and explicitly overwriting working drafts', async () => {
		const { resource } = await upload();
		const article = (await write('post', '/api/articles', input, 201)).body.data;
		const initial = {
			...input,
			type: 'article-draft',
			sourceArticleId: article.id,
			sourceArticleRevision: 1,
		};
		const draft = (await write('post', '/api/drafts', initial, 201)).body.data;
		const contents = { ...draftInput(draft), ...withImage(resource), type: 'article-draft' };
		const updated = (
			await write('put', `/api/drafts/${draft.id}`, { ...contents, revision: 1 }, 200)
		).body.data;
		assert.deepEqual(updated.resources, [resource]);
		await write(
			'put',
			`/api/drafts/${draft.id}/overwrite`,
			{ ...contents, resources: [], revision: 2 },
			422,
		);
		const overwritten = (
			await write(
				'put',
				`/api/drafts/${draft.id}/overwrite`,
				{ ...contents, revision: 2 },
				200,
			)
		).body.data;
		assert.equal(overwritten.revision, 3);
		assert.deepEqual(overwritten.resources, [resource]);
	});
	it('checks revision conflicts before image availability and refuses copies with missing immutable resources', async () => {
		const { resource } = await upload();
		const article = (await write('post', '/api/articles', withImage(resource), 201)).body.data;
		const draft = (
			await write(
				'post',
				'/api/drafts',
				{
					...withImage(resource),
					type: 'article-draft',
					sourceArticleId: null,
					sourceArticleRevision: null,
				},
				201,
			)
		).body.data;
		await write(
			'put',
			`/api/articles/${article.id}`,
			{ ...articleInput(article), revision: 1 },
			200,
		);
		await write('put', `/api/drafts/${draft.id}`, { ...draftInput(draft), revision: 1 }, 200);
		await files.rm(join(directory, resource.path));
		assert.equal(
			(
				await write(
					'put',
					`/api/articles/${article.id}`,
					{ ...articleInput(article), revision: 1 },
					409,
				)
			).body.error.code,
			'ARTICLE_CONFLICT',
		);
		assert.equal(
			(
				await write(
					'put',
					`/api/drafts/${draft.id}`,
					{ ...draftInput(draft), revision: 1 },
					409,
				)
			).body.error.code,
			'DRAFT_CONFLICT',
		);
		const before = await files.readdir(join(directory, 'articles'));
		await write('post', `/api/articles/${article.id}/duplicate`, { revision: 2 }, 404);
		assert.deepEqual(await files.readdir(join(directory, 'articles')), before);
	});
	it('never exposes directories or follows arbitrary image paths and returns safe storage errors', async () => {
		await app.httpRequest().get('/api/images/not-a-uuid').expect(400);
		await app.httpRequest().get(`/api/images/${randomUUID()}`).expect(404);
		await app.httpRequest().get('/images/anything.png').expect(404);
		await app.httpRequest().get('/api/images/%2e%2e%2fsecret').expect(400);
		const invalidRoot = join(directory, 'not-a-directory');
		await files.writeFile(invalidRoot, 'fixture');
		const previous = app.config.storage.directory;
		try {
			app.config.storage.directory = invalidRoot;
			const result = await write('post', '/api/images', await imageBytes(), 503, true);
			assert.equal(result.body.error.code, 'IMAGE_STORAGE_ERROR');
			assert.equal(JSON.stringify(result.body).includes(directory), false);
		} finally {
			app.config.storage.directory = previous;
		}
	});
});
