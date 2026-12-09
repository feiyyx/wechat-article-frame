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
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});

let wrapper: VueWrapper | undefined;
beforeEach(() => {
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	fetchMock.mockImplementation(async (url) => {
		if (String(url).startsWith('/api/drafts')) {
			return {
				ok: true,
				json: async () => {
					return { success: true, data: { drafts: [], issues: [] } };
				},
			};
		}
		if (String(url).startsWith('/api/articles')) {
			return {
				ok: true,
				json: async () => {
					return { success: true, data: { articles: [], issues: [] } };
				},
			};
		}
		return healthyResponse();
	});
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	await flushPromises();
});

async function openApp(path = '/') {
	const router = createAppRouter(createMemoryHistory());
	await router.push(path);
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [createPinia(), router] } });
	await flushPromises();
	return { app: wrapper, router };
}

test('all navigation entries open their page and highlight the current route', async () => {
	const { app, router } = await openApp();
	for (const [name, title] of [
		['articles', '文章列表'],
		['editor', '写文章'],
		['drafts', '草稿列表'],
		['templates', '模板列表'],
		['home', '我的创作空间'],
	]) {
		await app.get(`[data-nav="${name}"]`).trigger('click');
		await flushPromises();
		expect(router.currentRoute.value.name).toBe(name);
		expect(app.get('h1').text()).toBe(title);
		expect(app.findAll('.navigation-link.is-active')).toHaveLength(1);
		expect(app.get(`[data-nav="${name}"]`).attributes('aria-current')).toBe('page');
	}
});

test('home quick links navigate and history restores the workspace name', async () => {
	const { app, router } = await openApp();
	await app.get('#workspace-name').setValue('保留的创作空间');
	await app.get('.feature-card[href="/articles"] h3').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.path).toBe('/articles');
	router.back();
	await flushPromises();
	expect(app.get('h1').text()).toBe('保留的创作空间');
	router.forward();
	await flushPromises();
	expect(app.get('h1').text()).toBe('文章列表');
});

test('template editor and readonly preview can be opened directly', async () => {
	const { app, router } = await openApp('/editor?kind=template');
	expect(app.get('h1').text()).toBe('编辑模板');
	expect(document.title).toBe('编辑模板 · 文章工作台');
	expect(app.get('[data-action="save"]').attributes('disabled')).toBeUndefined();
	expect(app.get('[data-action="save"]').text()).toBe('保存模板');
	await router.push('/preview?kind=template');
	await flushPromises();
	expect(app.get('h1').text()).toBe('模板预览');
	expect(app.findAll('input, textarea, [contenteditable="true"]')).toHaveLength(0);
	expect(app.get('iframe').attributes('width')).toBe('390');
	expect(app.get('iframe').attributes('height')).toBe('844');
	expect(app.get('iframe').attributes('sandbox')).toBe('allow-same-origin');
});

test('unknown route has no active menu and can return home', async () => {
	const { app } = await openApp('/missing/nested');
	expect(app.get('h1').text()).toBe('这个页面还不存在');
	expect(app.findAll('.navigation-link.is-active')).toHaveLength(0);
	await app.get('.empty-page a').trigger('click');
	await flushPromises();
	expect(app.get('h1').text()).toBe('我的创作空间');
});

test('drafts replace the preview tab and the home entry opens the server draft list', async () => {
	const { app, router } = await openApp();
	expect(app.find('[data-nav="preview"]').exists()).toBe(false);
	expect(app.get('[data-nav="drafts"]').attributes('href')).toBe('/drafts');
	expect(
		app.findAll('.feature-card').map((card) => {
			return card.attributes('href');
		}),
	).toEqual(['/articles', '/editor', '/drafts', '/templates']);
	await app.get('.feature-card[href="/drafts"] h3').trigger('click');
	await flushPromises();
	expect(router.currentRoute.value.path).toBe('/drafts');
	expect(app.get('h1').text()).toBe('草稿列表');
	expect(document.title).toBe('草稿列表 · 文章工作台');
	expect(app.get('[data-state="empty"]').text()).toContain('还没有服务器草稿');
	expect(app.get('[data-state="empty"]').text()).toContain('保存草稿');
	expect(app.get('[data-action="new-article"]').attributes('disabled')).toBeUndefined();
	await router.push('/preview');
	await flushPromises();
	expect(app.get('h1').text()).toBe('文章预览');
	expect(app.findAll('.navigation-link.is-active')).toHaveLength(0);
});
