import { sandbox, write, fixtures } from './browser-fixtures.mjs';
import assert from 'node:assert/strict';
const samples = [
	{
		id: 36,
		title: '第 36 期｜定位保存失败的原因',
		summary: '点击底栏提示，回到需要补填的位置。',
		manual: '第 36 期｜定位保存失败的原因\n\n点击底栏提示，回到需要补填的位置。\n\nhttps://example.org/36',
	},
	{
		id: 38,
		title: '第 38 期｜粘贴保留分行',
		summary: '本期记录相邻块元素与独立图片行的保留策略。',
		manual: '第 38 期｜粘贴保留分行\n\n粘贴多段文字后，看看图片是否还单独占一行。\n\nhttps://example.org/38',
	},
];
await sandbox(async ({ page, url }) => {
	const [image] = await fixtures(url, 1);
	for (const item of samples) {
		const link = `https://example.org/${item.id}`;
		const article = await write(url, '/api/articles', {
			formatVersion: 1,
			styleVersion: 1,
			type: 'article',
			name: '授权样稿 ' + item.id,
			title: item.title,
			author: '编辑部',
			summary: item.summary,
			status: 'draft',
			previewDate: null,
			resources: [image.resource],
			content: `<p>内容<img src="${image.url}"></p><p><a href="https://example.org/old">上期</a> <a href="${link}">本期</a></p>`,
		});
		await page.goto(url + '/editor?id=' + article.id);
		await page.waitForFunction(() => {
			return globalThis.tinymce?.activeEditor?.initialized;
		});
		await page.locator('.delivery-proof>summary').click();
		await page.locator('.proof-sheet').waitFor();
		const source = await page.evaluate(() => {
			return globalThis.tinymce.activeEditor.getContent();
		});
		// A separate local text area acts as the recipient. No social account is contacted.
		await page.evaluate(() => {
			const target = globalThis.document.createElement('textarea');
			target.id = 'local-recipient';
			globalThis.document.body.append(target);
		});
		const recipient = page.locator('#local-recipient');
		const draft = page.locator('.social-draft');
		const heading = draft.locator('summary');
		const textbox = draft.locator('textarea');
		const timing = { manual: [], generated: [] };
		let changes = 0;
		for (let round = 0; round < 3; round++) {
			for (const mode of (round + (item.id === 36 ? 0 : 1)) % 2 === 0
				? ['manual', 'generated']
				: ['generated', 'manual']) {
				await recipient.fill('');
				const start = performance.now();
				if (mode === 'manual') {
					for (const button of ['复制标题', '复制摘要']) {
						await page.getByRole('button', { name: button, exact: true }).click();
						await page.waitForFunction(
							async (expected) => {
								return (
									(await globalThis.navigator.clipboard.readText()) === expected
								);
							},
							button === '复制标题' ? item.title : item.summary,
						);
						await recipient.focus();
						await page.keyboard.press('ControlOrMeta+v');
						await page.keyboard.insertText('\n\n');
					}
					const selected = await page
						.locator('.proof-sheet>.proof-body a')
						.last()
						.getAttribute('href');
					await page.keyboard.insertText(selected);
					assert.equal(
						await recipient.inputValue(),
						[item.title, item.summary, link].join('\n\n'),
					);
					const lines = (await recipient.inputValue()).split('\n\n');
					if (lines[1] !== item.manual.split('\n\n')[1]) {
						await recipient.fill(item.manual);
					}
				} else {
					await heading.click();
					await draft.locator('select').selectOption(link);
					await draft.locator('[data-action=generate-social]').click();
					const initial = await textbox.inputValue();
					assert.equal(initial, [item.title, item.summary, link].join('\n\n'));
					changes = initial === item.manual ? 0 : 1;
					if (changes) {
						await textbox.fill(item.manual);
					}
					await draft.getByRole('button', { name: '复制预告' }).click();
					await page.waitForFunction(async (expected) => {
						return (await globalThis.navigator.clipboard.readText()) === expected;
					}, item.manual);
					await recipient.focus();
					await page.keyboard.press('ControlOrMeta+v');
				}
				assert.equal(await recipient.inputValue(), item.manual);
				timing[mode].push(Math.round(performance.now() - start));
				if (mode === 'generated') {
					await heading.click();
					await page.locator('.delivery-proof>summary').click();
					await page.locator('.proof-sheet').waitFor({ state: 'detached' });
					await page.locator('.delivery-proof>summary').click();
					await page.locator('.proof-sheet').waitFor();
				}
			}
		}
		assert.equal(
			await page.evaluate(() => {
				return globalThis.tinymce.activeEditor.getContent();
			}),
			source,
		);
		console.log(item.id, JSON.stringify(timing), 'fields adjusted', changes);
	}
});
