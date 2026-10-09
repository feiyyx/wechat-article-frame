import { defineComponent, type PropType } from 'vue';

const labels = {
  pending: '功能即将开放',
  loading: '正在加载',
  empty: '暂无内容',
  error: '暂时无法显示内容',
};
const marks = { pending: '◷', loading: '↻', empty: '○', error: '!' };

export default defineComponent({
  name: 'UiState',
  props: {
    kind: { type: String as PropType<keyof typeof labels>, default: 'empty' },
    title: String,
    description: String,
  },
  setup(props, { slots }) {
    return () => (
      <section
        class={['ui-state', `ui-state--${props.kind}`]}
        data-state={props.kind}
        role={props.kind === 'error' ? 'alert' : 'status'}
        aria-busy={props.kind === 'loading'}
      >
        <span class="ui-state-mark" aria-hidden="true">
          {marks[props.kind]}
        </span>
        <h2>{props.title || labels[props.kind]}</h2>
        {props.description && <p>{props.description}</p>}
        {slots.default && <div class="ui-state-actions">{slots.default()}</div>}
      </section>
    );
  },
});
