import {
	onBeforeUnmount,
	onMounted,
	ref,
	watch,
	type CSSProperties,
} from 'vue';

export function useEditorActionBar(editor: () => HTMLElement | undefined) {
	const anchor = ref<HTMLElement>();
	const bar = ref<HTMLElement>();
	const height = ref(52);
	const visible = ref(false);
	const position = ref<CSSProperties>({});
	let observer: ResizeObserver | undefined;
	let frame: number | undefined;
	let mounted = false;

	function measure() {
		frame = undefined;
		const container = editor();
		if (!container?.isConnected || !bar.value) {
			visible.value = false;
			return;
		}
		const bounds = container.getBoundingClientRect();
		height.value = bar.value.offsetHeight || 52;
		const viewport = window.visualViewport;
		const viewportTop = viewport?.offsetTop ?? 0;
		const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
		// Stop below the editor's status row once the complete footer fits on screen.
		const top = Math.min(viewportBottom - height.value, bounds.bottom);
		visible.value =
			bounds.width > 0 &&
			bounds.height > 0 &&
			bounds.bottom > viewportTop &&
			bounds.top <= top;
		const next = {
			left: `${bounds.left}px`,
			top: `${top}px`,
			width: `${bounds.width}px`,
		};
		if (
			position.value.left !== next.left ||
			position.value.top !== next.top ||
			position.value.width !== next.width
		) {
			position.value = next;
		}
	}
	function schedule() {
		if (mounted && editor() && frame === undefined) {
			frame = requestAnimationFrame(measure);
		}
	}
	function observe() {
		observer?.disconnect();
		if (!mounted) {
			return;
		}
		if (!editor()) {
			visible.value = false;
		}
		if (typeof ResizeObserver !== 'undefined') {
			observer = new ResizeObserver(schedule);
			for (const element of [editor(), bar.value, anchor.value?.parentElement]) {
				if (element) {
					observer.observe(element);
				}
			}
		}
		schedule();
	}
	watch([editor, bar, anchor], observe, { flush: 'post' });
	onMounted(() => {
		mounted = true;
		window.addEventListener('scroll', schedule, { passive: true, capture: true });
		window.addEventListener('resize', schedule, { passive: true });
		window.visualViewport?.addEventListener('scroll', schedule, { passive: true });
		window.visualViewport?.addEventListener('resize', schedule, { passive: true });
		observe();
	});
	onBeforeUnmount(() => {
		mounted = false;
		observer?.disconnect();
		if (frame !== undefined) {
			cancelAnimationFrame(frame);
		}
		window.removeEventListener('scroll', schedule, true);
		window.removeEventListener('resize', schedule);
		window.visualViewport?.removeEventListener('scroll', schedule);
		window.visualViewport?.removeEventListener('resize', schedule);
	});
	return {
		anchor,
		bar,
		height,
		visible,
		position,
	};
}
