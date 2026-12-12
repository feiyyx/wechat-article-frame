export const recentEditKey = 'wechat-article-frame:recent-edit';
export function rememberEdit(kind: 'draft' | 'article', id: string) {
	try {
		window.localStorage.setItem(recentEditKey, `${kind}:${id}`);
	} catch {
		/* The editor also works with browser storage disabled. */
	}
}
export function recentEdit() {
	try {
		const match =
			/^(draft|article):([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.exec(
				window.localStorage.getItem(recentEditKey) ?? '',
			);
		if (match) {
			const draft = match[1] === 'draft';
			return {
				draft,
				id: match[2]!,
				to: {
					path: '/editor',
					query: { kind: 'article', [draft ? 'draftId' : 'id']: match[2]! },
				},
			};
		}
	} catch {
		/* Keep the list and new-document actions available. */
	}
	return null;
}
