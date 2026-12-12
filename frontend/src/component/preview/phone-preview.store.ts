import {
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
} from 'vue';
import { usePreviewSettingsStore } from '../../store/preview.store';
import { sanitizePreviewHtml } from './preview-document';
import { useArticleCopy, type CopySession } from '../editor/article-copy.store';
import { prepareArticleClipboard, readArticleSelection } from '../editor/article-output';
import { copyEventBody } from '../editor/copy-clipboard';
import { observePreviewImages } from './preview-images';

import type { Editor } from 'tinymce';
import { focusBlock } from '../editor/editor-outline.store';
import { correspondingBlock } from './locate-block';
export interface PreviewContent {
	editor?: Editor;
	copySession?: CopySession;
	html: string;
	title: string;
	author: string;
	date: string;
	footer: string;
}

export function usePhonePreview(props: PreviewContent) {
	const settings = usePreviewSettingsStore();
	const locating = ref(false),
		locationNote = ref('');
	let reference = '';
	function toggleLocation() {
		locating.value = !locating.value;
		locationNote.value = '';
		reference = renderedHtml;
	}
	function locate(event: MouseEvent) {
		const editor = props.editor;
		const target = event.target as Element | null;
		if (
			!locating.value ||
			!editor ||
			!renderedBody ||
			!target?.closest ||
			!renderedBody.contains(target) ||
			target.closest('button') ||
			!renderedBody.ownerDocument.getSelection()?.isCollapsed
		) {
			return;
		}
		locating.value = false;
		if (
			!editor.removed &&
			!editor.mode.isReadOnly() &&
			reference === renderedHtml &&
			sanitizePreviewHtml(editor.getContent()) === renderedHtml
		) {
			const match = correspondingBlock(renderedBody, editor.getBody(), target);
			if (match && focusBlock(editor, match)) {
				locationNote.value = '已定位到编辑器中的对应段落。';
				return;
			}
		}
		locationNote.value = '预览内容已变化或无法确认段落，请刷新预览后重试。';
	}
	const copy = useArticleCopy(() => {
		return props.html;
	}, props.copySession);
	const frame = ref<HTMLIFrameElement>();
	const stage = ref<HTMLElement>();
	const scale = ref(1);
	let observer: ResizeObserver | undefined;
	let fitRequest: number | undefined;
	let disposed = false;
	let releaseDocument: (() => void) | undefined;
	let renderedBody: HTMLElement | undefined;
	let renderedHtml = '';
	let images: ReturnType<typeof observePreviewImages> | undefined;

	function fit() {
		if (stage.value?.clientWidth) {
			scale.value = Math.min(1, stage.value.clientWidth / (settings.device.width + 20));
		}
	}
	function updateBody() {
		const doc = frame.value?.contentDocument;
		const body = doc?.querySelector<HTMLElement>('.article-body');
		if (disposed || !body) {
			return;
		}
		// Only the article body changes; iframe, reading container and scroll offset stay intact.
		const html = sanitizePreviewHtml(props.html);
		if (renderedBody !== body || renderedHtml !== html) {
			images?.release();
			images = observePreviewImages(body);
			body.innerHTML = html;
			renderedBody = body;
			renderedHtml = html;
			images.refresh();
		}
	}
	function updateMetadata() {
		const doc = frame.value?.contentDocument;
		if (disposed || !doc) {
			return;
		}
		const fields: readonly [string, string][] = [
			['.article-title', props.title],
			['.article-author', props.author],
			['.article-date', props.date],
			['.article-footer', props.footer],
		];
		for (const [selector, text] of fields) {
			const element = doc?.querySelector(selector);
			if (element) {
				element.textContent = text;
			}
		}
	}
	function loaded() {
		releaseDocument?.();
		updateBody();
		updateMetadata();
		const doc = frame.value?.contentDocument;
		if (!doc) {
			return;
		}
		function copySelection(event: ClipboardEvent) {
			const body = doc!.querySelector<HTMLElement>('.article-body');
			if (body) {
				const selection = readArticleSelection(body, doc!.getSelection());
				if (selection) {
					copy.receive(
						copyEventBody(
							event,
							prepareArticleClipboard(
								selection.html,
								selection.inline ? 'inline' : 'document',
							),
						),
					);
				}
			}
		}
		// A readonly preview keeps article links from navigating away from the draft.
		function preventNavigation(event: MouseEvent) {
			const target = event.target;
			if (
				target &&
				'closest' in target &&
				typeof target.closest === 'function' &&
				target.closest('a')
			) {
				event.preventDefault();
			}
		}
		doc.addEventListener('copy', copySelection);
		doc.addEventListener('click', preventNavigation);
		doc.addEventListener('click', locate);
		releaseDocument = () => {
			doc.removeEventListener('copy', copySelection);
			doc.removeEventListener('click', preventNavigation);
			doc.removeEventListener('click', locate);
		};
	}
	watch(() => {
		return props.html;
	}, updateBody);
	watch(
		[
			() => {
				return props.title;
			},
			() => {
				return props.author;
			},
			() => {
				return props.date;
			},
			() => {
				return props.footer;
			},
		],
		updateMetadata,
	);
	watch(
		() => {
			return settings.deviceId;
		},
		fit,
		{ flush: 'post' },
	);
	onMounted(() => {
		fit();
		if (typeof ResizeObserver !== 'undefined' && stage.value) {
			// Apply scale outside the observer delivery; scaling also changes the stage height.
			observer = new ResizeObserver(() => {
				if (fitRequest !== undefined) {
					return;
				}
				fitRequest = requestAnimationFrame(() => {
					fitRequest = undefined;
					fit();
				});
			});
			observer.observe(stage.value);
		}
	});
	onBeforeUnmount(() => {
		disposed = true;
		releaseDocument?.();
		images?.release();
		observer?.disconnect();
		if (fitRequest !== undefined) {
			cancelAnimationFrame(fitRequest);
		}
	});
	function selectDevice(event: Event) {
		if (event.target instanceof HTMLSelectElement) {
			settings.selectDevice(event.target.value);
		}
	}
	return {
		locating,
		locationNote,
		toggleLocation,
		copy,
		settings,
		frame,
		stage,
		scale,
		loaded,
		selectDevice,
	};
}
