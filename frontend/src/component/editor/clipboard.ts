export type ClipboardSource = 'html' | 'text' | 'html-source' | 'image';
export type ClipboardInfo = { source: ClipboardSource; image: boolean };
export function inspectClipboard(data: DataTransfer | null, plainText: boolean): ClipboardInfo {
	const image =
		Array.from(data?.items ?? []).some((item) => {
			return item.type.startsWith('image/');
		}) ||
		Array.from(data?.files ?? []).some((file) => {
			return file.type.startsWith('image/');
		});
	const html = data?.getData('text/html') ?? '';
	const text = data?.getData('text/plain') ?? '';
	let source: ClipboardSource = 'text';
	if (image && !html && !text) {
		source = 'image';
	} else if (!plainText) {
		if (html) {
			source = 'html';
		} else if (/<\/?[a-z][^>]*>/i.test(text)) {
			source = 'html-source';
		}
	}
	return { source, image };
}
