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
