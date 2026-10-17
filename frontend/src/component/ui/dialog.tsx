import {
	defineComponent,
	ref,
	onMounted,
	onBeforeUnmount,
	useId,
	watch,
	nextTick,
} from 'vue';

export default defineComponent({
	name: 'UiDialog',
	props: { title: { type: String, required: true }, busy: { type: Boolean, default: false } },
	emits: ['close'],
	setup(props, { slots, emit }) {
		const id = useId();
		const panel = ref<HTMLElement>();
		const previous = document.activeElement;
		const oldOverflow = document.body.style.overflow;
		function focus() {
			if (props.busy) {
				panel.value?.focus();
			} else {
				panel.value?.querySelector<HTMLButtonElement>('[data-dialog-cancel]')?.focus();
			}
		}
		onMounted(() => {
			document.body.style.overflow = 'hidden';
			focus();
		});
		watch(
			() => {
				return props.busy;
			},
			async () => {
				await nextTick();
				focus();
			},
		);
		onBeforeUnmount(() => {
			document.body.style.overflow = oldOverflow;
			if (previous instanceof HTMLElement && previous.isConnected) {
				previous.focus();
			}
		});
		function keydown(event: KeyboardEvent) {
			if (event.key === 'Escape') {
				event.preventDefault();
				if (!props.busy) {
					emit('close');
				}
			}
			if (event.key === 'Tab') {
				const controls = Array.from(
					panel.value?.querySelectorAll<HTMLElement>(
						'button:not(:disabled), input:not(:disabled):not([type="hidden"]), textarea:not(:disabled), select:not(:disabled), a[href], [tabindex="0"]',
					) ?? [],
				);
				const first = controls[0];
				const last = controls.at(-1);
				if (!controls.length) {
					event.preventDefault();
					panel.value?.focus();
				} else if (event.shiftKey && document.activeElement === first) {
					event.preventDefault();
					last?.focus();
				} else if (!event.shiftKey && document.activeElement === last) {
					event.preventDefault();
					first?.focus();
				}
			}
		}
		return () => {
			return (
				<div class="ui-dialog-backdrop" onKeydown={keydown}>
					<section
						ref={panel}
						tabindex={-1}
						role="dialog"
						aria-modal="true"
						aria-busy={props.busy}
						aria-labelledby={`${id}-title`}
						aria-describedby={`${id}-description`}
						class="ui-dialog"
					>
						<header>
							<h2 id={`${id}-title`}>{props.title}</h2>
							<button
								type="button"
								class="ui-dialog-close"
								aria-label="关闭对话框"
								disabled={props.busy}
								onClick={() => {
									emit('close');
								}}
							>
								×
							</button>
						</header>
						<div id={`${id}-description`} class="ui-dialog-content">
							{slots.default?.()}
						</div>
						<footer>{slots.actions?.()}</footer>
					</section>
				</div>
			);
		};
	},
});
