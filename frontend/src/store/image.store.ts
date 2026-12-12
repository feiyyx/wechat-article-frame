import type { ImageResource } from '../../../backend/app/lib/image-resource';
import { defineStore } from 'pinia';
import { markRaw } from 'vue';
import { cleanArticleUrl } from '../../../backend/app/lib/article-html';
import { normalizeImageImports } from '../component/editor/image-imports';
import { randomId } from '../lib/random-id';
import {
	imageIdFromUrl,
	imageUrl,
	imageReferenceError,
} from '../../../backend/shared/image-policy';

export type ImageKind = 'article' | 'template';

// A save that stopped on images needs its own recovery entry (retry the task or
// remove it), which a plain message cannot tell apart from a validation error.
export class ImageSaveError extends Error {
	constructor(message: string) {
		super(message);
		this.name = 'ImageSaveError';
	}
}

export interface PendingImage {
	id: string;
	src: string;
	name: string;
	blob: Blob;
	lossless: boolean;
}
export interface ImageTask extends PendingImage {
	status: 'queued' | 'compressing' | 'uploading' | 'success' | 'failed';
	note: string;
	resource?: ImageResource;
}
function state(scope = '', resources: ImageResource[] = []) {
	return { scope, resources, tasks: [] as ImageTask[] };
}
const running = new WeakMap<ImageTask, Promise<string>>();
const controllers = new WeakMap<ImageTask, AbortController>();
interface ImageQueue {
	active: number;
	jobs: Array<() => void>;
}
const queues = new WeakMap<object, ImageQueue>();
export function queueImageWork<T>(
	store: object,
	signal: AbortSignal,
	operation: () => Promise<T>,
): Promise<T> {
	let queue = queues.get(store);
	if (!queue) {
		queue = { active: 0, jobs: [] };
		queues.set(store, queue);
	}
	const current = queue;
	const advance = () => {
		while (current.active < 2 && current.jobs.length) {
			current.jobs.shift()!();
		}
	};
	return new Promise<T>((resolve, reject) => {
		const cancel = () => {
			const index = current.jobs.indexOf(start);
			if (index >= 0) {
				current.jobs.splice(index, 1);
			}
			reject(new Error('编辑文档已切换，图片处理已取消。'));
		};
		const start = () => {
			signal.removeEventListener('abort', cancel);
			if (signal.aborted) {
				cancel();
				return;
			}
			current.active++;
			void Promise.resolve()
				.then(operation)
				.then(resolve, reject)
				.finally(() => {
					current.active--;
					advance();
				});
		};
		if (signal.aborted) {
			cancel();
			return;
		}
		signal.addEventListener('abort', cancel, { once: true });
		current.jobs.push(start);
		advance();
	});
}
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
				controllers.get(task)?.abort();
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
				id: randomId(),
				src: source ?? URL.createObjectURL(blob),
				name,
				blob: markRaw(blob),
				lossless,
				status: 'queued',
				note: '',
			};
			this[kind].tasks.push(task);
			return this[kind].tasks[this[kind].tasks.length - 1]!;
		},
		register(kind: ImageKind, resource: ImageResource) {
			if (
				!this[kind].resources.some((existing) => {
					return existing.id === resource.id;
				})
			) {
				this[kind].resources.push(resource);
			}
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
			const controller = new AbortController();
			controllers.set(task, controller);
			const requireCurrent = () => {
				if (controller.signal.aborted || this[kind] !== context) {
					throw new Error('编辑文档已切换，图片结果未写入当前文档。');
				}
			};
			task.status = 'queued';
			task.note = '';
			const operation = queueImageWork(this, controller.signal, async () => {
				try {
					requireCurrent();
					task.status = 'compressing';
					task.note = '';
					const { compressImage } = await import('../component/editor/image-compression');
					const { uploadImage } = await import('../request/image');
					const compressed = await compressImage(task.blob, task.lossless);
					requireCurrent();
					task.note = compressed.note;
					task.status = 'uploading';
					const uploaded = await uploadImage(compressed.blob, controller.signal);
					requireCurrent();
					this.register(kind, uploaded.resource);
					task.resource = uploaded.resource;
					task.status = 'success';
					return uploaded.url;
				} catch (error) {
					task.status = 'failed';
					task.note = error instanceof Error ? error.message : '图片上传失败，请重试。';
					throw error;
				}
			});
			running.set(task, operation);
			try {
				return await operation;
			} catch (error) {
				task.status = 'failed';
				task.note = error instanceof Error ? error.message : '图片上传失败，请重试。';
				throw error;
			} finally {
				running.delete(task);
				controllers.delete(task);
			}
		},
		normalize(kind: ImageKind, html: string) {
			html = normalizeImageImports(this[kind], html);
			const body = new DOMParser().parseFromString(html, 'text/html');
			let changed = false;
			for (const image of body.querySelectorAll('img')) {
				const task = this[kind].tasks.find((value) => {
					return value.src === image.getAttribute('src');
				});
				if (task?.resource) {
					image.setAttribute('src', imageUrl(task.resource.id));
					if (image.hasAttribute('data-mce-src')) {
						image.setAttribute('data-mce-src', imageUrl(task.resource.id));
					}
					changed = true;
				}
			}
			return changed ? body.body.innerHTML : html;
		},
		pending(kind: ImageKind, html: string): PendingImage[] {
			html = this.normalize(kind, html);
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
					throw new ImageSaveError(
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
				throw new ImageSaveError(error);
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
			const restoredTasks = new Map<string, ImageTask>();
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
				const bytes = pending.find((value) => {
					return value.src === src;
				});
				if (bytes) {
					let task = restoredTasks.get(src);
					if (!task) {
						task = this.add(kind, bytes.blob, bytes.name, bytes.lossless);
						task.status = 'failed';
						task.note = '本机图片已恢复，请重试上传。';
						restoredTasks.set(src, task);
					}
					image.setAttribute('src', task.src);
				} else if (
					/^https?:\/\//i.test(src) ||
					cleanArticleUrl(src, true).startsWith('data:image/')
				) {
					continue;
				} else {
					image.replaceWith(body.createTextNode('[图片未恢复，请重新选择本地文件]'));
					missing = true;
				}
			}
			return { html: body.body.innerHTML, missing };
		},
	},
});
