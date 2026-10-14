export const archiveFormatVersion = 1;
export const archiveMaxBytes = 128 * 1024 * 1024;

export function archiveFilename(name: string) {
	return (
		(name || '未命名文档')
			.replace(/[\\/:*?"<>|\p{Cc}]/gu, '_')
			.slice(0, 100)
			.replace(/[\uD800-\uDFFF]/gu, '_')
			.trim() + '-文档包.zip'
	);
}
