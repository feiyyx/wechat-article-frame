import type { ArticleInput } from './article-document';
import type { TemplateInput } from './template-document';
import { articleInput } from './article-fields';
import { templateInput } from './template-fields';

// Project editable fields only. IDs, revisions, deletion and draft provenance never cross over.
export function templateFromArticle(source: ArticleInput, name: string): TemplateInput {
	return { ...articleInput(source), type: 'template', name };
}

export function articleFromTemplate(source: TemplateInput, name: string): ArticleInput {
	return { ...templateInput(source), type: 'article', name };
}
