import {
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import { useImageStore, referencedImages } from '../src/store/image.store';
import { compressImage } from '../src/component/editor/image-compression';
import { uploadImage } from '../src/request/image';
import { imageUrl, type ImageResource } from '../../backend/app/lib/image-resource';

jest.mock('../src/component/editor/image-compression');
jest.mock('../src/request/image');
const firstId = '00000000-0000-4000-8000-000000000601';
const secondId = '00000000-0000-4000-8000-000000000602';
function resource(id = firstId): ImageResource {
	return {
		formatVersion: 1,
		type: 'image',
		id,
		path: `images/${id}.png`,
		mime: 'image/png',
		size: 64,
		width: 32,
		height: 24,
		frames: 1,
		createdAt: '2026-10-13T00:00:00.000Z',
	};
}
function uploaded(id = firstId) {
	return { resource: resource(id), url: imageUrl(id) };
}
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
beforeEach(() => {
	setActivePinia(createPinia());
	let count = 0;
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return `blob:test-${++count}`;
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.mocked(compressImage)
		.mockReset()
		.mockImplementation(async (blob) => {
			return { blob, note: '保留原图' };
		});
	jest.mocked(uploadImage).mockReset().mockResolvedValue(uploaded());
});

test('concurrent upload and save wait share one request and only normalize the matching image', async () => {
	const images = useImageStore();
	const blob = new Blob(['original bytes'], { type: 'image/png' });
	const task = images.add('article', blob, '透明图.png', true);
	const request = deferred<ReturnType<typeof uploaded>>();
	jest.mocked(uploadImage).mockReturnValueOnce(request.promise);
	let html = `<p>正文<img src="${task.src}" style="width: 50%"><img src="https://example.com/remote.png"></p>`;
	const processing = images.process('article', task);
	let saved = false;
	const waiting = images
		.wait('article', () => {
			return html;
		})
		.then(() => {
			saved = true;
		});
	await flushPromises();
	expect(saved).toBe(false);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(compressImage).toHaveBeenCalledWith(blob, true);
	expect(task.status).toBe('uploading');
	request.resolve(uploaded());
	await Promise.all([processing, waiting]);
	html = images.normalize('article', html);
	expect(html).toContain(`src="${imageUrl(firstId)}" style="width: 50%"`);
	expect(html).toContain('https://example.com/remote.png');
	expect(images.validate('article', html)).toEqual([resource()]);
	expect(images.pending('article', html)).toEqual([]);
	expect(saved).toBe(true);
});

test('failed upload retains local bytes and body for recovery, and explicit retry can succeed', async () => {
	const images = useImageStore();
	const blob = new Blob(['retryable bytes'], { type: 'image/png' });
	const task = images.add('article', blob, '本地.png');
	const html = `<p>不可丢失的正文<img src="${task.src}"></p>`;
	jest.mocked(uploadImage).mockRejectedValueOnce(new Error('网络断开'));
	await expect(
		images.wait('article', () => {
			return html;
		}),
	).rejects.toThrow('正文和本地文件仍保留');
	expect(task.status).toBe('failed');
	expect(task.note).toBe('网络断开');
	expect(images.normalize('article', html)).toBe(html);
	expect(images.pending('article', html)[0]?.blob).toBe(blob);
	expect(images.article.resources).toEqual([]);
	await expect(images.process('article', task)).resolves.toBe(imageUrl(firstId));
	expect(uploadImage).toHaveBeenCalledTimes(2);
	expect(task.status).toBe('success');
	expect(images.validate('article', images.normalize('article', html))).toEqual([resource()]);
});

test('waiting also uploads an image inserted while another upload is pending', async () => {
	const images = useImageStore();
	const first = images.add('article', new Blob(['first']), '一.png');
	const request = deferred<ReturnType<typeof uploaded>>();
	jest.mocked(uploadImage)
		.mockReturnValueOnce(request.promise)
		.mockResolvedValueOnce(uploaded(secondId));
	let html = `<p><img src="${first.src}"></p>`;
	const waiting = images.wait('article', () => {
		return html;
	});
	await flushPromises();
	const second = images.add('article', new Blob(['second']), '二.png');
	html = `<p><img src="${first.src}"><img src="${second.src}"></p>`;
	request.resolve(uploaded());
	await waiting;
	expect(uploadImage).toHaveBeenCalledTimes(2);
	expect(images.validate('article', images.normalize('article', html))).toEqual([
		resource(),
		resource(secondId),
	]);
});

test('a removed image does not block save or get reinserted after its upload fails', async () => {
	const images = useImageStore();
	const task = images.add('article', new Blob(['removed']), '删除.png');
	const request = deferred<ReturnType<typeof uploaded>>();
	jest.mocked(uploadImage).mockReturnValueOnce(request.promise);
	let html = `<p>保留文字<img src="${task.src}"></p>`;
	const waiting = images.wait('article', () => {
		return html;
	});
	await flushPromises();
	html = '<p>保留文字</p>';
	request.reject(new Error('断线'));
	await expect(waiting).resolves.toBeUndefined();
	expect(images.normalize('article', html)).toBe(html);
	expect(images.validate('article', html)).toEqual([]);
});

test('switching documents revokes previews and rejects late upload without contaminating new resources', async () => {
	const images = useImageStore();
	images.reset('article', 'first');
	const task = images.add('article', new Blob(['old']), '旧图.png');
	const request = deferred<ReturnType<typeof uploaded>>();
	jest.mocked(uploadImage).mockReturnValueOnce(request.promise);
	const processing = images.process('article', task);
	const rejected = expect(processing).rejects.toThrow('编辑文档已切换');
	await flushPromises();
	images.reset('article', 'second', [resource(secondId)]);
	request.resolve(uploaded());
	await rejected;
	expect(URL.revokeObjectURL).toHaveBeenCalledWith(task.src);
	expect(images.article.scope).toBe('second');
	expect(images.article.resources).toEqual([resource(secondId)]);
	expect(images.article.tasks).toEqual([]);
});

test('save wait rejects a document switch even when the newly opened body has no pending images', async () => {
	const images = useImageStore();
	const task = images.add('article', new Blob(['old']), '旧图.png');
	const request = deferred<ReturnType<typeof uploaded>>();
	jest.mocked(uploadImage).mockReturnValueOnce(request.promise);
	let html = `<img src="${task.src}">`;
	const waiting = images.wait('article', () => {
		return html;
	});
	const rejected = expect(waiting).rejects.toThrow('保存已取消');
	await flushPromises();
	images.reset('article', 'new');
	html = '<p>另一篇文章</p>';
	request.resolve(uploaded());
	await rejected;
	expect(images.article.resources).toEqual([]);
});

test('resource manifests only include referenced immutable IDs and reject untracked temporary or local sources', () => {
	const images = useImageStore();
	images.reset('article', 'saved', [resource(), resource(secondId)]);
	const html = `<img src="${imageUrl(firstId)}"><img src="${imageUrl(firstId)}"><img src="https://example.com/external.png">`;
	expect(referencedImages(html, images.article.resources)).toEqual([resource()]);
	expect(images.validate('article', html)).toEqual([resource()]);
	for (const source of [
		'blob:lost',
		'data:image/png;base64,AAAA',
		'file:///private/photo.png',
		'/api/images/../secret',
		'/images/local.png',
	]) {
		expect(() => {
			return images.validate('article', `<img src="${source}">`);
		}).toThrow('尚未上传');
	}
	expect(() => {
		return images.validate(
			'article',
			`<img src="/api/images/00000000-0000-4000-8000-000000000699">`,
		);
	}).toThrow('资源清单不一致');
});

test('recovery reconstructs preview URLs from retained bytes, keeps stable references and visibly replaces missing bytes', () => {
	const images = useImageStore();
	const blob = new Blob(['recoverable image bytes'], { type: 'image/png' });
	const pending = {
		id: secondId,
		src: 'blob:closed-tab',
		blob,
		name: '恢复.png',
		lossless: true,
	};
	const restored = images.recover(
		'article',
		`<p>正文<img src="${imageUrl(firstId)}"><img src="blob:closed-tab"><img src="blob:missing"><img src="https://example.com/external.png"></p>`,
		[resource()],
		[pending],
	);
	expect(restored.missing).toBe(true);
	expect(restored.html).toContain(imageUrl(firstId));
	expect(restored.html).toContain('https://example.com/external.png');
	expect(restored.html).not.toContain('blob:closed-tab');
	expect(restored.html).toContain('[图片未恢复，请重新选择本地文件]');
	const task = images.article.tasks[0]!;
	expect(task.blob).toBe(blob);
	expect(task.status).toBe('failed');
	expect(task.lossless).toBe(true);
	expect(task.note).toContain('请重试上传');
	expect(restored.html).toContain(task.src);
	expect(images.article.resources).toEqual([resource()]);
});

test('a failed image removed during save cannot prevent a newly inserted image from finishing', async () => {
	const images = useImageStore();
	const first = images.add('article', new Blob(['old']), '删除.png');
	const request = deferred<ReturnType<typeof uploaded>>();
	jest.mocked(uploadImage)
		.mockReturnValueOnce(request.promise)
		.mockResolvedValueOnce(uploaded(secondId));
	let html = `<p><img src="${first.src}"></p>`;
	const waiting = images.wait('article', () => {
		return html;
	});
	const completed = expect(waiting).resolves.toBeUndefined();
	await flushPromises();
	const second = images.add('article', new Blob(['new']), '新图.png');
	html = `<p>新正文<img src="${second.src}"></p>`;
	request.reject(new Error('已删除图片的请求失败'));
	await completed;
	expect(uploadImage).toHaveBeenCalledTimes(2);
	expect(images.validate('article', images.normalize('article', html))).toEqual([
		resource(secondId),
	]);
});
