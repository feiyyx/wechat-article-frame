import type { Editor, RawEditorOptions } from 'tinymce';
import { articleContentStyle } from './content-style';
import { normalizeImportedHtml, normalizePastedHtml } from './normalize-html';
import { paragraphSpacingFormats, registerParagraphSpacing } from './paragraph-spacing';

function replacesWholeBlock(editor: Editor): boolean {
  const range = editor.selection.getRng();
  const body = editor.getBody();
  const block =
    editor.dom.getParent(range.startContainer, 'p,h1,h2,h3,h4,h5,h6', body) ??
    (range.startContainer === body ? body : null);
  if (!block || !block.contains(range.endContainer)) return false;
  return (
    editor.dom.isEmpty(block) ||
    (!editor.selection.isCollapsed() && range.toString() === block.textContent)
  );
}

export const editorAssetRoot = '/assets/tinymce';
export function createEditorOptions(
  preservePasteBackground = () => false,
  recognizeWechatTitle = () => true,
): RawEditorOptions {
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
      event.content = normalizePastedHtml(event.content, {
        preserveBackground: preservePasteBackground(),
        internal: event.internal,
        recognizeWechatTitle: recognizeWechatTitle(),
        standalone: editor.initialized && replacesWholeBlock(editor),
      });
    },
    setup: (editor) => {
      registerParagraphSpacing(editor);
      editor.on('BeforeSetContent', (event) => {
        if (event.format !== 'text')
          event.content = normalizeImportedHtml(event.content, { standalone: !event.selection });
      });
    },
    xss_sanitization: true,
    allow_script_urls: false,
    invalid_elements: 'script,iframe,object,embed,form,input,button,style,meta,link',
    content_style: articleContentStyle('body'),
  };
}
