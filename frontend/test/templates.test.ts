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
import RichTextEditor from '../src/component/editor/rich-text-editor';
import type { TemplateDocument } from '../../backend/app/lib/template-document';
import { templateMetadata } from '../../backend/app/lib/template-fields';
import { fetchMock, healthyResponse } from './setup';
import { renameTemplate, changeTemplateDeletion, duplicateTemplate } from '../src/request/template';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const firstId = '00000000-0000-4000-8000-000000000b01';
const secondId = '00000000-0000-4000-8000-000000000b02';
const copyId = '00000000-0000-4000-8000-000000000b03';
const date = '2026-10-16T00:00:00.000Z';
function document(id = firstId): TemplateDocument {
	return {
		formatVersion: 1,
		type: 'template',
		id,
		name: id === firstId ? '第一份模板' : '第二份模板',
		title: '预览标题',
		author: '作者',
		summary: '',
		previewDate: '2026-10-16',
		content: '<p>已保存页头与示例正文</p>',
		styleVersion: 1,
		status: 'draft',
		resources: [],
		revision: 1,
		deletedAt: null,
		createdAt: date,
		updatedAt: date,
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
function failure(code: string) {
	return {
		ok: false,
		json: async () => {
			return { success: false, error: { code, message: '模板状态已变化，请核对。' } };
		},
	};
}
let wrapper: VueWrapper | undefined;
let host: HTMLElement | undefined;
let documents: TemplateDocument[];
function serve() {
	fetchMock.mockImplementation(async (url, options) => {
		if (url === '/api/csrf-token') {
			return response({ token: 'test-csrf' });
		}
		const parsed = new URL(String(url), 'http://localhost');
		if (!parsed.pathname.startsWith('/api/templates')) {
			return healthyResponse();
		}
		const deleted = parsed.searchParams.get('deleted') === 'true';
		if (parsed.pathname === '/api/templates') {
			return response({
				templates: documents
					.filter((r) => {
						return !!r.deletedAt === deleted;
					})
					.map(templateMetadata),
				issues: [],
			});
		}
		const id = parsed.pathname.split('/')[3];
		const current = documents.find((r) => {
			return r.id === id;
		});
		if (!current) {
			return failure('TEMPLATE_NOT_FOUND');
		}
		if (!options?.method) {
			return !!current.deletedAt === deleted
				? response(current)
				: failure('TEMPLATE_DELETED');
		}
		const body = JSON.parse(String(options.body));
		if (body.revision !== current.revision) {
			return failure('TEMPLATE_CONFLICT');
		}
		if (parsed.pathname.endsWith('/duplicate')) {
			if (current.deletedAt) {
				return failure('TEMPLATE_DELETED');
			}
			const copy = {
				...current,
				id: copyId,
				name: current.name + ' 副本',
				revision: 1,
				deletedAt: null,
			};
			documents.push(copy);
			return response(copy);
		}
		const result = {
			...current,
			revision: current.revision + 1,
			updatedAt: new Date(Date.parse(current.updatedAt) + 1000).toISOString(),
		};
		if (options.method === 'PATCH') {
			result.name = body.name;
		}
		if (options.method === 'DELETE') {
			result.deletedAt = result.updatedAt;
		}
		if (parsed.pathname.endsWith('/restore')) {
			result.deletedAt = null;
		}
		documents = documents.map((r) => {
			return r.id === id ? result : r;
		});
		return response(
			parsed.pathname.endsWith('/name') ||
			options.method === 'DELETE' ||
			parsed.pathname.endsWith('/restore')
				? templateMetadata(result)
				: result,
		);
	});
}
beforeEach(() => {
	documents = [document(), document(secondId)];
	window.localStorage.clear();
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	serve();
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	host?.remove();
	host = undefined;
	await settle();
});
async function settle() {
	for (let i = 0; i < 8; i++) {
		await flushPromises();
	}
}
async function open(
	url = '/templates',
	prepare?: (draft: ReturnType<typeof useEditorDraftStore>) => void,
) {
	const pinia = createPinia();
	const draft = useEditorDraftStore(pinia);
	prepare?.(draft);
	const router = createAppRouter(createMemoryHistory());
	await router.push(url);
	await router.isReady();
	host = documentElement();
	wrapper = mount(App, { attachTo: host, global: { plugins: [pinia, router] } });
	await settle();
	return { view: wrapper, router, draft };
}
function documentElement() {
	const element = window.document.createElement('div');
	window.document.body.append(element);
	return element;
}
function row(id = firstId) {
	return wrapper!.get(`[data-template-id="${id}"]`);
}

test('lists saved template metadata and same-page preview without changing the active editor or article', async () => {
	const { view, draft, router } = await open('/templates', (draft) => {
		draft.openTemplate(document());
		draft.update('template', '<p>模板未保存正文</p>');
		draft.titles.article = '独立文章';
	});
	const baseline = draft.template.baseline;
	const article = JSON.stringify(draft.article);
	expect(view.findAll('[data-template-id]')).toHaveLength(2);
	await row().get('[data-action="select-preview"]').trigger('click');
	await settle();
	expect(router.currentRoute.value.path).toBe('/templates');
	expect(view.getComponent(PhonePreview).props()).toMatchObject({
		html: document().content,
		title: '预览标题',
	});
	expect(view.findAll('[contenteditable="true"]')).toHaveLength(0);
	expect(draft.drafts.template).toBe('<p>模板未保存正文</p>');
	expect(draft.template.baseline).toBe(baseline);
	expect(JSON.stringify(draft.article)).toBe(article);
	await view.get('#template-list-preview').trigger('keydown', { key: 'Escape' });
	await settle();
	expect(window.document.activeElement).toBe(row().get('[data-action="select-preview"]').element);
});

test('renaming trims and conditionally saves the name while keeping dirty body and custom local name', async () => {
	const { view, draft } = await open('/templates', (draft) => {
		draft.openTemplate(document());
		draft.update('template', '<p>未保存正文</p>');
		draft.titles.template = '本机正在改的名称';
	});
	await row().get('[data-action="rename"]').trigger('click');
	const input = view.get<HTMLInputElement>('[name="template-rename-name"]');
	expect(window.document.activeElement).toBe(input.element);
	await input.setValue('  服务器新名称  ');
	await view.get('.article-rename').trigger('submit');
	await settle();
	expect(row().text()).toContain('服务器新名称');
	expect(draft.titles.template).toBe('本机正在改的名称');
	expect(draft.template.baseline?.name).toBe('服务器新名称');
	expect(draft.template.document?.revision).toBe(2);
	expect(draft.drafts.template).toBe('<p>未保存正文</p>');
	expect(draft.templateDirty()).toBe(true);
	const request = fetchMock.mock.calls.find(([, options]) => {
		return options?.method === 'PATCH';
	})!;
	expect(request[1]?.headers).toMatchObject({ 'x-csrf-token': 'test-csrf' });
	expect(JSON.parse(String(request[1]?.body))).toEqual({ name: '服务器新名称', revision: 1 });
});

test('an invalid rename stays editable and does not send a mutation', async () => {
	const { view } = await open();
	await row().get('[data-action="rename"]').trigger('click');
	await view.get('[name="template-rename-name"]').setValue(' ');
	await view.get('.article-rename').trigger('submit');
	await settle();
	expect(view.get('#template-rename-error').text()).toContain('模板名称');
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method === 'PATCH';
		}),
	).toBe(false);
	await view.get('[name="template-rename-name"]').trigger('keydown', { key: 'Escape' });
	expect(view.find('.article-rename').exists()).toBe(false);
});

test('copy creates an independent row without selecting it or replacing the current dirty template', async () => {
	const { view, draft } = await open('/templates', (draft) => {
		draft.openTemplate(document());
		draft.update('template', '<p>当前输入</p>');
	});
	const baseline = draft.template.baseline;
	await row().get('[data-action="duplicate"]').trigger('click');
	await settle();
	expect(view.findAll('[data-template-id]')).toHaveLength(3);
	expect(row(copyId).text()).toContain('第一份模板 副本');
	expect(draft.template.document?.id).toBe(firstId);
	expect(draft.template.baseline).toBe(baseline);
	expect(draft.drafts.template).toBe('<p>当前输入</p>');
});

test('delete cancellation is side-effect free, confirmation protects the current draft, and restored editing requires reread', async () => {
	const { view, draft, router } = await open('/templates', (draft) => {
		draft.openTemplate(document());
		draft.update('template', '<p>保留到确认替换的新输入</p>');
	});
	await row().get('[data-action="delete"]').trigger('click');
	await view.get('[data-dialog-cancel]').trigger('click');
	await settle();
	expect(
		fetchMock.mock.calls.some(([, options]) => {
			return options?.method === 'DELETE';
		}),
	).toBe(false);
	await row().get('[data-action="delete"]').trigger('click');
	await view.get('[data-action="confirm-delete"]').trigger('click');
	await settle();
	expect(view.find(`[data-template-id="${firstId}"]`).exists()).toBe(false);
	expect(draft.template.deleted).toBe(true);
	expect(draft.template.conflicted).toBe(true);
	expect(draft.drafts.template).toBe('<p>保留到确认替换的新输入</p>');
	await view.get('[data-action="view-deleted"]').trigger('click');
	await settle();
	expect(router.currentRoute.value.query.deleted).toBe('true');
	expect(row().text()).toContain('删除于');
	expect(row().find('[data-action="open"]').exists()).toBe(false);
	expect(row().find('[data-action="rename"]').exists()).toBe(false);
	await row().get('[data-action="select-preview"]').trigger('click');
	await settle();
	expect(view.getComponent(PhonePreview).props('footer')).toContain('已删除模板');
	await row().get('[data-action="restore"]').trigger('click');
	await settle();
	expect(router.currentRoute.value.query.deleted).toBeUndefined();
	expect(draft.template.document?.revision).toBe(1);
	expect(draft.template.restored).toBe(true);
	expect(draft.template.conflicted).toBe(true);
	await row().get('[data-action="open"]').trigger('click');
	expect(view.find('[role="dialog"]').exists()).toBe(true);
	await view.get('[data-dialog-cancel]').trigger('click');
	await row().get('[data-action="open"]').trigger('click');
	await view.get('[data-action="confirm-open"]').trigger('click');
	await settle();
	expect(router.currentRoute.value.path).toBe('/editor');
	expect(draft.template.document?.revision).toBe(3);
	expect(draft.template.conflicted).toBe(false);
	expect(draft.templateDirty()).toBe(false);
});

test('opening the same revision retains unsaved changes without rereading and opening a different template confirms replacement', async () => {
	const { view, draft, router } = await open('/templates', (draft) => {
		draft.openTemplate(document());
		draft.update('template', '<p>未保存正文</p>');
	});
	fetchMock.mockClear();
	await row().get('[data-action="open"]').trigger('click');
	await settle();
	expect(router.currentRoute.value.query.id).toBe(firstId);
	expect(draft.drafts.template).toBe('<p>未保存正文</p>');
	expect(fetchMock).not.toHaveBeenCalled();
	await router.push('/templates');
	await settle();
	await row(secondId).get('[data-action="open"]').trigger('click');
	await view.get('[data-dialog-cancel]').trigger('click');
	expect(draft.template.document?.id).toBe(firstId);
	await row(secondId).get('[data-action="open"]').trigger('click');
	await view.get('[data-action="confirm-open"]').trigger('click');
	await settle();
	expect(draft.template.document?.id).toBe(secondId);
	expect(view.getComponent(RichTextEditor).props('modelValue')).toBe(document(secondId).content);
});

test('list loading, empty state, bad-file issues and retry are distinguishable', async () => {
	let finish!: (value: ReturnType<typeof response>) => void;
	fetchMock.mockImplementation(async () => {
		return new Promise((resolve) => {
			finish = resolve;
		});
	});
	const { view } = await open();
	expect(view.find('[data-state="loading"]').exists()).toBe(true);
	finish(response({ templates: [], issues: [] }));
	await settle();
	expect(view.get('[data-state="empty"]').text()).toContain('还没有保存的模板');
	fetchMock.mockImplementation(async () => {
		return failure('STORAGE_ERROR');
	});
	await view.get('[data-action="refresh-list"]').trigger('click');
	await settle();
	expect(view.find('[data-state="error"]').exists()).toBe(true);
	fetchMock.mockImplementation(async () => {
		return response({
			templates: [templateMetadata(document())],
			issues: [
				{ id: secondId, code: 'INVALID_DOCUMENT', message: '模板文件损坏，原文件保留。' },
			],
		});
	});
	await view.get('[data-state="error"] button').trigger('click');
	await settle();
	expect(row().text()).toContain('第一份模板');
	expect(view.get('[aria-label="无法读取的模板"]').text()).toContain('文件损坏');
});

test('a deleted-scope transition aborts a pending normal preview and ignores its late response', async () => {
	const removed = { ...document(secondId), deletedAt: date, revision: 2 };
	documents = [document(), removed];
	const { view, router } = await open();
	let finish!: (value: ReturnType<typeof response>) => void;
	let signal: AbortSignal | null | undefined;
	const normal = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		if (url === `/api/templates/${firstId}`) {
			signal = options?.signal;
			return new Promise((resolve) => {
				finish = resolve;
			});
		}
		return normal(url, options);
	});
	await row().get('[data-action="select-preview"]').trigger('click');
	await settle();
	await router.push('/templates?deleted=true');
	await settle();
	expect(signal?.aborted).toBe(true);
	finish(response(document()));
	await settle();
	expect(view.findComponent(PhonePreview).exists()).toBe(false);
	expect(view.find(`[data-template-id="${firstId}"]`).exists()).toBe(false);
	expect(row(secondId).text()).toContain('删除于');
});

test('input arriving during an open prevents the fetched document from replacing it', async () => {
	const { view, draft, router } = await open();
	let finish!: (value: ReturnType<typeof response>) => void;
	const normal = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return url === `/api/templates/${firstId}`
			? new Promise((resolve) => {
					finish = resolve;
				})
			: normal(url, options);
	});
	await row().get('[data-action="open"]').trigger('click');
	await settle();
	draft.update('template', '<p>读取期间的新输入</p>');
	finish(response(document()));
	await settle();
	expect(router.currentRoute.value.path).toBe('/templates');
	expect(draft.drafts.template).toBe('<p>读取期间的新输入</p>');
	expect(view.text()).toContain('读取期间模板有新输入');
});

test('mutation conflicts retain the selected template baseline and require server reread', async () => {
	const { view, draft } = await open('/templates', (draft) => {
		draft.openTemplate(document());
		draft.update('template', '<p>保留输入</p>');
	});
	const baseline = draft.template.baseline;
	const normal = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return options?.method === 'PATCH' ? failure('TEMPLATE_CONFLICT') : normal(url, options);
	});
	await row().get('[data-action="rename"]').trigger('click');
	await view.get('[name="template-rename-name"]').setValue('新名字');
	await view.get('.article-rename').trigger('submit');
	await settle();
	expect(draft.template.conflicted).toBe(true);
	expect(draft.template.baseline).toBe(baseline);
	expect(draft.drafts.template).toBe('<p>保留输入</p>');
	expect(view.get('#template-rename-error').text()).toContain('刷新');
});

test('a late deletion response still protects the matching cached template after leaving the library', async () => {
	const { view, router, draft } = await open('/templates', (draft) => {
		return draft.openTemplate(document());
	});
	let finish!: (value: ReturnType<typeof response>) => void;
	const normal = fetchMock.getMockImplementation()!;
	fetchMock.mockImplementation(async (url, options) => {
		return options?.method === 'DELETE'
			? new Promise((resolve) => {
					finish = resolve;
				})
			: normal(url, options);
	});
	await row().get('[data-action="delete"]').trigger('click');
	await view.get('[data-action="confirm-delete"]').trigger('click');
	await settle();
	await router.push('/');
	await settle();
	finish(response(templateMetadata({ ...document(), revision: 2, deletedAt: date })));
	await settle();
	expect(router.currentRoute.value.path).toBe('/');
	expect(draft.template.deleted).toBe(true);
	expect(view.find('[role="dialog"]').exists()).toBe(false);
});

test('template request helpers reject wrong IDs, revisions and deletion states before changing editor metadata', async () => {
	fetchMock.mockImplementation(async (url) => {
		return url === '/api/csrf-token'
			? response({ token: 'token' })
			: response(templateMetadata({ ...document(), id: secondId, revision: 2 }));
	});
	await expect(renameTemplate(templateMetadata(document()), '新名字')).rejects.toThrow(
		'无法确认',
	);
	fetchMock.mockImplementation(async (url) => {
		return url === '/api/csrf-token'
			? response({ token: 'token' })
			: response(templateMetadata({ ...document(), revision: 2 }));
	});
	await expect(changeTemplateDeletion(templateMetadata(document()), true)).rejects.toThrow(
		'无法确认',
	);
	fetchMock.mockImplementation(async (url) => {
		return url === '/api/csrf-token' ? response({ token: 'token' }) : response(document());
	});
	await expect(duplicateTemplate(templateMetadata(document()))).rejects.toThrow('无法确认');
});

test('late rename, delete or save replies cannot roll back a newer observed restoration', async () => {
	const { draft } = await open('/templates', (draft) => {
		return draft.openTemplate(document());
	});
	const baseline = draft.template.baseline;
	const generation = draft.template.generation;
	draft.markTemplateDeleted(templateMetadata({ ...document(), revision: 2, deletedAt: date }));
	draft.markTemplateRestored(templateMetadata({ ...document(), revision: 3 }));
	draft.markTemplateDeleted(templateMetadata({ ...document(), revision: 2, deletedAt: date }));
	draft.acceptTemplateRename(
		templateMetadata({ ...document(), revision: 2, name: '迟到的旧名称' }),
		1,
	);
	expect(draft.template.restored).toBe(true);
	expect(draft.template.deleted).toBe(false);
	expect(draft.template.knownRevision).toBe(3);
	expect(draft.titles.template).toBe('第一份模板');
	expect(
		draft.acceptTemplateSave(
			{ ...document(), revision: 2 },
			{ ...draft.templateSnapshot() },
			generation,
		),
	).toBe(false);
	expect(draft.template.baseline).toBe(baseline);
	expect(draft.template.document?.revision).toBe(1);
	expect(draft.template.conflicted).toBe(true);
});
