import { defineStore } from 'pinia';
import type {
	TemplateDocument,
	TemplateInput,
	TemplateMetadata,
} from '../../../backend/app/lib/template-document';
import { templateInput } from '../../../backend/app/lib/template-fields';
import type {
	ArticleDocument,
	ArticleInput,
	ArticleMetadata,
} from '../../../backend/app/lib/article-document';
import type {
	DraftDocument,
	DraftInput,
	DraftMetadata,
} from '../../../backend/app/lib/draft-document';
import type { ArticleRead, ArticleDraftState } from '../../../backend/app/lib/article-read';
import { articleInput } from '../../../backend/app/lib/article-fields';
import { draftInput } from '../../../backend/app/lib/draft-fields';
import { articleStyleVersion } from '../../../backend/app/lib/article-style';
import { cleanArticleHtml } from '../component/editor/sanitize-html';
import { normalizeImportedHtml } from '../component/editor/normalize-html';
import { useImageStore, referencedImages } from './image.store';
import type { SaveFailure } from './save-failure';

function emptyMetadata() {
	return {
		title: '',
		summary: '',
		author: '',
		previewDate: null as string | null,
	};
}
const initialArticleContent =
	'<h2>开始写下你的文章</h2><p>在这里输入正文，或粘贴带格式的内容。</p>';
const initialTemplateContent = '<h2>模板标题</h2><p>在这里准备可复用的文章结构。</p>';

function initialBody(html: string): string {
	const body = new DOMParser().parseFromString(html, 'text/html').body;
	const blocks = new Set([
		'h1',
		'h2',
		'h3',
		'h4',
		'h5',
		'h6',
		'p',
		'section',
		'div',
		'blockquote',
		'ul',
		'ol',
		'table',
		'pre',
		'hr',
	]);
	function boundary(node: ChildNode | null) {
		return (
			node === null ||
			(node.nodeType === Node.ELEMENT_NODE && blocks.has(node.nodeName.toLowerCase()))
		);
	}
	for (const node of Array.from(body.childNodes)) {
		if (
			node.nodeType === Node.TEXT_NODE &&
			!node.textContent?.trim() &&
			boundary(node.previousSibling) &&
			boundary(node.nextSibling)
		) {
			node.remove();
		}
	}
	return body.innerHTML;
}

// A new document is stored as <p></p> but the editor reports an emptied body as "".
// Both mean "nothing typed", while a divider or an image is real author content.
function emptyBody(html: string): boolean {
	const body = new DOMParser().parseFromString(html, 'text/html').body;
	return !body.textContent?.trim() && !body.querySelector('img,hr');
}

function canonical(input: ArticleInput): ArticleInput {
	return {
		...input,
		name: input.name.trim(),
		title: input.title.trim(),
		author: input.author.trim(),
		summary: input.summary.trim(),
		content: initialBody(
			cleanArticleHtml(normalizeImportedHtml(input.content, { standalone: true })).html,
		),
	};
}

function canonicalTemplate(input: TemplateInput): TemplateInput {
	return { ...canonical({ ...input, type: 'article' }), type: 'template' };
}

function templateState() {
	return {
		document: null as TemplateDocument | null,
		baseline: null as TemplateInput | null,
		knownRevision: 0,
		metadata: emptyMetadata(),
		generation: 0,
		saving: false,
		failed: false,
		conflicted: false,
		deleted: false,
		restored: false,
		message: '',
		failure: '' as SaveFailure,
	};
}

function workingState() {
	return {
		document: null as DraftDocument | null,
		baseline: null as DraftInput | null,
		active: false,
		saving: false,
		automatic: false,
		deleting: false,
		deleted: false,
		restored: false,
		paused: false,
		pausedForTemplate: false,
		message: '',
		failed: false,
		conflicted: false,
		failure: '' as SaveFailure,
	};
}
function canonicalDraft(input: DraftInput): DraftInput {
	const { sourceArticleId, sourceArticleRevision, ...editable } = input;
	return {
		...canonical({ ...editable, type: 'article' }),
		type: 'article-draft',
		sourceArticleId,
		sourceArticleRevision,
	};
}

export const useEditorDraftStore = defineStore('editor-drafts', {
	state: () => {
		return {
			drafts: {
				article: initialArticleContent,
				template: initialTemplateContent,
			},
			titles: { article: '', template: '' },
			workingDraft: workingState(),
			template: templateState(),
			article: {
				draftState: null as ArticleDraftState | null,
				document: null as ArticleDocument | null,
				baseline: null as ArticleInput | null,
				metadata: emptyMetadata(),
				generation: 0,
				saving: false,
				message: '',
				failed: false,
				conflicted: false,
				deleted: false,
				failure: '' as SaveFailure,
			},
		};
	},
	actions: {
		ensureWorkingDraft() {
			this.titles ??= { article: '', template: '' };
			this.template ??= templateState();
			this.template.knownRevision ??= this.template.document?.revision ?? 0;
			this.template.restored ??= false;
			this.article.conflicted ??= false;
			this.article.failure ??= '';
			this.template.failure ??= '';
			this.workingDraft ??= workingState();
			this.workingDraft.failure ??= '';
			this.workingDraft.deleting ??= false;
			this.workingDraft.deleted ??= false;
			this.workingDraft.restored ??= false;
			this.workingDraft.paused ??= false;
			this.workingDraft.pausedForTemplate ??= false;
			this.workingDraft.automatic ??= false;
		},
		writing(): boolean {
			return (
				this.template.saving ||
				this.article.saving ||
				Boolean(this.workingDraft?.saving || this.workingDraft?.deleting)
			);
		},
		pauseWorkingDraft(id: string) {
			if (this.workingDraft.document?.id !== id) {
				return null;
			}
			const token = {
				id,
				generation: this.article.generation,
				paused: this.workingDraft.paused,
			};
			this.workingDraft.paused = true;
			return token;
		},
		resumeWorkingDraft(token: { id: string; generation: number; paused: boolean } | null) {
			if (
				token &&
				this.article.generation === token.generation &&
				this.workingDraft.document?.id === token.id &&
				!this.workingDraft.deleted &&
				!this.workingDraft.conflicted
			) {
				this.workingDraft.paused = token.paused;
			}
		},
		markWorkingDraftDeleted(id: string, metadata?: DraftMetadata) {
			if (
				this.workingDraft.document?.id === id &&
				(!metadata || this.workingDraft.document.revision <= metadata.revision)
			) {
				this.workingDraft.deleted = true;
				this.workingDraft.restored = false;
				this.workingDraft.paused = true;
				this.workingDraft.conflicted = true;
				this.workingDraft.failed = false;
				this.workingDraft.failure = '';
				this.workingDraft.message = this.workingDraft.active
					? '这份草稿已删除。当前内容仍保留，可另存为文章，或在草稿列表恢复后重新打开。'
					: '这份服务器草稿已删除，文章仍保留。可继续编辑文章，或再次保存草稿。';
			}
		},
		markWorkingDraftRestored(metadata: DraftMetadata) {
			if (this.workingDraft.document?.id === metadata.id && this.workingDraft.deleted) {
				this.workingDraft.restored = true;
				this.workingDraft.message =
					'这份草稿已恢复。当前修改仍保留，请重新打开读取最新修订后继续保存，或另存为文章。';
			}
		},
		articleSaveTarget(): Pick<ArticleDocument, 'id' | 'revision'> | null {
			const working = this.workingDraft;
			if (working?.active && working.document) {
				const { sourceArticleId, sourceArticleRevision } = working.document;
				return sourceArticleId !== null && sourceArticleRevision !== null
					? { id: sourceArticleId, revision: sourceArticleRevision }
					: null;
			}
			return this.article.document;
		},
		workingSnapshot(): DraftInput {
			const previous = this.workingDraft.active ? this.workingDraft.document : null;
			const source = previous
				? { id: previous.sourceArticleId, revision: previous.sourceArticleRevision }
				: this.article.document;
			return {
				...this.articleSnapshot(),
				type: 'article-draft',
				sourceArticleId: source?.id ?? null,
				sourceArticleRevision: source?.revision ?? null,
			};
		},
		workingDirty(): boolean {
			return (
				!this.workingDraft.active ||
				!this.workingDraft.baseline ||
				JSON.stringify(this.workingSnapshot()) !==
				JSON.stringify(this.workingDraft.baseline)
			);
		},
		hasUnsavedEditing(kind: 'article' | 'template' = 'article'): boolean {
			if (kind === 'template') {
				if (this.template.baseline) {
					return this.templateDirty();
				}
				const input = this.templateSnapshot();
				return Boolean(
					input.name ||
					input.title ||
					input.summary ||
					input.author ||
					input.previewDate ||
					(!emptyBody(input.content) &&
						initialBody(input.content) !==
						initialBody(
							canonicalTemplate({
								...input,
								content: initialTemplateContent,
							}).content,
						)),
				);
			}
			return this.workingDraft?.active && this.workingDraft.baseline
				? this.workingDirty()
				: this.hasUnsavedArticle();
		},
		resetWorkingDraft() {
			const saving = Boolean(this.workingDraft?.saving);
			const automatic = Boolean(this.workingDraft?.automatic);
			const deleting = Boolean(this.workingDraft?.deleting);
			this.workingDraft = {
				...workingState(),
				saving,
				automatic,
				deleting,
			};
		},
		openWorkingDraft(document: DraftDocument) {
			this.article.generation++;
			useImageStore().reset('article', String(this.article.generation));
			this.article.document = null;
			this.article.baseline = null;
			this.article.draftState = null;
			this.article.deleted = false;
			this.article.failed = false;
			this.article.conflicted = false;
			this.article.failure = '';
			this.article.message = '';
			this.article.metadata = {
				title: document.title,
				summary: document.summary,
				author: document.author,
				previewDate: document.previewDate,
			};
			this.titles.article = document.name;
			this.drafts.article = document.content;
			useImageStore().article.resources = [
				...new Map(
					[...useImageStore().article.resources, ...document.resources].map(
						(resource) => {
							return [resource.id, resource];
						},
					),
				).values(),
			];
			this.workingDraft = {
				...workingState(),
				saving: Boolean(this.workingDraft?.saving),
				automatic: Boolean(this.workingDraft?.automatic),
				deleting: Boolean(this.workingDraft?.deleting),
				document,
				baseline: canonicalDraft(draftInput(document)),
				active: true,
			};
		},
		acceptWorkingSave(document: DraftDocument, sent: DraftInput, generation: number) {
			if (
				this.article.generation !== generation ||
				(this.workingDraft.active && this.workingDraft.deleted)
			) {
				return false;
			}
			const unchanged =
				JSON.stringify({
					...this.workingSnapshot(),
					sourceArticleId: null,
					sourceArticleRevision: null,
				}) ===
				JSON.stringify({ ...sent, sourceArticleId: null, sourceArticleRevision: null });
			this.workingDraft.document = document;
			this.workingDraft.baseline = canonicalDraft(draftInput(document));
			this.workingDraft.active = true;
			this.workingDraft.failed = false;
			this.workingDraft.failure = '';
			this.workingDraft.conflicted = false;
			this.workingDraft.deleted = false;
			this.workingDraft.restored = false;
			this.workingDraft.paused = false;
			this.workingDraft.pausedForTemplate = false;
			this.workingDraft.message = unchanged
				? '草稿已保存到服务器，来源文章未被修改。'
				: '已保存发起请求时的草稿，之后的修改仍未保存为草稿。';
			if (unchanged) {
				this.titles.article = document.name;
				// Never copy document.content back into drafts.article: the persisted copy is
				// canonicalised (style colours, temp attributes), so replacing the editor's
				// modelValue makes TinyMCE reset the caret to the start of the body mid-edit.
				// Both sides canonicalise before comparing, so the dirty state stays correct.
				useImageStore().article.resources = [
					...new Map(
						[...useImageStore().article.resources, ...document.resources].map(
							(resource) => {
								return [resource.id, resource];
							},
						),
					).values(),
				];
				this.article.metadata = {
					title: document.title,
					summary: document.summary,
					author: document.author,
					previewDate: document.previewDate,
				};
			}
			return true;
		},
		markArticleDeleted(id: string) {
			if (this.articleSaveTarget()?.id === id) {
				this.article.deleted = true;
				this.article.failed = true;
				this.article.conflicted = true;
				this.article.message =
					'这篇文章已删除，当前编辑内容仍保留。可另存为副本，或到文章列表恢复后重新打开。';
			}
		},
		protectArticle(id: string, message: string) {
			if (this.articleSaveTarget()?.id === id) {
				this.article.conflicted = true;
				this.article.failed = true;
				this.article.message = message + ' 当前内容已保留，请重新打开核对或另存为副本。';
				if (this.workingDraft.active) {
					this.workingDraft.paused = true;
				}
			}
		},
		update(kind: 'article' | 'template', html: string) {
			this.drafts[kind] = useImageStore().normalize(kind, html);
		},
		templateSnapshot(): TemplateInput {
			const images = useImageStore();
			const content = images.normalize('template', this.drafts.template);
			return canonicalTemplate({
				formatVersion: 1,
				type: 'template',
				name: this.titles.template,
				...this.template.metadata,
				content,
				styleVersion: articleStyleVersion,
				status: 'draft',
				resources: referencedImages(content, images.template.resources),
			});
		},
		protectTemplate(id: string, revision: number, message: string) {
			const document = this.template.document;
			if (
				document?.id === id &&
				document.revision <= revision &&
				this.template.knownRevision <= revision
			) {
				this.template.conflicted = true;
				this.template.failed = true;
				this.template.message = message + ' 当前模板输入已保留，请重新打开核对或下载备份。';
			}
		},
		acceptTemplateRename(metadata: TemplateMetadata, previousRevision: number) {
			const document = this.template.document;
			const baseline = this.template.baseline;
			if (
				!document ||
				!baseline ||
				document.id !== metadata.id ||
				document.revision >= metadata.revision ||
				this.template.knownRevision >= metadata.revision
			) {
				return;
			}
			if (document.revision !== previousRevision || this.template.deleted) {
				this.protectTemplate(
					metadata.id,
					metadata.revision,
					'模板已有其他修改或状态变化。',
				);
				return;
			}
			if (this.titles.template.trim() === baseline.name) {
				this.titles.template = metadata.name;
			}
			this.template.document = { ...document, ...metadata };
			this.template.knownRevision = metadata.revision;
			this.template.baseline = { ...baseline, name: metadata.name };
			this.template.message = '模板名称已更新，未保存的内容仍保留。';
		},
		markTemplateDeleted(metadata: TemplateMetadata) {
			const document = this.template.document;
			if (
				document?.id === metadata.id &&
				document.revision <= metadata.revision &&
				this.template.knownRevision <= metadata.revision
			) {
				this.template.knownRevision = metadata.revision;
				this.template.deleted = true;
				this.template.restored = false;
				this.template.failed = true;
				this.template.conflicted = true;
				this.template.message =
					'模板已删除，当前输入仍保留。可到“已删除”列表恢复，或下载备份。';
			}
		},
		markTemplateRestored(metadata: TemplateMetadata) {
			const document = this.template.document;
			if (
				document?.id === metadata.id &&
				document.revision < metadata.revision &&
				this.template.knownRevision <= metadata.revision
			) {
				this.template.knownRevision = metadata.revision;
				this.template.deleted = false;
				this.template.restored = true;
				this.template.failed = false;
				this.template.conflicted = true;
				this.template.message =
					'模板已恢复，当前输入仍保留。请重新打开读取最新修订后继续保存。';
			}
		},
		templateDirty(): boolean {
			return (
				!this.template.baseline ||
				JSON.stringify(this.templateSnapshot()) !== JSON.stringify(this.template.baseline)
			);
		},
		templateEditingFingerprint(): string {
			return JSON.stringify(this.templateSnapshot());
		},
		newTemplate() {
			const generation = this.template.generation + 1;
			this.template = { ...templateState(), generation, saving: this.template.saving };
			this.titles.template = '';
			this.drafts.template = '<p></p>';
			useImageStore().reset('template', String(generation));
		},
		openTemplate(document: TemplateDocument) {
			this.newTemplate();
			this.template.document = document;
			this.template.knownRevision = document.revision;
			this.template.baseline = canonicalTemplate(templateInput(document));
			this.template.metadata = {
				title: document.title,
				summary: document.summary,
				author: document.author,
				previewDate: document.previewDate,
			};
			this.titles.template = document.name;
			this.drafts.template = document.content;
			useImageStore().template.resources = [...document.resources];
		},
		acceptTemplateSave(document: TemplateDocument, sent: TemplateInput, generation: number) {
			if (this.template.generation !== generation) {
				return false;
			}
			if (this.template.knownRevision > document.revision) {
				this.template.conflicted = true;
				this.template.failed = true;
				this.template.message = '模板已有更新或状态变化，当前输入仍保留，请重新读取核对。';
				return false;
			}
			const unchanged = JSON.stringify(this.templateSnapshot()) === JSON.stringify(sent);
			this.template.document = document;
			this.template.knownRevision = document.revision;
			this.template.baseline = canonicalTemplate(templateInput(document));
			if (unchanged) {
				this.titles.template = document.name;
				// Never copy document.content back into drafts.template: the persisted copy
				// is canonicalised (hex colours become rgb), so replacing the editor's
				// modelValue moves the caret to the start while the author keeps typing.
				// Both sides canonicalise before comparing, so the dirty state stays correct.
				this.template.metadata = {
					title: document.title,
					summary: document.summary,
					author: document.author,
					previewDate: document.previewDate,
				};
				for (const resource of document.resources) {
					useImageStore().register('template', resource);
				}
			}
			this.template.failed = false;
			this.template.failure = '';
			this.template.conflicted = false;
			this.template.deleted = false;
			this.template.restored = false;
			this.template.message = unchanged
				? '模板已保存到本地服务器。'
				: '已保存发起请求时的模板，之后的修改仍未保存。';
			return true;
		},
		articleSnapshot(): ArticleInput {
			return canonical({
				formatVersion: 1,
				type: 'article',
				name: this.titles.article,
				...this.article.metadata,
				content: useImageStore().normalize('article', this.drafts.article),
				styleVersion: articleStyleVersion,
				status: 'draft',
				resources: referencedImages(
					useImageStore().normalize('article', this.drafts.article),
					useImageStore().article.resources,
				),
			});
		},
		articleEditingFingerprint(): string {
			const snapshot = this.articleSnapshot();
			return JSON.stringify({ ...snapshot, content: initialBody(snapshot.content) });
		},
		articleDirty(): boolean {
			return (
				!this.article.baseline ||
				JSON.stringify(this.articleSnapshot()) !== JSON.stringify(this.article.baseline)
			);
		},
		hasUnsavedArticle(): boolean {
			if (this.article.baseline) {
				return this.articleDirty();
			}
			const input = this.articleSnapshot();
			return Boolean(
				input.name ||
				input.title ||
				input.summary ||
				input.author ||
				input.previewDate ||
				(!emptyBody(input.content) &&
					initialBody(input.content) !==
					initialBody(
						canonical({ ...input, content: initialArticleContent }).content,
					)),
			);
		},
		acceptRename(metadata: ArticleMetadata, previousRevision: number) {
			const document = this.article.document;
			const baseline = this.article.baseline;
			if (!document || !baseline || document.id !== metadata.id) {
				return;
			}
			if (document.revision !== previousRevision) {
				this.article.failed = true;
				this.article.conflicted = true;
				this.article.message = '文章已有更新，当前草稿仍基于旧版本。请保留草稿并重新打开。';
				return;
			}
			if (this.titles.article.trim() === baseline.name) {
				this.titles.article = metadata.name;
			}
			this.article.document = { ...document, ...metadata };
			this.article.baseline = { ...baseline, name: metadata.name };
			this.article.failed = false;
			this.article.message = '文章名称已更新，未保存的修改已保留。';
		},
		openArticle(document: ArticleDocument | ArticleRead) {
			this.resetWorkingDraft();
			this.article.draftState = 'draftState' in document ? document.draftState : null;
			this.article.generation++;
			useImageStore().reset('article', String(this.article.generation));
			if ('draftState' in document) {
				const { draftState, ...stored } = document;
				this.article.document = stored;
				this.article.draftState = draftState;
			} else {
				this.article.document = document;
			}
			this.article.baseline = canonical(articleInput(document));
			this.titles.article = document.name;
			this.drafts.article = document.content;
			useImageStore().article.resources = [
				...new Map(
					[...useImageStore().article.resources, ...document.resources].map(
						(resource) => {
							return [resource.id, resource];
						},
					),
				).values(),
			];
			this.article.metadata = {
				title: document.title,
				summary: document.summary,
				author: document.author,
				previewDate: document.previewDate,
			};
			this.article.message = '';
			this.article.failed = false;
			this.article.failure = '';
			this.article.conflicted = false;
			this.article.deleted = false;
		},
		newArticle() {
			this.resetWorkingDraft();
			this.article.generation++;
			useImageStore().reset('article', String(this.article.generation));
			this.article.document = null;
			this.article.draftState = null;
			this.article.baseline = null;
			this.article.metadata = emptyMetadata();
			this.article.message = '';
			this.article.failed = false;
			this.article.failure = '';
			this.article.conflicted = false;
			this.article.deleted = false;
			this.drafts.article = '<p></p>';
			this.titles.article = '';
		},
		newArticleFromDraft(document: DraftDocument) {
			this.newArticle();
			this.titles.article = (document.name || '未命名文章').slice(0, 117) + ' 副本';
			this.drafts.article = document.content;
			useImageStore().article.resources = [
				...new Map(
					[...useImageStore().article.resources, ...document.resources].map(
						(resource) => {
							return [resource.id, resource];
						},
					),
				).values(),
			];
			this.article.metadata = {
				title: document.title,
				summary: document.summary,
				author: document.author,
				previewDate: document.previewDate,
			};
		},
		acceptSave(
			document: ArticleDocument,
			sent: ArticleInput,
			generation: number,
			original = sent,
		) {
			if (this.article.generation !== generation) {
				return false;
			}
			const unchanged = JSON.stringify(this.articleSnapshot()) === JSON.stringify(original);
			this.article.document = document;
			this.article.draftState = null;
			this.article.baseline = canonical(articleInput(document));
			if (unchanged) {
				this.titles.article = document.name;
				// Same reason as acceptWorkingSave: replacing the live editor content with the
				// canonical server copy would move the caret to the beginning of the document.
				useImageStore().article.resources = [
					...new Map(
						[...useImageStore().article.resources, ...document.resources].map(
							(resource) => {
								return [resource.id, resource];
							},
						),
					).values(),
				];
				this.article.metadata = {
					title: document.title,
					summary: document.summary,
					author: document.author,
					previewDate: document.previewDate,
				};
			}
			this.article.failed = false;
			this.article.failure = '';
			this.article.conflicted = false;
			this.article.deleted = false;
			this.article.message = unchanged
				? '文章已保存到本地服务器。'
				: '已保存发起请求时的内容，之后的修改仍未保存。';
			if (this.workingDraft?.deleted) {
				this.resetWorkingDraft();
			} else if (this.workingDraft?.active) {
				this.workingDraft.active = false;
				this.workingDraft.failed = false;
				this.workingDraft.conflicted = false;
				this.workingDraft.message =
					'文章已保存，服务器草稿仍保留。再次保存草稿时可确认覆盖，复用同一份草稿。';
			}
			return true;
		},
	},
});
