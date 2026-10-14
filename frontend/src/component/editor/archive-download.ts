import type { ArchiveDownload } from '../../request/archive';

export function downloadArchive(archive: ArchiveDownload) {
	const url = URL.createObjectURL(archive.blob);
	const link = document.createElement('a');
	link.href = url;
	link.download = archive.filename;
	document.body.append(link);
	try {
		link.click();
	} finally {
		link.remove();
		setTimeout(() => {
			URL.revokeObjectURL(url);
		}, 1000);
	}
}
export function archiveDownloadMessage(archive: ArchiveDownload) {
	return `已发起点击导出时内容的完整文档包下载：包含 ${archive.images} 个本地图片资源；${archive.externalImages} 个外链仅保留 URL，显示依赖原站。导出没有保存当前修改。`;
}
