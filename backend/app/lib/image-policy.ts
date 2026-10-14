import type { ImageResource } from './image-resource';
export type { ImageResource } from './image-resource';

export const imageLimits = {
	inputBytes: 20 * 1024 * 1024,
	outputBytes: 10 * 1024 * 1024,
	pixels: 40_000_000,
	dimension: 16384,
	frames: 200,
	width: 1920,
	quality: 0.82,
};
export function imageUrl(id: string) {
	return `/api/images/${id}`;
}
export function imageIdFromUrl(url: string): string | null {
	const match =
		/^\/api\/images\/([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/.exec(
			url,
		);
	return match?.[1] ?? null;
}
export function imageReferenceError(sources: string[], resources: ImageResource[]): string {
	const ids = new Set<string>();
	for (const source of sources) {
		if (/(?:#|&)wf-image-import=[0-9a-f-]{36}$/i.test(source)) {
			return '粘贴图片仍在读取或尚未接管，请重试图片或移除该图片后保存。';
		}
		const id = imageIdFromUrl(source);
		if (id) {
			ids.add(id);
		} else if (!/^https?:\/\//i.test(source)) {
			return '本地、内嵌或临时图片尚未上传，请等待图片上传成功或移除该图片后重试。';
		}
	}
	if (
		ids.size !== resources.length ||
		resources.some((resource) => {
			return !ids.has(resource.id);
		})
	) {
		return '正文图片与资源清单不一致，请重新打开文档或重试图片上传。';
	}
	return '';
}
