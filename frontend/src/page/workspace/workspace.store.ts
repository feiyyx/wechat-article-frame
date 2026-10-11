import { computed } from 'vue';
import { useRoute } from 'vue-router';
import { getPageTitle } from '../../router/navigation';

const descriptions: Record<string, string> = {
	drafts: '草稿列表即将开放。现在可在写文章页“保持为草稿”，并通过保存后的草稿链接继续编辑。',
	templates: '模板功能开放后，你可以在这里保存和复用常用排版。',
	editor: '富文本编辑区域即将开放，之后可以在这里输入正文、粘贴内容和调整排版。',
	preview: '手机阅读预览即将开放，之后可以在这里检查文字、图片和阅读留白。',
};
const actions: Record<string, string> = {
	drafts: '草稿列表即将开放',
	templates: '新建模板',
	editor: '保存',
	preview: '刷新预览',
};

export function useWorkspacePage() {
	const route = useRoute();
	const kind = computed(() => {
		return route.query.kind === 'template' ? 'template' : 'article';
	});
	const title = computed(() => {
		return getPageTitle(route.name, kind.value);
	});
	const description = computed(() => {
		return descriptions[String(route.name)] ?? '该功能即将开放。';
	});
	const supportsKind = computed(() => {
		return route.name === 'editor' || route.name === 'preview';
	});
	const actionLabel = computed(() => {
		return actions[String(route.name)] ?? '继续';
	});
	const kindLink = (value: 'article' | 'template') => {
		return {
			path: route.path,
			query: { ...route.query, kind: value },
		};
	};
	return {
		title,
		description,
		kind,
		supportsKind,
		actionLabel,
		kindLink,
	};
}
