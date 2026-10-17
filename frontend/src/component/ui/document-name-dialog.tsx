import {
	defineComponent,
	ref,
	onMounted,
	nextTick,
	useId,
} from 'vue';
import UiDialog from './dialog';
import UiNotice from './notice';
import './document-name-dialog.scss';

export default defineComponent({
	name: 'DocumentNameDialog',
	props: {
		title: { type: String, required: true },
		label: { type: String, required: true },
		modelValue: { type: String, required: true },
		confirmText: { type: String, required: true },
		busy: Boolean,
		error: String,
	},
	emits: ['update:modelValue', 'confirm', 'close'],
	setup(props, { emit, slots }) {
		const input = ref<HTMLInputElement>();
		const formId = useId();
		onMounted(async () => {
			await nextTick();
			input.value?.focus();
			input.value?.select();
		});
		return () => {
			return (
				<UiDialog
					title={props.title}
					busy={props.busy}
					onClose={() => {
						return emit('close');
					}}
				>
					{{
						default: () => {
							return (
								<form
									id={formId}
									onSubmit={(event) => {
										event.preventDefault();
										if (!props.busy) {
											emit('confirm');
										}
									}}
								>
									{slots.default?.()}
									<label class="document-name-field">
										{props.label}
										<input
											ref={input}
											type="text"
											maxlength={120}
											value={props.modelValue}
											disabled={props.busy}
											onInput={(event) => {
												return emit(
													'update:modelValue',
													(event.target as HTMLInputElement).value,
												);
											}}
										/>
									</label>
									{props.error && <UiNotice tone="error" message={props.error} />}
								</form>
							);
						},
						actions: () => {
							return (
								<>
									<button
										type="button"
										class="ui-button ui-button--secondary"
										data-dialog-cancel
										disabled={props.busy}
										onClick={() => {
											return emit('close');
										}}
									>
										取消
									</button>
									<button
										type="submit"
										form={formId}
										class="ui-button ui-button--primary"
										data-dialog-confirm
										disabled={props.busy}
										aria-busy={props.busy}
									>
										{props.busy ? '创建中…' : props.confirmText}
									</button>
								</>
							);
						},
					}}
				</UiDialog>
			);
		};
	},
});
