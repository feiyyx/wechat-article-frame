import { expect, test } from '@jest/globals';
import { outlineHeadings } from '../src/component/editor/editor-outline.store';
test('W04 reads live headings, including skips, missing labels and repeats, without writing markers', () => {
	const root = document.createElement('div');
	expect(outlineHeadings(root)).toEqual([]);
	root.innerHTML = '<h1>首篇</h1><h4>小节</h4><h4>小节</h4><h6></h6>';
	const original = root.innerHTML;
	const headings = outlineHeadings(root);
	expect(
		headings.map((item) => {
			return item.title;
		}),
	).toEqual(['首篇', '小节', '小节（2）', '未命名标题']);
	expect(headings[2]!.node).toBe(root.children[2]);
	expect(root.innerHTML).toBe(original);
});

test('W05 resolves repeated text in the second same-name chapter and rejects a stale sequence', async () => {
	const { correspondingBlock } = await import('../src/component/preview/locate-block');
	const preview = document.createElement('div');
	preview.innerHTML = '<h2>章节</h2><p>相同句</p>'.repeat(2);
	const editor = preview.cloneNode(true) as HTMLElement;
	expect(correspondingBlock(preview, editor, preview.lastElementChild!)).toBe(
		editor.lastElementChild,
	);
	editor.children[1]!.textContent = '新文字';
	expect(correspondingBlock(preview, editor, preview.lastElementChild!)).toBeUndefined();
});
