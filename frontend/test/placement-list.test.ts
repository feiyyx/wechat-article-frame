import { expect, test, jest } from '@jest/globals';
import { mount, flushPromises } from '@vue/test-utils';
import PlacementList from '../src/component/editor/placement-list';
import { imagePlacements } from '../src/component/editor/image-placements';
import { fetchMock } from './setup';

test('F02 downloads the same resource twice with independent names and checkmarks', async () => {
	const root = document.createElement('template');
	const a = '<img src="/api/images/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa">';
	root.innerHTML = `<p>开篇${a}</p><p>中段<img src="https://example.test/a"></p><p>结尾${a}</p><img src="blob:pending">`;
	const rows = imagePlacements(root.content);
	const view = mount(PlacementList, { props: { rows } });
	const boxes = view.findAll('input');
	await boxes[0]!.setValue(true);
	expect(boxes[2]!.element.checked).toBe(false);
	expect(view.text()).toContain('已核对 1');
	await boxes[0]!.setValue(false);
	expect(view.text()).toContain('已核对 0');
	expect(view.findAll('img')).toHaveLength(2);
	expect(view.text()).toContain('待上传');
	expect(view.text()).toContain('外链图片');
	const original = new Blob(['original'], { type: 'image/png' });
	const objectUrl = jest.fn(() => {
		return 'blob:download';
	});
	Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: objectUrl });
	Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: jest.fn() });
	const names: string[] = [];
	jest.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
		this: HTMLAnchorElement,
	) {
		names.push(this.download);
	});
	const reply = {
		ok: true,
		json: async () => {
			return {};
		},
		blob: async () => {
			return original;
		},
	};
	fetchMock.mockResolvedValue(reply);
	for (const button of view.findAll('button')) {
		await button.trigger('click');
		await flushPromises();
	}
	expect(names).toEqual(['01-开篇.png', '03-结尾.png']);
	expect(objectUrl.mock.calls).toEqual([[original], [original]]);
	fetchMock.mockResolvedValueOnce({ ...reply, ok: false });
	await view.get('button').trigger('click');
	await flushPromises();
	expect(view.text()).toContain('无法读取原图');
	expect(names).toHaveLength(2);
	view.unmount();
});
