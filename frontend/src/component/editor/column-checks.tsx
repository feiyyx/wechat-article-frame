import {
	computed,
	defineComponent,
	ref,
	watch,
	type PropType,
} from 'vue';
import UiButton from '../ui/button';
import type { captureProof } from './delivery-proof';

type Proof = ReturnType<typeof captureProof>;
interface Issue {
	key: string;
	message: string;
	location: 'title' | 'summary' | 'start' | 'end' | 'text';
}
const storageKey = 'wechat-article-frame:column-signature';
function savedSignature() {
	try {
		return localStorage.getItem(storageKey) || '编辑部';
	} catch {
		return '编辑部';
	}
}
export function checkColumn(proof: Proof, signature: string) {
	const issues: Issue[] = [];
	if (!/第\s*(?:[1-9]\d*|[一二三四五六七八九十百千]+)\s*期/.test(proof.title)) {
		issues.push({
			key: 'issue',
			message: '请在标题中填写期号，例如“第 12 期”。',
			location: 'title',
		});
	}
	for (const [location, label, text] of [
		['title', '标题', proof.title],
		['summary', '摘要', proof.summary],
		['text', '正文', proof.body.text],
	] as const) {
		if (text.includes('待补充')) {
			issues.push({
				key: 'pending-' + location,
				message: `${label}仍有“待补充”。`,
				location,
			});
		}
	}
	if (!signature.trim() || !proof.body.text.trimEnd().endsWith(signature.trim())) {
		issues.push({
			key: 'signature',
			message: signature.trim()
				? `请在正文末尾核对固定署名“${signature.trim()}”。`
				: '请填写栏目固定署名。',
			location: 'end',
		});
	}
	return issues;
}
export default defineComponent({
	name: 'ColumnChecks',
	props: { proof: { type: Object as PropType<Proof>, required: true }, stale: Boolean },
	setup(props) {
		const active = ref(false);
		const signature = ref(savedSignature());
		const ignored = ref(new Set<string>());
		const note = ref('');
		const panel = ref<HTMLElement>();
		const issues = computed(() => {
			return active.value && !props.stale ? checkColumn(props.proof, signature.value) : [];
		});
		watch(
			[
				() => {
					return props.proof;
				},
				signature,
				active,
			],
			() => {
				ignored.value.clear();
				note.value = '';
			},
		);
		function locate(issue: Issue) {
			const sheet = panel.value?.closest('.proof-sheet');
			const body = sheet?.querySelector<HTMLElement>('.proof-body');
			if (!body || !sheet) {
				return;
			}
			const field =
				issue.location === 'title'
					? sheet.querySelector<HTMLElement>('.proof-field')
					: issue.location === 'summary'
						? sheet.querySelectorAll<HTMLElement>('.proof-field')[2]
						: null;
			const target = field ?? body;
			target.tabIndex = -1;
			target.focus();
			target.scrollIntoView?.({ block: 'center' });
			if (issue.location === 'end') {
				body.scrollTop = body.scrollHeight;
			}
			if (issue.location === 'text') {
				const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
				let content = '';
				const positions: Array<{ node: Node; offset: number }> = [];
				for (let node = walker.nextNode(); node; node = walker.nextNode()) {
					const text = node.textContent ?? '';
					positions.push({ node, offset: content.length });
					content += text;
				}
				const start = content.indexOf('待补充');
				const first = positions
						.filter((item) => {
							return item.offset <= start;
						})
						.pop(),
					last = positions
						.filter((item) => {
							return item.offset <= start + 2;
						})
						.pop();
				if (first && last) {
					const selection = window.getSelection();
					const range = document.createRange();
					range.setStart(first.node, start - first.offset);
					range.setEnd(last.node, start + 3 - last.offset);
					selection?.removeAllRanges();
					selection?.addRange(range);
					first.node.parentElement?.scrollIntoView?.({ block: 'center' });
				}
			}
		}
		function save() {
			try {
				localStorage.setItem(storageKey, signature.value.trim());
				note.value = '已保存本浏览器的栏目署名。';
			} catch {
				note.value = '未能保存，当前校样仍可使用。';
			}
		}
		return () => {
			return (
				<section ref={panel} class="column-checks">
					<label>
						栏目检查{' '}
						<select
							aria-label="栏目检查"
							value={active.value ? 'periodical' : ''}
							onChange={(e) => {
								active.value =
									(e.target as HTMLSelectElement).value === 'periodical';
							}}
						>
							<option value="">不检查</option>
							<option value="periodical">定期专栏</option>
						</select>
					</label>
					{active.value && (
						<>
							<p>仅检查本栏目的个人约定，忽略只对本次校样有效。</p>
							<label>
								固定署名{' '}
								<input
									maxlength="100"
									value={signature.value}
									onInput={(e) => {
										signature.value = (e.target as HTMLInputElement).value;
									}}
								/>
							</label>{' '}
							<UiButton onClick={save} disabled={!signature.value.trim()}>
								保存署名
							</UiButton>
							{note.value && <p role="status">{note.value}</p>}
							{!props.stale && !issues.value.length && <p>本期三项检查通过。</p>}
							{issues.value.map((issue) => {
								return (
									<div key={issue.key} class="column-issue">
										<span>
											{ignored.value.has(issue.key) ? '已忽略 · ' : ''}
											{issue.message}
										</span>
										<UiButton
											onClick={() => {
												return locate(issue);
											}}
										>
											定位
										</UiButton>
										<UiButton
											onClick={() => {
												if (ignored.value.has(issue.key)) {
													ignored.value.delete(issue.key);
												} else {
													ignored.value.add(issue.key);
												}
											}}
										>
											{ignored.value.has(issue.key) ? '恢复检查' : '本次忽略'}
										</UiButton>
									</div>
								);
							})}
						</>
					)}
				</section>
			);
		};
	},
});
