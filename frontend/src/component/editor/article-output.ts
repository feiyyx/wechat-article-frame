import {
	articleBodyStyle,
	articleElementStyles,
	articleStyleVersion,
} from '../../../../backend/app/lib/article-style';
import { normalizeImportedHtml } from './normalize-html';
import { cleanArticleHtml } from './sanitize-html';

export interface ArticleClipboardBody {
	html: string;
	text: string;
	imageCount: number;
	styleVersion: number;
}

const textBlocks = /^(p|h[1-6]|div|section|blockquote|pre|figure|figcaption|ul|ol|table|tr)$/;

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

// Transform an inert snapshot, never the editor/preview DOM or its saved model.
export function prepareArticleClipboard(html: string): ArticleClipboardBody {
	const template = document.createElement('template');
	template.innerHTML = html;
	template.content
		.querySelectorAll('[data-mce-bogus="all"],[data-mce-type="bookmark"]')
		.forEach((node) => {
			node.remove();
		});
	const imageLinks = Array.from(template.content.querySelectorAll('a')).filter((link) => {
		return !!link.querySelector('img');
	});
	const images = Array.from(template.content.querySelectorAll('img'));
	for (const image of images) {
		image.replaceWith(document.createTextNode('[图片]'));
	}
	for (const link of imageLinks) {
		link.replaceWith(...link.childNodes);
	}
	template.innerHTML = cleanArticleHtml(
		normalizeImportedHtml(template.innerHTML, { standalone: true }),
	).html;
	const root = document.createElement('section');
	root.append(template.content);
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
		imageCount: images.length,
		styleVersion: articleStyleVersion,
	};
}

// Keep partial selections' enclosing text styles, while clipping preview selections
// to the body so that phone chrome and publication metadata cannot enter the output.
export function selectedArticleHtml(root: HTMLElement, selection: Selection | null): string {
	if (!selection || selection.isCollapsed) {
		return '';
	}
	const boundary = root.ownerDocument.createRange();
	boundary.selectNodeContents(root);
	let html = '';
	for (let index = 0; index < selection.rangeCount; index++) {
		const range = selection.getRangeAt(index).cloneRange();
		if (!range.intersectsNode(root)) {
			continue;
		}
		if (range.compareBoundaryPoints(0, boundary) < 0) {
			range.setStart(boundary.startContainer, boundary.startOffset);
		}
		if (range.compareBoundaryPoints(2, boundary) > 0) {
			range.setEnd(boundary.endContainer, boundary.endOffset);
		}
		if (range.collapsed) {
			continue;
		}
		let fragment: Node = range.cloneContents();
		let context = range.commonAncestorContainer;
		context = context.nodeType === 1 ? context : context.parentNode!;
		while (context !== root && root.contains(context)) {
			const wrapper = context.cloneNode(false);
			wrapper.appendChild(fragment);
			fragment = wrapper;
			context = context.parentNode!;
		}
		const container = root.ownerDocument.createElement('div');
		container.append(fragment);
		html += container.innerHTML;
	}
	return html;
}
