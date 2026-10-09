const inlineElements = new Set(
  'a abbr b bdi bdo br cite code del em i img ins kbd mark q ruby rp rt s samp small span strong sub sup time u var wbr'.split(
    ' ',
  ),
);

function fixHeadingWrappers(root: DocumentFragment): boolean {
  let changed = false;
  for (const heading of root.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
    const wrappers = Array.from(heading.querySelectorAll('section,div')).reverse();
    for (const wrapper of wrappers) {
      // A heading containing lists, tables or paragraphs needs a different
      // structural conversion. Leave those to the existing parser for now.
      if (
        !Array.from(wrapper.querySelectorAll('*')).every((el) => inlineElements.has(el.localName))
      )
        continue;
      const span = document.createElement('span');
      for (const attribute of wrapper.attributes)
        span.setAttribute(attribute.name, attribute.value);
      if (!span.style.display) span.style.display = 'block';
      span.append(...wrapper.childNodes);
      wrapper.replaceWith(span);
      changed = true;
    }
  }
  return changed;
}

function hasOnlyInlineElements(root: ParentNode): boolean {
  return Array.from(root.querySelectorAll('*')).every((el) => inlineElements.has(el.localName));
}

// Chromium may copy an inherited alignment onto every span. An inline span's
// text-align cannot align the paragraph. Promote only a uniform value covering
// the entire block, and keep an explicit block alignment authoritative.
function uniformTextStyle(root: Node, property: string, valid?: RegExp): string {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const alignments: string[] = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.textContent?.trim()) continue;
    let alignment = '';
    for (
      let parent = node.parentElement;
      parent && parent !== root;
      parent = parent.parentElement
    ) {
      const value =
        parent instanceof HTMLElement ? parent.style.getPropertyValue(property).trim() : '';
      if (
        value &&
        !/^(inherit|initial|unset|revert)$/.test(value) &&
        (!valid || valid.test(value))
      ) {
        alignment = value;
        break;
      }
    }
    alignments.push(alignment);
  }
  const alignment = alignments[0] ?? '';
  return alignments.every((value) => value === alignment) ? alignment : '';
}

function uniformTextAlignment(root: Node): string {
  return uniformTextStyle(root, 'text-align', /^(left|right|center|justify|start|end)$/);
}

function matchesWechatTitle(root: DocumentFragment): boolean {
  // The original h1 is absent from Chrome's span-only clipboard payload.
  // This optional profile recognizes the user's WeChat heading design; it is
  // an inference, not recovery of a source tag. Explicit blocks always win.
  return (
    !!root.textContent?.trim() &&
    root.children.length > 0 &&
    Array.from(root.querySelectorAll('*')).every((el) => ['span', 'br'].includes(el.localName)) &&
    uniformTextAlignment(root) === 'center' &&
    uniformTextStyle(root, 'font-size') === '24px' &&
    uniformTextStyle(root, 'letter-spacing') === '2px' &&
    /^(400|normal)$/.test(uniformTextStyle(root, 'font-weight'))
  );
}

function restoreBlockAlignment(root: DocumentFragment): boolean {
  let changed = false;
  for (const block of root.querySelectorAll<HTMLElement>(
    'p,h1,h2,h3,h4,h5,h6,div,section,blockquote,li,td,th',
  )) {
    if (block.style.textAlign || !hasOnlyInlineElements(block)) continue;
    const alignment = uniformTextAlignment(block);
    if (alignment) {
      block.style.textAlign = alignment;
      changed = true;
    }
  }
  return changed;
}

function normalizeHtml(
  html: string,
  stripBackground: boolean,
  standalone: boolean,
  wrapAlignedFragments = false,
  recognizeWechatTitle = false,
): string {
  const template = document.createElement('template');
  template.innerHTML = html;
  const root = template.content;
  let changed = false;
  // Chrome prefixes copied text with charset metadata. It is not article
  // content and must not prevent a span fragment from being recognized.
  for (const metadata of root.querySelectorAll('meta')) {
    metadata.remove();
    changed = true;
  }
  changed = fixHeadingWrappers(root) || changed;
  for (const element of root.querySelectorAll('*')) {
    // data-mce-style is an editor cache, not a second source of formatting.
    // Keeping a stale cache can reintroduce the background removed from style.
    if (element.hasAttribute('data-mce-style')) {
      element.removeAttribute('data-mce-style');
      changed = true;
    }
    if (stripBackground) {
      if (element instanceof HTMLElement) {
        for (const property of Array.from(element.style)) {
          if (property === 'background' || property.startsWith('background-')) {
            element.style.removeProperty(property);
            changed = true;
          }
        }
      }
      for (const attribute of ['bgcolor', 'background']) {
        if (element.hasAttribute(attribute)) {
          element.removeAttribute(attribute);
          changed = true;
        }
      }
    }
  }
  const onlyInline = hasOnlyInlineElements(root);
  if (recognizeWechatTitle && matchesWechatTitle(root)) {
    const heading = document.createElement('h1');
    // Carry the copied typography onto the block too, avoiding UA h1 sizing.
    // Line height and bottom spacing follow the supplied WeChat h1 template.
    heading.style.fontSize = '24px';
    heading.style.fontWeight = '400';
    heading.style.lineHeight = '2em';
    heading.style.textAlign = 'center';
    heading.style.marginBottom = '0px';
    heading.append(...root.childNodes);
    root.append(heading);
    changed = true;
  }
  const needsParagraph =
    standalone ||
    (wrapAlignedFragments &&
      onlyInline &&
      /^(center|right|justify)$/.test(uniformTextAlignment(root)));
  if (
    needsParagraph &&
    root.children.length &&
    root.textContent?.trim() &&
    hasOnlyInlineElements(root)
  ) {
    // A fragment with no source heading must not silently inherit the target
    // heading. It becomes a paragraph; font size is not a heading-level signal.
    const paragraph = document.createElement('p');
    paragraph.append(...root.childNodes);
    root.append(paragraph);
    changed = true;
  }
  changed = restoreBlockAlignment(root) || changed;
  return changed ? template.innerHTML : html;
}

export function normalizeImportedHtml(html: string, { standalone = false } = {}): string {
  return normalizeHtml(html, false, standalone);
}

export function normalizePastedHtml(
  html: string,
  {
    preserveBackground = false,
    standalone = false,
    internal = false,
    recognizeWechatTitle = true,
  } = {},
): string {
  // TinyMCE still sanitizes the normalized HTML using its original schema.
  return normalizeHtml(
    html,
    !preserveBackground && !internal,
    standalone,
    !internal,
    recognizeWechatTitle && !internal,
  );
}
