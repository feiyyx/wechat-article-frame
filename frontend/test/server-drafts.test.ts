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
import { readDraft } from '../src/request/draft';
import { listRecovery } from '../src/component/editor/recovery-storage';
import {
	articleInputSchema,
	articleUpdateSchema,
	type ArticleDocument,
} from '../../backend/app/lib/article-document';
import {
	draftInputSchema,
	draftUpdateSchema,
	type DraftDocument,
} from '../../backend/app/lib/draft-document';
import { articleMetadata } from '../../backend/app/lib/article-fields';
import { draftMetadata } from '../../backend/app/lib/draft-fields';
import { previewOpenStorageKey } from '../src/store/preview.store';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
function uuid(value: number) {
	return `00000000-0000-4000-8000-${String(value).padStart(12, '0')}`;
}
const articleId = uuid(101);
const draftId = uuid(201);
function article(): ArticleDocument {
	return {
		formatVersion: 1,
		id: articleId,
		type: 'article',
		name: '来源文章',
		title: '来源标题',
		summary: '',
		author: '作者',
		previewDate: null,
		content: '<p>文章原正文</p>',
		styleVersion: 1,
		status: 'draft',
		resources: [],
		deletedAt: null,
		createdAt: '2026-10-11T00:00:00.000Z',
		updatedAt: '2026-10-11T00:00:00.000Z',
		revision: 1,
	};
}
function working(patch: Partial<DraftDocument> = {}): DraftDocument {
	return {
		...article(),
		id: draftId,
		type: 'article-draft',
		name: '',
		sourceArticleId: null,
		sourceArticleRevision: null,
		...patch,
	};
}
function response(
	data: unknown,
	draftState = {
		status: 'available' as const,
		drafts: [] as ReturnType<typeof draftMetadata>[],
		issues: [],
	},
) {
	return {
		ok: true,
		json: async () => {
			return { success: true, data, draftState };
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
let articles: Map<string, ArticleDocument>;
let drafts: Map<string, DraftDocument>;
let nextDraft: number;
let nextArticle: number;
beforeEach(() => {
	articles = new Map([[articleId, article()]]);
	drafts = new Map();
	nextDraft = 201;
	nextArticle = 301;
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	serve();
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	host?.remove();
	host = undefined;
	jest.useRealTimers();
	await flushPromises();
});
function serve() {
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/health') {
			return healthyResponse();
		}
		if (url === '/api/csrf-token') {
			return response({ token: 'draft-csrf' });
		}
		const path = new URL(String(url), 'http://localhost').pathname;
		const method = options?.method ?? 'GET';
		const isDraft = path.startsWith('/api/drafts');
		const body: unknown = options?.body ? JSON.parse(String(options.body)) : undefined;
		const associated = (id: string) => {
			return {
				drafts: [...drafts.values()]
					.filter((draft) => {
						return draft.sourceArticleId === id && draft.deletedAt === null;
					})
					.sort((a, b) => {
						return b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id);
					})
					.map(draftMetadata),
				issues: [],
			};
		};
		if (path.endsWith('/drafts') && path.startsWith('/api/articles/')) {
			return response(associated(path.split('/')[3]!));
		}
		if (path === '/api/drafts' && method === 'POST') {
			const input = draftInputSchema.parse(body);
			if (input.sourceArticleId && associated(input.sourceArticleId).drafts.length) {
				return failure('DRAFT_EXISTS', '文章已有草稿，请确认覆盖。');
			}
			while (drafts.has(uuid(nextDraft))) {
				nextDraft++;
			}
			const document: DraftDocument = {
				...working(),
				...input,
				id: uuid(nextDraft++),
				updatedAt: '2026-10-11T01:00:00.000Z',
			};
			drafts.set(document.id, document);
			return response(document);
		}
		if (path === '/api/articles' && method === 'POST') {
			const input = articleInputSchema.parse(body);
			const document: ArticleDocument = { ...article(), ...input, id: uuid(nextArticle++) };
			articles.set(document.id, document);
			return response(document);
		}
		if (path === '/api/articles') {
			return response({
				articles: [...articles.values()]
					.filter((document) => {
						return !document.deletedAt;
					})
					.map(articleMetadata),
				issues: [],
			});
		}
		const id = path.split('/')[3]!;
		const current = isDraft ? drafts.get(id) : articles.get(id);
		if (!current) {
			return failure(
				isDraft ? 'DRAFT_NOT_FOUND' : 'ARTICLE_NOT_FOUND',
				'来源或草稿不存在，当前内容仍保留。',
			);
		}
		if (method === 'GET') {
			return current.deletedAt
				? failure(
						isDraft ? 'DRAFT_DELETED' : 'ARTICLE_DELETED',
						'文档已删除，当前内容仍保留。',
					)
				: response(current, { status: 'available', ...associated(id) });
		}
		if (isDraft) {
			const { revision, ...input } = draftUpdateSchema.parse(body);
			if (current.revision !== revision) {
				return failure('DRAFT_CONFLICT', '草稿已被其他窗口修改。');
			}
			const previous = drafts.get(id)!;
			if (path.endsWith('/overwrite')) {
				const source = articles.get(input.sourceArticleId!);
				if (!source || source.revision !== input.sourceArticleRevision) {
					return failure('ARTICLE_CONFLICT', '来源文章已变化，当前内容已保留。');
				}
			}
			const document: DraftDocument = {
				...previous,
				...input,
				revision: revision + 1,
				updatedAt: '2026-10-11T01:01:00.000Z',
			};
			drafts.set(id, document);
			return response(document);
		}
		const { revision, ...input } = articleUpdateSchema.parse(body);
		if (current.revision !== revision) {
			return failure('ARTICLE_CONFLICT', '来源文章已更新，请保留草稿或另存。');
		}
		if (current.deletedAt) {
			return failure('ARTICLE_DELETED', '来源文章已删除，请另存或恢复后核对。');
		}
		const document: ArticleDocument = {
			...articles.get(id)!,
			...input,
			revision: revision + 1,
		};
		articles.set(id, document);
		return response(document);
	});
}
async function open(path = '/editor?kind=article') {
	host?.remove();
	host = document.createElement('div');
	document.body.append(host);
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { attachTo: host, global: { plugins: [pinia, router] } });
	await flushPromises();
	return { view: wrapper, draft, router };
}
async function keep(view: VueWrapper) {
	await view.get('[data-action="keep-draft"]').trigger('click');
	await flushPromises();
	const confirm = document.querySelector<HTMLButtonElement>('[data-action="confirm-draft"]');
	if (confirm) {
		confirm.click();
		await flushPromises();
	}
}

test('an unnamed first draft creates an independent server snapshot and a reloadable draft link', async () => {
	const { view, draft, router } = await open();
	draft.update('article', '<p>未命名的创作内容</p>');
	await keep(view);
	expect(drafts.size).toBe(1);
	expect(articles.size).toBe(1);
	expect(draft.article.document).toBeNull();
	expect(draft.article.baseline).toBeNull();
	expect(draft.workingDraft.document?.name).toBe('');
	expect(draft.workingDraft.document?.sourceArticleId).toBeNull();
	expect(draft.workingDirty()).toBe(false);
	expect(router.currentRoute.value.query).toMatchObject({ draftId });
	expect(router.currentRoute.value.query.id).toBeUndefined();
	expect(view.get('.server-draft-status').text()).toMatch(/草稿于 \d+ 秒前保存/);
	expect(view.get('.server-draft-status time').attributes('datetime')).toBe(
		'2026-10-11T01:00:00.000Z',
	);
	const write = fetchMock.mock.calls.find(([url, options]) => {
		return url === '/api/drafts' && options?.method === 'POST';
	})!;
	expect(write[1]?.headers).toMatchObject({ 'x-csrf-token': 'draft-csrf' });
	expect(JSON.parse(String(write[1]?.body))).toMatchObject({
		type: 'article-draft',
		name: '',
		sourceArticleId: null,
		sourceArticleRevision: null,
	});
});

test('a linked draft preserves the article baseline and subsequent saves update only the same draft ID', async () => {
	const { view, draft } = await open(`/editor?id=${articleId}`);
	const original = JSON.stringify(articles.get(articleId));
	const baseline = JSON.stringify(draft.article.baseline);
	draft.update('article', '<p>独立编辑的工作草稿</p>');
	await keep(view);
	expect(draft.workingDraft.document).toMatchObject({
		sourceArticleId: articleId,
		sourceArticleRevision: 1,
	});
	expect(JSON.stringify(draft.article.baseline)).toBe(baseline);
	expect(draft.articleDirty()).toBe(true);
	draft.update('article', '<p>第二次草稿修改</p>');
	await keep(view);
	expect(drafts.size).toBe(1);
	expect(draft.workingDraft.document?.revision).toBe(2);
	expect(JSON.stringify(articles.get(articleId))).toBe(original);
	expect(draft.article.document?.revision).toBe(1);
	expect(
		fetchMock.mock.calls.some(([url, options]) => {
			return url === `/api/drafts/${draftId}` && options?.method === 'PUT';
		}),
	).toBe(true);
});

test('a fresh session restores a linked draft without reading or requiring its source article', async () => {
	articles.clear();
	drafts.set(
		draftId,
		working({
			name: '孤立草稿',
			sourceArticleId: articleId,
			sourceArticleRevision: 7,
			content: '<p>完整的独立快照</p>',
		}),
	);
	const { view, draft } = await open(`/editor?kind=article&draftId=${draftId}`);
	expect(draft.drafts.article).toBe('<p>完整的独立快照</p>');
	expect(draft.articleSaveTarget()).toEqual({ id: articleId, revision: 7 });
	expect(draft.article.document).toBeNull();
	expect(view.get<HTMLInputElement>('[name="document-title"]').element.value).toBe('孤立草稿');
	expect(
		fetchMock.mock.calls.some(([url]) => {
			return url === `/api/articles/${articleId}`;
		}),
	).toBe(false);
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.text()).toContain('来源或草稿不存在');
	expect(draft.workingDraft.active).toBe(true);
	expect(draft.drafts.article).toBe('<p>完整的独立快照</p>');
	await view.get('[data-action="save-copy"]').trigger('click');
	await flushPromises();
	expect(articles.size).toBe(1);
	expect(drafts.size).toBe(1);
	expect(draft.article.document?.id).not.toBe(articleId);
});

test('saving a linked working draft as an article checks its source revision and retains the server draft', async () => {
	drafts.set(
		draftId,
		working({
			name: '正式保存的文章',
			sourceArticleId: articleId,
			sourceArticleRevision: 1,
			content: '<p>保存回文章的内容</p>',
		}),
	);
	const { view, draft, router } = await open(`/editor?draftId=${draftId}`);
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(articles.get(articleId)?.revision).toBe(2);
	expect(articles.get(articleId)?.content).toBe('<p>保存回文章的内容</p>');
	expect(drafts.get(draftId)?.revision).toBe(1);
	expect(drafts.get(draftId)?.sourceArticleRevision).toBe(1);
	expect(draft.workingDraft.active).toBe(false);
	expect(router.currentRoute.value.query.id).toBe(articleId);
	expect(view.get('.server-draft-status').text()).toContain('副本仍保留');
	draft.update('article', '<p>正式保存后的下一轮工作</p>');
	await keep(view);
	expect(drafts.size).toBe(1);
	expect(draft.workingDraft.document).toMatchObject({
		id: draftId,
		sourceArticleId: articleId,
		sourceArticleRevision: 2,
	});
});

test('an unlinked draft saves as a new article while retaining its original snapshot', async () => {
	drafts.set(draftId, working({ name: '来自新草稿', content: '<p>新文章正文</p>' }));
	const { view, draft } = await open(`/editor?draftId=${draftId}`);
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(draft.article.document?.id).toBe(uuid(301));
	expect(drafts.get(draftId)?.sourceArticleId).toBeNull();
	expect(drafts.get(draftId)?.content).toBe('<p>新文章正文</p>');
	expect(articles.get(articleId)).toEqual(article());
});

test.each(['changed', 'deleted'])(
	'a %s source cannot be overwritten or restored by publishing a working draft',
	async (state) => {
		drafts.set(
			draftId,
			working({
				name: '需要保留的草稿',
				sourceArticleId: articleId,
				sourceArticleRevision: 1,
				content: '<p>不能丢失的内容</p>',
			}),
		);
		articles.set(articleId, {
			...article(),
			revision: state === 'changed' ? 2 : 1,
			deletedAt: state === 'deleted' ? '2026-10-11T01:00:00.000Z' : null,
		});
		const { view, draft } = await open(`/editor?draftId=${draftId}`);
		await view.get('[data-action="save"]').trigger('click');
		await flushPromises();
		expect(draft.workingDraft.active).toBe(true);
		expect(draft.workingDraft.document?.sourceArticleRevision).toBe(1);
		expect(draft.drafts.article).toBe('<p>不能丢失的内容</p>');
		expect(articles.get(articleId)?.content).toBe(article().content);
		if (state === 'deleted') {
			expect(view.get('[data-action="save"]').attributes('disabled')).toBeDefined();
			expect(view.get('[data-action="keep-draft"]').attributes('disabled')).toBeUndefined();
		}
	},
);

test('slow draft responses preserve newer edits and cannot claim those edits were saved', async () => {
	const { view, draft } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>请求发起时的内容</p>');
	const normal = fetchMock.getMockImplementation()!;
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	let sent: unknown;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/drafts' && options?.method === 'POST') {
			sent = JSON.parse(String(options.body));
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return normal(url, options);
	});
	await keep(view);
	draft.update('article', '<p>等待期间的新输入</p>');
	finish!(response({ ...working(), ...draftInputSchema.parse(sent) }));
	await flushPromises();
	expect(draft.drafts.article).toBe('<p>等待期间的新输入</p>');
	expect(draft.workingDraft.baseline?.content).toBe('<p>请求发起时的内容</p>');
	expect(draft.workingDirty()).toBe(true);
	expect(view.get('.save-location summary').text()).toContain('最新修改尚未备份');
	expect(draft.article.document?.revision).toBe(1);
	expect(view.get('[data-testid="draft-save-success"]').text()).toContain('之后的修改仍未保存');
});

test.each(['STORAGE_ERROR', 'IMAGE_NOT_PERSISTED', 'DRAFT_CONFLICT'])(
	'a %s save error keeps the previous draft revision and current edits',
	async (code) => {
		drafts.set(draftId, working({ name: '已保存草稿' }));
		const { view, draft } = await open(`/editor?draftId=${draftId}`);
		draft.update('article', '<p>失败时不能丢失的内容</p>');
		const normal = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation((url, options) => {
			return options?.method === 'PUT'
				? Promise.resolve(failure(code, '草稿保存失败，内容保留。'))
				: normal(url, options);
		});
		await keep(view);
		expect(draft.workingDraft.document?.revision).toBe(1);
		expect(draft.workingDraft.baseline?.content).toBe(working().content);
		expect(draft.drafts.article).toBe('<p>失败时不能丢失的内容</p>');
		expect(draft.workingDraft.failed).toBe(true);
		expect(draft.workingDraft.conflicted).toBe(code === 'DRAFT_CONFLICT');
	},
);

test('article and manual draft writes cannot overlap', async () => {
	const { view, draft } = await open(`/editor?id=${articleId}`);
	const normal = fetchMock.getMockImplementation()!;
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/drafts' && options?.method === 'POST') {
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return normal(url, options);
	});
	await keep(view);
	expect(draft.workingDraft.saving).toBe(true);
	await view.get('[data-action="save"]').trigger('click');
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method === 'PUT';
		}),
	).toBe(false);
	finish!(
		response(
			working({ name: article().name, sourceArticleId: articleId, sourceArticleRevision: 1 }),
		),
	);
	await flushPromises();
	expect(draft.writing()).toBe(false);
});

test('a late save cannot attach an earlier draft to a newly created article session', async () => {
	const { view, draft } = await open();
	const normal = fetchMock.getMockImplementation()!;
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/drafts' && options?.method === 'POST') {
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return normal(url, options);
	});
	await keep(view);
	draft.newArticle();
	draft.update('article', '<p>新的创作会话</p>');
	finish!(response(working()));
	await flushPromises();
	expect(draft.workingDraft.document).toBeNull();
	expect(draft.drafts.article).toBe('<p>新的创作会话</p>');
	expect(draft.writing()).toBe(false);
});

test('ambiguous article and draft IDs are rejected without reading either or losing content', async () => {
	const { view, draft, router } = await open();
	draft.update('article', '<p>当前编辑内容</p>');
	fetchMock.mockClear();
	await router.push(`/editor?id=${articleId}&draftId=${draftId}`);
	await flushPromises();
	expect(view.get('[role="alert"]').text()).toContain('不能同时指定');
	expect(draft.drafts.article).toBe('<p>当前编辑内容</p>');
	expect(fetchMock).not.toHaveBeenCalled();
});

test('switching to another working draft requires a discard decision and cancellation restores the current link', async () => {
	drafts.set(draftId, working({ name: '目标草稿' }));
	const { view, draft, router } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>还未保存的原内容</p>');
	await router.push(`/editor?draftId=${draftId}`);
	await flushPromises();
	expect(view.get('[role="alertdialog"]').text()).toContain('替换当前');
	await view.get('[role="alertdialog"] button').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.id).toBe(articleId);
	expect(draft.drafts.article).toBe('<p>还未保存的原内容</p>');
	await router.push(`/editor?draftId=${draftId}`);
	await flushPromises();
	await view.get('[data-action="confirm-load"]').trigger('click');
	await flushPromises();
	await listRecovery();
	await flushPromises();
	expect(draft.workingDraft.document?.id).toBe(draftId);
	expect(draft.drafts.article).toBe(working().content);
});

test('an unmounted draft read is aborted and a late response cannot replace current content', async () => {
	let signal: AbortSignal | undefined;
	let finish: ((result: ReturnType<typeof response>) => void) | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === `/api/drafts/${draftId}`) {
			signal = options?.signal as AbortSignal;
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return Promise.resolve(healthyResponse());
	});
	const { draft, router } = await open(`/editor?draftId=${draftId}`);
	await router.push('/templates');
	await flushPromises();
	finish!(response(working()));
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	expect(draft.workingDraft.document).toBeNull();
});

test('saved working copies do not masquerade as the original article when opened from the article list', async () => {
	const { view, draft, router } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>只存在于工作草稿的修改</p>');
	await keep(view);
	await router.push('/articles');
	await flushPromises();
	await view.get(`[data-article-id="${articleId}"] [data-action="open"]`).trigger('click');
	await flushPromises();
	expect(draft.workingDraft.active).toBe(false);
	expect(draft.drafts.article).toBe(article().content);
	expect(drafts.size).toBe(1);
});

test('invalid draft IDs, types and source pairs never become accepted editing state', async () => {
	fetchMock.mockResolvedValue(
		response({ ...working(), sourceArticleId: articleId, sourceArticleRevision: null }),
	);
	await expect(readDraft(draftId)).rejects.toThrow('草稿格式不受支持');
	fetchMock.mockResolvedValue(response({ ...working(), type: 'article' }));
	await expect(readDraft(draftId)).rejects.toThrow('草稿格式不受支持');
	fetchMock.mockClear();
	await expect(readDraft('../private')).rejects.toThrow('ID 不正确');
	expect(fetchMock).not.toHaveBeenCalled();
});

test('save explanation is available on hover and keyboard focus, while an unsaved draft has no status card', async () => {
	const { view } = await open(`/editor?id=${articleId}`);
	expect(view.get('.editor-save-status [role="status"]').text()).toBe('已保存');
	expect(view.find('.ui-tooltip-trigger svg').exists()).toBe(true);
	expect(view.text()).not.toContain('草稿尚未保存');
	expect(view.find('.server-draft-status').exists()).toBe(false);
	await view.get('.ui-tooltip').trigger('mouseenter');
	expect(view.get('[role="tooltip"]').text()).toContain('文章和服务器草稿分别保存');
	await view.get('.ui-tooltip').trigger('mouseleave');
	expect(view.find('[role="tooltip"]').exists()).toBe(false);
	view.get<HTMLButtonElement>('.ui-tooltip-trigger').element.focus();
	await flushPromises();
	expect(view.find('[role="tooltip"]').exists()).toBe(true);
	await view.get('.ui-tooltip-trigger').trigger('keydown', { key: 'Escape' });
	expect(view.find('[role="tooltip"]').exists()).toBe(false);
});

test('successful first manual save shows a closable inline alert for exactly three seconds', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>首次保存的草稿</p>');
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	await keep(view);
	expect(view.get('[data-testid="draft-save-success"]').text()).toContain('草稿已保存到服务器');
	await jest.advanceTimersByTimeAsync(2999);
	expect(view.find('[data-testid="draft-save-success"]').exists()).toBe(true);
	await jest.advanceTimersByTimeAsync(1);
	expect(view.find('[data-testid="draft-save-success"]').exists()).toBe(false);
	expect(draft.workingDraft.document?.revision).toBe(1);
	await keep(view);
	await view.get('[aria-label="关闭成功提示"]').trigger('click');
	expect(view.find('[data-testid="draft-save-success"]').exists()).toBe(false);
});

test('an existing draft is returned with the article and cancellation, Escape and confirmation never silently overwrite it', async () => {
	drafts.set(
		draftId,
		working({ name: '已有服务器草稿', sourceArticleId: articleId, sourceArticleRevision: 1 }),
	);
	const { view, draft } = await open(`/editor?id=${articleId}`);
	const state = draft.article.draftState;
	expect(state?.status === 'available' && state.drafts[0]?.id).toBe(draftId);
	draft.update('article', '<p>当前未保存的修改</p>');
	await view.get('[data-action="keep-draft"]').trigger('click');
	await flushPromises();
	const dialog = document.querySelector<HTMLElement>('[role="dialog"]')!;
	expect(dialog.textContent).toContain('已有服务器草稿');
	expect(document.activeElement?.hasAttribute('data-dialog-cancel')).toBe(true);
	expect(drafts.get(draftId)?.revision).toBe(1);
	const confirm = dialog.querySelector<HTMLButtonElement>('[data-action="confirm-draft"]')!;
	confirm.focus();
	confirm.dispatchEvent(
		new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }),
	);
	expect(document.activeElement?.getAttribute('aria-label')).toBe('关闭对话框');
	dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
	await flushPromises();
	expect(document.querySelector('[role="dialog"]')).toBeNull();
	expect(draft.drafts.article).toBe('<p>当前未保存的修改</p>');
	expect(drafts.get(draftId)?.revision).toBe(1);
	await keep(view);
	expect(drafts.size).toBe(1);
	expect(drafts.get(draftId)?.revision).toBe(2);
	expect(drafts.get(draftId)?.content).toBe('<p>当前未保存的修改</p>');
	expect(articles.get(articleId)).toEqual(article());
});

test('confirmation retains the inspected revision and cannot cover a draft changed in another window', async () => {
	drafts.set(draftId, working({ sourceArticleId: articleId, sourceArticleRevision: 1 }));
	const { view, draft } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>本窗口的内容</p>');
	await view.get('[data-action="keep-draft"]').trigger('click');
	await flushPromises();
	drafts.set(
		draftId,
		working({
			sourceArticleId: articleId,
			sourceArticleRevision: 1,
			revision: 2,
			content: '<p>其他窗口已保存</p>',
		}),
	);
	document.querySelector<HTMLButtonElement>('[data-action="confirm-draft"]')!.click();
	await flushPromises();
	expect(drafts.get(draftId)?.content).toBe('<p>其他窗口已保存</p>');
	expect(draft.drafts.article).toBe('<p>本窗口的内容</p>');
	expect(view.get('[role="alert"]').text()).toContain('其他窗口修改');
	expect(view.find('[data-testid="draft-save-success"]').exists()).toBe(false);
});

test('saving a new article from an unlinked draft lets the next confirmed save bind that same draft ID', async () => {
	drafts.set(draftId, working({ name: '新文章的当前草稿' }));
	const { view, draft } = await open(`/editor?draftId=${draftId}`);
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	draft.update('article', '<p>新文章下一轮编辑</p>');
	await keep(view);
	expect(drafts.size).toBe(1);
	expect(drafts.get(draftId)).toMatchObject({
		sourceArticleId: uuid(301),
		sourceArticleRevision: 1,
		revision: 2,
	});
});

test('a save stopped by a missing name repeats a short reason and focuses the name field in the bottom bar', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>没有名称的正文</p>');
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.get('.editor-save-feedback').text()).toContain('名称不能为空');
	const action = view.get('[data-action="resolve-save-name"]');
	await action.trigger('click');
	expect(document.activeElement).toBe(
		view.get<HTMLInputElement>('[name="document-title"]').element,
	);
	expect(draft.drafts.article).toBe('<p>没有名称的正文</p>');
	// A later successful save replaces the failure instead of interrupting again.
	draft.titles.article = '补上名称';
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.find('.editor-save-feedback').exists()).toBe(false);
});

test('a save stopped by an unprocessed image reports it next to the save buttons', async () => {
	const { view, draft } = await open();
	draft.titles.article = '图片文章';
	draft.update('article', '<p>正文<img src="blob:http://localhost/pending"></p>');
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.get('.editor-save-feedback').text()).toContain('图片');
	expect(view.find('[data-action="resolve-save-image"]').exists()).toBe(true);
	expect(draft.drafts.article).toContain('blob:');
});

test('a revision conflict offers checking the newest version from the bottom bar', async () => {
	const { view, draft } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>基于旧版本的输入</p>');
	articles.set(articleId, { ...article(), revision: 3, content: '<p>其他窗口的新正文</p>' });
	draft.titles.article = article().name;
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(view.get('.editor-save-feedback').text()).toContain('服务器已有新版本');
	await view.get('[data-action="resolve-save-conflict"]').trigger('click');
	for (let round = 0; round < 8; round++) {
		await flushPromises();
	}
	expect(draft.article.document?.revision).toBe(3);
	expect(draft.drafts.article).toBe('<p>其他窗口的新正文</p>');
});

test('the bottom-bar failure stays visible and single in the split preview layout', async () => {
	window.localStorage.setItem(previewOpenStorageKey, 'true');
	try {
		const { view, draft } = await open();
		draft.update('article', '<p>分栏时的正文</p>');
		await view.get('[data-action="save"]').trigger('click');
		await flushPromises();
		expect(view.find('.editor-preview-panel').exists()).toBe(true);
		expect(view.findAll('.editor-save-feedback')).toHaveLength(1);
		expect(view.get('.editor-action-bar .editor-save-feedback').text()).toContain(
			'名称不能为空',
		);
	} finally {
		window.localStorage.clear();
	}
});

test('W01 reading a different saved preview cannot replace the last explicitly edited draft', async () => {
	drafts.set(draftId, working({ name: '草稿 B' }));
	const { router, view } = await open(`/editor?draftId=${draftId}`);
	await router.push(`/preview/${articleId}`);
	await flushPromises();
	await router.push('/');
	await flushPromises();
	const link = view.get('[data-action=resume-edit]');
	expect(link.text()).toContain('草稿 B');
	await link.trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.query.draftId).toBe(draftId);
});

test('W02 explains the server destination and reason for pausing autosave without a ticking status', async () => {
	const { view, draft } = await open(`/editor?id=${articleId}`);
	expect(view.get('.save-location summary').text()).toContain('文章已保存');
	draft.update('article', '<p>服务器草稿</p>');
	await keep(view);
	expect(view.get('.save-location summary').text()).toContain('已存服务器草稿');
	draft.workingDraft.pausedForTemplate = true;
	draft.workingDraft.paused = true;
	await flushPromises();
	const status = view.get('.save-location');
	expect(status.text()).toContain('自动保存暂停');
	expect(status.text()).toContain('手动保存草稿');
	expect(status.text()).not.toContain('秒前');
});
