import {
	computed,
	shallowRef,
	ref,
	watch,
	nextTick,
	onBeforeUnmount,
} from 'vue';
import { useImageStore, referencedImages } from '../../store/image.store';
import { useEditorDraftStore } from '../../store/editor.store';
import {
	listRecovery,
	writeRecovery,
	removeRecovery,
	RecoveryStorageOpenError,
} from '../../component/editor/recovery-storage';
import type { RecoverySnapshot } from '../../component/editor/recovery-format';
import { readArticle } from '../../request/article';
import { readDraft } from '../../request/draft';
import { readTemplate } from '../../request/template';
import type { TemplateDocument } from '../../../../backend/app/lib/template-document';
import { cleanArticleHtml } from '../../component/editor/sanitize-html';
import { downloadBodyBackup } from '../../component/editor/editor-backup';
import type { ArticleDocument } from '../../../../backend/app/lib/article-document';
import type { DraftDocument, DraftInput } from '../../../../backend/app/lib/draft-document';
import { randomId } from '../../lib/random-id';

export function useEditorRecovery(options: {
	kind: () => 'article' | 'template';
	context: () => string;
	viewable: () => boolean;
	writable: () => boolean;
	verified?: () => void;
}) {
	// A fresh runtime gets a new writer ID, including duplicated/reopened tabs.
	// Created here rather than at module scope: the router imports this module even
	// when the browser cannot run the editor, and that must not fail.
	const sessionId = randomId();
	const draft = useEditorDraftStore();
	const images = useImageStore();
	const ready = ref(false);
	const candidates = ref<RecoverySnapshot[]>([]);
	const selected = ref<RecoverySnapshot | null>(null);
	const pending = ref<RecoverySnapshot | null>(null);
	const busy = ref(false);
	const error = ref<Error | null>(null);
	const readError = ref('');
	const readAttempt = ref(0);
	const message = ref('');
	const issues = ref<string[]>([]);
	const savedAt = ref('');
	let disposed = false;
	let epoch = 0;
	let debounce: ReturnType<typeof setTimeout> | undefined;
	let deadline: ReturnType<typeof setTimeout> | undefined;
	let writes: Promise<unknown> = Promise.resolve();
	const working = computed(() => {
		return options.kind() === 'article' && draft.workingDraft.active
			? draft.workingDraft
			: null;
	});
	const document = computed(() => {
		return working.value?.document ?? draft[options.kind()].document;
	});
	const baseline = computed(() => {
		return working.value ? working.value.baseline : draft[options.kind()].baseline;
	});
	const snapshotId = computed(() => {
		const kind = options.kind();
		return `${sessionId}:${kind}:${draft[kind].generation}`;
	});
	const documentKey = computed(() => {
		const current = document.value;
		return current ? `${current.type}:${current.id}` : `new:${options.kind()}`;
	});
	const target = computed(() => {
		const current = document.value;
		return current
			? {
					id: current.id,
					revision: current.revision,
					type: current.type,
					createdAt: current.createdAt,
					updatedAt: current.updatedAt,
					sourceArticleId:
						current.type === 'article-draft' ? current.sourceArticleId : null,
					sourceArticleRevision:
						current.type === 'article-draft' ? current.sourceArticleRevision : null,
				}
			: null;
	});
	watch(
		[snapshotId, documentKey],
		() => {
			savedAt.value = '';
		},
		{ flush: 'sync' },
	);
	// Watch structured fields separately so typing does not traverse image tasks or the baseline.
	const detailsRevision = ref(0);
	watch(
		[
			target,
			baseline,
			() => {
				return draft[options.kind()].metadata;
			},
			() => {
				return images[options.kind()].resources;
			},
			() => {
				return images[options.kind()].tasks.map(
					({
						id,
						src,
						name,
						blob,
						lossless,
						resource,
					}) => {
						return [id, src, name, blob, lossless, resource?.id];
					},
				);
			},
		],
		() => {
			detailsRevision.value++;
		},
		{ deep: true, flush: 'sync' },
	);
	const editingState = computed(() => {
		const kind = options.kind();
		return [
			snapshotId.value,
			documentKey.value,
			draft.drafts[kind],
			draft.titles[kind],
			detailsRevision.value,
		];
	});
	const durableState = shallowRef<typeof editingState.value>();
	let capturedState: typeof editingState.value | undefined;
	const live = new Set<string>();
	const presence =
		typeof BroadcastChannel === 'undefined'
			? null
			: new BroadcastChannel('wechat-article-frame-recovery-presence');
	if (presence) {
		presence.onmessage = (event: MessageEvent) => {
			const value: unknown = event.data;
			if (
				!value ||
				typeof value !== 'object' ||
				!('sessionId' in value) ||
				typeof value.sessionId !== 'string'
			) {
				return;
			}
			if (value.sessionId !== sessionId) {
				live.add(value.sessionId);
				if ('probe' in value && value.probe === true) {
					presence.postMessage({ sessionId });
				}
			}
		};
		presence.postMessage({ sessionId, probe: true });
	}
	function capture(): RecoverySnapshot {
		const kind = options.kind();
		const html = draft.drafts[kind];
		let editable: DraftInput;
		if (kind === 'article') {
			editable = draft.workingSnapshot();
		} else {
			const content = cleanArticleHtml(images.normalize(kind, html)).html;
			editable = {
				...draft.templateSnapshot(),
				type: 'article-draft',
				content,
				resources: referencedImages(content, images.template.resources),
				sourceArticleId: null,
				sourceArticleRevision: null,
			};
		}
		const base = baseline.value;
		return {
			formatVersion: 1,
			id: snapshotId.value,
			sessionId,
			kind,
			editable,
			pendingImages: images.pending(kind, html),
			target: target.value,
			baseline: base && {
				...base,
				type: 'article-draft',
				sourceArticleId: base.type === 'article-draft' ? base.sourceArticleId : null,
				sourceArticleRevision:
					base.type === 'article-draft' ? base.sourceArticleRevision : null,
			},
			documentKey: documentKey.value,
			dirty: draft.hasUnsavedEditing(kind),
			savedAt: new Date().toISOString(),
			resolvedAt: null,
		};
	}
	function clearTimers() {
		clearTimeout(debounce);
		clearTimeout(deadline);
		debounce = undefined;
		deadline = undefined;
	}
	async function flush(): Promise<boolean> {
		clearTimers();
		// A manual flush can run before Vue delivers the pending watcher callback.
		const state = editingState.value;
		capturedState = state;
		const snapshot = capture();
		const isCurrent = () => {
			return (
				!disposed &&
				snapshot.id === snapshotId.value &&
				snapshot.documentKey === documentKey.value
			);
		};
		const operation = writes.then(async () => {
			await writeRecovery(snapshot);
			if (isCurrent()) {
				durableState.value = state;
				savedAt.value = snapshot.savedAt;
				error.value = null;
			}
		});
		writes = operation.catch(() => {
		});
		try {
			await operation;
			return true;
		} catch (failure) {
			if (isCurrent()) {
				error.value =
					failure instanceof Error
						? failure
						: new Error('本机快照保存失败，请下载正文备份。');
			}
			return false;
		}
	}
	watch(
		[options.context, options.viewable, readAttempt],
		async ([context, viewable], [previousContext, previouslyViewable]) => {
			const current = ++epoch;
			const isCurrent = () => {
				return (
					!disposed &&
					current === epoch &&
					context === options.context() &&
					options.viewable()
				);
			};
			ready.value = false;
			candidates.value = [];
			selected.value = null;
			pending.value = null;
			issues.value = [];
			if (context !== previousContext || viewable !== previouslyViewable) {
				readError.value = '';
			}
			clearTimers();
			// A failed detail request leaves the local candidates readable: the snapshot
			// is the only remaining copy of the text, so it must stay reachable.
			if (!viewable) {
				return;
			}
			// Let the route loader set its loading state before opening IndexedDB.
			await nextTick();
			if (!isCurrent()) {
				return;
			}
			try {
				live.clear();
				presence?.postMessage({ sessionId, probe: true });
				const [result] = await Promise.all([
					listRecovery(context),
					presence
						? new Promise<void>((resolve) => {
								setTimeout(resolve, 100);
							})
						: Promise.resolve(),
				]);
				if (!isCurrent()) {
					return;
				}
				readError.value = '';
				if (error.value && error.value instanceof RecoveryStorageOpenError) {
					error.value = null;
					// A checkpoint that could not open the database can now be attempted again.
					capturedState = undefined;
				}
				issues.value = result.issues;
				candidates.value = result.snapshots.filter((snapshot) => {
					return (
						snapshot.dirty &&
						!snapshot.resolvedAt &&
						snapshot.sessionId !== sessionId &&
						!live.has(snapshot.sessionId)
					);
				});
			} catch (failure) {
				if (isCurrent()) {
					readError.value =
						failure instanceof Error ? failure.message : '无法读取本机恢复快照。';
				}
			} finally {
				if (isCurrent()) {
					ready.value = true;
				}
			}
		},
		{ immediate: true },
	);
	watch(
		() => {
			return options.writable() && ready.value ? editingState.value : null;
		},
		(state) => {
			if (!state || state === capturedState || disposed) {
				clearTimers();
				return;
			}
			clearTimeout(debounce);
			debounce = setTimeout(() => {
				void flush();
			}, 1000);
			deadline ??= setTimeout(() => {
				void flush();
			}, 5000);
		},
	);
	async function discard(snapshot: RecoverySnapshot) {
		if (
			busy.value ||
			!window.confirm('明确放弃这份本机恢复快照？服务器文档和当前编辑内容保持不变。')
		) {
			return;
		}
		busy.value = true;
		try {
			await removeRecovery(snapshot.id);
			candidates.value = candidates.value.filter((value) => {
				return value.id !== snapshot.id;
			});
			if (selected.value?.id === snapshot.id) {
				selected.value = null;
			}
		} catch {
			error.value = new Error('未能删除本机快照，原快照仍保留。');
		} finally {
			busy.value = false;
		}
	}
	async function restore() {
		const snapshot = pending.value;
		if (!snapshot || busy.value || draft.writing()) {
			return;
		}
		busy.value = true;
		const currentEpoch = epoch;
		const before = editingState.value;
		let article: ArticleDocument | undefined;
		let working: DraftDocument | undefined;
		let template: TemplateDocument | undefined;
		let protection = '';
		let verified = false;
		try {
			if (draft.hasUnsavedEditing(options.kind()) && !(await flush())) {
				throw new Error(
					'当前新输入尚未备份，已取消恢复。请先保存服务器草稿或下载正文备份。',
				);
			}
			if (snapshot.target) {
				try {
					if (snapshot.target.type === 'template') {
						template = await readTemplate(snapshot.target.id);
						verified = true;
						if (template.revision !== snapshot.target.revision) {
							protection = '服务器模板已有新修订。';
						}
					} else if (snapshot.target.type === 'article-draft') {
						working = await readDraft(snapshot.target.id);
						verified = true;
						if (working.revision !== snapshot.target.revision) {
							protection = '服务器草稿已有新修订。';
						}
						if (snapshot.target.sourceArticleId) {
							const source = await readArticle(snapshot.target.sourceArticleId);
							if (source.revision !== snapshot.target.sourceArticleRevision) {
								protection = '来源文章已有新修订。';
							}
						}
					} else {
						article = await readArticle(snapshot.target.id);
						verified = true;
						if (article.revision !== snapshot.target.revision) {
							protection = '服务器文章已有新修订。';
						}
					}
				} catch (failure) {
					protection =
						failure instanceof Error ? failure.message : '无法核对服务器修订。';
				}
			}
			if (disposed || currentEpoch !== epoch || before !== editingState.value) {
				throw new Error('核对期间编辑内容或文档已变化，已取消恢复并保留新输入。');
			}
			const target = snapshot.target;
			const base = snapshot.baseline ?? snapshot.editable;
			if (snapshot.kind === 'article') {
				if (target?.type === 'article-draft') {
					draft.openWorkingDraft(
						!protection && working
							? working
							: {
									...base,
									...target,
									type: 'article-draft',
									deletedAt: null,
								},
					);
					if (protection) {
						draft.workingDraft.paused = true;
						draft.workingDraft.conflicted = true;
					}
				} else if (target) {
					draft.openArticle(
						!protection && article
							? article
							: {
									...base,
									...target,
									type: 'article',
									deletedAt: null,
								},
					);
				} else {
					draft.newArticle();
				}
				draft.article.metadata = {
					title: snapshot.editable.title,
					summary: snapshot.editable.summary,
					author: snapshot.editable.author,
					previewDate: snapshot.editable.previewDate,
				};
				if (protection) {
					draft.article.conflicted = true;
					draft.article.failed = true;
					draft.article.failure = 'conflict';
					draft.article.message =
						protection + ' 已恢复本机内容并暂停普通写入，请重新打开核对或另存为副本。';
				}
			}
			if (snapshot.kind === 'template') {
				if (target?.type === 'template') {
					const {
						sourceArticleId: _sourceId,
						sourceArticleRevision: _sourceRevision,
						...editable
					} = base;
					draft.openTemplate(
						!protection && template
							? template
							: {
									...editable,
									...target,
									type: 'template',
									deletedAt: null,
								},
					);
				} else {
					draft.newTemplate();
				}
				draft.template.metadata = {
					title: snapshot.editable.title,
					summary: snapshot.editable.summary,
					author: snapshot.editable.author,
					previewDate: snapshot.editable.previewDate,
				};
				if (protection) {
					draft.template.conflicted = true;
					draft.template.failed = true;
					draft.template.failure = 'conflict';
					draft.template.message =
						protection + ' 已恢复本机内容并暂停普通保存，请下载备份后重新读取核对。';
				}
			}
			const restored = images.recover(
				snapshot.kind,
				snapshot.editable.content,
				snapshot.editable.resources,
				snapshot.pendingImages ?? [],
			);
			draft.titles[snapshot.kind] = snapshot.editable.name;
			draft.update(snapshot.kind, cleanArticleHtml(restored.html).html);
			if (verified) {
				// The revision check above reached the server, so the page may stop
				// treating the document as unreadable and resume ordinary saves.
				options.verified?.();
			}
			message.value =
				'已恢复本机快照，尚未保存到服务器。' +
				(restored.missing ? ' 部分图片字节无法恢复，请重新选择本地文件。' : '') +
				(snapshot.pendingImages?.length ? ' 待上传图片文件已恢复，请重试上传。' : '');
			pending.value = null;
			selected.value = null;
			if (!(await flush())) {
				throw new Error(
					'内容已恢复到编辑器，但新的本机快照未能保存，原恢复快照仍保留。请保存服务器草稿或下载正文备份。',
				);
			}
			await writeRecovery({ ...snapshot, resolvedAt: new Date().toISOString() });
			candidates.value = candidates.value.filter((value) => {
				return value.id !== snapshot.id;
			});
		} catch (failure) {
			error.value =
				failure instanceof Error
					? failure
					: new Error('本机内容未能恢复，当前输入已保留。');
		} finally {
			busy.value = false;
		}
	}
	function backup() {
		try {
			downloadBodyBackup(draft.titles[options.kind()], draft.drafts[options.kind()]);
			message.value = '已发起正文 HTML 备份下载；不包含本地图片文件，临时图片可能无法显示。';
		} catch {
			error.value = new Error('正文备份下载失败，请重试或使用手动复制正文。');
		}
	}
	// A snapshot is a full copy of the text, so it can be saved before it is restored
	// into the editor — that only needs the local record, never the server.
	function backupSnapshot(snapshot: RecoverySnapshot) {
		try {
			downloadBodyBackup(
				snapshot.editable.name || draft.titles[options.kind()],
				snapshot.editable.content,
			);
			message.value = '已发起这份本机快照的正文 HTML 下载；不包含本地图片文件。';
		} catch {
			error.value = new Error('这份本机快照的正文备份下载失败，请重试恢复或手动复制正文。');
		}
	}
	const viewOnly = computed(() => {
		return options.viewable() && !options.writable();
	});
	const blocking = computed(() => {
		return !ready.value || !!pending.value || busy.value || candidates.value.length > 0;
	});
	onBeforeUnmount(() => {
		if (ready.value && options.writable()) {
			void flush();
		}
		disposed = true;
		epoch++;
		clearTimers();
		presence?.close();
	});
	return {
		upToDate: computed(() => {
			return !!savedAt.value && !error.value && durableState.value === editingState.value;
		}),
		ready,
		viewOnly,
		blocking,
		candidates,
		selected,
		pending,
		busy,
		readError,
		error: computed(() => {
			return readError.value || error.value?.message || '';
		}),
		message,
		issues,
		savedAt,
		retryRead: () => {
			if (options.viewable() && ready.value && readError.value) {
				readAttempt.value++;
			}
		},
		flush,
		discard,
		restore,
		backup,
		backupSnapshot,
	};
}
