import type { Editor, RawEditorOptions } from 'tinymce';
import { articleContentStyle } from './content-style';
import { normalizeImportedHtml, normalizePastedHtml } from './normalize-html';
import { paragraphSpacingFormats, registerParagraphSpacing } from './paragraph-spacing';
import { cleanArticleHtml } from './sanitize-html';
import { inspectClipboard, type ClipboardInfo } from './clipboard';
import type { HtmlNotice } from '../../../../backend/app/lib/article-html';
import { registerEditorCopy, type CopyResult } from './copy-clipboard';
import { unwrapOwnClipboard } from './article-output';

export type PasteReport = { source?: ClipboardInfo['source']; notices: HtmlNotice[] };
export interface ImageEditorHooks extends Partial<RawEditorOptions> {
	preparePaste?: (html: string) => string;
	prepareContent?: (html: string) => string;
}

function replacesWholeBlock(editor: Editor): boolean {
	const range = editor.selection.getRng();
	const body = editor.getBody();
	const block =
		editor.dom.getParent(range.startContainer, 'p,h1,h2,h3,h4,h5,h6', body) ??
		(range.startContainer === body ? body : null);
	if (!block || !block.contains(range.endContainer)) {
		return false;
	}
	return (
		editor.dom.isEmpty(block) ||
		(!editor.selection.isCollapsed() && range.toString() === block.textContent)
	);
}

export const editorAssetRoot = '/assets/tinymce';
export function createEditorOptions(
	preservePasteBackground = () => {
		return false;
	},
	recognizeWechatTitle = () => {
		return true;
	},
	report = (_result: PasteReport) => {
	},
	reportCopy = (_result: CopyResult) => {
	},
	images?: ImageEditorHooks,
): RawEditorOptions {
	let clipboard: ClipboardInfo | undefined;
	return {
		base_url: editorAssetRoot,
		suffix: '.min',
		language: 'zh-CN',
		language_url: `${editorAssetRoot}/langs/zh-CN.js`,
		skin_url: `${editorAssetRoot}/skins/ui/oxide`,
		content_css: `${editorAssetRoot}/skins/content/default/content.min.css`,
		height: 540,
		menubar: 'edit insert format table tools',
		plugins: 'lists link image table wordcount code',
		toolbar: [
			'undo redo | blocks fontsize | bold italic underline strikethrough | forecolor backcolor',
			'alignleft aligncenter alignright alignjustify | lineheight paragraphbefore paragraphafter',
			'bullist numlist blockquote | link unlink hr image table | removeformat pastetext code',
		],
		toolbar_mode: 'wrap',
		block_formats:
			'正文段落=p;一级标题=h1;二级标题=h2;三级标题=h3;四级标题=h4;五级标题=h5;六级标题=h6',
		font_size_formats: '12px 14px 16px 18px 20px 24px 28px 32px 36px 48px',
		font_size_input_default_unit: 'px',
		line_height_formats: '1 1.2 1.4 1.5 1.6 1.8 2 2.5 3',
		formats: paragraphSpacingFormats,
		promotion: false,
		convert_urls: false,
		entity_encoding: 'raw',
		automatic_uploads: false,
		paste_data_images: true,
		paste_as_text: false,
		// Keep inline formatting from browser HTML; TinyMCE's XSS filter remains enabled.
		paste_webkit_styles: 'all',
		paste_preprocess: (editor, event) => {
			// Strip this application's own clipboard container before the usual cleanup:
			// the cleanup drops the marker attribute and would keep the layer as content.
			const source = unwrapOwnClipboard(event.content);
			const cleaned = cleanArticleHtml(
				normalizePastedHtml(images?.preparePaste?.(source) ?? source, {
					preserveBackground: preservePasteBackground(),
					internal: event.internal,
					recognizeWechatTitle: recognizeWechatTitle(),
					standalone: editor.initialized && replacesWholeBlock(editor),
				}),
			);
			event.content = cleaned.html;
			report({
				source: clipboard?.source,
				notices: [
					...new Set([
						...cleaned.notices,
						...(clipboard?.image ? ['temporary-image' as const] : []),
					]),
				],
			});
			clipboard = undefined;
		},
		setup: (editor) => {
			registerParagraphSpacing(editor);
			registerEditorCopy(editor, reportCopy);
			editor.on(
				'paste',
				(event) => {
					clipboard = inspectClipboard(
						event.clipboardData,
						editor.queryCommandState('mceTogglePlainTextPaste'),
					);
					report({ notices: clipboard.image ? ['temporary-image'] : [] });
				},
				true,
			);
			editor.on('BeforeSetContent', (event) => {
				// Raw undo levels already passed insertion sanitization. Preserve their
				// TinyMCE cache attributes so keyup does not see a false new edit and
				// discard the remaining redo levels. Unmatched raw input is still cleaned.
				if (
					event.format === 'raw' &&
					editor.undoManager?.data?.some((level) => {
						return (
							(level.type === 'complete'
								? level.content
								: level.fragments.join('')) === event.content
						);
					})
				) {
					event.content = images?.prepareContent?.(event.content) ?? event.content;
					return;
				}
				// TinyMCE uses this exact marker-only fragment while splitting an invalid
				// insertion context. Clipboard HTML was cleaned before it was generated.
				// Never preserve markers in document loads or arbitrary incoming HTML.
				if (
					event.selection &&
					event.set &&
					/^<span (?:id="mce_marker" data-mce-type="bookmark"|data-mce-type="bookmark" id="mce_marker")>(?:\uFEFF|&#(?:xFEFF|65279);)<\/span>$/i.test(
						event.content,
					)
				) {
					return;
				}
				if (event.format !== 'text') {
					const source = unwrapOwnClipboard(event.content);
					const cleaned = cleanArticleHtml(
						normalizeImportedHtml(source, {
							standalone: !event.selection,
						}),
					);
					event.content = images?.prepareContent?.(cleaned.html) ?? cleaned.html;
					if (!event.paste && (!event.selection || cleaned.notices.length)) {
						report({ notices: cleaned.notices });
					}
				}
			});
		},
		xss_sanitization: true,
		allow_script_urls: false,
		invalid_elements: 'script,iframe,object,embed,form,input,button,style,meta,link',
		content_style:
			articleContentStyle('body') +
			'\n[data-wf-image-failed] {display:none;} .preview-image-failure {display:block;padding:12px;border:1px dashed #bdc9c2;font-size:13px;} .preview-image-failure::before {content:attr(data-image-error);} .preview-image-failure button {margin:8px;cursor:pointer;} .preview-image-failure button::before {content:attr(aria-label);}',
	};
}
