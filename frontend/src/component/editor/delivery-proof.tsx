import SocialDraft from './social-draft';
import ColumnChecks from './column-checks';
import DeliveryHistory from './delivery-history';
import {
	defineComponent,
	ref,
	shallowRef,
	watch,
	type PropType,
} from 'vue';
import { prepareArticleClipboard } from './article-output';
import type { ImagePlacement } from './image-placements';
import UiButton from '../ui/button';
import PlacementList from './placement-list';
import './delivery-proof.scss';

export interface ProofInput {
	content: string;
	title: string;
	author: string;
	summary: string;
}
const fields = { title: '标题', author: '作者', summary: '摘要' } as const;
export function captureProof(input: ProofInput) {
	const {
		content,
		title,
		author,
		summary,
	} = input;
	let rows: ImagePlacement[] = [];
	const body = prepareArticleClipboard(content, 'document', (list) => {
		rows = list;
	});
	return {
		content,
		title: title.trim(),
		author: author.trim(),
		summary: summary.trim(),
		body,
		rows,
	};
}
export default defineComponent({
	name: 'DeliveryProof',
	props: {
		article: { type: Object as PropType<{ id: string; revision: number }> },
		canMark: Boolean,
		editing: Boolean,
		input: { type: Object as PropType<ProofInput>, required: true },
		source: { type: String, required: true },
	},
	setup(props) {
		const proof = shallowRef<ReturnType<typeof captureProof>>();
		const note = ref('');
		const stale = ref(false);
		let attempt = 0;
		function refresh() {
			attempt++;
			note.value = '';
			stale.value = false;
			proof.value = captureProof(props.input);
		}
		watch(
			() => {
				return [
					props.input.content,
					props.input.author,
					props.input.title,
					props.input.summary,
				];
			},
			(now, before) => {
				if (
					proof.value &&
					now.some((v, i) => {
						return v !== before[i];
					})
				) {
					attempt++;
					stale.value = true;
					note.value = '';
				}
			},
		);
		async function copy(field: keyof typeof fields) {
			const current = proof.value;
			if (!current || !current[field] || stale.value) {
				return;
			}
			const request = ++attempt;
			try {
				await navigator.clipboard.writeText(current[field]);
				if (request === attempt) {
					note.value = `已复制${fields[field]}。`;
				}
			} catch {
				if (request === attempt) {
					note.value = '无法写入剪贴板，请选中字段内容手动复制。';
				}
			}
		}
		return () => {
			const current = proof.value;
			return (
				<details
					class="delivery-proof"
					onToggle={(event) => {
						if ((event.currentTarget as HTMLDetailsElement).open) {
							if (proof.value) {
								return;
							}
							refresh();
						} else {
							attempt++;
							proof.value = undefined;
						}
					}}
				>
					<summary>交稿校样 · {props.source}</summary>
					{current && (
						<div class="proof-sheet">
							{stale.value && (
								<div role="status">
									内容已变更，当前显示上一份校样。{' '}
									<UiButton onClick={refresh}>更新校样</UiButton>
								</div>
							)}
							{(Object.keys(fields) as (keyof typeof fields)[]).map((field) => {
								return (
									<div class="proof-field" key={field}>
										<span>{fields[field]}</span>
										<span>{current[field] || '未填写'}</span>
										<UiButton
											disabled={!current[field] || stale.value}
											onClick={() => {
												return void copy(field);
											}}
										>
											复制{fields[field]}
										</UiButton>
									</div>
								);
							})}
							{note.value && <p role="status">{note.value}</p>}
							{props.editing &&
								(props.article ? (
									<DeliveryHistory
										proof={current}
										stale={stale.value}
										article={props.article}
										canMark={props.canMark && !stale.value}
									/>
								) : (
									<p>请先保存为文章，再标记交稿。</p>
								))}
							<SocialDraft proof={current} stale={stale.value} />
							<ColumnChecks proof={current} stale={stale.value} />
							<h3>正文复制效果</h3>
							<div
								class="proof-body"
								tabindex="0"
								onClick={(event) => {
									if ((event.target as Element)?.closest('a')) {
										event.preventDefault();
									}
								}}
								innerHTML={current.body.html}
							/>
							{current.rows.length > 0 && (
								<>
									<p>
										{current.rows.length} 处配图 · 外链{' '}
										{
											current.rows.filter((row) => {
												return row.kind === 'external';
											}).length
										}{' '}
										处 · 待处理{' '}
										{
											current.rows.filter((row) => {
												return (
													row.kind === 'pending' || row.kind === 'missing'
												);
											}).length
										}{' '}
										处
									</p>
									<PlacementList rows={current.rows} />
								</>
							)}
						</div>
					)}
				</details>
			);
		};
	},
});
