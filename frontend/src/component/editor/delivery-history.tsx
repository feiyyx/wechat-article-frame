import {
	computed,
	defineComponent,
	onBeforeUnmount,
	ref,
	shallowRef,
	watch,
	type PropType,
} from 'vue';
import type {
	Delivery,
	DeliveryHistory,
	DeliveryInput,
} from '../../../../backend/app/lib/delivery-document';
import { history, readDelivery, markDelivery } from '../../request/delivery';
import UiButton from '../ui/button';
import { sanitizePreviewHtml } from '../preview/preview-document';
import { deliveryDiff } from './delivery-diff';
import type { ProofInput } from './delivery-proof';
const methods = { clipboard: '复制正文', package: '文档包', other: '其他方式' };
export default defineComponent({
	name: 'DeliveryHistory',
	props: {
		article: { type: Object as PropType<{ id: string; revision: number }>, required: true },
		canMark: Boolean,
		proof: { type: Object as PropType<ProofInput>, required: true },
		stale: Boolean,
	},
	setup(props) {
		const entries = shallowRef<DeliveryHistory>();
		const record = shallowRef<Delivery>();
		const note = ref('');
		const comparing = ref(false);
		const changes = computed(() => {
			return comparing.value && !props.stale && record.value
				? deliveryDiff(record.value.article, props.proof)
				: null;
		});

		const busy = ref(false);
		const method = ref<DeliveryInput['method']>('clipboard');
		let epoch = 0;
		async function execute(operation: (current: () => boolean) => Promise<void>) {
			const request = ++epoch;
			const current = () => {
				return epoch === request;
			};
			busy.value = true;
			note.value = '';
			try {
				await operation(current);
			} catch (error) {
				if (current()) {
					note.value =
						(error instanceof Error ? error.message : '交稿记录不可用。') +
						' 请刷新记录核对。';
				}
			} finally {
				if (current()) {
					busy.value = false;
				}
			}
		}
		function reload() {
			comparing.value = false;
			const id = props.article.id;
			entries.value = undefined;
			record.value = undefined;
			return execute(async (current) => {
				const list = await history(id);
				if (current()) {
					entries.value = list;
				}
			});
		}
		watch(
			() => {
				return props.article.id;
			},
			reload,
			{ immediate: true },
		);
		onBeforeUnmount(() => {
			epoch++;
		});
		async function confirm() {
			const { id, revision } = props.article;
			const channel = method.value;
			if (
				!props.canMark ||
				busy.value ||
				!window.confirm(
					`确认已通过“${methods[channel]}”交出文章第 ${revision} 版？此操作只记录交稿，不会发布文章。`,
				)
			) {
				return;
			}
			if (!props.canMark || props.article.id !== id || props.article.revision !== revision) {
				note.value = '稿件已变更，请重新核对。';
				return;
			}
			await execute(async (current) => {
				const result = await markDelivery(id, { revision, method: channel });
				if (current()) {
					comparing.value = false;
					record.value = result;
					note.value =
						`已记录第 ${revision} 版交稿。` +
						(props.canMark && props.article.revision === revision
							? ''
							: '之后的修改尚未交稿。');
					const items = entries.value;
					entries.value = {
						items: [
							{
								id: result.id,
								createdAt: result.createdAt,
								method: result.method,
								articleId: id,
								articleRevision: revision,
							},
							...(items?.items ?? []),
						],
						incomplete: items?.incomplete ?? true,
					};
				}
			});
		}
		function open(key: string, compare = false) {
			comparing.value = compare;
			record.value = undefined;
			return execute(async (current) => {
				const row = await readDelivery(props.article.id, key);
				if (current()) {
					record.value = row;
				}
			});
		}
		return () => {
			const past = record.value?.article;
			return (
				<section class="proof-history" aria-label="交稿记录">
					<h3>交稿记录</h3>
					<label>
						交付方式{' '}
						<select
							value={method.value}
							disabled={busy.value}
							onChange={(e) => {
								method.value = (e.target as HTMLSelectElement)
									.value as DeliveryInput['method'];
							}}
						>
							{Object.entries(methods).map(([value, label]) => {
								return (
									<option key={value} value={value}>
										{label}
									</option>
								);
							})}
						</select>
					</label>
					<UiButton
						disabled={!props.canMark || busy.value}
						data-action="mark-delivery"
						onClick={confirm}
					>
						标记已交稿
					</UiButton>
					<UiButton disabled={busy.value} onClick={reload}>
						刷新记录
					</UiButton>
					{!props.canMark && <p>请先保存文章并核对最新校样，再标记交稿。</p>}
					{note.value && <p role="status">{note.value}</p>}
					{entries.value?.incomplete && <p>部分记录不可用，无法确定最近一次交稿。</p>}
					{entries.value && !entries.value.items.length && !entries.value.incomplete && (
						<p>暂无交稿记录。</p>
					)}
					{entries.value?.items[0] && !entries.value.incomplete && (
						<UiButton
							data-action="compare-delivery"
							disabled={busy.value || props.stale}
							onClick={() => {
								return void open(entries.value!.items[0]!.id, true);
							}}
						>
							与上次交稿对比
						</UiButton>
					)}
					{comparing.value && !busy.value && !record.value && (
						<p>上次交稿无法读取，暂时无法比较。</p>
					)}
					{changes.value && (
						<div class="delivery-diff">
							<h3>当前校样与上次交稿的差异</h3>
							{!changes.value.length && <p>文字、配图、链接及交稿字段均无变化。</p>}
							{changes.value.map((change, index) => {
								return (
									<div key={index}>
										<strong>{change.label}</strong>
										<del>{change.before || '（无）'}</del>
										<ins>{change.after || '（无）'}</ins>
									</div>
								);
							})}
						</div>
					)}
					<ul>
						{entries.value?.items.map((item) => {
							return (
								<li key={item.id}>
									<button
										type="button"
										disabled={busy.value}
										onClick={() => {
											return void open(item.id);
										}}
									>
										查看第 {item.articleRevision} 版 · {methods[item.method]} ·{' '}
										{new Date(item.createdAt).toLocaleString('zh-CN')}
									</button>
								</li>
							);
						})}
					</ul>
					{past && (
						<div class="past-proof">
							<h3>交稿原文 · 第 {past.revision} 版</h3>
							<p>
								{past.title || past.name} · {past.author}
							</p>
							<p>{past.summary}</p>
							<div
								class="proof-body"
								onClick={(e) => {
									if ((e.target as Element).closest('a')) {
										e.preventDefault();
									}
								}}
								innerHTML={sanitizePreviewHtml(past.content)}
							/>
						</div>
					)}
				</section>
			);
		};
	},
});
