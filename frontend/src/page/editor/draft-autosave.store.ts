import {
	computed,
	ref,
	watch,
	onBeforeUnmount,
} from 'vue';

export function useDraftAutosave(options: {
	identity: () => string;
	updatedAt: () => string | undefined;
	check: () => Promise<void>;
	checkOnReturn: boolean;
}) {
	const now = ref(Date.now());
	const visible = ref(document.visibilityState !== 'hidden');
	let timer: ReturnType<typeof setTimeout> | undefined;
	let clock: ReturnType<typeof setInterval> | undefined;
	let returning = options.checkOnReturn;
	let disposed = false;
	const elapsed = computed(() => {
		return (
			Math.max(0, Math.floor((now.value - Date.parse(options.updatedAt() ?? '')) / 1000)) || 0
		);
	});
	function schedule() {
		clearTimeout(timer);
		if (disposed || !visible.value || !options.identity()) {
			return;
		}
		timer = setTimeout(() => {
			void options.check();
			schedule();
		}, 30000);
	}
	watch(
		() => {
			return visible.value ? options.identity() : '';
		},
		(identity) => {
			schedule();
			if (identity && returning) {
				returning = false;
				void options.check();
			}
		},
		{ immediate: true },
	);
	watch(
		() => {
			return visible.value && options.updatedAt();
		},
		() => {
			clearInterval(clock);
			now.value = Date.now();
			if (visible.value && options.updatedAt()) {
				clock = setInterval(() => {
					now.value = Date.now();
				}, 1000);
			}
		},
		{ immediate: true },
	);
	function visibilityChanged() {
		const foreground = document.visibilityState !== 'hidden';
		if (foreground === visible.value) {
			return;
		}
		visible.value = foreground;
		now.value = Date.now();
		if (foreground) {
			void options.check();
		}
	}
	document.addEventListener('visibilitychange', visibilityChanged);
	onBeforeUnmount(() => {
		disposed = true;
		clearTimeout(timer);
		clearInterval(clock);
		document.removeEventListener('visibilitychange', visibilityChanged);
	});
	return { elapsed };
}
