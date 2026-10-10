import { expect, test } from '@jest/globals';
import { cleanArticleHtml } from '../src/component/editor/sanitize-html';
import { inspectClipboard } from '../src/component/editor/clipboard';
import { sanitizePreviewHtml } from '../src/component/preview/preview-document';
import fixtures from '../../backend/test/fixtures/article-html.json';

test.each(fixtures)(
	'browser and preview clean $name without losing readable content',
	(fixture) => {
		const result = cleanArticleHtml(fixture.html);
		const document = new DOMParser().parseFromString(result.html, 'text/html');
		for (const text of fixture.text) {
			expect(document.body.textContent).toContain(text);
		}
		for (const selector of fixture.present) {
			expect(document.querySelector(selector)).not.toBeNull();
		}
		for (const selector of fixture.absent) {
			expect(document.querySelector(selector)).toBeNull();
		}
		for (const notice of fixture.notices) {
			expect(result.notices).toContain(notice);
		}
		expect(cleanArticleHtml(result.html).html).toBe(result.html);
		const preview = new DOMParser().parseFromString(
			sanitizePreviewHtml(fixture.html),
			'text/html',
		);
		for (const selector of fixture.present) {
			expect(preview.querySelector(selector)).not.toBeNull();
		}
		for (const text of fixture.text) {
			expect(preview.body.textContent).toContain(text);
		}
		for (const selector of fixture.absent) {
			expect(preview.querySelector(selector)).toBeNull();
		}
	},
);

test('typography and fractional paragraph spacing survive repeated cleaning', () => {
	const result = cleanArticleHtml(
		fixtures.find((fixture) => {
			return fixture.name === 'typography';
		})!.html,
	);
	const heading = new DOMParser().parseFromString(result.html, 'text/html').querySelector('h2')!;
	expect(heading.style.fontSize).toBe('24px');
	expect(heading.style.lineHeight).toBe('2em');
	expect(heading.style.marginBottom).toBe('12.5px');
	expect(heading.style.textAlign).toBe('center');
	expect(heading.style.color).toBe('rgb(228, 113, 152)');
});

test.each([
	['<p>正文</p>', '正文', false, 'html'],
	['<p>正文</p>', '正文', true, 'text'],
	['<p>正文</p>', '<p>正文</p>', true, 'text'],
	['', '<h1>源码</h1>', false, 'html-source'],
	['', '普通文字 <3', false, 'text'],
] as const)('clipboard HTML %j and text %j use the right mode', (html, text, plain, source) => {
	const data = {
		getData: (type: string) => {
			return type === 'text/html' ? html : text;
		},
	} as DataTransfer;
	expect(inspectClipboard(data, plain).source).toBe(source);
});

test('clipboard binary images are identified without reading their bytes', () => {
	const data = {
		items: [{ type: 'image/png' }],
		getData: () => {
			return '';
		},
	} as unknown as DataTransfer;
	expect(inspectClipboard(data, false)).toEqual({ source: 'image', image: true });
});

test('clipboard image files are recognized when item metadata is unavailable', () => {
	const data = {
		files: [{ type: 'image/png' }],
		getData: () => {
			return '';
		},
	} as unknown as DataTransfer;
	expect(inspectClipboard(data, false)).toEqual({ source: 'image', image: true });
});
