import { defineComponent } from 'vue';
import { RouterLink } from 'vue-router';
import UiButton from '../../component/ui/button';
import UiNotice from '../../component/ui/notice';
import UiState from '../../component/ui/state';
import { useTemplatesPage } from './templates.store';
import '../workspace/workspace.scss';

export default defineComponent({
	name: 'TemplatesPage',
	setup() {
		const page = useTemplatesPage();
		return () => {
			return (
				<div class="workspace-page">
					<div class="workspace-page-heading">
						<div>
							<span class="eyebrow">保存常用结构与排版</span>
							<h1>模板列表</h1>
						</div>
						<UiButton
							variant="primary"
							data-action="new-template"
							disabled={page.draft.writing()}
							onClick={page.create}
						>
							新建模板
						</UiButton>
					</div>
					<UiNotice message="模板可以保存页头、示例内容、图片和页尾。保存后请保留编辑链接，以便重新打开。" />
					{page.session.available.template && (
						<p>
							<RouterLink class="workspace-back-link" to={page.editorLink.value}>
								继续编辑：{page.draft.titles.template || '未命名模板'}
							</RouterLink>
						</p>
					)}
					<form
						class="article-metadata"
						onSubmit={(event) => {
							event.preventDefault();
							void page.open();
						}}
					>
						<label>
							模板编辑链接
							<input
								type="text"
								name="template-link"
								value={page.link.value}
								placeholder="粘贴已保存模板的编辑链接"
								onInput={(event) => {
									page.link.value = (event.target as HTMLInputElement).value;
								}}
							/>
						</label>
						{page.error.value && <UiNotice tone="error" message={page.error.value} />}
						<button
							type="submit"
							class="ui-button ui-button--secondary"
							disabled={page.draft.writing()}
						>
							打开模板
						</button>
					</form>
					<UiState
						kind="pending"
						title="更多模板管理即将开放"
						description="当前支持新建、保存和通过编辑链接重新打开；完整列表与管理操作将在后续开放。"
					/>
				</div>
			);
		};
	},
});
