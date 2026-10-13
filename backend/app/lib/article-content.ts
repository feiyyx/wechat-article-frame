import { JSDOM } from 'jsdom';
import { createArticleHtmlCleaner, cleanArticleUrl } from './article-html';
import { ApiError } from './api-error';
import { imageReferenceError, type ImageResource } from './image-resource';

export function persistentArticleContent(html: string, resources: ImageResource[] = []): string {
	const dom = new JSDOM('');
	try {
		const template = dom.window.document.createElement('template');
		template.innerHTML = html;
		const sources = Array.from(template.content.querySelectorAll('img'), (image) => {
			return cleanArticleUrl(image.getAttribute('src') ?? '', true);
		});
		const failure = imageReferenceError(sources, resources);
		if (failure) {
			throw new ApiError(422, 'IMAGE_NOT_PERSISTED', failure);
		}
		const cleaned = createArticleHtmlCleaner(dom.window)(html).html;
		template.innerHTML = cleaned;
		const cleanedFailure = imageReferenceError(
			Array.from(template.content.querySelectorAll('img'), (image) => {
				return image.getAttribute('src') ?? '';
			}),
			resources,
		);
		if (cleanedFailure) {
			throw new ApiError(422, 'IMAGE_NOT_PERSISTED', cleanedFailure);
		}
		return cleaned;
	} finally {
		dom.window.close();
	}
}
