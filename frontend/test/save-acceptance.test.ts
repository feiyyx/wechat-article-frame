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
