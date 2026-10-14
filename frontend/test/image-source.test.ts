import {
	afterEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { flushPromises } from '@vue/test-utils';
import { dataImageBlob, readImageSource } from '../src/component/editor/image-source';
import { imageLimits } from '../../backend/app/lib/image-policy';
import { fetchMock } from './setup';

const encoded =
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jXioAAAAASUVORK5CYII=';
const bytes = Uint8Array.from(atob(encoded), (character) => {
	return character.charCodeAt(0);
});
function response(chunks: Uint8Array[] = [bytes], declaredSize: string | null = null) {
	let index = 0;
	const reader = {
		read: jest.fn(async () => {
			const value = chunks[index++];
			return value ? { done: false, value } : { done: true, value: undefined };
		}),
		cancel: jest.fn(async () => {
		}),
		releaseLock: jest.fn(),
	};
	const body = {
		getReader: () => {
			return reader;
		},
		cancel: jest.fn(async () => {
		}),
	};
	return {
		ok: true,
		type: 'basic',
		json: async () => {
			return {};
		},
		headers: {
			get: () => {
				return declaredSize;
			},
		},
		body,
		reader,
	};
}
afterEach(() => {
	jest.useRealTimers();
});

test('a supported data image synchronously becomes bounded immutable bytes without making a network request', async () => {
	const source = `data:image/png;base64,${encoded}`;
	const blob = dataImageBlob(source);
	expect(blob.type).toBe('image/png');
	expect(blob.size).toBe(bytes.length);
	expect((await readImageSource(source)).size).toBe(bytes.length);
	expect(fetchMock).not.toHaveBeenCalled();
});

test('malformed image headers retain an actionable message rather than leaking a decoder exception', () => {
	expect(() => {
		return dataImageBlob(
			`data:image/jpeg;base64,${btoa(String.fromCharCode(255, 216, 255, 255, 255, 255, 255, 255))}`,
		);
	}).toThrow('图片格式不完整');
});

test.each([
	['data:image/svg+xml;base64,PHN2Zz4=', '格式不受支持'],
	['data:image/png;base64,AAA', '编码不完整'],
	['data:image/png;base64,AA=A', '编码不完整'],
	['data:image/jpeg;base64,' + encoded, '格式与声明不一致'],
	['data:image/png;base64,PGh0bWw+', '支持 JPEG'],
])('malformed or unsupported data source is rejected: %s', (source, message) => {
	expect(() => {
		return dataImageBlob(source);
	}).toThrow(message);
});

test('data allocation is bounded before base64 decoding', () => {
	expect(() => {
		return dataImageBlob(
			`data:image/png;base64,${'A'.repeat(Math.ceil(imageLimits.inputBytes / 3) * 4 + 129)}`,
		);
	}).toThrow('超过 20 MiB');
});

test.each(['https://example.com/readable.png', 'blob:http://localhost/clipboard-image'])(
	'reads a stream from %s using CORS and no credentials, then checks the real image header',
	async (source) => {
		const result = response([bytes.slice(0, 24), bytes.slice(24)]);
		fetchMock.mockResolvedValue(result);
		const blob = await readImageSource(source);
		expect(blob.type).toBe('image/png');
		expect(blob.size).toBe(bytes.length);
		expect(fetchMock).toHaveBeenCalledWith(
			source,
			expect.objectContaining({
				mode: 'cors',
				credentials: 'omit',
				signal: expect.any(AbortSignal),
			}),
		);
		expect(result.reader.releaseLock).toHaveBeenCalledTimes(1);
	},
);

test('a lying or absent Content-Length cannot bypass the accumulated stream limit', async () => {
	const result = response([new Uint8Array(imageLimits.inputBytes), new Uint8Array(1)], '1');
	fetchMock.mockResolvedValue(result);
	await expect(readImageSource('https://example.com/oversize.png')).rejects.toThrow(
		'超过 20 MiB',
	);
	expect(result.reader.cancel).toHaveBeenCalledTimes(1);
	expect(result.reader.releaseLock).toHaveBeenCalledTimes(1);
});

test('known oversized content is rejected before reading the response stream', async () => {
	const result = response([], String(imageLimits.inputBytes + 1));
	fetchMock.mockResolvedValue(result);
	await expect(readImageSource('https://example.com/oversize.png')).rejects.toThrow(
		'超过 20 MiB',
	);
	expect(result.body.cancel).toHaveBeenCalledTimes(1);
	expect(result.reader.read).not.toHaveBeenCalled();
});

test('unreadable external content has an actionable local-file fallback and never uses a server proxy', async () => {
	fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
	await expect(readImageSource('https://example.com/private.png')).rejects.toThrow(
		'跨域或网络限制',
	);
	expect(fetchMock).toHaveBeenCalledTimes(1);
	expect(fetchMock.mock.calls[0]![0]).toBe('https://example.com/private.png');
});

test('HTML content masquerading as an image is rejected by its bytes', async () => {
	fetchMock.mockResolvedValue(response([new Uint8Array([60, 104, 116, 109, 108, 62])]));
	await expect(readImageSource('https://example.com/fake.png')).rejects.toThrow('支持 JPEG');
});

test.each([
	'file:///private/image.png',
	'/images/local.png',
	'https://user:password@example.com/image.png',
])('unsupported source %s never makes a request', async (source) => {
	await expect(readImageSource(source)).rejects.toThrow('图片地址');
	expect(fetchMock).not.toHaveBeenCalled();
});

test('the source timeout aborts even a fetch promise that does not settle on its own', async () => {
	jest.useFakeTimers();
	fetchMock.mockReturnValue(new Promise(() => {
	}));
	const reading = readImageSource('https://example.com/stalled.png');
	const rejected = expect(reading).rejects.toThrow('读取超时');
	await jest.advanceTimersByTimeAsync(15000);
	await rejected;
	expect(fetchMock.mock.calls[0]![1]?.signal?.aborted).toBe(true);
});

test('switch cancellation stops an active stream reader and prevents a read result', async () => {
	const result = response();
	result.reader.read.mockImplementation(() => {
		return new Promise(() => {
		});
	});
	fetchMock.mockResolvedValue(result);
	const controller = new AbortController();
	const reading = readImageSource('https://example.com/stalled.png', controller.signal);
	const rejected = expect(reading).rejects.toThrow('读取已取消');
	await flushPromises();
	controller.abort();
	await rejected;
	expect(result.reader.cancel).toHaveBeenCalledTimes(1);
});

test('an already cancelled source is never fetched', async () => {
	const controller = new AbortController();
	controller.abort();
	await expect(
		readImageSource('https://example.com/never-read.png', controller.signal),
	).rejects.toThrow('读取已取消');
	expect(fetchMock).not.toHaveBeenCalled();
});
