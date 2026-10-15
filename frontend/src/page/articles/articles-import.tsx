import { defineComponent, type PropType } from 'vue';
import type { useArchiveImport } from './articles-import.store';
import UiDialog from '../../component/ui/dialog';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';

export default defineComponent({
	name: 'ArticleImport',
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
							title="导入为新文章"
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
												每次导入都创建独立文章和图片资源。完成后可先在列表预览，再打开继续编辑。
											</p>
											<p>
												支持本应用导出的文章 ZIP，最大 128
												MiB。模板导入入口尚未开放。
											</p>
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
													? '重试导入为新文章'
													: '导入为新文章'}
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
