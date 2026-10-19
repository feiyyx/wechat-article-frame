import { defineComponent, ref, type PropType } from 'vue';
import type { useArchiveImport } from './archive-import.store';
import UiDialog from '../ui/dialog';
import UiButton from '../ui/button';
import UiNotice from '../ui/notice';

export default defineComponent({
	name: 'ArchiveImport',
	props: {
		state: { type: Object as PropType<ReturnType<typeof useArchiveImport>>, required: true },
	},
	setup(props) {
		return () => {
			const state = props.state;
			return (
				<>
					{state.message.value && (
						<UiNotice tone="success" message={state.message.value} />
					)}
					{state.error.value && !state.pending.value && (
						<UiNotice tone="error" message={state.error.value} />
					)}
					{state.pending.value && (
						<UiDialog
							title="导入为新文档"
							busy={state.busy.value}
							onClose={state.cancel}
						>
							{{
								default: () => {
									return (
										<>
											<p class="article-import-file">
												{state.pending.value?.name}
											</p>
											<p>
												每次导入都创建独立文章或模板及图片资源，按包内类型进入对应列表预览，不覆盖现有文档或当前编辑内容。
											</p>
											<p>支持本应用导出的文章和模板 ZIP，最大 128 MiB。</p>
											{state.busy.value && (
												<p role="status">
													正在上传、校验图片并导入，请稍候…
												</p>
											)}
											{state.error.value && (
												<UiNotice
													tone="error"
													message={state.error.value}
												/>
											)}
										</>
									);
								},
								actions: () => {
									return (
										<>
											<button
												type="button"
												data-dialog-cancel
												class="ui-button ui-button--secondary"
												disabled={state.busy.value}
												onClick={state.cancel}
											>
												取消
											</button>
											<UiButton
												variant="primary"
												data-action="confirm-import"
												loading={state.busy.value}
												onClick={state.confirm}
											>
												{state.error.value
													? '重试导入为新文档'
													: '导入为新文档'}
											</UiButton>
										</>
									);
								},
							}}
						</UiDialog>
					)}
				</>
			);
		};
	},
});

export const ArchiveImportButton = defineComponent({
	name: 'ArchiveImportButton',
	props: {
		state: { type: Object as PropType<ReturnType<typeof useArchiveImport>>, required: true },
		disabled: Boolean,
	},
	setup(props) {
		const input = ref<HTMLInputElement>();
		return () => {
			return (
				<>
					<input
						ref={input}
						type="file"
						accept=".zip,application/zip"
						hidden
						disabled={props.disabled}
						onChange={(event) => {
							const field = event.target as HTMLInputElement;
							if (!props.disabled) {
								props.state.select(field.files?.[0]);
							}
							field.value = '';
						}}
					/>
					<UiButton
						data-action="import-package"
						disabled={props.disabled}
						onClick={() => {
							return input.value?.click();
						}}
					>
						导入文档包
					</UiButton>
				</>
			);
		};
	},
});
