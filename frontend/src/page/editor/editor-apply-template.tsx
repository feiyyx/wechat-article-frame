import { defineComponent, ref, type PropType } from 'vue';
import UiDialog from '../../component/ui/dialog';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import PhonePreview from '../../component/preview/phone-preview';
import type { useTemplateApplication } from './editor-apply-template.store';
import './editor-apply-template.scss';

export default defineComponent({
	name: 'EditorApplyTemplate',
	props: {
		state: {
			type: Object as PropType<ReturnType<typeof useTemplateApplication>>,
			required: true,
		},
	},
	setup(props) {
		const preview = ref(false);
		return () => {
			const page = props.state,
				source = page.selected.value;
			return (
				<UiDialog title="应用模板到当前文章" busy={page.busy.value} onClose={page.close}>
					{{
						default: () => {
							return (
								<div class="editor-apply-template">
									<p>
										使用所选模板的已保存版本，替换当前文章的全部正文和正文图片。仍编辑同一篇文章，名称和预览信息保留，可在编辑器中一次撤销或重做。
									</p>
									<p>
										应用后需要手动保存文章或草稿。当前草稿的自动保存会暂停，手动保存草稿后恢复。
									</p>
									<div class="editor-template-picker">
										<label>
											选择模板
											<select
												name="apply-template-selection"
												value={page.selectedId.value}
												disabled={page.loading.value || page.busy.value}
												onChange={(event) => {
													preview.value = false;
													void page.choose(
														(event.target as HTMLSelectElement).value,
													);
												}}
											>
												<option value="">请选择已保存的模板</option>
												{page.data.value.templates.map((item) => {
													return (
														<option key={item.id} value={item.id}>
															{item.name}
														</option>
													);
												})}
											</select>
										</label>
										<UiButton
											disabled={page.busy.value || page.loading.value}
											onClick={() => {
												preview.value = false;
												void page.refresh();
											}}
										>
											刷新列表
										</UiButton>
									</div>
									{page.loading.value && <p role="status">正在读取模板列表…</p>}
									{page.listError.value && (
										<UiNotice tone="error" message={page.listError.value} />
									)}
									{!page.loading.value &&
										!page.listError.value &&
										!page.data.value.templates.length && (
										<p role="status">
											还没有可用模板，请先到模板列表新建并保存模板。
										</p>
									)}
									{page.data.value.issues.length > 0 && (
										<UiNotice
											tone="info"
											message={`有 ${page.data.value.issues.length} 份模板无法读取，已跳过。请到模板列表查看详情。`}
										/>
									)}
									{page.reading.value && (
										<p role="status">正在读取模板并检查图片…</p>
									)}
									{page.error.value && (
										<UiNotice tone="error" message={page.error.value} />
									)}
									{source && !page.reading.value && (
										<div>
											<p>
												模板“{source.name}” · 保存于{' '}
												{new Date(source.updatedAt).toLocaleString('zh-CN')}
											</p>
											<button
												type="button"
												class="editor-template-preview-toggle"
												aria-expanded={preview.value}
												onClick={() => {
													preview.value = !preview.value;
												}}
											>
												{preview.value ? '收起模板效果' : '查看模板效果'}
											</button>
											{preview.value && (
												<PhonePreview
													key={source.id}
													html={source.content}
													title={source.title || source.name}
													author={source.author || undefined}
													date={source.previewDate || undefined}
													hint="这里展示所选模板；应用时只替换正文，文章预览信息保留。"
													footer="以上为所选模板的保存版本"
												/>
											)}
										</div>
									)}
								</div>
							);
						},
						actions: () => {
							return (
								<>
									<button
										type="button"
										class="ui-button ui-button--secondary"
										data-dialog-cancel
										disabled={page.busy.value}
										onClick={page.close}
									>
										取消
									</button>
									<button
										type="button"
										class="ui-button ui-button--primary"
										data-dialog-confirm
										data-action="confirm-apply-template"
										disabled={!source || page.blocked.value}
										onClick={page.confirm}
									>
										{page.busy.value ? '正在准备…' : '确认替换正文'}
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
