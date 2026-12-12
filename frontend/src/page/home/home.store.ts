import {
	computed,
	onMounted,
	onUnmounted,
	ref,
} from 'vue';
import { useRouter } from 'vue-router';
import { recentEdit } from '../../store/recent-edit';
import { useEditorDraftStore } from '../../store/editor.store';
import { useWorkspaceStore } from '../../store/workspace.store';
import { requestHealth } from '../../request/health';
import { navigation } from '../../router/navigation';

const quickActions: Record<string, string> = {
	articles: '进入文章列表',
	editor: '开始写文章',
	templates: '进入模板列表',
	drafts: '进入草稿列表',
};
const quickLinks = navigation
	.filter((item) => {
		return ['articles', 'editor', 'drafts', 'templates'].includes(item.key);
	})
	.map((item, index) => {
		return {
			...item,
			number: String(index + 1).padStart(2, '0'),
			action: quickActions[item.key],
		};
	});

export function useHomePage() {
	const workspace = useWorkspaceStore();
	const router = useRouter();
	const editor = useEditorDraftStore();
	const recent = recentEdit();
	const current = recent?.draft ? editor.workingDraft.document : editor.article.document;
	const recentName = recent && current?.id === recent.id ? current.name : '';
	const recentDeleted =
		recent &&
		current?.id === recent.id &&
		(recent.draft ? editor.workingDraft.deleted : editor.article.deleted);
	function startNew() {
		if (
			editor.writing() ||
			(editor.hasUnsavedEditing() &&
				!window.confirm('当前还有未保存的修改。确认放弃这些修改并新建文章？'))
		) {
			return;
		}
		editor.newArticle();
		void router.push({ path: '/editor', query: { kind: 'article' } });
	}

	const nameLength = computed(() => {
		return Array.from(workspace.name).length;
	});
	const connection = ref<'checking' | 'online' | 'offline'>('checking');
	const checking = ref(false);
	const checkedAt = ref('');
	let controller: AbortController | undefined;
	let interval: ReturnType<typeof setInterval> | undefined;
	let disposed = false;
	const connectionLabel = computed(() => {
		return {
			checking: '正在连接本地服务',
			online: '本地服务已连接',
			offline: '本地服务未连接',
		}[connection.value];
	});
	const connectionHint = computed(() => {
		return connection.value === 'online'
			? `上次检查 ${new Date(checkedAt.value).toLocaleTimeString('zh-CN', { hour12: false })}`
			: connection.value === 'offline'
				? '请确认本地服务已启动，再重新检查。'
				: '正在检查服务是否可用…';
	});

	async function checkConnection() {
		if (checking.value || disposed) {
			return;
		}
		checking.value = true;
		controller = new AbortController();
		const timeout = setTimeout(() => {
			return controller?.abort();
		}, 3000);
		try {
			const time = await requestHealth(controller.signal);
			if (!disposed) {
				checkedAt.value = time;
				connection.value = 'online';
			}
		} catch {
			if (!disposed) {
				connection.value = 'offline';
			}
		} finally {
			clearTimeout(timeout);
			checking.value = false;
		}
	}

	onMounted(() => {
		void checkConnection();
		interval = setInterval(() => {
			return void checkConnection();
		}, 10000);
	});
	onUnmounted(() => {
		disposed = true;
		clearInterval(interval);
		controller?.abort();
	});

	function updateName(event: Event) {
		if (event.target instanceof HTMLInputElement) {
			workspace.setName(event.target.value);
		}
	}

	return {
		recent: recentDeleted ? null : recent,
		recentName,
		startNew,
		editor,
		workspace,
		nameLength,
		updateName,
		connection,
		connectionLabel,
		connectionHint,
		checking,
		checkConnection,
		quickLinks,
	};
}
