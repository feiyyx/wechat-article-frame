import type { Editor, RawEditorOptions } from 'tinymce';

const spacingControls = [
  { name: 'paragraphbefore', label: '段前间距', property: 'margin-top' },
  { name: 'paragraphafter', label: '段后间距', property: 'margin-bottom' },
] as const;

export const paragraphSpacingFormats: RawEditorOptions['formats'] = Object.fromEntries(
  spacingControls.map(({ name, property }) => [
    name,
    {
      selector: 'p,h1,h2,h3,h4,h5,h6,li,td,th,div',
      styles: { [property]: '%value' },
      remove_similar: true,
    },
  ]),
);

export function registerParagraphSpacing(editor: Editor) {
  for (const { name, label, property } of spacingControls) {
    editor.ui.registry.addMenuButton(name, {
      text: label,
      tooltip: `${label}（作用于当前或选中的段落）`,
      fetch: (callback) => {
        // Native toolbar menus preserve the editor selection. Also retain it through dialogs.
        const bookmark = editor.selection.getBookmark(2, true);
        const apply = (value: string) => {
          editor.focus();
          editor.selection.moveToBookmark(bookmark);
          editor.undoManager.transact(() => {
            if (value) editor.formatter.apply(name, { value });
            else editor.formatter.remove(name, {}, undefined, true);
          });
          editor.nodeChanged();
        };
        callback([
          { type: 'menuitem', text: '恢复默认', onAction: () => apply('') },
          ...[0, 4, 8, 12, 16, 24, 32].map((pixels) => ({
            type: 'togglemenuitem' as const,
            text: `${pixels} px`,
            active: editor.formatter.match(name, { value: `${pixels}px` }),
            onAction: () => apply(`${pixels}px`),
          })),
          {
            type: 'menuitem',
            text: '自定义…',
            onAction: () => {
              const block = editor.dom.getParent(
                editor.selection.getNode(),
                'p,h1,h2,h3,h4,h5,h6,li,td,th,div',
              );
              const current = (block ? editor.dom.getStyle(block, property) : '') ?? '';
              editor.windowManager.open({
                title: `自定义${label}`,
                body: {
                  type: 'panel',
                  items: [
                    {
                      type: 'input',
                      name: 'pixels',
                      label: '间距（px，0～200）',
                      inputMode: 'decimal',
                    },
                  ],
                },
                initialData: { pixels: current.endsWith('px') ? current.slice(0, -2) : '' },
                buttons: [
                  { type: 'cancel', text: '取消' },
                  { type: 'submit', text: '应用', primary: true },
                ],
                onSubmit: (api) => {
                  const input = api.getData().pixels.trim();
                  const pixels = Number(input);
                  if (!/^\d+(?:\.\d+)?$/.test(input) || pixels > 200) {
                    editor.windowManager.alert('请输入 0～200 的数字，例如 16 或 12.5。');
                    return;
                  }
                  api.close();
                  apply(`${pixels}px`);
                },
              });
            },
          },
        ]);
      },
    });
  }
}
