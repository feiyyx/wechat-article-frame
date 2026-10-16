import { defineComponent } from 'vue';
import UiTooltip from '../../component/ui/tooltip';

export default defineComponent({
	name: 'EditorSaveStatus',
	props: { status: { type: String, required: true }, template: Boolean },
	setup(props) {
		return () => {
			const saved = props.status === '已保存';
			const unsaved = props.status === '未保存';
			return (
				<div
					class={[
						'ui-notice',
						'editor-save-status',
						{
							'editor-save-status--saved': saved,
							'editor-save-status--unsaved': unsaved,
						},
					]}
				>
					{(saved || unsaved) && (
						<svg
							class="editor-save-status-icon"
							viewBox="0 0 24 24"
							fill="currentColor"
							aria-hidden="true"
							focusable="false"
						>
							<circle cx="12" cy="12" r="10" />
							{saved ? (
								<path
									d="m7.5 12 3 3 6-6"
									fill="none"
									stroke="#fff"
									stroke-width="2"
									stroke-linecap="round"
									stroke-linejoin="round"
								/>
							) : (
								<>
									<circle cx="12.8" cy="7.5" r="1.2" fill="#fff" />
									<path
										d="M11.2 10.1h2.3l-1.4 6.1h1.1l-.2 1.1H9.9l1.4-6h-1.1z"
										fill="#fff"
									/>
								</>
							)}
						</svg>
					)}
					<span role="status">{props.status}</span>
					<UiTooltip
						message={
							props.template
								? '模板与文章分别保存；本机恢复快照不代表服务器保存成功。'
								: '文章和服务器草稿分别保存；本机恢复快照不代表服务器保存成功。'
						}
					/>
				</div>
			);
		};
	},
});
