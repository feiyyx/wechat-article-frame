import { afterAll, beforeEach, jest } from '@jest/globals';

type MockFetch = (...args: Parameters<typeof fetch>) => Promise<Pick<Response, 'ok' | 'json'>>;
export const fetchMock = jest.fn<MockFetch>();
const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

beforeEach(() => {
  fetchMock.mockReset();
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: fetchMock,
  });
});

afterAll(() => {
  if (originalFetch) Object.defineProperty(globalThis, 'fetch', originalFetch);
  else Reflect.deleteProperty(globalThis, 'fetch');
});

export function healthyResponse() {
  return {
    ok: true,
    json: async () => ({
      success: true,
      data: {
        service: 'wechat-article-frame',
        status: 'ok',
        checkedAt: '2026-10-08T12:00:00.000Z',
      },
    }),
  };
}
