// Shared typography for the editor and phone article body; C09 can reuse it for output.
export function articleContentStyle(root: string): string {
	return `
    ${root} { font-family: -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif; font-size: 16px; line-height: 1.8; color: #333; overflow-wrap: anywhere; }
    ${root} p { margin: 0 0 1em; }
    ${root} pre { white-space: pre-wrap; }
    ${root} h1, ${root} h2, ${root} h3 { line-height: 1.4; margin: 1em 0 0.6em; }
    ${root} img { max-width: 100% !important; height: auto !important; }
    ${root} blockquote { margin: 1em 0; border-left: 3px solid #d7dce0; padding-left: 14px; color: #666; }
    ${root} a { color: #576b95; }
    ${root} table { max-width: 100%; border-collapse: collapse; }
    ${root} td, ${root} th { border: 1px solid #d7dce0; padding: 6px 10px; }
  `;
}
