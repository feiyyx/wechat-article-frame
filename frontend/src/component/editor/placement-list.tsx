import {
	defineComponent,
	onBeforeUnmount,
	ref,
	watch,
	type PropType,
} from 'vue';
import { imageIdFromUrl } from '../../../../backend/app/lib/image-policy';
import type { ImagePlacement } from './image-placements';
import UiButton from '../ui/button';

const extensions: Record<string, string> = {
	'image/png': 'png',
	'image/jpeg': 'jpg',
	'image/gif': 'gif',
	'image/webp': 'webp',
};
const instructions = {
	external: '外链图片依赖原站。请在原稿核对，或在编辑器中替换为本地图片后重新复制。',
	pending: '图片尚未入库。请在编辑器的图片任务中等待上传或重试，完成后重新复制。',
	missing: '图片来源不可用。请在编辑器中重新选择图片后再复制。',
};
async function download(row: ImagePlacement, signal: AbortSignal) {
	if (!imageIdFromUrl(row.source)) {
		throw new Error();
	}
	const response = await fetch(row.source, {
		credentials: 'same-origin',
		redirect: 'error',
		signal,
	});
	if (!response.ok) {
		throw new Error();
	}
	const blob = await response.blob();
	const ext = extensions[blob.type];
	if (!ext || !blob.size || signal.aborted) {
		throw new Error();
	}
	const name = (row.alt || row.before || row.after || '配图').replace(
		/[\\/:*?"<>|\p{Cc}]/gu,
		'_',
	);
	const link = document.createElement('a');
	link.download = `${String(row.position).padStart(2, '0')}-${name}.${ext}`;
	const url = URL.createObjectURL(blob);
	try {
		link.href = url;
		document.body.append(link);
		link.click();
	} finally {
		link.remove();
		setTimeout(() => {
			return URL.revokeObjectURL(url);
		}, 1000);
	}
}
export default defineComponent({
	name: 'PlacementList',
	props: {
		progress: { type: Object as PropType<Set<number>> },
		rows: { type: Array as PropType<ImagePlacement[]>, required: true },
	},
	setup(props) {
		const checked = ref(props.progress ?? new Set<number>()),
			errors = ref(new Set<number>()),
			busy = ref(new Set<number>());
		let controller = new AbortController();
		watch(
			() => {
				return props.rows;
			},
			() => {
				controller.abort();
				controller = new AbortController();
				checked.value.clear();
				errors.value.clear();
				busy.value.clear();
			},
			{ flush: 'sync' },
		);
		onBeforeUnmount(() => {
			return controller.abort();
		});
		async function save(row: ImagePlacement) {
			const { signal } = controller;
			busy.value.add(row.position);
			errors.value.delete(row.position);
			const timer = setTimeout(() => {
				return request.abort();
			}, 30000);
			const request = new AbortController();
			const cancel = () => {
				return request.abort();
			};
			signal.addEventListener('abort', cancel, { once: true });
			try {
				await download(row, request.signal);
			} catch {
				if (!signal.aborted) {
					errors.value.add(row.position);
				}
			} finally {
				clearTimeout(timer);
				signal.removeEventListener('abort', cancel);
				if (!signal.aborted) {
					busy.value.delete(row.position);
				}
			}
		}
		return () => {
			return (
				<details class="copy-placements">
					<summary>
						查看 {props.rows.length} 处配图 · 已核对 {checked.value.size}
					</summary>
					<ol>
						{props.rows.map((row) => {
							const id = row.position;
							return (
								<li key={id}>
									<div class="placement-row">
										{row.kind === 'local' && (
											<img
												loading="lazy"
												src={row.source}
												alt={row.alt || `第 ${id} 处配图`}
												onError={() => {
													return errors.value.add(id);
												}}
											/>
										)}
										<div class="placement-description">
											<span>
												{row.before} <strong>[{row.alt || '图片'}]</strong>{' '}
												{row.after}
											</span>
											{row.kind === 'local' ? (
												<small>本地图片</small>
											) : (
												<details>
													<summary>
														{
															{
																external: '外链图片',
																pending: '待上传',
																missing: '来源不可用',
															}[row.kind]
														}{' '}
														· 处理办法
													</summary>
													{instructions[row.kind]}
												</details>
											)}
											{errors.value.has(id) && (
												<small role="alert">
													无法读取原图，请重试下载或回到原稿替换图片。
												</small>
											)}
											<div class="placement-operations">
												<label>
													<input
														type="checkbox"
														checked={checked.value.has(id)}
														aria-label={`第 ${id} 处已核对`}
														onChange={() => {
															if (checked.value.has(id)) {
																checked.value.delete(id);
															} else {
																checked.value.add(id);
															}
														}}
													/>
													已核对
												</label>
												{row.kind === 'local' && (
													<UiButton
														loading={busy.value.has(id)}
														onClick={() => {
															return void save(row);
														}}
													>
														{errors.value.has(id)
															? '重试下载'
															: '下载原图'}
													</UiButton>
												)}
											</div>
										</div>
									</div>
								</li>
							);
						})}
					</ol>
				</details>
			);
		};
	},
});
