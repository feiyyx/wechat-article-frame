import { JSDOM } from 'jsdom';
import { createArticleHtmlCleaner } from './article-html';

// Future write/import businesses call this boundary independently of the browser.
export function sanitizeArticleHtml(html: string) {
	const dom = new JSDOM('');
	try {
		return createArticleHtmlCleaner(dom.window)(html);
	} finally {
		dom.window.close();
	}
}
