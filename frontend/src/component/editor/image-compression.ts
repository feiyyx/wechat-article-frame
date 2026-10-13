import { inspectImageHeader } from '../../../../backend/app/lib/image-header';
import { imageLimits } from '../../../../backend/app/lib/image-policy';

export async function compressImage(file: Blob, lossless = false) {
	if (!file.size || file.size > imageLimits.inputBytes) {
		throw new Error('所选图片须为 1 字节～20 MiB。');
	}
	const header = inspectImageHeader(new Uint8Array(await file.arrayBuffer()));
	if (header.animated || header.format === 'gif') {
		if (file.size > imageLimits.outputBytes) {
			throw new Error('GIF/动画保留原字节，文件须小于等于 10 MiB；请先使用动画工具压缩。');
		}
		return {
			blob: file,
			note: header.animated ? '保留动画，跳过静态压缩。' : 'GIF 保留原文件。',
		};
	}
	const source = URL.createObjectURL(file);
	const image = new Image();
	let timer: ReturnType<typeof setTimeout> | undefined;
	try {
		await new Promise<void>((resolve, reject) => {
			timer = setTimeout(() => {
				return reject(new Error('图片解码超时，请重新选择完整图片。'));
			}, 15000);
			image.onload = () => {
				return resolve();
			};
			image.onerror = () => {
				return reject(new Error('图片解码失败，请重新选择完整图片。'));
			};
			image.src = source;
		});
		clearTimeout(timer);
		const ratio = Math.min(1, imageLimits.width / image.naturalWidth);
		const canvas = document.createElement('canvas');
		canvas.width = Math.max(1, Math.round(image.naturalWidth * ratio));
		canvas.height = Math.max(1, Math.round(image.naturalHeight * ratio));
		const context = canvas.getContext('2d');
		if (!context) {
			throw new Error('浏览器不支持图片压缩，请更换浏览器后重试。');
		}
		context.drawImage(image, 0, 0, canvas.width, canvas.height);
		// PNG and explicit text/transparent mode retain alpha and use lossless output.
		const mime = lossless || header.alpha ? 'image/png' : header.mime;
		const encoded = await new Promise<Blob>((resolve, reject) => {
			timer = setTimeout(() => {
				reject(new Error('图片压缩超时，原文件已保留，可重试。'));
			}, 15000);
			canvas.toBlob(
				(blob) => {
					return blob
						? resolve(blob)
						: reject(new Error('图片压缩失败，原文件已保留，可重试。'));
				},
				mime,
				imageLimits.quality,
			);
		});
		if (encoded.type !== mime) {
			throw new Error('浏览器无法导出所需图片格式，原文件已保留。');
		}
		const originalFits =
			file.size <= imageLimits.outputBytes && image.naturalWidth <= imageLimits.width;
		if (originalFits && encoded.size >= file.size) {
			return { blob: file, note: '重编码未减小体积，保留合规原图。' };
		}
		if (encoded.size > imageLimits.outputBytes) {
			throw new Error('压缩后仍超过 10 MiB，请缩小图片或选择更小文件。');
		}
		return {
			blob: encoded,
			note: `${canvas.width} × ${canvas.height}，${Math.round(file.size / 1024)} → ${Math.round(encoded.size / 1024)} KiB；${mime === 'image/png' ? '无损编码' : '质量 0.82'}。`,
		};
	} finally {
		clearTimeout(timer);
		image.onload = null;
		image.onerror = null;
		URL.revokeObjectURL(source);
	}
}
