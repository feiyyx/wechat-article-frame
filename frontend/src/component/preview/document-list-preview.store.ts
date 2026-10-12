import { shallowRef, ref, onBeforeUnmount } from 'vue';

interface Identity {
	id: string;
	revision: number;
	deletedAt: string | null;
}

// Read-only snapshots stay separate from the editor and its persistence baselines.
export function useDocumentListPreview<Document extends Identity, Item extends Identity>(options: {
	read: (id: string, signal?: AbortSignal, deleted?: boolean) => Promise<Document>;
	metadata: (document: Document) => Item;
	label: string;
}) {
	const selected = shallowRef<Item | null>(null);
	const document = shallowRef<Document | null>(null);
	const loading = ref(false);
	const error = ref('');
	let controller: AbortController | undefined;
	let epoch = 0;
	let disposed = false;
	function cancel() {
		controller?.abort();
		epoch++;
		loading.value = false;
		document.value = null;
	}
	function close() {
		cancel();
		selected.value = null;
		error.value = '';
	}
	async function load(item: Item) {
		cancel();
		const current = epoch;
		selected.value = item;
		error.value = '';
		loading.value = true;
		controller = new AbortController();
		try {
			const result = await options.read(item.id, controller.signal, Boolean(item.deletedAt));
			if (!disposed && current === epoch) {
				document.value = result;
				selected.value = options.metadata(result);
			}
		} catch (cause) {
			if (!disposed && current === epoch) {
				error.value =
					cause instanceof Error
						? cause.message
						: `${options.label}预览无法读取，请重试。`;
			}
		} finally {
			if (current === epoch) {
				loading.value = false;
			}
		}
	}
	async function select(item: Item) {
		if (selected.value?.id === item.id) {
			close();
		} else {
			await load(item);
		}
	}
	async function retry() {
		if (selected.value && !loading.value) {
			await load(selected.value);
		}
	}
	function synchronize(items: Item[]) {
		if (!selected.value) {
			return;
		}
		const latest = items.find((item) => {
			return item.id === selected.value?.id;
		});
		if (!latest) {
			cancel();
			error.value = `这份${options.label}已不在列表中，可能已被移走或无法读取。请刷新列表或选择其他${options.label}。`;
		} else if (latest.revision !== selected.value.revision || error.value) {
			void load(latest);
		}
	}
	onBeforeUnmount(() => {
		disposed = true;
		close();
	});
	return {
		selected,
		document,
		loading,
		error,
		select,
		retry,
		close,
		synchronize,
	};
}
