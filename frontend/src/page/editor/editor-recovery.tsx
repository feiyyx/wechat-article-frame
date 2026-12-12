import { defineComponent, type PropType } from 'vue';
import type { useEditorRecovery } from './editor-recovery.store';
import type { useEditorExport } from './editor-export.store';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import UiDialog from '../../component/ui/dialog';
import PhonePreview from '../../component/preview/phone-preview';

export default defineComponent({
	name: 'EditorRecovery',
	props: {
		recovery: {
			type: Object as PropType<ReturnType<typeof useEditorRecovery>>,
			required: true,
		},
		writing: Boolean,
		archive: { type: Object as PropType<ReturnType<typeof useEditorExport>>, required: true },
	},
	setup(props) {
		return () => {
			const state = props.recovery;
			return (
				<>
					{state.error.value && <UiNotice tone="error" message={state.error.value} />}
					{state.message.value && <UiNotice message={state.message.value} />}
					{state.issues.value.map((issue, index) => {
						return <UiNotice key={index} message={issue} />;
					})}
					{(state.error.value ||
						state.viewOnly.value ||
						state.savedAt.value ||
						state.candidates.value.length > 0) && (
						<section class="editor-recovery" aria-label="本机恢复快照">
							<h2>本机恢复快照</h2>
							<p>仅保存在当前浏览器，不代表文章或草稿已保存到服务器。</p>
							{state.viewOnly.value && (
								<UiNotice
									data-testid="recovery-view-only"
									message="服务器正文暂时无法读取。下面的本机快照仍可预览、取回正文或单独下载，恢复前不会覆盖服务器文档。"
								/>
							)}
							{state.savedAt.value && (
								<p data-testid="local-snapshot-time">
									最近本机快照：
									<time datetime={state.savedAt.value}>
										{new Date(state.savedAt.value).toLocaleString('zh-CN')}
									</time>
								</p>
							)}
							<div class="editor-page-actions">
								{state.readError.value && (
									<UiButton
										data-action="retry-local-recovery-read"
										loading={!state.ready.value}
										onClick={state.retryRead}
									>
										重试读取本机快照
									</UiButton>
								)}
								<UiButton
									data-action="retry-local-backup"
									disabled={state.busy.value}
									onClick={state.flush}
								>
									重试本机备份
								</UiButton>
								<UiButton
									data-action="download-full-backup"
									loading={props.archive.busy.value}
									onClick={props.archive.download}
								>
									下载完整文档备份
								</UiButton>
								<UiButton data-action="download-body-backup" onClick={state.backup}>
									仅下载正文 HTML（不含图片文件）
								</UiButton>
							</div>
							{state.candidates.value.map((snapshot) => {
								return (
									<div
										class="editor-recovery-entry"
										key={snapshot.id}
										data-recovery-id={snapshot.id}
									>
										<strong>
											{snapshot.editable.name ||
												(snapshot.kind === 'template'
													? '未命名模板'
													: '未命名文章')}
										</strong>
										<p>
											本机快照时间：
											{new Date(snapshot.savedAt).toLocaleString('zh-CN')}
										</p>
										<div class="editor-page-actions">
											<UiButton
												data-action="view-recovery"
												onClick={() => {
													state.selected.value = snapshot;
												}}
											>
												查看
											</UiButton>
											<UiButton
												data-action="restore-recovery"
												disabled={state.busy.value || props.writing}
												onClick={() => {
													state.pending.value = snapshot;
												}}
											>
												恢复
											</UiButton>
											<UiButton
												data-action="backup-recovery"
												onClick={() => {
													state.backupSnapshot(snapshot);
												}}
											>
												下载这份正文
											</UiButton>
											<UiButton
												data-action="discard-recovery"
												disabled={state.busy.value}
												onClick={() => {
													void state.discard(snapshot);
												}}
											>
												明确放弃
											</UiButton>
										</div>
									</div>
								);
							})}
							{state.selected.value && (
								<div class="editor-recovery-preview">
									<UiButton
										onClick={() => {
											state.selected.value = null;
										}}
									>
										收起快照预览
									</UiButton>
									<PhonePreview
										key={state.selected.value.id}
										html={state.selected.value.editable.content}
										title={
											state.selected.value.editable.title ||
											state.selected.value.editable.name ||
											'本机快照'
										}
										author={state.selected.value.editable.author || undefined}
										date={
											state.selected.value.editable.previewDate || undefined
										}
									/>
								</div>
							)}
						</section>
					)}
					{state.pending.value && (
						<UiDialog
							title="恢复本机快照？"
							busy={state.busy.value}
							onClose={() => {
								state.pending.value = null;
							}}
						>
							{{
								default: () => {
									return (
										<p>
											恢复将替换当前编辑内容。已有新输入会先写入另一份本机快照；恢复前核对服务器修订，不会直接覆盖服务器文档。
										</p>
									);
								},
								actions: () => {
									return (
										<>
											<button
												class="ui-button ui-button--secondary"
												type="button"
												data-dialog-cancel
												disabled={state.busy.value}
												onClick={() => {
													state.pending.value = null;
												}}
											>
												取消
											</button>
											<UiButton
												data-action="confirm-recovery"
												variant="primary"
												loading={state.busy.value}
												disabled={props.writing}
												onClick={state.restore}
											>
												确认恢复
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
