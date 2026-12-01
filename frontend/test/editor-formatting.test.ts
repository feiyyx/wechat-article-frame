import {
	afterAll,
	beforeAll,
	beforeEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import type { Editor, TinyMCE } from 'tinymce';
import { createEditorOptions } from '../src/component/editor/editor-options';

let tiny: TinyMCE;
let editor: Editor;
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
const originalCss = Object.getOwnPropertyDescriptor(globalThis, 'CSS');
const originalEditable = Object.getOwnPropertyDescriptor(
	HTMLElement.prototype,
	'isContentEditable',
);
const originalContentEditable = Object.getOwnPropertyDescriptor(
	HTMLElement.prototype,
	'contentEditable',
);
const originalRangeRects = Object.getOwnPropertyDescriptor(Range.prototype, 'getClientRects');
const originalRangeBounds = Object.getOwnPropertyDescriptor(
	Range.prototype,
	'getBoundingClientRect',
);

beforeAll(async () => {
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		value: () => {
			return { matches: false };
		},
	});
	Object.defineProperty(globalThis, 'CSS', {
		configurable: true,
		value: {
			escape: (value: string) => {
				return value;
			},
		},
	});
	// jsdom has ranges but does not implement inherited contenteditable semantics.
	Object.defineProperty(HTMLElement.prototype, 'contentEditable', {
		configurable: true,
		get() {
			return this.getAttribute('contenteditable') ?? 'inherit';
		},
		set(value: string) {
			this.setAttribute('contenteditable', value);
		},
	});
	Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
		configurable: true,
		get() {
			return this.closest('[contenteditable]')?.getAttribute('contenteditable') === 'true';
		},
	});
	Object.defineProperty(Range.prototype, 'getClientRects', {
		configurable: true,
		value: () => {
			return [];
		},
	});
	Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
		configurable: true,
		value: () => {
			return new DOMRect();
		},
	});
	tiny = (await import('tinymce')).default;
	jest.requireActual('tinymce/models/dom/model');
	jest.requireActual('tinymce/icons/default/icons');
	const target = document.createElement('div');
	document.body.append(target);
	const instances = await tiny.init({
		target,
		inline: true,
		theme: false,
		skin: false,
		content_css: false,
		license_key: 'gpl',
		formats: createEditorOptions().formats,
		setup: createEditorOptions().setup,
	});
	editor = instances[0]!;
});

test('sanitized content is inserted through the real editor without losing the caret marker', () => {
	editor.selection.select(editor.getBody(), true);
	editor.insertContent('<h2>粘贴标题</h2><p style="color:red">插入的中文正文</p>');
	expect(editor.getBody().textContent).toContain('插入的中文正文');
	expect(editor.getContent()).not.toContain('mce_marker');
});

afterAll(() => {
	editor?.remove();
	document.body.replaceChildren();
	if (originalMatchMedia) {
		Object.defineProperty(window, 'matchMedia', originalMatchMedia);
	} else {
		Reflect.deleteProperty(window, 'matchMedia');
	}
	if (originalCss) {
		Object.defineProperty(globalThis, 'CSS', originalCss);
	} else {
		Reflect.deleteProperty(globalThis, 'CSS');
	}
	if (originalEditable) {
		Object.defineProperty(HTMLElement.prototype, 'isContentEditable', originalEditable);
	} else {
		Reflect.deleteProperty(HTMLElement.prototype, 'isContentEditable');
	}
	if (originalContentEditable) {
		Object.defineProperty(HTMLElement.prototype, 'contentEditable', originalContentEditable);
	} else {
		Reflect.deleteProperty(HTMLElement.prototype, 'contentEditable');
	}
	if (originalRangeRects) {
		Object.defineProperty(Range.prototype, 'getClientRects', originalRangeRects);
	} else {
		Reflect.deleteProperty(Range.prototype, 'getClientRects');
	}
	if (originalRangeBounds) {
		Object.defineProperty(Range.prototype, 'getBoundingClientRect', originalRangeBounds);
	} else {
		Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect');
	}
});

beforeEach(() => {
	editor.setContent(
		'<h2 style="color:red">标题</h2><p>第一段中文</p><p>第二段中文</p><p>未选中的段落</p>',
	);
	const blocks = editor.getBody().querySelectorAll('p');
	const range = document.createRange();
	range.setStart(blocks[0]!.firstChild!, 1);
	range.setEnd(blocks[1]!.firstChild!, 4);
	editor.selection.setRng(range);
	editor.undoManager.clear();
	editor.undoManager.add();
});

function openMenu(name: string) {
	const button = editor.ui.registry.getAll().buttons[name];
	if (!button || !('fetch' in button)) {
		throw new Error('Expected spacing menu');
	}
	let items: Parameters<Parameters<typeof button.fetch>[0]>[0] = [];
	button.fetch(
		(result) => {
			items = result;
		},
		{ pattern: '' },
		{} as never,
	);
	if (typeof items === 'string') {
		throw new Error('Expected menu items');
	}
	return items;
}

function choose(name: string, text: string) {
	const item = openMenu(name).find((entry) => {
		return typeof entry !== 'string' && 'text' in entry && entry.text === text;
	});
	if (!item || typeof item === 'string' || !('onAction' in item)) {
		throw new Error('Missing menu action');
	}
	item.onAction?.({} as never);
}

test('spacing formats only the selected blocks, keeps the selection, and publishes undoable changes', () => {
	const selected = editor.selection.getRng().toString();
	const before = editor.getContent();
	const changed = jest.fn();
	editor.on('change', changed);
	choose('paragraphafter', '24 px');
	const paragraphs = editor.getBody().querySelectorAll('p');
	expect(paragraphs[0]!.style.marginBottom).toBe('24px');
	expect(paragraphs[1]!.style.marginBottom).toBe('24px');
	expect(paragraphs[2]!.style.marginBottom).toBe('');
	expect(editor.getBody().querySelector('h2')?.style.color).toBe('red');
	expect(editor.selection.getRng().toString()).toBe(selected);
	expect(changed).toHaveBeenCalledTimes(1);
	const after = editor.getContent();
	editor.undoManager.undo();
	expect(editor.getContent()).toBe(before);
	editor.undoManager.redo();
	expect(editor.getContent()).toBe(after);
	editor.off('change', changed);
});

test('zero spacing and resetting one margin leave other typography and heading levels intact', () => {
	editor.selection.select(editor.getBody().querySelector('h2')!, true);
	choose('paragraphbefore', '16 px');
	choose('paragraphafter', '0 px');
	choose('paragraphbefore', '恢复默认');
	const heading = editor.getBody().querySelector('h2')!;
	expect(heading.style.marginTop).toBe('');
	expect(heading.style.marginBottom).toBe('0px');
	expect(heading.style.color).toBe('red');
});

test('the editor undo and redo shortcuts include custom paragraph spacing', () => {
	const before = editor.getContent();
	choose('paragraphafter', '16 px');
	const after = editor.getContent();
	const shortcut = (shiftKey: boolean) => {
		return editor.dispatch(
			'keydown',
			new KeyboardEvent('keydown', {
				key: shiftKey ? 'Z' : 'z',
				keyCode: 90,
				shiftKey,
				metaKey: tiny.Env.os.isMacOS(),
				ctrlKey: !tiny.Env.os.isMacOS(),
			}),
		);
	};
	shortcut(false);
	expect(editor.getContent()).toBe(before);
	shortcut(true);
	expect(editor.getContent()).toBe(after);
});

test('a collapsed caret applies spacing to its paragraph only', () => {
	const paragraphs = editor.getBody().querySelectorAll('p');
	editor.selection.setCursorLocation(paragraphs[1]!.firstChild!, 2);
	choose('paragraphbefore', '8 px');
	expect(paragraphs[0]!.style.marginTop).toBe('');
	expect(paragraphs[1]!.style.marginTop).toBe('8px');
	expect(paragraphs[2]!.style.marginTop).toBe('');
});

test.each(['', '-1', '201', '12px', 'Infinity', '1e2'])(
	'custom spacing rejects invalid input %j without changing the body',
	(pixels) => {
		const dialog = jest.spyOn(editor.windowManager, 'open').mockImplementation(() => {
			return {} as never;
		});
		const alert = jest.spyOn(editor.windowManager, 'alert').mockImplementation(() => {
		});
		choose('paragraphafter', '自定义…');
		const spec = dialog.mock.calls[0]![0];
		const before = editor.getContent();
		const close = jest.fn();
		spec.onSubmit?.({
			getData: () => {
				return { pixels };
			},
			close,
		} as never);
		expect(alert).toHaveBeenCalled();
		expect(close).not.toHaveBeenCalled();
		expect(editor.getContent()).toBe(before);
	},
);

test('native copy in the real editor keeps only selected content with image placeholders and no undo changes', () => {
	editor.setContent(
		'<p style="color:red">之前<img src="https://example.com/image.png">之后</p><p>未选正文</p>',
	);
	editor.undoManager.clear();
	editor.undoManager.add();
	const paragraph = editor.getBody().querySelector('p')!;
	const range = editor.dom.createRng();
	range.selectNodeContents(paragraph);
	editor.selection.setRng(range);
	const before = editor.getContent();
	const undoCount = editor.undoManager.data.length;
	const data = new Map<string, string>();
	const event = editor.dispatch('copy', {
		clipboardData: {
			clearData: () => {
				data.clear();
			},
			setData: (type: string, value: string) => {
				data.set(type, value);
			},
		},
	} as ClipboardEvent);
	expect(event.isDefaultPrevented()).toBe(true);
	expect([...data.keys()]).toEqual(['text/html', 'text/plain']);
	expect(data.get('text/plain')).toBe('之前[图片]之后');
	expect(data.get('text/html')).not.toMatch(/<img|example\.com|未选正文|data-mce/);
	expect(data.get('text/html')).toContain('color: red');
	expect(editor.getContent()).toBe(before);
	expect(editor.undoManager.data.length).toBe(undoCount);
	expect(editor.selection.getRng().toString()).toBe('之前之后');
});

test('custom decimal spacing restores the original selection after dialog focus and survives reload', () => {
	const dialog = jest.spyOn(editor.windowManager, 'open').mockImplementation(() => {
		return {} as never;
	});
	choose('paragraphafter', '自定义…');
	const spec = dialog.mock.calls[0]![0];
	editor.selection.setCursorLocation(editor.getBody().querySelector('h2')!.firstChild!, 0);
	spec.onSubmit?.({
		getData: () => {
			return { pixels: '12.5' };
		},
		close: jest.fn(),
	} as never);
	const html = editor.getContent();
	editor.setContent(html);
	expect(editor.getBody().querySelector('h2')?.style.marginBottom).toBe('');
	const paragraphs = editor.getBody().querySelectorAll('p');
	expect(paragraphs[0]!.style.marginBottom).toBe('12.5px');
	expect(paragraphs[1]!.style.marginBottom).toBe('12.5px');
	expect(paragraphs[2]!.style.marginBottom).toBe('');
});

function selectAll() {
	const range = editor.dom.createRng();
	range.selectNodeContents(editor.getBody());
	editor.selection.setRng(range);
}

function copyHtml(): string {
	const data = new Map<string, string>();
	editor.dispatch('copy', {
		clipboardData: {
			clearData: () => {
				data.clear();
			},
			setData: (type: string, value: string) => {
				data.set(type, value);
			},
		},
	} as ClipboardEvent);
	return data.get('text/html') ?? '';
}

function pasteHtml(html: string) {
	editor.execCommand('mceInsertClipboardContent', false, { html });
}

test('repeated in-editor copy and paste does not stack one more section per round', () => {
	editor.setContent('<p>甲<strong>乙</strong>丙</p>');
	for (let round = 0; round < 5; round++) {
		selectAll();
		const html = copyHtml();
		expect(html).toContain('data-wf-clipboard="1"');
		editor.setContent('<p></p>');
		editor.selection.setCursorLocation(editor.getBody().querySelector('p')!, 0);
		pasteHtml(html);
		expect(editor.getBody().querySelectorAll('section')).toHaveLength(0);
	}
	expect(editor.getBody().querySelectorAll('p')).toHaveLength(1);
	expect(editor.getBody().textContent).toBe('甲乙丙');
	expect(editor.getBody().querySelector('strong')?.textContent).toBe('乙');
	expect(editor.getContent()).not.toContain('data-wf-clipboard');
});

test('an author container survives repeated copies without gaining layers', () => {
	editor.setContent(
		'<section style="padding:12px;background-color:#fff0c2"><p>作者容器</p></section>',
	);
	for (let round = 0; round < 3; round++) {
		selectAll();
		const html = copyHtml();
		editor.setContent('<p></p>');
		editor.selection.setCursorLocation(editor.getBody().querySelector('p')!, 0);
		pasteHtml(html);
		const sections = editor.getBody().querySelectorAll('section');
		expect(sections).toHaveLength(1);
		expect(sections[0]!.getAttribute('style')).toContain('padding: 12px');
		expect(editor.getContent()).not.toContain('data-wf-clipboard');
	}
});

test('copying one bold character pastes it back inside the same paragraph', () => {
	editor.setContent('<p>甲<strong>乙</strong>丙</p>');
	const bold = editor.getBody().querySelector('strong')!.firstChild!;
	const range = editor.dom.createRng();
	range.setStart(bold, 0);
	range.setEnd(bold, 1);
	editor.selection.setRng(range);
	const html = copyHtml();
	expect(html).toContain('data-wf-selection="inline"');
	expect(html).not.toContain('<p>');
	editor.setContent('<p>前后</p>');
	const text = editor.getBody().querySelector('p')!.firstChild!;
	editor.selection.setCursorLocation(text, 1);
	pasteHtml(html);
	const paragraphs = editor.getBody().querySelectorAll('p');
	expect(paragraphs).toHaveLength(1);
	expect(paragraphs[0]!.textContent).toBe('前乙后');
	expect(paragraphs[0]!.querySelector('strong')?.textContent).toBe('乙');
	expect(editor.getContent()).not.toContain('data-wf-clipboard');
});

test('copying a whole paragraph keeps its block, list and table structure', () => {
	editor.setContent(
		'<ul><li>第一项</li><li>第二项</li></ul><table><tr><td>左</td><td>右</td></tr></table>',
	);
	selectAll();
	const html = copyHtml();
	const copied = new DOMParser().parseFromString(html, 'text/html');
	expect(copied.querySelectorAll('li')).toHaveLength(2);
	expect(copied.querySelectorAll('td')).toHaveLength(2);
	editor.setContent('<p></p>');
	editor.selection.setCursorLocation(editor.getBody().querySelector('p')!, 0);
	pasteHtml(html);
	expect(editor.getBody().querySelectorAll('li')).toHaveLength(2);
	expect(editor.getBody().querySelectorAll('td')).toHaveLength(2);
	expect(editor.getContent()).not.toContain('data-wf-clipboard');
});

test('copy output re-pastes as internal HTML, keeping intentional backgrounds without persisting clipboard markers', () => {
	editor.setContent(
		'<p style="text-align:center"><span style="background-color:#fff0c2;color:red">内部复制</span><img src="https://example.com/image.png"></p>',
	);
	const range = editor.dom.createRng();
	range.selectNodeContents(editor.getBody());
	editor.selection.setRng(range);
	const data = new Map<string, string>();
	editor.dispatch('copy', {
		clipboardData: {
			clearData: () => {
				data.clear();
			},
			setData: (type: string, value: string) => {
				data.set(type, value);
			},
		},
	} as ClipboardEvent);
	editor.setContent('<p></p>');
	editor.selection.setCursorLocation(editor.getBody().querySelector('p')!, 0);
	editor.execCommand('mceInsertClipboardContent', false, { html: data.get('text/html')! });
	expect(editor.getBody().querySelector('span')?.style.backgroundColor).toBe(
		'rgb(255, 240, 194)',
	);
	expect(editor.getBody().querySelector('p')?.style.textAlign).toBe('center');
	expect(editor.getContent()).toContain('[图片]');
	expect(editor.getContent()).not.toMatch(/x-tinymce|<img|data-wf-clipboard/);
	expect([...data.keys()]).toEqual(['text/html', 'text/plain']);
});
