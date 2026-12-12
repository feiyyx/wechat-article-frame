import { computed, defineComponent, type PropType } from 'vue';
import type { useEditorPage } from './editor.store';
import UiButton from '../../component/ui/button';

type EditorPage = ReturnType<typeof useEditorPage>;
function latest(page: EditorPage) {
	const draft = page.draft,
		working = draft.workingDraft;
	if (page.loading.value || page.pendingLoad.value || page.loadError.value) {
		return '待核对文档';
	}
	if (page.kind.value === 'template') {
		if (draft.template.document && !draft.template.deleted && !draft.templateDirty()) {
			return '模板已保存';
		}
	} else {
		if (working.active && !working.deleted && !page.workingDirty.value) {
			return '已存服务器草稿';
		}
		if (!draft.article.deleted && draft.article.document && !page.dirty.value) {
			return '文章已保存';
		}
	}
	if (
		!draft[page.kind.value].document &&
		!working.active &&
		!draft.hasUnsavedEditing(page.kind.value)
	) {
		return '尚未开始编辑';
	}
	return page.recovery.upToDate.value ? '最新修改仅在本机' : '最新修改尚未备份';
}
function pauseReason(page: EditorPage) {
	const { article, workingDraft: working, template } = page.draft;
	if (page.kind.value === 'template') {
		return template.conflicted || template.deleted ? '模板版本已变化，请核对或另存。' : '';
	}
	if (article.deleted || (working.active && working.deleted)) {
		return '文档已删除，请另存或恢复。';
	}
	if (article.conflicted || working.conflicted) {
		return '版本冲突，请核对版本或另存副本。';
	}
	if (!working.active) {
		return '';
	}
	if (working.pausedForTemplate) {
		return '已应用模板，请核对后手动保存草稿。';
	}
	if (working.paused) {
		return '请核对当前版本并手动保存草稿。';
	}
	if (page.recovery.blocking.value) {
		return '请先检查本机恢复快照。';
	}
	if (page.application.open.value || page.pendingDraft.value) {
		return '请先完成或取消当前操作。';
	}
	return '';
}
function stamp(value?: string) {
	return value ? new Date(value).toLocaleString('zh-CN', { hour12: false }) : '暂无';
}
export default defineComponent({
	name: 'SaveLocation',
	props: { page: { type: Object as PropType<EditorPage>, required: true } },
	setup(props) {
		const location = computed(() => {
			return latest(props.page);
		});
		const reason = computed(() => {
			return pauseReason(props.page);
		});
		return () => {
			const { draft, kind, recovery } = props.page;
			const article = kind.value === 'article';
			return (
				<details class="save-location">
					<summary>
						{location.value}
						{reason.value &&
							(article && draft.workingDraft.active
								? ' · 自动保存暂停'
								: ' · 需核对')}
					</summary>
					<div>
						<p>
							{article ? '文章' : '模板'} ·{' '}
							{stamp(draft[kind.value].document?.updatedAt)}
						</p>
						{article && (
							<p>服务器草稿 · {stamp(draft.workingDraft.document?.updatedAt)}</p>
						)}
						<p>本机快照 · {stamp(recovery.savedAt.value)}</p>
						{reason.value && <p>{reason.value}</p>}
						{recovery.error.value && <p>{recovery.error.value}</p>}
						<UiButton
							disabled={
								recovery.busy.value ||
								!recovery.ready.value ||
								recovery.viewOnly.value
							}
							onClick={recovery.flush}
						>
							立即备份到本机
						</UiButton>
					</div>
				</details>
			);
		};
	},
});
