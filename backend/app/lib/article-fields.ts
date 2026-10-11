import type { ArticleDocument, ArticleInput } from './article-document';

// Project already validated documents to editable fields without loading the validator in views.
export function articleInput(document: ArticleDocument): ArticleInput {
	return {
		formatVersion: document.formatVersion,
		type: document.type,
		name: document.name,
		title: document.title,
		summary: document.summary,
		author: document.author,
		previewDate: document.previewDate,
		content: document.content,
		styleVersion: document.styleVersion,
		status: document.status,
		resources: document.resources,
	};
}
