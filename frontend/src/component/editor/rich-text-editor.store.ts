import {
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
} from 'vue';
import type { Editor } from 'tinymce';
import { usePasteCleanup } from './paste-cleanup';
import { createEditorOptions, type ImageEditorHooks } from './editor-options';
import type { HtmlNotice } from '../../../../backend/app/lib/article-html';
import { useArticleCopy, type CopySession } from './article-copy.store';

const noticeMessages: Record<HtmlNotice, string> = {
	unsafe: '已移除不支持的标签、事件属性或危险地址。',
	styles: '外部样式表、类名和不支持的样式已移除，文字与支持的格式会保留。',
	layout: '复杂布局已改为普通顺序阅读，文字、链接和可用图片会保留；非法标题嵌套会改为普通块。',
	table: '复杂表格已转为逐行正文，合并单元格布局不保留。',
	'temporary-image': '图片正在自动接管，请查看图片处理状态；失败时可重试或选择本地文件。',
	'missing-image': '不可用的图片地址已移除并保留图片说明；请重新添加可访问的图片地址。',
};

export function useRichTextEditor(
	currentHtml: () => string,
	publish: (html: string) => void,
	reportReady: (editor: Editor) => void,
	reportError: (message: string) => void,
	imageHooks?: ImageEditorHooks,
	copySession?: CopySession,
) {
	const cleanup = usePasteCleanup(publish);
	const preservePasteBackground = ref(false);
	const recognizeWechatTitle = ref(true);
	const pasteMessage = ref('');
	watch(currentHtml, (html) => {
		cleanup.validate(html);
		const temporary = Array.from(
			new DOMParser().parseFromString(html, 'text/html').querySelectorAll('img'),
		).some((image) => {
			return /^(blob:|data:)/i.test(image.getAttribute('src') ?? '');
		});
		if (!temporary) {
			pasteMessage.value = pasteMessage.value
				.replace(noticeMessages['temporary-image'], '')
				.trim();
		}
	});
	const copy = useArticleCopy(currentHtml, copySession);
	const init = createEditorOptions(
		() => {
			return preservePasteBackground.value;
		},
		() => {
			return recognizeWechatTitle.value;
		},
		({ source, notices }) => {
			const introduction =
				source === 'html-source'
					? 'HTML 源码已作为文字粘贴，不会执行标签。'
					: source === 'text'
						? '已按纯文本粘贴，不带入源格式。'
						: source === 'html'
							? '已按 HTML 粘贴并保留支持的格式。'
							: '';
			pasteMessage.value = [
				introduction,
				...notices.map((notice) => {
					return noticeMessages[notice];
				}),
			]
				.filter(Boolean)
				.join(' ');
		},
		copy.receive,
		imageHooks,
	);
	const setup = init.setup;
	const {
		preparePaste: _preparePaste,
		prepareContent: _prepareContent,
		...options
	} = imageHooks ?? {};
	Object.assign(init, options, {
		setup: (editor: Editor) => {
			setup?.(editor);
			cleanup.register(editor);
			imageHooks?.setup?.(editor);
			cleanup.register(editor);
		},
	});
	const loading = ref(true);
	const error = ref('');
	let timeout: ReturnType<typeof setTimeout> | undefined;
	let alive = true;
	onMounted(() => {
		if (!loading.value) {
			return;
		}
		timeout = setTimeout(() => {
			error.value = '编辑器加载失败，请刷新页面重试。';
			loading.value = false;
			reportError(error.value);
		}, 12000);
	});
	onBeforeUnmount(() => {
		alive = false;
		clearTimeout(timeout);
	});
	function ready(_event: unknown, editor: Editor) {
		if (!alive) {
			editor.remove();
			return;
		}
		clearTimeout(timeout);
		loading.value = false;
		error.value = '';
		const html = editor.getContent();
		if (html !== currentHtml()) {
			publish(html);
		}
		reportReady(editor);
	}
	function updateBackground(event: Event) {
		if (event.target instanceof HTMLInputElement) {
			preservePasteBackground.value = event.target.checked;
		}
	}
	function updateHeadingRecognition(event: Event) {
		if (event.target instanceof HTMLInputElement) {
			recognizeWechatTitle.value = event.target.checked;
		}
	}
	return {
		cleanup,
		copy,
		init,
		loading,
		error,
		preservePasteBackground,
		recognizeWechatTitle,
		ready,
		updateBackground,
		updateHeadingRecognition,
		pasteMessage,
	};
}
