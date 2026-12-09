import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { defineComponent, h } from 'vue';
import { createPinia } from 'pinia';
import { createMemoryHistory } from 'vue-router';
import App from '../src/app';
import { createAppRouter } from '../src/router';
import { useEditorDraftStore } from '../src/store/editor.store';
import { useImageStore } from '../src/store/image.store';
import { useImageTakeover } from '../src/component/editor/image-takeover.store';
import { readImageSource } from '../src/component/editor/image-source';
import { compressImage } from '../src/component/editor/image-compression';
import { uploadImage } from '../src/request/image';
import { saveArticle } from '../src/request/article';
import { readDraft, saveDraft } from '../src/request/draft';
import type { DraftDocument } from '../../backend/app/lib/draft-document';
import type { ImageResource } from '../../backend/app/lib/image-resource';

jest.mock('../src/component/editor/image-source');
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

const id = '00000000-0000-4000-8000-000000000841';
const imageId = '00000000-0000-4000-8000-000000000842';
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
	name: '粘贴读源草稿',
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
let harness: VueWrapper | undefined;
let body: HTMLElement | undefined;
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
	jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/imported-image';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.mocked(readImageSource).mockReset();
	jest.mocked(compressImage)
		.mockReset()
		.mockImplementation(async (blob) => {
			return { blob, note: '保留完整图片' };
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
	harness?.unmount();
	wrapper?.unmount();
	body?.remove();
	harness = undefined;
	wrapper = undefined;
	body = undefined;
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
	body = document.createElement('div');
	document.body.append(body);
	let controls!: ReturnType<typeof useImageTakeover>;
	const publish = () => {
		draft.update('article', body!.innerHTML);
	};
	harness = mount(
		defineComponent({
			setup: () => {
				controls = useImageTakeover(
					() => {
						return 'article';
					},
					() => {
						return body;
					},
					publish,
					() => {
						return false;
					},
				);
				return () => {
					return h('div');
				};
			},
		}),
		{ global: { plugins: [pinia] } },
	);
	draft.titles.article = '含粘贴图片文档';
	const prepared = controls.preparePaste(
		'<p>等待前正文<img src="https://example.com/readable.png"></p>',
		[],
	);
	body.innerHTML = prepared;
	publish();
	controls.scan();
	await flushPromises();
	const changeText = (text: string) => {
		body!.querySelector('p')!.firstChild!.textContent = text;
		publish();
	};
	return {
		view: wrapper,
		draft,
		images,
		controls,
		prepared,
		changeText,
	};
}

test('article save waits for clipboard source reading before uploading and sending a stable manifest', async () => {
	const reading = deferred<Blob>();
	jest.mocked(readImageSource).mockReturnValueOnce(reading.promise);
	const {
		view,
		draft,
		images,
		prepared,
		changeText,
	} = await open();
	expect(prepared).toContain('wf-image-import=');
	expect(images.article.tasks).toHaveLength(0);
	expect(readImageSource).toHaveBeenCalledWith(
		'https://example.com/readable.png',
		expect.any(AbortSignal),
	);
	await view.get('[data-action="save"]').trigger('click');
	await flushPromises();
	expect(saveArticle).not.toHaveBeenCalled();
	expect(uploadImage).not.toHaveBeenCalled();
	expect(draft.article.baseline).toBeNull();
	changeText('普通保存读源等待时继续输入');
	reading.resolve(new Blob(['readable image bytes'], { type: 'image/png' }));
	await flushPromises();
	const sent = jest.mocked(saveArticle).mock.calls[0]![0];
	expect(sent.content).toContain('普通保存读源等待时继续输入');
	expect(sent.content).toContain(uploaded.url);
	expect(sent.content).not.toContain('wf-image-import=');
	expect(sent.content).not.toContain('blob:');
	expect(sent.resources).toEqual([resource]);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(draft.article.document?.resources).toEqual([resource]);
});

test('the automatic draft captures pasted HTML but waits for source reading and preserves newer input as dirty', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const reading = deferred<Blob>();
	jest.mocked(readImageSource).mockReturnValueOnce(reading.promise);
	const { draft, prepared, changeText } = await open(`/editor?draftId=${id}`);
	expect(prepared).toContain('wf-image-import=');
	await jest.advanceTimersByTimeAsync(30000);
	await flushPromises();
	expect(saveDraft).not.toHaveBeenCalled();
	expect(uploadImage).not.toHaveBeenCalled();
	expect(draft.workingDraft.document?.revision).toBe(1);
	expect(draft.workingDraft.baseline?.content).toBe(stored.content);
	changeText('自动保存读源等待时的新输入');
	reading.resolve(new Blob(['readable image bytes'], { type: 'image/png' }));
	await flushPromises();
	const sent = jest.mocked(saveDraft).mock.calls[0]![0];
	expect(sent.content).toContain('等待前正文');
	expect(sent.content).not.toContain('自动保存读源等待时的新输入');
	expect(sent.content).toContain(uploaded.url);
	expect(sent.content).not.toContain('wf-image-import=');
	expect(sent.content).not.toContain('blob:');
	expect(sent.resources).toEqual([resource]);
	expect(draft.drafts.article).toContain('自动保存读源等待时的新输入');
	expect(draft.drafts.article).toContain(uploaded.url);
	expect(draft.workingDraft.document?.revision).toBe(2);
	expect(draft.workingDirty()).toBe(true);
});
