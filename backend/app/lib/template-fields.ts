import { articleInput, articleMetadata } from './article-fields';
import type { TemplateDocument, TemplateInput, TemplateMetadata } from './template-document';

export function templateInput(document: TemplateDocument): TemplateInput {
	return { ...articleInput({ ...document, type: 'article' }), type: 'template' };
}

export function templateMetadata(document: TemplateDocument): TemplateMetadata {
	return { ...articleMetadata({ ...document, type: 'article' }), type: 'template' };
}
