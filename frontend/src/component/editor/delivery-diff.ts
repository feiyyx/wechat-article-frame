import type { ProofInput } from './delivery-proof';
import { sanitizePreviewHtml } from '../preview/preview-document';

interface Difference {
	label: string;
	before: string;
	after: string;
}
function blocks(html: string) {
	const root = document.createElement('template');
	root.innerHTML = sanitizePreviewHtml(html);
	let chapter = '开篇';
	const counts = new Map<string, number>();
	const nodes = Array.from(
		root.content.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,pre,section,div'),
	);
	const parts = new Map<string, string[]>();
	for (const node of nodes) {
		if (/^H[1-6]$/.test(node.tagName)) {
			const title = node.textContent?.trim() || '未命名标题';
			const n = (counts.get(title) ?? 0) + 1;
			counts.set(title, n);
			chapter = `${node.tagName} ${title}${n > 1 ? `（${n}）` : ''}`;
		}
		if (node.querySelector('p,h1,h2,h3,h4,h5,h6,li,td,th,blockquote,pre,section,div')) {
			continue;
		}
		const rows = parts.get(chapter) ?? [];
		rows.push(node.textContent ?? '');
		parts.set(chapter, rows);
	}
	const images = Array.from(root.content.querySelectorAll('img'), (img) => {
		return img.getAttribute('src') ?? '';
	});
	const links = Array.from(root.content.querySelectorAll('a'), (link) => {
		return link.getAttribute('href') ?? '';
	});
	return {
		parts,
		images,
		links,
		html: root.innerHTML,
		text: root.content.textContent ?? '',
	};
}
function addSequence(result: Difference[], label: string, before: string[], after: string[]) {
	const positions = new Map<string, number[]>();
	before.forEach((value, index) => {
		const list = positions.get(value) ?? [];
		list.push(index);
		positions.set(value, list);
	});
	for (let i = 0; i < Math.max(before.length, after.length); i++) {
		const from = before[i],
			to = after[i];
		if (from === to) {
			continue;
		}
		const candidates = to !== undefined ? positions.get(to) : undefined;
		const operation =
			to === undefined
				? '已删除'
				: from === undefined
					? '新增'
					: candidates?.length === 1
						? `由第 ${candidates[0]! + 1} 处移入`
						: '已替换';
		result.push({
			label: `第 ${i + 1} 处${label}${operation}`,
			before: from ?? '',
			after: to ?? '',
		});
	}
}
export function deliveryDiff(before: ProofInput, after: ProofInput) {
	const result: Difference[] = [];
	for (const [field, label] of [
		['title', '标题'],
		['author', '作者'],
		['summary', '摘要'],
	] as const) {
		if (before[field].trim() !== after[field].trim()) {
			result.push({ label, before: before[field], after: after[field] });
		}
	}
	const left = blocks(before.content),
		right = blocks(after.content);
	const bodyStart = result.length;
	if ([...left.parts.keys()].join('\n') !== [...right.parts.keys()].join('\n')) {
		result.push({
			label: '章节顺序或标题',
			before: [...left.parts.keys()].join(' → '),
			after: [...right.parts.keys()].join(' → '),
		});
	}
	for (const key of new Set([...left.parts.keys(), ...right.parts.keys()])) {
		const a = left.parts.get(key) ?? [],
			b = right.parts.get(key) ?? [];
		const indices = new Map<string, number[]>();
		a.forEach((text, i) => {
			const list = indices.get(text) ?? [];
			list.push(i);
			indices.set(text, list);
		});
		for (let i = 0; i < Math.max(a.length, b.length); i++) {
			if (a[i] === b[i]) {
				continue;
			}
			const previous = indices.get(b[i] ?? '');
			const moved =
				previous?.length === 1 &&
				a.length === b.length &&
				a[i] !== undefined &&
				b.includes(a[i]!)
					? `（原第 ${previous[0]! + 1} 段）`
					: '';
			result.push({
				label: `${key} · 第 ${i + 1} 段${moved}`,
				before: a[i] ?? '',
				after: b[i] ?? '',
			});
		}
	}
	if (result.length === bodyStart && left.text !== right.text) {
		result.push({ label: '正文文字', before: left.text, after: right.text });
	}
	addSequence(result, '链接地址', left.links, right.links);
	addSequence(result, '配图', left.images, right.images);
	if (result.length === bodyStart && left.html !== right.html) {
		result.push({
			label: '排版或图文位置有变化，请对照原文',
			before: left.html,
			after: right.html,
		});
	}
	return result;
}
