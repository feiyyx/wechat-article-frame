import {
	computed,
	onBeforeUnmount,
	ref,
	watch,
} from 'vue';
import type { Editor } from 'tinymce';
import type { ImageEditorHooks } from './editor-options';
import { useImageTakeover, type ImageImport } from './image-takeover.store';
import { observePreviewImages } from '../preview/preview-images';
import { useImageStore, type ImageKind, type ImageTask } from '../../store/image.store';
import { imageLimits, imageUrl } from '../../../../backend/app/lib/image-policy';
import { configureImageDialog } from './image-dialog';

export function useEditorImages(
	kind: () => ImageKind,
	html: () => string,
	publish: (value: string) => void,
	readonly: () => boolean,
) {
	const images = useImageStore();
	const lossless = ref(false);
	const error = ref('');
	const input = ref<HTMLInputElement>();
	let editor: Editor | undefined;
	let pickerContext = images[kind()];
	let disposed = false;
	let clipboardFiles: File[] = [];
	let replacement: { image: HTMLImageElement; source: string } | undefined;
	let fallback: ReturnType<typeof observePreviewImages> | undefined;
	let releaseDialog: (() => void) | undefined;
	const takeover = useImageTakeover(
		kind,
		() => {
			return editor?.initialized ? editor.getBody() : undefined;
		},
		() => {
			if (editor?.initialized && !editor.removed) {
				const content = editor.getContent();
				if (content === html()) {
					return;
				}
				updateHistory();
				editor.undoManager.ignore(() => {
					publish(content);
					editor!.dispatch('change');
				});
			}
		},
		() => {
			return lossless.value;
		},
	);
	const visible = computed(() => {
		const sources = new Set(
			Array.from(
				new DOMParser().parseFromString(html(), 'text/html').querySelectorAll('img'),
				(image) => {
					return image.getAttribute('src');
				},
			),
		);
		return images[kind()].tasks.filter((task) => {
			return (
				sources.has(task.src) || (task.resource && sources.has(imageUrl(task.resource.id)))
			);
		});
	});
	const hasStatus = computed(() => {
		return Boolean(
			error.value ||
			takeover.error.value ||
			visible.value.length ||
			takeover.imports.value.some((job) => {
				return job.status !== 'complete' && takeover.present(job).length > 0;
			}),
		);
	});
	function updateHistory() {
		for (const level of editor?.undoManager.data ?? []) {
			if (level.type === 'complete') {
				level.content = images.normalize(kind(), level.content);
			} else {
				level.fragments = level.fragments.map((fragment) => {
					return images.normalize(kind(), fragment);
				});
			}
		}
	}
	function refresh() {
		if (!editor?.initialized || editor.removed || disposed) {
			return;
		}
		updateHistory();
		takeover.scan();
		fallback?.refresh();
		let changed = false;
		editor.undoManager.ignore(() => {
			for (const image of editor!.getBody().querySelectorAll('img')) {
				const task = images[kind()].tasks.find((value) => {
					return value.src === image.getAttribute('src');
				});
				if (task?.resource) {
					editor!.dom.setAttrib(image, 'src', imageUrl(task.resource.id));
					editor!.dom.setAttrib(image, 'data-mce-src', imageUrl(task.resource.id));
					changed = true;
				}
			}
		});
		if (changed) {
			editor.undoManager.ignore(() => {
				publish(editor!.getContent());
				editor!.nodeChanged();
				editor!.dispatch('change');
			});
		}
	}
	watch(
		() => {
			return [
				html(),
				images[kind()].tasks
					.map((task) => {
						return task.status;
					})
					.join(','),
			];
		},
		refresh,
		{ flush: 'post' },
	);
	function choose() {
		if (readonly() || !editor?.initialized) {
			return;
		}
		replacement = undefined;
		pickerContext = images[kind()];
		input.value?.click();
	}
	function replaceImage(image: HTMLImageElement) {
		if (readonly() || !editor?.getBody().contains(image)) {
			return;
		}
		choose();
		replacement = { image, source: image.getAttribute('src') ?? '' };
	}
	function replaceSource(job: ImageImport) {
		const image = takeover.present(job)[0];
		if (image) {
			replaceImage(image);
		}
	}
	async function retry(task: ImageTask) {
		try {
			await images.process(kind(), task);
			refresh();
		} catch {
			/* The task retains its file and error. */
		}
	}
	function selected(event: Event) {
		const target = event.target as HTMLInputElement;
		const file = target.files?.[0];
		target.value = '';
		if (
			!file ||
			disposed ||
			readonly() ||
			editor?.removed ||
			!editor?.initialized ||
			images[kind()] !== pickerContext
		) {
			return;
		}
		error.value = '';
		if (!file.size || file.size > imageLimits.inputBytes) {
			error.value = '所选图片须为 1 字节～20 MiB，请选择更小的文件。';
			return;
		}
		if (
			replacement &&
			(!editor.getBody().contains(replacement.image) ||
				replacement.image.getAttribute('src') !== replacement.source)
		) {
			replacement = undefined;
			return;
		}
		const task = images.add(kind(), file, file.name.slice(0, 255), lossless.value);
		if (replacement) {
			const image = replacement.image;
			editor.undoManager.transact(() => {
				editor!.dom.setAttrib(image, 'src', task.src);
				editor!.dom.setAttrib(image, 'data-mce-src', task.src);
			});
			replacement = undefined;
			publish(editor.getContent());
		} else {
			const image = document.createElement('img');
			image.src = task.src;
			image.alt = task.name;
			image.style.maxWidth = '100%';
			editor.undoManager.transact(() => {
				return editor!.insertContent(image.outerHTML);
			});
			publish(editor.getContent());
		}
		void retry(task);
	}
	const hooks: ImageEditorHooks = {
		setup: bind,
		automatic_uploads: true,
		prepareContent: takeover.prepareContent,
		preparePaste: (html) => {
			const files = clipboardFiles;
			clipboardFiles = [];
			return takeover.preparePaste(html, files);
		},
		// Native image-dialog uploads use the same compression and storage pipeline.
		images_upload_handler: async (blobInfo) => {
			const task =
				images[kind()].tasks.find((value) => {
					return value.src === blobInfo.blobUri() || value.blob === blobInfo.blob();
				}) ??
				images.add(
					kind(),
					blobInfo.blob(),
					blobInfo.filename().slice(0, 255),
					lossless.value,
					blobInfo.blobUri(),
				);
			return images.process(kind(), task);
		},
		image_uploadtab: true,
		images_file_types: 'jpeg,jpg,jpe,jfif,png,webp,gif',
	};
	function bind(value: Editor) {
		if (editor === value) {
			return;
		}
		editor = value;
		// Our pipeline owns data/Blob replacement, including undo/redo and slow reads.
		const filter = () => {
			value.editorUpload.addFilter(() => {
				return false;
			});
			value.serializer?.addTempAttr('data-wf-image-failed');
		};
		if (value.editorUpload) {
			filter();
		} else {
			value.on('PreInit', filter);
		}
		value.on(
			'paste',
			(event) => {
				if (readonly() || disposed) {
					return;
				}
				const transfer = event.clipboardData;
				const files = Array.from(transfer?.files ?? []);
				clipboardFiles = (
					files.length
						? files
						: Array.from(transfer?.items ?? [])
								.map((item) => {
									return item.kind === 'file' ? item.getAsFile() : null;
								})
								.filter((file): file is File => {
									return Boolean(file);
								})
				).filter((file) => {
					return file.type.startsWith('image/');
				});
				if (
					clipboardFiles.length &&
					!transfer?.getData('text/html') &&
					!transfer?.getData('text/plain')?.trim()
				) {
					event.preventDefault();
					event.stopImmediatePropagation();
					const html: string[] = [];
					for (const file of clipboardFiles) {
						if (!file.size || file.size > imageLimits.inputBytes) {
							error.value = '剪贴板图片须为 1 字节～20 MiB，请选择合规本地文件。';
							continue;
						}
						const task = images.add(
							kind(),
							file,
							file.name || '粘贴图片',
							lossless.value,
						);
						const image = document.createElement('img');
						image.src = task.src;
						image.alt = task.name;
						image.style.maxWidth = '100%';
						html.push(image.outerHTML);
					}
					clipboardFiles = [];
					if (html.length) {
						value.undoManager.transact(() => {
							return value.insertContent(html.join(''));
						});
						publish(value.getContent());
						queueMicrotask(refresh);
					}
				}
			},
			true,
		);
		value.on('init', () => {
			releaseDialog = configureImageDialog(value.windowManager, {
				getLossless: () => {
					return lossless.value;
				},
				setLossless: (enabled) => {
					lossless.value = enabled;
				},
			});
			fallback = observePreviewImages(value.getBody(), {
				editor: true,
				replace: replaceImage,
			});
			queueMicrotask(refresh);
		});
		editor.on('SetContent undo redo', () => {
			return queueMicrotask(refresh);
		});
	}
	onBeforeUnmount(() => {
		disposed = true;
		releaseDialog?.();
		fallback?.release();
		editor = undefined;
	});
	return {
		images,
		takeover,
		replaceSource,
		lossless,
		error,
		input,
		visible,
		hasStatus,
		hooks,
		bind,
		choose,
		selected,
		retry,
	};
}
