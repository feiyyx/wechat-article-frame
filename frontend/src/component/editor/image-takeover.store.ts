import {
	markRaw,
	onBeforeUnmount,
	ref,
	watch,
} from 'vue';
import {
	useImageStore,
	queueImageWork,
	type ImageKind,
	type ImageTask,
} from '../../store/image.store';
import { imageIdFromUrl, imageLimits, imageUrl } from '../../../../backend/app/lib/image-policy';
import { dataImageBlob, readImageSource } from './image-source';
import { trackImageImport, resolveImageImport } from './image-imports';
import { randomId } from '../../lib/random-id';

export interface ImageImport {
	id: string;
	source: string;
	original: string;
	lossless: boolean;
	status: 'queued' | 'reading' | 'external' | 'failed' | 'complete';
	note: string;
	nodes: Set<HTMLImageElement>;
	context: object;
	kind: ImageKind;
	controller: AbortController;
	file?: ImageTask;
}

export function useImageTakeover(
	kind: () => ImageKind,
	body: () => HTMLElement | undefined,
	publish: () => void,
	lossless: () => boolean,
) {
	const images = useImageStore();
	const imports = ref<ImageImport[]>([]);
	const error = ref('');
	const data = new Map<string, ImageTask>();
	const remote = new Map<string, string>();
	const filesSeen = new WeakMap<Blob, ImageTask>();
	const attempted = new WeakSet<ImageTask>();
	let disposed = false;
	let active = 0;
	const queue: Array<() => void> = [];
	function current(job: ImageImport) {
		return (
			!disposed &&
			kind() === job.kind &&
			images[job.kind] === job.context &&
			!job.controller.signal.aborted
		);
	}
	function present(job: ImageImport) {
		return [...job.nodes].filter((image) => {
			return body()?.contains(image) && image.getAttribute('src') === job.source;
		});
	}
	function enqueue(operation: () => Promise<void>) {
		return new Promise<void>((resolve) => {
			const run = () => {
				active++;
				void operation().finally(() => {
					active--;
					resolve();
					queue.shift()?.();
				});
			};
			if (active < 2) {
				run();
			} else {
				queue.push(run);
			}
		});
	}
	function start(source: string, nodes: HTMLImageElement[]) {
		const context = images[kind()];
		const shared = imports.value.find((job) => {
			return (
				job.context === context &&
				job.source === source &&
				['queued', 'reading'].includes(job.status)
			);
		});
		if (shared) {
			for (const node of nodes) {
				shared.nodes.add(node);
			}
			return;
		}
		imports.value.push({
			id: randomId(),
			source,
			original: remote.get(source) ?? source,
			lossless: lossless(),
			status: 'queued',
			note: '',
			nodes: markRaw(new Set(nodes)),
			context,
			kind: kind(),
			controller: markRaw(new AbortController()),
		});
		const job = imports.value[imports.value.length - 1]!;
		const operation = enqueue(async () => {
			if (!current(job) || !present(job).length) {
				job.status = 'complete';
				return;
			}
			job.status = 'reading';
			try {
				const id = imageIdFromUrl(source);
				if (id) {
					const { readImageResource } = await import('../../request/image');
					const resource = await queueImageWork(images, job.controller.signal, () => {
						return readImageResource(id, job.controller.signal);
					});
					if (current(job) && present(job).length) {
						images.register(job.kind, resource);
					}
				} else {
					const blob = await queueImageWork(images, job.controller.signal, () => {
						return readImageSource(job.original, job.controller.signal);
					});
					if (!current(job) || !present(job).length) {
						job.status = 'complete';
						return;
					}
					const file = images.add(job.kind, blob, '粘贴图片', job.lossless);
					job.file = file;
					resolveImageImport(job.context, job.source, file.src);
					for (const image of present(job)) {
						image.setAttribute('src', file.src);
						image.setAttribute('data-mce-src', file.src);
					}
					publish();
					attempted.add(file);
					await images.process(job.kind, file);
				}
				job.status = 'complete';
			} catch (failure) {
				job.note =
					failure instanceof Error ? failure.message : '图片无法读取，请选择本地文件。';
				job.status = job.file
					? 'complete'
					: /^https?:\/\//i.test(job.original)
						? 'external'
						: 'failed';
				if (current(job) && job.status === 'external') {
					resolveImageImport(job.context, job.source, job.original);
					for (const image of present(job)) {
						image.setAttribute('src', job.original);
						image.setAttribute('data-mce-src', job.original);
					}
					job.source = job.original;
					publish();
				}
			}
		});
		trackImageImport(context, operation);
	}
	function stable(source: string) {
		if (imageIdFromUrl(source)) {
			return source;
		}
		try {
			const url = new URL(source, location.href);
			const id = url.origin === location.origin ? imageIdFromUrl(url.pathname) : null;
			if (id) {
				return imageUrl(id);
			}
			if (source.startsWith('//')) {
				return url.href;
			}
		} catch {
			/* Invalid sources stay visible for the sanitizer's explicit fallback. */
		}
		return source;
	}
	function prepareContent(html: string, files: File[] = []) {
		const dom = new DOMParser().parseFromString(images.normalize(kind(), html), 'text/html');
		const nodes = Array.from(dom.querySelectorAll('img'));
		const local = nodes.filter((image) => {
			return /^(file:|webkit-fake-url:)/i.test(image.getAttribute('src') ?? '');
		});
		const uniqueLocal = [
			...new Set(
				local.map((image) => {
					return image.getAttribute('src') ?? '';
				}),
			),
		];
		const targets =
			files.length === nodes.length ? nodes : files.length === local.length ? local : [];
		for (const image of nodes) {
			const source = stable(image.getAttribute('src') ?? '');
			if (/(?:#|&)wf-image-import=[0-9a-f-]{36}$/i.test(source) && !remote.has(source)) {
				remote.set(source, source.replace(/(?:#|&)wf-image-import=[0-9a-f-]{36}$/i, ''));
			}
			const id = imageIdFromUrl(source);
			const file = targets.includes(image)
				? files[targets.indexOf(image)]
				: local.includes(image) && files.length === uniqueLocal.length
					? files[uniqueLocal.indexOf(source)]
					: undefined;
			try {
				if (file && !id) {
					if (!file.size || file.size > imageLimits.inputBytes) {
						throw new Error('剪贴板图片超过 20 MiB 或为空，请选择合规本地文件。');
					}
					let task = filesSeen.get(file);
					if (!task || !images[kind()].tasks.includes(task)) {
						task = images.add(kind(), file, file.name || '粘贴图片', lossless());
						filesSeen.set(file, task);
					}
					image.setAttribute(
						'src',
						task.resource ? imageUrl(task.resource.id) : task.src,
					);
				} else if (/^data:/i.test(source)) {
					let task = data.get(source);
					if (!task || !images[kind()].tasks.includes(task)) {
						task = images.add(kind(), dataImageBlob(source), '内嵌图片', lossless());
						data.set(source, task);
						resolveImageImport(images[kind()], source, task.src);
					}
					image.setAttribute(
						'src',
						task.resource ? imageUrl(task.resource.id) : task.src,
					);
				} else {
					image.setAttribute('src', source);
				}
			} catch (failure) {
				error.value =
					failure instanceof Error ? failure.message : '图片无法接管，请选择本地文件。';
				image.replaceWith(dom.createTextNode('[图片无法接管，请选择本地文件]'));
			}
		}
		return dom.body.innerHTML;
	}
	function preparePaste(html: string, files: File[]) {
		const doc = new DOMParser().parseFromString(prepareContent(html, files), 'text/html');
		const tagged = new Map<string, string>();
		for (const image of doc.querySelectorAll('img')) {
			const original = image.getAttribute('src') ?? '';
			if (!/^https?:\/\//i.test(original)) {
				continue;
			}
			let source = tagged.get(original);
			if (!source) {
				source =
					original +
					(original.includes('#') ? '&' : '#') +
					'wf-image-import=' +
					randomId();
				tagged.set(original, source);
				remote.set(source, original);
			}
			image.setAttribute('src', source);
		}
		const prepared = doc.body.innerHTML;
		const before = new Set(body()?.querySelectorAll('img') ?? []);
		const context = images[kind()];
		const sources = new Set(
			Array.from(
				new DOMParser().parseFromString(prepared, 'text/html').querySelectorAll('img'),
				(image) => {
					return image.getAttribute('src') ?? '';
				},
			).filter((source) => {
				return /^https?:\/\//i.test(source);
			}),
		);
		// Register before insertion so save waits even while a pasted URL is still being read.
		const operation = Promise.resolve().then(() => {
			if (disposed || context !== images[kind()]) {
				return;
			}
			const grouped = new Map<string, HTMLImageElement[]>();
			for (const image of body()?.querySelectorAll('img') ?? []) {
				const source = image.getAttribute('src') ?? '';
				if (!before.has(image) && sources.has(source)) {
					grouped.set(source, [...(grouped.get(source) ?? []), image]);
				}
			}
			for (const [source, nodes] of grouped) {
				start(source, nodes);
			}
		});
		trackImageImport(context, operation);
		return prepared;
	}
	function scan() {
		if (disposed) {
			return;
		}
		const context = images[kind()];
		const grouped = new Map<string, HTMLImageElement[]>();
		for (const image of body()?.querySelectorAll('img') ?? []) {
			const source = image.getAttribute('src') ?? '';
			const task = context.tasks.find((item) => {
				return item.src === source;
			});
			if (task) {
				if (!attempted.has(task) && !task.resource) {
					attempted.add(task);
					void images.process(kind(), task).catch(() => {
					});
				}
			} else if (
				remote.has(source) ||
				(imageIdFromUrl(source) &&
					!context.resources.some((resource) => {
						return imageUrl(resource.id) === source;
					})) ||
					/^blob:/i.test(source)
			) {
				const known = imports.value.some((job) => {
					return job.context === context && job.source === source && job.nodes.has(image);
				});
				if (!known) {
					grouped.set(source, [...(grouped.get(source) ?? []), image]);
				}
			}
		}
		for (const [source, nodes] of grouped) {
			start(source, nodes);
		}
	}
	function retry(job: ImageImport) {
		if (!current(job)) {
			return;
		}
		const nodes = present(job);
		job.status = 'complete';
		if (nodes.length) {
			start(job.source, nodes);
		}
	}
	const stop = watch(
		() => {
			return images[kind()];
		},
		() => {
			for (const job of imports.value) {
				job.controller.abort();
			}
			imports.value = [];
			data.clear();
			remote.clear();
			error.value = '';
		},
		{ flush: 'sync' },
	);
	onBeforeUnmount(() => {
		disposed = true;
		stop();
		for (const job of imports.value) {
			job.controller.abort();
		}
	});
	return {
		imports,
		error,
		prepareContent,
		preparePaste,
		scan,
		retry,
		present,
	};
}
