  // =========================================================================
  // 4B. Rich Gemini Component Extractors (Timeline, Sequence, Expansion, Citations, Figures, Elicitations)
  // =========================================================================

  const INLINE_CONTEXT_TAGS = new Set([
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'a', 'strong', 'b', 'em', 'i', 'del', 's', 'u',
    'sub', 'sup', 'mark', 'code', 'summary', 'dt', 'time',
  ]);

  const BLOCK_HTML_RE = /<(?:p|div|ul|ol|li|table|thead|tbody|tfoot|tr|figure|blockquote|pre|h[1-6]|section|article|details|hr)\b/i;

  const DATE_HINT_RE = /\b(?:\d{3,4}|jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|q[1-4]|century|bc|bce|ad|ce|present|early|mid|late)\b/i;

  const SIMPLE_PROSE_CONTAINERS = new Set([
    'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'ul', 'ol', 'li', 'blockquote',
    'strong', 'b', 'em', 'i', 'del', 's', 'u', 'sub', 'sup', 'mark', 'code', 'time',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd', 'figcaption',
    'details', 'summary', 'a',
  ]);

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

  function getComputedTypographyFlags(el) {
    try {
      if (typeof getComputedStyle !== 'function') return { isBold: false, isItalic: false, display: '' };
      const st = getComputedStyle(el);
      if (!st) return { isBold: false, isItalic: false, display: '' };
      const fw = st.fontWeight || '';
      const numFw = parseInt(fw, 10);
      const isBold = fw === 'bold' || fw === 'bolder' || (Number.isFinite(numFw) && numFw >= 600);
      const isItalic = st.fontStyle === 'italic' || st.fontStyle === 'oblique';
      return { isBold, isItalic, display: st.display || '' };
    } catch {
      return { isBold: false, isItalic: false, display: '' };
    }
  }

  function isSourceChipElement(el) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName.toLowerCase();
    const cls = typeof el.className === 'string' ? el.className : '';
    const testId = el.getAttribute('data-test-id') || '';
    const aria = el.getAttribute('aria-label') || '';

    if (/\belicitation/i.test(`${tag} ${cls} ${testId}`) || (el.closest && el.closest('elicitations, [class*="elicitation" i]'))) {
      return false;
    }

    if (tag === 'source-footnote' || tag === 'sources-carousel-inline' || tag === 'source-inline-chip' || tag === 'citation-chip' || tag === 'source-chip') {
      return true;
    }
    if (/\b(source-footnote|sources-carousel-inline|source-inline-chip|source-chip|citation-chip|inline-source|footnote-chip|citation-pill)\b/i.test(`${tag} ${cls} ${testId}`)) {
      return true;
    }
    if ((tag === 'button' || el.getAttribute('role') === 'button') && !queryAllDeep(el, 'img').some(isContentImage)) {
      const txt = extractCleanUiText(el);
      if (isToolApprovalLabel(txt)) return false;
      if (/\b(?:source|sources|citation|citations|source-chip|citation-chip|footnote|footnote-chip|citation-pill|view source|open source)\b/i.test(`${cls} ${testId} ${aria}`)) {
        return true;
      }
      if (el.closest && el.closest('source-footnote, sources-carousel-inline, source-inline-chip, sup, .source-inline-chip-container, [class*="source-footnote" i]')) {
        return true;
      }
      if (/^[^\n]{1,48}\s\+\s*\d+$/.test(txt) || /^\[\d{1,3}\]$/.test(txt)) {
        return true;
      }
    }
    return false;
  }

  function renderSourceChipHtml(el) {
    const label = extractCleanUiText(el);
    if (!label || isKnownActionChromeLabel(label)) return '';
    const linkEl = (el.tagName.toLowerCase() === 'a' ? el : queryAllDeep(el, 'a[href]')[0]) || null;
    const rawHref = linkEl ? (linkEl.getAttribute('href') || '') : '';
    const safeHref = /^https?:\/\//i.test(rawHref) ? rawHref : '';
    if (safeHref) {
      return `<a class="source-chip" href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)}</a>`;
    }
    return `<span class="source-chip" tabindex="0" data-tip="Inline citation group from Gemini chat (source URLs were inside a collapsed drawer)">${escapeHtml(label)}</span>`;
  }

  function resolveInlineExpansionDefinition(el, term, ctx) {
    if (ctx && ctx.expansionDefs) {
      if (ctx.expansionDefs.has(el)) return ctx.expansionDefs.get(el) || '';
      const innerBtn = queryAllDeep(el, 'button, [role="button"]')[0];
      if (innerBtn && ctx.expansionDefs.has(innerBtn)) return ctx.expansionDefs.get(innerBtn) || '';
    }

    const candidates = [el];
    if (el.parentElement && /\b(expansion|definition|glossary|inline-term)\b/i.test(`${el.parentElement.tagName} ${el.parentElement.className || ''}`)) {
      candidates.push(el.parentElement);
    }
    const innerBtn = el.tagName.toLowerCase() !== 'button' ? queryAllDeep(el, 'button, [role="button"]')[0] : null;
    if (innerBtn) candidates.push(innerBtn);

    for (const c of candidates) {
      for (const attr of ['data-definition', 'definition', 'data-tooltip', 'mattooltip', 'aria-description']) {
        const val = cleanText(c.getAttribute(attr) || '');
        if (val && val.toLowerCase() !== term.toLowerCase()) return val;
      }
      const aria = cleanText(c.getAttribute('aria-label') || '');
      if (
        aria &&
        aria.toLowerCase() !== term.toLowerCase() &&
        aria.length >= term.length + 6 &&
        !/^(?:show|open|view|expand|toggle|learn more|definition of|define)\b/i.test(aria)
      ) {
        return aria.startsWith(term) ? (aria.slice(term.length).replace(/^[\s:—–-]+/, '').trim() || aria) : aria;
      }
    }

    const defChild = queryAllDeep(
      el,
      '[class*="definition" i], [class*="expansion-body" i], [class*="expansion-content" i], [class*="popover" i], [role="tooltip"]'
    )[0];
    if (defChild) {
      const defTxt = extractCleanUiText(defChild, { allowRootAriaHidden: true });
      if (defTxt && defTxt.toLowerCase() !== term.toLowerCase()) return defTxt;
    }

    return '';
  }

  function isInlineExpansionWrapper(el, ctx) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = el.tagName.toLowerCase();
    if (tag === 'button' || SIMPLE_PROSE_CONTAINERS.has(tag)) return false;
    const cls = typeof el.className === 'string' ? el.className : '';
    const testId = el.getAttribute('data-test-id') || '';
    if (!/\b(expansion|inline-definition|term-definition|definition-chip|glossary-term)\b/i.test(`${tag} ${cls} ${testId}`)) {
      return false;
    }
    if (/\b(thinking|thought|accordion|panel-header)\b/i.test(`${tag} ${cls} ${testId}`)) return false;
    if (!ctx.inlineContext && BLOCK_HTML_RE.test(el.innerHTML || '') && queryAllDeep(el, 'p, ul, ol, table, pre').length > 0) {
      return false;
    }
    const term = extractCleanUiText(el, { stripQuestionMarkBadge: true });
    return Boolean(term && term.length <= 80);
  }

  function renderInlineExpansionHtml(el, ctx) {
    const triggerBtn = el.tagName.toLowerCase() === 'button' ? el : (queryAllDeep(el, 'button, [role="button"]')[0] || el);
    let term = extractCleanUiText(triggerBtn, { stripQuestionMarkBadge: true });
    if (!term || isKnownActionChromeLabel(term)) return '';

    const defText = resolveInlineExpansionDefinition(el, term, ctx);
    if (defText && term.endsWith(defText) && term.length > defText.length) {
      term = term.slice(0, term.length - defText.length).trim();
    }
    term = term.replace(/\s*\?$/, '').trim() || term;

    if (defText) {
      return (
        `<span class="expansion-term" tabindex="0" data-has-def>` +
        `${escapeHtml(term)}<sup class="expansion-mark" aria-hidden="true">?</sup>` +
        `<span class="expansion-def" hidden>${escapeHtml(defText)}</span>` +
        `</span>`
      );
    }
    return `<span class="expansion-term">${escapeHtml(term)}<sup class="expansion-mark" aria-hidden="true">?</sup></span>`;
  }

  function serializeCaptionInlineHtml(captionNode) {
    if (!captionNode) return { html: '', text: '' };
    const text = extractCleanUiText(captionNode, { allowRootAriaHidden: true });
    if (!text) return { html: '', text: '' };

    function walkInline(n) {
      if (!n) return '';
      if (n.nodeType === Node.TEXT_NODE) return escapeHtml(n.nodeValue || '');
      if (n.nodeType !== Node.ELEMENT_NODE) return '';
      const t = n.tagName.toLowerCase();
      if (t === 'script' || t === 'style' || t === 'svg' || t === 'mat-icon' || t === 'gem-icon' || t === 'img') return '';
      const c = typeof n.className === 'string' ? n.className : '';
      if (/\b(cdk-visually-hidden|visually-hidden|sr-only|material-icons|material-symbols|google-symbols)\b/i.test(c)) return '';
      let inner = '';
      const host = (n.shadowRoot && n.shadowRoot.childNodes.length > 0) ? n.shadowRoot : n;
      for (const ch of host.childNodes) inner += walkInline(ch);
      if (t === 'a') {
        const href = n.getAttribute('href') || '';
        if (/^https?:\/\//i.test(href) && inner.trim()) {
          return `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${inner.trim()}</a>`;
        }
      }
      if (t === 'br') return ' ';
      return inner;
    }

    const html = walkInline(captionNode).replace(/\s+/g, ' ').trim();
    return { html: html || escapeHtml(text), text };
  }

  function extractImageCaptionDetails(containerEl) {
    if (!containerEl) return { html: '', text: '' };
    const explicitCap = queryAllDeep(
      containerEl,
      'figcaption, [class*="caption" i], [class*="attribution" i], [class*="credit" i], [data-test-id*="caption" i]'
    ).filter(el => !queryAllDeep(el, 'img').some(isContentImage));

    if (explicitCap.length > 0) {
      const topCaps = filterOutNested(explicitCap);
      const htmlParts = [];
      const textParts = [];
      const seen = new Set();
      for (const capEl of topCaps) {
        const res = serializeCaptionInlineHtml(capEl);
        if (res.text && !seen.has(res.text) && !isKnownActionChromeLabel(res.text)) {
          seen.add(res.text);
          htmlParts.push(res.html);
          textParts.push(res.text);
        }
      }
      if (textParts.length > 0) {
        return { html: htmlParts.join(' '), text: textParts.join(' ') };
      }
    }

    const fallback = serializeCaptionInlineHtml(containerEl);
    if (fallback.text && fallback.text.length <= 260 && !isKnownActionChromeLabel(fallback.text)) {
      return fallback;
    }
    return { html: '', text: '' };
  }

  async function serializeImageElement(imgEl, ctx, captionOverride = null) {
    if (!isContentImage(imgEl)) return '';
    const info = await imageElementToDataUrl(imgEl, ctx.imgCache);
    if (!info.dataUrl) return '';
    if (ctx.seenInlineImgs.has(info.originalSrc)) return '';
    ctx.seenInlineImgs.add(info.originalSrc);
    ctx.embeddedImageCount++;

    const capText = captionOverride?.text ? captionOverride.text.trim() : '';
    const capHtml = captionOverride?.html ? captionOverride.html.trim() : '';
    let alt = (imgEl.getAttribute('alt') || '').trim();

    if (capText || /\bsource\s*:/i.test(capText)) {
      alt = alt.replace(/,\s*AI generated\.?$/i, '').trim();
    }
    if (!alt) alt = capText ? capText.replace(/\s*Source\s*:.*$/i, '').trim() || 'Image' : 'Image';

    const note = info.embedded ? '' : ' (external link: image could not be embedded)';
    let figcaptionInner;
    if (capHtml) {
      figcaptionInner = capHtml + escapeHtml(note);
    } else {
      const dims = imgEl.naturalWidth && imgEl.naturalHeight ? ` · ${imgEl.naturalWidth}×${imgEl.naturalHeight}` : '';
      const fallbackCaption = (alt && alt !== 'Image' ? alt : 'Image') + dims + note;
      figcaptionInner = escapeHtml(fallbackCaption);
    }

    return (
      `<figure class="inline-figure">` +
      `<img src="${escapeHtml(info.dataUrl)}" alt="${escapeHtml(alt)}" loading="lazy" tabindex="0" role="button" aria-label="View full-size image: ${escapeHtml(alt)}" data-lightbox-img data-tip="Open full-size preview">` +
      `<figcaption>${figcaptionInner}</figcaption>` +
      `</figure>`
    );
  }

  async function trySerializeImageFigure(node, ctx) {
    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';
    if (
      tag === 'message-content' ||
      SIMPLE_PROSE_CONTAINERS.has(tag) ||
      /\b(markdown|model-response-text|response-container)\b/i.test(cls)
    ) {
      return null;
    }

    const isExplicitImgContainer =
      tag === 'figure' ||
      tag === 'single-image' ||
      tag === 'inline-image' ||
      tag === 'generated-image' ||
      tag === 'image-viewer' ||
      /\b(image-container|inline-image|single-image|generated-image|figure-container|media-container)\b/i.test(`${tag} ${cls}`);

    if (!isExplicitImgContainer && queryAllDeep(node, 'p, h1, h2, h3, h4, h5, h6, ul, ol, table, pre, code-block, blockquote').length > 0) {
      return null;
    }

    const imgs = queryAllDeep(node, 'img').filter(isContentImage);
    if (imgs.length !== 1) return null;

    const cap = extractImageCaptionDetails(node);
    if (!isExplicitImgContainer && (!cap.text || cap.text.length > 260)) {
      return null;
    }

    return serializeImageElement(imgs[0], ctx, cap.text ? cap : null);
  }
