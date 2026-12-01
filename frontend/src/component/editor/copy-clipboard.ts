import type { Editor } from 'tinymce';
import {
	prepareArticleClipboard,
	readArticleSelection,
	type ArticleClipboardBody,
} from './article-output';

export type CopyResult = { body: ArticleClipboardBody; error?: string };

// TinyMCE 8.9.3 recognizes this comment as an internal copy, preserving intentional
// backgrounds on re-paste. It is not a third MIME type and is removed before insertion.
const tinyClipboardMarker = '<!-- x-tinymce/html -->';

export async function writeArticleClipboard(body: ArticleClipboardBody): Promise<void> {
	if (!window.isSecureContext) {
		throw new Error('当前地址无法自动复制，请使用 HTTPS 或本机地址，或在下方手动复制。');
	}
	if (
		!navigator.clipboard?.write ||
		typeof ClipboardItem === 'undefined' ||
		(ClipboardItem.supports && !ClipboardItem.supports('text/html'))
	) {
		throw new Error('浏览器不支持带格式复制，请在下方手动复制正文或纯文本。');
	}
	await navigator.clipboard.write([
		new ClipboardItem({
			'text/html': new Blob([tinyClipboardMarker, body.html], { type: 'text/html' }),
			'text/plain': new Blob([body.text], { type: 'text/plain' }),
		}),
	]);
}

export function copyEventBody(event: ClipboardEvent, body: ArticleClipboardBody): CopyResult {
	// Cancel first: even if the browser refuses writes, it must not copy original images.
	event.preventDefault();
	try {
		if (!event.clipboardData) {
			throw new Error('missing-clipboard');
		}
		event.clipboardData.clearData();
		event.clipboardData.setData('text/html', tinyClipboardMarker + body.html);
		event.clipboardData.setData('text/plain', body.text);
		return { body };
	} catch {
		try {
			event.clipboardData?.clearData();
		} catch {
			// The default copy remains cancelled even if the transfer is unwritable.
		}
		return { body, error: '浏览器未允许本次复制，请在下方手动复制正文或纯文本。' };
	}
}

export function registerEditorCopy(editor: Editor, report: (result: CopyResult) => void) {
	editor.on(
		'copy',
		(event) => {
			const root = editor.getBody();
			const cell = root.querySelector('td[data-mce-selected],th[data-mce-selected]');
			const selection = cell
				? null
				: readArticleSelection(root, editor.getDoc().getSelection());
			const html = selection?.html || editor.selection.getContent({ contextual: true });
			if (html) {
				report(
					copyEventBody(
						event,
						prepareArticleClipboard(html, selection?.inline ? 'inline' : 'document'),
					),
				);
			}
		},
		true,
	);
}
