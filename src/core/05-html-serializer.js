  // =========================================================================
  // 5. Safe Semantic HTML Serializer (from live Gemini DOM)
  // =========================================================================

  function extractCodeBlockHtml(el) {
    const codeEl = el.querySelector('pre code, code') || el.querySelector('pre');
    if (!codeEl) return '';

    let lang = '';
    const langMatch = (codeEl.className || '').match(/language-([a-z0-9_+#.-]+)/i);
    if (langMatch) {
      lang = langMatch[1];
    } else {
      const header = el.querySelector('.code-block-decoration span, .code-block-header span, [class*="language"]');
      if (header) {
        const txt = header.textContent.trim().toLowerCase();
        if (txt && txt !== 'copy code' && txt.length < 24) lang = txt;
      }
    }

    const code = (codeEl.textContent || '').replace(/\r\n/g, '\n').replace(/\n$/, '');
    const displayLang = lang || 'text';
    return (
      `<div class="code-card">` +
      `<div class="code-card-head">` +
      `<span class="code-lang">${escapeHtml(displayLang)}</span>` +
      `<button type="button" class="copy-code-btn" data-copy-code data-tip="Copy code block to clipboard">Copy</button>` +
      `</div>` +
      `<pre><code class="language-${escapeHtml(displayLang)}">${escapeHtml(code)}</code></pre>` +
      `</div>`
    );
  }

  function extractMathHtml(el) {
    const mathEl = el.querySelector('math');
    if (mathEl) {
      const clone = mathEl.cloneNode(true);
      return `<span class="math-expr">${clone.outerHTML}</span>`;
    }
    const annotation = el.querySelector('annotation[encoding="application/x-tex"]');
    if (annotation && annotation.textContent) {
      return `<code class="math-fallback">${escapeHtml(annotation.textContent.trim())}</code>`;
    }
    return escapeHtml(el.textContent || '');
  }

  function extractCanvasChipTitle(node) {
    const titleEl = queryAllDeep(
      node,
      '[class*="title"], [data-test-id*="title"], h1, h2, h3, .chip-title'
    ).find(el => {
      const t = (el.innerText || el.textContent || '').trim();
      return t.length > 0 && t.length < 140;
    });
    const raw = titleEl
      ? cleanText(titleEl.innerText || titleEl.textContent || '').replace(/\s+/g, ' ')
      : (cleanText(node.innerText || node.textContent || '')
          .split('\n')
          .map(l => l.trim())
          .filter(l => l && !/^(Open|Download|Copy|Share)$/i.test(l))[0] || 'Canvas Artifact');

    return raw.replace(/\s+(Download|Open|Copy)$/i, '').trim().slice(0, 120);
  }

  async function serializeImageElement(imgEl, ctx) {
    if (!isContentImage(imgEl)) return '';
    const info = await imageElementToDataUrl(imgEl, ctx.imgCache);
    if (!info.dataUrl) return '';
    if (ctx.seenInlineImgs.has(info.originalSrc)) return '';
    ctx.seenInlineImgs.add(info.originalSrc);
    ctx.embeddedImageCount++;
    const alt = imgEl.getAttribute('alt') || 'Image';
    const dims = imgEl.naturalWidth && imgEl.naturalHeight ? ` · ${imgEl.naturalWidth}×${imgEl.naturalHeight}` : '';
    const note = info.embedded ? '' : ' (external link: image could not be embedded)';
    const caption = (alt && alt !== 'Image' ? alt : 'Image') + dims + note;
    return (
      `<figure class="inline-figure">` +
      `<img src="${escapeHtml(info.dataUrl)}" alt="${escapeHtml(alt)}" loading="lazy" tabindex="0" role="button" aria-label="View full-size image: ${escapeHtml(alt)}" data-lightbox-img data-tip="Open full-size preview">` +
      `<figcaption>${escapeHtml(caption)}</figcaption>` +
      `</figure>`
    );
  }

  async function serializeNodeToHtml(node, ctx) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.nodeValue || '');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';

    if (tag === 'button') {
      const imgs = queryAllDeep(node, 'img').filter(isContentImage);
      if (imgs.length > 0) {
        let out = '';
        for (const img of imgs) out += await serializeImageElement(img, ctx);
        return out;
      }
      return '';
    }

    if (isIgnoredChrome(node, { allowThoughts: ctx.allowThoughts })) return '';

    if (
      tag === 'immersive-entry-chip' ||
      tag === 'canvas-entry-chip' ||
      /\b(immersive-entry-chip|canvas-chip|artifact-chip)\b/i.test(cls)
    ) {
      const label = extractCanvasChipTitle(node);
      if (!label) return '';
      return (
        `<div class="canvas-chip">` +
        `<span class="canvas-chip-badge">Canvas</span>` +
        `<span class="canvas-chip-title">${escapeHtml(label)}</span>` +
        `</div>`
      );
    }

    if (tag === 'code-block' || (tag === 'pre' && !node.closest('code-block'))) {
      return extractCodeBlockHtml(node);
    }

    if (cls.includes('katex') && !node.closest('.katex-mathml')) {
      if (node.classList.contains('katex-display')) return `<div class="math-block">${extractMathHtml(node)}</div>`;
      if (node.classList.contains('katex')) return extractMathHtml(node);
    }

    if (tag === 'img') return serializeImageElement(node, ctx);

    if (tag === 'table') {
      const inner = await serializeChildrenToHtml(node, ctx);
      return `<div class="table-wrap"><table>${inner}</table></div>`;
    }

    if (tag === 'br') return '<br>';
    if (tag === 'hr') return '<hr>';

    const inner = await serializeChildrenToHtml(node, ctx);

    const simpleTags = new Set([
      'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'ul', 'ol', 'li', 'blockquote',
      'strong', 'b', 'em', 'i', 'del', 's', 'u', 'sub', 'sup', 'mark', 'code',
      'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd',
    ]);

    if (simpleTags.has(tag)) {
      if (tag === 'p' && !inner.trim()) return '';
      return `<${tag}>${inner}</${tag}>`;
    }

    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      const safeHref = /^(https?:|mailto:|#)/i.test(href) ? href : '';
      if (!safeHref) return inner;
      const label = inner.trim() || escapeHtml(safeHref);
      return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }

    return inner;
  }

  async function serializeChildrenToHtml(el, ctx) {
    let out = '';
    for (const child of el.childNodes) out += await serializeNodeToHtml(child, ctx);
    return out;
  }
