import { afterAll, beforeEach, jest } from '@jest/globals';
import { IDBFactory } from 'fake-indexeddb';
import { serialize, deserialize } from 'node:v8';

Object.defineProperty(globalThis, 'structuredClone', {
	configurable: true,
	value: (value: unknown) => {
		// jsdom has no structuredClone; v8 alone silently turns Blob/File into {}.
		// Clone immutable bytes with the platform Blob API, including nested records.
		const seen = new Map<object, unknown>();
		function clone(item: unknown): unknown {
			if (!item || typeof item !== 'object') {
				return deserialize(serialize(item));
			}
			if (seen.has(item)) {
				return seen.get(item);
			}
			if (item instanceof File) {
				const copied = new File([item], item.name, {
					type: item.type,
					lastModified: item.lastModified,
				});
				seen.set(item, copied);
				return copied;
			}
			if (item instanceof Blob) {
				const copied = item.slice(0, item.size, item.type);
				seen.set(item, copied);
				return copied;
			}
			if (item instanceof Map) {
				const copied = new Map();
				seen.set(item, copied);
				for (const [key, entry] of item) {
					copied.set(clone(key), clone(entry));
				}
				return copied;
			}
			if (item instanceof Set) {
				const copied = new Set();
				seen.set(item, copied);
				for (const entry of item) {
					copied.add(clone(entry));
				}
				return copied;
			}
			if (Array.isArray(item) || Object.getPrototypeOf(item) === Object.prototype) {
				const copied: Record<string, unknown> | unknown[] = Array.isArray(item) ? [] : {};
				seen.set(item, copied);
				for (const [key, entry] of Object.entries(item)) {
					Object.defineProperty(copied, key, {
						value: clone(entry),
						enumerable: true,
						configurable: true,
						writable: true,
					});
				}
				return copied;
			}
			const copied = deserialize(serialize(item));
			seen.set(item, copied);
			return copied;
		}
		return clone(value);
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
