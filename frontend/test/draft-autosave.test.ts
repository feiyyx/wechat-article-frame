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
import { readDraft, saveDraft, readArticleDrafts } from '../src/request/draft';
import { saveArticle } from '../src/request/article';
import { DocumentRequestError } from '../src/request/document';
import type { DraftDocument } from '../../backend/app/lib/draft-document';

jest.mock('../src/request/draft');
jest.mock('../src/component/editor/recovery-storage', () => {
	return {
		listRecovery: async () => {
			return { snapshots: [], issues: [] };
		},
		writeRecovery: async () => {
		},
		removeRecovery: async () => {
		},
	};
});
jest.mock('../src/request/article', () => {
	return {
		...jest.requireActual<typeof import('../src/request/article')>('../src/request/article'),
		saveArticle: jest.fn(),
	};
});
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const id = '00000000-0000-4000-8000-000000000201';
const sourceId = '00000000-0000-4000-8000-000000000101';
const read = jest.mocked(readDraft);
const write = jest.mocked(saveDraft);
const publish = jest.mocked(saveArticle);
let stored: DraftDocument;
let wrapper: VueWrapper | undefined;
let visibility: ReturnType<typeof jest.spyOn>;
beforeEach(() => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	jest.setSystemTime(new Date('2026-10-12T02:00:00.000Z'));
	visibility = jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	stored = {
		formatVersion: 1,
		type: 'article-draft',
		id,
		name: '定时草稿',
		title: '',
		summary: '',
		author: '',
		previewDate: null,
		content: '<p>已保存正文</p>',
		styleVersion: 1,
		status: 'draft',
		resources: [],
		deletedAt: null,
		sourceArticleId: sourceId,
		sourceArticleRevision: 7,
		revision: 1,
		createdAt: '2026-10-12T01:00:00.000Z',
		updatedAt: '2026-10-12T01:59:50.000Z',
	};
	read.mockImplementation(async () => {
		return { ...stored };
	});
	write.mockImplementation(async (input, previous) => {
		stored = {
			...stored,
			...input,
			revision: previous ? previous.revision + 1 : 1,
			updatedAt: new Date().toISOString(),
		};
		return { ...stored };
	});
	jest.mocked(readArticleDrafts).mockResolvedValue({ drafts: [], issues: [] });
	publish.mockImplementation(async (input) => {
		return {
			...stored,
			...input,
			id: sourceId,
			type: 'article',
			revision: 8,
		};
	});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	jest.useRealTimers();
	await flushPromises();
});
async function open(path = `/editor?kind=article&draftId=${id}`) {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await flushPromises();
	return { view: wrapper, draft, router };
}
async function advance(ms: number) {
	await jest.advanceTimersByTimeAsync(ms);
	await flushPromises();
}
async function keep(view: VueWrapper) {
	await view.get('[data-action="keep-draft"]').trigger('click');
	await flushPromises();
	const confirmation = view.find('[data-action="confirm-draft"]');
	if (confirmation.exists()) {
		await confirmation.trigger('click');
	}
	await flushPromises();
}
async function setVisibility(value: 'hidden' | 'visible') {
	visibility.mockReturnValue(value);
	document.dispatchEvent(new Event('visibilitychange'));
	await flushPromises();
}

test('no automatic creation before the first successful manual save, including after a failed first save', async () => {
	const { view, draft } = await open('/editor?kind=article');
	draft.update('article', '<p>首存前内容</p>');
	await advance(90000);
	expect(write).not.toHaveBeenCalled();
	expect(view.find('.server-draft-status').exists()).toBe(false);
	write.mockRejectedValueOnce(new DocumentRequestError('STORAGE_ERROR', '磁盘写入失败'));
	await keep(view);
	await advance(90000);
	expect(write).toHaveBeenCalledTimes(1);
	expect(draft.workingDraft.document).toBeNull();
	await keep(view);
	write.mockClear();
	draft.update('article', '<p>成功后新修改</p>');
	await advance(29999);
	expect(write).not.toHaveBeenCalled();
	await advance(1);
	expect(write).toHaveBeenCalledTimes(1);
	expect(write.mock.calls[0]?.[1]?.id).toBe(id);
});

test('an unchanged restored draft skips every cycle without changing its revision or server save time', async () => {
	const { view, draft } = await open();
	expect(view.get('.server-draft-status strong').text()).toBe('草稿于 10 秒前保存');
	await advance(1000);
	expect(view.get('.server-draft-status strong').text()).toBe('草稿于 11 秒前保存');
	await advance(89000);
	expect(write).not.toHaveBeenCalled();
	expect(draft.workingDraft.document?.revision).toBe(1);
	expect(view.get('.server-draft-status time').attributes('datetime')).toBe(stored.updatedAt);
});

test.each(['content', 'name', 'title', 'summary', 'author', 'previewDate'])(
	'a changed %s is written to the same draft only at the 30-second boundary, without a dialog or success toast',
	async (field) => {
		const { view, draft } = await open();
		if (field === 'content') {
			draft.update('article', '<p>周期新正文</p>');
		} else if (field === 'name') {
			draft.titles.article = '周期新名称';
		} else {
			draft.article.metadata[field as 'title' | 'summary' | 'author' | 'previewDate'] =
				field === 'previewDate' ? '2026-10-12' : '周期新信息';
		}
		await advance(29999);
		expect(write).not.toHaveBeenCalled();
		await advance(1);
		expect(write).toHaveBeenCalledTimes(1);
		expect(write.mock.calls[0]?.[1]).toMatchObject({ id, revision: 1 });
		expect(write.mock.calls[0]?.[0]).toMatchObject({
			sourceArticleId: sourceId,
			sourceArticleRevision: 7,
		});
		expect(write.mock.calls[0]?.[2]).toBe(false);
		expect(draft.workingDirty()).toBe(false);
		expect(view.get('.server-draft-status strong').text()).toBe('草稿于 0 秒前保存');
		expect(document.querySelector('[role="dialog"]')).toBeNull();
		expect(view.find('[data-testid="draft-save-success"]').exists()).toBe(false);
		await advance(30000);
		expect(write).toHaveBeenCalledTimes(1);
	},
);

test('a slow automatic write preserves continuous input, skips overlapping periods and saves the newer snapshot next time', async () => {
	const { view, draft } = await open();
	let finish: ((document: DraftDocument) => void) | undefined;
	write.mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	draft.update('article', '<p>请求快照</p>');
	await advance(30000);
	expect(view.get('.server-draft-status strong').text()).toBe('草稿保存中');
	draft.update('article', '<p>持续输入</p>');
	await advance(60000);
	expect(write).toHaveBeenCalledTimes(1);
	finish!({
		...stored,
		...write.mock.calls[0]![0],
		revision: 2,
		updatedAt: new Date().toISOString(),
	});
	await flushPromises();
	expect(draft.drafts.article).toBe('<p>持续输入</p>');
	expect(draft.workingDraft.baseline?.content).toBe('<p>请求快照</p>');
	expect(view.get('.server-draft-status').text()).toContain('有未保存修改');
	await advance(30000);
	expect(write).toHaveBeenCalledTimes(2);
	expect(write.mock.calls[1]?.[0].content).toBe('<p>持续输入</p>');
	expect(write.mock.calls[1]?.[1]?.revision).toBe(2);
});

test.each(['CONNECTION_FAILED', 'STORAGE_ERROR', 'IMAGE_NOT_PERSISTED'])(
	'a %s failure preserves the last successful timestamp and baseline, then retries on the next period',
	async (code) => {
		const { view, draft } = await open();
		const timestamp = stored.updatedAt;
		draft.update('article', '<p>失败保留内容</p>');
		write.mockRejectedValueOnce(new DocumentRequestError(code, '保存失败，内容保留'));
		await advance(30000);
		expect(view.get('.server-draft-status strong').text()).toBe('草稿保存失败');
		expect(draft.workingDraft.document?.updatedAt).toBe(timestamp);
		expect(draft.workingDraft.document?.revision).toBe(1);
		expect(draft.workingDraft.baseline?.content).toBe('<p>已保存正文</p>');
		expect(draft.drafts.article).toBe('<p>失败保留内容</p>');
		expect(view.get('[data-testid="draft-last-save-time"]').text()).toContain('40 秒');
		await advance(1000);
		expect(view.get('[data-testid="draft-last-save-time"]').text()).toContain('41 秒');
		await advance(29000);
		expect(write).toHaveBeenCalledTimes(2);
		expect(draft.workingDraft.failed).toBe(false);
	},
);

test.each(['DRAFT_CONFLICT', 'DRAFT_NOT_FOUND', 'DRAFT_DELETED'])(
	'a %s failure pauses automatic writes, including foreground and route returns',
	async (code) => {
		const { draft, router } = await open();
		draft.update('article', '<p>受保护的修改</p>');
		write.mockRejectedValueOnce(new DocumentRequestError(code, '请重新核对修订'));
		await advance(30000);
		expect(draft.workingDraft.paused).toBe(true);
		await setVisibility('hidden');
		await advance(90000);
		await setVisibility('visible');
		await router.push('/templates');
		await router.push(`/editor?draftId=${id}`);
		await flushPromises();
		await advance(90000);
		expect(write).toHaveBeenCalledTimes(1);
		expect(draft.workingDraft.document?.revision).toBe(1);
		expect(draft.drafts.article).toBe('<p>受保护的修改</p>');
	},
);

test('leaving the editor stops cycles, returning checks once, and template mode never writes the article draft', async () => {
	const { draft, router } = await open();
	await router.push('/templates');
	await flushPromises();
	draft.update('article', '<p>返回待保存内容</p>');
	await advance(90000);
	expect(write).not.toHaveBeenCalled();
	await router.push(`/editor?draftId=${id}`);
	await flushPromises();
	expect(write).toHaveBeenCalledTimes(1);
	await router.push('/editor?kind=template');
	await flushPromises();
	draft.update('article', '<p>模板页不写入</p>');
	await advance(60000);
	expect(write).toHaveBeenCalledTimes(1);
});

test('background time does not queue writes, returning to foreground checks once and restarts the interval', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>后台保留内容</p>');
	await setVisibility('hidden');
	await advance(300000);
	expect(write).not.toHaveBeenCalled();
	await setVisibility('visible');
	expect(write).toHaveBeenCalledTimes(1);
	expect(view.get('.server-draft-status strong').text()).toBe('草稿于 0 秒前保存');
	await setVisibility('visible');
	draft.update('article', '<p>前台新修改</p>');
	await advance(29999);
	expect(write).toHaveBeenCalledTimes(1);
	await advance(1);
	expect(write).toHaveBeenCalledTimes(2);
});

test('formal article save waits for an in-flight automatic draft, includes newer input and ends the automatic session', async () => {
	const { view, draft } = await open();
	let finish: ((document: DraftDocument) => void) | undefined;
	write.mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	draft.update('article', '<p>自动保存快照</p>');
	await advance(30000);
	expect(view.get('[data-action="save"]').attributes('disabled')).toBeUndefined();
	await view.get('[data-action="save"]').trigger('click');
	expect(publish).not.toHaveBeenCalled();
	draft.update('article', '<p>正式保存最新内容</p>');
	finish!({
		...stored,
		...write.mock.calls[0]![0],
		revision: 2,
		updatedAt: new Date().toISOString(),
	});
	await flushPromises();
	expect(publish).toHaveBeenCalledTimes(1);
	expect(publish.mock.calls[0]?.[0].content).toBe('<p>正式保存最新内容</p>');
	expect(publish.mock.calls[0]?.[1]).toEqual({ id: sourceId, revision: 7 });
	expect(draft.workingDraft.active).toBe(false);
	draft.update('article', '<p>下一轮内容</p>');
	await advance(90000);
	expect(write).toHaveBeenCalledTimes(1);
});

test('an open manual overwrite dialog suspends automatic writes until the decision is made', async () => {
	const { view, draft } = await open();
	draft.update('article', '<p>等待手动确认的内容</p>');
	await view.get('[data-action="keep-draft"]').trigger('click');
	await flushPromises();
	expect(view.find('[role="dialog"]').exists()).toBe(true);
	await advance(60000);
	expect(write).not.toHaveBeenCalled();
	await view.get('[data-dialog-cancel]').trigger('click');
	await flushPromises();
	await advance(30000);
	expect(write).toHaveBeenCalledTimes(1);
});

test('leaving while article save waits for an automatic draft cancels the queued article write', async () => {
	const { view, draft, router } = await open();
	let finish: ((document: DraftDocument) => void) | undefined;
	write.mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	draft.update('article', '<p>离开前的快照</p>');
	await advance(30000);
	await view.get('[data-action="save"]').trigger('click');
	await router.push('/templates');
	await flushPromises();
	finish!({ ...stored, ...write.mock.calls[0]![0], revision: 2 });
	await flushPromises();
	expect(publish).not.toHaveBeenCalled();
	expect(draft.article.saving).toBe(false);
	expect(draft.workingDraft.document?.revision).toBe(2);
	expect(draft.drafts.article).toBe('<p>离开前的快照</p>');
});

test('a conflict from the in-flight automatic draft also protects a queued article save', async () => {
	const { view, draft } = await open();
	let fail: ((error: Error) => void) | undefined;
	write.mockImplementationOnce(() => {
		return new Promise((_resolve, reject) => {
			fail = reject;
		});
	});
	draft.update('article', '<p>冲突保护内容</p>');
	await advance(30000);
	await view.get('[data-action="save"]').trigger('click');
	fail!(new DocumentRequestError('DRAFT_CONFLICT', '草稿已变化'));
	await flushPromises();
	expect(publish).not.toHaveBeenCalled();
	expect(draft.workingDraft.paused).toBe(true);
	expect(draft.article.failed).toBe(true);
	expect(draft.drafts.article).toBe('<p>冲突保护内容</p>');
});

test.each(['STORAGE_ERROR', 'ARTICLE_CONFLICT'])(
	'an article %s failure preserves edits and resumes autosave only for a non-conflict failure',
	async (code) => {
		const { view, draft } = await open();
		draft.update('article', '<p>正式保存失败内容</p>');
		publish.mockRejectedValueOnce(new DocumentRequestError(code, '文章保存失败'));
		await view.get('[data-action="save"]').trigger('click');
		await flushPromises();
		expect(draft.workingDraft.active).toBe(true);
		expect(draft.drafts.article).toBe('<p>正式保存失败内容</p>');
		await advance(30000);
		expect(write).toHaveBeenCalledTimes(code === 'ARTICLE_CONFLICT' ? 0 : 1);
	},
);

test('a late write from a prior document cannot advance another draft baseline or timer', async () => {
	const { draft, router } = await open();
	let finish: ((document: DraftDocument) => void) | undefined;
	write.mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	draft.update('article', '<p>旧文档请求</p>');
	await advance(30000);
	const next = {
		...stored,
		id: '00000000-0000-4000-8000-000000000202',
		content: '<p>另一文档正文</p>',
	};
	draft.openWorkingDraft(next);
	await router.push(`/editor?draftId=${next.id}`);
	await flushPromises();
	finish!({ ...stored, ...write.mock.calls[0]![0], revision: 2 });
	await flushPromises();
	expect(draft.workingDraft.document?.id).toBe(next.id);
	expect(draft.workingDraft.document?.revision).toBe(1);
	expect(draft.workingDraft.baseline?.content).toBe(next.content);
	await advance(30000);
	expect(write).toHaveBeenCalledTimes(1);
});

test('a future server timestamp is clamped to zero and every timer and visibility listener stops on unmount', async () => {
	stored.updatedAt = '2026-10-12T03:00:00.000Z';
	const { view, draft } = await open();
	expect(view.get('.server-draft-status strong').text()).toBe('草稿于 0 秒前保存');
	draft.update('article', '<p>卸载后的内容</p>');
	view.unmount();
	wrapper = undefined;
	await setVisibility('hidden');
	await setVisibility('visible');
	await advance(90000);
	expect(write).not.toHaveBeenCalled();
});
