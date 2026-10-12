import { cleanArticleHtml } from './sanitize-html';
import { articleContentStyle } from './content-style';

export function createBodyBackup(name: string, html: string): string {
	const document = new DOMParser().parseFromString(
		'<!doctype html><html><head></head><body></body></html>',
		'text/html',
	);
	const title = document.createElement('title');
	title.textContent = (name || '未命名正文') + '｜正文备份';
	const charset = document.createElement('meta');
	charset.setAttribute('charset', 'UTF-8');
	const style = document.createElement('style');
	style.textContent = articleContentStyle('.article-body');
	document.head.append(charset, title, style);
	const body = document.createElement('section');
	body.className = 'article-body';
	body.innerHTML = cleanArticleHtml(html).html;
	document.body.append(body);
	return '<!doctype html>\n' + document.documentElement.outerHTML;
}
export function downloadBodyBackup(name: string, html: string) {
	const url = URL.createObjectURL(
		new Blob([createBodyBackup(name, html)], { type: 'text/html;charset=utf-8' }),
	);
	const link = document.createElement('a');
	link.href = url;
	link.download =
		(name || '未命名正文').replace(/[\\/:*?"<>|\p{Cc}]/gu, '_').slice(0, 100) +
		'-正文备份.html';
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
