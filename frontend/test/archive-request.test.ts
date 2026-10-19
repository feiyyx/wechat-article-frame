import {
	afterEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import {
	exportCurrentDocument,
	exportSavedArticle,
	exportSavedTemplate,
} from '../src/request/archive';
import type { ArchiveInput } from '../../backend/app/lib/archive-document';
import { archiveMaxBytes } from '../../backend/app/lib/archive-policy';
import { fetchMock } from './setup';

const id = '00000000-0000-4000-8000-000000000861';
const input: ArchiveInput = {
	formatVersion: 1,
	type: 'article',
	name: '当前正文',
	title: '',
	author: '',
	summary: '',
	previewDate: null,
	content: '<p>正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
};
function response(
	overrides: Record<string, string> = {},
	chunks = [new Uint8Array([80, 75, 3, 4, 1])],
) {
	let index = 0;
	const cancel = jest.fn(async () => {
	});
	return {
		ok: true,
		json: async () => {
			return {};
		},
		headers: new Map(
			Object.entries({
				'Content-Type': 'application/zip',
				'Content-Length': String(
					chunks.reduce((sum, part) => {
						return sum + part.length;
					}, 0),
				),
				'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('测试文档包.zip')}`,
				'X-Archive-Format-Version': '1',
				'X-Archive-Images': '2',
				'X-Archive-External-Images': '1',
				...overrides,
			}),
		),
		body: {
			getReader: () => {
				return {
					read: async () => {
						return index < chunks.length
							? { value: chunks[index++], done: false }
							: { done: true };
					},
					cancel,
				};
			},
		},
		cancel,
	};
}
function serve(archive?: ReturnType<typeof response>) {
	fetchMock.mockImplementation(async (path) => {
		return path === '/api/csrf-token'
			? {
					ok: true,
					json: async () => {
						return { success: true, data: { token: 'archive-csrf' } };
					},
				}
			: (archive ?? response());
	});
}
afterEach(() => {
	jest.useRealTimers();
});

test('current exports use validated JSON and CSRF, then receive the full bounded binary before download', async () => {
	const archive = response({}, [new Uint8Array([80, 75]), new Uint8Array([3, 4, 0])]);
	serve(archive);
	const result = await exportCurrentDocument(input);
	expect(result).toMatchObject({ filename: '测试文档包.zip', images: 2, externalImages: 1 });
	expect(result.blob.size).toBe(5);
	expect(result.blob.type).toBe('application/zip');
	expect(fetchMock).toHaveBeenLastCalledWith(
		'/api/archives/export',
		expect.objectContaining({
			method: 'POST',
			credentials: 'same-origin',
			cache: 'no-store',
			headers: expect.objectContaining({ 'x-csrf-token': 'archive-csrf' }),
		}),
	);
	expect(JSON.parse(String(fetchMock.mock.calls[1]?.[1]?.body))).toEqual(input);
});
test('saved and explicit deleted exports use a readonly GET without writing current editor content', async () => {
	serve();
	await exportSavedArticle(id, false);
	await exportSavedArticle(id, true);
	expect(fetchMock).toHaveBeenCalledTimes(2);
	expect(fetchMock).toHaveBeenLastCalledWith(
		`/api/articles/${id}/export?deleted=true`,
		expect.objectContaining({ method: 'GET' }),
	);
});
test('invalid versions, private fields and invalid saved IDs are rejected before sending a request', async () => {
	await expect(
		exportCurrentDocument({ ...input, formatVersion: 2 } as unknown as ArchiveInput),
	).rejects.toThrow();
	await expect(
		exportCurrentDocument({ ...input, sourceArticleId: id } as unknown as ArchiveInput),
	).rejects.toThrow();
	await expect(exportSavedArticle('../outside', false)).rejects.toThrow();
	expect(fetchMock).not.toHaveBeenCalled();
});
test.each<Record<string, string>>([
	{ 'Content-Type': 'application/json' },
	{ 'X-Archive-Format-Version': '2' },
	{ 'X-Archive-Images': 'unknown' },
	{ 'Content-Disposition': "attachment; filename*=UTF-8''..%2Fsecret.zip" },
	{ 'Content-Length': '10' },
])('refuses unsupported or incomplete archive responses: %j', async (headers) => {
	serve(response(headers));
	await expect(exportSavedArticle(id, false)).rejects.toThrow('文档包响应');
});
test('preserves the actionable server resource error instead of reporting complete success', async () => {
	fetchMock.mockResolvedValue({
		ok: false,
		json: async () => {
			return {
				success: false,
				error: { code: 'ARCHIVE_INCOMPLETE', message: '缺少本地图片，请仅下载正文 HTML。' },
			};
		},
	});
	await expect(exportSavedArticle(id, false)).rejects.toThrow('缺少本地图片');
});
test('declared excessive size refuses reading and streamed excessive size cancels the response', async () => {
	const declared = response({ 'Content-Length': String(archiveMaxBytes + 1) });
	serve(declared);
	await expect(exportSavedArticle(id, false)).rejects.toThrow('大小不受支持');
	const streamed = response({ 'Content-Length': '' }, [new Uint8Array(archiveMaxBytes + 1)]);
	serve(streamed);
	await expect(exportSavedArticle(id, false)).rejects.toThrow('128 MiB');
	expect(streamed.cancel).toHaveBeenCalled();
});
test('an interrupted response never resolves as a valid archive', async () => {
	const archive = response();
	archive.body.getReader = () => {
		return {
			read: async () => {
				throw new Error('disconnected');
			},
			cancel: archive.cancel,
		};
	};
	serve(archive);
	await expect(exportSavedArticle(id, false)).rejects.toThrow('无法导出');
	expect(archive.cancel).toHaveBeenCalled();
});

test('decoded HTTP compression uses the bounded decoded byte count instead of the compressed Content-Length', async () => {
	serve(response({ 'Content-Encoding': 'gzip', 'Content-Length': '25' }));
	await expect(exportSavedArticle(id, false)).resolves.toMatchObject({
		filename: '测试文档包.zip',
	});
});
test('request timeout aborts without yielding a download result', async () => {
	jest.useFakeTimers();
	fetchMock.mockImplementation(async (_path, options) => {
		return new Promise((_resolve, reject) => {
			options?.signal?.addEventListener(
				'abort',
				() => {
					reject(new Error('aborted'));
				},
				{ once: true },
			);
		});
	});
	const pending = exportSavedArticle(id, false);
	const checked = expect(pending).rejects.toThrow('超时');
	await jest.advanceTimersByTimeAsync(60000);
	await checked;
});

test('template saved export uses its own namespace and validates IDs before requesting bytes', async () => {
	serve(response());
	await exportSavedTemplate(id, true);
	expect(fetchMock).toHaveBeenLastCalledWith(
		`/api/templates/${id}/export?deleted=true`,
		expect.objectContaining({ method: 'GET' }),
	);
	fetchMock.mockClear();
	await expect(exportSavedTemplate('../article', false)).rejects.toThrow('模板 ID');
	expect(fetchMock).not.toHaveBeenCalled();
});
