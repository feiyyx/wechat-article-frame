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
import { useImageStore } from '../src/store/image.store';
import { compressImage } from '../src/component/editor/image-compression';
import { uploadImage } from '../src/request/image';
import { writeRecovery, listRecovery } from '../src/component/editor/recovery-storage';
import type { RecoverySnapshot } from '../src/component/editor/recovery-format';
import type { TemplateDocument } from '../../backend/app/lib/template-document';
import { templateInput } from '../../backend/app/lib/template-fields';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/component/editor/image-compression');
jest.mock('../src/request/image');
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const id = '00000000-0000-4000-8000-000000000a01';
const secondId = '00000000-0000-4000-8000-000000000a02';
const imageId = '00000000-0000-4000-8000-000000000a03';
const date = '2026-10-16T01:00:00.000Z';
const stored: TemplateDocument = {
	formatVersion: 1,
	type: 'template',
	id,
	name: '常用模板',
	title: '模板预览标题',
	summary: '',
	author: '模板作者',
	previewDate: '2026-10-16',
	content: '<p>固定页头</p><h2>示例标题</h2><p>正文</p><hr><p>固定页尾</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	deletedAt: null,
	revision: 1,
	createdAt: date,
	updatedAt: date,
};
const resource = {
	formatVersion: 1 as const,
	type: 'image' as const,
	id: imageId,
	path: `images/${imageId}.png`,
	mime: 'image/png' as const,
	size: 80,
	width: 40,
	height: 30,
	frames: 1,
	createdAt: date,
};
let wrapper: VueWrapper | undefined;
function response(data: unknown) {
	return {
		ok: true,
		json: async () => {
			return { success: true, data };
		},
	};
}
function failure(code: string) {
	return {
		ok: false,
		json: async () => {
			return { success: false, error: { code, message: '模板读取或保存失败。' } };
		},
	};
}
beforeEach(() => {
	window.localStorage.clear();
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/template-pending';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.mocked(compressImage).mockImplementation(async (blob) => {
		return { blob, note: '保留图片' };
	});
	jest.mocked(uploadImage).mockResolvedValue({ resource, url: `/api/images/${imageId}` });
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/csrf-token') {
			return response({ token: 'test-csrf' });
		}
		if (String(url).startsWith('/api/templates')) {
			if (url === '/api/templates' && !options?.method) {
				return response({ templates: [], issues: [] });
			}
			return options?.method === 'POST' || options?.method === 'PUT'
				? response({
						...stored,
						...JSON.parse(String(options.body)),
						id,
						revision: options.method === 'PUT' ? 2 : 1,
					})
				: response(stored);
		}
		return healthyResponse();
	});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	await settle();
});
async function settle() {
	for (let n = 0; n < 10; n++) {
		await flushPromises();
	}
}
async function open(url = '/editor?kind=template') {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	const router = createAppRouter(createMemoryHistory());
	await router.push(url);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [pinia, router] } });
	await settle();
	return {
		view: wrapper,
		router,
		draft,
		images: useImageStore(pinia),
	};
}

test('the template entry creates a blank template, saves through CSRF and keeps the article independent', async () => {
	const { view, router, draft } = await open('/templates');
	draft.titles.article = '独立文章';
	draft.update('article', '<p>不能更新的文章正文</p>');
	const article = JSON.stringify(draft.article);
	await view.get('[data-action="new-template"]').trigger('click');
	await settle();
	expect(router.currentRoute.value.query).toEqual({ kind: 'template' });
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe('<p></p>');
	await view.get('[name="document-title"]').setValue('页头与页尾模板');
	await view.get('[name="preview-author"]').setValue('新作者');
	view.getComponent(RichTextEditor).vm.$emit('update:modelValue', stored.content);
	await view.get('[data-action="save"]').trigger('click');
	await settle();
	const call = fetchMock.mock.calls.find(([, options]) => {
		return options?.method === 'POST';
	})!;
	expect(call[0]).toBe('/api/templates');
	expect(call[1]?.headers).toMatchObject({ 'x-csrf-token': 'test-csrf' });
	expect(JSON.parse(String(call[1]?.body))).toMatchObject({
		type: 'template',
		name: '页头与页尾模板',
		author: '新作者',
		content: stored.content,
	});
	expect(router.currentRoute.value.query).toEqual({ kind: 'template', id });
	expect(draft.template.document?.revision).toBe(1);
	expect(draft.hasUnsavedEditing('template')).toBe(false);
	expect(view.get('.editor-save-status [role="status"]').text()).toBe('已保存');
	expect(draft.drafts.article).toBe('<p>不能更新的文章正文</p>');
	expect(JSON.stringify(draft.article)).toBe(article);
});

test('an ID restores the template and its preview metadata, and preview return keeps dirty edits and identity', async () => {
	const { view, router, draft } = await open(`/editor?kind=template&id=${id}`);
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe(stored.content);
	expect(view.get<HTMLInputElement>('[name="preview-author"]').element.value).toBe(stored.author);
	expect(draft.templateDirty()).toBe(false);
	draft.update('template', '<p>尚未保存的模板</p>');
	const baseline = draft.template.baseline;
	fetchMock.mockClear();
	await router.push('/preview?kind=template');
	await settle();
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		html: '<p>尚未保存的模板</p>',
		title: stored.title,
		author: stored.author,
	});
	expect(view.get('.preview-edit-link').attributes('href')).toBe(
		`/editor?kind=template&id=${id}`,
	);
	await view.get('.preview-edit-link').trigger('click');
	await settle();
	expect(draft.template.baseline).toBe(baseline);
	expect(draft.templateDirty()).toBe(true);
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe('<p>尚未保存的模板</p>');
	expect(fetchMock).not.toHaveBeenCalled();
});

test('template save waits for pending image bytes and sends only stable references from its own image context', async () => {
	const { view, draft, images } = await open();
	draft.titles.template = '含图模板';
	const task = images.add('template', new Blob(['image'], { type: 'image/png' }), '模板.png');
	draft.update('template', `<p>页头<img src="${task.src}"></p><p>页尾</p>`);
	const articleImages = images.article;
	await view.get('[data-action="save"]').trigger('click');
	await settle();
	expect(uploadImage).toHaveBeenCalledTimes(1);
	const call = fetchMock.mock.calls.find(([url, options]) => {
		return url === '/api/templates' && options?.method === 'POST';
	})!;
	const sent = JSON.parse(String(call[1]?.body));
	expect(sent.content).toContain(`/api/images/${imageId}`);
	expect(sent.content).not.toContain('blob:');
	expect(sent.resources).toEqual([resource]);
	expect(images.article).toBe(articleImages);
	expect(draft.templateDirty()).toBe(false);
});

test('input arriving during a save remains dirty while the successful revision advances only to that request', async () => {
	let finish!: (value: ReturnType<typeof response>) => void;
	let sent: Record<string, unknown> = {};
	const { view, draft } = await open(`/editor?kind=template&id=${id}`);
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/csrf-token') {
			return response({ token: 'token' });
		}
		sent = JSON.parse(String(options?.body));
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	draft.update('template', '<p>发送时的模板</p>');
	await view.get('[data-action="save"]').trigger('click');
	await settle();
	draft.update('template', '<p>发送后的新输入</p>');
	finish(response({ ...stored, ...sent, revision: 2 }));
	await settle();
	expect(draft.template.document?.revision).toBe(2);
	expect(draft.template.baseline?.content).toBe('<p>发送时的模板</p>');
	expect(draft.drafts.template).toBe('<p>发送后的新输入</p>');
	expect(draft.templateDirty()).toBe(true);
});

test.each(['TEMPLATE_CONFLICT', 'TEMPLATE_DELETED', 'TEMPLATE_NOT_FOUND'])(
	'a %s save retains input and the old baseline and blocks ordinary retry until reread',
	async (code) => {
		const { view, draft } = await open(`/editor?kind=template&id=${id}`);
		const baseline = draft.template.baseline;
		draft.update('template', '<p>必须保留的模板输入</p>');
		fetchMock.mockImplementation(async (url) => {
			return url === '/api/csrf-token' ? response({ token: 'token' }) : failure(code);
		});
		await view.get('[data-action="save"]').trigger('click');
		await settle();
		expect(draft.template.baseline).toBe(baseline);
		expect(draft.template.document?.revision).toBe(1);
		expect(draft.drafts.template).toBe('<p>必须保留的模板输入</p>');
		expect(draft.template.conflicted).toBe(true);
		expect(view.get('[data-action="save"]').attributes('disabled')).toBeDefined();
		expect(view.find('[data-action="download-backup"]').exists()).toBe(true);
		await view.get('[data-action="reload-template"]').trigger('click');
		await settle();
		expect(view.find('[role="alertdialog"]').exists()).toBe(true);
		await view.get('.editor-load-confirm button').trigger('click');
		await settle();
		expect(draft.drafts.template).toBe('<p>必须保留的模板输入</p>');
	},
);

test('new or another template requires replacement confirmation, and cancel keeps current input', async () => {
	const { view, router, draft } = await open(`/editor?kind=template&id=${id}`);
	draft.update('template', '<p>保留当前模板</p>');
	await router.push(`/editor?kind=template&id=${secondId}`);
	await settle();
	expect(view.find('[role="alertdialog"]').exists()).toBe(true);
	await view.get('.editor-load-confirm button').trigger('click');
	await settle();
	expect(router.currentRoute.value.query.id).toBe(id);
	expect(draft.drafts.template).toBe('<p>保留当前模板</p>');
	await router.push('/editor?kind=template&new=true');
	await settle();
	await view.get('[data-action="confirm-load"]').trigger('click');
	await settle();
	expect(draft.template.document).toBeNull();
	expect(draft.drafts.template).toBe('<p></p>');
	expect(router.currentRoute.value.query).toEqual({ kind: 'template' });
});

test('late reads cannot overwrite a newer template or input written while the request is pending', async () => {
	let finish!: (value: ReturnType<typeof response>) => void;
	let signal: AbortSignal | null | undefined;
	fetchMock.mockImplementation(async (url, options) => {
		if (url === `/api/templates/${id}`) {
			signal = options?.signal;
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return response({ ...stored, id: secondId, content: '<p>第二份模板</p>' });
	});
	const { view, router, draft } = await open(`/editor?kind=template&id=${id}`);
	await router.push(`/editor?kind=template&id=${secondId}`);
	await settle();
	expect(signal?.aborted).toBe(true);
	finish(response(stored));
	await settle();
	expect(draft.template.document?.id).toBe(secondId);
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe('<p>第二份模板</p>');
	await router.push(`/editor?kind=template&id=${id}`);
	await settle();
	draft.update('template', '<p>读取期间的新输入</p>');
	finish(response(stored));
	await settle();
	expect(draft.template.document?.id).toBe(secondId);
	expect(draft.drafts.template).toBe('<p>读取期间的新输入</p>');
	expect(view.text()).toContain('读取期间有新输入');
});

test('an article response or invalid template ID cannot establish a template baseline', async () => {
	fetchMock.mockImplementation(async () => {
		return response({ ...stored, type: 'article' });
	});
	const { view, router, draft } = await open(`/editor?kind=template&id=${id}`);
	expect(draft.template.document).toBeNull();
	expect(view.get('[role="alert"]').text()).toContain('模板');
	await router.push('/editor?kind=template&id=bad');
	await settle();
	expect(draft.template.baseline).toBeNull();
	expect(view.get('[role="alert"]').text()).toContain('ID');
});

function recovery(): RecoverySnapshot {
	const session = '00000000-0000-4000-8000-000000000a99';
	const base = {
		...templateInput(stored),
		type: 'article-draft' as const,
		sourceArticleId: null,
		sourceArticleRevision: null,
	};
	return {
		formatVersion: 1,
		id: `${session}:template:1`,
		sessionId: session,
		kind: 'template',
		documentKey: `template:${id}`,
		editable: { ...base, content: '<p>模板本机快照的新内容</p>' },
		baseline: base,
		target: {
			type: 'template',
			id,
			revision: 1,
			createdAt: date,
			updatedAt: date,
			sourceArticleId: null,
			sourceArticleRevision: null,
		},
		dirty: true,
		savedAt: date,
		resolvedAt: null,
	};
}

test.each([1, 2])(
	'saved template recovery checks server revision %s and keeps an independent template baseline',
	async (revision) => {
		await writeRecovery(recovery());
		const { view, draft } = await open(`/editor?kind=template&id=${id}`);
		fetchMock.mockImplementation(async () => {
			return response({ ...stored, revision });
		});
		await view.get('[data-action="restore-recovery"]').trigger('click');
		await view.get('[data-action="confirm-recovery"]').trigger('click');
		await settle();
		expect(draft.drafts.template).toBe('<p>模板本机快照的新内容</p>');
		expect(draft.template.document?.revision).toBe(1);
		expect(draft.template.conflicted).toBe(revision === 2);
		expect(draft.hasUnsavedEditing('template')).toBe(true);
		expect(draft.article.document).toBeNull();
		expect(
			(await listRecovery()).snapshots.some((record) => {
				return record.kind === 'template' && record.target?.type === 'template';
			}),
		).toBe(true);
	},
);
