import {
	afterAll,
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createMemoryHistory } from 'vue-router';
import { useImageStore } from '../src/store/image.store';
import { randomId } from '../src/lib/random-id';
import { fetchMock, healthyResponse } from './setup';

jest.mock('../src/component/editor/rich-text-editor', () => {
	const { richTextEditorMock } = jest.requireActual<
		typeof import('./helpers/rich-text-editor-mock')
	>('./helpers/rich-text-editor-mock');
	return { __esModule: true, default: richTextEditorMock };
});
const v4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const cryptoObject = globalThis.crypto;
const originalRandomUuid = Object.getOwnPropertyDescriptor(cryptoObject, 'randomUUID');
const originalGetRandomValues = Object.getOwnPropertyDescriptor(cryptoObject, 'getRandomValues');
let wrapper: VueWrapper | undefined;

function withoutRandomUuid() {
	Object.defineProperty(cryptoObject, 'randomUUID', {
		configurable: true,
		writable: true,
		value: undefined,
	});
}
beforeEach(() => {
	fetchMock.mockResolvedValue(healthyResponse());
	jest.spyOn(window, 'scrollTo').mockImplementation(() => {
	});
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:http://localhost/task';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
});
afterEach(async () => {
	wrapper?.unmount();
	wrapper = undefined;
	await flushPromises();
	if (originalRandomUuid) {
		Object.defineProperty(cryptoObject, 'randomUUID', originalRandomUuid);
	} else {
		Reflect.deleteProperty(cryptoObject, 'randomUUID');
	}
	if (originalGetRandomValues) {
		Object.defineProperty(cryptoObject, 'getRandomValues', originalGetRandomValues);
	}
});
afterAll(() => {
	wrapper?.unmount();
});

test('ids keep the version 4 shape with or without the native randomUUID', () => {
	expect(randomId()).toMatch(v4);
	withoutRandomUuid();
	expect(randomId()).toMatch(v4);
	expect(randomId()).not.toBe(randomId());
	Object.defineProperty(cryptoObject, 'getRandomValues', {
		configurable: true,
		writable: true,
		value: undefined,
	});
	expect(randomId()).toMatch(v4);
});

test('the app still starts at the home page and creates image tasks without crypto.randomUUID', async () => {
	withoutRandomUuid();
	const { createAppRouter } = await import('../src/router');
	const App = (await import('../src/app')).default;
	const router = createAppRouter(createMemoryHistory());
	await router.push('/');
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [createPinia(), router] } });
	await flushPromises();
	expect(wrapper.text()).toContain('本地服务已连接');
	const task = useImageStore().add('article', new Blob(['png']), '图片.png');
	expect(task.id).toMatch(v4);
	expect(task.src).toContain('blob:');
});

test('the editor route opens without crypto.randomUUID and keeps the manual copy entry', async () => {
	withoutRandomUuid();
	const { createAppRouter } = await import('../src/router');
	const App = (await import('../src/app')).default;
	const router = createAppRouter(createMemoryHistory());
	await router.push('/editor?kind=article');
	await router.isReady();
	wrapper = mount(App, { global: { plugins: [createPinia(), router] } });
	await flushPromises();
	expect(wrapper.text()).toContain('保存文章');
	expect(wrapper.text()).toContain('写文章');
});
