import type { Editor } from 'tinymce';
import UiButton from '../ui/button';
import type { CopySession } from '../editor/article-copy.store';
import { defineComponent, type PropType } from 'vue';
import { previewDevices } from './devices';
import { previewDocument } from './preview-document';
import { usePhonePreview } from './phone-preview.store';
import './phone-preview.scss';
import ArticleCopy from '../editor/article-copy';

export default defineComponent({
	name: 'PhonePreview',
	props: {
		editor: { type: Object as PropType<Editor> },
		copySession: { type: Object as PropType<CopySession> },
		html: { type: String, required: true },
		title: { type: String, default: '文章标题' },
		author: { type: String, default: '文章工作台' },
		hint: { type: String, default: '标题与正文同步草稿；作者和日期为预览示意。' },
		footer: { type: String, default: '以上为当前草稿的阅读效果' },
		date: {
			type: String,
			default: () => {
				return new Date().toLocaleDateString('zh-CN');
			},
		},
	},
	setup(props) {
		const page = usePhonePreview(props);
		return () => {
			const device = page.settings.device;
			const width = device.width + 20;
			const height = device.height + 20;
			return (
				<section class="phone-preview" aria-label="手机阅读预览">
					<div class="phone-preview-controls">
						<label>
							预览机型
							<select value={device.id} onChange={page.selectDevice}>
								{previewDevices.map((item) => {
									return (
										<option key={item.id} value={item.id}>
											{item.name}
										</option>
									);
								})}
							</select>
						</label>
						<span class="preview-dimensions" aria-live="polite">
							{device.width} × {device.height}
						</span>
					</div>
					<ArticleCopy state={page.copy} />
					{props.editor && (
						<div class="preview-locate">
							<UiButton
								data-action="locate-block"
								aria-pressed={page.locating.value}
								onClick={page.toggleLocation}
							>
								{page.locating.value ? '取消定位' : '在编辑器定位段落'}
							</UiButton>
							<span role="status">
								{page.locating.value
									? '请点击下方预览中的目标段落。'
									: page.locationNote.value}
							</span>
						</div>
					)}
					<div class="phone-preview-stage" ref={page.stage}>
						<div
							class="phone-preview-space"
							style={{
								width: `${width * page.scale.value}px`,
								height: `${height * page.scale.value}px`,
							}}
						>
							<div
								class="phone-shell"
								style={{
									width: `${width}px`,
									height: `${height}px`,
									transform: `scale(${page.scale.value})`,
								}}
							>
								<span
									class={['phone-camera', `phone-camera--${device.camera}`]}
									aria-hidden="true"
								/>
								<iframe
									ref={page.frame}
									class="phone-screen"
									title="公众号文章手机预览"
									width={device.width}
									height={device.height}
									sandbox="allow-same-origin"
									srcdoc={previewDocument}
									onLoad={page.loaded}
								/>
							</div>
						</div>
					</div>
					<p class="preview-hint">{props.hint}</p>
				</section>
			);
		};
	},
});
