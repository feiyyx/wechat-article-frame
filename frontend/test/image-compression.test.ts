import {
	beforeEach,
	afterEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { flushPromises } from '@vue/test-utils';
import { compressImage } from '../src/component/editor/image-compression';
import { imageLimits } from '../../backend/app/lib/image-resource';

let width = 800;
let height = 600;
let imageEvent = 'load';
let encodedSize = 100;
let encoding: 'success' | 'null' | 'unsupported' | 'timeout' = 'success';
const drawImage = jest.fn();
function input(
	format: 'png' | 'jpeg' | 'webp' | 'gif',
	options: {
		width?: number;
		height?: number;
		alpha?: boolean;
		frames?: number;
		size?: number;
	} = {},
) {
	const bytes = new Uint8Array(options.size ?? 1000);
	const view = new DataView(bytes.buffer);
	const w = options.width ?? width;
	const h = options.height ?? height;
	const text = (offset: number, value: string) => {
		bytes.set(
			Array.from(value, (character) => {
				return character.charCodeAt(0);
			}),
			offset,
		);
	};
	if (format === 'png') {
		bytes.set([137, 80, 78, 71, 13, 10, 26, 10]);
		view.setUint32(8, 13);
		text(12, 'IHDR');
		view.setUint32(16, w);
		view.setUint32(20, h);
		bytes[24] = 8;
		bytes[25] = 6;
	} else if (format === 'jpeg') {
		bytes.set([255, 216, 255, 192, 0, 7, 8]);
		view.setUint16(7, h);
		view.setUint16(9, w);
	} else if (format === 'webp') {
		text(0, 'RIFF');
		view.setUint32(4, bytes.length - 8, true);
		text(8, 'WEBP');
		text(12, 'VP8X');
		view.setUint32(16, 10, true);
		bytes[20] = (options.alpha ? 16 : 0) | ((options.frames ?? 1) > 1 ? 2 : 0);
		for (let index = 0; index < 3; index++) {
			bytes[24 + index] = ((w - 1) >>> (8 * index)) & 255;
			bytes[27 + index] = ((h - 1) >>> (8 * index)) & 255;
		}
		if ((options.frames ?? 1) > 1) {
			for (let frame = 0; frame < options.frames!; frame++) {
				text(30 + frame * 8, 'ANMF');
			}
		}
	} else {
		text(0, 'GIF89a');
		view.setUint16(6, w, true);
		view.setUint16(8, h, true);
		let offset = 13;
		for (let frame = 0; frame < (options.frames ?? 1); frame++) {
			bytes.set([44, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 76, 1, 0], offset);
			offset += 15;
		}
		bytes[offset] = 59;
	}
	const blob = new Blob([bytes], { type: `image/${format}` });
	// jsdom's Blob predates arrayBuffer; retain real Blob bytes while exposing the standard API.
	Object.defineProperty(blob, 'arrayBuffer', {
		value: async () => {
			return bytes.slice().buffer;
		},
	});
	return blob;
}
beforeEach(() => {
	width = 800;
	height = 600;
	imageEvent = 'load';
	encodedSize = 100;
	encoding = 'success';
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return 'blob:decode';
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.spyOn(window, 'Image').mockImplementation(() => {
		const image = document.createElement('img');
		Object.defineProperties(image, {
			naturalWidth: { value: width },
			naturalHeight: { value: height },
			src: {
				set: () => {
					if (imageEvent) {
						queueMicrotask(() => {
							image.dispatchEvent(new Event(imageEvent));
						});
					}
				},
			},
		});
		return image;
	});
	jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
		drawImage,
	} as unknown as CanvasRenderingContext2D);
	jest.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((callback, mime) => {
		if (encoding === 'timeout') {
			return;
		}
		callback(
			encoding === 'null'
				? null
				: new Blob([new Uint8Array(encodedSize)], {
						type: encoding === 'unsupported' ? 'image/png' : mime,
					}),
		);
	});
});
afterEach(() => {
	jest.useRealTimers();
});

test.each([
	['jpeg', false, false, 'image/jpeg'],
	['webp', false, false, 'image/webp'],
	['webp', true, false, 'image/png'],
	['jpeg', false, true, 'image/png'],
	['png', false, false, 'image/png'],
] as const)(
	'%s alpha=%s lossless=%s uses %s and quality 0.82',
	async (format, alpha, lossless, mime) => {
		const result = await compressImage(input(format, { alpha }), lossless);
		expect(result.blob.type).toBe(mime);
		expect(HTMLCanvasElement.prototype.toBlob).toHaveBeenCalledWith(
			expect.any(Function),
			mime,
			0.82,
		);
		expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:decode');
	},
);

test('large images shrink by width with aspect ratio while narrow long screenshots keep readable dimensions', async () => {
	width = 3840;
	height = 2160;
	await compressImage(input('jpeg'));
	expect(drawImage).toHaveBeenLastCalledWith(expect.any(HTMLImageElement), 0, 0, 1920, 1080);
	width = 800;
	height = 12000;
	await compressImage(input('png'));
	expect(drawImage).toHaveBeenLastCalledWith(expect.any(HTMLImageElement), 0, 0, 800, 12000);
});

test('small images are never enlarged and larger re-encodings retain the compliant original bytes', async () => {
	width = 160;
	height = 120;
	encodedSize = 1200;
	const file = input('png');
	const result = await compressImage(file);
	expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLImageElement), 0, 0, 160, 120);
	expect(result.blob).toBe(file);
	expect(result.note).toContain('保留合规原图');
});

test('an over-wide original must still be resized when encoding increases bytes', async () => {
	width = 2400;
	height = 800;
	encodedSize = 1200;
	const file = input('png');
	const result = await compressImage(file);
	expect(result.blob).not.toBe(file);
	expect(drawImage).toHaveBeenCalledWith(expect.any(HTMLImageElement), 0, 0, 1920, 640);
});

test.each(['gif', 'webp'] as const)(
	'%s animation keeps every original byte and never enters Canvas',
	async (format) => {
		const file = input(format, { frames: 2 });
		const result = await compressImage(file);
		expect(result.blob).toBe(file);
		expect(result.note).toContain('保留动画');
		expect(window.Image).not.toHaveBeenCalled();
		expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
	},
);

test('oversized animation is rejected explicitly without flattening into a still image', async () => {
	await expect(
		compressImage(input('gif', { frames: 2, size: imageLimits.outputBytes + 1 })),
	).rejects.toThrow('动画工具压缩');
	expect(window.Image).not.toHaveBeenCalled();
});

test('input limits and header pixel limits are checked before creating a decoder', async () => {
	await expect(compressImage(new Blob([]))).rejects.toThrow('20 MiB');
	await expect(
		compressImage(new Blob([new Uint8Array(imageLimits.inputBytes + 1)])),
	).rejects.toThrow('20 MiB');
	await expect(compressImage(input('png', { width: 8000, height: 6000 }))).rejects.toThrow(
		'4000 万像素',
	);
	await expect(
		compressImage(input('gif', { width: 1000, height: 1000, frames: 50 })),
	).rejects.toThrow('4000 万像素');
	expect(window.Image).not.toHaveBeenCalled();
});

test.each(['null', 'unsupported'] as const)(
	'failed or unsupported encoder (%s) preserves the input and revokes temporary URL',
	async (failure) => {
		encoding = failure;
		const file = input('jpeg');
		await expect(compressImage(file)).rejects.toThrow('原文件已保留');
		expect(file.size).toBe(1000);
		expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:decode');
	},
);

test('decoder failure is actionable and releases its object URL', async () => {
	imageEvent = 'error';
	await expect(compressImage(input('png'))).rejects.toThrow('图片解码失败');
	expect(HTMLCanvasElement.prototype.toBlob).not.toHaveBeenCalled();
	expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:decode');
});

test('an oversized encoded result fails rather than returning an unpersistable upload', async () => {
	width = 2400;
	height = 800;
	encodedSize = imageLimits.outputBytes + 1;
	await expect(compressImage(input('png'))).rejects.toThrow('压缩后仍超过 10 MiB');
	expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:decode');
});

test.each(['decode', 'encode'] as const)(
	'%s timeout releases the temporary image and leaves original bytes available',
	async (stage) => {
		jest.useFakeTimers({ doNotFake: ['setImmediate', 'queueMicrotask'] });
		if (stage === 'decode') {
			imageEvent = '';
		} else {
			encoding = 'timeout';
		}
		const file = input('png');
		const operation = compressImage(file);
		const rejected = expect(operation).rejects.toThrow(
			stage === 'decode' ? '解码超时' : '压缩超时',
		);
		await flushPromises();
		await jest.advanceTimersByTimeAsync(15000);
		await rejected;
		expect(file.size).toBe(1000);
		expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:decode');
	},
);
