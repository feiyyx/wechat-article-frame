const assert = require('node:assert/strict');
const {
	describe,
	it,
	beforeEach,
	afterEach,
} = require('mocha');
const files = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join, dirname } = require('node:path');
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
		deletedAt: null,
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
	it('returns an empty initial list without creating directories, but rejects a whole scan failure', async () => {
		assert.deepEqual(await repository.list(), { articles: [], issues: [] });
		assert.deepEqual(await files.readdir(directory), []);
		await repository.create(document());
		const broken = new ArticleRepository(directory, {
			...files,
			readdir: async () => {
				throw Object.assign(new Error('permission denied'), { code: 'EACCES' });
			},
		});
		await assert.rejects(broken.list(), { code: 'EACCES' });
	});
	it('rebuilds a stable metadata list from documents with no index or full content', async () => {
		const first = document('00000000-0000-4000-8000-000000000001');
		const second = document('00000000-0000-4000-8000-000000000002');
		const newest = { ...document(), updatedAt: '2026-10-11T00:00:00.000Z' };
		for (const value of [second, newest, first]) {
			await repository.create(value);
		}
		const result = await new ArticleRepository(directory).list();
		assert.deepEqual(
			result.articles.map((article) => {
				return article.id;
			}),
			[newest.id, first.id, second.id],
		);
		assert.equal(JSON.stringify(result).includes('保存的正文'), false);
		assert.equal(
			result.articles.some((article) => {
				return 'content' in article || 'resources' in article;
			}),
			false,
		);
		assert.deepEqual(await files.readdir(directory), ['.staging', 'articles']);
	});
	it('isolates corrupt, missing, mismatched and unsupported records and ignores staging and links', async () => {
		const healthy = await repository.create(document());
		const fixtures = [
			['{broken', 'INVALID_DOCUMENT'],
			[null, 'ARTICLE_NOT_FOUND'],
			[JSON.stringify({ ...document(), type: 'template' }), 'INVALID_DOCUMENT'],
			[JSON.stringify({ ...document(), formatVersion: 2 }), 'UNSUPPORTED_DOCUMENT_VERSION'],
			[JSON.stringify({ ...document(), styleVersion: 2 }), 'UNSUPPORTED_DOCUMENT_VERSION'],
			[JSON.stringify(document()), 'INVALID_DOCUMENT'],
		];
		const expected = [];
		for (const [source, code] of fixtures) {
			const id = randomUUID();
			const folder = join(directory, 'articles', id);
			await files.mkdir(folder);
			if (source !== null) {
				await files.writeFile(join(folder, 'article.json'), source);
			}
			expected.push({ id, code, source });
		}
		const articles = join(directory, 'articles');
		await files.mkdir(join(articles, '.staging'));
		await files.mkdir(join(articles, 'not-a-uuid'));
		await files.writeFile(join(articles, `.${randomUUID()}.tmp`), '{partial');
		await files.symlink(join(articles, healthy.id), join(articles, randomUUID()));
		const linkedFile = join(articles, randomUUID());
		await files.mkdir(linkedFile);
		await files.symlink(
			join(articles, healthy.id, 'article.json'),
			join(linkedFile, 'article.json'),
		);
		const result = await repository.list();
		assert.deepEqual(
			result.articles.map((article) => {
				return article.id;
			}),
			[healthy.id],
		);
		assert.deepEqual(
			result.issues.map(({ id, code }) => {
				return { id, code };
			}),
			expected
				.map(({ id, code }) => {
					return { id, code };
				})
				.sort((left, right) => {
					return left.id.localeCompare(right.id);
				}),
		);
		assert.deepEqual(await repository.read(healthy.id), healthy);
		for (const { id, source } of expected) {
			if (source !== null) {
				assert.equal(
					await files.readFile(join(articles, id, 'article.json'), 'utf8'),
					source,
				);
			}
		}
	});
	it('renames only the name and shares revision checks and atomic failure handling with body updates', async () => {
		const saved = await repository.create(document());
		const results = await Promise.allSettled([
			repository.rename(saved.id, '新名称', 1),
			new ArticleRepository(directory).update(
				saved.id,
				{ ...articleInput(saved), content: '<p>并发正文</p>' },
				1,
			),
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
		const previous = await repository.read(saved.id);
		const renamed = await repository.rename(saved.id, '仅改名称', previous.revision);
		assert.deepEqual(
			{
				...renamed,
				name: previous.name,
				updatedAt: previous.updatedAt,
				revision: previous.revision,
			},
			previous,
		);
		const source = await files.readFile(
			join(directory, 'articles', saved.id, 'article.json'),
			'utf8',
		);
		const broken = new ArticleRepository(directory, {
			...files,
			rename: async () => {
				throw Object.assign(new Error('full'), { code: 'ENOSPC' });
			},
		});
		await assert.rejects(broken.rename(saved.id, '失败名称', renamed.revision), {
			code: 'ENOSPC',
		});
		assert.equal(
			await files.readFile(join(directory, 'articles', saved.id, 'article.json'), 'utf8'),
			source,
		);
		assert.deepEqual(await files.readdir(join(directory, 'articles', saved.id)), [
			'article.json',
		]);
	});
	it('reads legacy files without rewriting them and reports invalid deletion timestamps separately', async () => {
		const saved = await repository.create(document());
		const path = join(directory, 'articles', saved.id, 'article.json');
		const legacy = { ...saved };
		delete legacy.deletedAt;
		const bytes = JSON.stringify(legacy);
		await files.writeFile(path, bytes);
		assert.equal((await repository.read(saved.id)).deletedAt, null);
		assert.equal((await repository.list()).articles[0].deletedAt, null);
		assert.equal(await files.readFile(path, 'utf8'), bytes);
		await repository.rename(saved.id, '旧文章正常改名', 1);
		assert.equal(JSON.parse(await files.readFile(path, 'utf8')).deletedAt, null);
		for (const deletedAt of ['bad', '2026-10-11T10:00:00+08:00', 1]) {
			const invalid = JSON.stringify({ ...saved, deletedAt });
			await files.writeFile(path, invalid);
			await assert.rejects(repository.read(saved.id), { code: 'INVALID_DOCUMENT' });
			assert.equal((await repository.list()).issues[0].code, 'INVALID_DOCUMENT');
			assert.equal(await files.readFile(path, 'utf8'), invalid);
		}
	});
	it('retains document paths, content and image files through soft deletion, restart and restoration', async () => {
		const saved = await repository.create(document());
		const imageFolder = join(directory, 'images');
		await files.mkdir(imageFolder);
		const image = join(imageFolder, `${randomUUID()}.png`);
		await files.writeFile(image, 'image pool fixture');
		const deleted = await repository.setDeleted(saved.id, 1, true);
		assert.equal(deleted.revision, 2);
		assert.equal(deleted.deletedAt, deleted.updatedAt);
		assert.deepEqual(
			{
				...deleted,
				deletedAt: null,
				updatedAt: saved.updatedAt,
				revision: 1,
			},
			saved,
		);
		assert.equal((await repository.list()).articles.length, 0);
		const restarted = new ArticleRepository(directory);
		assert.equal((await restarted.list(true)).articles[0].id, saved.id);
		await assert.rejects(restarted.read(saved.id), { code: 'ARTICLE_DELETED', status: 410 });
		assert.deepEqual(await restarted.read(saved.id, true), deleted);
		const restored = await restarted.setDeleted(saved.id, 2, false);
		assert.equal(restored.deletedAt, null);
		assert.equal(restored.revision, 3);
		assert.deepEqual({ ...restored, updatedAt: saved.updatedAt, revision: 1 }, saved);
		assert.equal((await restarted.list()).articles[0].id, saved.id);
		assert.deepEqual((await restarted.list(true)).articles, []);
		assert.equal(await files.readFile(image, 'utf8'), 'image pool fixture');
		assert.deepEqual(await files.readdir(join(directory, 'articles', saved.id)), [
			'article.json',
		]);
	});
	it('serializes deletion with body edits and rejects stale or deleted-target writes without implicit restoration', async () => {
		const saved = await repository.create(document());
		const other = new ArticleRepository(directory);
		const results = await Promise.allSettled([
			repository.setDeleted(saved.id, 1, true),
			other.update(saved.id, { ...articleInput(saved), content: '<p>旧标签页</p>' }, 1),
			other.rename(saved.id, '旧名称', 1),
		]);
		assert.equal(results[0].status, 'fulfilled');
		for (const result of results.slice(1)) {
			assert.equal(result.status, 'rejected');
			assert.equal(result.reason.code, 'ARTICLE_CONFLICT');
		}
		await assert.rejects(repository.update(saved.id, articleInput(saved), 2), {
			code: 'ARTICLE_DELETED',
		});
		await assert.rejects(repository.rename(saved.id, '无法改名', 2), {
			code: 'ARTICLE_DELETED',
		});
		await assert.rejects(
			repository.duplicate(saved.id, 2, (content) => {
				return content;
			}),
			{ code: 'ARTICLE_DELETED' },
		);
		const deleted = await repository.read(saved.id, true);
		assert.deepEqual(await repository.setDeleted(saved.id, 2, true), deleted);
		await assert.rejects(repository.setDeleted(saved.id, 1, true), {
			code: 'ARTICLE_CONFLICT',
		});
		const restored = await repository.setDeleted(saved.id, 2, false);
		assert.deepEqual(await repository.setDeleted(saved.id, 3, false), restored);
		await assert.rejects(repository.update(saved.id, articleInput(saved), 1), {
			code: 'ARTICLE_CONFLICT',
		});
		assert.equal((await repository.read(saved.id)).content, saved.content);
	});
	it('failed delete and restore replacements keep the previous bytes and allow retry', async () => {
		const saved = await repository.create(document());
		const path = join(directory, 'articles', saved.id, 'article.json');
		const broken = new ArticleRepository(directory, {
			...files,
			rename: async () => {
				throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
			},
		});
		for (const [revision, deleted] of [
			[1, true],
			[2, false],
		]) {
			const before = await files.readFile(path, 'utf8');
			await assert.rejects(broken.setDeleted(saved.id, revision, deleted), {
				code: 'ENOSPC',
			});
			assert.equal(await files.readFile(path, 'utf8'), before);
			assert.deepEqual(await files.readdir(join(directory, 'articles', saved.id)), [
				'article.json',
			]);
			assert.equal(
				(await repository.setDeleted(saved.id, revision, deleted)).revision,
				revision + 1,
			);
		}
	});
	it('only one competing restore succeeds and a stale save cannot overwrite the restored article', async () => {
		const saved = await repository.create(document());
		await repository.setDeleted(saved.id, 1, true);
		const other = new ArticleRepository(directory);
		const results = await Promise.allSettled([
			repository.setDeleted(saved.id, 2, false),
			other.setDeleted(saved.id, 2, false),
			other.update(saved.id, { ...articleInput(saved), content: '<p>旧内容覆盖</p>' }, 2),
		]);
		assert.equal(results[0].status, 'fulfilled');
		for (const result of results.slice(1)) {
			assert.equal(result.status, 'rejected');
			assert.equal(result.reason.code, 'ARTICLE_CONFLICT');
		}
		assert.equal((await repository.read(saved.id)).revision, 3);
		assert.equal((await repository.read(saved.id)).content, saved.content);
	});
	it('sorts the deleted list by deletion time with stable IDs independently of modification time', async () => {
		const first = await repository.create(document('00000000-0000-4000-8000-000000000001'));
		const second = await repository.create(document('00000000-0000-4000-8000-000000000002'));
		const newest = await repository.create(document());
		for (const [saved, deletedAt, updatedAt] of [
			[second, '2026-10-10T00:00:00.000Z', '2026-10-12T00:00:00.000Z'],
			[first, '2026-10-10T00:00:00.000Z', '2026-10-11T00:00:00.000Z'],
			[newest, '2026-10-11T00:00:00.000Z', '2026-10-11T00:00:00.000Z'],
		]) {
			await files.writeFile(
				join(directory, 'articles', saved.id, 'article.json'),
				JSON.stringify({ ...saved, deletedAt, updatedAt }),
			);
		}
		assert.deepEqual((await repository.list()).articles, []);
		assert.deepEqual(
			(await repository.list(true)).articles.map((article) => {
				return article.id;
			}),
			[newest.id, first.id, second.id],
		);
	});
	it('duplicates a revision into a complete independent document and failed publication never exposes half a copy', async () => {
		const saved = await repository.create({ ...document(), name: '长'.repeat(120) });
		const normalize = (content) => {
			return content;
		};
		const broken = new ArticleRepository(directory, {
			...files,
			rename: async (from, to) => {
				if (dirname(to) === join(directory, 'articles')) {
					throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
				}
				return files.rename(from, to);
			},
		});
		await assert.rejects(broken.duplicate(saved.id, 1, normalize), { code: 'ENOSPC' });
		assert.deepEqual(await files.readdir(join(directory, 'articles')), [saved.id]);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
		const copy = await repository.duplicate(saved.id, 1, normalize);
		assert.notEqual(copy.id, saved.id);
		assert.equal(copy.revision, 1);
		assert.equal(copy.name.length, 120);
		assert.equal(copy.deletedAt, null);
		assert.equal(copy.content, saved.content);
		assert.equal(copy.createdAt, copy.updatedAt);
		await repository.update(copy.id, { ...articleInput(copy), content: '<p>副本正文</p>' }, 1);
		assert.deepEqual(await repository.read(saved.id), saved);
		await assert.rejects(repository.duplicate(copy.id, 1, normalize), {
			code: 'ARTICLE_CONFLICT',
		});
	});
	it('does not turn a completed publication or soft deletion into a failure by cleaning an already moved temporary path', async () => {
		const strict = new ArticleRepository(directory, {
			...files,
			rm: async () => {
				throw new Error('must not clean a published path');
			},
		});
		const saved = await strict.create(document());
		assert.equal((await strict.setDeleted(saved.id, 1, true)).revision, 2);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
	});
});
