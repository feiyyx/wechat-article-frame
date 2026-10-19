import { watch, onBeforeUnmount } from 'vue';
import { useRoute, useRouter } from 'vue-router';
// Cross-type imports arrive at their own list; only select the saved item after that list loads.
export function useImportedPreview<T extends { id: string }>(options: {
	refresh: () => Promise<void>;
	items: () => T[];
	select: (target: T) => Promise<void>;
	message: (message: string) => void;
}) {
	const route = useRoute(),
		router = useRouter();
	let disposed = false,
		epoch = 0;
	watch(
		() => {
			return route.query.imported;
		},
		async (id) => {
			const current = ++epoch;
			if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) {
				return;
			}
			await options.refresh();
			if (disposed || current !== epoch || route.query.imported !== id) {
				return;
			}
			const target = options.items().find((item) => {
				return item.id === id;
			});
			options.message(
				target
					? '已打开指定文档的保存版本，当前编辑内容仍保留。'
					: '列表暂未显示指定文档，请刷新后核对导入结果。',
			);
			if (target) {
				await options.select(target);
			}
			if (!disposed && current === epoch && route.query.imported === id) {
				const { imported: _imported, ...query } = route.query;
				await router.replace({ path: route.path, query });
			}
		},
		{ immediate: true },
	);
	onBeforeUnmount(() => {
		disposed = true;
		epoch++;
	});
}
