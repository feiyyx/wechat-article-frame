import { defineComponent, type PropType } from 'vue';
import type { SaveFailure } from '../../store/save-failure';

export interface SaveFeedback {
	failure: SaveFailure;
	message: string;
}

type KnownFailure = 'name' | 'image' | 'conflict';

const known: KnownFailure[] = ['name', 'image', 'conflict'];

const summaries: Record<KnownFailure, string> = {
	name: '名称不能为空，还没有保存。',
	image: '有图片未处理完成，还没有保存。',
	conflict: '服务器已有新版本，当前修改还没有保存。',
};

const actions: Record<KnownFailure, { label: string; icon: string }> = {
	name: { label: '填写名称', icon: '↑' },
	image: { label: '查看图片任务', icon: '↑' },
	conflict: { label: '核对版本', icon: '↻' },
};

export default defineComponent({
	name: 'EditorSaveFeedback',
	props: {
		feedback: {
			type: Object as PropType<SaveFeedback | null>,
			default: null,
		},
		onResolve: { type: Function as PropType<(failure: SaveFailure) => void>, required: true },
	},
	setup(props) {
		return () => {
			const feedback = props.feedback;
			if (!feedback) {
				return null;
			}
			const failure = known.includes(feedback.failure as KnownFailure)
				? (feedback.failure as KnownFailure)
				: null;
			const action = failure ? actions[failure] : null;
			return (
				<div class="editor-save-feedback" role="alert" title={feedback.message}>
					<span class="editor-save-feedback-text">
						{failure ? summaries[failure] : feedback.message}
					</span>
					{action && (
						<button
							type="button"
							class="editor-save-feedback-action"
							data-action={`resolve-save-${failure}`}
							onClick={() => {
								props.onResolve(feedback.failure);
							}}
						>
							<span aria-hidden="true">{action.icon}</span>
							{action.label}
						</button>
					)}
				</div>
			);
		};
	},
});
