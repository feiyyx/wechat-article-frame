import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia, type Pinia } from 'pinia';
import { createMemoryHistory } from 'vue-router';
import App from '../src/app';
import { createAppRouter } from '../src/router';
import PhonePreview from '../src/component/preview/phone-preview';
import RichTextEditor from '../src/component/editor/rich-text-editor';
import { useEditorDraftStore } from '../src/store/editor.store';
import { usePreviewSettingsStore } from '../src/store/preview.store';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import type { DraftDocument } from '../../backend/app/lib/draft-document';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});

const firstId = '00000000-0000-4000-8000-000000000001';
const secondId = '00000000-0000-4000-8000-000000000002';
const workingId = '00000000-0000-4000-8000-000000000003';
const article: ArticleDocument = {
	formatVersion: 1,
	type: 'article',
	id: firstId,
	name: '服务器文章',
	title: '已保存的预览标题',
	summary: '',
	author: '已保存作者',
	previewDate: '2026-10-15',
	content: '<p style="color:green">已保存正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	deletedAt: null,
	createdAt: '2026-10-15T01:00:00.000Z',
	updatedAt: '2026-10-15T02:00:00.000Z',
	revision: 2,
};
const working: DraftDocument = {
	...article,
	type: 'article-draft',
	id: workingId,
	name: '服务器工作草稿',
	content: '<p>工作草稿正文</p>',
	sourceArticleId: firstId,
	sourceArticleRevision: 2,
};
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
function failure(code: string, message: string) {
	return {
		ok: false,
		json: async () => {
			return { success: false, error: { code, message } };
		},
	};
}
let wrapper: VueWrapper | undefined;
beforeEach(() => {
	window.localStorage.clear();
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	fetchMock.mockImplementation(async (url) => {
		return String(url).startsWith('/api/articles/') ? response(article) : healthyResponse();
	});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	await flushPromises();
	window.localStorage.clear();
});
async function open(url: string, prepare?: (pinia: Pinia) => void) {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	prepare?.(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(url);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await flushPromises();
	return {
		view: wrapper,
		router,
		draft,
		pinia,
	};
}

test('a direct saved preview reads by ID without opening or mutating the editor', async () => {
	const { view, draft } = await open(`/preview/${firstId}`);
	expect(view.get('h1').text()).toBe('已保存文章预览');
	expect(document.title).toBe('已保存文章预览 · 文章工作台');
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		html: article.content,
		title: article.title,
		author: article.author,
		date: article.previewDate,
		footer: '以上为已保存文章的阅读效果',
	});
	expect(view.get('.ui-notice').text()).toContain('服务器最近保存');
	expect(view.get('.ui-notice').text()).toContain('保存时间');
	expect(view.findAll('input, textarea, [contenteditable="true"]')).toHaveLength(0);
	expect(view.findComponent(RichTextEditor).exists()).toBe(false);
	expect(view.find('.content-kind').exists()).toBe(false);
	expect(view.get('.preview-edit-link').attributes('href')).toBe(
		`/editor?kind=article&id=${firstId}`,
	);
	expect(view.get('.preview-edit-link').text()).toBe('编辑这篇文章 →');
	expect(draft.article.document).toBeNull();
	expect(draft.article.baseline).toBeNull();
	expect(draft.drafts.article).toContain('开始写下');
	expect(fetchMock).toHaveBeenCalledWith(
		`/api/articles/${firstId}`,
		expect.objectContaining({ cache: 'no-store', credentials: 'same-origin' }),
	);
});

test.each(['article', 'template'])(
	'a fresh %s session preview explains recovery instead of showing example text',
	async (kind) => {
		const { view } = await open(`/preview?kind=${kind}`);
		expect(view.get('[data-state="empty"]').text()).toContain('当前会话草稿不可用');
		expect(view.get('[data-state="empty"]').text()).toContain('本机恢复快照');
		expect(view.find('iframe').exists()).toBe(false);
		expect(view.get('.preview-edit-link').attributes('href')).toBe(`/editor?kind=${kind}`);
		expect(
			fetchMock.mock.calls.filter(([url]) => {
				return String(url).startsWith('/api/articles');
			}),
		).toHaveLength(0);
	},
);

test('session and saved previews keep distinct sources and return to the dirty article without another read', async () => {
	const { view, router, draft } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>当前未保存正文</p>');
	draft.article.metadata.title = '当前未保存标题';
	const baseline = draft.article.baseline;
	const generation = draft.article.generation;
	usePreviewSettingsStore().selectDevice('pixel-7');
	jest.mocked(window.confirm).mockClear().mockReturnValue(false);
	fetchMock.mockClear();
	await router.push('/preview');
	await flushPromises();
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		html: '<p>当前未保存正文</p>',
		title: '当前未保存标题',
	});
	expect(fetchMock).not.toHaveBeenCalled();
	await router.push(`/preview/${firstId}`);
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe(article.content);
	expect(view.get('iframe').attributes('width')).toBe('412');
	fetchMock.mockImplementation(async () => {
		return response({ ...article, id: secondId, content: '<p>另一篇文章的保存版本</p>' });
	});
	await router.push(`/preview/${secondId}`);
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>另一篇文章的保存版本</p>');
	expect(view.get('.preview-edit-link').attributes('href')).toBe(
		`/editor?kind=article&id=${firstId}`,
	);
	expect(draft.article.baseline).toBe(baseline);
	expect(draft.article.generation).toBe(generation);
	expect(draft.articleDirty()).toBe(true);
	await view.get('.preview-edit-link').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query).toMatchObject({ kind: 'article', id: firstId });
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe('<p>当前未保存正文</p>');
	expect(draft.article.metadata.title).toBe('当前未保存标题');
	expect(draft.article.baseline).toBe(baseline);
	expect(draft.articleDirty()).toBe(true);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(window.confirm).not.toHaveBeenCalled();
});

test('a server working draft returns via draftId and retains its source, revision and unsaved changes', async () => {
	const { view, router, draft } = await open(`/editor?draftId=${workingId}`, (pinia) => {
		useEditorDraftStore(pinia).openWorkingDraft(working);
		// Keep C13C's check-on-return autosave outside this navigation-only assertion.
		useEditorDraftStore(pinia).workingDraft.paused = true;
	});
	draft.update('article', '<p>工作草稿未保存的新输入</p>');
	const baseline = draft.workingDraft.baseline;
	fetchMock.mockClear();
	await router.push('/preview');
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>工作草稿未保存的新输入</p>');
	expect(view.get('.preview-edit-link').attributes('href')).toBe(
		`/editor?kind=article&draftId=${workingId}`,
	);
	await view.get('.preview-edit-link').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.draftId).toBe(workingId);
	expect(router.currentRoute.value.query.id).toBeUndefined();
	expect(draft.workingDraft.baseline).toBe(baseline);
	expect(draft.workingDraft.document).toMatchObject({
		id: workingId,
		sourceArticleId: firstId,
		sourceArticleRevision: 2,
		revision: 2,
	});
	expect(draft.workingDirty()).toBe(true);
	expect(fetchMock).not.toHaveBeenCalled();
});

test('reading another saved article returns to the active template and keeps both drafts intact', async () => {
	const { view, router, draft } = await open('/editor?kind=template');
	draft.titles.template = '当前模板';
	draft.update('template', '<p>模板未保存内容</p>');
	const articleBody = draft.drafts.article;
	await router.push('/preview?kind=template');
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('title')).toBe('当前模板');
	await router.push(`/preview/${firstId}`);
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe(article.content);
	expect(view.get('.preview-edit-link').attributes('href')).toBe('/editor?kind=template');
	await view.get('.preview-edit-link').trigger('click');
	await flushPromises();
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe('<p>模板未保存内容</p>');
	expect(draft.titles.template).toBe('当前模板');
	expect(draft.drafts.article).toBe(articleBody);
	expect(draft.hasUnsavedEditing('template')).toBe(true);
});

test('late saved reads cannot replace a newer route, and switching to session clears the saved snapshot', async () => {
	let finishFirst!: (value: ReturnType<typeof response>) => void;
	let firstSignal: AbortSignal | null | undefined;
	fetchMock.mockImplementation(async (url, options) => {
		if (url === `/api/articles/${firstId}`) {
			firstSignal = options?.signal;
			return new Promise((resolve) => {
				finishFirst = resolve;
			});
		}
		return response({ ...article, id: secondId, content: '<p>第二篇已保存正文</p>' });
	});
	const { view, router } = await open(`/preview/${firstId}`);
	expect(view.get('[data-state="loading"]').text()).toContain('正在读取');
	expect(view.find('iframe').exists()).toBe(false);
	await router.push(`/preview/${secondId}`);
	await flushPromises();
	expect(firstSignal?.aborted).toBe(true);
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>第二篇已保存正文</p>');
	finishFirst(response(article));
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>第二篇已保存正文</p>');
	await router.push('/preview');
	await flushPromises();
	expect(view.find('iframe').exists()).toBe(false);
	expect(view.get('[data-state="empty"]').text()).toContain('当前会话草稿不可用');
});

test('leaving a pending preview aborts its read and a late result does not open an editor document', async () => {
	let finish!: (value: ReturnType<typeof response>) => void;
	let signal: AbortSignal | null | undefined;
	fetchMock.mockImplementation(async (url, options) => {
		if (url !== `/api/articles/${firstId}`) {
			return healthyResponse();
		}
		signal = options?.signal;
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const { view, router, draft } = await open(`/preview/${firstId}`);
	await router.push('/');
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	finish(response(article));
	await flushPromises();
	expect(view.find('.preview-page').exists()).toBe(false);
	expect(draft.article.document).toBeNull();
});

test.each([
	['ARTICLE_NOT_FOUND', '文章不存在。'],
	['ARTICLE_DELETED', '文章已删除，请在已删除列表恢复。'],
	['INVALID_RESPONSE', '文章格式不受支持。'],
])(
	'a %s read clears the previous preview and can retry without changing the current draft',
	async (code, message) => {
		const { view, router, draft } = await open('/editor');
		draft.update('article', '<p>不能被错误响应覆盖</p>');
		fetchMock.mockImplementation(async () => {
			return failure(code, message);
		});
		await router.push(`/preview/${firstId}`);
		await flushPromises();
		expect(view.get('[data-state="error"]').text()).toContain(message);
		expect(view.find('iframe').exists()).toBe(false);
		expect(draft.drafts.article).toBe('<p>不能被错误响应覆盖</p>');
		fetchMock.mockImplementation(async () => {
			return response(article);
		});
		await view.get('[data-state="error"] button').trigger('click');
		await flushPromises();
		expect(view.getComponent(PhonePreview).props('html')).toBe(article.content);
		expect(draft.drafts.article).toBe('<p>不能被错误响应覆盖</p>');
		expect(draft.article.document).toBeNull();
	},
);

test('an invalid ID shows a link error without making an article request', async () => {
	const { view } = await open('/preview/not-an-id');
	expect(view.get('[data-state="error"]').text()).toContain('文章链接无效');
	expect(view.find('iframe').exists()).toBe(false);
	expect(view.find('.preview-edit-link').exists()).toBe(false);
	expect(fetchMock).not.toHaveBeenCalled();
});
