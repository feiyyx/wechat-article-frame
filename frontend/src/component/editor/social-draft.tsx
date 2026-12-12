import {
	computed,
	defineComponent,
	ref,
	shallowRef,
	watch,
	type PropType,
} from 'vue';
import type { captureProof } from './delivery-proof';
import UiButton from '../ui/button';
type Proof = ReturnType<typeof captureProof>;
export function sourceLinks(proof: Proof) {
	const template = document.createElement('template');
	template.innerHTML = proof.body.html;
	const links = new Map<string, string>();
	for (const link of template.content.querySelectorAll('a[href]')) {
		const url = link.getAttribute('href')!;
		if (/^https?:\/\//i.test(url) && !links.has(url)) {
			links.set(url, link.textContent?.trim() || url);
		}
	}
	return Array.from(links, ([url, label]) => {
		return { url, label };
	});
}
export function socialText(proof: Proof, url: string) {
	return [proof.title, proof.summary, url].filter(Boolean).join('\n\n');
}
export default defineComponent({
	name: 'SocialDraft',
	props: { proof: { type: Object as PropType<Proof>, required: true }, stale: Boolean },
	setup(props) {
		const links = computed(() => {
			return sourceLinks(props.proof);
		});
		const target = ref('');
		const source = shallowRef<Proof>();
		const text = ref('');
		const note = ref('');
		const original = ref('');
		let version = 0;
		const obsolete = computed(() => {
			return props.stale || (!!source.value && source.value !== props.proof);
		});
		watch(
			() => {
				return props.proof;
			},
			() => {
				target.value = '';
				note.value = '';
				version++;
			},
		);
		function generate() {
			if (
				props.stale ||
				!target.value ||
				!links.value.some((link) => {
					return link.url === target.value;
				})
			) {
				return;
			}
			if (
				source.value &&
				text.value !== original.value &&
				!window.confirm('重新生成会替换手动修改的预告，是否继续？')
			) {
				return;
			}
			source.value = props.proof;
			text.value = socialText(props.proof, target.value);
			original.value = text.value;
			note.value = '';
			version++;
		}
		async function copy() {
			const pending = ++version;
			const value = text.value;
			try {
				await navigator.clipboard.writeText(value);
				if (pending === version && !obsolete.value) {
					note.value = '已复制预告，可自行粘贴。';
				}
			} catch {
				if (pending === version) {
					note.value = '请选中上方预告手动复制。';
				}
			}
		}
		return () => {
			return (
				<details class="social-draft">
					<summary>试做社群预告</summary>
					<p>
						仅带出已填的标题、摘要和选中的链接。省略正文排版、其余链接和{' '}
						{props.proof.rows.length} 处配图。关掉交稿校样后草案不保留。
					</p>
					{!links.value.length ? (
						<p>请先在正文加入可分享的网页链接。</p>
					) : (
						<>
							<label>
								选择详情链接
								<select
									value={target.value}
									disabled={props.stale}
									onChange={(event) => {
										target.value = (event.target as HTMLSelectElement).value;
									}}
								>
									<option value="">请选择正文中的链接</option>
									{links.value.map((link) => {
										return (
											<option value={link.url} key={link.url}>
												{link.label} · {link.url}
											</option>
										);
									})}
								</select>
							</label>
							<UiButton
								data-action="generate-social"
								disabled={!target.value || props.stale}
								onClick={generate}
							>
								{source.value ? '重新生成' : '生成预告'}
							</UiButton>
						</>
					)}
					{source.value && (
						<>
							{obsolete.value && (
								<p role="status">
									原稿已更新，保留了上一次预告，请核对新校样后重新生成。
								</p>
							)}
							<textarea
								aria-label="社群预告草案"
								rows={6}
								value={text.value}
								onInput={(e) => {
									text.value = (e.target as HTMLTextAreaElement).value;
									version++;
									note.value = '';
								}}
							/>
							<UiButton
								disabled={!text.value.trim() || obsolete.value}
								onClick={copy}
							>
								复制预告
							</UiButton>
							{note.value && <span role="status">{note.value}</span>}
						</>
					)}
				</details>
			);
		};
	},
});
