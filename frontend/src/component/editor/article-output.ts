import {
	articleBodyStyle,
	articleElementStyles,
	articleStyleVersion,
} from '../../../../backend/app/lib/article-style';
import { imagePlacements, type ImagePlacement } from './image-placements';
import { normalizeImportedHtml } from './normalize-html';
import { cleanArticleHtml } from './sanitize-html';

// Our own copies wrap the body in one extra container so that a receiver without the
// editor's stylesheet (the WeChat editor) still sees the article typography. Pasting
// that container back would nest one more layer per round, so it is versioned and
// stripped before any normalisation. External `section/div/span` elements carry no
// marker and stay author content.
export const clipboardShellAttribute = 'data-wf-clipboard';
export const clipboardShellVersion = 1;

export type ArticleClipboardWrap = 'document' | 'inline' | 'fragment';

export interface ArticleClipboardBody {
	html: string;
	text: string;
	imageCount: number;
	styleVersion: number;
}

export interface ArticleSelection {
	html: string;
	inline: boolean;
}

const textBlocks = /^(p|h[1-6]|div|section|blockquote|pre|figure|figcaption|ul|ol|table|tr)$/;

// Copying part of one of these blocks is a sentence-level copy: the result must stay
// inline so it can be pasted into "前｜后" without splitting the paragraph.
const inlineBlocks = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'figcaption', 'td', 'th']);

function isTextBlock(node: Node | null): boolean {
	return !!node && node.nodeType === 1 && textBlocks.test((node as Element).localName);
}

function setStyles(element: HTMLElement, styles: Readonly<Record<string, string>>) {
	for (const [name, declaration] of Object.entries(styles)) {
		const important = declaration.endsWith(' !important');
		element.style.setProperty(
			name,
			declaration.replace(/ !important$/, ''),
			important ? 'important' : '',
		);
	}
}

function plainText(node: Node, preserveWhitespace = false): string {
	if (node.nodeType === 3) {
		const text = node.textContent ?? '';
		if (
			!preserveWhitespace &&
			!text.trim() &&
			(isTextBlock(node.previousSibling) || isTextBlock(node.nextSibling))
		) {
			return '';
		}
		return preserveWhitespace ? text : text.replace(/[\t\r\n ]+/g, ' ');
	}
	const element = node.nodeType === 1 ? (node as HTMLElement) : undefined;
	const tag = element?.localName;
	if (tag === 'br') {
		return '\n';
	}
	if (tag === 'hr') {
		return '\n——\n';
	}
	if (tag === 'ol' || tag === 'ul') {
		let number = Number(element!.getAttribute('start') ?? 1);
		return (
			'\n' +
			Array.from(element!.children)
				.map((item) => {
					if (item.localName !== 'li') {
						return plainText(item);
					}
					number = Number(item.getAttribute('value') ?? number);
					const marker = tag === 'ol' ? `${number++}. ` : '• ';
					return (
						marker +
						Array.from(item.childNodes)
							.map((child) => {
								return plainText(child);
							})
							.join('')
							.trim() +
							'\n'
					);
				})
				.join('')
		);
	}
	if (tag === 'tr') {
		return (
			'\n' +
			Array.from(element!.children)
				.map((cell) => {
					return plainText(cell).trim();
				})
				.join('\t') +
				'\n'
		);
	}
	const text = Array.from(node.childNodes)
		.map((child) => {
			return plainText(child, preserveWhitespace || tag === 'pre');
		})
		.join('');
	return tag && textBlocks.test(tag)
		? `${text.startsWith('\n') ? '' : '\n'}${text}${text.endsWith('\n') ? '' : '\n'}`
		: text;
}

// Image bytes and addresses never enter the clipboard; each image becomes one literal
// placeholder so the author can re-add it in the target editor in order.
function replaceImages(root: DocumentFragment): number {
	const imageLinks = Array.from(root.querySelectorAll('a')).filter((link) => {
		return !!link.querySelector('img');
	});
	const images = Array.from(root.querySelectorAll('img'));
	for (const image of images) {
		image.replaceWith(document.createTextNode('[图片]'));
	}
	for (const link of imageLinks) {
		link.replaceWith(...link.childNodes);
	}
	return images.length;
}

// Transform an inert snapshot, never the editor/preview DOM or its saved model.
export function prepareArticleClipboard(
	html: string,
	wrap: ArticleClipboardWrap = 'document',
	collect?: (rows: ImagePlacement[]) => void,
): ArticleClipboardBody {
	const template = document.createElement('template');
	template.innerHTML = html;
	template.content
		.querySelectorAll('[data-mce-bogus="all"],[data-mce-type="bookmark"]')
		.forEach((node) => {
			node.remove();
		});
	collect?.(imagePlacements(template.content));
	const imageCount = replaceImages(template.content);
	template.innerHTML = cleanArticleHtml(
		normalizeImportedHtml(template.innerHTML, { standalone: wrap === 'document' }),
	).html;
	const root = document.createElement(wrap === 'document' ? 'section' : 'span');
	if (wrap !== 'fragment') {
		root.setAttribute(clipboardShellAttribute, String(clipboardShellVersion));
		root.setAttribute('data-wf-selection', wrap === 'document' ? 'block' : 'inline');
	}
	root.append(template.content);
	if (wrap !== 'document') {
		// Inline and fragment output already carries the author's own inline styles.
		// Adding the body defaults would fight the paragraph it is pasted into.
		return {
			html: wrap === 'inline' ? root.outerHTML : root.innerHTML,
			text: plainText(root)
				.replaceAll('\u00a0', ' ')
				.replace(/^\n+|\n+$/g, ''),
			imageCount,
			styleVersion: articleStyleVersion,
		};
	}
	setStyles(root, articleBodyStyle);
	const elements = Array.from(root.querySelectorAll<HTMLElement>('*'));
	const explicit = elements.map((element) => {
		return element.style.cssText;
	});
	// Inline inherit prevents a receiver's paragraph/span defaults from replacing the
	// article's typography, without repeatedly multiplying relative font sizes.
	const inherited = [
		'font-family',
		'font-size',
		'font-weight',
		'font-style',
		'line-height',
		'color',
		'text-align',
		'letter-spacing',
		'text-indent',
		'white-space',
	];
	for (const element of elements) {
		for (const property of inherited) {
			element.style.setProperty(property, 'inherit');
		}
	}
	for (const [selector, styles] of articleElementStyles) {
		for (const element of root.querySelectorAll<HTMLElement>(selector)) {
			setStyles(element, styles);
		}
	}
	for (const [index, element] of elements.entries()) {
		const original = document.createElement('span');
		original.style.cssText = explicit[index]!;
		for (const property of Array.from(original.style)) {
			element.style.setProperty(
				property,
				original.style.getPropertyValue(property),
				original.style.getPropertyPriority(property),
			);
		}
	}
	return {
		html: root.outerHTML,
		text: plainText(root)
			.replaceAll('\u00a0', ' ')
			.replace(/^\n+|\n+$/g, ''),
		imageCount,
		styleVersion: articleStyleVersion,
	};
}

// Remove only the layers this application generated, deepest first. Called before the
// normal paste cleanup, which would otherwise drop the marker attribute and keep the
// container as if the author had written it.
export function unwrapOwnClipboard(html: string): string {
	if (!html.includes(clipboardShellAttribute)) {
		return html;
	}
	const template = document.createElement('template');
	template.innerHTML = html;
	const shells = Array.from(
		template.content.querySelectorAll(`[${clipboardShellAttribute}]`),
	).reverse();
	for (const shell of shells) {
		shell.replaceWith(...Array.from(shell.childNodes));
	}
	return template.innerHTML;
}

function enclosingBlock(node: Node, root: HTMLElement): HTMLElement | null {
	let current = node.nodeType === 1 ? (node as Element) : node.parentElement;
	while (current && current !== root) {
		if (inlineBlocks.has(current.localName)) {
			return current as HTMLElement;
		}
		current = current.parentElement;
	}
	return null;
}

function covers(outer: Range, inner: Range): boolean {
	return (
		outer.compareBoundaryPoints(Range.START_TO_START, inner) <= 0 &&
		outer.compareBoundaryPoints(Range.END_TO_END, inner) >= 0
	);
}

export function selectionCovers(root: HTMLElement, selection: Selection | null): boolean {
	if (!selection || selection.isCollapsed || !selection.rangeCount) {
		return false;
	}
	const whole = root.ownerDocument.createRange();
	whole.selectNodeContents(root);
	for (let index = 0; index < selection.rangeCount; index++) {
		if (!covers(selection.getRangeAt(index), whole)) {
			return false;
		}
	}
	return true;
}

// Keep partial selections' enclosing inline styles, while clipping preview selections
// to the body so that phone chrome and publication metadata cannot enter the output.
// A selection inside one block is reported as inline: it must not carry a paragraph
// wrapper into the middle of another sentence.
export function readArticleSelection(
	root: HTMLElement,
	selection: Selection | null,
): ArticleSelection | null {
	if (!selection || selection.isCollapsed) {
		return null;
	}
	const boundary = root.ownerDocument.createRange();
	boundary.selectNodeContents(root);
	let html = '';
	let inline = true;
	let found = false;
	for (let index = 0; index < selection.rangeCount; index++) {
		const range = selection.getRangeAt(index).cloneRange();
		if (!range.intersectsNode(root)) {
			continue;
		}
		if (range.compareBoundaryPoints(Range.START_TO_START, boundary) < 0) {
			range.setStart(boundary.startContainer, boundary.startOffset);
		}
		if (range.compareBoundaryPoints(Range.END_TO_END, boundary) > 0) {
			range.setEnd(boundary.endContainer, boundary.endOffset);
		}
		if (range.collapsed) {
			continue;
		}
		const block = enclosingBlock(range.startContainer, root);
		const wholeBlock = block && block.contains(range.endContainer);
		if (!block || !wholeBlock) {
			inline = false;
		} else {
			const blockRange = root.ownerDocument.createRange();
			blockRange.selectNodeContents(block);
			if (covers(range, blockRange)) {
				inline = false;
			}
		}
		// Stop at the block that contains the selection: its formatting belongs to the
		// target paragraph, not to the copied sentence.
		const stop = inline && block ? block : root;
		let fragment: Node = range.cloneContents();
		let context = range.commonAncestorContainer;
		context = context.nodeType === 1 ? context : context.parentNode!;
		while (context !== stop && stop.contains(context) && context !== root) {
			const wrapper = context.cloneNode(false);
			wrapper.appendChild(fragment);
			fragment = wrapper;
			context = context.parentNode!;
		}
		const container = root.ownerDocument.createElement('div');
		container.append(fragment);
		html += container.innerHTML;
		found = true;
	}
	return found && html ? { html, inline } : null;
}
