import { outlineHeadings } from './editor-outline.store';

export function planSectionMove(body: HTMLElement, heading: HTMLElement, direction: 1 | -1) {
	const headings = outlineHeadings(body);
	const index = headings.findIndex((item) => {
		return item.node === heading;
	});
	const current = headings[index];
	if (!current || heading.parentNode !== body) {
		throw new Error('当前标题不在正文顶层，无法确认章节范围。');
	}
	const boundaries = headings.filter((item) => {
		return item.level <= current.level;
	});
	const currentIndex = boundaries.indexOf(current);
	const peer = boundaries[currentIndex + direction];
	if (!peer || peer.level !== current.level) {
		throw new Error('此方向没有相邻的同级章节。');
	}
	const first = direction === 1 ? current : peer,
		second = direction === 1 ? peer : current;
	const end = boundaries[boundaries.indexOf(second) + 1]?.node ?? null;
	if (
		first.node.parentNode !== body ||
		second.node.parentNode !== body ||
		(end && end.parentNode !== body)
	) {
		throw new Error('标题跨越嵌套结构，无法确认移动范围。');
	}
	const nodes = Array.from(body.childNodes);
	const start = nodes.indexOf(first.node);
	const middle = nodes.indexOf(second.node);
	const stop = end ? nodes.indexOf(end) : nodes.length;
	if (start < 0 || middle <= start || stop <= middle) {
		throw new Error('章节范围已变化，请重新选择。');
	}
	const moving = direction === 1 ? nodes.slice(start, middle) : nodes.slice(middle, stop);
	const sections = moving.filter((node) => {
		return node.nodeType === 1;
	}) as HTMLElement[];
	const images = sections.reduce((n, el) => {
		return n + el.querySelectorAll('img').length + Number(el.matches('img'));
	}, 0);
	const summary = `将“${current.title}”移到“${peer.title}”${direction === 1 ? '之后' : '之前'}？\n含标题在内共 ${sections.length} 个正文块、${images} 处配图。子标题和表格一起移动，可一次撤销。`;
	return {
		summary,
		apply() {
			const fragment = body.ownerDocument.createDocumentFragment();
			for (const node of moving) {
				fragment.appendChild(node);
			}
			body.insertBefore(fragment, direction === 1 ? end : first.node);
		},
	};
}
