import { createInflateRaw } from 'node:zlib';
import { ApiError } from './api-error';
import { archiveMaxBytes } from './archive-policy';
import { articleMaxFileBytes } from './article-document';
import { imageLimits } from './image-policy';

export interface ArchiveEntry {
	path: string;
	size: number;
	crc: number;
	method: number;
	bytes: Buffer;
}
const imagePath =
	/^images\/[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(png|jpg|webp|gif)$/;
export function archiveEntryLimit(path: string): number {
	if (imagePath.test(path)) {
		return imageLimits.outputBytes;
	}
	if (['article.json', 'template.json', 'preview.html', 'manifest.json'].includes(path)) {
		return articleMaxFileBytes;
	}
	if (path === 'styles.css') {
		return 512 * 1024;
	}
	if (path === 'README.txt') {
		return 64 * 1024;
	}
	throw new ApiError(
		422,
		'ARCHIVE_INVALID_PATH',
		'文档包含不支持或越界的路径，请使用本应用重新导出的 ZIP。',
	);
}
export function invalidArchive(message = '文档包损坏或不完整，请重新下载或导出后重试。'): ApiError {
	return new ApiError(422, 'INVALID_ARCHIVE', message);
}
function unsupportedZip(): never {
	throw new ApiError(
		422,
		'ARCHIVE_UNSUPPORTED_ZIP',
		'ZIP 封装不受支持，请使用本应用重新导出的非加密文档包。',
	);
}

// Preflight the bounded v1 ZIP profile before inflating anything. Names are never disk paths.
// PKWARE APPNOTE: https://pkware.cachefly.net/webdocs/casestudies/APPNOTE.TXT
export function inspectArchiveZip(input: Buffer): Map<string, ArchiveEntry> {
	if (input.length > archiveMaxBytes) {
		throw new ApiError(413, 'ARCHIVE_TOO_LARGE', '文档包上限为 128 MiB，请缩小后重试。');
	}
	if (input.length < 22) {
		throw invalidArchive();
	}
	let end = input.length - 22;
	const earliest = Math.max(0, end - 65535);
	while (
		end >= earliest &&
		(input.readUInt32LE(end) !== 0x06054b50 ||
			end + 22 + input.readUInt16LE(end + 20) !== input.length)
	) {
		end--;
	}
	if (end < earliest) {
		throw invalidArchive();
	}
	const count = input.readUInt16LE(end + 10);
	const centralSize = input.readUInt32LE(end + 12);
	const centralStart = input.readUInt32LE(end + 16);
	if (
		input.readUInt16LE(end + 4) ||
		input.readUInt16LE(end + 6) ||
		input.readUInt16LE(end + 8) !== count ||
		count === 0xffff ||
		centralSize === 0xffffffff ||
		centralStart === 0xffffffff
	) {
		unsupportedZip();
	}
	if (count < 5 || count > 205 || centralStart + centralSize !== end || centralStart < 30) {
		throw invalidArchive();
	}
	const entries = new Map<string, ArchiveEntry>();
	const ranges: Array<{ start: number; end: number }> = [];
	let position = centralStart;
	let total = 0;
	for (let index = 0; index < count; index++) {
		if (position + 46 > end || input.readUInt32LE(position) !== 0x02014b50) {
			throw invalidArchive();
		}
		const flags = input.readUInt16LE(position + 8);
		const method = input.readUInt16LE(position + 10);
		const crc = input.readUInt32LE(position + 16);
		const compressed = input.readUInt32LE(position + 20);
		const size = input.readUInt32LE(position + 24);
		const nameLength = input.readUInt16LE(position + 28);
		const extraLength = input.readUInt16LE(position + 30);
		const commentLength = input.readUInt16LE(position + 32);
		const local = input.readUInt32LE(position + 42);
		const next = position + 46 + nameLength + extraLength + commentLength;
		if (
			input.readUInt16LE(position + 6) > 20 ||
			flags & ~0x0806 ||
			![0, 8].includes(method) ||
			input.readUInt16LE(position + 34)
		) {
			unsupportedZip();
		}
		if (!nameLength || next > end || local + 30 > centralStart) {
			throw invalidArchive();
		}
		const name = input.subarray(position + 46, position + 46 + nameLength);
		if (
			name.some((value) => {
				return value > 127 || value < 32;
			})
		) {
			throw invalidArchive('文档包路径不正确，请重新导出后重试。');
		}
		const path = name.toString('ascii');
		const limit = archiveEntryLimit(path);
		const attributes = input.readUInt32LE(position + 38);
		const fileType = (attributes >>> 16) & 0xf000;
		if ((fileType && fileType !== 0x8000) || attributes & 0x10 || entries.has(path)) {
			throw invalidArchive('文档包含重复路径、目录或符号链接，请重新导出后重试。');
		}
		if (size > limit || (total += size) > archiveMaxBytes) {
			throw new ApiError(
				413,
				'ARCHIVE_TOO_LARGE',
				'文档包展开后的文件过大，请减少正文或图片后重新导出。',
			);
		}
		if (
			input.readUInt32LE(local) !== 0x04034b50 ||
			input.readUInt16LE(local + 4) > 20 ||
			input.readUInt16LE(local + 6) !== flags ||
			input.readUInt16LE(local + 8) !== method ||
			input.readUInt32LE(local + 14) !== crc ||
			input.readUInt32LE(local + 18) !== compressed ||
			input.readUInt32LE(local + 22) !== size
		) {
			throw invalidArchive();
		}
		const localNameLength = input.readUInt16LE(local + 26);
		const data = local + 30 + localNameLength + input.readUInt16LE(local + 28);
		if (
			data + compressed > centralStart ||
			!input.subarray(local + 30, local + 30 + localNameLength).equals(name) ||
			(method === 0 && compressed !== size)
		) {
			throw invalidArchive();
		}
		entries.set(path, {
			path,
			size,
			crc,
			method,
			bytes: input.subarray(data, data + compressed),
		});
		ranges.push({ start: local, end: data + compressed });
		position = next;
	}
	if (position !== end) {
		throw invalidArchive();
	}
	ranges.sort((left, right) => {
		return left.start - right.start;
	});
	let cursor = 0;
	for (const range of ranges) {
		if (range.start !== cursor) {
			throw invalidArchive('ZIP 文件记录重叠或含隐藏内容，请重新导出后重试。');
		}
		cursor = range.end;
	}
	if (cursor !== centralStart) {
		throw invalidArchive();
	}
	return entries;
}

const crcTable = Uint32Array.from({ length: 256 }, (_value, index) => {
	let value = index;
	for (let bit = 0; bit < 8; bit++) {
		value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
	}
	return value >>> 0;
});
function crc32(bytes: Buffer) {
	let value = 0xffffffff;
	for (const byte of bytes) {
		value = crcTable[(value ^ byte) & 255]! ^ (value >>> 8);
	}
	return (value ^ 0xffffffff) >>> 0;
}
export async function inflateArchiveEntry(entry: ArchiveEntry): Promise<Buffer> {
	let bytes: Buffer;
	if (entry.method === 0) {
		bytes = entry.bytes;
	} else {
		bytes = await new Promise<Buffer>((resolve, reject) => {
			const decoder = createInflateRaw({ chunkSize: 16384 });
			const chunks: Buffer[] = [];
			let size = 0;
			const timer = setTimeout(() => {
				decoder.destroy(invalidArchive('文档包解压超时，请缩小或重新导出后重试。'));
			}, 15000);
			decoder.on('data', (chunk: Buffer) => {
				size += chunk.length;
				if (size > entry.size) {
					decoder.destroy(
						new ApiError(
							413,
							'ARCHIVE_TOO_LARGE',
							'文档包实际展开大小超出声明，请重新导出后重试。',
						),
					);
				} else {
					chunks.push(chunk);
				}
			});
			decoder.once('error', (error) => {
				clearTimeout(timer);
				reject(error instanceof ApiError ? error : invalidArchive());
			});
			decoder.once('end', () => {
				clearTimeout(timer);
				if (size !== entry.size || decoder.bytesWritten !== entry.bytes.length) {
					reject(invalidArchive());
				} else {
					resolve(Buffer.concat(chunks, size));
				}
			});
			decoder.end(entry.bytes);
		});
	}
	if (bytes.length !== entry.size || crc32(bytes) !== entry.crc) {
		throw invalidArchive('文档包文件校验失败，请重新下载或导出后重试。');
	}
	return bytes;
}
