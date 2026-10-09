export const sampleImage =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+j1ioAAAAASUVORK5CYII=';
export const editorSamples = [
  {
    key: 'basic',
    label: '标题、列表、引用与链接',
    html: '<h2>文章标题</h2><p>这是一段可继续编辑的中文正文，包含<strong>重点文字</strong>。</p><ul><li>第一个要点</li><li>第二个要点</li></ul><blockquote><p>一段引用文字。</p></blockquote><p><a href="https://example.com/article">阅读来源</a></p>',
  },
  {
    key: 'styles',
    label: '混合内联样式',
    html: '<h2>排版样例</h2><p style="text-align:center;line-height:1.8;"><span style="color:#176b50;font-size:20px;"><strong>居中、加粗、绿色文字</strong></span></p><p><em>斜体</em>与<span style="background-color:#fff0c2;">高亮内容</span>可以继续编辑。</p>',
  },
  {
    key: 'wechat-heading',
    label: '公众号嵌套标题与样式',
    html: '<h1 style="line-height:2em;text-align:center;margin-bottom:0"><section><span><span style="font-size:24px;letter-spacing:2px;color:rgb(255,127,170)">一段值得停下来读的引言</span></span></section></h1>',
  },
  {
    key: 'image',
    label: '内嵌图片',
    html: `<h2>图片样例</h2><p>下方为内嵌图片，不依赖外部地址。</p><p><img src="${sampleImage}" width="120" height="80" alt="内嵌图片样例"></p>`,
  },
  {
    key: 'layout',
    label: '复杂布局与表格',
    html: '<div style="display:flex;gap:24px;"><section style="width:50%;"><h2>左栏标题</h2><p>左栏内容需要保留。</p></section><section style="width:50%;"><h2>右栏标题</h2><p>右栏内容需要保留。</p></section></div><table><tbody><tr><td>列一</td><td>列二</td></tr><tr><td>内容一</td><td>内容二</td></tr></tbody></table>',
  },
  {
    key: 'unsafe',
    label: '脚本、事件与危险链接',
    html: `<p>这段正文必须保留。</p><script>window.__editorXss=1</script><p onclick="window.__editorXss=1">带事件的文字</p><a href="javascript:window.__editorXss=1">危险链接文字</a><img src="${sampleImage}" onload="window.__editorXss=1" alt="安全检查图片">`,
  },
] as const;
