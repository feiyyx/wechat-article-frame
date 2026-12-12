import { headingSelector } from '../editor/editor-outline.store';
const selector = `${headingSelector},p,li,pre,td,th,blockquote`;
function signature(element: HTMLElement) {
	const clone = element.cloneNode(true) as HTMLElement;
	clone.querySelectorAll('[data-mce-bogus]').forEach((node) => {
		return node.remove();
	});
	return [
		element.localName,
		clone.textContent?.replace(/\s+/g, ' ').trim(),
		...Array.from(clone.querySelectorAll('img'), (image) => {
			return image.getAttribute('src');
		}),
	].join('\n');
}
// Equal full block sequences disambiguate repeated titles and repeated sentences.
// Never guess the nearest paragraph after either side has changed.
export function correspondingBlock(preview: HTMLElement, editor: HTMLElement, hit: Element) {
	const block = hit.closest<HTMLElement>(selector);
	if (!block || !preview.contains(block)) {
		return;
	}
	const source = Array.from(preview.querySelectorAll<HTMLElement>(selector));
	const target = Array.from(editor.querySelectorAll<HTMLElement>(selector));
	if (
		source.length !== target.length ||
		source.some((node, index) => {
			return signature(node) !== signature(target[index]!);
		})
	) {
		return;
	}
	return target[source.indexOf(block)];
}
