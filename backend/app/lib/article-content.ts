import { JSDOM } from 'jsdom';
import { createArticleHtmlCleaner, cleanArticleUrl } from './article-html';
import { ApiError } from './api-error';

export function persistentArticleContent(html: string): string {
	const dom = new JSDOM('');
	try {
		const template = dom.window.document.createElement('template');
		template.innerHTML = html;
		for (const image of template.content.querySelectorAll('img')) {
			const source = cleanArticleUrl(image.getAttribute('src') ?? '', true);
			// Check before sanitization: file/temporary images must not disappear into a
			// successful save. Only external HTTP(S) images can persist before C14/C15.
			if (!/^https?:\/\//i.test(source)) {
				throw new ApiError(
					422,
					'IMAGE_NOT_PERSISTED',
					'本地、内嵌或临时图片尚未上传，当前不能保存含这些图片的文章。请先移除图片或保留草稿，图片上传将在后续开放。',
				);
			}
		}
		return createArticleHtmlCleaner(dom.window)(html).html;
	} finally {
		dom.window.close();
	}
}
