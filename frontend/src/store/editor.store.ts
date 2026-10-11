import { defineStore } from 'pinia';
import type { ArticleDocument, ArticleInput } from '../../../backend/app/lib/article-document';
import { articleInput } from '../../../backend/app/lib/article-fields';
import { articleStyleVersion } from '../../../backend/app/lib/article-style';
import { cleanArticleHtml } from '../component/editor/sanitize-html';
import { normalizeImportedHtml } from '../component/editor/normalize-html';

function emptyMetadata() {
	return {
		title: '',
		summary: '',
		author: '',
		previewDate: null as string | null,
	};
}

function canonical(input: ArticleInput): ArticleInput {
	return {
		...input,
		name: input.name.trim(),
		title: input.title.trim(),
		author: input.author.trim(),
		summary: input.summary.trim(),
		content: cleanArticleHtml(normalizeImportedHtml(input.content, { standalone: true })).html,
	};
}

export const useEditorDraftStore = defineStore('editor-drafts', {
	state: () => {
		return {
			drafts: {
				article: '<h2>开始写下你的文章</h2><p>在这里输入正文，或粘贴带格式的内容。</p>',
				template: '<h2>模板标题</h2><p>在这里准备可复用的文章结构。</p>',
			},
			titles: { article: '', template: '' },
			article: {
				document: null as ArticleDocument | null,
				baseline: null as ArticleInput | null,
				metadata: emptyMetadata(),
				generation: 0,
				saving: false,
				message: '',
				failed: false,
			},
		};
	},
	actions: {
		update(kind: 'article' | 'template', html: string) {
			this.drafts[kind] = html;
		},
		articleSnapshot(): ArticleInput {
			return canonical({
				formatVersion: 1,
				type: 'article',
				name: this.titles.article,
				...this.article.metadata,
				content: this.drafts.article,
				styleVersion: articleStyleVersion,
				status: 'draft',
				resources: [],
			});
		},
		openArticle(document: ArticleDocument) {
			this.article.generation++;
			this.article.document = document;
			this.article.baseline = canonical(articleInput(document));
			this.titles.article = document.name;
			this.drafts.article = document.content;
			this.article.metadata = {
				title: document.title,
				summary: document.summary,
				author: document.author,
				previewDate: document.previewDate,
			};
			this.article.message = '';
			this.article.failed = false;
		},
		newArticle() {
			this.article.generation++;
			this.article.document = null;
			this.article.baseline = null;
			this.article.metadata = emptyMetadata();
			this.article.message = '';
			this.article.failed = false;
			this.drafts.article = '<p></p>';
			this.titles.article = '';
		},
		acceptSave(document: ArticleDocument, sent: ArticleInput, generation: number) {
			if (this.article.generation !== generation) {
				return false;
			}
			const unchanged = JSON.stringify(this.articleSnapshot()) === JSON.stringify(sent);
			this.article.document = document;
			this.article.baseline = canonical(articleInput(document));
			if (unchanged) {
				this.titles.article = document.name;
				this.drafts.article = document.content;
				this.article.metadata = {
					title: document.title,
					summary: document.summary,
					author: document.author,
					previewDate: document.previewDate,
				};
			}
			this.article.failed = false;
			this.article.message = unchanged
				? '文章已保存到本地服务器。'
				: '已保存发起请求时的内容，之后的修改仍未保存。';
			return true;
		},
	},
});
