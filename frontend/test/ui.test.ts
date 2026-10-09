import { expect, test } from '@jest/globals';
import { mount } from '@vue/test-utils';
import UiButton from '../src/component/ui/button';
import UiNotice from '../src/component/ui/notice';
import UiState from '../src/component/ui/state';

test('busy button cannot emit actions until loading finishes', async () => {
  const button = mount(UiButton, { props: { loading: true }, slots: { default: '保存' } });
  await button.trigger('click');
  expect(button.emitted('click')).toBeUndefined();
  expect(button.attributes('aria-busy')).toBe('true');
  await button.setProps({ loading: false });
  await button.trigger('click');
  expect(button.emitted('click')).toHaveLength(1);
  button.unmount();
});

test.each(['pending', 'loading', 'empty', 'error'] as const)(
  '%s state has a clear accessible result',
  (kind) => {
    const state = mount(UiState, { props: { kind, description: '状态说明' } });
    expect(state.attributes('data-state')).toBe(kind);
    expect(state.attributes('role')).toBe(kind === 'error' ? 'alert' : 'status');
    expect(state.attributes('aria-busy')).toBe(String(kind === 'loading'));
    expect(state.text()).toContain('状态说明');
    state.unmount();
  },
);

test('error notice is announced and displays its message', () => {
  const notice = mount(UiNotice, { props: { tone: 'error', message: '读取失败，请重试。' } });
  expect(notice.attributes('role')).toBe('alert');
  expect(notice.text()).toBe('读取失败，请重试。');
  notice.unmount();
});
