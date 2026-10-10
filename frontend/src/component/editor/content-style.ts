import { articleBodyStyle, articleElementStyles } from '../../../../backend/app/lib/article-style';

function declarations(styles: Readonly<Record<string, string>>): string {
	return Object.entries(styles)
		.map(([name, value]) => {
			return `${name}: ${value};`;
		})
		.join(' ');
}

export function articleContentStyle(root: string): string {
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
