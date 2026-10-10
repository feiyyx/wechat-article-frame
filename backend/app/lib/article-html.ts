import createDOMPurify, { type WindowLike } from 'dompurify';

export const articleTags =
	'p h1 h2 h3 h4 h5 h6 br hr span strong b em i u s del sub sup blockquote ul ol li a img table thead tbody tfoot tr td th caption div section pre code figure figcaption'.split(
		' ',
	);
const attributes: Record<string, string[]> = {
	a: ['href', 'target', 'rel'],
	img: ['src', 'alt', 'width', 'height'],
	td: ['colspan', 'rowspan'],
	th: ['colspan', 'rowspan'],
	ol: ['start'],
	li: ['value'],
};
const styles = new Set(
	'color background-color font-family font-size font-weight font-style text-decoration text-decoration-line text-align line-height letter-spacing text-indent margin margin-top margin-bottom margin-left margin-right padding padding-top padding-bottom padding-left padding-right border border-left border-right border-top border-bottom border-color border-width border-style border-collapse width max-width height vertical-align white-space display'.split(
		' ',
	),
);
export type HtmlNotice =
	'unsafe' | 'styles' | 'layout' | 'table' | 'temporary-image' | 'missing-image';
export type CleanArticleHtml = { html: string; notices: HtmlNotice[] };

export function cleanArticleUrl(input: string, image = false): string {
	const value = input.trim().replace(/\p{Cc}/gu, '');
	if (image && /^data:image\/(png|jpeg|gif|webp|avif);base64,[a-z0-9+/=\s]+$/i.test(value)) {
		return value;
	}
	if (image && /^blob:https?:\/\//i.test(value)) {
		return value;
	}
	try {
		const protocol = new URL(value, 'https://article.invalid/').protocol;
		if (
			value &&
			(['https:', 'http:'].includes(protocol) ||
				(!image && ['mailto:', 'tel:'].includes(protocol)))
		) {
			return value;
		}
	} catch {
		/* Invalid addresses are removed below. */
	}
	return '';
}

// This module is browser-safe: the frontend bundles it; the backend supplies its own DOM.
// The backend adapter supplies an isolated DOM with scripts and resource loading disabled.
export function createArticleHtmlCleaner(window: WindowLike) {
	const document = window.document!;
	const purify = createDOMPurify(window);
	let notices = new Set<HtmlNotice>();
	const config = {
		ALLOWED_TAGS: articleTags,
		ALLOWED_ATTR: ['style', 'title', 'bgcolor', ...new Set(Object.values(attributes).flat())],
		ALLOW_DATA_ATTR: false,
		ALLOW_ARIA_ATTR: false,
		ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.:-]|$))/i,
		ADD_FORBID_CONTENTS: [
			'script',
			'style',
			'iframe',
			'object',
			'embed',
			'template',
			'svg',
			'math',
		],
	};
	purify.addHook('uponSanitizeElement', (_node, event) => {
		if (['style', 'link'].includes(event.tagName)) {
			notices.add('styles');
		}
		if (
			!articleTags.includes(event.tagName) &&
			!['body', '#text', 'meta'].includes(event.tagName)
		) {
			notices.add('unsafe');
		}
	});
	purify.addHook('uponSanitizeAttribute', (node, event) => {
		const name = event.attrName;
		if (!['style', 'title', 'bgcolor', ...(attributes[node.localName] ?? [])].includes(name)) {
			event.keepAttr = false;
			if (name.startsWith('on') || name === 'srcdoc') {
				notices.add('unsafe');
			}
			if (name === 'class') {
				notices.add('styles');
			}
			return;
		}
		if (name === 'bgcolor') {
			const color = document.createElement('span').style;
			color.color = event.attrValue;
			event.attrValue = color.color;
			event.keepAttr = !!event.attrValue;
		} else if (name === 'href' || name === 'src') {
			if (name === 'src' && /^(data:|blob:|webkit-fake-url:)/i.test(event.attrValue.trim())) {
				notices.add('temporary-image');
			}
			event.attrValue = cleanArticleUrl(event.attrValue, name === 'src');
			event.keepAttr = !!event.attrValue;
			if (!event.keepAttr) {
				notices.add('unsafe');
			}
		} else if (name === 'target') {
			event.keepAttr = ['_blank', '_self'].includes(event.attrValue);
		} else if (['width', 'height', 'colspan', 'rowspan', 'start', 'value'].includes(name)) {
			event.keepAttr = /^\d{1,4}$/.test(event.attrValue) && Number(event.attrValue) <= 4096;
		} else if (name === 'style') {
			const source = document.createElement('span').style;
			const result = document.createElement('span').style;
			source.cssText = event.attrValue;
			if (event.attrValue.trim() && !source.length) {
				notices.add('styles');
			}
			for (const property of Array.from(source)) {
				if (property === 'background' && source.backgroundColor) {
					result.backgroundColor = source.backgroundColor;
					if (source.backgroundImage && source.backgroundImage !== 'none') {
						notices.add('styles');
					}
					continue;
				}
				const value = source.getPropertyValue(property).trim();
				const layout =
					['position', 'float', 'transform', 'display', 'width', 'height'].includes(
						property,
					) && !['none', 'static', 'auto'].includes(value);
				const allowed =
					styles.has(property) &&
					!/url\s*\(|expression\s*\(|var\s*\(|[\\@]/i.test(value) &&
					(property !== 'display' ||
						['block', 'inline', 'inline-block'].includes(value)) &&
						(!['width', 'max-width', 'height'].includes(property) ||
							['img', 'table', 'td', 'th'].includes(node.localName)) &&
							(property !== 'white-space' ||
								['normal', 'pre-wrap', 'pre-line'].includes(value));
				if (allowed) {
					result.setProperty(property, value);
				} else {
					notices.add(layout ? 'layout' : 'styles');
				}
			}
			event.attrValue = result.cssText;
			event.keepAttr = !!event.attrValue;
		}
	});
	purify.addHook('afterSanitizeAttributes', (node) => {
		if (node.localName === 'a' && node.getAttribute('target') === '_blank') {
			node.setAttribute('rel', 'noopener noreferrer');
		}
	});
	return (html: string): CleanArticleHtml => {
		notices = new Set();
		const template = document.createElement('template');
		template.innerHTML = purify.sanitize(html, config);
		for (const element of template.content.querySelectorAll<HTMLElement>('[bgcolor]')) {
			element.style.backgroundColor = element.getAttribute('bgcolor')!;
			element.removeAttribute('bgcolor');
		}
		for (const image of template.content.querySelectorAll('img')) {
			if (!image.getAttribute('src')) {
				const placeholder = document.createElement(image.parentElement ? 'span' : 'p');
				placeholder.textContent = `[图片未保留：${image.getAttribute('alt') || '地址不可用'}]`;
				image.replaceWith(placeholder);
				notices.add('missing-image');
			}
		}
		const tables = Array.from(template.content.querySelectorAll('table'));
		const complexTables = tables.filter((table) => {
			return (
				!!table.parentElement?.closest('table') ||
				!!table.querySelector(
					'table, [colspan]:not([colspan="1"]), [rowspan]:not([rowspan="1"])',
				) ||
				table.rows.length > 40 ||
				Array.from(table.rows).some((row) => {
					return row.cells.length > 8;
				})
			);
		});
		for (const table of complexTables.reverse()) {
			const replacement = document.createElement('div');
			for (const row of Array.from(table.rows)) {
				const paragraph = document.createElement('p');
				for (const [index, cell] of Array.from(row.cells).entries()) {
					if (index) {
						paragraph.append(document.createTextNode(' / '));
					}
					paragraph.append(...cell.childNodes);
				}
				replacement.append(paragraph);
			}
			const caption = table.querySelector('caption');
			if (caption) {
				replacement.prepend(...caption.childNodes);
			}
			table.replaceWith(replacement);
			notices.add('table');
		}
		const blocks = 'p,h1,h2,h3,h4,h5,h6,ul,ol,li,blockquote,table,div,section,pre,figure';
		for (const heading of template.content.querySelectorAll<HTMLElement>('h1,h2,h3,h4,h5,h6')) {
			for (const wrapper of Array.from(
				heading.querySelectorAll<HTMLElement>('div,section'),
			).reverse()) {
				if (!wrapper.querySelector(blocks)) {
					const span = document.createElement('span');
					span.style.cssText = wrapper.style.cssText;
					span.style.display ||= 'block';
					span.append(...wrapper.childNodes);
					wrapper.replaceWith(span);
				}
			}
			if (heading.querySelector(blocks)) {
				const block = document.createElement('div');
				block.style.cssText = heading.style.cssText;
				block.append(...heading.childNodes);
				heading.replaceWith(block);
				notices.add('layout');
			}
		}
		// Re-sanitize the generated structure too; no untrusted HTML is appended afterwards.
		return { html: purify.sanitize(template.innerHTML, config), notices: [...notices] };
	};
}
