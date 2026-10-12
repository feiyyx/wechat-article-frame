import { defineComponent, type PropType } from 'vue';

export default defineComponent({
	name: 'UiNotice',
	props: {
		tone: { type: String as PropType<'info' | 'success' | 'error'>, default: 'info' },
		message: { type: String, required: true },
		closable: { type: Boolean, default: false },
	},
	emits: ['close'],
	setup(props, { emit }) {
		return () => {
			return (
				<p
					class={[
						'ui-notice',
						`ui-notice--${props.tone}`,
						{ 'ui-notice--closable': props.closable },
					]}
					role={props.tone === 'error' ? 'alert' : 'status'}
				>
					{props.message}
					{props.closable && (
						<button
							type="button"
							class="ui-notice-close"
							aria-label="关闭成功提示"
							onClick={() => {
								emit('close');
							}}
						>
							×
						</button>
					)}
				</p>
			);
		};
	},
});
