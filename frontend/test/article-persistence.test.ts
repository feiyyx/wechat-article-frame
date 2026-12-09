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
import RichTextEditor from '../src/component/editor/rich-text-editor';
import PhonePreview from '../src/component/preview/phone-preview';
import { useEditorDraftStore } from '../src/store/editor.store';
import { readArticle } from '../src/request/article';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import { fetchMock } from './setup';
import { listRecovery } from '../src/component/editor/recovery-storage';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const firstId = '00000000-0000-4000-8000-000000000001';
const secondId = '00000000-0000-4000-8000-000000000002';
const saved: ArticleDocument = {
	formatVersion: 1,
	id: firstId,
	type: 'article',
	name: '已保存文章',
	title: '独立预览标题',
	summary: '',
	author: '文章作者',
	previewDate: '2026-10-10',
	content: '<h2 style="color: red;">已保存正文</h2>',
	styleVersion: 1,
	status: 'draft',
	deletedAt: null,
	resources: [],
	createdAt: '2026-10-10T02:00:00.000Z',
	updatedAt: '2026-10-10T02:00:00.000Z',
	revision: 1,
};
let wrapper: VueWrapper | undefined;
function response(data: unknown) {
	return {
		ok: true,
		json: async () => {
			return {
				success: true,
				data,
				draftState: { status: 'available', drafts: [], issues: [] },
			};
		},
	};
}
beforeEach(() => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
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
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await flushPromises();
	return { view: wrapper, draft, router };
}
function serveSaved() {
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/csrf-token') {
			return response({ token: 'test-csrf' });
		}
		if (options?.method === 'POST' || options?.method === 'PUT') {
			return response({
				...saved,
				...JSON.parse(String(options.body)),
				id: firstId,
				revision: options.method === 'PUT' ? 2 : 1,
			});
		}
		return response(saved);
	});
}

test('saving sends metadata and formatted body with CSRF, then updates the URL and baseline', async () => {
	serveSaved();
	const { view, draft, router } = await open();
	await view.get('[name="document-title"]').setValue('第一篇文章');
	await view.get('[name="preview-title"]').setValue('预览的标题');
	await view.get('[name="preview-author"]').setValue('作者');
	await view.get('[name="preview-date"]').setValue('2026-10-10');
	view.getComponent(RichTextEditor).vm.$emit(
		'update:modelValue',
		'<p style="color:red;margin-bottom:12.5px">正文</p>',
	);
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	const request = fetchMock.mock.calls.find(([, options]) => {
		return options?.method === 'POST';
	})!;
	expect(request[1]?.headers).toMatchObject({ 'x-csrf-token': 'test-csrf' });
	expect(JSON.parse(String(request[1]?.body))).toMatchObject({
		name: '第一篇文章',
		title: '预览的标题',
		author: '作者',
		previewDate: '2026-10-10',
		styleVersion: 1,
	});
	expect(draft.article.document?.id).toBe(firstId);
	expect(router.currentRoute.value.query.id).toBe(firstId);
	expect(view.get('.editor-save-status [role="status"]').text()).toBe('已保存');
	await view.get('[aria-controls="editor-preview-panel"]').trigger('click');
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		title: '预览的标题',
		author: '作者',
		date: '2026-10-10',
	});
});

test('opening a saved detail URL in a new session restores the body and all preview metadata', async () => {
	serveSaved();
	const { view, draft } = await open(`/editor?id=${firstId}`);
	expect(view.get<HTMLInputElement>('[name="document-title"]').element.value).toBe(saved.name);
	expect(view.get<HTMLInputElement>('[name="preview-title"]').element.value).toBe(saved.title);
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe(saved.content);
	expect(draft.article.baseline?.author).toBe(saved.author);
	expect(view.get('.editor-save-status [role="status"]').text()).toBe('已保存');
	expect(fetchMock).toHaveBeenCalledWith(
		`/api/articles/${firstId}`,
		expect.objectContaining({ cache: 'no-store' }),
	);
});

test('a failed save retains content and the last successful revision instead of showing success', async () => {
	serveSaved();
	const { view, draft } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>尚未上传<img src="data:image/png;base64,AAAA"></p>');
	fetchMock.mockImplementation(async (url) => {
		return url === '/api/csrf-token'
			? response({ token: 'token' })
			: {
					ok: false,
					json: async () => {
						return {
							success: false,
							error: {
								code: 'IMAGE_NOT_PERSISTED',
								message: '图片尚未上传，草稿已保留。',
							},
						};
					},
				};
	});
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="alert"]').text()).toContain('图片尚未上传');
	expect(draft.drafts.article).toContain('data:image/png');
	expect(draft.article.document?.revision).toBe(1);
	expect(draft.article.baseline?.content).toBe(saved.content);
	expect(view.text()).toContain('保存失败');
});

test('save responses cannot erase newer edits made while the request is pending', async () => {
	let finish: ((value: ReturnType<typeof response>) => void) | undefined;
	let submitted: Record<string, unknown> | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/csrf-token') {
			return Promise.resolve(response({ token: 'token' }));
		}
		submitted = JSON.parse(String(options?.body));
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const { view, draft, router } = await open();
	await view.get('[name="document-title"]').setValue('请求时的名称');
	draft.update('article', '<p>请求时的正文</p>');
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	draft.update('article', '<p>请求后的新修改</p>');
	finish!(response({ ...saved, ...submitted }));
	await flushPromises();
	expect(draft.drafts.article).toBe('<p>请求后的新修改</p>');
	expect(draft.article.baseline?.content).toBe('<p>请求时的正文</p>');
	expect(view.text()).toContain('之后的修改仍未保存');
	expect(router.currentRoute.value.query.id).toBe(firstId);
});

test('out-of-order document loads are cancelled and cannot replace the currently selected article', async () => {
	const callbacks = new Map<string, (value: ReturnType<typeof response>) => void>();
	const signals = new Map<string, AbortSignal | null | undefined>();
	fetchMock.mockImplementation((url, options) => {
		signals.set(String(url), options?.signal);
		return new Promise((resolve) => {
			callbacks.set(String(url), resolve);
		});
	});
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	await router.push(`/editor?id=${secondId}`);
	await flushPromises();
	expect(signals.get(`/api/articles/${firstId}`)?.aborted).toBe(true);
	callbacks.get(`/api/articles/${secondId}`)!(
		response({ ...saved, id: secondId, name: '第二篇' }),
	);
	await flushPromises();
	callbacks.get(`/api/articles/${firstId}`)!(response(saved));
	await flushPromises();
	expect(draft.article.document?.id).toBe(secondId);
	expect(view.get<HTMLInputElement>('[name="document-title"]').element.value).toBe('第二篇');
});

test('invalid or mismatched server data cannot replace a draft or enable saving to the wrong ID', async () => {
	fetchMock.mockResolvedValue(response({ ...saved, id: secondId }));
	const { view, draft } = await open(`/editor?id=${firstId}`);
	expect(view.text()).toContain('服务返回的文章与请求不一致');
	expect(draft.drafts.article).toContain('开始写下你的文章');
	expect(view.get('[data-action="save"]').attributes('disabled')).toBeDefined();
	expect(view.getComponent(RichTextEditor).props('readonly')).toBe(true);
});

test('opening another article protects edits until confirmed and leaves the stored document untouched', async () => {
	fetchMock.mockImplementation(async (url) => {
		return response(
			url === `/api/articles/${secondId}`
				? {
						...saved,
						id: secondId,
						name: '第二篇文章',
						content: '<p>第二篇正文</p>',
					}
				: saved,
		);
	});
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>新的未保存内容</p>');
	await router.push(`/editor?id=${secondId}`);
	await flushPromises();
	await view.get('[role="alertdialog"] button').trigger('click');
	await flushPromises();
	expect(draft.drafts.article).toBe('<p>新的未保存内容</p>');
	expect(draft.article.document?.id).toBe(firstId);
	await router.push(`/editor?id=${secondId}`);
	await flushPromises();
	await view.get('[data-action="confirm-load"]').trigger('click');
	await flushPromises();
	await listRecovery();
	await flushPromises();
	expect(draft.article.document?.id).toBe(secondId);
	expect(draft.drafts.article).toBe('<p>第二篇正文</p>');
	expect(router.currentRoute.value.query.id).toBe(secondId);
	expect(
		fetchMock.mock.calls.filter(([, options]) => {
			return options?.method;
		}),
	).toHaveLength(0);
});

test('request validation rejects unknown versions and malformed IDs without accepting a document', async () => {
	fetchMock.mockResolvedValue(response({ ...saved, styleVersion: 2 }));
	await expect(readArticle(firstId)).rejects.toThrow('文章格式不受支持');
	fetchMock.mockClear();
	await expect(readArticle('../unsafe')).rejects.toThrow('ID 不正确');
	expect(fetchMock).not.toHaveBeenCalled();
});

test('an empty article name cannot send a write, and connection failures retain the current draft', async () => {
	const { view, draft } = await open();
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="alert"]').text()).toContain('请输入文章名称');
	expect(fetchMock).not.toHaveBeenCalled();
	await view.get('[name="document-title"]').setValue('断线时的文章');
	draft.update('article', '<p>断线时的正文</p>');
	fetchMock.mockRejectedValue(new TypeError('offline'));
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="alert"]').text()).toContain('无法连接本地服务');
	expect(draft.article.document).toBeNull();
	expect(draft.article.baseline).toBeNull();
	expect(draft.drafts.article).toBe('<p>断线时的正文</p>');
});

test('saving the current edits as a copy creates a new ID and keeps edits made during the request', async () => {
	serveSaved();
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>发起副本时的编辑内容</p>');
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	let submitted: Record<string, unknown> | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/csrf-token') {
			return Promise.resolve(response({ token: 'test-csrf' }));
		}
		submitted = JSON.parse(String(options?.body));
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	await view.get('[data-action="save-copy"]').trigger('click');
	await flushPromises();
	draft.update('article', '<p>等待期间的新修改</p>');
	finish!(response({ ...saved, ...submitted, id: secondId }));
	await flushPromises();
	expect(
		fetchMock.mock.calls.some(([url, options]) => {
			return url === '/api/articles' && options?.method === 'POST';
		}),
	).toBe(true);
	expect(submitted).not.toHaveProperty('revision');
	expect(submitted).not.toHaveProperty('deletedAt');
	expect(submitted?.content).toBe('<p>发起副本时的编辑内容</p>');
	expect(draft.article.document?.id).toBe(secondId);
	expect(draft.article.baseline?.content).toBe('<p>发起副本时的编辑内容</p>');
	expect(draft.drafts.article).toBe('<p>等待期间的新修改</p>');
	expect(draft.articleDirty()).toBe(true);
	expect(router.currentRoute.value.query.id).toBe(secondId);
});

test.each(['STORAGE_ERROR', 'IMAGE_NOT_PERSISTED'])(
	'a %s copy failure preserves the source, its revision and all current edits',
	async (code) => {
		serveSaved();
		const { view, draft } = await open(`/editor?id=${firstId}`);
		draft.update('article', '<p>不能丢失的副本内容</p>');
		fetchMock.mockImplementation(async (url) => {
			return url === '/api/csrf-token'
				? response({ token: 'test-csrf' })
				: {
						ok: false,
						json: async () => {
							return { success: false, error: { code, message: '副本保存失败。' } };
						},
					};
		});
		await view.get('[data-action="save-copy"]').trigger('click');
		await flushPromises();
		expect(draft.article.document?.id).toBe(firstId);
		expect(draft.article.document?.revision).toBe(1);
		expect(draft.article.baseline?.content).toBe(saved.content);
		expect(draft.drafts.article).toBe('<p>不能丢失的副本内容</p>');
		expect(view.get('[role="alert"]').text()).toContain('副本保存失败');
	},
);

test('a known deleted article blocks ordinary save but current edits can be explicitly saved as a new copy', async () => {
	serveSaved();
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>删除后保留的内容</p>');
	draft.markArticleDeleted(firstId);
	await flushPromises();
	expect(view.get('[data-action="save"]').attributes('disabled')).toBeDefined();
	fetchMock.mockImplementation(async (url, options) => {
		return url === '/api/csrf-token'
			? response({ token: 'test-csrf' })
			: response({ ...saved, ...JSON.parse(String(options?.body)), id: secondId });
	});
	await view.get('[data-action="save-copy"]').trigger('click');
	await flushPromises();
	expect(draft.article.document?.id).toBe(secondId);
	expect(draft.article.deleted).toBe(false);
	expect(draft.articleDirty()).toBe(false);
	expect(draft.drafts.article).toBe('<p>删除后保留的内容</p>');
	expect(router.currentRoute.value.query.id).toBe(secondId);
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method === 'PUT';
		}),
	).toBe(false);
});

test('a copy response using the original ID cannot replace the source baseline', async () => {
	serveSaved();
	const { view, draft } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>应保留的内容</p>');
	await view.get('[data-action="save-copy"]').trigger('click');
	await flushPromises();
	expect(draft.article.document?.id).toBe(firstId);
	expect(draft.article.baseline?.name).toBe(saved.name);
	expect(draft.drafts.article).toBe('<p>应保留的内容</p>');
	expect(view.get('[role="alert"]').text()).toContain('原文章 ID');
});
