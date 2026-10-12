import { afterAll, beforeEach, jest } from '@jest/globals';
import { IDBFactory } from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';

Object.defineProperty(globalThis, 'structuredClone', {
	configurable: true,
	value: (value: unknown) => {
		return deserialize(serialize(value));
	},
});

type MockFetch = (...args: Parameters<typeof fetch>) => Promise<Pick<Response, 'ok' | 'json'>>;
export const fetchMock = jest.fn<MockFetch>();
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

beforeEach(() => {
	jest.spyOn(window, 'confirm').mockReturnValue(true);
	Object.defineProperty(globalThis, 'indexedDB', {
		configurable: true,
		writable: true,
		value: new IDBFactory(),
	});
	fetchMock.mockReset();
	Object.defineProperty(globalThis, 'fetch', {
		configurable: true,
		writable: true,
		value: fetchMock,
	});
});

afterAll(() => {
	if (originalFetch) {
		Object.defineProperty(globalThis, 'fetch', originalFetch);
	} else {
		Reflect.deleteProperty(globalThis, 'fetch');
	}
});

export function healthyResponse() {
	return {
		ok: true,
		json: async () => {
			return {
				success: true,
				data: {
					service: 'wechat-article-frame',
					status: 'ok',
					checkedAt: '2026-10-08T12:00:00.000Z',
				},
			};
		},
	};
}
