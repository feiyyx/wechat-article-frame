export const navigation = [
	{
		key: 'home',
		path: '/',
		label: '首页',
		description: '回到你的创作空间。',
	},
	{
		key: 'articles',
		path: '/articles',
		label: '文章',
		description: '集中管理已保存的文章。',
	},
	{
		key: 'editor',
		path: '/editor',
		label: '写文章',
		description: '进入写作页面，准备内容与排版。',
	},
	{
		key: 'drafts',
		path: '/drafts',
		label: '草稿',
		description: '保存写作进度，继续未完成的内容。',
	},
	{
		key: 'templates',
		path: '/templates',
		label: '模板',
		description: '管理可复用的排版模板。',
	},
] as const;

export function getPageTitle(name: unknown, kind: unknown): string {
	if (name === 'editor-compatibility') {
		return '编辑器兼容性验证';
	}
	if (name === 'editor') {
		return kind === 'template' ? '编辑模板' : '写文章';
	}
	if (name === 'preview') {
		return kind === 'template' ? '模板预览' : '文章预览';
	}
	if (name === 'article-preview') {
		return '已保存文章预览';
	}
	const titles: Record<string, string> = {
		home: '首页',
		articles: '文章列表',
		drafts: '草稿列表',
		templates: '模板列表',
	};
	return titles[String(name)] ?? '页面不存在';
}
