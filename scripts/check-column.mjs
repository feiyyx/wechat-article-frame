import assert from 'node:assert/strict';
import { sandbox, write } from './browser-fixtures.mjs';

// Anonymized newsletter versions of the C36–C38 entries in TODO.md.
const issues = [
	{ id: 36, headline: '找回保存失败的原因', text: '点击底栏提示，可以直接回到缺少名称的位置。' },
	{
		id: 37,
		headline: '分清文章与工作草稿',
		text: '从文章列表打开正式版本，从草稿列表继续修改。',
	},
	{ id: 38, headline: '保留粘贴时的段落', text: '相邻段落和单独成行的图片会保留原有分行。' },
];
const footer = '<p>每周一次，分享编辑器的使用技巧。</p><p>编辑部</p>';
function body(item) {
	return `<h2>${item.headline}</h2><p>${item.text}</p><p><a href="https://example.org/issue/${item.id}">本期详情</a></p>`;
}
function documentInput(name, content, type = 'template') {
	return {
		formatVersion: 1,
		styleVersion: 1,
		type,
		name,
		title: '',
		author: '',
		summary: '',
		status: 'draft',
		previewDate: null,
		resources: [],
		content,
	};
}
async function edition(page, url, issue, mode, template) {
	const saved = await write(
		url,
		'/api/articles',
		documentInput(mode + '-' + issue.id, '<p></p>', 'article'),
	);
	await page.goto(url + '/editor?id=' + saved.id);
	await page.waitForFunction(() => {
		return globalThis.tinymce?.activeEditor?.initialized;
	});
	const actions = [];
	await page.locator('.editor-settings>summary').click();
	await page.locator('.article-metadata>summary').click();
	await page.locator('[name=preview-title]').fill('编辑周刊第 ' + issue.id + ' 期');
	actions.push('填写期号');
	if (mode === '整篇模板') {
		await page.locator('[data-action=apply-template]').click();
		await page.locator('[name=apply-template-selection]').selectOption(template.id);
		await page.locator('[data-action=confirm-apply-template]').click();
		await page.locator('[role=dialog]').waitFor({ state: 'hidden' });
		actions.push('应用整篇模板');
		await page.evaluate((item) => {
			const e = globalThis.tinymce.activeEditor;
			const root = e.getBody();
			e.undoManager.transact(() => {
				root.querySelector('h2').textContent = item.headline;
				root.querySelector('p').textContent = item.text;
			});
			e.dispatch('input');
		}, issue);
		actions.push('替换上期栏目正文');
		await page.evaluate((id) => {
			const e = globalThis.tinymce.activeEditor;
			const link = e.getBody().querySelector('a');
			e.dom.setAttrib(link, 'href', 'https://example.org/issue/' + id);
			e.dispatch('input');
		}, issue.id);
		actions.push('更新上期链接');
	} else {
		await page.evaluate((html) => {
			const e = globalThis.tinymce.activeEditor;
			e.setContent(html + '<p></p>');
			e.focus();
			e.selection.setCursorLocation(e.getBody().lastElementChild, 0);
			e.dispatch('input');
		}, body(issue));
		actions.push('填入本期正文及链接');
		await page.locator('.editor-snippets>summary').click();
		await page.locator('[data-action=insert-snippet]').click();
		await page.getByText(/已插入独立副本/).waitFor();
		actions.push('插入固定页尾');
	}
	await page.locator('.delivery-proof>summary').click();
	const sheet = page.locator('.proof-sheet');
	await sheet.waitFor();
	if (mode === '片段与规则') {
		await sheet.locator('.column-checks select').selectOption('periodical');
		await sheet.getByText('本期三项检查通过。').waitFor();
		actions.push('校验期号和页尾');
	} else {
		assert.match(
			await sheet.locator('.proof-field').first().innerText(),
			new RegExp('第 ' + issue.id + ' 期'),
		);
		assert.match(await sheet.locator('.proof-body').innerText(), /编辑部/);
		actions.push('核对期号', '核对页尾');
	}
	const result = await sheet.locator('.proof-body').evaluate((root) => {
		return {
			texts: [...root.querySelectorAll('h2,p')]
				.map((el) => {
					return el.textContent.trim();
				})
				.filter(Boolean),
			link: root.querySelector('a')?.getAttribute('href'),
		};
	});
	assert.deepEqual(result.texts, [
		issue.headline,
		issue.text,
		'本期详情',
		'每周一次，分享编辑器的使用技巧。',
		'编辑部',
	]);
	assert.equal(result.link, `https://example.org/issue/${issue.id}`);
	actions.push('核对链接');
	console.log(issue.id, mode, actions.length, actions.join(' → '));
	return result;
}
await sandbox(async ({ page, url }) => {
	const previous = { id: 35, headline: '上期专属标题', text: '上期专属导入说明' };
	const template = await write(
		url,
		'/api/templates',
		documentInput('上期整篇模板', body(previous) + footer),
	);
	await write(url, '/api/templates', documentInput('片段 · 每周页尾', footer));
	for (const issue of issues) {
		const a = await edition(page, url, issue, '整篇模板', template);
		const b = await edition(page, url, issue, '片段与规则', template);
		assert.deepEqual(a, b);
	}
});
