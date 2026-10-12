import type {
	ArticleDocument,
	ArticleMetadata,
} from '../../../../backend/app/lib/article-document';
import { readArticle } from '../../request/article';
import { articleMetadata } from '../../../../backend/app/lib/article-fields';
import { useDocumentListPreview } from '../../component/preview/document-list-preview.store';

export function useArticleListPreview() {
	return useDocumentListPreview<ArticleDocument, ArticleMetadata>({
		read: readArticle,
		metadata: articleMetadata,
		label: '文章',
	});
}
