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
import PhonePreview from '../src/component/preview/phone-preview';
import { listDrafts } from '../src/request/draft';
import { listRecovery } from '../src/component/editor/recovery-storage';
import type { DraftDocument, DraftList } from '../../backend/app/lib/draft-document';
import type { ArticleMetadata, ArticleDocument } from '../../backend/app/lib/article-document';
import { articleRevisionSchema } from '../../backend/app/lib/article-document';
import { draftUpdateSchema } from '../../backend/app/lib/draft-document';
import { draftMetadata } from '../../backend/app/lib/draft-fields';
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
const sourceId = uuid(100);
const currentId = uuid(1);
const retainedId = uuid(2);
const independentId = uuid(3);
const deletedId = uuid(4);
function workingDocument(id = currentId, patch: Partial<DraftDocument> = {}): DraftDocument {
	return {
		formatVersion: 1,
		type: 'article-draft',
		id,
		name: '当前工作草稿',
		title: '预览标题',
		summary: '摘要',
		author: '作者',
		previewDate: '2026-10-12',
		content: '<p>服务器草稿正文</p>',
		styleVersion: 1,
		status: 'draft',
		resources: [],
		sourceArticleId: sourceId,
		sourceArticleRevision: 1,
		deletedAt: null,
		revision: 1,
		createdAt: '2026-10-11T00:00:00.000Z',
		updatedAt: '2026-10-12T00:00:00.000Z',
		...patch,
	};
}
function response(data: unknown) {
	return {
		ok: true,
		json: async () => {
			return { success: true, data };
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
let documents: Map<string, DraftDocument>;
let source: ArticleMetadata;
let issues: DraftList['issues'];
beforeEach(() => {
	documents = new Map([
		[
			retainedId,
			workingDocument(retainedId, {
				name: '旧工作副本',
				updatedAt: '2026-10-11T00:00:00.000Z',
				content: '<p>保留的旧版正文</p>',
			}),
		],
		[
			independentId,
			workingDocument(independentId, {
				name: '',
				sourceArticleId: null,
				sourceArticleRevision: null,
				updatedAt: '2026-10-11T23:00:00.000Z',
			}),
		],
		[currentId, workingDocument()],
		[
			deletedId,
			workingDocument(deletedId, {
				name: '已删除示例',
				sourceArticleId: null,
				sourceArticleRevision: null,
				deletedAt: '2026-10-12T01:00:00.000Z',
				revision: 2,
			}),
		],
	]);
	source = {
		id: sourceId,
		type: 'article',
		name: '来源文章',
		title: '',
		status: 'draft',
		deletedAt: null,
		createdAt: '2026-10-11T00:00:00.000Z',
		updatedAt: '2026-10-12T00:00:00.000Z',
		revision: 1,
	};
	issues = [];
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	serve();
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	host?.remove();
	host = undefined;
	await flushPromises();
});
function serve() {
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/health') {
			return healthyResponse();
		}
		if (url === '/api/csrf-token') {
			return response({ token: 'list-csrf' });
		}
		const target = new URL(String(url), 'http://localhost');
		const deleted = target.searchParams.get('deleted') === 'true';
		if (target.pathname === '/api/articles') {
			return response({
				articles: Boolean(source.deletedAt) === deleted ? [source] : [],
				issues: [],
			});
		}
		if (target.pathname === '/api/drafts') {
			return response({
				drafts: [...documents.values()]
					.filter((document) => {
						return Boolean(document.deletedAt) === deleted;
					})
					.map(draftMetadata),
				issues,
			});
		}
		const id = target.pathname.split('/')[3]!;
		const current = documents.get(id);
		if (!current) {
			return failure('DRAFT_NOT_FOUND', '草稿不存在。');
		}
		if (!options?.method) {
			return Boolean(current.deletedAt) === deleted
				? response(current)
				: failure('DRAFT_DELETED', '草稿已删除，请恢复后重新打开。');
		}
		const { revision, ...input } =
			options.method === 'PUT'
				? draftUpdateSchema.parse(JSON.parse(String(options.body)))
				: articleRevisionSchema.parse(JSON.parse(String(options.body)));
		if (revision !== current.revision) {
			return failure('DRAFT_CONFLICT', '草稿已被其他窗口修改，请重新核对。');
		}
		const updated: DraftDocument = {
			...current,
			...input,
			revision: revision + 1,
			updatedAt: '2026-10-12T02:00:00.000Z',
			deletedAt: options.method === 'DELETE' ? '2026-10-12T02:00:00.000Z' : null,
		};
		documents.set(id, updated);
		return response(options.method === 'PUT' ? updated : draftMetadata(updated));
	});
}
async function open(path = '/drafts') {
	const pinia = createPinia();
	const editor = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	host = document.createElement('div');
	document.body.append(host);
	wrapper = mount(App, { attachTo: host, global: { plugins: [pinia, router] } });
	await flushPromises();
	return { view: wrapper, editor, router };
}
async function click(view: VueWrapper, id: string, action: string) {
	await view.get(`[data-draft-id="${id}"] [data-action="${action}"]`).trigger('click');
	await flushPromises();
	await listRecovery();
	await flushPromises();
}

test('lists saved metadata in stable time order, marks one current copy, and distinguishes unnamed drafts', async () => {
	const { view, editor } = await open();
	expect(
		view.findAll('[data-draft-id]').map((row) => {
			return row.attributes('data-draft-id');
		}),
	).toEqual([currentId, independentId, retainedId]);
	expect(view.get(`[data-draft-id="${currentId}"]`).text()).toContain('当前草稿');
	expect(view.get(`[data-draft-id="${retainedId}"]`).text()).toContain('保留副本');
	expect(view.get(`[data-draft-id="${independentId}"]`).text()).toContain(
		'未命名草稿 · 2026/10/11',
	);
	expect(view.text()).toContain('来源：来源文章');
	expect(editor.workingDraft.document).toBeNull();
	expect(
		fetchMock.mock.calls.some(([url]) => {
			return String(url).startsWith('/api/drafts/');
		}),
	).toBe(false);
});

test('empty, failed and individually damaged lists remain distinct and a retry restores healthy rows', async () => {
	documents.clear();
	const { view } = await open();
	expect(view.get('[data-state="empty"]').text()).toContain('还没有服务器草稿');
	const api = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return url === '/api/drafts'
			? failure('STORAGE_ERROR', '草稿目录无法读取')
			: api(url, options);
	});
	await view.get('[data-action="refresh-list"]').trigger('click');
	await flushPromises();
	expect(view.get('[data-state="error"]').text()).toContain('草稿目录无法读取');
	documents.set(currentId, workingDocument());
	issues = [{ id: uuid(9), code: 'INVALID_DOCUMENT', message: '文件损坏，已保留原文件。' }];
	serve();
	await view.get('[data-state="error"] button').trigger('click');
	await flushPromises();
	expect(view.find(`[data-draft-id="${currentId}"]`).exists()).toBe(true);
	expect(view.get('[aria-label="异常草稿"]').text()).toContain('文件损坏');
});

test.each(['missing', 'deleted', 'unavailable'])(
	'a %s source never blocks opening a self-contained draft',
	async (state) => {
		if (state === 'missing') {
			source.id = uuid(101);
		} else if (state === 'deleted') {
			source.deletedAt = '2026-10-12T00:00:00.000Z';
		} else {
			const api = fetchMock.getMockImplementation()!;
			fetchMock.mockImplementation(async (url, options) => {
				return String(url).startsWith('/api/articles')
					? failure('STORAGE_ERROR', '来源信息暂不可用')
					: api(url, options);
			});
		}
		const { view, editor, router } = await open();
		await click(view, currentId, 'open');
		expect(router.currentRoute.value.query).toEqual({ kind: 'article', draftId: currentId });
		expect(editor.drafts.article).toBe('<p>服务器草稿正文</p>');
		expect(editor.article.document).toBeNull();
		expect(editor.articleSaveTarget()).toEqual({ id: sourceId, revision: 1 });
		expect(
			fetchMock.mock.calls.some(([url]) => {
				return url === `/api/articles/${sourceId}`;
			}),
		).toBe(false);
	},
);

test('a readonly list preview uses server content without changing the editor or its baselines', async () => {
	const { view, editor } = await open();
	editor.openWorkingDraft(
		workingDocument(independentId, { sourceArticleId: null, sourceArticleRevision: null }),
	);
	editor.update('article', '<p>本窗口未保存内容</p>');
	const before = JSON.stringify(editor.$state);
	await click(view, currentId, 'select-preview');
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		html: '<p>服务器草稿正文</p>',
		title: '预览标题',
		date: '2026-10-12',
	});
	expect(JSON.stringify(editor.$state)).toBe(before);
	await view.get('#draft-list-preview').trigger('keydown', { key: 'Escape' });
	expect(view.find('#draft-list-preview').exists()).toBe(false);
});

test('returning to the same saved revision preserves editor input without another read', async () => {
	const { view, editor, router } = await open();
	editor.openWorkingDraft(workingDocument());
	editor.update('article', '<p>当前继续编辑的内容</p>');
	fetchMock.mockClear();
	await click(view, currentId, 'open');
	expect(router.currentRoute.value.query.draftId).toBe(currentId);
	expect(editor.drafts.article).toBe('<p>当前继续编辑的内容</p>');
	expect(
		fetchMock.mock.calls.some(([url, options]) => {
			return url === `/api/drafts/${currentId}` && !options?.method;
		}),
	).toBe(false);
	expect(editor.workingDraft.document?.revision).toBe(2);
	expect(editor.workingDirty()).toBe(false);
});

test('switching unsaved content requires confirmation, and both cancellation and failed reads keep it', async () => {
	const { view, editor, router } = await open();
	editor.openWorkingDraft(workingDocument());
	editor.update('article', '<p>必须保留的修改</p>');
	await click(view, independentId, 'open');
	expect(view.get('[role="dialog"]').text()).toContain('替换当前编辑内容');
	expect(document.activeElement?.hasAttribute('data-dialog-cancel')).toBe(true);
	await view.get('[data-dialog-cancel]').trigger('click');
	expect(editor.drafts.article).toBe('<p>必须保留的修改</p>');
	await click(view, independentId, 'open');
	const api = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return url === `/api/drafts/${independentId}`
			? failure('DRAFT_NOT_FOUND', '目标草稿已消失')
			: api(url, options);
	});
	await view.get('[data-action="confirm-open"]').trigger('click');
	await flushPromises();
	expect(editor.drafts.article).toBe('<p>必须保留的修改</p>');
	expect(router.currentRoute.value.path).toBe('/drafts');
	expect(view.text()).toContain('目标草稿已消失');
});

test('retained snapshots can start a new article without editing or publishing their source', async () => {
	const { view, editor, router } = await open();
	const original = JSON.stringify(documents.get(retainedId));
	expect(view.find(`[data-draft-id="${retainedId}"] [data-action="open"]`).exists()).toBe(false);
	await click(view, retainedId, 'copy');
	expect(router.currentRoute.value.query).toEqual({ kind: 'article' });
	expect(editor.drafts.article).toBe('<p>保留的旧版正文</p>');
	expect(editor.titles.article).toBe('旧工作副本 副本');
	expect(editor.articleSaveTarget()).toBeNull();
	expect(editor.workingDraft.document).toBeNull();
	expect(JSON.stringify(documents.get(retainedId))).toBe(original);
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return Boolean(options?.method);
		}),
	).toBe(false);
});

test('canceling deletion resumes the previous paused state and does not write or lose input', async () => {
	const { view, editor } = await open();
	editor.openWorkingDraft(workingDocument());
	editor.update('article', '<p>删除前的未保存输入</p>');
	await click(view, currentId, 'delete');
	expect(editor.workingDraft.paused).toBe(true);
	await view.get('[role="dialog"]').trigger('keydown', { key: 'Escape' });
	expect(editor.workingDraft.paused).toBe(false);
	expect(editor.drafts.article).toBe('<p>删除前的未保存输入</p>');
	expect(documents.get(currentId)?.deletedAt).toBeNull();
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method === 'DELETE';
		}),
	).toBe(false);
});

test('confirmed deletion is recoverable, preserves the editor, and rejects continuing writes to the deleted ID', async () => {
	const { view, editor, router } = await open();
	editor.openWorkingDraft(workingDocument());
	editor.update('article', '<p>删除后仍保留的输入</p>');
	await click(view, currentId, 'delete');
	await view.get('[data-action="confirm-delete"]').trigger('click');
	await flushPromises();
	expect(documents.get(currentId)?.deletedAt).not.toBeNull();
	expect(documents.get(currentId)?.content).toBe('<p>服务器草稿正文</p>');
	expect(editor.drafts.article).toBe('<p>删除后仍保留的输入</p>');
	expect(editor.workingDraft).toMatchObject({ deleted: true, paused: true, deleting: false });
	const request = fetchMock.mock.calls.find(([, options]) => {
		return options?.method === 'DELETE';
	})!;
	expect(request[1]?.headers).toMatchObject({ 'x-csrf-token': 'list-csrf' });
	expect(JSON.parse(String(request[1]?.body))).toEqual({ revision: 1 });
	await router.push(`/editor?draftId=${currentId}`);
	await flushPromises();
	expect(view.get('[data-action="keep-draft"]').attributes('disabled')).toBeDefined();
	expect(view.get('[data-action="save"]').attributes('disabled')).toBeDefined();
	expect(view.get('[data-action="save-copy"]').attributes('disabled')).toBeUndefined();
	expect(view.text()).toContain('这份草稿已删除');
});

test('restoration never upgrades cached editor baselines; reopening reads the new revision after a discard decision', async () => {
	const { view, editor } = await open('/drafts?deleted=true');
	editor.openWorkingDraft(
		workingDocument(deletedId, { sourceArticleId: null, sourceArticleRevision: null }),
	);
	editor.update('article', '<p>恢复前本窗口的旧输入</p>');
	editor.markWorkingDraftDeleted(deletedId);
	const baseline = JSON.stringify(editor.workingDraft.baseline);
	await click(view, deletedId, 'restore');
	expect(documents.get(deletedId)?.revision).toBe(3);
	expect(editor.workingDraft.deleted).toBe(true);
	expect(JSON.stringify(editor.workingDraft.baseline)).toBe(baseline);
	expect(editor.workingDraft.restored).toBe(true);
	await click(view, deletedId, 'open');
	expect(view.find('[role="dialog"]').exists()).toBe(true);
	await view.get('[data-action="confirm-open"]').trigger('click');
	await flushPromises();
	expect(editor.workingDraft.document?.revision).toBe(3);
	expect(editor.workingDraft.deleted).toBe(false);
	expect(editor.workingDraft.restored).toBe(false);
	expect(editor.workingDraft.paused).toBe(false);
	expect(editor.drafts.article).toBe('<p>服务器草稿正文</p>');
});

test.each(['STORAGE_ERROR', 'DRAFT_CONFLICT'])(
	'a %s deletion failure preserves the server snapshot and pauses only on conflict',
	async (code) => {
		const { view, editor } = await open();
		editor.openWorkingDraft(workingDocument());
		const before = JSON.stringify(documents.get(currentId));
		const api = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation(async (url, options) => {
			return options?.method === 'DELETE'
				? failure(code, '草稿删除失败，请核对')
				: api(url, options);
		});
		await click(view, currentId, 'delete');
		await view.get('[data-action="confirm-delete"]').trigger('click');
		await flushPromises();
		expect(view.get('[role="dialog"]').text()).toContain('删除失败');
		expect(editor.workingDraft.paused).toBe(code === 'DRAFT_CONFLICT');
		expect(editor.workingDraft.deleted).toBe(false);
		expect(JSON.stringify(documents.get(currentId))).toBe(before);
	},
);

test('deleted drafts use explicit readonly reads and failed restoration stays in the deleted list', async () => {
	const { view, router, editor } = await open('/drafts?deleted=true');
	await click(view, deletedId, 'select-preview');
	expect(view.getComponent(PhonePreview).props('html')).toBe('<p>服务器草稿正文</p>');
	expect(
		fetchMock.mock.calls.some(([url]) => {
			return url === `/api/drafts/${deletedId}?deleted=true`;
		}),
	).toBe(true);
	expect(view.find(`[data-draft-id="${deletedId}"] [data-action="open"]`).exists()).toBe(false);
	const api = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return options?.method === 'POST'
			? failure('DRAFT_CONFLICT', '恢复修订已过期')
			: api(url, options);
	});
	await click(view, deletedId, 'restore');
	expect(router.currentRoute.value.query.deleted).toBe('true');
	expect(documents.get(deletedId)?.deletedAt).not.toBeNull();
	expect(editor.workingDraft.document).toBeNull();
	expect(view.text()).toContain('恢复修订已过期');
});

test('mode changes abort old list requests and ignore their late normal-mode records', async () => {
	const { view } = await open();
	const api = fetchMock.getMockImplementation()!;
	let finish: ((value: ReturnType<typeof response>) => void) | undefined;
	let signal: AbortSignal | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === '/api/drafts') {
			signal = options?.signal as AbortSignal;
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return api(url, options);
	});
	await view.get('[data-action="refresh-list"]').trigger('click');
	await flushPromises();
	await view.get('[data-action="view-deleted"]').trigger('click');
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	finish!(response({ drafts: [draftMetadata(workingDocument())], issues: [] }));
	await flushPromises();
	expect(view.find(`[data-draft-id="${currentId}"]`).exists()).toBe(false);
	expect(view.find(`[data-draft-id="${deletedId}"]`).exists()).toBe(true);
});

test('a late open after leaving is aborted and never replaces the retained editor contents', async () => {
	const { view, router, editor } = await open();
	const before = JSON.stringify(editor.$state);
	const api = fetchMock.getMockImplementation()!;
	let finish: ((value: ReturnType<typeof response>) => void) | undefined;
	let signal: AbortSignal | undefined;
	fetchMock.mockImplementation((url, options) => {
		if (url === `/api/drafts/${currentId}`) {
			signal = options?.signal as AbortSignal;
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return api(url, options);
	});
	await click(view, currentId, 'open');
	await router.push('/templates');
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	finish!(response(workingDocument()));
	await flushPromises();
	expect(JSON.stringify(editor.$state)).toBe(before);
});

test('mixed deleted scope and duplicate metadata IDs are rejected before a misleading list appears', async () => {
	fetchMock.mockResolvedValue(
		response({
			drafts: [draftMetadata(workingDocument()), draftMetadata(workingDocument())],
			issues: [],
		}),
	);
	await expect(listDrafts()).rejects.toThrow('记录不一致');
	fetchMock.mockResolvedValue(
		response({ drafts: [draftMetadata(documents.get(deletedId)!)], issues: [] }),
	);
	await expect(listDrafts()).rejects.toThrow('列表范围');
});

test('a slow delete blocks further writes and traps keyboard focus until the conditionally saved result arrives', async () => {
	const { view, editor } = await open();
	editor.openWorkingDraft(workingDocument());
	let finish: ((value: ReturnType<typeof response>) => void) | undefined;
	const api = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation((url, options) => {
		if (options?.method === 'DELETE') {
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return api(url, options);
	});
	await click(view, currentId, 'delete');
	await view.get('[data-action="confirm-delete"]').trigger('click');
	await flushPromises();
	expect(editor.writing()).toBe(true);
	expect(document.activeElement?.getAttribute('role')).toBe('dialog');
	await view.get('[role="dialog"]').trigger('keydown', { key: 'Escape' });
	expect(view.find('[role="dialog"]').exists()).toBe(true);
	const updated = workingDocument(currentId, {
		revision: 2,
		deletedAt: '2026-10-12T02:00:00.000Z',
	});
	documents.set(currentId, updated);
	finish!(response(draftMetadata(updated)));
	await flushPromises();
	expect(editor.writing()).toBe(false);
	expect(editor.workingDraft.deleted).toBe(true);
});

test('deleting an inactive server copy does not disable editing or saving its independent article', async () => {
	const { view, editor, router } = await open();
	editor.openWorkingDraft(workingDocument());
	const saved: ArticleDocument = {
		...source,
		formatVersion: 1,
		summary: '',
		author: '作者',
		previewDate: null,
		content: '<p>文章正文</p>',
		styleVersion: 1,
		resources: [],
		revision: 2,
	};
	editor.acceptSave(saved, editor.articleSnapshot(), editor.article.generation);
	await click(view, currentId, 'delete');
	await view.get('[data-action="confirm-delete"]').trigger('click');
	await flushPromises();
	expect(editor.workingDraft.active).toBe(false);
	expect(editor.article.document).toEqual(saved);
	await router.push(`/editor?id=${sourceId}`);
	await flushPromises();
	expect(view.get('[data-action="save"]').attributes('disabled')).toBeUndefined();
	expect(view.get('[data-action="keep-draft"]').attributes('disabled')).toBeUndefined();
});

test('saving a new article from deleted working content clears the old deletion target without resurrecting it', async () => {
	const { editor } = await open();
	editor.openWorkingDraft(workingDocument());
	editor.markWorkingDraftDeleted(currentId);
	const saved: ArticleDocument = {
		...source,
		id: uuid(900),
		name: '保留内容 副本',
		formatVersion: 1,
		summary: '',
		author: '作者',
		previewDate: null,
		content: '<p>服务器草稿正文</p>',
		styleVersion: 1,
		resources: [],
	};
	editor.acceptSave(
		saved,
		{ ...editor.articleSnapshot(), name: saved.name },
		editor.article.generation,
	);
	expect(editor.workingDraft.document).toBeNull();
	expect(editor.workingDraft.deleted).toBe(false);
	expect(editor.articleSaveTarget()?.id).toBe(uuid(900));
});

test('rapid preview selection aborts the first draft read and refuses to display its late content', async () => {
	const { view, editor } = await open();
	const api = fetchMock.getMockImplementation()!;
	const pending = new Map<
		string,
		{ signal: AbortSignal; finish: (value: ReturnType<typeof response>) => void }
	>();
	fetchMock.mockImplementation((url, options) => {
		if (String(url).startsWith('/api/drafts/')) {
			return new Promise((resolve) => {
				pending.set(String(url), {
					signal: options?.signal as AbortSignal,
					finish: resolve,
				});
			});
		}
		return api(url, options);
	});
	await click(view, currentId, 'select-preview');
	await click(view, independentId, 'select-preview');
	expect(pending.get(`/api/drafts/${currentId}`)?.signal.aborted).toBe(true);
	pending.get(`/api/drafts/${independentId}`)!.finish(response(documents.get(independentId)!));
	await flushPromises();
	pending
		.get(`/api/drafts/${currentId}`)!
		.finish(response(workingDocument(currentId, { content: '<p>迟到内容</p>' })));
	await flushPromises();
	expect(view.getComponent(PhonePreview).props('html')).toBe(
		documents.get(independentId)!.content,
	);
	expect(editor.workingDraft.document).toBeNull();
});

test('mismatched full draft responses cannot replace the editor or open a misleading preview', async () => {
	const { view, editor } = await open();
	const before = JSON.stringify(editor.$state);
	const api = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return url === `/api/drafts/${currentId}`
			? response(workingDocument(uuid(999)))
			: api(url, options);
	});
	await click(view, currentId, 'open');
	expect(JSON.stringify(editor.$state)).toBe(before);
	expect(view.text()).toContain('返回的草稿与请求不一致');
	await click(view, currentId, 'select-preview');
	expect(view.get('#draft-list-preview').text()).toContain('预览读取失败');
	expect(view.findComponent(PhonePreview).exists()).toBe(false);
});
