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
import { importDocumentPackage } from '../src/request/archive-import';
import { DocumentRequestError } from '../src/request/document';
import { articleMetadata } from '../../backend/app/lib/article-fields';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import { archiveMaxBytes } from '../../backend/app/lib/archive-policy';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/request/archive-import', () => {
	return {
		...jest.requireActual<typeof import('../src/request/archive-import')>(
			'../src/request/archive-import',
		),
		importDocumentPackage: jest.fn(),
	};
});
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const imported: ArticleDocument = {
	formatVersion: 1,
	type: 'article',
	id: '00000000-0000-4000-8000-000000000911',
	name: '完整包新文章',
	title: '导入预览标题',
	summary: '',
	author: '作者',
	previewDate: null,
	content: '<h2>可继续编辑的正文</h2>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	deletedAt: null,
	createdAt: '2026-10-14T00:00:00.000Z',
	updatedAt: '2026-10-14T00:00:00.000Z',
	revision: 1,
};
let documents: ArticleDocument[];
let wrapper: VueWrapper | undefined;
const file = new File(['fixture-zip'], '文档包.zip', { type: 'application/zip' });
function deferred<T>() {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((yes) => {
		resolve = yes;
	});
	return { promise, resolve };
}
beforeEach(() => {
	documents = [];
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	jest.mocked(importDocumentPackage)
		.mockReset()
		.mockImplementation(async () => {
			documents.push(imported);
			return imported;
		});
	fetchMock.mockImplementation(async (path) => {
		if (path === '/api/health') {
			return healthyResponse();
		}
		if (path === '/api/articles' || String(path).startsWith('/api/articles?')) {
			return {
				ok: true,
				json: async () => {
					return {
						success: true,
						data: {
							articles: documents
								.filter((item) => {
									return (
										Boolean(item.deletedAt) ===
										String(path).includes('deleted=true')
									);
								})
								.map(articleMetadata),
							issues: [],
						},
					};
				},
			};
		}
		return {
			ok: true,
			json: async () => {
				return {
					success: true,
					data: imported,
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
async function open(path = '/articles') {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await flushPromises();
	return { view: wrapper, draft, router };
}
async function choose(view: VueWrapper, selected = file) {
	const input = view.get<HTMLInputElement>('input[type="file"]');
	Object.defineProperty(input.element, 'files', { configurable: true, value: [selected] });
	await input.trigger('change');
	await flushPromises();
}
test('file selection opens explicit new-article confirmation and cancellation leaves the current draft intact', async () => {
	const { view, draft } = await open();
	draft.titles.article = '当前草稿';
	draft.update('article', '<p>未保存输入</p>');
	const before = draft.articleEditingFingerprint();
	await choose(view);
	expect(view.get('[role="dialog"]').text()).toContain('文档包.zip');
	expect(importDocumentPackage).not.toHaveBeenCalled();
	await view.get('[data-dialog-cancel]').trigger('click');
	expect(view.find('[role="dialog"]').exists()).toBe(false);
	expect(draft.articleEditingFingerprint()).toBe(before);
});
test('successful import refreshes the normal list and previews the new saved document without replacing current input', async () => {
	const { view, draft, router } = await open();
	draft.titles.article = '未保存会话';
	draft.update('article', '<p>当前正文仍保留</p>');
	const before = draft.articleEditingFingerprint();
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(importDocumentPackage).toHaveBeenCalledWith(file, expect.any(AbortSignal));
	expect(view.find('[role="dialog"]').exists()).toBe(false);
	expect(view.find(`[data-article-id="${imported.id}"]`).exists()).toBe(true);
	expect(view.text()).toContain('已导入新文章');
	expect(view.text()).toContain(imported.title);
	expect(draft.articleEditingFingerprint()).toBe(before);
	expect(router.currentRoute.value.path).toBe('/articles');
});
test('import from deleted mode returns to normal articles so the new document can be found', async () => {
	const { view, router } = await open('/articles?deleted=true');
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.deleted).toBeUndefined();
	expect(view.find(`[data-article-id="${imported.id}"]`).exists()).toBe(true);
});
test('a lost response asks for the list first, and a second copy needs an explicit second decision', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>保护正文</p>');
	const before = draft.articleEditingFingerprint();
	jest.mocked(importDocumentPackage).mockRejectedValueOnce(
		new DocumentRequestError('IMPORT_UNCONFIRMED', '导入结果尚未确认，请核对列表。'),
	);
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="dialog"]').text()).toContain('尚未确认');
	// The primary action is the list check, and it must never send the bytes again.
	await view.get('[data-action="review-import"]').trigger('click');
	await flushPromises();
	expect(importDocumentPackage).toHaveBeenCalledTimes(1);
	expect(view.find('[role="dialog"]').exists()).toBe(false);
	expect(draft.articleEditingFingerprint()).toBe(before);
	// Re-sending is possible only after an explicit "still create a copy" step.
	jest.mocked(importDocumentPackage).mockImplementation(async () => {
		documents.push(imported);
		return imported;
	});
	const second = { ...imported, id: '00000000-0000-4000-8000-000000000913' };
	jest.mocked(importDocumentPackage).mockRejectedValueOnce(
		new DocumentRequestError('IMPORT_UNCONFIRMED', '导入结果尚未确认，请核对列表。'),
	);
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	await view.get('[data-action="resend-copy"]').trigger('click');
	await flushPromises();
	expect(importDocumentPackage).toHaveBeenCalledTimes(2);
	expect(view.get('[role="dialog"]').text()).toContain('另一份独立副本');
	jest.mocked(importDocumentPackage).mockImplementation(async () => {
		documents.push(second);
		return second;
	});
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(importDocumentPackage).toHaveBeenCalledTimes(3);
	expect(view.find(`[data-article-id="${second.id}"]`).exists()).toBe(true);
});

test('a corrupt package offers selecting a new file instead of re-sending the same bytes', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>保护正文</p>');
	jest.mocked(importDocumentPackage).mockRejectedValueOnce(
		new DocumentRequestError('ARCHIVE_INCOMPLETE', '图片缺失，请重新导出完整包。'),
	);
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="dialog"]').text()).toContain('图片缺失');
	expect(view.find('[data-action="confirm-import"]').exists()).toBe(false);
	expect(view.find('[data-action="reselect-file"]').exists()).toBe(true);
	expect(importDocumentPackage).toHaveBeenCalledTimes(1);
});

test('a known storage failure keeps the selected file and offers a plain retry', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>保护正文</p>');
	const before = draft.articleEditingFingerprint();
	jest.mocked(importDocumentPackage).mockRejectedValueOnce(
		new DocumentRequestError('IMPORT_STORAGE_ERROR', '导入失败，请检查数据目录权限。'),
	);
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="dialog"]').text()).toContain('数据目录权限');
	expect(view.get('[data-action="confirm-import"]').text()).toContain('重试导入');
	expect(draft.articleEditingFingerprint()).toBe(before);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(importDocumentPackage).toHaveBeenCalledTimes(2);
	expect(view.text()).toContain('已导入新文章');
});
test('oversized files are rejected before opening a confirmation or sending bytes', async () => {
	const { view } = await open();
	const large = new File(['not large in memory'], 'large.zip');
	Object.defineProperty(large, 'size', { value: archiveMaxBytes + 1 });
	await choose(view, large);
	expect(view.find('[role="dialog"]').exists()).toBe(false);
	expect(view.text()).toContain('128 MiB');
	expect(importDocumentPackage).not.toHaveBeenCalled();
});
test('the same file can be deliberately imported again as another independent article', async () => {
	const { view } = await open();
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	const second = { ...imported, id: '00000000-0000-4000-8000-000000000912' };
	jest.mocked(importDocumentPackage).mockImplementation(async () => {
		documents.push(second);
		return second;
	});
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(importDocumentPackage).toHaveBeenCalledTimes(2);
	expect(view.find(`[data-article-id="${second.id}"]`).exists()).toBe(true);
});
test('busy imports prevent duplicate submission and a late response after unmount does not replace the current draft', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>保留输入</p>');
	const before = draft.articleEditingFingerprint();
	const pending = deferred<ArticleDocument>();
	jest.mocked(importDocumentPackage).mockReturnValue(pending.promise);
	await choose(view);
	await view.get('[data-action="confirm-import"]').trigger('click');
	await flushPromises();
	expect(view.get('[data-action="confirm-import"]').attributes('disabled')).toBeDefined();
	expect(view.get('[data-dialog-cancel]').attributes('disabled')).toBeDefined();
	expect(view.text()).toContain('正在上传、校验');
	const signal = jest.mocked(importDocumentPackage).mock.calls[0]?.[1];
	view.unmount();
	wrapper = undefined;
	expect(signal?.aborted).toBe(true);
	pending.resolve(imported);
	await flushPromises();
	expect(draft.articleEditingFingerprint()).toBe(before);
});
