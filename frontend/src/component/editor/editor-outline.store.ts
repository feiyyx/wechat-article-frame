import {
	onBeforeUnmount,
	ref,
	shallowRef,
	watch,
} from 'vue';
import type { Editor } from 'tinymce';

export const headingSelector = 'h1,h2,h3,h4,h5,h6';
export function outlineHeadings(body: HTMLElement) {
	const counts = new Map<string, number>();
	return Array.from(body.querySelectorAll<HTMLElement>(headingSelector)).map((node) => {
		const title = node.textContent?.trim() || '未命名标题';
		const count = (counts.get(title) ?? 0) + 1;
		counts.set(title, count);
		return {
			node,
			level: Number(node.nodeName[1]),
			title: count > 1 ? `${title}（${count}）` : title,
		};
	});
}
export function focusBlock(editor: Editor, node: HTMLElement) {
	if (editor.removed || !editor.getBody().contains(node)) {
		return false;
	}
	editor.focus();
	editor.selection.setCursorLocation(node, 0);
	node.scrollIntoView?.({ block: 'center' });
	editor.nodeChanged();
	return true;
}
export function useEditorOutline(current: () => Editor | undefined) {
	const entries = shallowRef<ReturnType<typeof outlineHeadings>>([]);
	const selected = ref(-1);
	const open = ref(false);
	let detach = () => {
	};
	function jump(index: number) {
		const item = entries.value[index];
		const editor = current();
		if (item && editor && focusBlock(editor, item.node)) {
			selected.value = index;
		}
	}
	watch(
		[current, open],
		([editor, expanded]) => {
			detach();
			entries.value = [];
			selected.value = -1;
			if (!editor || !expanded || editor.removed) {
				return;
			}
			let composing = false;
			let timer: ReturnType<typeof setTimeout> | undefined;
			const body = editor.getBody();
			function cursor() {
				if (composing || !editor || editor.removed) {
					return;
				}
				const node = editor.selection.getStart();
				let index = -1;
				for (const [i, item] of entries.value.entries()) {
					if (
						item.node.contains(node) ||
						item.node.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING
					) {
						index = i;
					}
				}
				selected.value = index;
			}
			function refresh() {
				if (!composing && !editor?.removed) {
					entries.value = outlineHeadings(body);
					cursor();
				}
			}
			function schedule() {
				clearTimeout(timer);
				if (!composing) {
					timer = setTimeout(refresh, 180);
				}
			}
			function begin() {
				composing = true;
				clearTimeout(timer);
			}
			function end() {
				composing = false;
				schedule();
			}
			editor.on('input change Undo Redo SetContent', schedule);
			editor.on('NodeChange', cursor);
			editor.on('compositionstart', begin);
			editor.on('compositionend', end);
			refresh();
			detach = () => {
				clearTimeout(timer);
				editor.off('input change Undo Redo SetContent', schedule);
				editor.off('NodeChange', cursor);
				editor.off('compositionstart', begin);
				editor.off('compositionend', end);
			};
		},
		{ immediate: true },
	);
	onBeforeUnmount(() => {
		return detach();
	});
	return {
		entries,
		selected,
		open,
		jump,
	};
}
