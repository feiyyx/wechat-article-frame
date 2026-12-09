import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { defineComponent, h, ref } from 'vue';
import type { Editor } from 'tinymce';
import { createMemoryHistory } from 'vue-router';
import App from '../src/app';
import { createAppRouter } from '../src/router';
import RichTextEditor from '../src/component/editor/rich-text-editor';
import EditorApplyTemplate from '../src/page/editor/editor-apply-template';
import {
	useTemplateApplication,
	prepareTemplateBody,
} from '../src/page/editor/editor-apply-template.store';
import { useEditorDraftStore } from '../src/store/editor.store';
import { useImageStore } from '../src/store/image.store';
import { prepareTemplateApplication } from '../src/request/template';
import { readDraft, saveDraft, readArticleDrafts } from '../src/request/draft';
import { templateMetadata } from '../../backend/app/lib/template-fields';
import type { TemplateDocument } from '../../backend/app/lib/template-document';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import { fetchMock, healthyResponse } from './setup';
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
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const articleId = '00000000-0000-4000-8000-000000000d01',
	templateId = '00000000-0000-4000-8000-000000000d02',
	secondId = '00000000-0000-4000-8000-000000000d03',
	draftId = '00000000-0000-4000-8000-000000000d04';
const date = '2026-10-17T01:00:00.000Z';
function resource(id: string) {
	return {
		formatVersion: 1 as const,
		type: 'image' as const,
		id,
		path: `images/${id}.png`,
		mime: 'image/png' as const,
		size: 80,
		width: 40,
		height: 20,
		frames: 1,
		createdAt: date,
	};
}
const oldImage = resource('00000000-0000-4000-8000-000000000d11'),
	newImage = resource('00000000-0000-4000-8000-000000000d12');
const article: ArticleDocument = {
	formatVersion: 1,
	type: 'article',
	id: articleId,
	name: '原文章名称',
	title: '原预览标题',
	author: '原作者',
	summary: '原摘要',
	previewDate: '2026-10-17',
	content: `<h2>原文章</h2><p><img src="/api/images/${oldImage.id}"></p>`,
	resources: [oldImage],
	status: 'draft',
	styleVersion: 1,
	revision: 4,
	deletedAt: null,
	createdAt: date,
	updatedAt: date,
};
const template: TemplateDocument = {
	...article,
	type: 'template',
	id: templateId,
	name: '整篇模板',
	title: '模板标题',
	author: '模板作者',
	content: `<h2 style="color: rgb(22, 107, 80);">新页头</h2><p>新正文</p><p><img src="/api/images/${newImage.id}"></p><hr><p>新页尾</p>`,
	resources: [newImage],
	revision: 1,
};
const working = {
	...article,
	type: 'article-draft' as const,
	id: draftId,
	revision: 1,
	sourceArticleId: articleId,
	sourceArticleRevision: 4,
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
function failure(code: string) {
	return {
		ok: false,
		json: async () => {
			return { success: false, error: { code, message: '所选模板无法使用。' } };
		},
	};
}
let view: VueWrapper | undefined, host: HTMLElement | undefined;
let templates: TemplateDocument[];
beforeEach(() => {
	window.localStorage.clear();
	templates = [
		template,
		{
			...template,
			id: secondId,
			name: '第二份模板',
			content: '<p>第二份内容</p>',
			resources: [],
		},
	];
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/c23-old-pending';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.mocked(readDraft).mockResolvedValue(working);
	jest.mocked(readArticleDrafts).mockResolvedValue({ drafts: [], issues: [] });
	jest.mocked(saveDraft).mockImplementation(async (sent) => {
		return { ...working, ...sent, revision: 2 };
	});
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/csrf-token') {
			return response({ token: 'csrf' });
		}
		if (url === '/api/templates') {
			return response({ templates: templates.map(templateMetadata), issues: [] });
		}
		if (String(url).includes('/application?')) {
			const parsed = new URL(String(url), 'http://localhost'),
				doc = templates.find((t) => {
					return parsed.pathname.includes(t.id);
				});
			if (!doc) {
				return failure('TEMPLATE_NOT_FOUND');
			}
			if (doc.deletedAt) {
				return failure('TEMPLATE_DELETED');
			}
			if (String(doc.revision) !== parsed.searchParams.get('revision')) {
				return failure('TEMPLATE_CONFLICT');
			}
			return response(doc);
		}
		if (url === `/api/articles/${articleId}`) {
			return response(article);
		}
		if (options?.method) {
			throw new Error('Unexpected write');
		}
		return healthyResponse();
	});
});
afterEach(async () => {
	view?.unmount();
	view = undefined;
	host?.remove();
	host = undefined;
	jest.useRealTimers();
	await flushPromises();
});
async function settle() {
	for (let i = 0; i < 8; i++) {
		await flushPromises();
	}
}
function fakeEditor(draft: ReturnType<typeof useEditorDraftStore>) {
	const body = document.createElement('div');
	body.innerHTML = draft.drafts.article;
	let undoBody = '',
		redoBody = '';
	const instance = {
		initialized: true,
		removed: false,
		getContent: () => {
			return body.innerHTML;
		},
		getBody: () => {
			return body;
		},
		getContainer: () => {
			return body;
		},
		setContent: jest.fn((html: string) => {
			body.innerHTML = html;
			return html;
		}),
		selection: { select: jest.fn(), collapse: jest.fn() },
		focus: jest.fn(),
		nodeChanged: jest.fn(),
		undoManager: {
			add: jest.fn(),
			transact: jest.fn((action: () => void) => {
				undoBody = body.innerHTML;
				action();
				redoBody = body.innerHTML;
			}),
			ignore: (action: () => void) => {
				return action();
			},
		},
	};
	return {
		instance: instance as unknown as Editor,
		body,
		transact: instance.undoManager.transact,
		setContent: instance.setContent,
		undo: () => {
			body.innerHTML = undoBody;
			draft.update('article', body.innerHTML);
		},
		redo: () => {
			body.innerHTML = redoBody;
			draft.update('article', body.innerHTML);
		},
	};
}
async function open(prepare?: (draft: ReturnType<typeof useEditorDraftStore>) => void) {
	const pinia = createPinia(),
		draft = useEditorDraftStore(pinia);
	draft.openArticle(article);
	prepare?.(draft);
	const editor = fakeEditor(draft),
		available = ref(true);
	let page!: ReturnType<typeof useTemplateApplication>;
	host = document.createElement('div');
	document.body.append(host);
	view = mount(
		defineComponent({
			setup() {
				page = useTemplateApplication(() => {
					return available.value;
				});
				page.editor.value = editor.instance;
				return () => {
					return h('div', [
						h(
							'button',
							{ 'data-action': 'apply-template', onClick: page.begin },
							'应用模板',
						),
						page.open.value ? h(EditorApplyTemplate, { state: page }) : null,
					]);
				};
			},
		}),
		{ attachTo: host, global: { plugins: [pinia] } },
	);
	await view.get('[data-action="apply-template"]').trigger('click');
	await settle();
	return {
		page,
		draft,
		images: useImageStore(pinia),
		editor,
		available,
	};
}
async function select(id = templateId) {
	await view!.get('select[name="apply-template-selection"]').setValue(id);
	await settle();
}
async function confirm() {
	await view!.get('[data-action="confirm-apply-template"]').trigger('click');
	await settle();
}
function dialog() {
	return view!.get('[role="dialog"]');
}
function writes() {
	return fetchMock.mock.calls.filter(([, options]) => {
		return !!options?.method;
	});
}

test('selection is read-only and cancellation keeps the article, resource context and template edits', async () => {
	const { draft, images, page } = await open((d) => {
		d.openTemplate(template);
		d.update('template', '<p>模板尚未保存</p>');
		d.update('article', article.content + '<p>原文未保存</p>');
	});
	const before = JSON.stringify(draft.$state),
		context = images.article,
		resources = [...context.resources];
	expect(dialog().text()).toContain('名称和预览信息保留');
	expect(
		view!.get('[data-action="confirm-apply-template"]').attributes('disabled'),
	).toBeDefined();
	await select();
	expect(page.selected.value?.id).toBe(templateId);
	expect(JSON.stringify(draft.$state)).toBe(before);
	expect(images.article.resources).toEqual(resources);
	await dialog().trigger('keydown', { key: 'Escape' });
	await settle();
	expect(page.open.value).toBe(false);
	expect(JSON.stringify(draft.$state)).toBe(before);
	expect(images.article).toBe(context);
	expect(writes()).toHaveLength(0);
});

test('confirm replaces the entire body in one transaction and preserves all document identities, metadata and baselines', async () => {
	const {
		page,
		draft,
		images,
		editor,
	} = await open((d) => {
		d.openTemplate(template);
		d.update('template', '<p>模板本机输入</p>');
	});
	const identity = JSON.stringify(draft.article),
		templateState = JSON.stringify(draft.template),
		generation = draft.article.generation;
	await select();
	await confirm();
	expect(editor.transact).toHaveBeenCalledTimes(1);
	expect(draft.drafts.article).toBe(template.content);
	expect(draft.articleSnapshot()).toMatchObject({
		type: 'article',
		name: article.name,
		title: article.title,
		author: article.author,
		summary: article.summary,
		previewDate: article.previewDate,
		resources: [newImage],
	});
	expect(JSON.stringify(draft.article)).toBe(identity);
	expect(draft.article.generation).toBe(generation);
	expect(JSON.stringify(draft.template)).toBe(templateState);
	expect(draft.drafts.template).toBe('<p>模板本机输入</p>');
	expect(draft.articleDirty()).toBe(true);
	expect(images.article.resources).toEqual([oldImage, newImage]);
	expect(page.message.value).toContain('撤销或重做');
	expect(page.open.value).toBe(false);
	expect(writes()).toHaveLength(0);
	expect(
		fetchMock.mock.calls.filter(([url]) => {
			return String(url).includes('/application?');
		}),
	).toHaveLength(2);
});

test('undo and redo publications select the correct current resource manifest while retaining both image sets', async () => {
	const { draft, images, editor } = await open();
	await select();
	await confirm();
	editor.undo();
	expect(draft.drafts.article).toBe(article.content);
	expect(draft.articleSnapshot().resources).toEqual([oldImage]);
	expect(draft.articleDirty()).toBe(false);
	editor.redo();
	expect(draft.drafts.article).toBe(template.content);
	expect(draft.articleSnapshot().resources).toEqual([newImage]);
	expect(draft.articleDirty()).toBe(true);
	expect(images.article.resources).toEqual([oldImage, newImage]);
	expect(writes()).toHaveLength(0);
});

test('pending old image files remain available for undo without uploading or replacing them during application', async () => {
	const { draft, images, editor } = await open();
	const task = images.add('article', new Blob(['old image']), '待上传图片.png');
	const old = `<p>未保存图片<img src="${task.src}"></p>`;
	draft.update('article', old);
	editor.body.innerHTML = old;
	await select();
	await confirm();
	editor.undo();
	expect(draft.drafts.article).toBe(old);
	expect(images.article.tasks[0]).toBe(task);
	expect(task.blob.size).toBe(9);
	expect(task.status).toBe('queued');
	expect(writes()).toHaveLength(0);
	expect(URL.revokeObjectURL).not.toHaveBeenCalled();
});

test('empty and failed lists explain how to recover, and refresh clears old selection', async () => {
	templates = [];
	const { page } = await open();
	expect(dialog().text()).toContain('还没有可用模板');
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementationOnce(async () => {
		throw new Error('offline');
	});
	await page.refresh();
	await settle();
	expect(dialog().text()).toContain('无法连接');
	templates = [template];
	fetchMock.mockImplementation(base);
	await page.refresh();
	await select();
	expect(page.selected.value?.id).toBe(templateId);
	await page.refresh();
	expect(page.selected.value).toBeNull();
});

test('a late earlier selection cannot replace the newer template choice', async () => {
	const { page } = await open();
	let release!: (value: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return String(url).includes(`${templateId}/application`)
			? new Promise((resolve) => {
					release = resolve;
				})
			: base(url, options);
	});
	await view!.get('select').setValue(templateId);
	await settle();
	await view!.get('select').setValue(secondId);
	await settle();
	release(response(template));
	await settle();
	expect(page.selected.value?.id).toBe(secondId);
	await confirm();
	expect(page.open.value).toBe(false);
});

test('cancel during template reading ignores late results and leaves current resources untouched', async () => {
	const { page, images, draft } = await open();
	let release!: (value: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return String(url).includes('/application?')
			? new Promise((resolve) => {
					release = resolve;
				})
			: base(url, options);
	});
	await view!.get('select').setValue(templateId);
	await settle();
	await dialog().get('[data-dialog-cancel]').trigger('click');
	release(response(template));
	await settle();
	expect(page.open.value).toBe(false);
	expect(page.selected.value).toBeNull();
	expect(images.article.resources).toEqual([oldImage]);
	expect(draft.drafts.article).toBe(article.content);
});

test.each(['IMAGE_NOT_FOUND', 'INVALID_IMAGE_RESOURCE', 'TEMPLATE_CONFLICT', 'TEMPLATE_DELETED'])(
	'preparation failure %s at confirmation preserves the article and undo state',
	async (code) => {
		const { draft, images, editor } = await open();
		await select();
		const base = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation(async (url, options) => {
			return String(url).includes('/application?') ? failure(code) : base(url, options);
		});
		await confirm();
		expect(dialog().text()).toContain('当前文章已保留');
		expect(draft.drafts.article).toBe(article.content);
		expect(images.article.resources).toEqual([oldImage]);
		expect(editor.transact).not.toHaveBeenCalled();
		expect(draft.articleDirty()).toBe(false);
		expect(writes()).toHaveLength(0);
	},
);

test('new article input while confirmation is preparing prevents replacement', async () => {
	const { draft, editor } = await open();
	await select();
	let release!: (value: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return String(url).includes('/application?')
			? new Promise((resolve) => {
					release = resolve;
				})
			: base(url, options);
	});
	await view!.get('[data-action="confirm-apply-template"]').trigger('click');
	await settle();
	draft.update('article', '<p>期间新输入</p>');
	editor.body.innerHTML = draft.drafts.article;
	release(response(template));
	await settle();
	expect(dialog().text()).toContain('准备期间文章有新输入');
	expect(draft.drafts.article).toBe('<p>期间新输入</p>');
	expect(editor.transact).not.toHaveBeenCalled();
});

test('an unpublished editor change is also protected while preparation is pending', async () => {
	const { editor, draft } = await open();
	await select();
	let release!: (value: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return String(url).includes('/application?')
			? new Promise((resolve) => {
					release = resolve;
				})
			: base(url, options);
	});
	await view!.get('[data-action="confirm-apply-template"]').trigger('click');
	await settle();
	editor.body.innerHTML = '<p>尚未发布的输入</p>';
	release(response(template));
	await settle();
	expect(editor.body.textContent).toBe('尚未发布的输入');
	expect(draft.drafts.article).toBe(article.content);
	expect(editor.transact).not.toHaveBeenCalled();
});

test.each(['generation', 'unmount'])(
	'a %s change prevents a late preparation from touching the editor',
	async (mode) => {
		const { draft, editor, images } = await open();
		await select();
		let release!: (value: ReturnType<typeof response>) => void;
		const base = fetchMock.getMockImplementation()!;
		fetchMock.mockImplementation(async (url, options) => {
			return String(url).includes('/application?')
				? new Promise((resolve) => {
						release = resolve;
					})
				: base(url, options);
		});
		await view!.get('[data-action="confirm-apply-template"]').trigger('click');
		await settle();
		if (mode === 'generation') {
			draft.newArticle();
			draft.update('article', '<p>另一篇</p>');
		} else {
			view!.unmount();
			view = undefined;
		}
		release(response(template));
		await settle();
		expect(editor.transact).not.toHaveBeenCalled();
		expect(images.article.resources).not.toContainEqual(newImage);
	},
);

test('editor failure restores the old body and resource pool without marking a working draft paused', async () => {
	const { draft, images, editor } = await open((d) => {
		return d.openWorkingDraft(working);
	});
	await select();
	editor.setContent.mockImplementationOnce(() => {
		throw new Error('editor unavailable');
	});
	await confirm();
	expect(dialog().text()).toContain('editor unavailable');
	expect(draft.drafts.article).toBe(working.content);
	expect(images.article.resources).toEqual([oldImage]);
	expect(draft.workingDraft.paused).toBe(false);
});

test('working-draft application keeps source provenance and baselines, pauses autosave, and manual save acceptance resumes it', async () => {
	const { draft } = await open((d) => {
		return d.openWorkingDraft(working);
	});
	const baseline = draft.workingDraft.baseline;
	const stored = draft.workingDraft.document;
	await select();
	await confirm();
	expect(draft.workingDraft.paused).toBe(true);
	expect(draft.workingDraft.baseline).toBe(baseline);
	expect(draft.workingDraft.document).toBe(stored);
	expect(draft.workingSnapshot()).toMatchObject({
		sourceArticleId: articleId,
		sourceArticleRevision: 4,
		resources: [newImage],
	});
	const sent = draft.workingSnapshot();
	draft.acceptWorkingSave({ ...working, ...sent, revision: 2 }, sent, draft.article.generation);
	expect(draft.workingDraft.paused).toBe(false);
	expect(draft.workingDirty()).toBe(false);
});

test('resource preparation sanitizes unsafe markup and refuses missing or conflicting descriptors before editing', () => {
	const prepared = prepareTemplateBody(
		{
			...template,
			content: `<p onclick="bad()">安全<script>bad()</script><img src="/api/images/${newImage.id}"></p>`,
		},
		[oldImage],
	);
	expect(prepared.content).not.toMatch(/onclick|script|bad\(/);
	expect(prepared.resources).toEqual([oldImage, newImage]);
	expect(() => {
		return prepareTemplateBody({ ...template, resources: [] }, [oldImage]);
	}).toThrow('正文图片与资源清单不一致');
	expect(() => {
		return prepareTemplateBody(template, [{ ...newImage, width: 41 }]);
	}).toThrow('图片资源描述不一致');
});

test.each([{ id: secondId }, { revision: 2 }, { deletedAt: date }, { type: 'article' }])(
	'refuses inconsistent server snapshot %j',
	async (override) => {
		fetchMock.mockResolvedValue(response({ ...template, ...override }));
		await expect(prepareTemplateApplication(templateMetadata(template))).rejects.toMatchObject({
			code: 'INVALID_RESPONSE',
		});
	},
);

test('the actual editor page blocks periodic server saves during selection and after application until a manual draft save', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	jest.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
	const pinia = createPinia(),
		draft = useEditorDraftStore(pinia),
		router = createAppRouter(createMemoryHistory());
	await router.push(`/editor?kind=article&draftId=${draftId}`);
	await router.isReady();
	host = document.createElement('div');
	document.body.append(host);
	view = mount(App, { attachTo: host, global: { plugins: [pinia, router] } });
	await settle();
	const editor = fakeEditor(draft);
	view.getComponent(RichTextEditor).vm.$emit('ready', editor.instance);
	await settle();
	draft.update('article', article.content + '<p>待保存原稿</p>');
	editor.body.innerHTML = draft.drafts.article;
	await view.get('[data-action="apply-template"]').trigger('click');
	await settle();
	await jest.advanceTimersByTimeAsync(60000);
	await settle();
	expect(saveDraft).not.toHaveBeenCalled();
	await select();
	await confirm();
	expect(view.get('.editor-save-status [role="status"]').text()).toBe('未保存');
	expect(view.get('.server-draft-status').text()).toContain('手动保存草稿后恢复');
	await jest.advanceTimersByTimeAsync(90000);
	await settle();
	expect(saveDraft).not.toHaveBeenCalled();
	await view.get('[data-action="keep-draft"]').trigger('click');
	await settle();
	const overwrite = view.find('[data-action="confirm-draft"]');
	if (overwrite.exists()) {
		await overwrite.trigger('click');
	}
	await settle();
	expect(saveDraft).toHaveBeenCalledTimes(1);
	expect(draft.workingDraft.paused).toBe(false);
	expect(draft.workingDraft.pausedForTemplate).toBe(false);
	draft.update('article', '<p>手动保存后继续输入</p>');
	await jest.advanceTimersByTimeAsync(30000);
	await settle();
	expect(saveDraft).toHaveBeenCalledTimes(2);
});
