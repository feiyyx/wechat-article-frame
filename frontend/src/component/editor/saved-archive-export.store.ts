import {
	ref,
	shallowRef,
	onBeforeUnmount,
	type Ref,
} from 'vue';
import type { ArchiveDownload } from '../../request/archive';
import { downloadArchive } from './archive-download';
import { downloadBodyBackup } from './editor-backup';

export function useSavedArchiveExport<
	T extends { id: string; name: string; deletedAt: string | null },
>(options: {
	read: (
		id: string,
		signal: AbortSignal,
		deleted: boolean,
	) => Promise<{ name: string; content: string }>;
	export: (id: string, deleted: boolean, signal: AbortSignal) => Promise<ArchiveDownload>;
	error: Ref<string>;
	message: Ref<string>;
}) {
	const exporting = ref(''),
		fallback = shallowRef<T | null>(null);
	let controller: AbortController | undefined,
		disposed = false,
		epoch = 0;
	function reset() {
		epoch++;
		controller?.abort();
		fallback.value = null;
	}
	async function download(target: T) {
		if (exporting.value) {
			return;
		}
		reset();
		const current = epoch;
		controller = new AbortController();
		const signal = controller.signal;
		exporting.value = target.id;
		options.error.value = '';
		options.message.value = '';
		try {
			const archive = await options.export(target.id, Boolean(target.deletedAt), signal);
			if (!disposed && current === epoch && !signal.aborted) {
				downloadArchive(archive);
				options.message.value = `已发起服务器保存版本的文档包下载：${archive.images} 个本地图片已包含；${archive.externalImages} 个外链仅保留 URL，显示依赖原站。`;
			}
		} catch (error) {
			if (!disposed && current === epoch && !signal.aborted) {
				options.error.value =
					error instanceof Error ? error.message : '文档包导出失败，请重试。';
				fallback.value = target;
			}
		} finally {
			exporting.value = '';
		}
	}
	async function backupBody() {
		const target = fallback.value;
		if (!target || exporting.value) {
			return;
		}
		const current = epoch;
		controller = new AbortController();
		const signal = controller.signal;
		exporting.value = target.id;
		try {
			const document = await options.read(target.id, signal, Boolean(target.deletedAt));
			if (!disposed && current === epoch && !signal.aborted) {
				downloadBodyBackup(document.name, document.content);
				options.message.value =
					'已发起正文 HTML 下载；不包含本地图片文件，图片仍依赖原服务器或原站。';
			}
		} catch (error) {
			if (!disposed && current === epoch && !signal.aborted) {
				options.error.value =
					error instanceof Error ? error.message : '正文备份读取失败，请重试。';
			}
		} finally {
			exporting.value = '';
		}
	}
	onBeforeUnmount(() => {
		disposed = true;
		reset();
	});
	return {
		exporting,
		fallback,
		download,
		backupBody,
		reset,
	};
}
