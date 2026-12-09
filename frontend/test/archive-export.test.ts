import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory } from 'vue-router';
import App from '../src/app';
import { createAppRouter } from '../src/router';
import { useEditorDraftStore } from '../src/store/editor.store';
import { useImageStore } from '../src/store/image.store';
import { exportCurrentDocument, exportSavedArticle } from '../src/request/archive';
import { downloadArchive } from '../src/component/editor/archive-download';
import { downloadBodyBackup } from '../src/component/editor/editor-backup';
import { compressImage } from '../src/component/editor/image-compression';
import { uploadImage } from '../src/request/image';
import { trackImageImport, resolveImageImport } from '../src/component/editor/image-imports';
import type { ImageResource } from '../../backend/app/lib/image-resource';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import type { DraftDocument } from '../../backend/app/lib/draft-document';
import { fetchMock, healthyResponse } from './setup';
import { articleMetadata } from '../../backend/app/lib/article-fields';

jest.mock('../src/request/archive');
jest.mock('../src/component/editor/archive-download', () => {
	return {
		...jest.requireActual<object>('../src/component/editor/archive-download'),
		downloadArchive: jest.fn(),
	};
});
jest.mock('../src/component/editor/editor-backup');
jest.mock('../src/component/editor/image-compression');
jest.mock('../src/request/image');
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const id = '00000000-0000-4000-8000-000000000871';
const imageId = '00000000-0000-4000-8000-000000000872';
const date = '2026-10-14T00:00:00.000Z';
const stored: ArticleDocument = {
	formatVersion: 1,
	type: 'article',
	id,
	name: '服务器文章',
	title: '独立标题',
	author: '作者',
	summary: '摘要',
	previewDate: null,
	content: '<p>保存的正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	deletedAt: null,
	createdAt: date,
	updatedAt: date,
	revision: 3,
};
const resource: ImageResource = {
	formatVersion: 1,
	type: 'image',
	id: imageId,
	path: `images/${imageId}.png`,
	mime: 'image/png',
	size: 80,
	width: 40,
	height: 30,
	frames: 1,
	createdAt: date,
};
const result = {
	blob: new Blob(['zip'], { type: 'application/zip' }),
	filename: '文章包.zip',
	images: 1,
	externalImages: 1,
};
let wrapper: VueWrapper | undefined;
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((yes) => {
		resolve = yes;
	});
	return { promise, resolve };
}
beforeEach(() => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	jest.mocked(exportCurrentDocument).mockReset().mockResolvedValue(result);
	jest.mocked(exportSavedArticle).mockReset().mockResolvedValue(result);
	jest.mocked(downloadArchive).mockClear();
	jest.mocked(downloadBodyBackup).mockClear();
	jest.mocked(compressImage)
		.mockReset()
		.mockImplementation(async (blob) => {
			return { blob, note: '保留图片' };
		});
	jest.mocked(uploadImage)
		.mockReset()
		.mockResolvedValue({ resource, url: `/api/images/${imageId}` });
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/export';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	fetchMock.mockImplementation(async (path) => {
		if (path === '/api/health') {
			return healthyResponse();
		}
		if (String(path).startsWith('/api/articles?') || path === '/api/articles') {
			return {
				ok: true,
				json: async () => {
					return {
						success: true,
						data: { articles: [articleMetadata(stored)], issues: [] },
					};
				},
			};
		}
		return {
			ok: true,
			json: async () => {
				return {
					success: true,
					data: stored,
					draftState: { status: 'available', drafts: [], issues: [] },
				};
			},
		};
	});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	await flushPromises();
});
async function open(path = '/editor') {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const images = useImageStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await flushPromises();
	return {
		view: wrapper,
		draft,
		images,
		router,
	};
}
test('editor exports unsaved metadata and current content without saving, changing baseline, input or route', async () => {
	const { view, draft, router } = await open(`/editor?kind=article&id=${id}`);
	draft.titles.article = '导出名称';
	draft.article.metadata.author = '新作者';
	draft.update('article', '<p style="text-align:center">未保存正文</p>');
	const before = JSON.stringify(draft.article.baseline);
	const route = router.currentRoute.value.fullPath;
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(exportCurrentDocument).toHaveBeenCalledWith(
		expect.objectContaining({
			name: '导出名称',
			author: '新作者',
			type: 'article',
			content: expect.stringContaining('未保存正文'),
		}),
		expect.any(AbortSignal),
	);
	expect(downloadArchive).toHaveBeenCalledWith(result);
	expect(draft.articleDirty()).toBe(true);
	expect(JSON.stringify(draft.article.baseline)).toBe(before);
	expect(draft.article.document?.revision).toBe(3);
	expect(router.currentRoute.value.fullPath).toBe(route);
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return ['POST', 'PUT'].includes(options?.method ?? '');
		}),
	).toBe(false);
});
test('working draft export projects article fields and omits private source, revision and recovery/deletion state', async () => {
	const { view, draft } = await open();
	const working: DraftDocument = {
		...stored,
		type: 'article-draft',
		id: '00000000-0000-4000-8000-000000000873',
		sourceArticleId: id,
		sourceArticleRevision: 3,
		revision: 4,
	};
	draft.openWorkingDraft(working);
	draft.update('article', '<p>草稿未保存修改</p>');
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	const input = jest.mocked(exportCurrentDocument).mock.calls[0]?.[0];
	expect(input?.type).toBe('article');
	expect(input?.content).toContain('草稿未保存修改');
	for (const field of [
		'id',
		'revision',
		'sourceArticleId',
		'sourceArticleRevision',
		'deletedAt',
		'recoveryId',
	]) {
		expect(input).not.toHaveProperty(field);
	}
	expect(draft.workingDraft.document?.revision).toBe(4);
	expect(draft.workingDirty()).toBe(true);
});
test('template mode uses the same exporter with a separate type and resource scope', async () => {
	const { view, draft, images } = await open('/editor?kind=template');
	draft.titles.template = '模板';
	images.register('template', resource);
	draft.update('template', `<p><img src="/api/images/${imageId}" width="210"></p>`);
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(exportCurrentDocument).toHaveBeenCalledWith(
		expect.objectContaining({ type: 'template', name: '模板', resources: [resource] }),
		expect.any(AbortSignal),
	);
	expect(images.article.resources).toEqual([]);
	expect(draft.article.document).toBeNull();
});
test('waits for reading and upload, exports the clicked snapshot, and preserves later input as unsaved', async () => {
	const { view, draft, images } = await open();
	const source = `https://example.com/paste.png#wf-image-import=${id}`;
	const reading = deferred<void>();
	const uploading = deferred<{ resource: ImageResource; url: string }>();
	trackImageImport(images.article, reading.promise);
	jest.mocked(uploadImage).mockReturnValue(uploading.promise);
	draft.titles.article = '读源期间导出';
	draft.update('article', `<p>点击时正文<img src="${source}" width="220"></p>`);
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(exportCurrentDocument).not.toHaveBeenCalled();
	const task = images.add('article', new Blob(['image']), 'paste.png', false);
	resolveImageImport(images.article, source, task.src);
	reading.resolve();
	await flushPromises();
	draft.update('article', `<p>后续新输入<img src="${task.src}"></p>`);
	draft.titles.article = '后续新名称';
	uploading.resolve({ resource, url: `/api/images/${imageId}` });
	await flushPromises();
	expect(exportCurrentDocument).toHaveBeenCalledWith(
		expect.objectContaining({
			name: '读源期间导出',
			content: expect.stringContaining('点击时正文'),
			resources: [resource],
		}),
		expect.any(AbortSignal),
	);
	expect(jest.mocked(exportCurrentDocument).mock.calls[0]?.[0].content).not.toContain(
		'wf-image-import',
	);
	expect(draft.drafts.article).toContain('后续新输入');
	expect(draft.titles.article).toBe('后续新名称');
	expect(draft.hasUnsavedArticle()).toBe(true);
});
test('upload failure retains image bytes and content while providing body-only fallback', async () => {
	const { view, draft, images } = await open();
	const task = images.add('article', new Blob(['image']), 'fail.png', false);
	draft.update('article', `<p>正文<img src="${task.src}"></p>`);
	jest.mocked(uploadImage).mockRejectedValue(new Error('offline'));
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(exportCurrentDocument).not.toHaveBeenCalled();
	expect(downloadArchive).not.toHaveBeenCalled();
	expect(images.article.tasks[0]?.blob.size).toBe(5);
	expect(view.text()).toContain('未下载不完整文档包');
	await view.get('[data-action="export-body-fallback"]').trigger('click');
	expect(downloadBodyBackup).toHaveBeenCalledWith('', expect.stringContaining(task.src));
});
test('server missing-resource errors never announce complete success and can be retried', async () => {
	const { view } = await open();
	jest.mocked(exportCurrentDocument).mockRejectedValueOnce(
		new Error('资源缺失，未生成完整文档包。'),
	);
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(downloadArchive).not.toHaveBeenCalled();
	expect(view.find('[data-action="export-body-fallback"]').exists()).toBe(true);
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(downloadArchive).toHaveBeenCalledTimes(1);
	expect(view.text()).toContain('1 个本地图片资源');
});
test('document switch and unmount cancel old export and suppress a late download', async () => {
	const { view, draft } = await open();
	const pending = deferred<typeof result>();
	jest.mocked(exportCurrentDocument).mockReturnValue(pending.promise);
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	draft.newArticle();
	await flushPromises();
	expect(jest.mocked(exportCurrentDocument).mock.calls[0]?.[1]?.aborted).toBe(true);
	pending.resolve(result);
	await flushPromises();
	expect(downloadArchive).not.toHaveBeenCalled();
	const second = deferred<typeof result>();
	jest.mocked(exportCurrentDocument).mockReturnValue(second.promise);
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	view.unmount();
	wrapper = undefined;
	second.resolve(result);
	await flushPromises();
	expect(downloadArchive).not.toHaveBeenCalled();
});
test('list exports the saved server version and leaves another unsaved editor draft intact', async () => {
	const { view, draft } = await open('/articles');
	draft.titles.article = '会话未保存';
	draft.update('article', '<p>仍在编辑的正文</p>');
	const before = draft.articleEditingFingerprint();
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	expect(exportSavedArticle).toHaveBeenCalledWith(id, false, expect.any(AbortSignal));
	expect(exportCurrentDocument).not.toHaveBeenCalled();
	expect(draft.articleEditingFingerprint()).toBe(before);
	expect(view.text()).toContain('服务器保存版本');
});
test('list resource failure permits saved body-only download without replacing the current editor', async () => {
	const { view, draft } = await open('/articles');
	draft.update('article', '<p>会话输入</p>');
	jest.mocked(exportSavedArticle).mockRejectedValue(new Error('本地图片资源缺失。'));
	await view.get('[data-action="export-package"]').trigger('click');
	await flushPromises();
	await view.get('[data-action="export-body-fallback"]').trigger('click');
	await flushPromises();
	expect(downloadBodyBackup).toHaveBeenCalledWith(stored.name, stored.content);
	expect(downloadArchive).not.toHaveBeenCalled();
	expect(draft.drafts.article).toContain('会话输入');
});
