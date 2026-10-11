import { ref, onBeforeUnmount } from 'vue';
import type {
	ArticleDocument,
	ArticleMetadata,
} from '../../../../backend/app/lib/article-document';
import { readArticle } from '../../request/article';
import { articleMetadata } from '../../../../backend/app/lib/article-fields';

// A list preview never writes to the editor draft or its save baseline.
export function useArticleListPreview() {
	const selected = ref<ArticleMetadata | null>(null);
	const document = ref<ArticleDocument | null>(null);
	const loading = ref(false);
	const error = ref('');
	let controller: AbortController | undefined;
	let epoch = 0;
	let disposed = false;
	function cancel() {
		controller?.abort();
		epoch++;
		loading.value = false;
		document.value = null;
	}
	function close() {
		cancel();
		selected.value = null;
		error.value = '';
	}
	async function load(article: ArticleMetadata) {
		cancel();
		const current = epoch;
		selected.value = article;
		error.value = '';
		loading.value = true;
		controller = new AbortController();
		try {
			const result = await readArticle(
				article.id,
				controller.signal,
				Boolean(article.deletedAt),
			);
			if (!disposed && current === epoch) {
				document.value = result;
				selected.value = articleMetadata(result);
			}
		} catch (cause) {
			if (!disposed && current === epoch) {
				error.value = cause instanceof Error ? cause.message : '文章预览无法读取，请重试。';
			}
		} finally {
			if (current === epoch) {
				loading.value = false;
			}
		}
	}
	async function select(article: ArticleMetadata) {
		if (selected.value?.id === article.id) {
			close();
		} else {
			await load(article);
		}
	}
	async function retry() {
		if (selected.value && !loading.value) {
			await load(selected.value);
		}
	}
	function synchronize(articles: ArticleMetadata[]) {
		if (!selected.value) {
			return;
		}
		const latest = articles.find((article) => {
			return article.id === selected.value?.id;
		});
		if (!latest) {
			cancel();
			error.value =
				'这篇文章已不在列表中，可能已被移走或无法读取。请刷新列表或选择其他文章。';
		} else if (latest.revision !== selected.value.revision || error.value) {
			void load(latest);
		}
	}
	onBeforeUnmount(() => {
		disposed = true;
		close();
	});
	return {
		selected,
		document,
		loading,
		error,
		select,
		retry,
		close,
		synchronize,
	};
}
