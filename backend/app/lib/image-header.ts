import { imageLimits } from './image-policy';

// Browser-safe header inspection bounds decoding and detects animations before Canvas.
export function inspectImageHeader(bytes: Uint8Array) {
	const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const byte = (offset: number) => {
		return bytes[offset] ?? 0;
	};
	const text = (start: number, length: number) => {
		return String.fromCharCode(...bytes.subarray(start, start + length));
	};
	let format: 'png' | 'jpeg' | 'gif' | 'webp';
	let width = 0;
	let height = 0;
	let frames = 1;
	let alpha = false;
	if (
		bytes.length >= 33 &&
		view.getUint32(0) === 0x89504e47 &&
		view.getUint32(4) === 0x0d0a1a0a &&
		text(12, 4) === 'IHDR'
	) {
		format = 'png';
		alpha = true;
		width = view.getUint32(16);
		height = view.getUint32(20);
		for (let offset = 8; offset + 12 <= bytes.length;) {
			const size = view.getUint32(offset);
			if (text(offset + 4, 4) === 'acTL') {
				throw new Error('暂不支持 APNG 动画，请选择 GIF 或动画 WebP；不会将动画转为单帧。');
			}
			offset += size + 12;
		}
	} else if (byte(0) === 0xff && byte(1) === 0xd8) {
		format = 'jpeg';
		for (let offset = 2; offset + 4 < bytes.length;) {
			if (byte(offset++) !== 0xff) {
				break;
			}
			while (byte(offset) === 0xff) {
				offset++;
			}
			const marker = byte(offset++);
			if (marker === 0xda || marker === 0xd9) {
				break;
			}
			if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
				continue;
			}
			const size = view.getUint16(offset);
			if (size < 2 || offset + size > bytes.length) {
				break;
			}
			if (
				[
					0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
				].includes(marker) &&
				size >= 7
			) {
				height = view.getUint16(offset + 3);
				width = view.getUint16(offset + 5);
				break;
			}
			offset += size;
		}
	} else if (bytes.length >= 13 && (text(0, 6) === 'GIF87a' || text(0, 6) === 'GIF89a')) {
		format = 'gif';
		alpha = true;
		width = view.getUint16(6, true);
		height = view.getUint16(8, true);
		let offset = 13 + (byte(10) & 0x80 ? 3 * 2 ** ((byte(10) & 7) + 1) : 0);
		frames = 0;
		const skipBlocks = () => {
			while (offset < bytes.length) {
				const size = byte(offset++);
				if (!size) {
					return;
				}
				offset += size;
			}
		};
		while (offset < bytes.length) {
			const marker = byte(offset++);
			if (marker === 0x3b) {
				break;
			}
			if (marker === 0x21) {
				offset++;
				skipBlocks();
			} else if (marker === 0x2c && offset + 9 <= bytes.length) {
				frames++;
				const packed = byte(offset + 8);
				offset += 9 + (packed & 0x80 ? 3 * 2 ** ((packed & 7) + 1) : 0) + 1;
				skipBlocks();
			} else {
				break;
			}
		}
	} else if (text(0, 4) === 'RIFF' && text(8, 4) === 'WEBP') {
		format = 'webp';
		let animation = false;
		let count = 0;
		const uint24 = (offset: number) => {
			return byte(offset) + (byte(offset + 1) << 8) + (byte(offset + 2) << 16);
		};
		for (let offset = 12; offset + 8 <= bytes.length;) {
			const chunk = text(offset, 4);
			const size = view.getUint32(offset + 4, true);
			const data = offset + 8;
			if (data + size > bytes.length) {
				break;
			}
			if (chunk === 'VP8X' && size >= 10) {
				width = uint24(data + 4) + 1;
				height = uint24(data + 7) + 1;
				animation = Boolean(byte(data) & 2);
				alpha = Boolean(byte(data) & 0x10);
			} else if (chunk === 'VP8 ' && size >= 10 && !width) {
				width = view.getUint16(data + 6, true) & 0x3fff;
				height = view.getUint16(data + 8, true) & 0x3fff;
			} else if (chunk === 'VP8L' && size >= 5 && !width) {
				const bits = view.getUint32(data + 1, true);
				width = (bits & 0x3fff) + 1;
				height = ((bits >>> 14) & 0x3fff) + 1;
				alpha = Boolean(bits & 0x10000000);
			} else if (chunk === 'ANMF') {
				count++;
			}
			offset = data + size + (size % 2);
		}
		frames = animation ? count : 1;
	} else {
		throw new Error('支持 JPEG、PNG、WebP 和 GIF 图片，请重新选择文件。');
	}
	if (
		!width ||
		!height ||
		!frames ||
		width > imageLimits.dimension ||
		height > imageLimits.dimension ||
		frames > imageLimits.frames ||
		width * height * frames > imageLimits.pixels
	) {
		throw new Error(
			'图片尺寸超限：单边最多 16384px、最多 200 帧，所有帧合计最多 4000 万像素。',
		);
	}
	return {
		format,
		mime: `image/${format}`,
		width,
		height,
		frames,
		alpha,
		animated: frames > 1,
	};
}
