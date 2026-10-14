import {
	afterEach,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { defineComponent } from 'vue';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { useImageTakeover } from '../src/component/editor/image-takeover.store';
import { hasImageImports, waitImageImports } from '../src/component/editor/image-imports';
import { dataImageBlob, readImageSource } from '../src/component/editor/image-source';
import { compressImage } from '../src/component/editor/image-compression';
import { readImageResource, uploadImage } from '../src/request/image';
import { useImageStore, type ImageKind } from '../src/store/image.store';
import { imageUrl, type ImageResource } from '../../backend/app/lib/image-policy';

jest.mock('../src/component/editor/image-source');
jest.mock('../src/component/editor/image-compression');
jest.mock('../src/request/image');

let wrapper: VueWrapper | undefined;
let uploadCount = 0;
const firstId = '00000000-0000-4000-8000-000000000701';
const dataSource = 'data:image/png;base64,AAAA';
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
function deferred<T>() {
	let resolve!: (value: T) => void;
	let reject!: (reason: Error) => void;
	const promise = new Promise<T>((yes, no) => {
		resolve = yes;
		reject = no;
	});
	return { promise, resolve, reject };
}
function harness(initial = '') {
	const pinia = createPinia();
	setActivePinia(pinia);
	const images = useImageStore(pinia);
	const body = document.createElement('div');
	body.innerHTML = initial;
	const publish = jest.fn();
	let kind: ImageKind = 'article';
	let controls!: ReturnType<typeof useImageTakeover>;
	wrapper = mount(
		defineComponent({
			setup() {
				controls = useImageTakeover(
					() => {
						return kind;
					},
					() => {
						return body;
					},
					publish,
					() => {
						return true;
					},
				);
				return () => {
					return null;
				};
			},
		}),
		{ global: { plugins: [pinia] } },
	);
	function paste(html: string, files: File[] = []) {
		const prepared = controls.preparePaste(html, files);
		body.insertAdjacentHTML('beforeend', prepared);
		controls.scan();
		return prepared;
	}
	return {
		images,
		body,
		publish,
		controls,
		paste,
		setKind(value: ImageKind) {
			kind = value;
		},
	};
}
beforeEach(() => {
	let objectCount = 0;
	uploadCount = 0;
	Object.defineProperty(URL, 'createObjectURL', {
		configurable: true,
		value: jest.fn(() => {
			return `blob:http://localhost/takeover-${++objectCount}`;
		}),
	});
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	jest.mocked(readImageSource)
		.mockReset()
		.mockResolvedValue(new Blob(['readable bytes'], { type: 'image/png' }));
	jest.mocked(dataImageBlob)
		.mockReset()
		.mockReturnValue(new Blob(['embedded bytes'], { type: 'image/png' }));
	jest.mocked(compressImage)
		.mockReset()
		.mockImplementation(async (blob) => {
			return { blob, note: '保留透明和文字' };
		});
	jest.mocked(uploadImage)
		.mockReset()
		.mockImplementation(async () => {
			const id = `00000000-0000-4000-8000-${String(700 + ++uploadCount).padStart(12, '0')}`;
			return { resource: resource(id), url: imageUrl(id) };
		});
	jest.mocked(readImageResource).mockReset().mockResolvedValue(resource());
});
afterEach(() => {
	wrapper?.unmount();
	wrapper = undefined;
});

test('pasted repeated HTTP sources share one read and upload, retaining formatting and existing manual images', async () => {
	const source = 'http://localhost/readable.png';
	const { images, body, paste } = harness(`<p>已有文字<img src="${source}"></p>`);
	const existing = body.querySelector('img')!;
	paste(
		`<p style="text-align:center">粘贴文字<img src="${source}" style="width:50%"><img src="${source}" alt="同源"></p>`,
	);
	await waitImageImports(images.article);
	expect(readImageSource).toHaveBeenCalledTimes(1);
	expect(readImageSource).toHaveBeenCalledWith(source, expect.any(AbortSignal));
	expect(compressImage).toHaveBeenCalledTimes(1);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(body.querySelectorAll('img')).toHaveLength(3);
	expect(existing.getAttribute('src')).toBe(source);
	const pasted = Array.from(body.querySelectorAll('img')).slice(1);
	expect(pasted[0]!.getAttribute('src')).toBe(pasted[1]!.getAttribute('src'));
	expect(pasted[0]!.style.width).toBe('50%');
	expect(pasted[0]!.parentElement?.style.textAlign).toBe('center');
	expect(body.textContent).toBe('已有文字粘贴文字');
	expect(images.normalize('article', body.innerHTML)).toContain(imageUrl(firstId));
});

test('manual HTTP image addresses are preserved without a background takeover', async () => {
	const { images, body, controls } = harness();
	const html = controls.prepareContent(
		'<p>手动网址<img src="https://example.com/manual.png" style="width:75%"></p>',
	);
	body.innerHTML = html;
	controls.scan();
	await flushPromises();
	expect(body.querySelector('img')?.getAttribute('src')).toBe('https://example.com/manual.png');
	expect(body.querySelector('img')?.style.width).toBe('75%');
	expect(readImageSource).not.toHaveBeenCalled();
	expect(uploadImage).not.toHaveBeenCalled();
	expect(images.article.tasks).toEqual([]);
});

test('data URLs become managed Blob URLs synchronously and repeated sources use the shared pipeline once', async () => {
	const { images, body, controls } = harness();
	const prepared = controls.preparePaste(
		`<p><img src="${dataSource}"><img src="${dataSource}" style="width:40%"></p>`,
		[],
	);
	expect(dataImageBlob).toHaveBeenCalledTimes(1);
	expect(prepared).not.toContain('data:image/');
	expect(images.article.tasks).toHaveLength(1);
	const task = images.article.tasks[0]!;
	expect(prepared).toContain(task.src);
	expect(images.pending('article', prepared)[0]?.blob).toBe(task.blob);
	body.innerHTML = prepared;
	controls.scan();
	controls.scan();
	await images.wait('article', () => {
		return body.innerHTML;
	});
	expect(readImageSource).not.toHaveBeenCalled();
	expect(compressImage).toHaveBeenCalledTimes(1);
	expect(compressImage).toHaveBeenCalledWith(task.blob, true);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(images.normalize('article', body.innerHTML)).toContain(imageUrl(firstId));
	expect(body.querySelectorAll('img')[1]!.style.width).toBe('40%');
});

test('mixed HTML and clipboard files replace local references without duplicating the image or losing text', async () => {
	const file = new File(['clipboard bytes'], '截图.png', { type: 'image/png' });
	const { images, body, paste } = harness();
	paste(
		'<p>截图前<img src="file:///private/clipboard.png" alt="截图" style="width:60%">截图后</p>',
		[file],
	);
	await images.wait('article', () => {
		return body.innerHTML;
	});
	expect(body.querySelectorAll('img')).toHaveLength(1);
	expect(body.textContent).toBe('截图前截图后');
	expect(body.querySelector('img')?.style.width).toBe('60%');
	expect(images.article.tasks[0]?.blob).toBe(file);
	expect(readImageSource).not.toHaveBeenCalled();
	expect(uploadImage).toHaveBeenCalledTimes(1);
});

test('stable resource references fetch missing metadata once and never recompress or upload their bytes', async () => {
	const source = imageUrl(firstId);
	const {
		images,
		body,
		paste,
		controls,
	} = harness();
	paste(`<p>已有资源<img src="${source}"><img src="${source}" style="width:50%"></p>`);
	await waitImageImports(images.article);
	expect(readImageResource).toHaveBeenCalledTimes(1);
	expect(readImageResource).toHaveBeenCalledWith(firstId, expect.any(AbortSignal));
	expect(images.article.resources).toEqual([resource()]);
	expect(images.validate('article', body.innerHTML)).toEqual([resource()]);
	expect(readImageSource).not.toHaveBeenCalled();
	expect(compressImage).not.toHaveBeenCalled();
	expect(uploadImage).not.toHaveBeenCalled();
	controls.scan();
	await waitImageImports(images.article);
	expect(readImageResource).toHaveBeenCalledTimes(1);
});

test('same-origin absolute stable URLs normalize to the controlled resource path without downloading bytes', async () => {
	const { images, body, paste } = harness();
	paste(`<img src="${location.origin}${imageUrl(firstId)}">`);
	await waitImageImports(images.article);
	expect(body.querySelector('img')?.getAttribute('src')).toBe(imageUrl(firstId));
	expect(readImageResource).toHaveBeenCalledTimes(1);
	expect(readImageSource).not.toHaveBeenCalled();
	expect(uploadImage).not.toHaveBeenCalled();
});

test('save waiting begins before insertion and stays blocked while pasted external bytes are being read', async () => {
	const request = deferred<Blob>();
	jest.mocked(readImageSource).mockReturnValueOnce(request.promise);
	const { images, body, controls } = harness();
	const context = images.article;
	const prepared = controls.preparePaste(
		'<p>读取中<img src="https://example.com/pending.png"></p>',
		[],
	);
	expect(hasImageImports(context)).toBe(true);
	let saved = false;
	const waiting = waitImageImports(context).then(() => {
		saved = true;
	});
	body.innerHTML = prepared;
	controls.scan();
	await flushPromises();
	expect(saved).toBe(false);
	expect(readImageSource).toHaveBeenCalledTimes(1);
	expect(uploadImage).not.toHaveBeenCalled();
	request.resolve(new Blob(['available bytes'], { type: 'image/png' }));
	await waiting;
	expect(saved).toBe(true);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(images.article.tasks[0]?.status).toBe('success');
	expect(hasImageImports(context)).toBe(false);
});

test('a CORS failure preserves the external address and formatting and allows save waiting to finish', async () => {
	jest.mocked(readImageSource).mockRejectedValueOnce(new Error('受到跨域限制，请选择本地文件。'));
	const {
		images,
		body,
		controls,
		paste,
	} = harness();
	paste('<p>原站图片<img src="https://example.com/cors.png" style="width:70%" alt="说明"></p>');
	await waitImageImports(images.article);
	expect(body.querySelector('img')?.getAttribute('src')).toBe('https://example.com/cors.png');
	expect(body.querySelector('img')?.style.width).toBe('70%');
	expect(body.querySelector('img')?.alt).toBe('说明');
	expect(controls.imports.value[0]?.status).toBe('external');
	expect(controls.imports.value[0]?.note).toContain('跨域限制');
	expect(images.validate('article', body.innerHTML)).toEqual([]);
	expect(uploadImage).not.toHaveBeenCalled();
});

test.each(['delete', 'replace'] as const)(
	'a late read does not overwrite an image after %s',
	async (action) => {
		const request = deferred<Blob>();
		jest.mocked(readImageSource).mockReturnValueOnce(request.promise);
		const { images, body, paste } = harness();
		paste('<p>仍在编辑<img src="https://example.com/old.png"></p>');
		await flushPromises();
		const image = body.querySelector('img')!;
		if (action === 'delete') {
			image.remove();
		} else {
			image.setAttribute('src', 'https://example.com/new.png');
		}
		request.resolve(new Blob(['late bytes'], { type: 'image/png' }));
		await waitImageImports(images.article);
		expect(body.textContent).toBe('仍在编辑');
		expect(images.article.tasks).toEqual([]);
		expect(uploadImage).not.toHaveBeenCalled();
		if (action === 'delete') {
			expect(body.querySelector('img')).toBeNull();
		} else {
			expect(image.getAttribute('src')).toBe('https://example.com/new.png');
		}
	},
);

test.each(['delete', 'replace'] as const)(
	'a late upload cannot restore or replace an image after %s',
	async (action) => {
		const uploaded = deferred<Awaited<ReturnType<typeof uploadImage>>>();
		jest.mocked(uploadImage).mockReturnValueOnce(uploaded.promise);
		const { images, body, paste } = harness();
		paste('<p>继续输入<img src="https://example.com/uploading.png"></p>');
		await flushPromises();
		expect(uploadImage).toHaveBeenCalledTimes(1);
		const image = body.querySelector('img')!;
		expect(image.getAttribute('src')).toMatch(/^blob:/);
		if (action === 'delete') {
			image.remove();
		} else {
			image.setAttribute('src', 'https://example.com/replacement.png');
		}
		uploaded.resolve({ resource: resource(), url: imageUrl(firstId) });
		await waitImageImports(images.article);
		const savedHtml = images.normalize('article', body.innerHTML);
		expect(savedHtml).not.toContain(imageUrl(firstId));
		expect(images.validate('article', savedHtml)).toEqual([]);
		expect(body.textContent).toBe('继续输入');
		if (action === 'delete') {
			expect(body.querySelector('img')).toBeNull();
		} else {
			expect(image.getAttribute('src')).toBe('https://example.com/replacement.png');
		}
	},
);

test('switching documents aborts a read and its late result cannot contaminate the new document', async () => {
	const request = deferred<Blob>();
	jest.mocked(readImageSource).mockReturnValueOnce(request.promise);
	const {
		images,
		body,
		controls,
		paste,
	} = harness();
	paste('<img src="https://example.com/previous.png">');
	const previous = images.article;
	await flushPromises();
	const signal = jest.mocked(readImageSource).mock.calls[0]![1]!;
	images.reset('article', 'new-document');
	body.innerHTML = '<p>新文档<img src="https://example.com/new-document.png"></p>';
	expect(signal.aborted).toBe(true);
	request.resolve(new Blob(['late bytes'], { type: 'image/png' }));
	await waitImageImports(previous);
	expect(body.innerHTML).toContain('https://example.com/new-document.png');
	expect(body.textContent).toBe('新文档');
	expect(images.article.tasks).toEqual([]);
	expect(images.article.resources).toEqual([]);
	expect(controls.imports.value).toEqual([]);
	expect(uploadImage).not.toHaveBeenCalled();
});

test('an expired Blob source remains explicit and can be retried when its bytes become available', async () => {
	const source = 'blob:http://localhost/expired';
	jest.mocked(readImageSource).mockRejectedValueOnce(
		new Error('临时图片已失效，请重试或选择本地文件。'),
	);
	const { images, body, controls } = harness(`<p>待替换<img src="${source}"></p>`);
	controls.scan();
	await waitImageImports(images.article);
	const failed = controls.imports.value[0]!;
	expect(failed.status).toBe('failed');
	expect(failed.note).toContain('已失效');
	expect(body.querySelector('img')?.getAttribute('src')).toBe(source);
	controls.scan();
	await flushPromises();
	expect(readImageSource).toHaveBeenCalledTimes(1);
	controls.retry(failed);
	await waitImageImports(images.article);
	expect(readImageSource).toHaveBeenCalledTimes(2);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(images.article.tasks[0]?.status).toBe('success');
	expect(images.normalize('article', body.innerHTML)).toContain(imageUrl(firstId));
});

test('multi-image paste reads at most two sources at a time and drains queued sources', async () => {
	const requests = Array.from({ length: 5 }, () => {
		return deferred<Blob>();
	});
	let reading = 0;
	let maximum = 0;
	jest.mocked(readImageSource).mockImplementation((source) => {
		const index = Number(/image-(\d+)\.png$/.exec(source)![1]);
		reading++;
		maximum = Math.max(maximum, reading);
		return requests[index]!.promise.finally(() => {
			reading--;
		});
	});
	const { images, paste } = harness();
	paste(
		requests
			.map((_request, index) => {
				return `<img src="https://example.com/image-${index}.png">`;
			})
			.join(''),
	);
	await flushPromises();
	expect(readImageSource).toHaveBeenCalledTimes(2);
	for (let index = 0; index < requests.length; index++) {
		requests[index]!.resolve(new Blob([`image bytes ${index}`], { type: 'image/png' }));
		await flushPromises();
	}
	await waitImageImports(images.article);
	expect(maximum).toBe(2);
	expect(readImageSource).toHaveBeenCalledTimes(5);
	expect(uploadImage).toHaveBeenCalledTimes(5);
	expect(
		images.article.tasks.every((task) => {
			return task.status === 'success';
		}),
	).toBe(true);
});

test('literal copied image placeholders remain text and create no import or upload work', async () => {
	const { images, body, paste } = harness();
	paste('<p>前[图片]后</p>');
	await waitImageImports(images.article);
	expect(body.textContent).toBe('前[图片]后');
	expect(body.querySelector('img')).toBeNull();
	expect(readImageSource).not.toHaveBeenCalled();
	expect(readImageResource).not.toHaveBeenCalled();
	expect(uploadImage).not.toHaveBeenCalled();
});

test('a save snapshot captured while reading normalizes to the uploaded resource after completion', async () => {
	const read = deferred<Blob>();
	jest.mocked(readImageSource).mockReturnValueOnce(read.promise);
	const { images, body, paste } = harness();
	paste(
		'<p>读取阶段正文<img src="https://example.com/captured.png" style="width:45%" alt="截图"></p>',
	);
	const captured = body.innerHTML;
	expect(captured).toContain('wf-image-import=');
	await flushPromises();
	expect(readImageSource).toHaveBeenCalledTimes(1);
	expect(uploadImage).not.toHaveBeenCalled();
	expect(() => {
		return images.validate('article', captured);
	}).toThrow();
	read.resolve(new Blob(['captured image bytes'], { type: 'image/png' }));
	await waitImageImports(images.article);
	const normalized = images.normalize('article', captured);
	const saved = new DOMParser().parseFromString(normalized, 'text/html');
	expect(saved.querySelector('img')?.getAttribute('src')).toBe(imageUrl(firstId));
	expect(saved.querySelector('img')?.style.width).toBe('45%');
	expect(saved.querySelector('img')?.alt).toBe('截图');
	expect(saved.body.textContent).toBe('读取阶段正文');
	expect(normalized).not.toContain('wf-image-import=');
	expect(images.validate('article', normalized)).toEqual([resource()]);
	expect(uploadImage).toHaveBeenCalledTimes(1);
});

test('an old save snapshot normalizes a failed CORS import back to the original HTTP address', async () => {
	const source = 'https://example.com/cors-snapshot.png#original-fragment';
	jest.mocked(readImageSource).mockRejectedValueOnce(new Error('跨域不可读，请选择本地文件。'));
	const { images, body, paste } = harness();
	paste(`<p>降级正文<img src="${source}" style="width:80%"></p>`);
	const captured = body.innerHTML;
	expect(captured).toContain('wf-image-import=');
	await waitImageImports(images.article);
	const normalized = images.normalize('article', captured);
	const saved = new DOMParser().parseFromString(normalized, 'text/html');
	expect(saved.querySelector('img')?.getAttribute('src')).toBe(source);
	expect(saved.querySelector('img')?.style.width).toBe('80%');
	expect(normalized).not.toContain('wf-image-import=');
	expect(images.validate('article', normalized)).toEqual([]);
	expect(readImageSource).toHaveBeenCalledWith(source, expect.any(AbortSignal));
	expect(uploadImage).not.toHaveBeenCalled();
});

test('redo of the old pasted HTML reuses its uploaded resource while the same manual HTTP image stays external', async () => {
	const source = 'https://example.com/redo.png';
	const {
		images,
		body,
		controls,
		paste,
	} = harness(`<p>手动图片<img src="${source}"></p>`);
	const manual = body.querySelector('img')!;
	const prepared = paste(`<p>粘贴图片<img src="${source}" style="width:55%"></p>`);
	expect(prepared).toContain('wf-image-import=');
	await waitImageImports(images.article);
	expect(readImageSource).toHaveBeenCalledTimes(1);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	body.lastElementChild!.remove();
	const restored = controls.prepareContent(prepared);
	expect(restored).not.toContain('wf-image-import=');
	body.insertAdjacentHTML('beforeend', restored);
	controls.scan();
	await waitImageImports(images.article);
	expect(readImageSource).toHaveBeenCalledTimes(1);
	expect(uploadImage).toHaveBeenCalledTimes(1);
	expect(manual.getAttribute('src')).toBe(source);
	const redone = body.querySelectorAll('img')[1]!;
	expect(redone.getAttribute('src')).toBe(imageUrl(firstId));
	expect(redone.style.width).toBe('55%');
	expect(body.textContent).toBe('手动图片粘贴图片');
	expect(images.article.tasks).toHaveLength(1);
	expect(images.validate('article', body.innerHTML)).toEqual([resource()]);
});

test('a removed source finishing its read does not publish a change into the undo history', async () => {
	const read = deferred<Blob>();
	jest.mocked(readImageSource).mockReturnValueOnce(read.promise);
	const {
		images,
		body,
		publish,
		paste,
	} = harness('<p>撤销后保留的正文</p>');
	paste('<p><img src="https://example.com/undone.png"></p>');
	await flushPromises();
	expect(readImageSource).toHaveBeenCalledTimes(1);
	body.lastElementChild!.remove();
	publish.mockClear();
	read.resolve(new Blob(['late removed bytes'], { type: 'image/png' }));
	await waitImageImports(images.article);
	expect(body.innerHTML).toBe('<p>撤销后保留的正文</p>');
	expect(body.querySelector('img')).toBeNull();
	expect(images.article.tasks).toEqual([]);
	expect(uploadImage).not.toHaveBeenCalled();
	expect(publish).not.toHaveBeenCalled();
});
