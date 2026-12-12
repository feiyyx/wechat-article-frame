import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { defineComponent } from 'vue';
import { createMemoryHistory } from 'vue-router';
import { IDBObjectStore } from 'fake-indexeddb';
import App from '../src/app';
import { createAppRouter } from '../src/router';
import { useEditorDraftStore } from '../src/store/editor.store';
import { useImageStore } from '../src/store/image.store';
import { useEditorRecovery } from '../src/page/editor/editor-recovery.store';
import { imageUrl, type ImageResource } from '../../backend/app/lib/image-resource';
import { readArticle, saveArticle, ArticleRequestError } from '../src/request/article';
import { readDraft, saveDraft } from '../src/request/draft';
import {
	listRecovery,
	writeRecovery,
	recoveryDatabase,
} from '../src/component/editor/recovery-storage';
import type { RecoverySnapshot } from '../src/component/editor/recovery-format';
import * as recoveryStorage from '../src/component/editor/recovery-storage';
import { createBodyBackup } from '../src/component/editor/editor-backup';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import type { ArticleRead } from '../../backend/app/lib/article-read';
import type { DraftDocument, DraftInput } from '../../backend/app/lib/draft-document';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/request/article', () => {
	return {
		...jest.requireActual<typeof import('../src/request/article')>('../src/request/article'),
		readArticle: jest.fn(),
		saveArticle: jest.fn(),
	};
});
jest.mock('../src/request/draft');
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const articleId = '00000000-0000-4000-8000-000000000101';
const draftId = '00000000-0000-4000-8000-000000000201';
const previousSession = '00000000-0000-4000-8000-000000000901';
const date = '2026-10-12T01:00:00.000Z';
function article(): ArticleDocument {
	return {
		formatVersion: 1,
		type: 'article',
		id: articleId,
		name: '服务器文章',
		title: '',
		summary: '',
		author: '',
		previewDate: null,
		content: '<p>服务器正文</p>',
		styleVersion: 1,
		status: 'draft',
		resources: [],
		deletedAt: null,
		revision: 1,
		createdAt: date,
		updatedAt: date,
	};
}
function serverArticle(): ArticleRead {
	return { ...article(), draftState: { status: 'available', drafts: [], issues: [] } };
}
function working(): DraftDocument {
	return {
		...article(),
		type: 'article-draft',
		id: draftId,
		sourceArticleId: articleId,
		sourceArticleRevision: 1,
	};
}
function editable(): DraftInput {
	const {
		id: _id,
		revision: _revision,
		createdAt: _created,
		updatedAt: _updated,
		deletedAt: _deleted,
		...fields
	} = working();
	return fields;
}
function snapshot(
	target: 'article' | 'article-draft' | null = null,
	kind: 'article' | 'template' = 'article',
): RecoverySnapshot {
	const document = target === 'article-draft' ? working() : article();
	const input = {
		...editable(),
		sourceArticleId: target === 'article-draft' ? articleId : null,
		sourceArticleRevision: target === 'article-draft' ? 1 : null,
	};
	return {
		formatVersion: 1,
		id: `${previousSession}:${kind}:0`,
		sessionId: previousSession,
		kind,
		documentKey: target ? `${target}:${document.id}` : `new:${kind}`,
		editable: { ...input, name: '本机恢复内容', content: '<p>尚未保存的新输入</p>' },
		target: target
			? {
					type: target,
					id: document.id,
					revision: 1,
					createdAt: date,
					updatedAt: date,
					sourceArticleId: input.sourceArticleId,
					sourceArticleRevision: input.sourceArticleRevision,
				}
			: null,
		baseline: target ? input : null,
		dirty: true,
		savedAt: date,
		resolvedAt: null,
	};
}
let wrapper: VueWrapper | undefined;
beforeEach(() => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	fetchMock.mockResolvedValue(healthyResponse());
	jest.mocked(readArticle).mockResolvedValue(serverArticle());
	jest.mocked(readDraft).mockResolvedValue(working());
	jest.mocked(saveArticle).mockImplementation(async (input) => {
		return { ...article(), ...input, revision: 2 };
	});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	jest.useRealTimers();
	await settle();
});
async function settle() {
	for (let index = 0; index < 12; index++) {
		await flushPromises();
	}
}
async function open(path = '/editor?kind=article') {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await settle();
	return {
		view: wrapper,
		draft,
		router,
		images: useImageStore(pinia),
	};
}
async function openRecovery(document?: DraftDocument) {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	if (document) {
		draft.openWorkingDraft(document);
	}
	const view = mount(
		defineComponent({
			setup() {
				return {
					recovery: useEditorRecovery({
						kind: () => {
							return 'article';
						},
						context: () => {
							return document ? `article-draft:${document.id}` : 'new:article';
						},
						viewable: () => {
							return true;
						},
						writable: () => {
							return true;
						},
					}),
				};
			},
			render() {
				return null;
			},
		}),
		{ global: { plugins: [pinia] } },
	);
	wrapper = view;
	await settle();
	return { draft, images: useImageStore(pinia), recovery: view.vm.recovery };
}
async function restore(view: VueWrapper) {
	await view.get('[data-action="restore-recovery"]').trigger('click');
	await view.get('[data-action="confirm-recovery"]').trigger('click');
	await settle();
}
async function rawWrite(record: unknown) {
	await new Promise<void>((resolve, reject) => {
		const opening = indexedDB.open(recoveryDatabase, 1);
		opening.onupgradeneeded = () => {
			opening.result.createObjectStore('snapshots', { keyPath: 'id' });
		};
		opening.onsuccess = () => {
			const transaction = opening.result.transaction('snapshots', 'readwrite');
			transaction.objectStore('snapshots').put(record);
			transaction.oncomplete = () => {
				opening.result.close();
				resolve();
			};
			transaction.onabort = () => {
				opening.result.close();
				reject(transaction.error);
			};
		};
	});
}

test('IndexedDB persists independent document/session records and retains malformed or unsupported records', async () => {
	await writeRecovery(snapshot());
	const other = { ...snapshot('article'), id: `${previousSession}:article:1` };
	await writeRecovery(other);
	const peerSession = '00000000-0000-4000-8000-000000000902';
	await writeRecovery({
		...other,
		sessionId: peerSession,
		id: `${peerSession}:article:1`,
		editable: { ...other.editable, content: '<p>另一标签页</p>' },
	});
	await rawWrite({ ...snapshot(), id: 'unsupported', formatVersion: 99 });
	const result = await listRecovery();
	expect(result.snapshots).toHaveLength(3);
	expect(result.issues).toHaveLength(1);
	expect((await listRecovery()).issues).toHaveLength(1);
});

test('a successful put request followed by transaction abort is a failed snapshot and retains previous bytes', async () => {
	const original = snapshot();
	await writeRecovery(original);
	const put = IDBObjectStore.prototype.put;
	jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (
		this: IDBObjectStore,
		value,
		key,
	) {
		const request = put.call(this, value, key);
		request.addEventListener('success', () => {
			this.transaction.abort();
		});
		return request;
	});
	await expect(
		writeRecovery({
			...original,
			editable: { ...original.editable, content: '<p>未提交事务</p>' },
		}),
	).rejects.toThrow('不可用或空间不足');
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe(original.editable.content);
});

test('invalid document IDs, kinds, source revisions and document keys cannot become recovery records', async () => {
	const valid = snapshot('article-draft');
	await expect(
		writeRecovery({ ...valid, documentKey: `article:${articleId}` }),
	).rejects.toThrow();
	await expect(
		writeRecovery({ ...valid, editable: { ...valid.editable, sourceArticleRevision: 2 } }),
	).rejects.toThrow();
	await expect(writeRecovery({ ...valid, kind: 'template' })).rejects.toThrow();
	await expect(writeRecovery({ ...valid, baseline: null })).rejects.toThrow();
	expect((await listRecovery()).snapshots).toHaveLength(0);
});

test('editing an unsaved first article writes after one second without creating any server draft or clearing leave protection', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const { view, draft } = await open();
	draft.update('article', '<p>首存前也保护</p>');
	await settle();
	await jest.advanceTimersByTimeAsync(999);
	await settle();
	expect((await listRecovery()).snapshots).toHaveLength(0);
	await jest.advanceTimersByTimeAsync(1);
	await settle();
	const records = (await listRecovery()).snapshots;
	expect(records[0]?.editable.content).toBe('<p>首存前也保护</p>');
	expect(records[0]?.target).toBeNull();
	expect(jest.mocked(saveDraft)).not.toHaveBeenCalled();
	expect(view.find('[data-testid="local-snapshot-time"]').exists()).toBe(true);
	expect(view.get('.save-location summary').text()).toContain('最新修改仅在本机');
	draft.update('article', '<p>本机尚未落盘</p>');
	await settle();
	expect(view.get('.save-location summary').text()).toContain('最新修改尚未备份');
	const event = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(event);
	expect(event.defaultPrevented).toBe(true);
});

test('continuous typing is checkpointed at most five seconds apart, then writes the final one-second debounce snapshot', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const { draft } = await open();
	for (let index = 0; index < 6; index++) {
		draft.update('article', `<p>连续输入 ${index}</p>`);
		await settle();
		await jest.advanceTimersByTimeAsync(800);
	}
	draft.update('article', '<p>连续输入 6</p>');
	await settle();
	await jest.advanceTimersByTimeAsync(199);
	expect((await listRecovery()).snapshots).toHaveLength(0);
	await jest.advanceTimersByTimeAsync(1);
	await settle();
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe('<p>连续输入 6</p>');
	draft.update('article', '<p>最后输入</p>');
	await settle();
	await jest.advanceTimersByTimeAsync(999);
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe('<p>连续输入 6</p>');
	await jest.advanceTimersByTimeAsync(1);
	await settle();
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe('<p>最后输入</p>');
});

test('long article input defers capture until a write and completion does not construct another snapshot', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const { draft, images, recovery } = await openRecovery();
	const pending = jest.spyOn(images, 'pending');
	const normalize = jest.spyOn(images, 'normalize');
	const stringify = jest.spyOn(JSON, 'stringify');
	const longBody = `<p>${'长文内容。'.repeat(15_000)}</p>`;
	draft.drafts.template = '<p>另一个正在编辑的模板</p>';
	for (let index = 0; index < 4; index++) {
		draft.drafts.article = `${longBody}<p>输入 ${index}</p>`;
		await settle();
		await jest.advanceTimersByTimeAsync(200);
	}
	await jest.advanceTimersByTimeAsync(799);
	expect(pending).not.toHaveBeenCalled();
	expect(normalize).not.toHaveBeenCalled();
	expect(stringify).not.toHaveBeenCalled();
	stringify.mockRestore();
	await jest.advanceTimersByTimeAsync(1);
	await settle();
	expect(recovery.savedAt.value).toBeTruthy();
	expect(pending).toHaveBeenCalledTimes(1);
	expect(
		normalize.mock.calls.every(([kind]) => {
			return kind === 'article';
		}),
	).toBe(true);
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe(`${longBody}<p>输入 3</p>`);

	draft.drafts.article = `${longBody}<p>立即备份</p>`;
	await expect(recovery.flush()).resolves.toBe(true);
	await jest.advanceTimersByTimeAsync(5000);
	await settle();
	expect(pending).toHaveBeenCalledTimes(2);
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe(
		`${longBody}<p>立即备份</p>`,
	);
});

test.each(['document identity', 'editing generation'] as const)(
	'a write finishing after a change of %s only acknowledges its original document',
	async (change) => {
		jest.useFakeTimers({ doNotFake: ['setImmediate'] });
		const { draft, recovery } = await openRecovery(working());
		let finish!: () => void;
		const write = jest.spyOn(recoveryStorage, 'writeRecovery').mockImplementationOnce(() => {
			return new Promise<void>((resolve) => {
				finish = resolve;
			});
		});
		draft.drafts.article = '<p>旧文档的最后输入</p>';
		const operation = recovery.flush();
		await settle();
		expect(write).toHaveBeenCalledWith(
			expect.objectContaining({ documentKey: `article-draft:${draftId}` }),
		);
		if (change === 'document identity') {
			draft.workingDraft.document = { ...working(), id: previousSession };
		} else {
			draft.openWorkingDraft(working());
		}
		finish();
		await expect(operation).resolves.toBe(true);
		expect(recovery.savedAt.value).toBe('');
	},
);

test('working draft metadata, baseline, target revision and registered images checkpoint independently of body edits', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const document = {
		...working(),
		content: `<p>服务器正文<img src="${imageUrl(recoveredImageId)}"></p>`,
	};
	const { draft, images } = await openRecovery(document);
	async function checkpoint() {
		await settle();
		await jest.advanceTimersByTimeAsync(1000);
		await settle();
		const { snapshots } = await listRecovery();
		expect(snapshots).toHaveLength(1);
		expect(snapshots[0]?.editable.content).toBe(document.content);
		return snapshots[0]!;
	}
	expect((await checkpoint()).editable.resources).toEqual([]);
	draft.titles.article = '本机草稿名';
	expect((await checkpoint()).editable.name).toBe('本机草稿名');
	draft.article.metadata.author = '本机编辑者';
	expect((await checkpoint()).editable.author).toBe('本机编辑者');
	draft.workingDraft.baseline!.author = '更新后的基线作者';
	expect((await checkpoint()).baseline?.author).toBe('更新后的基线作者');
	draft.workingDraft.document!.sourceArticleRevision = 2;
	const revised = await checkpoint();
	expect(revised.target?.sourceArticleRevision).toBe(2);
	expect(revised.editable.sourceArticleRevision).toBe(2);
	images.register('article', recoveredImage());
	expect((await checkpoint()).editable.resources).toEqual([recoveredImage()]);
});

test.each(['article', 'template'] as const)(
	'a %s first-save recovery offers view/restore/discard and restores only after confirmation',
	async (kind) => {
		await writeRecovery(snapshot(null, kind));
		const { view, draft } = await open(`/editor?kind=${kind}`);
		const original = draft.drafts[kind];
		await view.get('[data-action="view-recovery"]').trigger('click');
		expect(draft.drafts[kind]).toBe(original);
		await view.get('[data-action="restore-recovery"]').trigger('click');
		await view.get('[data-dialog-cancel]').trigger('click');
		expect(draft.drafts[kind]).toBe(original);
		await restore(view);
		expect(draft.drafts[kind]).toBe('<p>尚未保存的新输入</p>');
		expect(view.text()).toContain('尚未保存到服务器');
		expect(jest.mocked(saveDraft)).not.toHaveBeenCalled();
		expect(jest.mocked(saveArticle)).not.toHaveBeenCalled();
		expect(draft.hasUnsavedEditing(kind)).toBe(true);
		expect(
			(await listRecovery()).snapshots.some((record) => {
				return !!record.resolvedAt;
			}),
		).toBe(true);
	},
);

test('a matching server revision restores edits over the real saved baseline and does not grant an extra revision', async () => {
	await writeRecovery(snapshot('article'));
	const { view, draft } = await open(`/editor?id=${articleId}`);
	await restore(view);
	expect(jest.mocked(readArticle)).toHaveBeenCalledTimes(2);
	expect(draft.article.document?.revision).toBe(1);
	expect(draft.article.baseline?.content).toBe(article().content);
	expect(draft.drafts.article).toBe('<p>尚未保存的新输入</p>');
	expect(draft.article.conflicted).toBe(false);
});

test.each(['changed', 'deleted', 'missing', 'offline'])(
	'a %s server protects the restored old revision and permits a new copy',
	async (state) => {
		await writeRecovery(snapshot('article'));
		const { view, draft } = await open(`/editor?id=${articleId}`);
		if (state === 'changed') {
			jest.mocked(readArticle).mockResolvedValue({
				...serverArticle(),
				revision: 2,
				content: '<p>服务器新内容</p>',
			});
		} else {
			jest.mocked(readArticle).mockRejectedValue(
				new ArticleRequestError(
					state === 'deleted'
						? 'ARTICLE_DELETED'
						: state === 'missing'
							? 'ARTICLE_NOT_FOUND'
							: 'CONNECTION_FAILED',
					'不能核对旧版本',
				),
			);
		}
		await restore(view);
		expect(draft.article.document?.revision).toBe(1);
		expect(draft.article.conflicted).toBe(true);
		expect(draft.drafts.article).toBe('<p>尚未保存的新输入</p>');
		expect(view.get('[data-action="save"]').attributes('disabled')).toBeDefined();
		jest.mocked(saveArticle).mockResolvedValue({
			...article(),
			id: '00000000-0000-4000-8000-000000000999',
		});
		await view.get('[data-action="save-copy"]').trigger('click');
		await settle();
		expect(jest.mocked(saveArticle).mock.calls[0]?.[1]).toBeNull();
	},
);

test('a restored working draft preserves its own and source revisions and pauses when the source has changed', async () => {
	await writeRecovery(snapshot('article-draft'));
	const { view, draft } = await open(`/editor?draftId=${draftId}`);
	jest.mocked(readArticle).mockResolvedValue({ ...serverArticle(), revision: 2 });
	await restore(view);
	expect(draft.workingDraft.document).toMatchObject({ revision: 1, sourceArticleRevision: 1 });
	expect(draft.workingDraft.paused).toBe(true);
	expect(draft.article.conflicted).toBe(true);
	expect(jest.mocked(saveDraft)).not.toHaveBeenCalled();
});

test('new typing during revision verification cancels recovery without replacing the newer input', async () => {
	await writeRecovery(snapshot('article'));
	const { view, draft } = await open(`/editor?id=${articleId}`);
	let finish: ((document: ArticleRead) => void) | undefined;
	jest.mocked(readArticle).mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	await view.get('[data-action="restore-recovery"]').trigger('click');
	await view.get('[data-action="confirm-recovery"]').trigger('click');
	await settle();
	draft.update('article', '<p>核对期间的新输入</p>');
	finish!(serverArticle());
	await settle();
	expect(draft.drafts.article).toBe('<p>核对期间的新输入</p>');
	expect(view.text()).toContain('已取消恢复');
});

test('new pending image bytes during revision verification cancel recovery even when the body is unchanged', async () => {
	imageUrls();
	await writeRecovery(snapshot('article-draft'));
	const { draft, images, recovery } = await openRecovery(working());
	const task = images.add('article', new Blob(['old']), '当前图片.png');
	const content = `<p>当前正文<img src="${task.src}"></p>`;
	draft.update('article', content);
	recovery.pending.value = recovery.candidates.value[0]!;
	let finish!: (document: DraftDocument) => void;
	jest.mocked(readDraft).mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const operation = recovery.restore();
	await settle();
	expect(readDraft).toHaveBeenCalledWith(draftId);
	const bytes = new Blob(['new']);
	task.blob = bytes;
	finish(working());
	await operation;
	expect(recovery.error.value).toContain('已取消恢复');
	expect(draft.drafts.article).toBe(content);
	expect(images.article.tasks[0]?.blob).toBe(bytes);
	const original = (await listRecovery()).snapshots.find((record) => {
		return record.sessionId === previousSession;
	});
	expect(original?.resolvedAt).toBeNull();
});

test('recovering while already editing checkpoints the current input separately before replacing it', async () => {
	await writeRecovery(snapshot());
	const { view, draft } = await open();
	draft.update('article', '<p>恢复前的本窗口输入</p>');
	await restore(view);
	const records = (await listRecovery()).snapshots;
	expect(
		records.some((record) => {
			return record.editable.content === '<p>恢复前的本窗口输入</p>';
		}),
	).toBe(true);
	expect(draft.drafts.article).toBe('<p>尚未保存的新输入</p>');
});

test('unavailable or quota-limited storage reports failure, retains input and does not claim a successful local snapshot', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const { view, draft } = await open();
	draft.update('article', '<p>空间不足时的内容</p>');
	jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
		throw new DOMException('Quota exceeded', 'QuotaExceededError');
	});
	await settle();
	await jest.advanceTimersByTimeAsync(1000);
	await settle();
	expect(draft.drafts.article).toBe('<p>空间不足时的内容</p>');
	expect(view.find('[data-testid="local-snapshot-time"]').exists()).toBe(false);
	expect(view.get('.save-location summary').text()).not.toContain('仅在本机');
	jest.spyOn(indexedDB, 'open').mockImplementation(() => {
		throw new DOMException('Not allowed', 'SecurityError');
	});
	await view.get('[data-action="retry-local-backup"]').trigger('click');
	await settle();
	expect(view.text()).toContain('本机恢复存储不可用');
});

test('an explicit discard requires confirmation and removes only the chosen recovery record', async () => {
	await writeRecovery(snapshot());
	await writeRecovery({
		...snapshot(),
		id: `${previousSession}:article:1`,
		editable: { ...snapshot().editable, name: '另一快照' },
	});
	const { view } = await open();
	jest.spyOn(window, 'confirm').mockReturnValueOnce(false);
	await view.findAll('[data-action="discard-recovery"]')[0]!.trigger('click');
	await settle();
	expect((await listRecovery()).snapshots).toHaveLength(2);
	await view.findAll('[data-action="discard-recovery"]')[0]!.trigger('click');
	await settle();
	expect((await listRecovery()).snapshots).toHaveLength(1);
});

test('cancelled route or mode changes retain edits and template changes also trigger beforeunload', async () => {
	const { draft, router } = await open();
	draft.update('article', '<p>取消离开保留</p>');
	jest.spyOn(window, 'confirm').mockReturnValue(false);
	await router.push('/articles');
	expect(router.currentRoute.value.path).toBe('/editor');
	await router.push('/editor?kind=template');
	expect(router.currentRoute.value.query.kind).toBe('article');
	expect(draft.drafts.article).toBe('<p>取消离开保留</p>');
	draft.newArticle();
	draft.update('template', '<p>模板也保护</p>');
	const event = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(event);
	expect(event.defaultPrevented).toBe(true);
});

test('a valid server save clears the leave warning only for the actual successful snapshot', async () => {
	const { view, draft } = await open();
	draft.titles.article = '可以保存';
	draft.update('article', '<p>已保存正文</p>');
	await view.get('[data-action="save"]').trigger('click');
	await settle();
	const event = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(event);
	expect(event.defaultPrevented).toBe(false);
	draft.update('article', '<p>保存之后又输入</p>');
	const changed = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(changed);
	expect(changed.defaultPrevented).toBe(true);
});

test('temporary image URLs become explicit recovery placeholders while data images remain pending server persistence', async () => {
	const recovery = snapshot();
	await writeRecovery({
		...recovery,
		editable: {
			...recovery.editable,
			content: '<p>正文<img src="blob:http://localhost/expired"></p>',
		},
	});
	const { view, draft } = await open();
	await restore(view);
	expect(draft.drafts.article).not.toContain('blob:');
	expect(draft.drafts.article).toContain('图片未恢复');
	expect(view.text()).toContain('请重新选择本地文件');
});

test('body HTML backup escapes the document name, removes executable content and preserves safe text, format and image URLs', () => {
	const html = createBodyBackup(
		'<script>名称</script>',
		'<p style="color:red">正文</p><img src="https://example.com/pic.png"><script>alert(1)</script>',
	);
	const document = new DOMParser().parseFromString(html, 'text/html');
	expect(document.title).toContain('<script>名称</script>');
	expect(document.querySelector('script')).toBeNull();
	expect(document.querySelector('p')?.style.color).toBe('red');
	expect(document.querySelector('img')?.src).toBe('https://example.com/pic.png');
	expect(document.querySelector('style')?.textContent).toContain('.article-body');
});

test('failed local persistence after restoration leaves the original snapshot eligible for another recovery', async () => {
	await writeRecovery(snapshot());
	const { view, draft } = await open();
	jest.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(() => {
		throw new DOMException('Quota exceeded', 'QuotaExceededError');
	});
	await restore(view);
	expect(draft.drafts.article).toBe('<p>尚未保存的新输入</p>');
	expect(
		(await listRecovery()).snapshots.find((record) => {
			return record.sessionId === previousSession;
		})?.resolvedAt,
	).toBeNull();
	expect(view.text()).toContain('原恢复快照仍保留');
});

test('a failed first detail read still exposes only the matching snapshot and re-checks the server on restore', async () => {
	await writeRecovery(snapshot('article'));
	const otherArticleId = '00000000-0000-4000-8000-000000000102';
	await writeRecovery({
		...snapshot('article'),
		id: `${previousSession}:article:7`,
		documentKey: `article:${otherArticleId}`,
		target: { ...snapshot('article').target!, id: otherArticleId },
	});
	jest.mocked(readArticle).mockRejectedValueOnce(
		new ArticleRequestError('CONNECTION_FAILED', '详情读取失败'),
	);
	const { view, draft } = await open(`/editor?id=${articleId}`);
	expect(view.text()).toContain('服务器正文暂时无法读取');
	expect(view.findAll('[data-action="restore-recovery"]')).toHaveLength(1);
	expect(view.findAll('[data-action="backup-recovery"]')).toHaveLength(1);
	await restore(view);
	expect(draft.drafts.article).toBe('<p>尚未保存的新输入</p>');
	expect(draft.article.conflicted).toBe(false);
	// The revision check reached the server, so ordinary saving is available again.
	expect(view.get('[data-action="save"]').attributes('disabled')).toBeUndefined();
});

test('a failed first draft read still restores the matching snapshot before writing anything', async () => {
	await writeRecovery(snapshot('article-draft'));
	jest.mocked(readDraft).mockRejectedValueOnce(
		new ArticleRequestError('CONNECTION_FAILED', '草稿读取失败'),
	);
	const { view, draft } = await open(`/editor?draftId=${draftId}`);
	expect(view.text()).toContain('服务器正文暂时无法读取');
	expect(view.findAll('[data-action="restore-recovery"]')).toHaveLength(1);
	await restore(view);
	expect(draft.drafts.article).toBe('<p>尚未保存的新输入</p>');
	expect(jest.mocked(saveDraft)).not.toHaveBeenCalled();
});

test('a failed first template read still offers the matching template snapshot', async () => {
	const templateId = '00000000-0000-4000-8000-000000000301';
	const base = snapshot(null, 'template');
	await writeRecovery({
		...base,
		documentKey: `template:${templateId}`,
		target: {
			type: 'template',
			id: templateId,
			revision: 1,
			createdAt: date,
			updatedAt: date,
			sourceArticleId: null,
			sourceArticleRevision: null,
		},
		baseline: base.editable,
	});
	const { view } = await open(`/editor?kind=template&id=${templateId}`);
	expect(view.text()).toContain('服务器正文暂时无法读取');
	expect(view.findAll('[data-action="restore-recovery"]')).toHaveLength(1);
});

test('a late document read cannot overwrite input received while the editor is becoming read-only', async () => {
	let finish: ((document: ArticleRead) => void) | undefined;
	jest.mocked(readArticle).mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const { view, draft } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>读取期间的输入</p>');
	finish!(serverArticle());
	await settle();
	expect(draft.drafts.article).toBe('<p>读取期间的输入</p>');
	expect(draft.article.document).toBeNull();
	expect(view.text()).toContain('读取期间有新输入');
	expect((await listRecovery()).snapshots[0]?.editable.content).toBe('<p>读取期间的输入</p>');
});

test('editor initialization whitespace during a pending read does not prevent restoring a saved document', async () => {
	let finish: ((document: ArticleRead) => void) | undefined;
	jest.mocked(readArticle).mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const { view, draft } = await open(`/editor?id=${articleId}`);
	draft.update(
		'article',
		'<h2>开始写下你的文章</h2>\n<p>在这里输入正文，或粘贴带格式的内容。</p>',
	);
	finish!(serverArticle());
	await settle();
	expect(draft.article.document?.id).toBe(articleId);
	expect(draft.drafts.article).toBe(article().content);
	expect(view.text()).not.toContain('读取期间有新输入');
});

test('new input while checkpointing before opening another article cancels replacement and retains that input', async () => {
	const { view, draft, router } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>确认打开前的内容</p>');
	await router.push('/editor?id=00000000-0000-4000-8000-000000000102');
	await settle();
	let finish: (() => void) | undefined;
	jest.spyOn(recoveryStorage, 'writeRecovery').mockImplementationOnce(() => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	await view.get('[data-action="confirm-load"]').trigger('click');
	await settle();
	draft.update('article', '<p>备份期间继续输入</p>');
	finish!();
	await settle();
	expect(draft.article.document?.id).toBe(articleId);
	expect(draft.drafts.article).toBe('<p>备份期间继续输入</p>');
	expect(view.text()).toContain('已取消替换');
});

test('a successful server save clears the earlier local-only restoration message', async () => {
	await writeRecovery(snapshot());
	const { view } = await open();
	await restore(view);
	await view.get('[data-action="save"]').trigger('click');
	await settle();
	expect(view.text()).not.toContain('已恢复本机快照，尚未保存到服务器');
	expect(view.text()).toContain('文章已保存到本地服务器');
});

test('initial editor formatting whitespace in article and template bodies does not trigger an unsaved close warning', async () => {
	const { draft } = await open();
	draft.update(
		'article',
		'<h2>开始写下你的文章</h2>\n<p>在这里输入正文，或粘贴带格式的内容。</p>',
	);
	draft.update('template', '<h2>模板标题</h2>\n<p>在这里准备可复用的文章结构。</p>');
	expect(draft.hasUnsavedEditing()).toBe(false);
	expect(draft.hasUnsavedEditing('template')).toBe(false);
	const event = new Event('beforeunload', { cancelable: true });
	window.dispatchEvent(event);
	expect(event.defaultPrevented).toBe(false);
});

test('saved document formatting newlines do not count as edits, while visible inline spaces remain unchanged', async () => {
	const { draft } = await open(`/editor?id=${articleId}`);
	draft.update('article', '<p>服务器正文</p>\n');
	expect(draft.articleDirty()).toBe(false);
	expect(draft.hasUnsavedEditing()).toBe(false);
	draft.update('article', '<h2>标题</h2>\n<span>甲</span> <span>乙</span>');
	expect(draft.articleSnapshot().content).toContain('<span>甲</span> <span>乙</span>');
	expect(draft.articleDirty()).toBe(true);
});

test('an article recovery is not offered while editing an independent template', async () => {
	await writeRecovery(snapshot('article'));
	await writeRecovery(snapshot());
	const { view, draft } = await open('/editor?kind=template');
	expect(view.find('[data-action="restore-recovery"]').exists()).toBe(false);
	expect(draft.titles.template).toBe('');
});

const recoveredImageId = '00000000-0000-4000-8000-000000000701';
function recoveredImage(): ImageResource {
	return {
		formatVersion: 1,
		type: 'image',
		id: recoveredImageId,
		path: `images/${recoveredImageId}.png`,
		mime: 'image/png',
		size: 80,
		width: 40,
		height: 30,
		frames: 1,
		createdAt: date,
	};
}
function blobBytes(blob: Blob): Promise<number[]> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.onload = () => {
			resolve(Array.from(new Uint8Array(reader.result as ArrayBuffer)));
		};
		reader.onerror = () => {
			reject(reader.error);
		};
		reader.readAsArrayBuffer(blob);
	});
}
function imageUrls() {
	let counter = 0;
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return `blob:http://localhost/recovery-${++counter}`;
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
}

test('IndexedDB snapshots clone File bytes and stable image manifests instead of retaining dead URLs alone', async () => {
	const bytes = [0, 137, 255, 1, 64, 0, 128];
	const file = new File([new Uint8Array(bytes)], '透明图.png', {
		type: 'image/png',
		lastModified: 12345,
	});
	const record = snapshot();
	record.editable.content = `<p><img src="${imageUrl(recoveredImageId)}"><img src="blob:previous-session"></p>`;
	record.editable.resources = [recoveredImage()];
	record.pendingImages = [
		{
			id: recoveredImageId,
			src: 'blob:previous-session',
			name: file.name,
			lossless: true,
			blob: file,
		},
	];
	await writeRecovery(record);
	record.editable.content = '<p>写入后的新输入</p>';
	const result = await listRecovery();
	expect(result.issues).toEqual([]);
	const stored = result.snapshots[0]!;
	expect(stored.editable.content).toContain('blob:previous-session');
	expect(stored.editable.resources).toEqual([recoveredImage()]);
	const persisted = stored.pendingImages![0]!.blob;
	expect(persisted).not.toBe(file);
	expect(persisted).toBeInstanceOf(File);
	expect(persisted.type).toBe('image/png');
	expect((persisted as File).name).toBe('透明图.png');
	expect((persisted as File).lastModified).toBe(12345);
	expect(await blobBytes(persisted)).toEqual(bytes);
});

test('restoring a pending image recreates its preview URL and checkpoints the original bytes before resolving the old snapshot', async () => {
	imageUrls();
	const file = new File([new Uint8Array([137, 0, 255, 13])], '待上传.png', { type: 'image/png' });
	const record = snapshot();
	record.editable.content = '<p>尚未上传的正文<img src="blob:closed-session" alt="图片"></p>';
	record.pendingImages = [
		{
			id: recoveredImageId,
			src: 'blob:closed-session',
			name: file.name,
			lossless: false,
			blob: file,
		},
	];
	await writeRecovery(record);
	const { view, draft, images } = await open();
	await restore(view);
	expect(draft.drafts.article).toContain('尚未上传的正文');
	expect(draft.drafts.article).not.toContain('blob:closed-session');
	expect(draft.drafts.article).not.toContain('图片未恢复');
	const pending = images.pending('article', draft.drafts.article);
	expect(pending).toHaveLength(1);
	expect(await blobBytes(pending[0]!.blob)).toEqual([137, 0, 255, 13]);
	expect(images.article.tasks[0]?.note).toContain('请重试上传');
	const snapshots = (await listRecovery()).snapshots;
	const current = snapshots.find((value) => {
		return value.sessionId !== previousSession;
	})!;
	expect(await blobBytes(current.pendingImages![0]!.blob)).toEqual([137, 0, 255, 13]);
	expect(
		snapshots.find((value) => {
			return value.sessionId === previousSession;
		})?.resolvedAt,
	).not.toBeNull();
	expect(saveArticle).not.toHaveBeenCalled();
});

test('template snapshots preserve pending image bytes and checkpoint upload conversion before the body changes', async () => {
	imageUrls();
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const { draft, images } = await open('/editor?kind=template');
	const src = 'blob:http://localhost/template-pending';
	const html = `<p>模板正文<img src="${src}"></p>`;
	draft.update('template', html);
	async function checkpoint() {
		await settle();
		await jest.advanceTimersByTimeAsync(1000);
		await settle();
		expect(draft.drafts.template).toBe(html);
		return (await listRecovery()).snapshots.find((value) => {
			return value.kind === 'template';
		})!;
	}
	expect((await checkpoint()).pendingImages).toEqual([]);
	const file = new File([new Uint8Array([137, 0, 13])], '模板.png', { type: 'image/png' });
	const task = images.add('template', file, file.name, true, src);
	const pending = await checkpoint();
	expect(pending.editable.content).toBe(html);
	expect(pending.pendingImages).toEqual([
		expect.objectContaining({ src, name: file.name, lossless: true }),
	]);
	expect(await blobBytes(pending.pendingImages![0]!.blob)).toEqual([137, 0, 13]);

	task.blob = new File([new Uint8Array([137, 255, 13])], file.name, { type: file.type });
	const replacement = await checkpoint();
	expect(await blobBytes(replacement.pendingImages![0]!.blob)).toEqual([137, 255, 13]);
	images.register('template', recoveredImage());
	await checkpoint();
	task.resource = recoveredImage();
	task.status = 'success';
	const uploaded = await checkpoint();
	expect(uploaded.editable.content).toContain(imageUrl(recoveredImageId));
	expect(uploaded.editable.resources).toEqual([recoveredImage()]);
	expect(uploaded.pendingImages).toEqual([]);
	const restored = images.recover(
		'template',
		uploaded.editable.content,
		uploaded.editable.resources,
		uploaded.pendingImages ?? [],
	);
	expect(restored.missing).toBe(false);
	expect(restored.html).toContain(imageUrl(recoveredImageId));
});
