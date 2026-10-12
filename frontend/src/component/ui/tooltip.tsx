import {
	defineComponent,
	ref,
	useId,
	computed,
} from 'vue';

export default defineComponent({
	name: 'UiTooltip',
	props: { message: { type: String, required: true } },
	setup(props) {
		const id = useId();
		const hovered = ref(false);
		const focused = ref(false);
		const dismissed = ref(false);
		const visible = computed(() => {
			return !dismissed.value && (hovered.value || focused.value);
		});
		return () => {
			return (
				<span
					class="ui-tooltip"
					onMouseenter={() => {
						hovered.value = true;
						dismissed.value = false;
					}}
					onMouseleave={() => {
						hovered.value = false;
					}}
				>
					<button
						type="button"
						class="ui-tooltip-trigger"
						aria-label="保存状态说明"
						aria-describedby={visible.value ? id : undefined}
						onFocus={() => {
							focused.value = true;
							dismissed.value = false;
						}}
						onBlur={() => {
							focused.value = false;
						}}
						onClick={() => {
							dismissed.value = false;
						}}
						onKeydown={(event) => {
							if (event.key === 'Escape') {
								dismissed.value = true;
							}
						}}
					>
						<svg
							viewBox="0 0 24 24"
							fill="none"
							stroke="currentColor"
							stroke-width="2"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
							focusable="false"
						>
							<path d="M8.3 8.7a3.7 3.7 0 0 1 7.4.1c0 2.5-3.7 2.8-3.7 5" />
							<circle cx="12" cy="17.5" r="1.05" fill="currentColor" stroke="none" />
						</svg>
					</button>
					{visible.value && (
						<span id={id} role="tooltip" class="ui-tooltip-content">
							{props.message}
						</span>
					)}
				</span>
			);
		};
	},
});
