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
