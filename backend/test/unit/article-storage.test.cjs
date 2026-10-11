const assert = require('node:assert/strict');
const {
	describe,
	it,
	beforeEach,
	afterEach,
} = require('mocha');
const files = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { randomUUID } = require('node:crypto');
const { ArticleRepository } = require('../../dist/app/lib/article-repository');
const { articleInput } = require('../../dist/app/lib/article-document');

function document(id = randomUUID()) {
	return {
		formatVersion: 1,
		id,
		type: 'article',
		name: '测试文章',
		title: '预览标题',
		summary: '',
		author: '作者',
		previewDate: '2026-10-10',
		content: '<h2 style="color:red">保存的正文</h2>',
		styleVersion: 1,
		status: 'draft',
		resources: [],
		createdAt: '2026-10-10T02:00:00.000Z',
		updatedAt: '2026-10-10T02:00:00.000Z',
		revision: 1,
	};
}

describe('article disk storage', () => {
	let directory;
	let repository;
	beforeEach(async () => {
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-article-storage-'));
		repository = new ArticleRepository(directory);
	});
	afterEach(async () => {
		await files.rm(directory, { recursive: true, force: true });
	});
	it('publishes a complete JSON document and reads it through a new repository instance', async () => {
		const saved = await repository.create(document());
		const source = await files.readFile(
			join(directory, 'articles', saved.id, 'article.json'),
			'utf8',
		);
		assert.deepEqual(JSON.parse(source), saved);
		assert.deepEqual(await new ArticleRepository(directory).read(saved.id), saved);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('serializes simultaneous conditional updates across independent service instances', async () => {
		const saved = await repository.create(document());
		const other = new ArticleRepository(directory);
		const results = await Promise.allSettled([
			repository.update(saved.id, { ...articleInput(saved), name: '第一个标签页' }, 1),
			other.update(saved.id, { ...articleInput(saved), name: '第二个标签页' }, 1),
		]);
		assert.equal(
			results.filter((result) => {
				return result.status === 'fulfilled';
			}).length,
			1,
		);
		assert.equal(
			results.find((result) => {
				return result.status === 'rejected';
			}).reason.code,
			'ARTICLE_CONFLICT',
		);
		const restored = await repository.read(saved.id);
		assert.equal(restored.revision, 2);
		assert.equal(restored.createdAt, saved.createdAt);
		assert.ok(Date.parse(restored.updatedAt) > Date.parse(saved.updatedAt));
	});
	it('a failed atomic replacement keeps old bytes, removes temporary files and releases the queue for retry', async () => {
		const saved = await repository.create(document());
		const path = join(directory, 'articles', saved.id, 'article.json');
		const old = await files.readFile(path, 'utf8');
		const broken = new ArticleRepository(directory, {
			...files,
			rename: async () => {
				throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
			},
		});
		await assert.rejects(
			broken.update(saved.id, { ...articleInput(saved), content: '<p>新内容</p>' }, 1),
			{ code: 'ENOSPC' },
		);
		assert.equal(await files.readFile(path, 'utf8'), old);
		assert.deepEqual(await files.readdir(join(directory, 'articles', saved.id)), [
			'article.json',
		]);
		assert.equal((await repository.update(saved.id, articleInput(saved), 1)).revision, 2);
	});
	it('a failed document publication never exposes a partial article', async () => {
		const saved = document();
		const broken = new ArticleRepository(directory, {
			...files,
			rename: async (from, to) => {
				if (to.endsWith(saved.id)) {
					throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
				}
				return files.rename(from, to);
			},
		});
		await assert.rejects(broken.create(saved), { code: 'ENOSPC' });
		assert.deepEqual(await files.readdir(join(directory, 'articles')), []);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
	it('rejects traversal and missing IDs without creating storage on reads', async () => {
		await assert.rejects(repository.read('../private'), { code: 'INVALID_PARAMETER' });
		await assert.rejects(repository.read(randomUUID()), { code: 'ARTICLE_NOT_FOUND' });
		assert.deepEqual(await files.readdir(directory), []);
	});
	it('refuses symbolic links for article files, directories and storage namespaces', async () => {
		const saved = await repository.create(document());
		const external = join(directory, 'outside.json');
		await files.writeFile(external, JSON.stringify(saved));
		const folder = join(directory, 'articles', saved.id);
		await files.rm(join(folder, 'article.json'));
		await files.symlink(external, join(folder, 'article.json'));
		await assert.rejects(repository.read(saved.id), { code: 'STORAGE_UNSAFE_PATH' });
		await files.rm(folder, { recursive: true });
		await files.symlink(directory, folder);
		await assert.rejects(repository.read(saved.id), { code: 'STORAGE_UNSAFE_PATH' });
		await files.rm(join(directory, 'articles'), { recursive: true });
		await files.symlink(directory, join(directory, 'articles'));
		await assert.rejects(repository.create(document()), { code: 'STORAGE_UNSAFE_PATH' });
		assert.equal(await files.readFile(external, 'utf8'), JSON.stringify(saved));
	});
	it('refuses corrupt, mismatched, template and unknown-version files without modifying them', async () => {
		const saved = await repository.create(document());
		const path = join(directory, 'articles', saved.id, 'article.json');
		for (const [value, code] of [
			['{invalid', 'INVALID_DOCUMENT'],
			[JSON.stringify({ ...saved, id: randomUUID() }), 'INVALID_DOCUMENT'],
			[JSON.stringify({ ...saved, type: 'template' }), 'INVALID_DOCUMENT'],
			[JSON.stringify({ ...saved, formatVersion: 2 }), 'UNSUPPORTED_DOCUMENT_VERSION'],
			[JSON.stringify({ ...saved, styleVersion: 2 }), 'UNSUPPORTED_DOCUMENT_VERSION'],
		]) {
			await files.writeFile(path, value);
			await assert.rejects(repository.read(saved.id), { code });
			assert.equal(await files.readFile(path, 'utf8'), value);
		}
	});
});
