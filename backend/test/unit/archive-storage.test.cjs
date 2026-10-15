const assert = require('node:assert/strict');
const {
	describe,
	beforeEach,
	afterEach,
	it,
} = require('mocha');
const files = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { archiveFixture, mutateArchive } = require('../helpers/archive.cjs');
const { unpackArchive } = require('../../dist/app/lib/archive-unpack');
const { ArchiveRepository } = require('../../dist/app/lib/archive-repository');
const { ArticleRepository } = require('../../dist/app/lib/article-repository');
const { ImageRepository } = require('../../dist/app/lib/image-repository');

function project(source) {
	return (resources) => {
		const now = new Date().toISOString();
		return {
			...source,
			type: 'article',
			id: randomUUID(),
			revision: 1,
			deletedAt: null,
			createdAt: now,
			updatedAt: now,
			resources,
			content: `<p>导入图片<img src="/api/images/${resources[0].id}"></p>`,
		};
	};
}
describe('staged archive resource and document publication', () => {
	let directory;
	let fixture;
	let unpacked;
	let article;
	let oldImage;
	beforeEach(async () => {
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-archive-storage-'));
		fixture = await archiveFixture();
		unpacked = await unpackArchive(fixture.archive);
		oldImage = await new ImageRepository(directory).upload(fixture.bytes);
		article = await new ArticleRepository(directory).create({
			...fixture.document,
			resources: [oldImage],
			content: `<p><img src="/api/images/${oldImage.id}"></p>`,
		});
	});
	afterEach(async () => {
		await files.rm(directory, { force: true, recursive: true });
	});
	async function unchanged() {
		assert.deepEqual(await new ArticleRepository(directory).read(article.id), article);
		assert.deepEqual(await files.readFile(join(directory, oldImage.path)), fixture.bytes);
		assert.deepEqual(
			(await new ArticleRepository(directory).list()).articles.map((item) => {
				return item.id;
			}),
			[article.id],
		);
		assert.deepEqual(
			(await files.readdir(join(directory, 'images'))).sort(),
			[oldImage.path.slice(7), `${oldImage.id}.json`].sort(),
		);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	}
	it('stages all validated bytes and cleaned JSON before publishing images, then exposes a complete new article', async () => {
		let links = 0;
		const io = {
			...files,
			link: async (from, to) => {
				assert.equal((await new ArticleRepository(directory).list()).articles.length, 1);
				const stage = (await files.readdir(join(directory, '.staging'))).find((item) => {
					return item.startsWith('import-');
				});
				const names = await files.readdir(join(directory, '.staging', stage));
				assert.ok(names.includes('article.json'));
				assert.equal(names.length, 3);
				links++;
				return files.link(from, to);
			},
		};
		const saved = await new ArchiveRepository(directory, io).restore(
			unpacked,
			project(unpacked.document),
		);
		assert.equal(links, 2);
		assert.notEqual(saved.id, article.id);
		assert.notEqual(saved.resources[0].id, oldImage.id);
		assert.notEqual(saved.resources[0].id, fixture.resource.id);
		assert.deepEqual(await new ArticleRepository(directory).read(saved.id), saved);
		assert.deepEqual(
			(await new ImageRepository(directory).read(saved.resources[0].id, true)).bytes,
			fixture.bytes,
		);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('validates real bytes before any publication and cleans a failed staged resource', async () => {
		const invalid = mutateArchive(fixture.archive, ({ entries }) => {
			entries[fixture.resource.path] = Buffer.alloc(fixture.bytes.length);
		});
		await assert.rejects(
			new ArchiveRepository(directory).restore(
				await unpackArchive(invalid),
				project(unpacked.document),
			),
			{ code: 'ARCHIVE_INVALID_RESOURCE' },
		);
		await unchanged();
	});
	it('a staging document write failure preserves every prior document and image', async () => {
		const io = {
			...files,
			open: async (path, ...args) => {
				if (path.includes('import-') && path.endsWith('article.json')) {
					throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
				}
				return files.open(path, ...args);
			},
		};
		await assert.rejects(
			new ArchiveRepository(directory, io).restore(unpacked, project(unpacked.document)),
			{ code: 'ENOSPC' },
		);
		await unchanged();
	});
	it('failed metadata publication rolls back only the newly linked binary, never old shared resources', async () => {
		const io = {
			...files,
			link: async (from, to) => {
				if (to.endsWith('.json')) {
					throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
				}
				return files.link(from, to);
			},
		};
		await assert.rejects(
			new ArchiveRepository(directory, io).restore(unpacked, project(unpacked.document)),
			{ code: 'ENOSPC' },
		);
		await unchanged();
	});
	it('a failed final document publication removes new resources without exposing a partial article', async () => {
		const io = {
			...files,
			rename: async (from, to) => {
				if (to.startsWith(join(directory, 'articles') + '/')) {
					throw Object.assign(new Error('publication failed'), { code: 'EIO' });
				}
				return files.rename(from, to);
			},
		};
		await assert.rejects(
			new ArchiveRepository(directory, io).restore(unpacked, project(unpacked.document)),
			{ code: 'EIO' },
		);
		await unchanged();
	});
	it('exclusive resource links cannot replace a same-name existing file, including when publication races', async () => {
		let reserved;
		const io = {
			...files,
			link: async (from, to) => {
				if (!reserved) {
					reserved = to;
					await files.writeFile(to, 'reserved by another operation');
				}
				return files.link(from, to);
			},
		};
		await assert.rejects(
			new ArchiveRepository(directory, io).restore(unpacked, project(unpacked.document)),
			{ code: 'EEXIST' },
		);
		assert.equal(await files.readFile(reserved, 'utf8'), 'reserved by another operation');
		assert.equal((await new ArticleRepository(directory).list()).articles.length, 1);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	for (const folder of ['images', 'articles', '.staging']) {
		it(`refuses a symbolic link for the ${folder} namespace without writing outside the data root`, async () => {
			const outside = join(directory, 'outside');
			await files.mkdir(outside);
			await files.writeFile(join(outside, 'keep'), 'original');
			await files.rename(join(directory, folder), join(directory, `original-${folder}`));
			await files.symlink(outside, join(directory, folder));
			await assert.rejects(
				new ArchiveRepository(directory).restore(unpacked, project(unpacked.document)),
				{ code: 'STORAGE_UNSAFE_PATH' },
			);
			assert.deepEqual(await files.readdir(outside), ['keep']);
			assert.equal(await files.readFile(join(outside, 'keep'), 'utf8'), 'original');
		});
	}
	it('cleanup failure after successful publication still returns the readable complete article', async () => {
		const io = {
			...files,
			rm: async (path, options) => {
				if (String(path).includes('import-')) {
					throw Object.assign(new Error('cleanup denied'), { code: 'EPERM' });
				}
				return files.rm(path, options);
			},
		};
		const saved = await new ArchiveRepository(directory, io).restore(
			unpacked,
			project(unpacked.document),
		);
		assert.deepEqual(await new ArticleRepository(directory).read(saved.id), saved);
		assert.deepEqual(
			(await new ImageRepository(directory).read(saved.resources[0].id)).bytes,
			fixture.bytes,
		);
	});
});
