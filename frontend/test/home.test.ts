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
import { createAppRouter } from '../src/router';
import HomePage from '../src/page/home/home';
import { fetchMock, healthyResponse } from './setup';

let wrapper: VueWrapper | undefined;
function openHome() {
	const router = createAppRouter(createMemoryHistory());
	void router.push('/');
	wrapper = mount(HomePage, { global: { plugins: [createPinia(), router] } });
	return wrapper;
}
beforeEach(() => {
	fetchMock.mockResolvedValue(healthyResponse());
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	await flushPromises();
	jest.useRealTimers();
});

test('changing and resetting the name updates the rendered workspace', async () => {
	const home = openHome();
	await home.get('#workspace-name').setValue('我的测试工作台');
	expect(home.get('h1').text()).toBe('我的测试工作台');
	await home.get('.name-controls button').trigger('click');
	expect(home.get('h1').text()).toBe('我的创作空间');
});

test('failed connection can recover after retry without losing the name', async () => {
	fetchMock.mockRejectedValueOnce(new Error('offline'));
	const home = openHome();
	await home.get('#workspace-name').setValue('继续创作');
	await flushPromises();
	expect(home.get('.connection-panel').text()).toContain('本地服务未连接');
	await home.get('.connection-panel button').trigger('click');
	await flushPromises();
	expect(home.get('.connection-panel').text()).toContain('本地服务已连接');
	expect(home.get('h1').text()).toBe('继续创作');
});

test('connection polling stops when the page is unmounted', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	const home = openHome();
	await flushPromises();
	expect(fetchMock).toHaveBeenCalledTimes(1);
	await jest.advanceTimersByTimeAsync(10000);
	await flushPromises();
	expect(fetchMock).toHaveBeenCalledTimes(2);
	home.unmount();
	wrapper = undefined;
	await jest.advanceTimersByTimeAsync(20000);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(jest.getTimerCount()).toBe(0);
});

test('unmounting aborts an in-flight request and clears its timeout', async () => {
	jest.useFakeTimers({ doNotFake: ['setImmediate'] });
	fetchMock.mockImplementation((_input, options) => {
		return new Promise((_resolve, reject) => {
			options?.signal?.addEventListener('abort', () => {
				return reject(new Error('aborted'));
			});
		});
	});
	const home = openHome();
	const signal = fetchMock.mock.calls[0]?.[1]?.signal;
	expect(signal?.aborted).toBe(false);
	home.unmount();
	wrapper = undefined;
	await flushPromises();
	expect(signal?.aborted).toBe(true);
	expect(jest.getTimerCount()).toBe(0);
});

test('the home note describes the template operations that already work', () => {
	const home = openHome();
	const note = home.get('.home-note').text();
	expect(note).not.toContain('陆续开放');
	expect(note).toContain('模板可新建');
});

test('W01 resumes only an explicit editor target, including drafts, without replacing unsaved edits', async () => {
	const { recentEditKey, rememberEdit } = await import('../src/store/recent-edit');
	const id = '12ab3456-abcd-4def-8abc-123456789abc';
	rememberEdit('draft', id);
	const home = openHome();
	await flushPromises();
	expect(home.get('[data-action=resume-edit]').attributes('href')).toContain('draftId=' + id);
	expect(home.get('[data-action=resume-edit]').text()).toContain('草稿');
	const { useEditorDraftStore } = await import('../src/store/editor.store');
	const editor = useEditorDraftStore();
	editor.update('article', '<p>保留文字</p>');
	jest.mocked(window.confirm).mockReturnValueOnce(false);
	await home.get('[data-action=new-article]').trigger('click');
	expect(editor.drafts.article).toContain('保留文字');
	expect(localStorage.getItem(recentEditKey)).toBe('draft:' + id);
	localStorage.removeItem(recentEditKey);
});
test('W01 disabled browser storage keeps the new document and list actions usable', () => {
	jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
		throw new Error('disabled');
	});
	const home = openHome();
	expect(home.find('[data-action=resume-edit]').exists()).toBe(false);
	expect(home.find('.home-resume a[href="/drafts"]').exists()).toBe(true);
});
