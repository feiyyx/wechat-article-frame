// Browser-safe defaults shared by editing, preview, clipboard output and saved documents.
export const articleStyleVersion = 1;
export const articleBodyStyle: Readonly<Record<string, string>> = {
	'font-family':
		'-apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif',
	'font-size': '16px',
	'font-weight': '400',
	'font-style': 'normal',
	'line-height': '1.8',
	color: '#333',
	'text-align': 'left',
	'letter-spacing': 'normal',
	'text-indent': '0',
	'white-space': 'normal',
	'overflow-wrap': 'anywhere',
};
export const articleElementStyles: readonly [string, Readonly<Record<string, string>>][] = [
	['p', { margin: '0 0 1em' }],
	['h1,h2,h3,h4,h5,h6', { 'line-height': '1.4', margin: '1em 0 0.6em', 'font-weight': '700' }],
	['h1', { 'font-size': '2em' }],
	['h2', { 'font-size': '1.5em' }],
	['h3', { 'font-size': '1.17em' }],
	['h4', { 'font-size': '1em' }],
	['h5', { 'font-size': '0.83em' }],
	['h6', { 'font-size': '0.67em' }],
	['strong,b', { 'font-weight': '700' }],
	['em,i', { 'font-style': 'italic' }],
	['u', { 'text-decoration': 'underline' }],
	['s,del', { 'text-decoration': 'line-through' }],
	['sub,sup', { 'font-size': '75%', 'line-height': '0' }],
	['sub', { 'vertical-align': 'sub' }],
	['sup', { 'vertical-align': 'super' }],
	['ul,ol', { margin: '1em 0', 'padding-left': '2em', 'list-style-position': 'outside' }],
	['ul', { 'list-style-type': 'disc' }],
	['ol', { 'list-style-type': 'decimal' }],
	[
		'blockquote',
		{
			margin: '1em 0',
			'border-left': '3px solid #d7dce0',
			'padding-left': '14px',
			color: '#666',
		},
	],
	['a', { color: '#576b95', 'text-decoration': 'underline' }],
	['pre', { 'white-space': 'pre-wrap', margin: '1em 0' }],
	['pre,code', { 'font-family': 'monospace' }],
	['hr', { border: '0', 'border-top': '1px solid #d7dce0', margin: '1em 0' }],
	['img', { 'max-width': '100% !important', height: 'auto !important' }],
	['table', { 'max-width': '100%', 'border-collapse': 'collapse' }],
	['caption', { 'text-align': 'center' }],
	['th', { 'font-weight': '700', 'text-align': 'center' }],
	['td,th', { border: '1px solid #d7dce0', padding: '6px 10px' }],
];

export function articleContentStyle(root: string): string {
	function declarations(styles: Readonly<Record<string, string>>) {
		return Object.entries(styles)
			.map(([name, value]) => {
				return `${name}: ${value};`;
			})
			.join(' ');
	}
	return (
		`${root} { ${declarations(articleBodyStyle)} }\n` +
		articleElementStyles
			.map(([selector, styles]) => {
				const scoped = selector
					.split(',')
					.map((tag) => {
						return `${root} ${tag}`;
					})
					.join(',');
				return `${scoped} { ${declarations(styles)} }`;
			})
			.join('\n')
	);
}
