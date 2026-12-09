import {
	afterAll,
	beforeAll,
	expect,
	jest,
	test,
} from '@jest/globals';
import type { TinyMCE } from 'tinymce';
import { createEditorOptions } from '../src/component/editor/editor-options';
import { normalizeImportedHtml, normalizePastedHtml } from '../src/component/editor/normalize-html';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const browserCopiedHeading = readFileSync(
	resolve(__dirname, 'fixtures/browser-copied-heading.html'),
	'utf8',
);

// Exact HTML supplied in the report; the heading's section wrapper lost its parent styles.
const wechatHeading =
	'<h1 style="line-height: 2em; text-align: center; margin-bottom: 0px; visibility: visible;" data-pm-slice="0 0 []"><section style="visibility: visible;"><span leaf="" style="visibility: visible;"><span textstyle="" style="font-size: 24px; letter-spacing: 2px; color: rgb(255, 127, 170); visibility: visible;" class="js_darkmode__0">“First Kissから始まる、ふたりの恋のヒストリー”</span></span></section></h1>';

let tiny: TinyMCE;
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, 'matchMedia');
const originalCss = Object.getOwnPropertyDescriptor(globalThis, 'CSS');
beforeAll(async () => {
	Object.defineProperty(window, 'matchMedia', {
		configurable: true,
		value: jest.fn(() => {
			return { matches: false };
		}),
	});
	// JSDOM lacks CSS.escape; TinyMCE uses it here only for schema element names.
	Object.defineProperty(globalThis, 'CSS', {
		configurable: true,
		value: {
			escape: (name: string) => {
				return name.replace(/[^a-zA-Z0-9_-]/g, (char) => {
					return `\\${char}`;
				});
			},
		},
	});
	tiny = (await import('tinymce')).default;
});
afterAll(() => {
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
});

function importHtml(
	content: string,
	mode: 'paste' | 'load',
	{ preserveBackground = false, internal = false, recognizeWechatTitle = true } = {},
) {
	const options = createEditorOptions(
		() => {
			return preserveBackground;
		},
		() => {
			return recognizeWechatTitle;
		},
	);
	const editor = new tiny.Editor('html-regression', options, tiny.EditorManager);
	let input: string;
	if (mode === 'paste') {
		const event = { content, internal };
		options.paste_preprocess?.(editor, event);
		input = event.content;
	} else {
		input = editor.dispatch('BeforeSetContent', { content, format: 'html', set: true }).content;
	}
	editor.off();
	const schema = tiny.html.Schema({ invalid_elements: options.invalid_elements });
	const parser = tiny.html.DomParser({ sanitize: true }, schema);
	const node = parser.parse(input, { forced_root_block: false, isRootContent: true });
	const result = tiny.html.Serializer({ validate: true }, schema).serialize(node);
	return new DOMParser().parseFromString(result, 'text/html').body;
}

test.each([
	['', '<h1>复制的源码</h1>', false, 'html-source', '<p>&lt;h1&gt;复制的源码&lt;/h1&gt;</p>'],
	['<h1 style="color:red">标题</h1>', '标题', true, 'text', '<p>标题</p>'],
	['<p>正文</p>', '正文', false, 'html', '<p>正文</p>'],
] as const)(
	'paste hooks respect browser HTML and literal text for %s / %s',
	(html, text, plain, source, content) => {
		const reports: Array<{ source?: string }> = [];
		const options = createEditorOptions(undefined, undefined, (result) => {
			reports.push(result);
		});
		const editor = new tiny.Editor('clipboard-regression', options, tiny.EditorManager);
		jest.spyOn(editor, 'queryCommandState').mockReturnValue(plain);
		editor.dispatch('paste', {
			clipboardData: {
				getData: (type: string) => {
					return type === 'text/html' ? html : text;
				},
			},
		} as never);
		expect(reports.at(-1)?.source).toBeUndefined();
		const event = { content, internal: false };
		options.paste_preprocess?.(editor, event);
		expect(reports.at(-1)?.source).toBe(source);
		const body = new DOMParser().parseFromString(event.content, 'text/html').body;
		if (source === 'html-source') {
			expect(body.querySelector('h1')).toBeNull();
			expect(body.textContent).toBe('<h1>复制的源码</h1>');
		} else if (plain) {
			expect(body.querySelector('[style]')).toBeNull();
		}
		editor.off();
	},
);

test.each(['paste', 'load'] as const)(
	'%s preserves the reported WeChat heading formatting',
	(mode) => {
		const body = importHtml(wechatHeading, mode);
		const heading = body.querySelector('h1');
		expect(heading?.style.textAlign).toBe('center');
		expect(heading?.style.lineHeight).toBe('2em');
		expect(heading?.style.marginBottom).toBe('0px');
		const text = heading?.querySelector<HTMLElement>('span[style*="color"]');
		expect(text?.style.color).toBe('rgb(255, 127, 170)');
		expect(text?.style.fontSize).toBe('24px');
		expect(text?.style.letterSpacing).toBe('2px');
		expect(heading?.textContent).toBe('“First Kissから始まる、ふたりの恋のヒストリー”');
		expect(importHtml(body.innerHTML, mode).innerHTML).toBe(body.innerHTML);
	},
);

test.each(['paste', 'load'] as const)('%s strips user-supplied editor bookmarks', (mode) => {
	const body = importHtml(
		'<span id="mce_marker" data-mce-type="bookmark">&#xFEFF;</span><p>保留正文</p>',
		mode,
	);
	expect(body.textContent).toContain('保留正文');
	expect(body.querySelector('[id], [data-mce-type]')).toBeNull();
});

test('nested heading wrappers keep their own layout and inline formatting', () => {
	const body = importHtml(
		'<h3 style="text-align:right"><section style="color:#176b50"><div style="background-color:#fff0c2"><em>嵌套引言</em></div></section></h3>',
		'load',
	);
	const heading = body.querySelector('h3');
	expect(heading?.style.textAlign).toBe('right');
	expect(heading?.querySelector<HTMLElement>('span[style*="color"]')?.style.color).toBe(
		'rgb(23, 107, 80)',
	);
	expect(
		heading?.querySelector<HTMLElement>('span[style*="background"]')?.style.backgroundColor,
	).toBe('rgb(255, 240, 194)');
	expect(heading?.querySelector('em')?.textContent).toBe('嵌套引言');
	expect(heading?.querySelectorAll('span[style*="display: block"]')).toHaveLength(2);
});

test.each(['paste', 'load'] as const)(
	'%s normalization retains TinyMCE security filtering',
	(mode) => {
		const body = importHtml(
			'<h1 style="text-align:center"><section onclick="alert(1)"><span style="color:#ff7faa" onmouseover="alert(2)">安全正文</span><a href="javascript:alert(3)">链接</a></section></h1><script>alert(4)</script><iframe src="https://example.com"></iframe>',
			mode,
		);
		expect(body.textContent).toBe('安全正文链接');
		expect(body.querySelector('script,iframe')).toBeNull();
		expect(body.querySelector('[onclick],[onmouseover],[href^="javascript:"]')).toBeNull();
		expect(body.querySelector('h1')?.style.textAlign).toBe('center');
	},
);

test('normalization leaves regular headings and standalone layout sections unchanged', () => {
	const html =
		'<h2><span style="color:red">普通标题</span></h2><section><p>普通正文</p></section>';
	expect(normalizeImportedHtml(html)).toBe(html);
	const table =
		'<h2><section><table><tbody><tr><td>复杂结构</td></tr></tbody></table></section></h2>';
	expect(normalizeImportedHtml(table)).toBe(table);
});

test('external browser paste clears the copied page background and restores paragraph alignment', () => {
	const body = importHtml(browserCopiedHeading, 'paste');
	const heading = body.querySelector('h2');
	expect(heading?.style.textAlign).toBe('center');
	const text = heading?.querySelector('span');
	expect(text?.style.backgroundColor).toBe('');
	expect(text?.getAttribute('data-mce-style')).toBeNull();
	expect(text?.style.color).toBe('rgb(228, 113, 152)');
	expect(text?.style.fontSize).toBe('24px');
	expect(text?.style.fontWeight).toBe('400');
});

test.each(['load', 'internal-paste', 'preserve-background'] as const)(
	'%s keeps intentional background formatting',
	(mode) => {
		const body = importHtml(browserCopiedHeading, mode === 'load' ? 'load' : 'paste', {
			internal: mode === 'internal-paste',
			preserveBackground: mode === 'preserve-background',
		});
		expect(body.querySelector('span')?.style.backgroundColor).toBe('rgb(25, 25, 25)');
		expect(body.querySelector('h2')?.style.textAlign).toBe('center');
	},
);

test('external paste removes shorthand and legacy backgrounds without removing other formatting', () => {
	const body = importHtml(
		'<div bgcolor="#191919" background="https://example.com/bg.png" style="background:#191919 url(https://example.com/bg.png);border:1px solid red;padding:12px"><span style="background-color:#191919;color:#e47198">正文</span></div>',
		'paste',
	);
	expect(body.querySelector('[bgcolor],[background]')).toBeNull();
	expect(body.querySelector('div')?.style.background).toBe('');
	expect(body.querySelector('div')?.style.padding).toBe('12px');
	expect(body.querySelector('div')?.style.border).toContain('red');
	expect(body.querySelector('span')?.style.color).toBe('rgb(228, 113, 152)');
});

test('mixed inline alignments and explicit paragraph alignments are not overwritten', () => {
	const mixed = importHtml(
		'<p><span style="text-align:center">第一段</span><span style="text-align:right">第二段</span></p>',
		'paste',
	);
	expect(mixed.querySelector('p')?.style.textAlign).toBe('');
	const explicit = importHtml(
		'<h1 style="text-align:left"><span style="text-align:center">标题</span></h1>',
		'paste',
	);
	expect(explicit.querySelector('h1')?.style.textAlign).toBe('left');
});

test('foreign namespaces do not interrupt paste cleanup or bypass sanitization', () => {
	const body = importHtml(
		'<p>正常正文</p><math><mi>x</mi></math><svg onload="alert(1)"><script>alert(2)</script></svg>',
		'paste',
	);
	expect(body.querySelector('p')?.textContent).toBe('正常正文');
	expect(body.querySelector('script,[onload]')).toBeNull();
});

test('disabling heading recognition keeps an aligned fragment as a paragraph', () => {
	const source = new DOMParser().parseFromString(browserCopiedHeading, 'text/html');
	const fragment = source.querySelector('span')!.outerHTML;
	const body = importHtml(normalizePastedHtml(fragment, { recognizeWechatTitle: false }), 'load');
	expect(body.querySelector('h1,h2')).toBeNull();
	expect(body.querySelector('p')?.style.textAlign).toBe('center');
	expect(body.querySelector('span')?.style.backgroundColor).toBe('');
	expect(body.querySelector('span')?.style.fontSize).toBe('24px');
});

test('ordinary inline fragments stay inline unless they replace an entire block', () => {
	const fragment = '<span style="color:#e47198">行内文字</span>';
	expect(normalizePastedHtml(fragment)).toBe(fragment);
	const body = importHtml(normalizePastedHtml(fragment, { standalone: true }), 'load');
	expect(body.querySelector('p')?.textContent).toBe('行内文字');
	expect(body.querySelector('h1,h2')).toBeNull();
});

test('plain text is not forced into a new paragraph by the fragment rules', () => {
	expect(normalizePastedHtml('普通文字', { standalone: true })).toBe('普通文字');
});

test('internal aligned fragments retain paragraph alignment when replacing an empty block', () => {
	const fragment = '<span style="color:#e47198;text-align:center;font-size:24px">引言</span>';
	const html = normalizePastedHtml(fragment, { internal: true, standalone: true });
	const body = importHtml(html, 'load');
	expect(body.querySelector('p')?.style.textAlign).toBe('center');
	expect(body.querySelector('span')?.style.fontSize).toBe('24px');
	expect(normalizePastedHtml(fragment, { internal: true })).toBe(fragment);
});

test('the paste hook infers the reported WeChat title style as h1 while retaining typography', () => {
	const raw = readFileSync(
		resolve(__dirname, 'fixtures/browser-clipboard-fragment.html'),
		'utf8',
	);
	expect(new DOMParser().parseFromString(raw, 'text/html').querySelector('h1')).toBeNull();
	const body = importHtml(raw, 'paste');
	const heading = body.querySelector('h1');
	expect(heading?.style.textAlign).toBe('center');
	expect(heading?.style.lineHeight).toBe('2em');
	expect(heading?.style.marginBottom).toBe('0px');
	expect(heading?.style.fontSize).toBe('24px');
	expect(body.querySelector('span')?.style.fontSize).toBe('24px');
	expect(body.querySelector('span')?.style.backgroundColor).toBe('');
	expect(body.querySelector('span')?.style.color).toBe('rgb(228, 113, 152)');
	expect(body.querySelector('span')?.style.letterSpacing).toBe('2px');
	expect(body.querySelector('span')?.style.fontWeight).toBe('400');
	expect(body.querySelector('meta,p')).toBeNull();
	expect(importHtml(body.innerHTML, 'load').innerHTML).toBe(body.innerHTML);
});

test('the recognition switch preserves the original paragraph fallback', () => {
	const raw = readFileSync(
		resolve(__dirname, 'fixtures/browser-clipboard-fragment.html'),
		'utf8',
	);
	const body = importHtml(raw, 'paste', { recognizeWechatTitle: false });
	expect(body.querySelector('h1')).toBeNull();
	expect(body.querySelector('p')?.style.textAlign).toBe('center');
});

test.each([
	'<span style="font-size:24px;text-align:center;font-weight:400">没有标题字间距的正文</span>',
	'<span style="font-size:16px;text-align:center;font-weight:400;letter-spacing:2px">正常字号的正文</span>',
	'<span style="font-size:24px;text-align:center;font-weight:700;letter-spacing:2px">不同字重的内容</span>',
	'<span style="font-size:24px;text-align:center;font-weight:400;letter-spacing:2px">标题样式</span><span style="font-size:16px;text-align:center">普通正文</span>',
])('heading inference leaves nonmatching and mixed typography as paragraphs: %s', (html) => {
	const body = importHtml(html, 'paste');
	expect(body.querySelector('h1')).toBeNull();
	expect(body.querySelector('p')).not.toBeNull();
});

test('explicit heading and paragraph tags take precedence over the inferred title profile', () => {
	const style = 'font-size:24px;text-align:center;font-weight:400;letter-spacing:2px';
	for (const tag of ['p', 'h2', 'h3']) {
		const body = importHtml(
			`<${tag}><span style="${style}">保留明确标签</span></${tag}>`,
			'paste',
		);
		expect(body.firstElementChild?.localName).toBe(tag);
		expect(body.querySelector('h1')).toBeNull();
	}
});

test('internal copy and plain text do not use external heading inference', () => {
	const raw = readFileSync(
		resolve(__dirname, 'fixtures/browser-clipboard-fragment.html'),
		'utf8',
	);
	expect(importHtml(raw, 'paste', { internal: true }).querySelector('h1')).toBeNull();
	expect(importHtml('纯文本标题', 'paste').querySelector('h1')).toBeNull();
});

test('inferred headings still pass through the real TinyMCE sanitizer', () => {
	const html =
		'<meta charset="utf-8"><span onclick="alert(1)" style="font-size:24px;text-align:center;letter-spacing:2px;font-weight:400">保留引言</span>';
	const body = importHtml(html, 'paste');
	expect(body.querySelector('h1')?.textContent).toBe('保留引言');
	expect(body.querySelector('[onclick],meta')).toBeNull();
});

const repeatedBodyStyle =
	'font-family: -apple-system, &quot;PingFang SC&quot;, sans-serif; font-size: 16px; font-weight: 400; line-height: 1.8; color: rgb(51, 51, 51); text-align: left;';

test('external paste collapses sections that only repeat the parent typography', () => {
	const nested = Array.from({ length: 5 }).reduce<string>((inner) => {
		return `<section style="${repeatedBodyStyle}">${inner}</section>`;
	}, '<p>正文<strong>加粗</strong></p>');
	const body = importHtml(nested, 'paste');
	expect(body.querySelectorAll('section')).toHaveLength(1);
	expect(body.querySelector('section')?.getAttribute('style')).toContain('font-size: 16px');
	expect(body.textContent).toBe('正文加粗');
	expect(body.querySelector('strong')?.textContent).toBe('加粗');
});

test.each(['padding: 12px', 'background-color: rgb(255, 0, 0)', 'font-size: 14px'])(
	'external paste retains pure block wrappers that add %s',
	(style) => {
		const body = importHtml(
			`<section style="${repeatedBodyStyle}"><div style="${style}"><p>正文</p></div></section>`,
			'paste',
			{ preserveBackground: true },
		);
		expect(body.querySelector('section > div')?.getAttribute('style')).toContain(style);
		expect(body.querySelector('section > div > p')?.textContent).toBe('正文');
	},
);

test('external paste retains a block wrapper with an authored title', () => {
	const body = importHtml('<section><div title="附注"><p>正文</p></div></section>', 'paste');
	expect(body.querySelector('section > div[title="附注"] > p')?.textContent).toBe('正文');
});

test('external paste preserves separate lines made of sibling text blocks', () => {
	const body = importHtml(
		`<section style="${repeatedBodyStyle}"><div style="${repeatedBodyStyle}">第一行</div><section style="${repeatedBodyStyle}"><strong>第二行</strong></section></section>`,
		'paste',
	);
	const lines = Array.from(body.firstElementChild?.children ?? []);
	expect(
		lines.map((line) => {
			return [line.localName, line.textContent];
		}),
	).toEqual([
		['div', '第一行'],
		['section', '第二行'],
	]);
	expect(lines[1]?.querySelector('strong')?.textContent).toBe('第二行');
});

test('external paste retains block boundaries between inline siblings', () => {
	const body = importHtml(
		'<section>前<em>文</em><div>中间一行</div><strong>后</strong>文</section>',
		'paste',
	);
	expect(body.querySelector('section')?.innerHTML).toBe(
		'前<em>文</em><div>中间一行</div><strong>后</strong>文',
	);
});

test.each([
	['<br>', 'br'],
	['&nbsp;', null],
	['<img src="https://example.com/line.png" alt="图片">', 'img'],
])('external paste keeps an independent line containing %s', (content, tag) => {
	const body = importHtml(`<section>前文<div>${content}</div>后文</section>`, 'paste');
	const line = body.querySelector('section > div');
	expect(line).not.toBeNull();
	if (tag) {
		expect(line?.firstElementChild?.localName).toBe(tag);
	} else {
		expect(line?.textContent).toBe('\u00a0');
	}
});

test.each([
	['<p style="display: inline">行内段落</p>', 'p'],
	['&nbsp;<p>段落</p>', 'p'],
	['<span style="color: red"><strong>行内文字</strong></span><p>段落</p>', 'span'],
])('external paste keeps a block with inline content next to other content: %s', (content, tag) => {
	const body = importHtml(`<section>前文<div>${content}</div>后文</section>`, 'paste');
	expect(body.querySelector(`section > div > ${tag}`)).not.toBeNull();
});

test('external paste collapses pure wrappers around semantic blocks and indentation', () => {
	const body = importHtml(
		`<section><div data-role="wrapper">
			<!-- clipboard comment -->
			<h2>标题</h2>
			<p>正文<strong>加粗</strong></p>
			<blockquote><p>引用</p></blockquote>
			<ol start="3"><li>列表项</li></ol>
			<table><tbody><tr><td>单元格</td></tr></tbody></table>
			<pre>甲\n  乙</pre>
		</div></section>`,
		'paste',
	);
	expect(
		Array.from(body.querySelector('section')?.children ?? [], (block) => {
			return block.localName;
		}),
	).toEqual(['h2', 'p', 'blockquote', 'ol', 'table', 'pre']);
	expect(body.querySelector('p > strong')?.textContent).toBe('加粗');
	expect(body.querySelector('blockquote > p')?.textContent).toBe('引用');
	expect(body.querySelector('ol[start="3"] > li')?.textContent).toBe('列表项');
	expect(body.querySelector('table > tbody > tr > td')?.textContent).toBe('单元格');
	expect(body.querySelector('pre')?.textContent).toBe('甲\n  乙');
});

test('external paste keeps whitespace preserved by an ancestor inside a block', () => {
	const html = normalizePastedHtml(
		'<section style="white-space: pre-wrap"><div><section>\n<p>正文</p></section></div></section>',
	);
	const body = new DOMParser().parseFromString(html, 'text/html').body;
	expect(body.querySelector('section > section')?.firstChild?.nodeValue).toBe('\n');
});

test.each(['font-size: 1.2em', 'font-size: 120%', 'font-weight: bolder'])(
	'external paste retains nested typography when %s compounds at each level',
	(style) => {
		const body = importHtml(
			`<section style="${style}"><div style="${style}"><p>正文</p></div></section>`,
			'paste',
		);
		expect(body.querySelector('section > div > p')?.textContent).toBe('正文');
	},
);

test('external paste drops inherit-only typography wrappers from WeChat markup', () => {
	const body = importHtml(
		`<section style="${repeatedBodyStyle}"><section style="font-family: inherit; line-height: inherit; text-align: inherit"><p>公众号正文</p></section></section>`,
		'paste',
	);
	expect(body.querySelectorAll('section')).toHaveLength(1);
	expect(body.textContent).toBe('公众号正文');
});

test.each(['paste', 'load'] as const)(
	'%s outside external paste leaves an authored nested section chain untouched',
	(mode) => {
		const body = importHtml(
			`<section style="${repeatedBodyStyle}"><section style="${repeatedBodyStyle}"><p>作者结构</p></section></section>`,
			mode,
			{ internal: true },
		);
		expect(body.querySelectorAll('section')).toHaveLength(2);
	},
);

test('external paste also collapses our own unmarked article wrapper chain', () => {
	const wrapperStyle = `${repeatedBodyStyle} white-space: normal; overflow-wrap: anywhere;`;
	const nested = Array.from({ length: 4 }).reduce<string>((inner) => {
		return `<section style="${wrapperStyle}">${inner}</section>`;
	}, '<p>往返正文</p>');
	const body = importHtml(nested, 'paste');
	expect(body.querySelectorAll('section')).toHaveLength(1);
	expect(body.querySelector('section')?.style.fontSize).toBe('16px');
	expect(body.textContent).toBe('往返正文');
});

test('repeated external round trips stay at two wrappers instead of growing', () => {
	const ourWrapper = `${repeatedBodyStyle} white-space: normal; overflow-wrap: anywhere;`;
	let html = '<p>往返正文</p>';
	for (let round = 0; round < 5; round++) {
		html = normalizePastedHtml(
			`<section style="${repeatedBodyStyle}"><section style="${ourWrapper}">${html}</section></section>`,
			{},
		);
	}
	const body = new DOMParser().parseFromString(html, 'text/html').body;
	let depth = 0;
	let node: Element | null = body.querySelector('p');
	for (; node && node !== body; node = node.parentElement) {
		if (node.localName === 'section' || node.localName === 'div') {
			depth++;
		}
	}
	expect(depth).toBe(2);
	expect(body.textContent).toBe('往返正文');
});

test('external paste ignores WeChat data markers when collapsing wrappers', () => {
	const body = importHtml(
		`<section data-role="outer" style="${repeatedBodyStyle}"><section data-role="inner" style="${repeatedBodyStyle}"><p>带标记的正文</p></section></section>`,
		'paste',
	);
	expect(body.querySelectorAll('section')).toHaveLength(1);
	expect(body.textContent).toBe('带标记的正文');
});
