import { test, expect, jest } from '@jest/globals';
import { mount } from '@vue/test-utils';
import { captureProof } from '../src/component/editor/delivery-proof';
import SocialDraft from '../src/component/editor/social-draft';
test('X02 generates plain text from one selected URL, preserves manual edits through refresh and never changes the source', async () => {
	const proof = captureProof({
		title: '标题',
		summary: '摘要',
		author: '保密作者',
		content:
			'<p>正文<img src="/local"><a href="https://example.org/1">一</a><a href="https://example.org/2">二</a></p>',
	});
	const source = JSON.stringify(proof);
	const view = mount(SocialDraft, { props: { proof } });
	expect(view.get('button').attributes('disabled')).toBeDefined();
	await view.get('select').setValue('https://example.org/2');
	await view.get('button').trigger('click');
	const editor = view.get('textarea');
	expect(editor.element.value).toBe('标题\n\n摘要\n\nhttps://example.org/2');
	expect(view.text()).toContain('1 处配图');
	await editor.setValue('手动调整');
	expect(JSON.stringify(proof)).toBe(source);
	await view.setProps({ stale: true });
	expect(view.text()).toContain('原稿已更新');
	await view.setProps({ proof: { ...proof, title: '新标题' }, stale: false });
	expect(editor.element.value).toBe('手动调整');
	await view.get('select').setValue('https://example.org/1');
	jest.mocked(window.confirm).mockReturnValueOnce(false);
	await view.get('button').trigger('click');
	expect(editor.element.value).toBe('手动调整');
	view.unmount();
});
