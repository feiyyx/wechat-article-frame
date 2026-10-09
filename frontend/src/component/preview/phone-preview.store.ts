import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { usePreviewSettingsStore } from '../../store/preview.store';
import { sanitizePreviewHtml } from './preview-document';

export interface PreviewContent {
  html: string;
  title: string;
  author: string;
  date: string;
}

export function usePhonePreview(props: PreviewContent) {
  const settings = usePreviewSettingsStore();
  const frame = ref<HTMLIFrameElement>();
  const stage = ref<HTMLElement>();
  const scale = ref(1);
  let observer: ResizeObserver | undefined;
  let fitRequest: number | undefined;
  let disposed = false;

  function fit() {
    if (stage.value?.clientWidth)
      scale.value = Math.min(1, stage.value.clientWidth / (settings.device.width + 20));
  }
  function updateDocument() {
    const doc = frame.value?.contentDocument;
    const body = doc?.querySelector('.article-body');
    if (disposed || !body) return;
    // Only the article body changes; iframe, reading container and scroll offset stay intact.
    const html = sanitizePreviewHtml(props.html);
    if (body.innerHTML !== html) body.innerHTML = html;
    const fields: readonly [string, string][] = [
      ['.article-title', props.title],
      ['.article-author', props.author],
      ['.article-date', props.date],
    ];
    for (const [selector, text] of fields) {
      const element = doc?.querySelector(selector);
      if (element) element.textContent = text;
    }
  }
  function loaded() {
    updateDocument();
    // A readonly preview keeps article links from navigating away from the draft.
    frame.value?.contentDocument?.addEventListener('click', (event) => {
      const target = event.target;
      if (
        target &&
        'closest' in target &&
        typeof target.closest === 'function' &&
        target.closest('a')
      )
        event.preventDefault();
    });
  }
  watch(() => [props.html, props.title, props.author, props.date], updateDocument);
  watch(() => settings.deviceId, fit, { flush: 'post' });
  onMounted(() => {
    fit();
    if (typeof ResizeObserver !== 'undefined' && stage.value) {
      // Apply scale outside the observer delivery; scaling also changes the stage height.
      observer = new ResizeObserver(() => {
        if (fitRequest !== undefined) return;
        fitRequest = requestAnimationFrame(() => {
          fitRequest = undefined;
          fit();
        });
      });
      observer.observe(stage.value);
    }
  });
  onBeforeUnmount(() => {
    disposed = true;
    observer?.disconnect();
    if (fitRequest !== undefined) cancelAnimationFrame(fitRequest);
  });
  function selectDevice(event: Event) {
    if (event.target instanceof HTMLSelectElement) settings.selectDevice(event.target.value);
  }
  return { settings, frame, stage, scale, loaded, selectDevice };
}
