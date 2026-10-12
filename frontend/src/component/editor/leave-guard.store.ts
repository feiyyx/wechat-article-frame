import { onBeforeUnmount } from 'vue';
import { useEditorDraftStore } from '../../store/editor.store';

export function useEditorBeforeUnload() {
	const draft = useEditorDraftStore();
	function beforeUnload(event: BeforeUnloadEvent) {
		if (draft.hasUnsavedEditing() || draft.hasUnsavedEditing('template')) {
			event.preventDefault();
			event.returnValue = '';
		}
	}
	window.addEventListener('beforeunload', beforeUnload);
	onBeforeUnmount(() => {
		window.removeEventListener('beforeunload', beforeUnload);
	});
}
