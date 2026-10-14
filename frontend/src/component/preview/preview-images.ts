interface FailedImage {
	notice: HTMLElement;
	button: HTMLButtonElement;
	replace?: HTMLButtonElement;
	source: string;
}

// Parent-installed DOM listeners also work with the script-free, same-origin preview frame.
// These nodes are view-only: neither the body model nor its resource manifest changes.
export function observePreviewImages(
	body: HTMLElement,
	options: { editor?: boolean; replace?: (image: HTMLImageElement) => void } = {},
) {
	const doc = body.ownerDocument;
	const failed = new Map<HTMLImageElement, FailedImage>();
	let disposed = false;
	function imageTarget(event: Event): HTMLImageElement | undefined {
		const target = event.target as Element | null;
		return target?.nodeType === 1 && target.localName === 'img' && body.contains(target)
			? (target as HTMLImageElement)
			: undefined;
	}
	function clear(image: HTMLImageElement) {
		failed.get(image)?.notice.remove();
		failed.delete(image);
		image.removeAttribute('data-wf-image-failed');
	}
	function unavailable(image: HTMLImageElement) {
		if (disposed) {
			return;
		}
		const source = image.getAttribute('src') ?? '';
		const previous = failed.get(image);
		if (previous?.source === source) {
			return;
		}
		if (previous) {
			clear(image);
		}
		const notice = doc.createElement('span');
		notice.className = 'preview-image-failure';
		notice.contentEditable = 'false';
		notice.setAttribute('role', 'status');
		// Clipboard output already excludes TinyMCE's view-only nodes before replacing images.
		notice.setAttribute('data-mce-bogus', 'all');
		const label = doc.createElement('span');
		const alt = image.getAttribute('alt')?.trim();
		const message = `图片加载失败${alt ? `：${alt}` : ''}。${/^https?:\/\//i.test(source) ? '外链图片依赖原站访问能力，可返回编辑器替换本地文件。' : '可返回编辑器检查或替换图片来源。'}`;
		const button = doc.createElement('button');
		button.type = 'button';
		if (options.editor) {
			// TinyMCE wordcount walks all body text, including bogus nodes. CSS renders
			// these attribute labels while accessible names retain the same message.
			notice.setAttribute('aria-label', message);
			notice.setAttribute('data-image-error', message);
			button.setAttribute('aria-label', '重试加载');
			notice.append(button);
		} else {
			label.textContent = message;
			button.textContent = '重试加载';
			notice.append(label, button);
		}
		let replace: HTMLButtonElement | undefined;
		if (options.replace) {
			replace = doc.createElement('button');
			replace.type = 'button';
			replace.setAttribute('aria-label', '替换图片来源');
			if (!options.editor) {
				replace.textContent = '替换图片来源';
			}
			notice.append(replace);
		}
		failed.set(image, {
			notice,
			button,
			replace,
			source,
		});
		image.setAttribute('data-wf-image-failed', 'true');
		image.after(notice);
	}
	function failedLoad(event: Event) {
		const image = imageTarget(event);
		if (image) {
			unavailable(image);
		}
	}
	function loaded(event: Event) {
		const image = imageTarget(event);
		if (image) {
			clear(image);
		}
	}
	function retry(event: MouseEvent) {
		for (const [image, { button, replace }] of failed) {
			if (event.target === replace) {
				event.preventDefault();
				options.replace?.(image);
				return;
			}
			if (event.target === button) {
				event.preventDefault();
				const source = image.getAttribute('src');
				clear(image);
				if (source) {
					image.setAttribute('src', source);
				}
				return;
			}
		}
	}
	function refresh() {
		if (disposed) {
			return;
		}
		for (const [image, { source }] of failed) {
			if (
				!body.contains(image) ||
				(image.getAttribute('src') ?? '') !== source ||
				(image.complete && image.naturalWidth > 0)
			) {
				clear(image);
			}
		}
		for (const image of body.querySelectorAll('img')) {
			if (image.getAttribute('src') && image.complete && image.naturalWidth === 0) {
				unavailable(image);
			}
		}
	}
	body.addEventListener('error', failedLoad, true);
	body.addEventListener('load', loaded, true);
	body.addEventListener('click', retry);
	return {
		refresh,
		release() {
			disposed = true;
			body.removeEventListener('error', failedLoad, true);
			body.removeEventListener('load', loaded, true);
			body.removeEventListener('click', retry);
			for (const image of failed.keys()) {
				clear(image);
			}
		},
	};
}
