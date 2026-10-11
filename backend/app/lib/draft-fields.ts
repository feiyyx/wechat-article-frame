import type { DraftDocument, DraftInput, DraftMetadata } from './draft-document';
import { articleInput, articleMetadata } from './article-fields';

export function draftInput(document: DraftDocument): DraftInput {
	return {
		...articleInput({ ...document, type: 'article' }),
		type: 'article-draft',
		sourceArticleId: document.sourceArticleId,
		sourceArticleRevision: document.sourceArticleRevision,
	};
}
export function draftMetadata(document: DraftDocument): DraftMetadata {
	return {
		...articleMetadata({ ...document, type: 'article' }),
		type: 'article-draft',
		sourceArticleId: document.sourceArticleId,
		sourceArticleRevision: document.sourceArticleRevision,
	};
}
