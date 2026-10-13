import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import { cleanArticleUrl } from '../../../backend/app/lib/article-html';
import {
	imageIdFromUrl,
	imageUrl,
	imageReferenceError,
	type ImageResource,
} from '../../../backend/app/lib/image-policy';

export type ImageKind = 'article' | 'template';
export interface PendingImage {
	id: string;
	src: string;
	name: string;
	blob: Blob;
	lossless: boolean;
}
export interface ImageTask extends PendingImage {
	status: 'compressing' | 'uploading' | 'success' | 'failed';
	note: string;
	resource?: ImageResource;
}
function state(scope = '', resources: ImageResource[] = []) {
	return { scope, resources, tasks: [] as ImageTask[] };
}
const running = new WeakMap<ImageTask, Promise<string>>();
export function referencedImages(html: string, resources: ImageResource[]) {
	const body = new DOMParser().parseFromString(html, 'text/html');
	const ids = new Set(
		Array.from(body.querySelectorAll('img'), (image) => {
			return imageIdFromUrl(image.getAttribute('src') ?? '');
		}),
	);
	return resources.filter((resource) => {
		return ids.has(resource.id);
	});
}
export const useImageStore = defineStore('editor-images', {
	state: () => {
		return { article: state(), template: state('template') };
	},
	actions: {
		reset(kind: ImageKind, scope: string, resources: ImageResource[] = []) {
			for (const task of this[kind].tasks) {
				URL.revokeObjectURL(task.src);
			}
			this[kind] = state(scope, resources);
		},
		add(
			kind: ImageKind,
			blob: Blob,
			name: string,
			lossless = false,
			source?: string,
		): ImageTask {
			const task: ImageTask = {
				id: crypto.randomUUID(),
				src: source ?? URL.createObjectURL(blob),
				name,
				blob: markRaw(blob),
				lossless,
				status: 'compressing',
				note: '',
			};
			this[kind].tasks.push(task);
			return this[kind].tasks[this[kind].tasks.length - 1]!;
		},
		async process(kind: ImageKind, task: ImageTask): Promise<string> {
			if (!this[kind].tasks.includes(task)) {
				throw new Error('图片已不属于当前文档。');
			}
			const existing = running.get(task);
			if (existing) {
				return existing;
			}
			if (task.resource) {
				return imageUrl(task.resource.id);
			}
			const context = this[kind];
			const operation = (async () => {
				try {
					task.status = 'compressing';
					task.note = '';
					const { compressImage } = await import('../component/editor/image-compression');
					const { uploadImage } = await import('../request/image');
					const compressed = await compressImage(task.blob, task.lossless);
					task.note = compressed.note;
					task.status = 'uploading';
					const uploaded = await uploadImage(compressed.blob);
					if (this[kind] !== context) {
						throw new Error('编辑文档已切换，图片结果未写入当前文档。');
					}
					context.resources.push(uploaded.resource);
					task.resource = uploaded.resource;
					task.status = 'success';
					return uploaded.url;
				} catch (error) {
					task.status = 'failed';
					task.note = error instanceof Error ? error.message : '图片上传失败，请重试。';
					throw error;
				}
			})();
			running.set(task, operation);
			try {
				return await operation;
			} finally {
				running.delete(task);
			}
		},
		normalize(kind: ImageKind, html: string) {
			const body = new DOMParser().parseFromString(html, 'text/html');
			let changed = false;
			for (const image of body.querySelectorAll('img')) {
				const task = this[kind].tasks.find((value) => {
					return value.src === image.getAttribute('src');
				});
				if (task?.resource) {
					image.setAttribute('src', imageUrl(task.resource.id));
					changed = true;
				}
			}
			return changed ? body.body.innerHTML : html;
		},
		pending(kind: ImageKind, html: string): PendingImage[] {
			const sources = new Set(
				Array.from(
					new DOMParser().parseFromString(html, 'text/html').querySelectorAll('img'),
					(image) => {
						return image.getAttribute('src');
					},
				),
			);
			return this[kind].tasks
				.filter((task) => {
					return !task.resource && sources.has(task.src);
				})
				.map(({
					id,
					src,
					name,
					blob,
					lossless,
				}) => {
					return {
						id,
						src,
						name,
						blob,
						lossless,
					};
				});
		},
		async wait(kind: ImageKind, html: () => string) {
			const context = this[kind];
			for (;;) {
				const pending = this.pending(kind, html());
				if (!pending.length) {
					break;
				}
				const tasks = context.tasks.filter((task) => {
					return pending.some((value) => {
						return value.id === task.id;
					});
				});
				const results = await Promise.allSettled(
					tasks.map((task) => {
						return this.process(kind, task);
					}),
				);
				if (this[kind] !== context) {
					throw new Error('编辑文档已切换，保存已取消。');
				}
				// A removed image cannot hold a save hostage or be reinserted by a late result.
				const current = this.pending(kind, html());
				if (
					results.some((result, index) => {
						return (
							result.status === 'rejected' &&
							current.some((item) => {
								return item.id === tasks[index]?.id;
							})
						);
					})
				) {
					throw new Error(
						'图片上传失败，请重试图片或移除失败图片后保存。正文和本地文件仍保留。',
					);
				}
			}
		},
		validate(kind: ImageKind, html: string) {
			const resources = referencedImages(html, this[kind].resources);
			const sources = Array.from(
				new DOMParser().parseFromString(html, 'text/html').querySelectorAll('img'),
				(image) => {
					return image.getAttribute('src') ?? '';
				},
			);
			const error = imageReferenceError(sources, resources);
			if (error) {
				throw new Error(error);
			}
			return resources;
		},
		recover(
			kind: ImageKind,
			html: string,
			resources: ImageResource[],
			pending: PendingImage[],
		) {
			this.reset(kind, this[kind].scope, resources);
			const body = new DOMParser().parseFromString(html, 'text/html');
			let missing = false;
			for (const image of body.querySelectorAll('img')) {
				const src = image.getAttribute('src') ?? '';
				const id = imageIdFromUrl(src);
				if (
					id &&
					resources.some((resource) => {
						return resource.id === id;
					})
				) {
					continue;
				}
				if (
					/^https?:\/\//i.test(src) ||
					cleanArticleUrl(src, true).startsWith('data:image/')
				) {
					continue;
				}
				const bytes = pending.find((value) => {
					return value.src === src;
				});
				if (bytes) {
					const task = this.add(kind, bytes.blob, bytes.name, bytes.lossless);
					task.status = 'failed';
					task.note = '本机图片已恢复，请重试上传。';
					image.setAttribute('src', task.src);
				} else {
					image.replaceWith(body.createTextNode('[图片未恢复，请重新选择本地文件]'));
					missing = true;
				}
			}
			return { html: body.body.innerHTML, missing };
		},
	},
});
