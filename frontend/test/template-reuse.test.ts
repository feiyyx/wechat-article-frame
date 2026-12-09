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
import { createArticleFromTemplate } from '../src/request/template';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import type { TemplateDocument } from '../../backend/app/lib/template-document';
import { templateMetadata } from '../../backend/app/lib/template-fields';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/component/editor/image-compression');
jest.mock('../src/request/image');
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const sourceId = '00000000-0000-4000-8000-000000000c01';
const templateId = '00000000-0000-4000-8000-000000000c02';
const newTemplateId = '00000000-0000-4000-8000-000000000c03';
const articleId = '00000000-0000-4000-8000-000000000c04';
const otherArticleId = '00000000-0000-4000-8000-000000000c05';
const imageId = '00000000-0000-4000-8000-000000000c06';
const date = '2026-10-16T01:00:00.000Z';
const source: ArticleDocument = {
	formatVersion: 1,
	type: 'article',
	id: sourceId,
	name: '原文章',
	title: '预览标题',
	author: '原作者',
	summary: '摘要',
	previewDate: '2026-10-16',
	content: '<p>原文已保存</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	revision: 1,
	deletedAt: null,
	createdAt: date,
	updatedAt: date,
};
const template: TemplateDocument = {
	...source,
	id: templateId,
	type: 'template',
	name: '可复用模板',
	content: '<h2>固定标题</h2><p>模板正文</p>',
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
			return { success: false, error: { code, message: '模板状态已变化，请核对。' } };
		},
	};
}
function newArticle(name: string, id = articleId): ArticleDocument {
	return {
		...template,
		type: 'article',
		id,
		name,
	};
}
let view: VueWrapper | undefined;
let host: HTMLElement | undefined;
let savedTemplate: TemplateDocument;
let creations: ArticleDocument[];
beforeEach(() => {
	window.localStorage.clear();
	savedTemplate = { ...template };
	creations = [];
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/c22-pending';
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
		if (url === '/api/templates' && options?.method === 'POST') {
			return response({
				...template,
				...JSON.parse(String(options.body)),
				id: newTemplateId,
			});
		}
		if (url === '/api/templates') {
			return response({ templates: [templateMetadata(savedTemplate)], issues: [] });
		}
		if (url === `/api/templates/${templateId}/articles`) {
			const body = JSON.parse(String(options?.body));
			if (body.revision !== savedTemplate.revision) {
				return failure('TEMPLATE_CONFLICT');
			}
			if (savedTemplate.deletedAt) {
				return failure('TEMPLATE_DELETED');
			}
			const article = {
				...newArticle(body.name, creations.length ? otherArticleId : articleId),
				content: savedTemplate.content,
			};
			creations.push(article);
			return response(article);
		}
		if (url === `/api/templates/${templateId}`) {
			return response(savedTemplate);
		}
		if (url === `/api/articles/${sourceId}`) {
			return response(source);
		}
		if (String(url).startsWith('/api/articles/')) {
			return response(
				creations.find((doc) => {
					return String(url).endsWith(doc.id);
				}),
			);
		}
		return healthyResponse();
	});
});
afterEach(async () => {
	view?.unmount();
	view = undefined;
	host?.remove();
	host = undefined;
	await settle();
});
async function settle() {
	for (let i = 0; i < 10; i++) {
		await flushPromises();
	}
}
async function open(
	url = '/editor?kind=article',
	prepare?: (draft: ReturnType<typeof useEditorDraftStore>) => void,
) {
	const pinia = createPinia(),
		draft = useEditorDraftStore(pinia);
	prepare?.(draft);
	const router = createAppRouter(createMemoryHistory());
	await router.push(url);
	await router.isReady();
	host = document.createElement('div');
	document.body.append(host);
	view = mount(App, { attachTo: host, global: { plugins: [pinia, router] } });
	await settle();
	return { draft, router, images: useImageStore(pinia) };
}
function writes() {
	return fetchMock.mock.calls.filter(([, options]) => {
		return !!options?.method;
	});
}
function modal() {
	return view!.get('[role="dialog"]');
}
async function nameAndSubmit(name: string) {
	await modal().get('input').setValue(name);
	await modal().get('form').trigger('submit');
	await settle();
}
async function beginArticle() {
	await view!
		.get(`[data-template-id="${templateId}"] [data-action="create-article"]`)
		.trigger('click');
	await settle();
}

test('copies confirm-time unsaved article layout and metadata without saving or replacing either editor', async () => {
	const { draft, router } = await open(`/editor?kind=article&id=${sourceId}`);
	draft.openTemplate(template);
	draft.update('template', '<p>模板编辑尚未保存</p>');
	draft.titles.article = '未保存名称';
	draft.article.metadata.author = '未保存作者';
	const html =
		'<h2 style="text-align: center; color: rgb(12, 120, 80);">新排版</h2><p>尚未保存</p>';
	draft.update('article', html);
	const before = JSON.stringify(draft.article),
		templateBefore = JSON.stringify(draft.template);
	const route = router.currentRoute.value.fullPath;
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	expect(document.activeElement).toBe(modal().get('input').element);
	await modal().trigger('keydown', { key: 'Escape' });
	expect(writes()).toHaveLength(0);
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	const last = modal().get<HTMLButtonElement>('[data-dialog-confirm]');
	last.element.focus();
	await last.trigger('keydown', { key: 'Tab' });
	expect(document.activeElement).toBe(modal().get('.ui-dialog-close').element);
	await modal().get('.ui-dialog-close').trigger('keydown', { key: 'Tab', shiftKey: true });
	expect(document.activeElement).toBe(last.element);
	await nameAndSubmit('  独立排版模板  ');
	expect(writes()).toHaveLength(1);
	const [url, options] = writes()[0]!;
	expect(url).toBe('/api/templates');
	expect(options?.headers).toMatchObject({ 'x-csrf-token': 'test-csrf' });
	expect(JSON.parse(String(options?.body))).toMatchObject({
		type: 'template',
		name: '独立排版模板',
		author: '未保存作者',
		content: html,
	});
	expect(JSON.parse(String(options?.body))).not.toHaveProperty('id');
	expect(JSON.stringify(draft.article)).toBe(before);
	expect(JSON.stringify(draft.template)).toBe(templateBefore);
	expect(draft.drafts.article).toBe(html);
	expect(draft.drafts.template).toBe('<p>模板编辑尚未保存</p>');
	expect(draft.articleDirty()).toBe(true);
	expect(router.currentRoute.value.fullPath).toBe(route);
	expect(view!.get('.editor-reuse-result a').attributes('href')).toBe(
		`/editor?kind=template&id=${newTemplateId}`,
	);
});

test('a working draft copies into a template without source provenance, working-baseline changes or a source save', async () => {
	const working = {
		...source,
		type: 'article-draft' as const,
		sourceArticleId: sourceId,
		sourceArticleRevision: 1,
		name: '',
	};
	const { draft } = await open('/editor?kind=article', (draft) => {
		return draft.openWorkingDraft(working);
	});
	draft.update('article', '<p>草稿未保存内容</p>');
	const before = JSON.stringify(draft.workingDraft);
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	expect(modal().get<HTMLInputElement>('input').element.value).toBe('未命名文章 模板');
	await nameAndSubmit('草稿模板');
	expect(writes()).toHaveLength(1);
	const sent = JSON.parse(String(writes()[0]![1]?.body));
	expect(sent.type).toBe('template');
	expect(sent.content).toBe('<p>草稿未保存内容</p>');
	for (const key of ['id', 'revision', 'sourceArticleId', 'sourceArticleRevision']) {
		expect(sent).not.toHaveProperty(key);
	}
	expect(JSON.stringify(draft.workingDraft)).toBe(before);
	expect(draft.titles.article).toBe('');
	expect(draft.hasUnsavedEditing('article')).toBe(true);
});

test('waits for captured image uploads and uses stable references while retaining later article input', async () => {
	let release!: (result: Awaited<ReturnType<typeof uploadImage>>) => void;
	jest.mocked(uploadImage).mockImplementationOnce(() => {
		return new Promise((resolve) => {
			release = resolve;
		});
	});
	const { draft, images } = await open();
	const task = images.add('article', new Blob(['png'], { type: 'image/png' }), '截图.png', true);
	draft.update('article', `<p>确认时<img src="${task.src}" width="20"></p>`);
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	await modal().get('input').setValue('含图模板');
	await modal().get('form').trigger('submit');
	await settle();
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(writes()).toHaveLength(0);
	draft.update('article', '<p>请求期间新输入</p>');
	release({ resource, url: `/api/images/${imageId}` });
	await settle();
	const sent = JSON.parse(String(writes()[0]![1]?.body));
	expect(sent.content).toContain('确认时');
	expect(sent.content).toContain(`/api/images/${imageId}`);
	expect(sent.content).not.toContain('blob:');
	expect(sent.content).not.toContain('请求期间新输入');
	expect(sent.resources).toEqual([resource]);
	expect(draft.drafts.article).toBe('<p>请求期间新输入</p>');
	expect(draft.article.document).toBeNull();
	expect(draft.article.baseline).toBeNull();
});

test('an uncertain template creation keeps the source and dialog and never retries automatically', async () => {
	const { draft } = await open();
	draft.update('article', '<p>必须保留</p>');
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/templates' && options?.method === 'POST') {
			throw new Error('disconnected');
		}
		return base(url, options);
	});
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	await nameAndSubmit('未知结果模板');
	expect(modal().text()).toContain('请先查看模板列表');
	expect(draft.drafts.article).toBe('<p>必须保留</p>');
	expect(writes()).toHaveLength(1);
	expect(view!.find('.editor-reuse-result').exists()).toBe(false);
});

test('switching article during upload cancels the snapshot before a template is published', async () => {
	let release!: (result: Awaited<ReturnType<typeof uploadImage>>) => void;
	jest.mocked(uploadImage).mockImplementationOnce(() => {
		return new Promise((resolve) => {
			release = resolve;
		});
	});
	const { draft, images } = await open();
	const task = images.add('article', new Blob(['png'], { type: 'image/png' }), '图.png');
	draft.update('article', `<p><img src="${task.src}"></p>`);
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	await modal().get('form').trigger('submit');
	await settle();
	draft.newArticle();
	draft.update('article', '<p>另一篇新文章</p>');
	release({ resource, url: `/api/images/${imageId}` });
	await settle();
	expect(writes()).toHaveLength(0);
	expect(draft.drafts.article).toBe('<p>另一篇新文章</p>');
	expect(view!.find('[role="dialog"]').exists()).toBe(false);
	expect(view!.find('.editor-reuse-result').exists()).toBe(false);
});

test('template creation returning after a document switch cannot show stale success or replace current state', async () => {
	let release!: (result: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/templates' && options?.method === 'POST') {
			return new Promise((resolve) => {
				release = resolve;
			});
		}
		return base(url, options);
	});
	const { draft } = await open();
	draft.update('article', '<p>旧文章</p>');
	await view!.get('[data-action="save-as-template"]').trigger('click');
	await settle();
	await modal().get('form').trigger('submit');
	await settle();
	draft.openArticle({ ...source, id: otherArticleId });
	release(response({ ...template, id: newTemplateId }));
	await settle();
	expect(writes()).toHaveLength(1);
	expect(draft.article.document?.id).toBe(otherArticleId);
	expect(view!.find('.editor-reuse-result').exists()).toBe(false);
});

test('the template library names and creates two saved independent articles from the selected saved revision', async () => {
	const { draft, router } = await open('/templates', (draft) => {
		draft.openArticle(source);
		draft.update('article', '<p>未保存文章</p>');
		draft.openTemplate(template);
		draft.update('template', '<p>本机模板未保存输入</p>');
	});
	const templateBefore = JSON.stringify(draft.template);
	await beginArticle();
	expect(modal().text()).toContain('未保存');
	await modal().get('[data-dialog-cancel]').trigger('click');
	expect(writes()).toHaveLength(0);
	expect(draft.drafts.article).toBe('<p>未保存文章</p>');
	await beginArticle();
	await nameAndSubmit('  第一篇  ');
	expect(writes()[0]![0]).toBe(`/api/templates/${templateId}/articles`);
	expect(JSON.parse(String(writes()[0]![1]?.body))).toEqual({ name: '第一篇', revision: 1 });
	expect(router.currentRoute.value.query).toEqual({ kind: 'article', id: articleId });
	expect(draft.drafts.article).toBe(template.content);
	expect(draft.articleDirty()).toBe(false);
	expect(JSON.stringify(draft.template)).toBe(templateBefore);
	expect(draft.drafts.template).toBe('<p>本机模板未保存输入</p>');
	await router.push('/templates');
	await settle();
	await beginArticle();
	await nameAndSubmit('第二篇');
	expect(draft.article.document?.id).toBe(otherArticleId);
	expect(
		creations.map((doc) => {
			return doc.name;
		}),
	).toEqual(['第一篇', '第二篇']);
	expect(draft.article.baseline?.content).toBe(template.content);
});

test.each(['TEMPLATE_CONFLICT', 'TEMPLATE_DELETED'])(
	'source state %s prevents opening an article and keeps dirty input',
	async (code) => {
		const { draft, router } = await open('/templates', (draft) => {
			draft.openArticle(source);
			draft.update('article', '<p>原输入</p>');
		});
		await beginArticle();
		if (code === 'TEMPLATE_CONFLICT') {
			savedTemplate = { ...template, revision: 2 };
		} else {
			savedTemplate = { ...template, deletedAt: date };
		}
		await nameAndSubmit('失败的新文章');
		expect(modal().text()).toContain('模板状态已变化');
		expect(router.currentRoute.value.path).toBe('/templates');
		expect(draft.drafts.article).toBe('<p>原输入</p>');
		expect(draft.article.document?.id).toBe(sourceId);
		expect(creations).toHaveLength(0);
	},
);

test('input arriving during article creation retains the editor and tells where to find the new saved article', async () => {
	let release!: (result: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		if (String(url).endsWith('/articles') && options?.method === 'POST') {
			return new Promise((resolve) => {
				release = resolve;
			});
		}
		return base(url, options);
	});
	const { draft, router } = await open('/templates', (draft) => {
		return draft.openArticle(source);
	});
	const baseline = draft.article.baseline;
	await beginArticle();
	await modal().get('input').setValue('已创建新文章');
	await modal().get('form').trigger('submit');
	await settle();
	draft.update('article', '<p>期间输入</p>');
	release(response(newArticle('已创建新文章')));
	await settle();
	expect(draft.article.document?.id).toBe(sourceId);
	expect(draft.article.baseline).toBe(baseline);
	expect(draft.drafts.article).toBe('<p>期间输入</p>');
	expect(router.currentRoute.value.path).toBe('/templates');
	expect(view!.text()).toContain('请到文章列表打开新文章');
});

test('leaving the library while creating cannot navigate back or replace the current article', async () => {
	let release!: (result: ReturnType<typeof response>) => void;
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		if (String(url).endsWith('/articles') && options?.method === 'POST') {
			return new Promise((resolve) => {
				release = resolve;
			});
		}
		return base(url, options);
	});
	const { draft, router } = await open('/templates', (draft) => {
		return draft.openArticle(source);
	});
	await beginArticle();
	await modal().get('form').trigger('submit');
	await settle();
	await router.push('/');
	await settle();
	release(response(newArticle('可复用模板 文章')));
	await settle();
	expect(router.currentRoute.value.path).toBe('/');
	expect(draft.article.document?.id).toBe(sourceId);
});

test.each([
	{ type: 'template' },
	{ id: templateId },
	{ revision: 2 },
	{ name: '错误名称' },
	{ deletedAt: date },
])('rejects an inconsistent new article response %j', async (override) => {
	const base = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		if (String(url).endsWith('/articles') && options?.method === 'POST') {
			return response({ ...newArticle('新文章'), ...override });
		}
		return base(url, options);
	});
	await expect(
		createArticleFromTemplate(templateMetadata(template), '新文章'),
	).rejects.toMatchObject({ code: 'INVALID_RESPONSE' });
	expect(writes()).toHaveLength(1);
});
