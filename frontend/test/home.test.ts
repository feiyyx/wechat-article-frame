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
