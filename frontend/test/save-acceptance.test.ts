import { expect, test } from '@jest/globals';
import { createPinia, setActivePinia } from 'pinia';
import { useEditorDraftStore } from '../src/store/editor.store';
import type { ArticleDocument } from '../../backend/app/lib/article-document';
import type { DraftDocument } from '../../backend/app/lib/draft-document';
import type { TemplateDocument } from '../../backend/app/lib/template-document';

const date = '2026-10-17T00:00:00.000Z';
const articleId = '00000000-0000-4000-8000-000000000101';
const draftId = '00000000-0000-4000-8000-000000000201';
// The server canonicalises style colours, so the persisted copy never matches the editor
// byte for byte. Writing it back to the editor reset the caret to the document start.
const editorContent = '<p style="color: #333333;">正文</p>';

function draftDocument(content: string, revision: number): DraftDocument {
	return {
		formatVersion: 1,
		id: draftId,
		type: 'article-draft',
		name: '草稿名称',
		title: '',
		summary: '',
		author: '',
		previewDate: null,
		content,
		styleVersion: 1,
		status: 'draft',
		resources: [],
		deletedAt: null,
		createdAt: date,
		updatedAt: date,
		revision,
		sourceArticleId: null,
		sourceArticleRevision: null,
	};
}

function articleDocument(content: string, revision: number): ArticleDocument {
	return {
		...draftDocument(content, revision),
		id: articleId,
		type: 'article',
	};
}

test('accepting a saved draft keeps the editor content instead of the canonical server copy', () => {
	setActivePinia(createPinia());
	const draft = useEditorDraftStore();
	draft.update('article', editorContent);
	const sent = draft.workingSnapshot();
	// The request payload is already canonicalised; the server echoes it unchanged.
	expect(sent.content).not.toBe(editorContent);

	expect(
		draft.acceptWorkingSave(draftDocument(sent.content, 2), sent, draft.article.generation),
	).toBe(true);
	expect(draft.drafts.article).toBe(editorContent);
	expect(draft.workingDirty()).toBe(false);
});

test('accepting a saved article keeps the editor content and still reports it saved', () => {
	setActivePinia(createPinia());
	const draft = useEditorDraftStore();
	draft.update('article', editorContent);
	const sent = draft.articleSnapshot();
	expect(sent.content).not.toBe(editorContent);

	draft.acceptSave(articleDocument(sent.content, 1), sent, draft.article.generation);
	expect(draft.drafts.article).toBe(editorContent);
	expect(draft.articleDirty()).toBe(false);
});

function templateDocument(content: string, revision: number): TemplateDocument {
	return {
		formatVersion: 1,
		type: 'template',
		id: '00000000-0000-4000-8000-000000000301',
		name: '模板名称',
		title: '',
		summary: '',
		author: '',
		previewDate: null,
		content,
		styleVersion: 1,
		status: 'draft',
		resources: [],
		deletedAt: null,
		createdAt: date,
		updatedAt: date,
		revision,
	};
}

test('accepting a saved template keeps the editor content and caret position source intact', () => {
	setActivePinia(createPinia());
	const draft = useEditorDraftStore();
	draft.newTemplate();
	draft.update('template', '<p style="color: #333333;">模板末段</p>');
	const generation = draft.template.generation;
	const sent = draft.templateSnapshot();
	// The server canonicalises colours, so the persisted copy differs from the editor.
	expect(sent.content).not.toBe('<p style="color: #333333;">模板末段</p>');
	expect(draft.acceptTemplateSave(templateDocument(sent.content, 1), sent, generation)).toBe(
		true,
	);
	expect(draft.drafts.template).toBe('<p style="color: #333333;">模板末段</p>');
	expect(draft.templateDirty()).toBe(false);
});

test('emptied new article and template bodies are not unsaved changes, while real content is', () => {
	setActivePinia(createPinia());
	const draft = useEditorDraftStore();
	draft.newArticle();
	const placeholder = draft.drafts.article;
	expect(draft.hasUnsavedArticle()).toBe(false);
	// TinyMCE reports an emptied body as "", while the store starts from <p></p>.
	for (const empty of ['', '<p></p>', '<p><br></p>', '<p>&nbsp;</p>']) {
		draft.update('article', empty);
		expect(draft.hasUnsavedArticle()).toBe(false);
	}
	draft.update('article', placeholder);
	draft.titles.article = '只填了名称';
	expect(draft.hasUnsavedArticle()).toBe(true);
	draft.titles.article = '';
	draft.update('article', '<p><img src="https://example.com/a.png"></p>');
	expect(draft.hasUnsavedArticle()).toBe(true);
	draft.update('article', '<hr>');
	expect(draft.hasUnsavedArticle()).toBe(true);

	draft.newTemplate();
	draft.update('template', '');
	expect(draft.hasUnsavedEditing('template')).toBe(false);
	draft.update('template', '<hr>');
	expect(draft.hasUnsavedEditing('template')).toBe(true);
});

test('clearing a saved non-empty article still counts as an unsaved change', () => {
	setActivePinia(createPinia());
	const draft = useEditorDraftStore();
	draft.openArticle(articleDocument('<p>已保存正文</p>', 1));
	draft.update('article', '');
	expect(draft.hasUnsavedArticle()).toBe(true);
});
