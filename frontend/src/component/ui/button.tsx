import { defineComponent, type PropType } from 'vue';

export default defineComponent({
	name: 'UiButton',
	props: {
		variant: { type: String as PropType<'primary' | 'secondary'>, default: 'secondary' },
		loading: Boolean,
		disabled: Boolean,
	},
	emits: {
		click: (_event: MouseEvent) => {
			return true;
		},
	},
	setup(props, { slots, emit }) {
		return () => {
			return (
				<button
					type="button"
					class={['ui-button', `ui-button--${props.variant}`]}
					disabled={props.disabled || props.loading}
					aria-busy={props.loading}
					onClick={(event) => {
						if (!props.disabled && !props.loading) {
							emit('click', event);
						}
					}}
				>
					{props.loading ? '处理中…' : slots.default?.()}
				</button>
			);
		};
	},
});
