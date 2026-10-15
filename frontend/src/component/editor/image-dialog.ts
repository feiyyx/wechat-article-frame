import type { WindowManager } from 'tinymce';

interface ImageDialogPreferences {
	getLossless: () => boolean;
	setLossless: (value: boolean) => void;
}

export function configureImageDialog(manager: WindowManager, preferences: ImageDialogPreferences) {
	const original = manager.open;
	const open: WindowManager['open'] = (config, params) => {
		if (
			config.title !== 'Insert/Edit Image' ||
			config.body.type !== 'tabpanel' ||
			!config.body.tabs.some((tab) => {
				return tab.name === 'general';
			}) ||
			!config.body.tabs.some((tab) => {
				return tab.name === 'upload';
			})
		) {
			return original(config, params);
		}
		// Extend the pinned image plugin's native form, keeping its edit/submit handlers.
		const customized: typeof config = {
			...config,
			body: {
				...config.body,
				tabs: config.body.tabs.map((tab) => {
					if (tab.name === 'general') {
						return { ...tab, title: '在线图片' };
					}
					if (tab.name === 'upload') {
						return {
							...tab,
							title: '本地上传',
							items: [
								{
									type: 'checkbox',
									name: 'wfLossless',
									label: '保真模式（截图 / 文字）',
								},
								...tab.items,
								{
									type: 'htmlpanel',
									html: '<p>支持 JPEG、PNG、WebP、GIF，选择上限 20 MiB。上传完成后可调整描述和尺寸，点击“保存”插入或更新图片。</p>',
								},
							],
						};
					}
					return tab;
				}),
			},
			initialData: Object.assign({}, config.initialData, {
				wfLossless: preferences.getLossless(),
			}),
			onChange: (api, details) => {
				if (details.name === 'wfLossless') {
					preferences.setLossless(Boolean(api.getData().wfLossless));
				} else {
					config.onChange?.(api, details);
				}
			},
		};
		const api = original(customized, params);
		api.showTab('upload');
		api.focus('fileinput');
		return api;
	};
	manager.open = open;
	return () => {
		if (manager.open === open) {
			manager.open = original;
		}
	};
}
