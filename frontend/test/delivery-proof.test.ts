import { expect, test, jest } from '@jest/globals';
import { mount, flushPromises } from '@vue/test-utils';
import DeliveryProof from '../src/component/editor/delivery-proof';
const input = {
	title: '真实标题',
	summary: '单独的摘要',
	author: '',
	content: '<p>正文<img src="https://example.test/1"><img src="blob:pending"></p>',
};
test('F05 shows exact clipboard output with real metadata only, waits for refresh and exposes copy failure', async () => {
	const writeText = jest
		.fn<(text: string) => Promise<void>>()
		.mockResolvedValueOnce()
		.mockRejectedValueOnce(new Error('denied'));
	Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
	const view = mount(DeliveryProof, { props: { input, source: '服务器已保存文章' } });
	const details = view.get('details');
	(details.element as HTMLDetailsElement).open = true;
	await details.trigger('toggle');
	expect(view.get('.proof-body').text()).toBe('正文[图片][图片]');
	expect(view.text()).toContain('外链 1 处');
	expect(view.text()).toContain('待处理 1 处');
	expect(view.text()).not.toContain('文章工作台');
	const buttons = view.findAll('.proof-field button');
	expect(buttons[1]!.attributes('disabled')).toBeDefined();
	await buttons[2]!.trigger('click');
	expect(writeText).toHaveBeenCalledWith('单独的摘要');
	await buttons[0]!.trigger('click');
	await flushPromises();
	expect(view.text()).toContain('手动复制');
	await view.setProps({ input: { ...input, content: '<p>新内容</p>' } });
	expect(view.text()).toContain('内容已变更');
	await view.get('[role=status] button').trigger('click');
	expect(view.get('.proof-body').text()).toBe('新内容');
	view.unmount();
});

test('F07 separates repeated image occurrences, moved paragraphs and target-only changes', async () => {
	const { deliveryDiff } = await import('../src/component/editor/delivery-diff');
	const a = '<img src="https://example.test/a">',
		b = '<img src="https://example.test/b">';
	const old = {
		...input,
		content: `<h2>小节</h2><p>第一</p><p>第二</p><p><a href="https://example.test/1">链接</a>${a}${b}${a}</p>`,
	};
	expect(deliveryDiff(old, old)).toEqual([]);
	const next = {
		...old,
		summary: '摘要变化',
		title: '标题变化',
		content: old.content
			.replace('example.test/1', 'example.test/2')
			.replace(b, a)
			.replace('第一</p><p>第二', '第二</p><p>第一'),
	};
	const labels = deliveryDiff(old, next).map((change) => {
		return change.label;
	});
	expect(labels).toEqual(
		expect.arrayContaining([
			'第 2 处配图已替换',
			'第 1 处链接地址已替换',
			'摘要',
			'标题',
			expect.stringContaining('原第 3 段'),
		]),
	);
	expect(
		labels.filter((x) => {
			return x.includes('配图');
		}),
	).toHaveLength(1);
	const swapped = deliveryDiff(old, { ...old, content: old.content.replace(a + b, b + a) });
	expect(swapped[0]?.label).toContain('移入');
});

test('R02 checks only the selected column, detects three independent problems and forgets one-time ignores', async () => {
	const { checkColumn } = await import('../src/component/editor/column-checks');
	const { captureProof } = await import('../src/component/editor/delivery-proof');
	const good = { ...input, title: '周刊第 8 期', content: '<p>消息</p><p>编辑部</p>' };
	const check = (doc: typeof good) => {
		return checkColumn(captureProof(doc), '编辑部').map((item) => {
			return item.key;
		});
	};
	expect(check(good)).toEqual([]);
	expect(check({ ...good, title: '周刊' })).toEqual(['issue']);
	expect(check({ ...good, content: '<p>消息</p>' })).toEqual(['signature']);
	const changed = { ...good, content: '<p>待<strong>补充</strong></p><p>编辑部</p>' };
	expect(check(changed)).toEqual(['pending-text']);
	const view = mount(DeliveryProof, {
		props: { input: changed, source: '编辑稿' },
		attachTo: document.body,
	});
	const details = view.get('details');
	(details.element as HTMLDetailsElement).open = true;
	await details.trigger('toggle');
	expect(view.find('.column-issue').exists()).toBe(false);
	const select = view.get('.column-checks select');
	await select.setValue('periodical');
	await view.get('.column-issue button').trigger('click');
	expect(window.getSelection()?.toString()).toBe('待补充');
	await view.findAll('.column-issue button')[1]!.trigger('click');
	expect(view.text()).toContain('已忽略');
	await select.setValue('');
	await select.setValue('periodical');
	expect(view.text()).not.toContain('已忽略');
	expect(changed.content).toContain('<strong>补充</strong>');
	view.unmount();
});
