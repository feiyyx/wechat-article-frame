import { articleContentStyle } from '../editor/content-style';
import { normalizeImportedHtml } from '../editor/normalize-html';
import { cleanArticleHtml } from '../editor/sanitize-html';

export function sanitizePreviewHtml(html: string): string {
	return cleanArticleHtml(normalizeImportedHtml(html, { standalone: true })).html;
}

// A stable document avoids reloading the iframe and losing its scroll position on every input.
export const previewDocument = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self' data: blob: https: http:; form-action 'none'; base-uri 'none'">
<style>
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 100%; height: 100%; }
  body { display: grid; grid-template-rows: 50px 44px minmax(0, 1fr) 22px; background: white; color: #111; font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif; }
  .phone-status { display: flex; align-items: center; justify-content: space-between; padding: 0 27px; font-size: 14px; font-weight: 600; }
  .phone-signals { display: flex; gap: 6px; align-items: center; }
  .battery { width: 21px; height: 10px; border: 1px solid #444; border-radius: 3px; padding: 1px; position: relative; }
  .battery::before { content: ''; display: block; height: 100%; width: 80%; background: #111; border-radius: 1px; }
  .battery::after { content: ''; position: absolute; width: 2px; height: 4px; top: 2px; right: -4px; background: #444; }
  .wechat-navigation { display: flex; align-items: center; justify-content: space-between; padding: 0 18px; border-bottom: 1px solid #f1f1f1; font-size: 15px; background: #fafafa; }
  .wechat-back { font-size: 25px; font-weight: 300; }
  .reading-scroll { overflow: auto; overflow-x: hidden; padding: 24px 20px 36px; scrollbar-width: thin; }
  .article-title { margin: 0 0 16px; font-size: 22px; font-weight: 600; line-height: 1.4; overflow-wrap: anywhere; }
  .article-meta { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-bottom: 28px; font-size: 13px; color: #8b8b8b; }
  .article-author { color: #576b95; }
  .preview-mark { padding: 2px 5px; border-radius: 3px; background: #f3f3f3; font-size: 11px; }
  .article-body { display: flow-root; min-height: 40px; contain: layout style; overflow: hidden; }
  .article-footer { margin-top: 36px; color: #aaa; font-size: 12px; }
  .phone-home { display: grid; place-items: center; }
  .phone-home::after { content: ''; width: 120px; height: 4px; border-radius: 4px; background: #111; }
  ${articleContentStyle('.article-body')}
  .article-body [data-wf-image-failed] { display: none; }
  .article-body .preview-image-failure { display: block; margin: 12px 0; padding: 12px; border: 1px dashed #bdc9c2; border-radius: 6px; background: #f7f9f7; color: #58645c; font-size: 13px; line-height: 1.7; overflow-wrap: anywhere; }
  .preview-image-failure button { display: block; margin-top: 8px; padding: 4px 10px; border: 1px solid #aebeb3; border-radius: 4px; background: white; color: #176b50; font: inherit; cursor: pointer; }
  .preview-image-failure button:focus-visible { outline: 2px solid #176b50; outline-offset: 2px; }
</style></head><body>
<div class="phone-status" aria-hidden="true"><span>9:41</span><span class="phone-signals"><span>▮▮▮</span><span>⌁</span><span class="battery"></span></span></div>
<div class="wechat-navigation" aria-hidden="true"><span class="wechat-back">‹</span><span>公众号</span><span>•••</span></div>
<main class="reading-scroll" aria-label="文章阅读区域" tabindex="0">
  <h1 class="article-title"></h1>
  <div class="article-meta"><span class="preview-mark">预览示意</span><span class="article-author"></span><time class="article-date"></time></div>
  <div class="article-body"></div><p class="article-footer">以上为当前草稿的阅读效果</p>
</main><div class="phone-home" aria-hidden="true"></div>
</body></html>`;
