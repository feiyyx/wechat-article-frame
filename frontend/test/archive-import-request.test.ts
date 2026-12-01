import {
	afterEach,
	expect,
	jest,
	test,
} from '@jest/globals';
import { importDocumentPackage } from '../src/request/archive-import';
import { archiveMaxBytes } from '../../backend/app/lib/archive-policy';
import { fetchMock } from './setup';

const file = new File(['zip-content'], '文章包.zip', { type: 'application/zip' });
const document = {
	formatVersion: 1,
	type: 'article',
	id: '00000000-0000-4000-8000-000000000901',
	name: '导入文章',
	title: '',
	summary: '',
	author: '',
	previewDate: null,
	content: '<p>导入正文</p>',
	styleVersion: 1,
	status: 'draft',
	resources: [],
	deletedAt: null,
	createdAt: '2026-10-14T00:00:00.000Z',
	updatedAt: '2026-10-14T00:00:00.000Z',
	revision: 1,
};
function serve(data: unknown = document) {
	fetchMock.mockImplementation(async (path) => {
		return {
			ok: true,
			json: async () => {
				return {
					success: true,
					data: path === '/api/csrf-token' ? { token: 'import-csrf' } : data,
				};
			},
		};
	});
}
afterEach(() => {
	jest.useRealTimers();
});
test('imports binary file bytes with CSRF and validates the newly created article response', async () => {
	serve();
	await expect(importDocumentPackage(file)).resolves.toEqual(document);
	expect(fetchMock).toHaveBeenLastCalledWith(
		'/api/archives/import',
		expect.objectContaining({
			method: 'POST',
			body: file,
			credentials: 'same-origin',
			headers: expect.objectContaining({
				'Content-Type': 'application/octet-stream',
				'x-csrf-token': 'import-csrf',
			}),
		}),
	);
});
test('refuses empty and excessive files without making a network request', async () => {
	await expect(importDocumentPackage(new File([], 'empty.zip'))).rejects.toThrow('128 MiB');
	const large = new File(['small actual bytes'], 'large.zip');
	Object.defineProperty(large, 'size', { value: archiveMaxBytes + 1 });
	await expect(importDocumentPackage(large)).rejects.toThrow('128 MiB');
	expect(fetchMock).not.toHaveBeenCalled();
});
test.each([
	{ ...document, type: 'unknown' },
	{ ...document, revision: 2 },
	{ ...document, deletedAt: '2026-10-14T00:00:00.000Z' },
	{ ...document, sourceArticleId: document.id },
])('never treats an unexpected created-document response as confirmed success', async (data) => {
	serve(data);
	await expect(importDocumentPackage(file)).rejects.toThrow('刷新文章或模板列表核对');
});
test('preserves specific corrupt/version/resource errors from the server', async () => {
	fetchMock.mockResolvedValue({
		ok: false,
		json: async () => {
			return {
				success: false,
				error: {
					code: 'UNSUPPORTED_ARCHIVE_VERSION',
					message: '未知文档包版本，请重新导出 v1。',
				},
			};
		},
	});
	await expect(importDocumentPackage(file)).rejects.toThrow('未知文档包版本');
});
test('a network interruption reports uncertainty so retry does not silently create duplicate articles', async () => {
	fetchMock.mockImplementation(async (path) => {
		if (path === '/api/csrf-token') {
			return {
				ok: true,
				json: async () => {
					return { success: true, data: { token: 'csrf' } };
				},
			};
		}
		throw new Error('connection lost');
	});
	await expect(importDocumentPackage(file)).rejects.toThrow('刷新文章或模板列表核对后再重试');
});

test('a request that never left the browser can be retried without checking the list', async () => {
	fetchMock.mockRejectedValue(new Error('connection lost'));
	await expect(importDocumentPackage(file)).rejects.toThrow('导入请求尚未发送');
});
test('pre-cancelled imports do not upload bytes', async () => {
	const controller = new AbortController();
	controller.abort();
	await expect(importDocumentPackage(file, controller.signal)).rejects.toThrow('已取消或超时');
	expect(fetchMock).not.toHaveBeenCalled();
});
test('a 60-second timeout aborts the upload and explains that the list must be checked before retrying', async () => {
	jest.useFakeTimers();
	fetchMock.mockImplementation(async (path, options) => {
		if (path === '/api/csrf-token') {
			return {
				ok: true,
				json: async () => {
					return { success: true, data: { token: 'csrf' } };
				},
			};
		}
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
	const pending = importDocumentPackage(file);
	const assertion = expect(pending).rejects.toThrow('再次导入会创建另一个副本');
	await jest.advanceTimersByTimeAsync(60000);
	await assertion;
});

test('validates and returns a new template document without converting it to an article', async () => {
	const template = { ...document, type: 'template' };
	serve(template);
	await expect(importDocumentPackage(file)).resolves.toEqual(template);
});
