import { inspectImageHeader } from '../../../../backend/app/lib/image-header';
import { imageLimits } from '../../../../backend/app/lib/image-policy';

function imageBlob(bytes: Uint8Array, expectedMime?: string) {
	if (!bytes.length || bytes.length > imageLimits.inputBytes) {
		throw new Error('粘贴图片须为 1 字节～20 MiB，请选择更小的图片。');
	}
	let header: ReturnType<typeof inspectImageHeader>;
	try {
		header = inspectImageHeader(bytes);
	} catch (error) {
		if (error instanceof RangeError) {
			throw new Error('图片格式不完整，请重新复制图片或选择完整的本地文件。', {
				cause: error,
			});
		}
		throw error;
	}
	if (expectedMime && header.mime !== expectedMime.toLowerCase()) {
		throw new Error('内嵌图片格式与声明不一致，请重新复制图片或选择本地文件。');
	}
	return new Blob([new Uint8Array(bytes)], { type: header.mime });
}

export function dataImageBlob(source: string) {
	// Bound the encoded form before allocating decoded bytes. Clipboard data images
	// use base64; unsupported formats and malformed padding must not reach Canvas.
	if (source.length > Math.ceil(imageLimits.inputBytes / 3) * 4 + 128) {
		throw new Error('粘贴图片超过 20 MiB，请选择更小的图片。');
	}
	const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([a-z0-9+/=\s]+)$/i.exec(source);
	if (!match) {
		throw new Error('内嵌图片格式不受支持，请使用 JPEG、PNG、WebP 或 GIF 图片。');
	}
	const encoded = match[2]!.replace(/\s/g, '');
	if (encoded.length % 4 || !/^[a-z0-9+/]*={0,2}$/i.test(encoded)) {
		throw new Error('内嵌图片编码不完整，请重新复制图片或选择本地文件。');
	}
	let decoded: string;
	try {
		decoded = atob(encoded);
	} catch {
		throw new Error('内嵌图片无法读取，请重新复制图片或选择本地文件。');
	}
	return imageBlob(
		Uint8Array.from(decoded, (character) => {
			return character.charCodeAt(0);
		}),
		match[1],
	);
}

async function readFetchedImage(source: string, signal: AbortSignal) {
	let url: URL;
	try {
		url = new URL(source);
	} catch {
		throw new Error('图片地址无法读取，请重新复制图片或选择本地文件。');
	}
	if (!['blob:', 'http:', 'https:'].includes(url.protocol) || url.username || url.password) {
		throw new Error('图片地址不受支持，请使用本地文件或 HTTP/HTTPS 图片地址。');
	}
	let response: Response;
	try {
		response = await fetch(source, {
			signal,
			mode: 'cors',
			credentials: 'omit',
		});
	} catch {
		throw new Error('图片无法读取，可能受到跨域或网络限制；可下载图片后选择本地文件。');
	}
	if (!response.ok || response.type === 'opaque' || !response.body) {
		throw new Error('图片响应无法读取，可下载图片后选择本地文件。');
	}
	const declaredSize = Number(response.headers.get('Content-Length'));
	if (declaredSize > imageLimits.inputBytes) {
		await response.body.cancel();
		throw new Error('粘贴图片超过 20 MiB，请选择更小的图片。');
	}
	const reader = response.body.getReader();
	const cancel = () => {
		void reader.cancel().catch(() => {
		});
	};
	signal.addEventListener('abort', cancel, { once: true });
	const chunks: Uint8Array[] = [];
	let size = 0;
	try {
		for (;;) {
			if (signal.aborted) {
				throw new Error('图片读取已取消。');
			}
			let next: ReadableStreamReadResult<Uint8Array>;
			try {
				next = await reader.read();
			} catch {
				throw new Error('图片传输中断，可重试或下载图片后选择本地文件。');
			}
			const { done, value } = next;
			if (done) {
				break;
			}
			size += value.byteLength;
			if (size > imageLimits.inputBytes) {
				await reader.cancel();
				throw new Error('粘贴图片超过 20 MiB，请选择更小的图片。');
			}
			chunks.push(value);
		}
	} finally {
		signal.removeEventListener('abort', cancel);
		reader.releaseLock();
	}
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk, offset);
		offset += chunk.byteLength;
	}
	return imageBlob(bytes);
}

export async function readImageSource(source: string, externalSignal?: AbortSignal): Promise<Blob> {
	if (externalSignal?.aborted) {
		throw new Error('图片读取已取消，当前文档未被修改。');
	}
	const controller = new AbortController();
	let timeout = false;
	const abort = () => {
		controller.abort();
	};
	const cancelled = new Promise<never>((_, reject) => {
		controller.signal.addEventListener(
			'abort',
			() => {
				reject(
					new Error(
						timeout
							? '图片读取超时，可重试或下载图片后选择本地文件。'
							: '图片读取已取消，当前文档未被修改。',
					),
				);
			},
			{ once: true },
		);
	});
	const timer = setTimeout(() => {
		timeout = true;
		abort();
	}, 15000);
	if (externalSignal?.aborted) {
		abort();
	} else {
		externalSignal?.addEventListener('abort', abort, { once: true });
	}
	try {
		return await Promise.race([
			cancelled,
			/^data:/i.test(source)
				? Promise.resolve().then(() => {
						return dataImageBlob(source);
					})
				: readFetchedImage(source, controller.signal),
		]);
	} finally {
		clearTimeout(timer);
		externalSignal?.removeEventListener('abort', abort);
	}
}
