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
import PhonePreview from '../src/component/preview/phone-preview';
import { importDocumentPackage } from '../src/request/archive-import';
import { exportCurrentDocument, exportSavedTemplate } from '../src/request/archive';
import { downloadArchive } from '../src/component/editor/archive-download';
import { downloadBodyBackup } from '../src/component/editor/editor-backup';
import { DocumentRequestError } from '../src/request/document';
import { templateMetadata } from '../../backend/app/lib/template-fields';
import { articleMetadata } from '../../backend/app/lib/article-fields';
import type { TemplateDocument } from '../../backend/app/lib/template-document';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import { fetchMock, healthyResponse } from './setup';
jest.mock('../src/request/archive-import');
jest.mock('../src/request/archive');
jest.mock('../src/component/editor/editor-backup');
jest.mock('../src/component/editor/archive-download', () => {
	return {
		...jest.requireActual<object>('../src/component/editor/archive-download'),
		downloadArchive: jest.fn(),
	};
});
jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const id = '00000000-0000-4000-8000-000000000e01',
	secondId = '00000000-0000-4000-8000-000000000e02',
	date = '2026-10-18T01:00:00.000Z';
const template: TemplateDocument = {
	formatVersion: 1,
	type: 'template',
	id,
	name: '导入的页头页尾模板',
	title: '模板标题',
	summary: '摘要',
	author: '模板作者',
	previewDate: '2026-10-18',
	content: '<h2>模板页头</h2><p>示例正文</p><hr><p>模板页尾</p>',
	resources: [],
	styleVersion: 1,
	status: 'draft',
	revision: 1,
	deletedAt: null,
	createdAt: date,
	updatedAt: date,
};
const article: ArticleDocument = {
	...template,
	type: 'article',
	id: secondId,
	name: '导入文章',
};
const archive = {
	blob: new Blob(['zip']),
	filename: '模板包.zip',
	images: 1,
	externalImages: 0,
};
let templates: TemplateDocument[], articles: ArticleDocument[], view: VueWrapper | undefined;
beforeEach(() => {
	templates = [];
	articles = [];
	window.localStorage.clear();
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	jest.mocked(importDocumentPackage)
		.mockReset()
		.mockImplementation(async () => {
			templates.push(template);
			return template;
		});
	jest.mocked(exportSavedTemplate).mockReset().mockResolvedValue(archive);
	jest.mocked(exportCurrentDocument).mockReset().mockResolvedValue(archive);
	jest.mocked(downloadArchive).mockClear();
	jest.mocked(downloadBodyBackup).mockClear();
	fetchMock.mockImplementation(async (url) => {
		if (url === '/api/templates' || String(url).startsWith('/api/templates?')) {
			return response({
				templates: templates
					.filter((doc) => {
						return !!doc.deletedAt === String(url).includes('deleted=true');
					})
					.map(templateMetadata),
				issues: [],
			});
		}
		if (url === '/api/articles' || String(url).startsWith('/api/articles?')) {
			return response({ articles: articles.map(articleMetadata), issues: [] });
		}
		if (String(url).startsWith('/api/templates/')) {
			return response(
				templates.find((doc) => {
					return String(url).includes(doc.id);
				}) ?? template,
			);
		}
		if (String(url).startsWith('/api/articles/')) {
			return response(
				articles.find((doc) => {
					return String(url).includes(doc.id);
				}) ?? article,
			);
		}
		return healthyResponse();
	});
});
afterEach(async () => {
	view?.unmount();
	view = undefined;
	await settle();
});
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
async function settle() {
	for (let i = 0; i < 10; i++) {
		await flushPromises();
	}
}
async function open(url = '/templates') {
	const pinia = createPinia(),
		draft = useEditorDraftStore(pinia);
	draft.openArticle(article);
	draft.update('article', '<p>文章未保存输入</p>');
	draft.openTemplate(template);
	draft.update('template', '<p>模板未保存输入</p>');
	const router = createAppRouter(createMemoryHistory());
	await router.push(url);
	await router.isReady();
	view = mount(App, { global: { plugins: [pinia, router] } });
	await settle();
	return { draft, router, images: useImageStore(pinia) };
}
async function choose() {
	const input = view!.get<HTMLInputElement>('input[type="file"]');
	Object.defineProperty(input.element, 'files', {
		configurable: true,
		value: [new File(['zip'], '模板包.zip', { type: 'application/zip' })],
	});
	await input.trigger('change');
	await settle();
}
async function confirm() {
	await view!.get('[data-action="confirm-import"]').trigger('click');
	await settle();
}

test('template import cancellation and success keep both dirty editors and their image contexts intact', async () => {
	const { draft, images } = await open();
	const before = JSON.stringify(draft.$state),
		context = images.template;
	await choose();
	expect(view!.get('[role="dialog"]').text()).toContain('按包内类型');
	await view!.get('[data-dialog-cancel]').trigger('click');
	expect(importDocumentPackage).not.toHaveBeenCalled();
	await choose();
	await confirm();
	expect(view!.text()).toContain('已导入新模板');
	expect(view!.find(`[data-template-id="${id}"]`).exists()).toBe(true);
	expect(view!.getComponent(PhonePreview).props('html')).toBe(template.content);
	expect(JSON.stringify(draft.$state)).toBe(before);
	expect(images.template).toBe(context);
});

test('a template package selected from the article entry routes to template preview without replacing any editor', async () => {
	const { draft, router } = await open('/articles');
	const before = JSON.stringify(draft.$state);
	await choose();
	await confirm();
	expect(router.currentRoute.value.path).toBe('/templates');
	expect(router.currentRoute.value.query).toEqual({});
	expect(view!.find('#template-list-preview').exists()).toBe(true);
	expect(view!.getComponent(PhonePreview).props('html')).toBe(template.content);
	expect(JSON.stringify(draft.$state)).toBe(before);
});

test('an article package selected from the template entry routes to article preview and retains current template input', async () => {
	jest.mocked(importDocumentPackage).mockImplementation(async () => {
		articles.push(article);
		return article;
	});
	const { draft, router } = await open();
	const before = JSON.stringify(draft.$state);
	await choose();
	await confirm();
	expect(router.currentRoute.value.path).toBe('/articles');
	expect(view!.find(`[data-article-id="${secondId}"]`).exists()).toBe(true);
	expect(view!.getComponent(PhonePreview).props('html')).toBe(article.content);
	expect(JSON.stringify(draft.$state)).toBe(before);
});

test('importing from deleted templates returns to the active range and previews the new template', async () => {
	const { router } = await open('/templates?deleted=true');
	await choose();
	await confirm();
	expect(router.currentRoute.value.query).toEqual({});
	expect(view!.find('#template-list-preview').exists()).toBe(true);
	expect(view!.find(`[data-template-id="${id}"]`).exists()).toBe(true);
});

test('an empty template can be imported and previewed without substituting article sample content', async () => {
	jest.mocked(importDocumentPackage).mockImplementation(async () => {
		const empty = { ...template, content: '' };
		templates.push(empty);
		return empty;
	});
	await open();
	await choose();
	await confirm();
	expect(view!.getComponent(PhonePreview).props('html')).toBe('');
	expect(view!.text()).not.toContain('开始写下你的文章');
});

test('template package failures retain the file and dirty editors, with no automatic retry', async () => {
	jest.mocked(importDocumentPackage).mockRejectedValue(
		new DocumentRequestError('UNSUPPORTED_ARCHIVE_VERSION', '未知文档包版本'),
	);
	const { draft } = await open();
	const before = JSON.stringify(draft.$state);
	await choose();
	await confirm();
	expect(view!.get('[role="dialog"]').text()).toContain('未知文档包版本');
	expect(JSON.stringify(draft.$state)).toBe(before);
	expect(importDocumentPackage).toHaveBeenCalledTimes(1);
	expect(view!.find('[data-template-id]').exists()).toBe(false);
});

test('an import result arriving after leaving the page cannot redirect or replace current input', async () => {
	let release!: (doc: TemplateDocument) => void;
	jest.mocked(importDocumentPackage).mockImplementation(() => {
		return new Promise((resolve) => {
			release = resolve;
		});
	});
	const { draft, router } = await open();
	const before = JSON.stringify(draft.$state);
	await choose();
	await view!.get('[data-action="confirm-import"]').trigger('click');
	await settle();
	expect(view!.get('[data-action="confirm-import"]').attributes('disabled')).toBeDefined();
	await router.push('/');
	await settle();
	release(template);
	await settle();
	expect(router.currentRoute.value.path).toBe('/');
	expect(JSON.stringify(draft.$state)).toBe(before);
});

test('template list export uses the saved template namespace and preserves dirty editor baselines', async () => {
	templates = [template];
	const { draft } = await open();
	const before = JSON.stringify(draft.$state);
	await view!.get('[data-action="export-package"]').trigger('click');
	await settle();
	expect(exportSavedTemplate).toHaveBeenCalledWith(id, false, expect.any(AbortSignal));
	expect(exportCurrentDocument).not.toHaveBeenCalled();
	expect(downloadArchive).toHaveBeenCalledWith(archive);
	expect(JSON.stringify(draft.$state)).toBe(before);
});

test('saved template export errors offer saved-body fallback without downloading an incomplete ZIP', async () => {
	templates = [template];
	jest.mocked(exportSavedTemplate).mockRejectedValue(new Error('缺少图片'));
	const { draft } = await open();
	await view!.get('[data-action="export-package"]').trigger('click');
	await settle();
	expect(view!.text()).toContain('缺少图片');
	expect(downloadArchive).not.toHaveBeenCalled();
	const fallback = view!.findAll('button').find((button) => {
		return button.text() === '仅下载正文 HTML（不含图片文件）';
	})!;
	await fallback.trigger('click');
	await settle();
	expect(downloadBodyBackup).toHaveBeenCalledWith(template.name, template.content);
	expect(draft.drafts.template).toBe('<p>模板未保存输入</p>');
});

test('switching list scope aborts an old template export and suppresses late downloads', async () => {
	templates = [template];
	let release!: (result: typeof archive) => void;
	jest.mocked(exportSavedTemplate).mockImplementation(() => {
		return new Promise((resolve) => {
			release = resolve;
		});
	});
	const { router } = await open();
	await view!.get('[data-action="export-package"]').trigger('click');
	await settle();
	const signal = jest.mocked(exportSavedTemplate).mock.calls[0]![2];
	await router.replace('/templates?deleted=true');
	await settle();
	expect(signal?.aborted).toBe(true);
	release(archive);
	await settle();
	expect(downloadArchive).not.toHaveBeenCalled();
});

test('editor template export captures unsaved layout and metadata while keeping later input and the original save target', async () => {
	templates = [template];
	let release!: (result: typeof archive) => void;
	jest.mocked(exportCurrentDocument).mockImplementation(() => {
		return new Promise((resolve) => {
			release = resolve;
		});
	});
	const { draft, router } = await open(`/editor?kind=template&id=${id}`);
	draft.titles.template = '当前未保存模板';
	draft.template.metadata.author = '当前作者';
	draft.update('template', '<h2 style="text-align:center;">未保存排版</h2>');
	const baseline = draft.template.baseline,
		identity = draft.template.document?.id,
		route = router.currentRoute.value.fullPath;
	await view!.get('[data-action="export-package"]').trigger('click');
	await settle();
	expect(exportCurrentDocument).toHaveBeenCalledWith(
		expect.objectContaining({
			type: 'template',
			name: '当前未保存模板',
			author: '当前作者',
			content: '<h2 style="text-align: center;">未保存排版</h2>',
		}),
		expect.any(AbortSignal),
	);
	draft.update('template', '<p>导出期间新输入</p>');
	release(archive);
	await settle();
	expect(downloadArchive).toHaveBeenCalledWith(archive);
	expect(draft.template.baseline).toBe(baseline);
	expect(draft.template.document?.id).toBe(identity);
	expect(draft.drafts.template).toBe('<p>导出期间新输入</p>');
	expect(router.currentRoute.value.fullPath).toBe(route);
	expect(draft.templateDirty()).toBe(true);
});
