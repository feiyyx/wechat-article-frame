import {
	computed,
	onBeforeUnmount,
	ref,
	shallowRef,
	watch,
} from 'vue';
import {
	prepareArticleClipboard,
	readArticleSelection,
	selectionCovers,
	type ArticleClipboardBody,
} from './article-output';
import { copyEventBody, writeArticleClipboard, type CopyResult } from './copy-clipboard';

import type { ImagePlacement } from './image-placements';

interface CopySnapshot {
	html: string;
	body: ArticleClipboardBody;
	rows: ImagePlacement[];
}
function capture(html: string): CopySnapshot {
	let rows: ImagePlacement[] = [];
	const body = prepareArticleClipboard(html, 'document', (result) => {
		rows = result;
	});
	return { html, body, rows };
}
// Only the editor and its live preview share this record. Other previews own theirs.
export function useCopySession(currentHtml: () => string, identity?: () => string) {
	const last = shallowRef<CopySnapshot>();
	const checked = ref(new Set<number>());
	const epoch = ref(0);
	const waiting = ref(false);
	function invalidate() {
		epoch.value++;
		waiting.value = false;
	}
	watch(currentHtml, invalidate, { flush: 'sync' });
	if (identity) {
		watch(
			identity,
			() => {
				invalidate();
				last.value = undefined;
				checked.value.clear();
			},
			{ flush: 'sync' },
		);
	}
	function accept(snapshot: CopySnapshot) {
		if (snapshot.html !== currentHtml()) {
			return;
		}
		last.value = snapshot;
		checked.value.clear();
		waiting.value = false;
	}
	return {
		last,
		checked,
		epoch,
		waiting,
		accept,
		stale: computed(() => {
			return !!last.value && last.value.html !== currentHtml();
		}),
	};
}
export type CopySession = ReturnType<typeof useCopySession>;
export function useArticleCopy(
	currentHtml: () => string,
	session: CopySession = useCopySession(currentHtml),
) {
	const placements = computed(() => {
		return session.last.value?.rows ?? [];
	});
	let manualSnapshot: CopySnapshot | undefined;

	const busy = ref(false);
	const message = ref('');
	const failed = ref(false);
	const manual = shallowRef<ArticleClipboardBody>();
	const manualRoot = ref<HTMLElement>();
	let alive = true;

	function receive(result: CopyResult) {
		if (!alive) {
			return;
		}
		failed.value = !!result.error;
		manual.value = result.error ? result.body : undefined;
		manualSnapshot = undefined;
		message.value =
			result.error ??
			(result.body.imageCount
				? `已复制正文，${result.body.imageCount} 张图片已替换为 [图片]，请在公众号重新添加图片。`
				: '已复制带格式正文和纯文本。');
	}
	async function copy() {
		if (busy.value) {
			return;
		}
		const snapshot = capture(currentHtml());
		const { body } = snapshot;
		const request = ++session.epoch.value;
		const active = () => {
			return alive && request === session.epoch.value && currentHtml() === snapshot.html;
		};
		busy.value = true;
		message.value = '';
		manual.value = undefined;
		try {
			await writeArticleClipboard(body);
			if (active()) {
				session.accept(snapshot);
				receive({ body });
			}
		} catch (error) {
			if (active()) {
				const reason =
					error instanceof DOMException
						? error.name === 'NotAllowedError' || error.name === 'SecurityError'
							? '浏览器拒绝了剪贴板权限，请在下方手动复制正文或纯文本。'
							: '复制失败，请在下方手动复制正文或纯文本。'
						: error instanceof Error && /^(当前地址|浏览器不支持)/.test(error.message)
							? error.message
							: '复制失败，请在下方手动复制正文或纯文本。';
				receive({ body, error: reason });
				manualSnapshot = snapshot;
				session.waiting.value = true;
			}
		} finally {
			if (request === session.epoch.value) {
				busy.value = false;
			}
		}
	}
	function manualCopy(event: ClipboardEvent) {
		const root = manualRoot.value;
		const prepared = manual.value;
		if (!root || !prepared) {
			return;
		}
		const selection = root.ownerDocument.getSelection();
		// The panel already shows the typeset copy. Selecting all of it must write that
		// copy unchanged instead of wrapping the prepared body a second time.
		if (!selection || selection.isCollapsed || selectionCovers(root, selection)) {
			const result = copyEventBody(event, prepared);
			if (!result.error && manualSnapshot) {
				session.accept(manualSnapshot);
			}
			failed.value = !!result.error;
			message.value = result.error ?? '已复制准备好的正文。';
			return;
		}
		const partial = readArticleSelection(root, selection);
		if (partial) {
			// Keep the manual panel mounted so that copying cannot disturb its selection.
			const result = copyEventBody(
				event,
				prepareArticleClipboard(partial.html, partial.inline ? 'inline' : 'fragment'),
			);
			failed.value = !!result.error;
			message.value = result.error ?? '已手动复制选中的正文。';
		}
	}
	function openManual() {
		session.epoch.value++;
		manualSnapshot = capture(currentHtml());
		manual.value = manualSnapshot.body;
		session.waiting.value = true;
		failed.value = false;
		message.value = '正文已准备好，请在下方选中后按 Ctrl / ⌘ + C，也可以复制纯文本。';
	}
	function selectManual() {
		const root = manualRoot.value;
		if (root) {
			root.focus();
			const range = root.ownerDocument.createRange();
			range.selectNodeContents(root);
			const selection = root.ownerDocument.getSelection();
			selection?.removeAllRanges();
			selection?.addRange(range);
		}
	}
	watch(
		session.epoch,
		() => {
			busy.value = false;
			manualSnapshot = undefined;
			message.value = '';
			manual.value = undefined;
		},
		{ flush: 'sync' },
	);
	onBeforeUnmount(() => {
		alive = false;
	});
	return {
		session,
		placements,
		busy,
		message,
		failed,
		manual,
		manualRoot,
		copy,
		receive,
		manualCopy,
		openManual,
		selectManual,
	};
}

export type ArticleCopyState = ReturnType<typeof useArticleCopy>;
