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
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import { articleMetadata } from '../../backend/app/lib/article-fields';
import { fetchMock, healthyResponse } from './setup';
import PhonePreview from '../src/component/preview/phone-preview';
import { usePreviewSettingsStore, previewOpenStorageKey } from '../src/store/preview.store';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const firstId = '00000000-0000-4000-8000-000000000001';
const secondId = '00000000-0000-4000-8000-000000000002';
function document(id = firstId): ArticleDocument {
	return {
		formatVersion: 1,
		id,
		type: 'article',
		name: id === firstId ? '第一篇文章' : '第二篇文章',
		title: '预览标题',
		summary: '',
		author: '作者',
		previewDate: null,
		content: '<p>原来的正文</p>',
		styleVersion: 1,
		status: 'draft',
		deletedAt: null,
		resources: [],
		createdAt: '2026-10-10T00:00:00.000Z',
		updatedAt: '2026-10-10T00:00:00.000Z',
		revision: 1,
	};
}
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
let host: HTMLElement | undefined;
let documents: ArticleDocument[];
beforeEach(() => {
	window.localStorage.clear();
	documents = [document(), document(secondId)];
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	serve();
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	host?.remove();
	host = undefined;
	window.localStorage.clear();
	await flushPromises();
});
function serve() {
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/health') {
			return healthyResponse();
		}
		if (url === '/api/csrf-token') {
			return response({ token: 'test-csrf' });
		}
		const parsed = new URL(String(url), 'http://localhost');
		const deleted = parsed.searchParams.get('deleted') === 'true';
		if (parsed.pathname === '/api/articles') {
			return response({
				articles: documents
					.filter((article) => {
						return Boolean(article.deletedAt) === deleted;
					})
					.map(articleMetadata)
					.sort((left, right) => {
						return (
							Date.parse(right.updatedAt) - Date.parse(left.updatedAt) ||
							left.id.localeCompare(right.id)
						);
					}),
				issues: [],
			});
		}
		const id = parsed.pathname.split('/')[3];
		const index = documents.findIndex((value) => {
			return value.id === id;
		});
		const current = documents[index];
		if (!current) {
			return failure('ARTICLE_NOT_FOUND', '文章已不存在。');
		}
		if (
			options?.method === 'DELETE' ||
			parsed.pathname.endsWith('/restore') ||
			parsed.pathname.endsWith('/duplicate')
		) {
			const { revision } = JSON.parse(String(options?.body));
			if (revision !== current.revision) {
				return failure('ARTICLE_CONFLICT', '文章已有修改或删除状态变化。');
			}
			if (parsed.pathname.endsWith('/duplicate')) {
				if (current.deletedAt) {
					return failure('ARTICLE_DELETED', '文章已删除。');
				}
				const copy = {
					...current,
					id: `00000000-0000-4000-8000-${String(documents.length + 1).padStart(12, '0')}`,
					name: current.name + ' 副本',
					revision: 1,
				};
				documents.push(copy);
				return response(copy);
			}
			const updated = {
				...current,
				deletedAt: options?.method === 'DELETE' ? '2026-10-11T00:00:00.000Z' : null,
				updatedAt: '2026-10-11T00:00:00.000Z',
				revision: revision + 1,
			};
			documents[index] = updated;
			return response(articleMetadata(updated));
		}
		if (current.deletedAt && !deleted) {
			return failure('ARTICLE_DELETED', '文章已删除，请恢复后重新打开。');
		}
		if (options?.method === 'PATCH' || options?.method === 'PUT') {
			const { revision, ...input } = JSON.parse(String(options.body));
			if (current.revision !== revision) {
				return failure('ARTICLE_CONFLICT', '文章已被其他标签页修改。');
			}
			const updated = {
				...current,
				...input,
				revision: revision + 1,
				updatedAt: '2026-10-11T00:00:00.000Z',
			};
			documents[index] = updated;
			return response(options.method === 'PATCH' ? articleMetadata(updated) : updated);
		}
		return response(current);
	});
}
async function open(path = '/articles') {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	host = window.document.createElement('div');
	window.document.body.appendChild(host);
	wrapper = mount(App, { attachTo: host, global: { plugins: [pinia, router] } });
	await flushPromises();
	return {
		view: wrapper,
		draft,
		router,
		pinia,
	};
}
async function rename(view: VueWrapper, name: string, id = firstId) {
	await view.get(`[data-article-id="${id}"] [data-action="rename"]`).trigger('click');
	await view.get('[name="rename-name"]').setValue(name);
	await view.get('.article-rename').trigger('submit');
	await flushPromises();
}

test('saved articles carry no duplicate draft label while deleted rows keep an explicit one', async () => {
	const deleted = {
		...document(secondId),
		deletedAt: '2026-10-11T00:00:00.000Z',
	};
	fetchMock.mockImplementation(async (url) => {
		const scope = String(url).includes('deleted=true');
		return response({
			articles: (scope ? [deleted] : [document()]).map(articleMetadata),
			issues: [],
		});
	});
	const { view, router } = await open();
	expect(view.get(`[data-article-id="${firstId}"]`).text()).not.toContain('草稿');
	expect(view.find('.article-status').exists()).toBe(false);
	await router.push('/articles?deleted=true');
	await flushPromises();
	expect(view.get(`[data-article-id="${secondId}"]`).text()).toContain('已删除');
});

test('lists metadata alongside isolated file issues and opens a healthy article', async () => {
	fetchMock.mockImplementation(async (url) => {
		return response(
			url === '/api/articles'
				? {
						articles: [articleMetadata(document())],
						issues: [
							{
								id: secondId,
								code: 'INVALID_DOCUMENT',
								message: '文章文件损坏，请保留文件。',
							},
						],
					}
				: document(),
		);
	});
	const { view, draft, router } = await open();
	expect(view.get('h1').text()).toBe('文章列表');
	expect(view.text()).toContain('第一篇文章');
	expect(view.text()).toContain('文章文件损坏');
	expect(view.text()).not.toContain('原来的正文');
	expect(fetchMock).toHaveBeenCalledWith(
		'/api/articles',
		expect.objectContaining({ cache: 'no-store' }),
	);
	await view.get('[data-action="open"]').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.id).toBe(firstId);
	expect(draft.drafts.article).toBe(document().content);
	expect(view.get<HTMLInputElement>('[name="document-title"]').element.value).toBe('第一篇文章');
});

test('shows loading and then an empty list, and starts a blank new article without writing', async () => {
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	fetchMock.mockImplementation(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const { view, draft, router } = await open();
	expect(view.get('[data-state="loading"]').text()).toContain('正在读取');
	expect(view.find('[data-state="empty"]').exists()).toBe(false);
	finish!(response({ articles: [], issues: [] }));
	await flushPromises();
	expect(view.get('[data-state="empty"]').text()).toContain('还没有保存的文章');
	await view.get('[data-action="new-article"]').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.path).toBe('/editor');
	expect(draft.drafts.article).toBe('<p></p>');
	expect(draft.article.document).toBeNull();
	expect(
		fetchMock.mock.calls.every(([, options]) => {
			return !options?.method;
		}),
	).toBe(true);
});

test('a list failure is an error, and retry restores metadata instead of claiming an empty list', async () => {
	fetchMock.mockResolvedValueOnce(failure('STORAGE_ERROR', '数据目录读取失败。'));
	const { view } = await open();
	expect(view.get('[data-state="error"]').text()).toContain('数据目录读取失败');
	expect(view.find('[data-state="empty"]').exists()).toBe(false);
	await view.get('[data-state="error"] button').trigger('click');
	await flushPromises();
	expect(view.findAll('.article-row')).toHaveLength(2);
	// A malformed response must also be surfaced, rather than rendering unvalidated data.
	fetchMock.mockResolvedValueOnce(
		response({
			articles: [{ ...articleMetadata(document()), content: '<p>unexpected</p>' }],
			issues: [],
		}),
	);
	await view.get('[data-action="refresh-list"]').trigger('click');
	await flushPromises();
	expect(view.find('[data-state="error"]').exists()).toBe(true);
});

test('rename uses CSRF and metadata only, refreshes order and synchronizes the editor without losing body edits', async () => {
	const { view, draft, router } = await open(`/editor?id=${secondId}`);
	draft.update('article', '<p>未保存的正文</p>');
	await router.push('/articles');
	await flushPromises();
	await rename(view, '第二篇的新名称', secondId);
	const request = fetchMock.mock.calls.find(([, options]) => {
		return options?.method === 'PATCH';
	})!;
	expect(request[1]?.headers).toMatchObject({ 'x-csrf-token': 'test-csrf' });
	expect(JSON.parse(String(request[1]?.body))).toEqual({ name: '第二篇的新名称', revision: 1 });
	expect(view.findAll('.article-row')[0]!.attributes('data-article-id')).toBe(secondId);
	expect(draft.titles.article).toBe('第二篇的新名称');
	expect(draft.article.document?.revision).toBe(2);
	expect(draft.article.baseline?.content).toBe('<p>原来的正文</p>');
	expect(draft.drafts.article).toBe('<p>未保存的正文</p>');
	await view.get(`[data-article-id="${secondId}"] [data-action="open"]`).trigger('click');
	await flushPromises();
	expect(view.get<HTMLInputElement>('[name="document-title"]').element.value).toBe(
		'第二篇的新名称',
	);
	expect(view.text()).toContain('未保存');
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	const bodySave = fetchMock.mock.calls.find(([, options]) => {
		return options?.method === 'PUT';
	})!;
	expect(JSON.parse(String(bodySave[1]?.body))).toMatchObject({
		name: '第二篇的新名称',
		content: '<p>未保存的正文</p>',
		revision: 2,
	});
	await router.push('/articles');
	await flushPromises();
	expect(view.findAll('.article-row')[0]!.text()).toContain('第二篇的新名称');
});

test('rename preserves a locally edited name while updating the saved name baseline', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.titles.article = '编辑器中的未保存名称';
	await router.push('/articles');
	await flushPromises();
	await rename(view, '磁盘中的新名称');
	expect(draft.titles.article).toBe('编辑器中的未保存名称');
	expect(draft.article.baseline?.name).toBe('磁盘中的新名称');
	expect(draft.articleDirty()).toBe(true);
});

test('renaming a newer server revision cannot advance an older body draft revision', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>旧版本的草稿</p>');
	documents[0] = { ...documents[0]!, content: '<p>其他标签页的新正文</p>', revision: 2 };
	await router.push('/articles');
	await flushPromises();
	await rename(view, '最新版的新名称');
	expect(documents[0]!.revision).toBe(3);
	expect(draft.article.document?.revision).toBe(1);
	expect(draft.drafts.article).toBe('<p>旧版本的草稿</p>');
	expect(draft.article.message).toContain('旧版本');
	await view.get(`[data-article-id="${firstId}"] [data-action="open"]`).trigger('click');
	expect(view.find('[role="alertdialog"]').exists()).toBe(true);
	await view.get('[role="alertdialog"] button').trigger('click');
	expect(draft.drafts.article).toBe('<p>旧版本的草稿</p>');
});

test.each([
	['ARTICLE_CONFLICT', '文章已被其他标签页修改。'],
	['ARTICLE_NOT_FOUND', '文章已不存在。'],
])(
	'a %s rename failure retains the name input and draft until explicit refresh',
	async (code, message) => {
		const { view, draft, router } = await open(`/editor?id=${firstId}`);
		draft.update('article', '<p>需要保留的草稿</p>');
		await router.push('/articles');
		await flushPromises();
		fetchMock.mockImplementation(async (url, options) => {
			return options?.method === 'PATCH'
				? failure(code, message)
				: url === '/api/csrf-token'
					? response({ token: 'token' })
					: response({ articles: [], issues: [] });
		});
		await rename(view, '待确认的新名称');
		expect(view.get('#article-rename-error').text()).toContain(message);
		expect(view.get<HTMLInputElement>('[name="rename-name"]').element.value).toBe(
			'待确认的新名称',
		);
		expect(draft.article.document?.revision).toBe(1);
		expect(draft.drafts.article).toBe('<p>需要保留的草稿</p>');
		await view.get('[data-action="refresh-list"]').trigger('click');
		await flushPromises();
		expect(view.find('[data-state="empty"]').exists()).toBe(true);
	},
);

test('blank rename validation does not send a write and cancelling has no side effects', async () => {
	const { view } = await open();
	await rename(view, '   ');
	expect(view.get('#article-rename-error').text()).toContain('请输入文章名称');
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method;
		}),
	).toBe(false);
	await view.get('.article-rename input').trigger('keydown', { key: 'Escape' });
	expect(view.find('.article-rename').exists()).toBe(false);
	expect(documents[0]!.name).toBe('第一篇文章');
});

test('opening another article requires a discard decision and only replaces the draft after a successful read', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>未保存的正文</p>');
	await router.push('/articles');
	await flushPromises();
	await view.get(`[data-article-id="${secondId}"] [data-action="open"]`).trigger('click');
	expect(view.get('[role="alertdialog"]').text()).toContain('第二篇文章');
	await view.get('[role="alertdialog"] button').trigger('click');
	expect(router.currentRoute.value.path).toBe('/articles');
	expect(draft.drafts.article).toBe('<p>未保存的正文</p>');
	documents = documents.filter((value) => {
		return value.id !== secondId;
	});
	await view.get(`[data-article-id="${secondId}"] [data-action="open"]`).trigger('click');
	await view.get('[role="alertdialog"] .ui-button--primary').trigger('click');
	await flushPromises();
	expect(view.get('[role="alert"]').text()).toContain('文章已不存在');
	expect(draft.drafts.article).toBe('<p>未保存的正文</p>');
	documents.push(document(secondId));
	await view.get(`[data-article-id="${secondId}"] [data-action="open"]`).trigger('click');
	await view.get('[role="alertdialog"] .ui-button--primary').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.id).toBe(secondId);
	expect(draft.drafts.article).toBe(document().content);
});

test('new article cancel keeps the existing draft and confirming starts a new document without writing', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>未保存的正文</p>');
	await router.push('/articles');
	await flushPromises();
	await view.get('[data-action="new-article"]').trigger('click');
	await view.get('[role="alertdialog"] button').trigger('click');
	expect(draft.article.document?.id).toBe(firstId);
	await view.get('[data-action="new-article"]').trigger('click');
	await view.get('[role="alertdialog"] .ui-button--primary').trigger('click');
	await flushPromises();
	expect(draft.article.document).toBeNull();
	expect(draft.drafts.article).toBe('<p></p>');
	expect(router.currentRoute.value.query.id).toBeUndefined();
	expect(documents[0]).toEqual(document());
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method;
		}),
	).toBe(false);
});

test('leaving during an article read aborts the request and ignores a late response', async () => {
	const { view, draft, router } = await open();
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	let signal: AbortSignal | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url !== `/api/articles/${firstId}`) {
			return Promise.resolve(response({ templates: [], issues: [] }));
		}
		signal = options?.signal as AbortSignal;
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	await view.get(`[data-article-id="${firstId}"] [data-action="open"]`).trigger('click');
	await flushPromises();
	await router.push('/templates');
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	finish!(response(document()));
	await flushPromises();
	expect(router.currentRoute.value.path).toBe('/templates');
	expect(draft.article.document).toBeNull();
});

test('entering the list during a pending save reads it and refreshes again after the save finishes', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.titles.article = '保存完成后的名称';
	const normalFetch = fetchMock.getMockImplementation()!;
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	let submitted: Record<string, unknown> | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (options?.method === 'PUT') {
			submitted = JSON.parse(String(options.body));
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return normalFetch(url, options);
	});
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(draft.article.saving).toBe(true);
	await router.push('/articles');
	await flushPromises();
	expect(view.findAll('.article-row')).toHaveLength(2);
	expect(view.get('[data-action="new-article"]').attributes('disabled')).toBeDefined();
	documents[0] = { ...documents[0]!, ...submitted, revision: 2 };
	finish!(response(documents[0]));
	await flushPromises();
	expect(router.currentRoute.value.path).toBe('/articles');
	expect(view.get(`[data-article-id="${firstId}"] h2`).text()).toBe('保存完成后的名称');
	expect(
		fetchMock.mock.calls.filter(([url]) => {
			return url === '/api/articles';
		}),
	).toHaveLength(2);
});

test('selecting a name previews server content without modifying any editor draft, baseline or preview preference', async () => {
	window.localStorage.setItem(previewOpenStorageKey, 'true');
	documents[0] = {
		...documents[0]!,
		title: '服务器预览标题',
		author: '保存的作者',
		previewDate: '2026-10-11',
		content: '<p>服务器正文<img src="https://example.com/image.png"></p>',
	};
	const {
		view,
		draft,
		router,
		pinia,
	} = await open();
	draft.openArticle(document());
	draft.update('article', '<p>尚未保存的编辑内容</p>');
	draft.titles.template = '独立模板';
	draft.drafts.template = '<p>模板草稿</p>';
	const before = JSON.stringify(draft.$state);
	const preference = usePreviewSettingsStore(pinia);
	await view
		.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
		.trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.path).toBe('/articles');
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		html: documents[0]!.content,
		title: '服务器预览标题',
		author: '保存的作者',
		date: '2026-10-11',
		footer: '以上为最近保存版本的阅读效果',
	});
	expect(JSON.stringify(draft.$state)).toBe(before);
	expect(preference.editorPreviewOpen).toBe(true);
	expect(window.localStorage.getItem(previewOpenStorageKey)).toBe('true');
	expect(
		view
			.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
			.attributes('aria-expanded'),
	).toBe('true');
	expect(window.document.activeElement).toBe(view.get('#article-list-preview').element);
	await view.get('#article-list-preview [aria-label="收起文章预览"]').trigger('click');
	await flushPromises();
	expect(view.find('#article-list-preview').exists()).toBe(false);
	expect(window.document.activeElement).toBe(
		view.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`).element,
	);
	expect(JSON.stringify(draft.$state)).toBe(before);
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method;
		}),
	).toBe(false);
});

test('out-of-order preview requests are aborted and cannot display an earlier selection', async () => {
	const { view, draft } = await open();
	const pending = new Map<
		string,
		{ signal: AbortSignal; finish: (result: ReturnType<typeof response>) => void }
	>();
	fetchMock.mockImplementation((url, options) => {
		return new Promise((finish) => {
			pending.set(String(url), { signal: options?.signal as AbortSignal, finish });
		});
	});
	await view
		.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
		.trigger('click');
	await flushPromises();
	expect(view.get('#article-list-preview [data-state="loading"]').text()).toContain(
		'正在读取文章预览',
	);
	await view
		.get(`[data-article-id="${secondId}"] [data-action="select-preview"]`)
		.trigger('click');
	await flushPromises();
	expect(pending.get(`/api/articles/${firstId}`)!.signal.aborted).toBe(true);
	pending
		.get(`/api/articles/${secondId}`)!
		.finish(response({ ...document(secondId), content: '<p>第二篇的正文</p>' }));
	await flushPromises();
	pending
		.get(`/api/articles/${firstId}`)!
		.finish(response({ ...document(), content: '<p>迟到的第一篇</p>' }));
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>第二篇的正文</p>');
	expect(view.get('#article-list-preview-heading').text()).toBe('第二篇文章');
	expect(draft.article.document).toBeNull();
});

test.each(['close', 'leave'])('a late preview response stays ignored after %s', async (action) => {
	const { view, router, draft } = await open();
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	let signal: AbortSignal | undefined;
	const api = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation((_url, options) => {
		if (_url !== `/api/articles/${firstId}`) {
			return api(_url, options);
		}
		signal = options?.signal as AbortSignal;
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	await view
		.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
		.trigger('click');
	await flushPromises();
	if (action === 'close') {
		await view.get('#article-list-preview').trigger('keydown', { key: 'Escape' });
	} else {
		await router.push('/drafts');
	}
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	finish!(response(document()));
	await flushPromises();
	expect(view.find('#article-list-preview').exists()).toBe(false);
	expect(draft.article.document).toBeNull();
});

test.each(['ARTICLE_NOT_FOUND', 'INVALID_DOCUMENT'])(
	'a %s preview error clears the previous body and supports retry without losing the draft',
	async (code) => {
		const { view, draft } = await open();
		draft.update('article', '<p>保留的未保存草稿</p>');
		await view
			.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
			.trigger('click');
		await flushPromises();
		expect(view.findComponent(PhonePreview).exists()).toBe(true);
		fetchMock.mockResolvedValueOnce(failure(code, '这篇文章暂时无法读取。'));
		await view
			.get(`[data-article-id="${secondId}"] [data-action="select-preview"]`)
			.trigger('click');
		await flushPromises();
		expect(view.findComponent(PhonePreview).exists()).toBe(false);
		expect(view.get('#article-list-preview [role="alert"]').text()).toContain(
			'这篇文章暂时无法读取',
		);
		await view.get('#article-list-preview [role="alert"] button').trigger('click');
		await flushPromises();
		expect(view.get('#article-list-preview-heading').text()).toBe('第二篇文章');
		expect(view.findComponent(PhonePreview).exists()).toBe(true);
		expect(draft.drafts.article).toBe('<p>保留的未保存草稿</p>');
	},
);

test('refresh and rename update a selected preview, while a removed record clears it with an explicit error', async () => {
	const { view, draft } = await open();
	await view
		.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
		.trigger('click');
	await flushPromises();
	await rename(view, '列表重命名后的名称');
	expect(view.get('#article-list-preview-heading').text()).toBe('列表重命名后的名称');
	documents[0] = { ...documents[0]!, revision: 3, content: '<p>重新保存的正文</p>' };
	await view.get('[data-action="refresh-list"]').trigger('click');
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>重新保存的正文</p>');
	documents = documents.filter((article) => {
		return article.id !== firstId;
	});
	await view.get('[data-action="refresh-list"]').trigger('click');
	await flushPromises();
	expect(view.findComponent(PhonePreview).exists()).toBe(false);
	expect(view.get('#article-list-preview [role="alert"]').text()).toContain('已不在列表中');
	expect(draft.article.document).toBeNull();
});

test('list preview reuses manual copying with image placeholders without changing the source', async () => {
	documents[0] = {
		...documents[0]!,
		content: '<p>保存的正文<img src="https://example.com/image.png">继续阅读</p>',
	};
	const { view } = await open();
	await view
		.get(`[data-article-id="${firstId}"] [data-action="select-preview"]`)
		.trigger('click');
	await flushPromises();
	const source = view.getComponent(PhonePreview).props('html');
	const manualButton = view.findAll('#article-list-preview button').find((button) => {
		return button.text() === '手动复制';
	})!;
	await manualButton.trigger('click');
	await flushPromises();
	const manual = view.get('#article-list-preview .article-copy-manual');
	expect(manual.get('.article-copy-body').text()).toBe('保存的正文[图片]继续阅读');
	expect(manual.find('img').exists()).toBe(false);
	expect(view.getComponent(PhonePreview).props('html')).toBe(source);
	expect(manual.get<HTMLTextAreaElement>('textarea').element.value).toContain('[图片]');
});

test('a list copy saves the server version without replacing current editor content', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>仅在编辑器里的新内容</p>');
	const before = JSON.stringify(draft.$state);
	await router.push('/articles');
	await flushPromises();
	await view.get(`[data-article-id="${firstId}"] [data-action="duplicate"]`).trigger('click');
	await flushPromises();
	expect(view.findAll('.article-row')).toHaveLength(3);
	expect(documents[2]!.content).toBe(documents[0]!.content);
	expect(documents[2]!.id).not.toBe(firstId);
	expect(JSON.stringify(draft.$state)).toBe(before);
	const request = fetchMock.mock.calls.find(([url]) => {
		return url === `/api/articles/${firstId}/duplicate`;
	})!;
	expect(JSON.parse(String(request[1]?.body))).toEqual({ revision: 1 });
	expect(request[1]?.headers).toMatchObject({ 'x-csrf-token': 'test-csrf' });
});

test('delete confirmation can be cancelled and soft deletion clears preview, preserves edits and supports read-only restore', async () => {
	const { view, draft, router } = await open(`/editor?id=${firstId}`);
	draft.update('article', '<p>需要保留的修改</p>');
	await router.push('/articles');
	await flushPromises();
	const selector = `[data-article-id="${firstId}"]`;
	await view.get(`${selector} [data-action="select-preview"]`).trigger('click');
	await flushPromises();
	await view.get(`${selector} [data-action="delete"]`).trigger('click');
	expect(view.get('[role="alertdialog"]').text()).toContain('第一篇文章');
	await view.get('[role="alertdialog"]').trigger('keydown', { key: 'Escape' });
	expect(documents[0]!.deletedAt).toBeNull();
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method === 'DELETE';
		}),
	).toBe(false);
	await view.get(`${selector} [data-action="delete"]`).trigger('click');
	await view.get('[data-action="confirm-delete"]').trigger('click');
	await flushPromises();
	expect(view.find(selector).exists()).toBe(false);
	expect(view.find('#article-list-preview').exists()).toBe(false);
	expect(draft.drafts.article).toBe('<p>需要保留的修改</p>');
	expect(draft.article.deleted).toBe(true);
	expect(draft.article.document?.revision).toBe(1);
	await view.get('[data-action="view-deleted"]').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.deleted).toBe('true');
	expect(view.get(`${selector} .article-dates`).text()).toContain('删除于');
	expect(view.find(`${selector} [data-action="open"]`).exists()).toBe(false);
	await view.get(`${selector} [data-action="select-preview"]`).trigger('click');
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe(documents[0]!.content);
	expect(view.getComponent(PhonePreview).props('footer')).toContain('只读');
	await view.get(`${selector} [data-action="restore"]`).trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.deleted).toBeUndefined();
	expect(view.get(selector).text()).toContain('第一篇文章');
	expect(documents[0]!.deletedAt).toBeNull();
	expect(documents[0]!.revision).toBe(3);
	expect(draft.article.document?.revision).toBe(1);
	expect(draft.drafts.article).toBe('<p>需要保留的修改</p>');
	expect(draft.article.deleted).toBe(true);
});

test.each(['ARTICLE_CONFLICT', 'STORAGE_ERROR'])(
	'a %s deletion failure retains the confirmation and current edits',
	async (code) => {
		const { view, draft } = await open();
		draft.openArticle(document());
		draft.update('article', '<p>未保存修改</p>');
		const normal = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation((url, options) => {
			return options?.method === 'DELETE'
				? Promise.resolve(failure(code, '删除失败，请保留内容。'))
				: normal(url, options);
		});
		await view.get(`[data-article-id="${firstId}"] [data-action="delete"]`).trigger('click');
		await view.get('[data-action="confirm-delete"]').trigger('click');
		await flushPromises();
		expect(view.get('[role="alertdialog"] [role="alert"]').text()).toContain('删除失败');
		expect(documents[0]!.deletedAt).toBeNull();
		expect(draft.article.deleted).toBe(false);
		expect(draft.drafts.article).toBe('<p>未保存修改</p>');
		await view.get('[role="alertdialog"] button').trigger('click');
		expect(view.find('[role="alertdialog"]').exists()).toBe(false);
	},
);

test('switching list modes aborts a pending read and ignores its late response', async () => {
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	let signal: AbortSignal | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/articles') {
			signal = options?.signal as AbortSignal;
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return Promise.resolve(response({ articles: [], issues: [] }));
	});
	const { view } = await open();
	await view.get('[data-action="view-deleted"]').trigger('click');
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	finish!(response({ articles: [articleMetadata(document())], issues: [] }));
	await flushPromises();
	expect(view.find('.article-row').exists()).toBe(false);
	expect(view.get('[data-state="empty"]').text()).toContain('没有已删除');
});

test('a failed restoration retains the deleted list and never advances the editor baseline', async () => {
	documents[0] = { ...documents[0]!, deletedAt: '2026-10-11T00:00:00.000Z', revision: 2 };
	const { view, draft } = await open('/articles?deleted=true');
	draft.openArticle(document());
	draft.update('article', '<p>旧标签页修改</p>');
	const normal = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation((url, options) => {
		return String(url).endsWith('/restore')
			? Promise.resolve(failure('ARTICLE_CONFLICT', '修订已变化。'))
			: normal(url, options);
	});
	await view.get('[data-action="restore"]').trigger('click');
	await flushPromises();
	expect(view.get('[role="alert"]').text()).toContain('修订已变化');
	expect(view.find('[data-action="restore"]').exists()).toBe(true);
	expect(documents[0]!.deletedAt).not.toBeNull();
	expect(draft.article.document?.revision).toBe(1);
	expect(draft.drafts.article).toBe('<p>旧标签页修改</p>');
});
