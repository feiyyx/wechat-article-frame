import { defineComponent, type PropType } from 'vue';
import UiButton from '../ui/button';
import UiNotice from '../ui/notice';
import type { ArticleCopyState } from './article-copy.store';
import PlacementList from './placement-list';
import './article-copy.scss';

export default defineComponent({
	name: 'ArticleCopy',
	props: { state: { type: Object as PropType<ArticleCopyState>, required: true } },
	setup(props) {
		return () => {
			const state = props.state;
			return (
				<section class="article-copy" aria-label="正文复制">
					<div class="article-copy-actions">
						<UiButton loading={state.busy.value} onClick={state.copy}>
							复制正文
						</UiButton>
						<UiButton disabled={state.busy.value} onClick={state.openManual}>
							手动复制
						</UiButton>
						<span>复制时每张图片替换为 [图片]，原文保留图片。</span>
					</div>
					{state.message.value && (
						<UiNotice
							tone={state.failed.value ? 'error' : 'success'}
							message={state.message.value}
						/>
					)}
					{state.placements.value.length > 0 && (
						<PlacementList rows={state.placements.value} />
					)}
					{state.manual.value && (
						<section class="article-copy-manual" aria-label="手动复制正文">
							<p>选中下方正文后按 Ctrl / ⌘ + C；图片已替换为 [图片]。</p>
							<UiButton onClick={state.selectManual}>选中全文</UiButton>
							<div
								ref={state.manualRoot}
								class="article-copy-body"
								tabindex="0"
								onCopy={state.manualCopy}
								onClick={(event) => {
									if (
										event.target instanceof Element &&
										event.target.closest('a')
									) {
										event.preventDefault();
									}
								}}
								innerHTML={state.manual.value.html}
							/>
							<label>
								纯文本正文
								<textarea
									readonly
									value={state.manual.value.text}
									onFocus={(event) => {
										if (event.currentTarget instanceof HTMLTextAreaElement) {
											event.currentTarget.select();
										}
									}}
								/>
							</label>
						</section>
					)}
				</section>
			);
		};
	},
});
