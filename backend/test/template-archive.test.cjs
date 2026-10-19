const assert = require('node:assert/strict');
const {
	describe,
	it,
	before,
	after,
} = require('mocha');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const mm = require('egg-mock');
const { unzipSync } = require('fflate');
const { archiveFixture, mutateArchive } = require('./helpers/archive.cjs');
const { ArchiveRepository } = require('../dist/app/lib/archive-repository');
const { TemplateRepository } = require('../dist/app/lib/template-repository');
const { ArticleRepository } = require('../dist/app/lib/article-repository');
const { ImageRepository } = require('../dist/app/lib/image-repository');
const { unpackArchive } = require('../dist/app/lib/archive-unpack');
function binary(response, done) {
	const chunks = [];
	response.on('data', (chunk) => {
		return chunks.push(chunk);
	});
	response.on('end', () => {
		return done(null, Buffer.concat(chunks));
	});
	response.on('error', done);
}
describe('shared template package exchange', () => {
	let root, directory, previous, app;
	async function start(folder) {
		directory = join(root, folder);
		process.env.DATA_DIR = directory;
		app = mm.app({ baseDir: resolve(__dirname, '../dist'), framework: 'egg', env: 'unittest' });
		await app.ready();
	}
	before(async () => {
		previous = process.env.DATA_DIR;
		root = await fs.mkdtemp(join(tmpdir(), 'wechat-template-archive-'));
		await start('source');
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
			await fs.rm(root, { recursive: true, force: true });
		}
	});
	async function post(url, body, expected = 201, isBinary = false) {
		const auth = await app.httpRequest().get('/api/csrf-token').expect(200);
		let request = app
			.httpRequest()
			.post(url)
			.set('Cookie', auth.headers['set-cookie'])
			.set('x-csrf-token', auth.body.data.token);
		if (isBinary) {
			request = request.set('Content-Type', 'application/octet-stream');
		}
		if (url === '/api/archives/export' && expected === 200) {
			request = request.buffer(true).parse(binary);
		}
		return request.send(body).expect(expected);
	}
	async function seed() {
		const fixture = await archiveFixture({ type: 'template' });
		const image = await new ImageRepository(directory).upload(fixture.bytes);
		const doc = {
			...fixture.document,
			content: fixture.document.content.replaceAll(fixture.resource.id, image.id),
			resources: [image],
			revision: 1,
		};
		await new TemplateRepository(directory).create(doc);
		return { ...fixture, doc, image };
	}
	async function savedExport(doc, query = '', expected = 200) {
		let request = app.httpRequest().get(`/api/templates/${doc.id}/export${query}`);
		if (expected === 200) {
			request = request.buffer(true).parse(binary);
		}
		return request.expect(expected);
	}
	async function snapshot() {
		const hashes = {};
		async function visit(base) {
			for (const entry of await fs.readdir(base, { withFileTypes: true })) {
				const candidate = join(base, entry.name);
				if (entry.isDirectory()) {
					await visit(candidate);
				} else if (entry.isFile()) {
					hashes[candidate.slice(directory.length)] = createHash('sha256')
						.update(await fs.readFile(candidate))
						.digest('hex');
				}
			}
		}
		await visit(directory);
		return hashes;
	}
	it('exports click-time unsaved template HTML and metadata without saving its source or changing article files', async () => {
		const { doc } = await seed();
		const article = { ...doc, type: 'article', id: randomUUID() };
		await new ArticleRepository(directory).create(article);
		const before = await snapshot();
		const {
			id: _id,
			revision: _revision,
			createdAt: _createdAt,
			updatedAt: _updatedAt,
			deletedAt: _deletedAt,
			...editable
		} = doc;
		const result = await post(
			'/api/archives/export',
			{
				...editable,
				name: '未保存模板包',
				author: '未保存作者',
				content: doc.content + '<p>尚未保存的页尾</p>',
			},
			200,
		);
		const entries = unzipSync(result.body),
			manifest = JSON.parse(Buffer.from(entries['manifest.json'])),
			portable = JSON.parse(Buffer.from(entries['template.json']));
		assert.equal(manifest.documentType, 'template');
		assert.equal(manifest.documentPath, 'template.json');
		assert.equal(entries['article.json'], undefined);
		assert.match(portable.content, /尚未保存的页尾/);
		assert.match(portable.content, /src="images\//);
		assert.equal(portable.author, '未保存作者');
		assert.notEqual(portable.id, doc.id);
		assert.equal(portable.revision, 1);
		assert.deepEqual(await snapshot(), before);
	});
	it('imports a saved template into a fresh directory, previews its saved snapshot and creates an independent article after restart', async () => {
		const { doc, bytes } = await seed();
		const archive = (await savedExport(doc)).body;
		await app.close();
		await start('destination');
		const saved = (await post('/api/archives/import', archive, 201, true)).body.data;
		assert.equal(saved.type, 'template');
		assert.notEqual(saved.id, doc.id);
		assert.equal(saved.revision, 1);
		assert.equal(saved.deletedAt, null);
		assert.notEqual(saved.resources[0].id, doc.resources[0].id);
		assert.match(saved.content, /\/api\/images\//);
		assert.equal(saved.content.includes(doc.resources[0].id), false);
		assert.deepEqual(await fs.readFile(join(directory, saved.resources[0].path)), bytes);
		assert.deepEqual(
			(await app.httpRequest().get(`/api/templates/${saved.id}`).expect(200)).body.data,
			saved,
		);
		await app.httpRequest().get(`/api/articles/${saved.id}`).expect(404);
		assert.equal(
			(await app.httpRequest().get('/api/articles').expect(200)).body.data.articles.length,
			0,
		);
		await app.close();
		await start('destination');
		const created = (
			await post(`/api/templates/${saved.id}/articles`, {
				name: '导入模板创建的文章',
				revision: 1,
			})
		).body.data;
		assert.equal(created.type, 'article');
		assert.notEqual(created.id, saved.id);
		assert.equal(created.content, saved.content);
		assert.deepEqual(created.resources, saved.resources);
		assert.equal((await new TemplateRepository(directory).read(saved.id)).revision, 1);
	});
	it('repeated template imports create independent template and resource IDs and retain the previous copies', async () => {
		const fixture = await archiveFixture({
			type: 'template',
			format: 'gif',
			animated: true,
			height: 64,
		});
		const first = (await post('/api/archives/import', fixture.archive, 201, true)).body.data;
		const before = await snapshot();
		const second = (await post('/api/archives/import', fixture.archive, 201, true)).body.data;
		assert.notEqual(second.id, first.id);
		assert.notEqual(second.resources[0].id, first.resources[0].id);
		assert.equal(second.resources[0].frames, 2);
		assert.deepEqual(
			await fs.readFile(join(directory, first.resources[0].path)),
			fixture.bytes,
		);
		const after = await snapshot();
		for (const [file, hash] of Object.entries(before)) {
			assert.equal(after[file], hash);
		}
	});
	it('saved template export stays in its namespace and requires explicit deleted scope', async () => {
		const { doc } = await seed();
		const bytes = await fs.readFile(join(directory, 'templates', doc.id, 'template.json'));
		const result = await savedExport(doc);
		assert.match(result.headers['content-type'], /application\/zip/);
		assert.equal(
			JSON.parse(Buffer.from(unzipSync(result.body)['template.json'])).type,
			'template',
		);
		assert.deepEqual(
			await fs.readFile(join(directory, 'templates', doc.id, 'template.json')),
			bytes,
		);
		await app.httpRequest().get(`/api/articles/${doc.id}/export`).expect(404);
		await savedExport(doc, '?unknown=true', 400);
		await new TemplateRepository(directory).setDeleted(doc.id, 1, true);
		await savedExport(doc, '', 410);
		await savedExport(doc, '?deleted=true', 200);
	});
	it('exchanges an empty template and can create a blank article from it', async () => {
		const fixture = await archiveFixture({ type: 'template', image: false });
		const archive = mutateArchive(fixture.archive, ({ document }) => {
			document.content = '';
			document.title = '';
		});
		const saved = (await post('/api/archives/import', archive, 201, true)).body.data;
		assert.equal(saved.content, '');
		assert.deepEqual(saved.resources, []);
		const created = (
			await post(`/api/templates/${saved.id}/articles`, { name: '空白文章', revision: 1 })
		).body.data;
		assert.equal(created.content, '');
		await savedExport(saved);
	});
	it('rejects unknown versions, missing image bytes, corrupt ZIPs and forged type declarations without modifying either namespace', async () => {
		const fixture = await archiveFixture({ type: 'template' });
		const before = await snapshot();
		const unknown = mutateArchive(fixture.archive, ({ manifest }) => {
			manifest.formatVersion = 999;
		});
		const missing = mutateArchive(fixture.archive, ({ entries }) => {
			delete entries[fixture.resource.path];
		});
		const forged = mutateArchive(fixture.archive, ({ document }) => {
			document.type = 'article';
		});
		for (const archive of [unknown, missing, forged, Buffer.from('broken zip')]) {
			await post('/api/archives/import', archive, 422, true);
		}
		assert.deepEqual(await snapshot(), before);
	});
	it('refuses a template-to-article projection before resource publication', async () => {
		const fixture = await archiveFixture({ type: 'template' }),
			unpacked = await unpackArchive(fixture.archive),
			before = await snapshot();
		await assert.rejects(
			new ArchiveRepository(directory).restore(unpacked, (resources) => {
				return {
					...unpacked.document,
					type: 'article',
					id: randomUUID(),
					resources,
					content: `<img src="/api/images/${resources[0].id}">`,
				};
			}),
			{ code: 'INVALID_ARCHIVE_DOCUMENT' },
		);
		assert.deepEqual(await snapshot(), before);
		assert.deepEqual(await fs.readdir(join(directory, '.staging')), []);
	});
	it('rolls back newly published images if the template directory cannot be published', async () => {
		const fixture = await archiveFixture({ type: 'template' }),
			unpacked = await unpackArchive(fixture.archive),
			before = await snapshot();
		const broken = {
			...fs,
			rename: async () => {
				throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
			},
		};
		await assert.rejects(
			new ArchiveRepository(directory, broken).restore(unpacked, (resources) => {
				return {
					...unpacked.document,
					id: randomUUID(),
					revision: 1,
					resources,
					content: `<img src="/api/images/${resources[0].id}">`,
				};
			}),
			{ code: 'ENOSPC' },
		);
		assert.deepEqual(await snapshot(), before);
		assert.deepEqual(await fs.readdir(join(directory, '.staging')), []);
	});
	it('does not download an incomplete saved template package when a referenced local image is missing', async () => {
		const { doc, image } = await seed();
		const file = join(directory, 'templates', doc.id, 'template.json'),
			before = await fs.readFile(file);
		await fs.rm(join(directory, image.path));
		const result = await savedExport(doc, '', 422);
		assert.equal(result.body.error.code, 'ARCHIVE_INCOMPLETE');
		assert.deepEqual(await fs.readFile(file), before);
	});
	it('refuses a symbolic link for the template namespace without writing outside the data directory', async () => {
		const fixture = await archiveFixture({ type: 'template', image: false });
		const target = join(root, 'unsafe'),
			outside = join(root, 'outside');
		await fs.mkdir(target);
		await fs.mkdir(outside);
		await fs.symlink(outside, join(target, 'templates'));
		const unpacked = await unpackArchive(fixture.archive);
		await assert.rejects(
			new ArchiveRepository(target).restore(unpacked, () => {
				return { ...unpacked.document, id: randomUUID(), revision: 1 };
			}),
			{ code: 'STORAGE_UNSAFE_PATH' },
		);
		assert.deepEqual(await fs.readdir(outside), []);
	});
});
