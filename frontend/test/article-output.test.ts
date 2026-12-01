import { expect, test } from '@jest/globals';
import {
	clipboardShellAttribute,
	prepareArticleClipboard,
	readArticleSelection,
	unwrapOwnClipboard,
} from '../src/component/editor/article-output';
import { articleContentStyle } from '../src/component/editor/content-style';
import { articleStyleVersion } from '../../backend/app/lib/article-style';

function parse(html: string) {
	const template = document.createElement('template');
	template.innerHTML = html;
	return template.content;
}

test('all image sources become literal ordered placeholders, including image-only links', () => {
	const html =
		'<p>之前<a href="http://private.example/image.png"><img src="/api/images/1" alt="机密说明"></a>之后<img src="https://remote.example/image.png"><img src="data:image/png;base64,AAAA"><img src="blob:https://private.example/temporary"><img src="file:///private/image.png"></p><p>结尾</p>';
	const result = prepareArticleClipboard(html);
	expect(result.imageCount).toBe(5);
	expect(result.text).toBe('之前[图片]之后[图片][图片][图片][图片]\n\n结尾');
	expect(result.html.match(/\[图片\]/g)).toHaveLength(5);
	expect(result.html).not.toMatch(
		/<img|src=|private\.example|remote\.example|base64|机密说明|file:\/\/|blob:/,
	);
	expect(parse(result.html).querySelector('a')).toBeNull();
	expect(html).toContain('<img');
});

test('v1 defaults are self-contained, while explicit typography and paragraph spacing win', () => {
	const result = prepareArticleClipboard(
		'<h2 style="font-weight:400;text-align:center;font-size:24px">标题</h2><p style="color:#e47198;margin-top:12.5px;margin-bottom:0;line-height:2"><span style="letter-spacing:2px">正文<strong>加粗</strong></span></p><blockquote>引文</blockquote>',
	);
	const body = parse(result.html);
	const root = body.querySelector('section')!;
	const heading = body.querySelector('h2')!;
	const paragraph = body.querySelector('p')!;
	expect(result.styleVersion).toBe(articleStyleVersion);
	expect(root.style.fontSize).toBe('16px');
	expect(root.style.lineHeight).toBe('1.8');
	expect(root.style.fontFamily).toContain('PingFang SC');
	expect(heading.style.fontWeight).toBe('400');
	expect(heading.style.textAlign).toBe('center');
	expect(heading.style.fontSize).toBe('24px');
	expect(paragraph.style.marginTop).toBe('12.5px');
	expect(paragraph.style.marginBottom).toBe('0px');
	expect(paragraph.style.lineHeight).toBe('2');
	expect(paragraph.style.color).toBe('rgb(228, 113, 152)');
	expect(body.querySelector('strong')?.style.fontWeight).toBe('700');
	expect(body.querySelector('span')?.style.letterSpacing).toBe('2px');
	expect(body.querySelector('blockquote')?.style.borderLeftWidth).toBe('3px');
	expect(articleContentStyle('.article-body')).toContain('font-size: 16px');
	expect(articleContentStyle('body')).toContain('border-left: 3px solid #d7dce0');
	expect(result.html).not.toMatch(/class=|<style|<link/);
});

test('image wrapper links with captions lose their resource URL while normal text links remain', () => {
	const result = prepareArticleClipboard(
		'<p><a href="https://private.example/image.png">图片说明<img src="/image"></a><a href="https://example.com">文字链接</a></p>',
	);
	expect(result.text).toBe('图片说明[图片]文字链接');
	expect(result.html).not.toContain('private.example');
	expect(parse(result.html).querySelectorAll('a')).toHaveLength(1);
	expect(parse(result.html).querySelector('a')?.getAttribute('href')).toBe('https://example.com');
});

test('relative font sizing inherits once and preserves semantic formatting and links', () => {
	const body = parse(
		prepareArticleClipboard(
			'<h2>标题<span>继承<strong>加粗</strong></span></h2><p><em>斜体</em><u>下划线</u><a href="https://example.com">链接</a></p>',
		).html,
	);
	expect(body.querySelector('h2')?.style.fontSize).toBe('1.5em');
	expect(body.querySelector('span')?.style.fontSize).toBe('inherit');
	expect(body.querySelector('em')?.style.fontStyle).toBe('italic');
	expect(body.querySelector('u')?.style.textDecoration).toBe('underline');
	expect(body.querySelector('a')?.getAttribute('href')).toBe('https://example.com');
});

test('plain text retains paragraph breaks, ordered list numbering, table cells and preformatted text', () => {
	const result = prepareArticleClipboard(
		'<p>甲<br>乙</p><ol start="3"><li>三</li><li value="7">七<img src="/image"></li></ol><table><tr><td>左</td><td>右</td></tr></table><pre>  第一行\n    第二行</pre>',
	);
	expect(result.text).toContain('甲\n乙');
	expect(result.text).toContain('3. 三\n7. 七[图片]');
	expect(result.text).toContain('左\t右');
	expect(result.text).toContain('  第一行\n    第二行');
});

test('copy strips executable markup and TinyMCE markers without keeping stale attributes', () => {
	const result = prepareArticleClipboard(
		'<p id="private" class="hidden" onclick="bad()" style="color:red;background-image:url(https://private.example)">正文<span data-mce-type="bookmark">\uFEFF</span></p><script>bad()</script><a href="javascript:bad()">文字</a>',
	);
	expect(result.html).not.toMatch(/private|onclick|script|javascript|data-mce|\uFEFF|url\(/);
	expect(result.text).toContain('正文');
	expect(result.text).toContain('文字');
	expect(parse(result.html).querySelector('p')?.style.color).toBe('red');
});

test('serialization indentation does not create blank-space lines, but inline word spaces remain', () => {
	const result = prepareArticleClipboard(
		'<p>第一段</p>\n  <p>第二段</p>\n<p>A<strong>B</strong> <em>C</em></p>',
	);
	expect(result.text).toBe('第一段\n\n第二段\n\nAB C');
});

test('preformatted text keeps indentation and intentional empty lines, and table headers keep their emphasis', () => {
	const code = '  第一行\n\n\n    第二行';
	expect(prepareArticleClipboard(`<pre>${code}</pre>`).text).toBe(code);
	const body = parse(
		prepareArticleClipboard(
			'<table><caption>说明</caption><tr><th>列名</th></tr></table><p>x<sup>2</sup></p>',
		).html,
	);
	expect(body.querySelector('th')?.style.fontWeight).toBe('700');
	expect(body.querySelector('caption')?.style.textAlign).toBe('center');
	expect(body.querySelector('sup')?.style.fontSize).toBe('75%');
});

test('a partial preview selection stays inline so it cannot split the target sentence', () => {
	const root = document.createElement('div');
	root.innerHTML =
		'<h2 style="text-align:center"><span style="color:red">甲乙丙丁</span></h2><p>未选正文</p>';
	document.body.append(root);
	try {
		const range = document.createRange();
		const text = root.querySelector('span')!.firstChild!;
		range.setStart(text, 1);
		range.setEnd(text, 3);
		const selection = document.getSelection()!;
		selection.removeAllRanges();
		selection.addRange(range);
		const selected = readArticleSelection(root, selection)!;
		expect(selected.inline).toBe(true);
		const result = prepareArticleClipboard(selected.html, 'inline');
		expect(result.text).toBe('乙丙');
		const wrapper = parse(result.html).querySelector('span')!;
		expect(wrapper.getAttribute('data-wf-selection')).toBe('inline');
		expect(wrapper.querySelector('span')?.style.color).toBe('red');
		// The heading belongs to the target paragraph, not to the copied sentence.
		expect(parse(result.html).querySelector('h2')).toBeNull();
		expect(result.html).not.toContain('未选正文');
		expect(result.html.startsWith('<span data-wf-clipboard')).toBe(true);
	} finally {
		root.remove();
		document.getSelection()?.removeAllRanges();
	}
});

test('selecting a whole block keeps its container so structure survives the copy', () => {
	const root = document.createElement('div');
	root.innerHTML = '<p style="color:red">整段正文</p><p>未选正文</p>';
	document.body.append(root);
	try {
		const range = document.createRange();
		range.selectNodeContents(root.querySelector('p')!);
		const selection = document.getSelection()!;
		selection.removeAllRanges();
		selection.addRange(range);
		const selected = readArticleSelection(root, selection)!;
		expect(selected.inline).toBe(false);
		const result = prepareArticleClipboard(selected.html, 'document');
		expect(result.text).toBe('整段正文');
		expect(parse(result.html).querySelector('p')?.style.color).toBe('red');
		expect(parse(result.html).querySelector('section')).not.toBeNull();
	} finally {
		root.remove();
		document.getSelection()?.removeAllRanges();
	}
});

test('the clipboard container is versioned and only this application removes its own layer', () => {
	const body = parse(prepareArticleClipboard('<p>甲<strong>乙</strong>丙</p>').html);
	const root = body.querySelector('section')!;
	expect(root.getAttribute(clipboardShellAttribute)).toBe('1');
	expect(root.getAttribute('data-wf-selection')).toBe('block');
	expect(
		unwrapOwnClipboard(
			`<section data-wf-clipboard="1" data-wf-selection="block"><p>甲<strong>乙</strong>丙</p></section>`,
		),
	).toBe('<p>甲<strong>乙</strong>丙</p>');
	// An author container without the marker is content and must survive the paste.
	const authored = '<section style="padding:12px"><p>作者容器</p></section>';
	expect(unwrapOwnClipboard(authored)).toBe(authored);
	// Old copies already pasted into a document keep their single author container.
	expect(
		unwrapOwnClipboard(
			'<section data-wf-clipboard="1"><section style="padding:12px"><p>作者容器</p></section></section>',
		),
	).toBe('<section style="padding:12px"><p>作者容器</p></section>');
	expect(
		unwrapOwnClipboard(
			'<section data-wf-clipboard="1"><section data-wf-clipboard="1"><p>嵌套</p></section></section>',
		),
	).toBe('<p>嵌套</p>');
	expect(unwrapOwnClipboard('<p>普通正文</p>')).toBe('<p>普通正文</p>');
});

test('preview selection crossing phone metadata is clipped to the body and preserves images as placeholders', () => {
	const phone = document.createElement('main');
	phone.innerHTML =
		'<h1>预览标题</h1><div class="article-body"><p>正文<img src="/private-image"></p></div><p>手机页脚</p>';
	document.body.append(phone);
	try {
		const range = document.createRange();
		range.selectNodeContents(phone);
		const selection = document.getSelection()!;
		selection.removeAllRanges();
		selection.addRange(range);
		const body = phone.querySelector<HTMLElement>('.article-body')!;
		const selected = readArticleSelection(body, selection)!;
		expect(selected.inline).toBe(false);
		const result = prepareArticleClipboard(selected.html, 'document');
		expect(result.text).toBe('正文[图片]');
		expect(result.html).not.toMatch(/预览标题|手机页脚|article-body|private-image/);
		selection.collapse(phone.querySelector('h1')!.firstChild, 1);
		expect(readArticleSelection(body, selection)).toBeNull();
	} finally {
		phone.remove();
		document.getSelection()?.removeAllRanges();
	}
});
