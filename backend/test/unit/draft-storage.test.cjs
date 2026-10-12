const assert = require('node:assert/strict');
const {
	describe,
	it,
	beforeEach,
	afterEach,
} = require('mocha');
const files = require('node:fs/promises');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
const { randomUUID } = require('node:crypto');
const { DraftRepository } = require('../../dist/app/lib/draft-repository');
const { ArticleRepository } = require('../../dist/app/lib/article-repository');
const { draftInput } = require('../../dist/app/lib/draft-fields');
const { articleInput } = require('../../dist/app/lib/article-fields');

function document(patch = {}) {
	return {
		formatVersion: 1,
		id: randomUUID(),
		type: 'article-draft',
		name: '',
		title: '草稿预览标题',
		summary: '摘要',
		author: '草稿作者',
		previewDate: '2026-10-11',
		content: '<p>独立的工作副本</p>',
		styleVersion: 1,
		status: 'draft',
		deletedAt: null,
		resources: [],
		sourceArticleId: null,
		sourceArticleRevision: null,
		createdAt: '2026-10-11T01:00:00.000Z',
		updatedAt: '2026-10-11T01:00:00.000Z',
		revision: 1,
		...patch,
	};
}

describe('independent working draft storage', () => {
	let directory;
	let repository;
	beforeEach(async () => {
		directory = await files.mkdtemp(join(tmpdir(), 'wechat-draft-storage-'));
		repository = new DraftRepository(directory);
	});
	afterEach(async () => {
		await files.rm(directory, { recursive: true, force: true });
	});
	it('publishes unnamed full snapshots in drafts and restores them through a new repository without creating an article', async () => {
		const saved = await repository.create(document());
		assert.deepEqual(await new DraftRepository(directory).read(saved.id), saved);
		assert.deepEqual(
			JSON.parse(
				await files.readFile(join(directory, 'drafts', saved.id, 'draft.json'), 'utf8'),
			),
			saved,
		);
		assert.deepEqual(await files.readdir(directory), ['.staging', 'drafts']);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
		const result = await repository.list();
		assert.equal(result.drafts[0].name, '');
		assert.equal('content' in result.drafts[0], false);
		assert.equal('resources' in result.drafts[0], false);
	});
	it('protects retained copies while healthy current drafts remain writable beside unrelated damaged files', async () => {
		const sourceId = randomUUID();
		const current = await repository.create(
			document({ sourceArticleId: sourceId, sourceArticleRevision: 1 }),
		);
		const retained = document({
			sourceArticleId: sourceId,
			sourceArticleRevision: 1,
			createdAt: '2026-10-10T01:00:00.000Z',
			updatedAt: '2026-10-10T01:00:00.000Z',
		});
		await files.mkdir(join(directory, 'drafts', retained.id));
		const path = join(directory, 'drafts', retained.id, 'draft.json');
		const bytes = JSON.stringify(retained);
		await files.writeFile(path, bytes);
		await assert.rejects(
			repository.update(
				retained.id,
				{ ...draftInput(retained), content: '<p>不能覆盖保留副本</p>' },
				1,
			),
			{ code: 'DRAFT_RETAINED' },
		);
		assert.equal(await files.readFile(path, 'utf8'), bytes);
		const broken = await repository.create(document());
		const brokenPath = join(directory, 'drafts', broken.id, 'draft.json');
		await files.writeFile(brokenPath, '{broken');
		const saved = await repository.update(
			current.id,
			{ ...draftInput(current), content: '<p>健康草稿仍可继续</p>' },
			1,
		);
		assert.equal(saved.revision, 2);
		assert.equal(await files.readFile(brokenPath, 'utf8'), '{broken');
		await repository.setDeleted(retained.id, 1, true);
		await assert.rejects(repository.update(retained.id, draftInput(retained), 2), {
			code: 'DRAFT_DELETED',
			status: 410,
		});
	});
	it('keeps article and draft namespaces distinct even when their UUIDs are equal', async () => {
		const draft = document();
		const { sourceArticleId, sourceArticleRevision, ...fields } = draft;
		const articles = new ArticleRepository(directory);
		const article = await articles.create({ ...fields, type: 'article', name: '来源文章' });
		const saved = await repository.create({
			...draft,
			sourceArticleId: article.id,
			sourceArticleRevision: 1,
		});
		await Promise.all([
			articles.update(
				article.id,
				{ ...articleInput(article), content: '<p>文章新内容</p>' },
				1,
			),
			repository.update(
				saved.id,
				{ ...draftInput(saved), content: '<p>工作副本新内容</p>' },
				1,
			),
		]);
		assert.equal((await articles.read(article.id)).content, '<p>文章新内容</p>');
		assert.equal((await repository.read(saved.id)).content, '<p>工作副本新内容</p>');
		assert.equal((await articles.list()).articles[0].type, 'article');
		assert.equal((await repository.list()).drafts[0].type, 'article-draft');
		assert.equal(sourceArticleId, null);
		assert.equal(sourceArticleRevision, null);
	});
	it('preserves a missing source reference and rejects rebasing or concurrent stale updates', async () => {
		const saved = await repository.create(
			document({ sourceArticleId: randomUUID(), sourceArticleRevision: 7 }),
		);
		const path = join(directory, 'drafts', saved.id, 'draft.json');
		const before = await files.readFile(path, 'utf8');
		await assert.rejects(
			repository.update(saved.id, { ...draftInput(saved), sourceArticleRevision: 8 }, 1),
			{ code: 'DRAFT_SOURCE_CHANGED' },
		);
		assert.equal(await files.readFile(path, 'utf8'), before);
		const results = await Promise.allSettled([
			repository.update(saved.id, { ...draftInput(saved), content: '<p>第一份修改</p>' }, 1),
			new DraftRepository(directory).update(
				saved.id,
				{ ...draftInput(saved), content: '<p>第二份修改</p>' },
				1,
			),
		]);
		assert.equal(results[0].status, 'fulfilled');
		assert.equal(results[1].status, 'rejected');
		assert.equal(results[1].reason.code, 'DRAFT_CONFLICT');
		const restored = await new DraftRepository(directory).read(saved.id);
		assert.equal(restored.sourceArticleId, saved.sourceArticleId);
		assert.equal(restored.sourceArticleRevision, 7);
		assert.equal(restored.revision, 2);
	});
	it('reports invalid source pairs, wrong types and unsupported files without touching them or healthy drafts', async () => {
		const healthy = await repository.create(document());
		const broken = await repository.create(document());
		const path = join(directory, 'drafts', broken.id, 'draft.json');
		for (const [patch, code] of [
			[{ sourceArticleId: randomUUID(), sourceArticleRevision: null }, 'INVALID_DOCUMENT'],
			[{ sourceArticleId: null, sourceArticleRevision: 1 }, 'INVALID_DOCUMENT'],
			[{ type: 'article' }, 'INVALID_DOCUMENT'],
			[{ id: randomUUID() }, 'INVALID_DOCUMENT'],
			[{ deletedAt: 'invalid' }, 'INVALID_DOCUMENT'],
			[{ formatVersion: 99 }, 'UNSUPPORTED_DOCUMENT_VERSION'],
		]) {
			const bytes = JSON.stringify({ ...broken, ...patch });
			await files.writeFile(path, bytes);
			await assert.rejects(repository.read(broken.id), { code });
			const result = await repository.list();
			assert.equal(result.drafts.length, 1);
			assert.equal(result.drafts[0].id, healthy.id);
			assert.equal(result.issues[0].code, code);
			assert.equal(await files.readFile(path, 'utf8'), bytes);
		}
	});
	it('retains source files and the image pool through draft deletion and restoration', async () => {
		const saved = await repository.create(
			document({ sourceArticleId: randomUUID(), sourceArticleRevision: 1 }),
		);
		await files.mkdir(join(directory, 'images'));
		const image = join(directory, 'images', `${randomUUID()}.png`);
		await files.writeFile(image, 'shared image pool fixture');
		const deleted = await repository.setDeleted(saved.id, 1, true);
		await assert.rejects(repository.read(saved.id), { code: 'DRAFT_DELETED', status: 410 });
		await assert.rejects(repository.update(saved.id, draftInput(saved), 2), {
			code: 'DRAFT_DELETED',
		});
		assert.deepEqual(await repository.setDeleted(saved.id, 2, true), deleted);
		assert.equal((await repository.list()).drafts.length, 0);
		assert.equal((await repository.list(true)).drafts[0].id, saved.id);
		const restored = await new DraftRepository(directory).setDeleted(saved.id, 2, false);
		assert.equal(restored.revision, 3);
		assert.equal(restored.content, saved.content);
		assert.equal(restored.sourceArticleId, saved.sourceArticleId);
		assert.equal(await files.readFile(image, 'utf8'), 'shared image pool fixture');
		assert.deepEqual(await files.readdir(join(directory, 'drafts', saved.id)), ['draft.json']);
	});
	it('failed publication and atomic replacement leave no partial records and retain old bytes for retry', async () => {
		const candidate = document();
		const broken = new DraftRepository(directory, {
			...files,
			rename: async () => {
				throw Object.assign(new Error('disk full'), { code: 'ENOSPC' });
			},
		});
		await assert.rejects(broken.create(candidate), { code: 'ENOSPC' });
		assert.deepEqual(await files.readdir(join(directory, 'drafts')), []);
		assert.deepEqual(await files.readdir(join(directory, '.staging')), []);
		const saved = await repository.create(candidate);
		const path = join(directory, 'drafts', saved.id, 'draft.json');
		const before = await files.readFile(path, 'utf8');
		await assert.rejects(
			broken.update(saved.id, { ...draftInput(saved), content: '<p>不能落盘的修改</p>' }, 1),
			{ code: 'ENOSPC' },
		);
		await assert.rejects(broken.setDeleted(saved.id, 1, true), { code: 'ENOSPC' });
		assert.equal(await files.readFile(path, 'utf8'), before);
		assert.deepEqual(await files.readdir(join(directory, 'drafts', saved.id)), ['draft.json']);
		const deleted = await repository.setDeleted(saved.id, 1, true);
		const deletedBytes = await files.readFile(path, 'utf8');
		await assert.rejects(broken.setDeleted(saved.id, deleted.revision, false), {
			code: 'ENOSPC',
		});
		assert.equal(await files.readFile(path, 'utf8'), deletedBytes);
		assert.equal((await repository.setDeleted(saved.id, deleted.revision, false)).revision, 3);
	});
	it('refuses traversal and symlinked draft files or namespaces, and never initializes storage during reads', async () => {
		await assert.rejects(repository.read('../private'), { code: 'INVALID_PARAMETER' });
		await assert.rejects(repository.read(randomUUID()), { code: 'DRAFT_NOT_FOUND' });
		assert.deepEqual(await files.readdir(directory), []);
		const saved = await repository.create(document());
		const external = join(directory, 'outside.json');
		await files.writeFile(external, JSON.stringify(saved));
		const folder = join(directory, 'drafts', saved.id);
		await files.rm(join(folder, 'draft.json'));
		await files.symlink(external, join(folder, 'draft.json'));
		await assert.rejects(repository.read(saved.id), { code: 'STORAGE_UNSAFE_PATH' });
		assert.deepEqual((await repository.list()).drafts, []);
		await files.rm(join(directory, 'drafts'), { recursive: true });
		await files.symlink(directory, join(directory, 'drafts'));
		await assert.rejects(repository.create(document()), { code: 'STORAGE_UNSAFE_PATH' });
		assert.equal(await files.readFile(external, 'utf8'), JSON.stringify(saved));
	});
});
