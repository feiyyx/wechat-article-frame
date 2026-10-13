import {
	computed,
	onBeforeUnmount,
	ref,
	watch,
} from 'vue';
import type { Editor, RawEditorOptions } from 'tinymce';
import { useImageStore, type ImageKind, type ImageTask } from '../../store/image.store';
import { imageLimits, imageUrl } from '../../../../backend/app/lib/image-policy';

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
	let picker: ((url: string, metadata: { alt: string }) => void) | undefined;
	let pickerContext = images[kind()];
	let disposed = false;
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
	function refresh() {
		if (!editor?.initialized || editor.removed || disposed) {
			return;
		}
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
			publish(editor.getContent());
			editor.nodeChanged();
			editor.dispatch('change');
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
	function choose(callback?: typeof picker) {
		if (readonly() || !editor?.initialized) {
			return;
		}
		picker = callback;
		pickerContext = images[kind()];
		input.value?.click();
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
		const task = images.add(kind(), file, file.name.slice(0, 255), lossless.value);
		if (picker) {
			picker(task.src, { alt: task.name });
			picker = undefined;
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
	const hooks: Pick<
		RawEditorOptions,
		| 'file_picker_types'
		| 'file_picker_callback'
		| 'images_upload_handler'
		| 'image_uploadtab'
		| 'setup'
	> = {
		setup: bind,
		file_picker_types: 'image',
		file_picker_callback: (callback) => {
			return choose(callback);
		},
		// One local picker owns uploads. This hook also supports TinyMCE's Blob flow,
		// without enabling automatic paste takeover (C15).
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
		image_uploadtab: false,
	};
	function bind(value: Editor) {
		if (editor === value) {
			return;
		}
		editor = value;
		// TinyMCE scans even with automatic_uploads=false and otherwise creates a
		// second Blob URL, then serializes it as data:. Keep managed files in our
		// single pipeline so their recovery bytes and replacement source stay paired.
		const filter = () => {
			value.editorUpload.addFilter((image) => {
				return !images[kind()].tasks.some((task) => {
					return task.src === image.getAttribute('src');
				});
			});
		};
		if (value.editorUpload) {
			filter();
		} else {
			value.on('PreInit', filter);
		}
		editor.on('SetContent undo redo', () => {
			return queueMicrotask(refresh);
		});
	}
	onBeforeUnmount(() => {
		disposed = true;
		editor = undefined;
	});
	return {
		images,
		lossless,
		error,
		input,
		visible,
		hooks,
		bind,
		choose,
		selected,
		retry,
	};
}
