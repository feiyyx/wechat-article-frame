import { defineComponent, type PropType } from 'vue';

export default defineComponent({
  name: 'UiNotice',
  props: {
    tone: { type: String as PropType<'info' | 'success' | 'error'>, default: 'info' },
    message: { type: String, required: true },
  },
  setup(props) {
    return () => (
      <p
        class={['ui-notice', `ui-notice--${props.tone}`]}
        role={props.tone === 'error' ? 'alert' : 'status'}
      >
        {props.message}
      </p>
    );
  },
});
