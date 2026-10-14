const imports = new WeakMap<object, Set<Promise<unknown>>>();
const replacements = new WeakMap<object, Map<string, string>>();

export function resolveImageImport(context: object, source: string, replacement: string) {
	let values = replacements.get(context);
	if (!values) {
		values = new Map();
		replacements.set(context, values);
	}
	values.set(source, replacement);
}
export function normalizeImageImports(context: object, html: string) {
	const values = replacements.get(context);
	if (!values?.size) {
		return html;
	}
	const body = new DOMParser().parseFromString(html, 'text/html');
	let changed = false;
	for (const image of body.querySelectorAll('img')) {
		const source = image.getAttribute('src') ?? '';
		const replacement = values.get(source);
		if (replacement) {
			image.setAttribute('src', replacement);
			if (image.hasAttribute('data-mce-src')) {
				image.setAttribute('data-mce-src', replacement);
			}
			changed = true;
		}
	}
	return changed ? body.body.innerHTML : html;
}

export function trackImageImport(context: object, operation: Promise<unknown>) {
	let pending = imports.get(context);
	if (!pending) {
		pending = new Set();
		imports.set(context, pending);
	}
	pending.add(operation);
	void operation
		.finally(() => {
			return pending!.delete(operation);
		})
		.catch(() => {
		});
}
export function hasImageImports(context: object) {
	return Boolean(imports.get(context)?.size);
}
export async function waitImageImports(context: object) {
	while (hasImageImports(context)) {
		await Promise.allSettled([...imports.get(context)!]);
	}
}
