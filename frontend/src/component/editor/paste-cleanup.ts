import type { Editor } from 'tinymce';
import { shallowRef } from 'vue';
import { randomId } from '../../lib/random-id';

const properties = [
	'background',
	'background-color',
	'color',
	'font-size',
	'font-family',
	'font-weight',
	'font-style',
	'letter-spacing',
	'text-decoration',
	'text-decoration-line',
	'text-shadow',
];
const inlineFormatting = 'b,strong,i,em,s,strike,u,font,del,sub,sup';
const marker = 'data-wf-paste-scope';
function styled(node: HTMLElement) {
	return (
		node.matches(inlineFormatting) ||
		(!node.matches('img,hr,br') &&
			properties.some((name) => {
				return node.style.getPropertyValue(name);
			}))
	);
}
export function usePasteCleanup(publish: (html: string) => void) {
	const available = shallowRef(false);
	let expected = '';
	let action: (() => void) | undefined;
	function reset() {
		expected = '';
		action = undefined;
		available.value = false;
	}
	function register(editor: Editor) {
		let tag = '';
		// Mark only elements from the cleaned fragment. Drop even the temporary attribute
		// synchronously before the editor publishes its new content or records undo history.
		editor.on('BeforeSetContent', (event) => {
			if (!event.paste || !event.selection || !editor.initialized) {
				return;
			}
			reset();
			const template = document.createElement('template');
			template.innerHTML = event.content;
			tag = randomId();
			for (const node of template.content.querySelectorAll<HTMLElement>('*')) {
				if (styled(node)) {
					node.setAttribute(marker, tag);
				}
			}
			event.content = template.innerHTML;
		});
		editor.on('SetContent', (event) => {
			if (!tag || !event.paste) {
				return;
			}
			const body = editor.getBody();
			const nodes = Array.from(body.querySelectorAll<HTMLElement>(`[${marker}="${tag}"]`));
			tag = '';
			for (const node of nodes) {
				node.removeAttribute(marker);
			}
			if (!nodes.length) {
				return;
			}
			const html = editor.getContent();
			expected = html;
			available.value = true;
			action = () => {
				reset();
				if (
					editor.removed ||
					editor.mode.isReadOnly() ||
					editor.getContent() !== html ||
					nodes.some((node) => {
						return !body.contains(node);
					})
				) {
					return;
				}
				editor.focus();
				editor.undoManager.transact(() => {
					for (const node of nodes.reverse()) {
						for (const name of properties) {
							node.style.removeProperty(name);
						}
						node.removeAttribute('data-mce-style');
						if (!node.style.length) {
							node.removeAttribute('style');
						}
						if (node.matches(inlineFormatting)) {
							node.replaceWith(...Array.from(node.childNodes));
						}
					}
				});
				editor.nodeChanged();
				publish(editor.getContent());
			};
		});
		editor.on('BeforeInput Undo Redo remove', reset);
		editor.on('BeforeSetContent', (event) => {
			if (!event.paste && !event.selection) {
				reset();
			}
		});
	}
	return {
		available,
		register,
		validate: (html: string) => {
			if (action && expected !== html) {
				reset();
			}
		},
		reset,
		clear: () => {
			return action?.();
		},
	};
}
