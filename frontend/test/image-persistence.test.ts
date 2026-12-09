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
import { compressImage } from '../src/component/editor/image-compression';
import { uploadImage } from '../src/request/image';
import { saveArticle } from '../src/request/article';
import { readDraft, saveDraft } from '../src/request/draft';
import type { DraftDocument } from '../../backend/app/lib/draft-document';
import type { ImageResource } from '../../backend/app/lib/image-resource';

jest.mock('../src/component/editor/image-compression');
jest.mock('../src/request/image');
jest.mock('../src/request/article');
jest.mock('../src/request/draft');
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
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
const id = '00000000-0000-4000-8000-000000000801';
const imageId = '00000000-0000-4000-8000-000000000802';
const date = '2026-10-13T00:00:00.000Z';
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
const uploaded = { resource, url: `/api/images/${imageId}` };
const stored: DraftDocument = {
	formatVersion: 1,
	type: 'article-draft',
	id,
	name: '含图草稿',
	title: '',
	author: '',
	summary: '',
	previewDate: null,
	content: '<p>旧正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	deletedAt: null,
	sourceArticleId: null,
	sourceArticleRevision: null,
	revision: 1,
	createdAt: date,
	updatedAt: date,
};
let wrapper: VueWrapper | undefined;
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
beforeEach(() => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/pending-image';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.mocked(compressImage)
		.mockReset()
		.mockImplementation(async (blob) => {
			return { blob, note: '保真' };
		});
	jest.mocked(uploadImage).mockReset().mockResolvedValue(uploaded);
	jest.mocked(readDraft).mockReset().mockResolvedValue(stored);
	jest.mocked(saveArticle)
		.mockReset()
		.mockImplementation(async (input) => {
			return {
				...input,
				id,
				deletedAt: null,
				revision: 1,
				createdAt: date,
				updatedAt: date,
			};
		});
	jest.mocked(saveDraft)
		.mockReset()
		.mockImplementation(async (input, previous) => {
			return {
				...input,
				id,
				deletedAt: null,
				revision: (previous?.revision ?? 0) + 1,
				createdAt: date,
				updatedAt: new Date().toISOString(),
			};
		});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	jest.useRealTimers();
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
	draft.titles.article = '含图文档';
	const task = images.add(
		'article',
		new Blob(['retained bytes'], { type: 'image/png' }),
		'图片.png',
	);
	draft.update('article', `<p>等待前正文<img src="${task.src}"></p>`);
	return {
		view: wrapper,
		draft,
		images,
		task,
	};
}

test('article save waits for upload, sends a stable manifest and retains input received during the document request', async () => {
	const upload = deferred<typeof uploaded>();
	const document = deferred<Awaited<ReturnType<typeof saveArticle>>>();
	jest.mocked(uploadImage).mockReturnValueOnce(upload.promise);
	jest.mocked(saveArticle).mockReturnValueOnce(document.promise);
	const { view, draft, task } = await open();
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(saveArticle).not.toHaveBeenCalled();
	expect(draft.article.baseline).toBeNull();
	draft.update('article', `<p>等待时新输入<img src="${task.src}"></p>`);
	upload.resolve(uploaded);
	await flushPromises();
	const sent = jest.mocked(saveArticle).mock.calls[0]![0];
	expect(sent.content).toContain('等待时新输入');
	expect(sent.content).toContain(uploaded.url);
	expect(sent.content).not.toContain('blob:');
	expect(sent.resources).toEqual([resource]);
	draft.update('article', `<p>请求时继续输入<img src="${uploaded.url}"></p>`);
	document.resolve({
		...sent,
		id,
		deletedAt: null,
		revision: 1,
		createdAt: date,
		updatedAt: date,
	});
	await flushPromises();
	expect(draft.drafts.article).toContain('请求时继续输入');
	expect(draft.article.baseline?.content).toContain('等待时新输入');
	expect(draft.articleDirty()).toBe(true);
	expect(uploadImage).toHaveBeenCalledTimes(1);
});

test('manual draft save waits for image persistence and creates an independent draft with stable resources', async () => {
	const upload = deferred<typeof uploaded>();
	jest.mocked(uploadImage).mockReturnValueOnce(upload.promise);
	const { view, draft, task } = await open();
	await view.get('[data-action="keep-draft"]').trigger('click');
	await flushPromises();
	expect(saveDraft).not.toHaveBeenCalled();
	draft.update('article', `<p>手动等待时输入<img src="${task.src}"></p>`);
	upload.resolve(uploaded);
	await flushPromises();
	const sent = jest.mocked(saveDraft).mock.calls[0]![0];
	expect(sent.content).toContain('手动等待时输入');
	expect(sent.resources).toEqual([resource]);
	expect(sent.content).toContain(uploaded.url);
	expect(draft.workingDraft.document?.revision).toBe(1);
	expect(draft.article.document).toBeNull();
	expect(draft.workingDirty()).toBe(false);
});

test.each(['save', 'keep-draft'])(
	'failed image blocks %s and retains both bytes and the last server baseline',
	async (action) => {
		jest.mocked(uploadImage).mockRejectedValue(new Error('服务器断开'));
		const {
			view,
			draft,
			images,
			task,
		} = await open(`/editor?draftId=${id}`);
		await view.get(`[data-action="${action}"]`).trigger('click');
		await flushPromises();
		expect(saveArticle).not.toHaveBeenCalled();
		expect(saveDraft).not.toHaveBeenCalled();
		expect(draft.workingDraft.document?.revision).toBe(1);
		expect(draft.workingDraft.baseline?.content).toBe(stored.content);
		expect(images.pending('article', draft.drafts.article)[0]?.blob).toBe(task.blob);
		expect(draft.drafts.article).toContain('等待前正文');
		expect(view.text()).toContain('图片上传失败');
	},
);

test('automatic draft save waits for upload and preserves edits after its captured snapshot without advancing success on failure', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const upload = deferred<typeof uploaded>();
	jest.mocked(uploadImage).mockReturnValueOnce(upload.promise);
	const { draft, task } = await open(`/editor?draftId=${id}`);
	await jest.advanceTimersByTimeAsync(30000);
	await flushPromises();
	expect(saveDraft).not.toHaveBeenCalled();
	expect(draft.workingDraft.document?.revision).toBe(1);
	draft.update('article', `<p>自动等待时新输入<img src="${task.src}"></p>`);
	upload.resolve(uploaded);
	await flushPromises();
	const sent = jest.mocked(saveDraft).mock.calls[0]![0];
	expect(sent.content).toContain('等待前正文');
	expect(sent.content).toContain(uploaded.url);
	expect(sent.resources).toEqual([resource]);
	expect(draft.drafts.article).toContain('自动等待时新输入');
	expect(draft.workingDirty()).toBe(true);
	expect(draft.workingDraft.document?.revision).toBe(2);
});
