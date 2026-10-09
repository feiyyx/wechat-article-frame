import { defineStore } from 'pinia';

export const useEditorDraftStore = defineStore('editor-drafts', {
  state: () => ({
    drafts: {
      article: '<h2>开始写下你的文章</h2><p>在这里输入正文，或粘贴带格式的内容。</p>',
      template: '<h2>模板标题</h2><p>在这里准备可复用的文章结构。</p>',
    },
    titles: { article: '', template: '' },
  }),
  actions: {
    update(kind: 'article' | 'template', html: string) {
      this.drafts[kind] = html;
    },
  },
});
