  // =========================================================================
  // 5. Safe Semantic HTML Serializer (from live Gemini DOM)
  // =========================================================================

  function unwrapSingleElementChain(root, maxDepth = 3) {
    let cur = root;
    for (let d = 0; d < maxDepth; d++) {
      const meaningful = Array.from(cur.children || []).filter(ch => {
        const t = ch.tagName.toLowerCase();
        return t !== 'script' && t !== 'style' && t !== 'template' && t !== 'mat-ripple';
      });
      const directText = Array.from(cur.childNodes || [])
        .filter(n => n.nodeType === Node.TEXT_NODE)
        .map(n => (n.nodeValue || '').trim())
        .join('');
      if (meaningful.length === 1 && !directText) {
        const onlyTag = meaningful[0].tagName.toLowerCase();
        if (onlyTag !== 'p' && onlyTag !== 'table' && onlyTag !== 'pre' && onlyTag !== 'code-block') {
          cur = meaningful[0];
          continue;
        }
      }
      break;
    }
    return cur;
  }

  function isBodyBlockCandidate(el) {
    const t = el.tagName.toLowerCase();
    const c = typeof el.className === 'string' ? el.className : '';
    if (['p', 'ul', 'ol', 'table', 'pre', 'code-block', 'blockquote', 'figure', 'img'].includes(t)) return true;
    if (/\b(markdown|timeline-body|event-body|step-body|item-body|description)\b/i.test(`${t} ${c}`)) return true;
    return queryAllDeep(el, 'p, ul, ol, table, pre, code-block, blockquote, img').length > 0;
  }

  function parseStructuredTrackItem(itemEl) {
    const children = Array.from(itemEl.children || []).filter(ch => {
      const t = ch.tagName.toLowerCase();
      return t !== 'script' && t !== 'style' && t !== 'template';
    });
    if (!children.length) return null;

    let hasRailMarker = false;
    let markerNum = '';
    let contentKids = children;

    const firstTxt = extractCleanUiText(children[0]);
    const firstHasImg = queryAllDeep(children[0], 'img').some(isContentImage);
    if (children.length >= 2 && !firstHasImg && (!firstTxt || /^\d{1,2}$/.test(firstTxt) || /^[•○●◦▪▸]$/.test(firstTxt))) {
      hasRailMarker = true;
      if (/^\d{1,2}$/.test(firstTxt)) markerNum = firstTxt;
      contentKids = children.slice(1);
    }

    if (contentKids.length === 1 && !['p', 'ul', 'ol', 'table', 'pre', 'code-block'].includes(contentKids[0].tagName.toLowerCase())) {
      const unwrapped = unwrapSingleElementChain(contentKids[0], 2);
      const innerKids = Array.from(unwrapped.children || []).filter(ch => !['script', 'style', 'template'].includes(ch.tagName.toLowerCase()));
      if (innerKids.length >= 2) contentKids = innerKids;
    }

    let bodyStartIdx = contentKids.findIndex(isBodyBlockCandidate);
    if (bodyStartIdx === 0 && contentKids.length >= 2) {
      return null;
    }
    if (bodyStartIdx < 0) {
      if (contentKids.length >= 3) bodyStartIdx = 2;
      else if (contentKids.length === 2) bodyStartIdx = 1;
      else return null;
    }

    let headerKids = contentKids.slice(0, bodyStartIdx);
    const bodyNodes = contentKids.slice(bodyStartIdx);

    if (headerKids.length === 1 && headerKids[0].children && headerKids[0].children.length >= 2) {
      const subHeaders = Array.from(headerKids[0].children).filter(ch => !isBodyBlockCandidate(ch));
      if (subHeaders.length >= 2) headerKids = subHeaders;
    }

    if (!headerKids.length) return null;
    const titleEl = headerKids[0];
    const subEl = headerKids.length >= 2 ? headerKids[1] : null;

    const title = extractCleanUiText(titleEl);
    const subtitle = subEl ? extractCleanUiText(subEl) : '';
    if (!title || title.length > 180) return null;
    if (subtitle.length > 120) return null;

    const subCls = subEl ? `${subEl.tagName.toLowerCase()} ${typeof subEl.className === 'string' ? subEl.className : ''}` : '';
    const subTypo = subEl ? getComputedTypographyFlags(subEl) : { isItalic: false };
    const hasTimeSignal = Boolean(
      subEl && (
        subEl.tagName.toLowerCase() === 'time' ||
        /\b(time|date|period|year|era|timestamp|subtitle)\b/i.test(subCls) ||
        subTypo.isItalic ||
        DATE_HINT_RE.test(subtitle)
      )
    );

    const extraHeaderNodes = headerKids.slice(2);
    return {
      hasRailMarker,
      markerNum,
      title,
      subtitle,
      hasTimeSignal,
      bodyNodes: [...extraHeaderNodes, ...bodyNodes],
    };
  }

  async function trySerializeTimelineOrSequence(node, ctx) {
    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';
    if (tag === 'message-content' || SIMPLE_PROSE_CONTAINERS.has(tag) || /\b(markdown|model-response-text)\b/i.test(cls)) {
      return null;
    }

    const listEl = unwrapSingleElementChain(node, 3);
    const listTag = listEl.tagName.toLowerCase();
    const listCls = typeof listEl.className === 'string' ? listEl.className : '';
    const combinedMeta = `${tag} ${cls} ${listTag} ${listCls}`;

    const isExplicitTimeline = /\btimeline\b/i.test(combinedMeta) || tag.includes('timeline') || listTag.includes('timeline');
    const isExplicitSequence = /\b(sequence|stepper|step-list)\b/i.test(combinedMeta) || tag.includes('sequence') || listTag.includes('sequence');

    if (SIMPLE_PROSE_CONTAINERS.has(listTag)) return null;

    const rawKids = Array.from(listEl.children || []).filter(ch => {
      const t = ch.tagName.toLowerCase();
      if (t === 'script' || t === 'style' || t === 'template') return false;
      const txt = extractCleanUiText(ch);
      const hasImg = queryAllDeep(ch, 'img').some(isContentImage);
      return Boolean(txt || hasImg);
    });

    const minItems = (isExplicitTimeline || isExplicitSequence) ? 1 : 2;
    if (rawKids.length < minItems) return null;

    const parsed = [];
    for (const kid of rawKids) {
      const item = parseStructuredTrackItem(kid);
      if (!item) return null;
      parsed.push(item);
    }

    const numberedCount = parsed.filter((p, idx) => p.markerNum === String(idx + 1)).length;
    const isSequence = isExplicitSequence || (!isExplicitTimeline && parsed.length >= 2 && numberedCount === parsed.length);

    const withSubCount = parsed.filter(p => Boolean(p.subtitle)).length;
    const timeSignalCount = parsed.filter(p => p.hasTimeSignal).length;
    const railCount = parsed.filter(p => p.hasRailMarker).length;

    const isTimeline = !isSequence && (
      isExplicitTimeline ||
      (
        parsed.length >= 2 &&
        withSubCount === parsed.length &&
        timeSignalCount >= Math.ceil(parsed.length * 0.5) &&
        (railCount === parsed.length || timeSignalCount === parsed.length)
      )
    );

    if (!isTimeline && !isSequence) return null;

    if (isSequence) {
      const itemsHtml = [];
      for (let i = 0; i < parsed.length; i++) {
        const it = parsed[i];
        let bodyHtml = '';
        for (const bn of it.bodyNodes) bodyHtml += await serializeNodeToHtml(bn, ctx);
        bodyHtml = bodyHtml.trim();
        const wrappedBody = bodyHtml && !BLOCK_HTML_RE.test(bodyHtml) ? `<p>${bodyHtml}</p>` : bodyHtml;
        itemsHtml.push(
          `<li class="lmdx-sequence-item">\n` +
          `<div class="lmdx-sequence-rail" aria-hidden="true"><span class="lmdx-sequence-num">${escapeHtml(it.markerNum || String(i + 1))}</span></div>\n` +
          `<div class="lmdx-sequence-content">\n` +
          `<div class="lmdx-sequence-title">${escapeHtml(it.title)}</div>\n` +
          (it.subtitle ? `<div class="lmdx-sequence-sub">${escapeHtml(it.subtitle)}</div>\n` : '') +
          (wrappedBody ? `<div class="lmdx-sequence-body">${wrappedBody}</div>\n` : '') +
          `</div>\n` +
          `</li>`
        );
      }
      return `<ol class="lmdx-sequence">\n${itemsHtml.join('\n')}\n</ol>\n`;
    }

    const eventsHtml = [];
    for (const it of parsed) {
      let bodyHtml = '';
      for (const bn of it.bodyNodes) bodyHtml += await serializeNodeToHtml(bn, ctx);
      bodyHtml = bodyHtml.trim();
      const wrappedBody = bodyHtml && !BLOCK_HTML_RE.test(bodyHtml) ? `<p>${bodyHtml}</p>` : bodyHtml;
      eventsHtml.push(
        `<div class="lmdx-timeline-item" role="listitem">\n` +
        `<div class="lmdx-timeline-rail" aria-hidden="true"><span class="lmdx-timeline-dot"></span></div>\n` +
        `<div class="lmdx-timeline-content">\n` +
        `<div class="lmdx-timeline-title">${escapeHtml(it.title)}</div>\n` +
        (it.subtitle ? `<div class="lmdx-timeline-time">${escapeHtml(it.subtitle)}</div>\n` : '') +
        (wrappedBody ? `<div class="lmdx-timeline-body">${wrappedBody}</div>\n` : '') +
        `</div>\n` +
        `</div>`
      );
    }
    return `<div class="lmdx-timeline" role="list">\n${eventsHtml.join('\n')}\n</div>\n`;
  }

  function isElicitationCardButton(btn) {
    if (!btn || btn.nodeType !== Node.ELEMENT_NODE) return false;
    const tag = btn.tagName.toLowerCase();
    if (tag !== 'button' && btn.getAttribute('role') !== 'button') return false;
    if (
      btn.closest &&
      btn.closest(
        'code-block, pre, .code-block-decoration, response-actions, message-actions, tts-control, thumb-up-button, thumb-down-button, copy-button, share-button, source-footnote, sources-carousel-inline, model-thoughts, spark-thinking-steps'
      )
    ) {
      return false;
    }
    if (isSourceChipElement(btn)) return false;
    if (queryAllDeep(btn, 'img').some(isContentImage)) return false;

    const label = extractCleanUiText(btn);
    if (!label || label.length < 3 || label.length > 200) return false;
    if (isKnownActionChromeLabel(label) || isToolApprovalLabel(label)) return false;
    return true;
  }

  function renderElicitationsBlockHtml(headingText, cardLabels) {
    const cardsHtml = cardLabels
      .map(
        lbl =>
          `<button type="button" class="lmdx-elicitation-card" data-copy-prompt data-tip="Copy follow-up prompt to clipboard">\n` +
          `<span class="lmdx-elicitation-text">${escapeHtml(lbl)}</span>\n` +
          `<span class="lmdx-elicitation-arrow" aria-hidden="true">Copy prompt ↳</span>\n` +
          `</button>`
      )
      .join('\n');

    return (
      `<div class="lmdx-elicitations">\n` +
      (headingText ? `<div class="lmdx-elicitations-heading">${escapeHtml(headingText)}</div>\n` : '') +
      `<div class="lmdx-elicitations-grid">\n${cardsHtml}\n</div>\n` +
      `</div>\n`
    );
  }

  function trySerializeElicitations(node) {
    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';
    const testId = node.getAttribute('data-test-id') || '';
    if (
      tag === 'message-content' ||
      SIMPLE_PROSE_CONTAINERS.has(tag) ||
      /\b(markdown|model-response-text|response-container)\b/i.test(cls)
    ) {
      return null;
    }

    const meta = `${tag} ${cls} ${testId}`;
    const isExplicitElicitation =
      /\b(elicitation|elicitations|follow-up|followup|suggested-prompt|suggested-question|related-question)\b/i.test(meta) ||
      Boolean(node.querySelector && node.querySelector('elicitations, [class*="elicitation" i]'));

    if (!isExplicitElicitation) {
      if (queryAllDeep(node, 'p, ul, ol, table, pre, code-block, blockquote, figure, img, h1, h2, h3').length > 0) {
        return null;
      }
    } else if (queryAllDeep(node, 'table, pre, code-block, ul, ol').length > 0) {
      return null;
    }

    const allBtns = filterOutNested(queryAllDeep(node, 'button, [role="button"]'));
    if (allBtns.filter(b => isToolApprovalLabel(extractCleanUiText(b))).length >= 2) {
      return null;
    }
    const rawBtns = allBtns.filter(isElicitationCardButton);
    if (!rawBtns.length || rawBtns.length > 6) return null;

    const btnLabels = [];
    const seenLabels = new Set();
    for (const b of rawBtns) {
      const lbl = extractCleanUiText(b);
      if (lbl && !seenLabels.has(lbl)) {
        seenLabels.add(lbl);
        btnLabels.push(lbl);
      }
    }
    if (!btnLabels.length) return null;

    const clone = node.cloneNode(true);
    for (const b of clone.querySelectorAll('button, [role="button"]')) b.remove();
    const nonBtnText = extractCleanUiText(clone);

    if (btnLabels.length === 1) {
      const isAffirmativeCta = /^(?:yes(?:,\s*please)?|sure|let's do it|show me|continue)$/i.test(btnLabels[0]);
      if (isAffirmativeCta && nonBtnText && nonBtnText.length >= 8 && nonBtnText.length <= 220) {
        return renderElicitationsBlockHtml('', [nonBtnText]);
      }
      if (!isExplicitElicitation) return null;
      if (nonBtnText.length > 200) return null;
      return renderElicitationsBlockHtml(nonBtnText, btnLabels);
    }

    if (nonBtnText.length > 220) return null;
    return renderElicitationsBlockHtml(nonBtnText, btnLabels);
  }

  function isBlockLikeElement(node, tag) {
    if (['div', 'section', 'article', 'header', 'footer', 'aside', 'nav', 'main'].includes(tag)) return true;
    if (tag.includes('-')) return true;
    const { display } = getComputedTypographyFlags(node);
    return /^(?:block|flex|grid|list-item|table|table-row|flow-root)$/i.test(display);
  }

  async function serializeNodeToHtml(node, ctx) {
    if (!node) return '';
    if (node.nodeType === Node.TEXT_NODE) return escapeHtml(node.nodeValue || '');
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    const tag = node.tagName.toLowerCase();
    const cls = typeof node.className === 'string' ? node.className : '';

    if (tag === 'slot' && typeof node.assignedNodes === 'function') {
      const assigned = node.assignedNodes({ flatten: true });
      if (assigned && assigned.length > 0) {
        let slotOut = '';
        for (const an of assigned) slotOut += await serializeNodeToHtml(an, ctx);
        return slotOut;
      }
    }

    if (tag === 'input') {
      if ((node.getAttribute('type') || '').toLowerCase() === 'checkbox') {
        const checked = Boolean(node.checked || node.getAttribute('aria-checked') === 'true' || node.hasAttribute('checked'));
        return `<span class="prose-checkbox${checked ? ' is-checked' : ''}" role="img" aria-label="${checked ? 'Checked' : 'Unchecked'}">${checked ? '☑' : '☐'}</span> `;
      }
      return '';
    }

    if (tag === 'button' || node.getAttribute('role') === 'button') {
      if (isToolApprovalLabel(extractCleanUiText(node))) return '';
    }

    if (tag === 'button') {
      const imgs = queryAllDeep(node, 'img').filter(isContentImage);
      if (imgs.length > 0) {
        const cap = extractImageCaptionDetails(node);
        let out = '';
        for (const img of imgs) out += await serializeImageElement(img, ctx, cap.text ? cap : null);
        return out;
      }
      if (isSourceChipElement(node)) {
        return renderSourceChipHtml(node);
      }
      if (ctx.inlineContext && !isKnownActionChromeLabel(extractCleanUiText(node))) {
        return renderInlineExpansionHtml(node, ctx);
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

    if (isSourceChipElement(node)) {
      return renderSourceChipHtml(node);
    }

    if (isInlineExpansionWrapper(node, ctx)) {
      return renderInlineExpansionHtml(node, ctx);
    }

    if (!ctx.inlineContext) {
      const imgFigureHtml = await trySerializeImageFigure(node, ctx);
      if (imgFigureHtml !== null) return imgFigureHtml;
    }

    if (tag === 'img') return serializeImageElement(node, ctx);

    if (tag === 'table') {
      const inner = await serializeChildrenToHtml(node, ctx);
      return `<div class="table-wrap"><table>${inner}</table></div>`;
    }

    if (!ctx.inlineContext) {
      const trackHtml = await trySerializeTimelineOrSequence(node, ctx);
      if (trackHtml !== null) return trackHtml;

      const elicitHtml = trySerializeElicitations(node);
      if (elicitHtml !== null) return elicitHtml;
    }

    if (tag === 'br') return '<br>';
    if (tag === 'hr') return '<hr>';

    if (tag === 'details') {
      const inner = await serializeChildrenToHtml(node, ctx);
      return inner.trim() ? `<details class="prose-details" open>${inner}</details>` : '';
    }
    if (tag === 'summary') {
      const inner = await serializeChildrenToHtml(node, { ...ctx, inlineContext: true });
      return `<summary>${inner}</summary>`;
    }

    let checkboxPrefix = '';
    if (node.getAttribute('role') === 'checkbox') {
      const checked = node.getAttribute('aria-checked') === 'true';
      checkboxPrefix = `<span class="prose-checkbox${checked ? ' is-checked' : ''}" role="img" aria-label="${checked ? 'Checked' : 'Unchecked'}">${checked ? '☑' : '☐'}</span> `;
    }

    const setsInline = INLINE_CONTEXT_TAGS.has(tag);
    const childCtx = (setsInline && !ctx.inlineContext) ? { ...ctx, inlineContext: true } : ctx;
    let inner = checkboxPrefix + (await serializeChildrenToHtml(node, childCtx));

    inner = inner.replace(/[ \t]{2,}(<(?:span|a)\s+class="source-chip")/g, ' $1');

    const simpleTags = new Set([
      'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
      'ul', 'ol', 'li', 'blockquote',
      'strong', 'b', 'em', 'i', 'del', 's', 'u', 'sub', 'sup', 'mark', 'code', 'time',
      'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'dl', 'dt', 'dd', 'figcaption',
    ]);

    if (simpleTags.has(tag)) {
      if (tag === 'p') {
        inner = inner.replace(/[ \t]+$/, '');
        if (!inner.trim()) return '';
      }
      return `<${tag}>${inner}</${tag}>`;
    }

    if (tag === 'a') {
      const href = node.getAttribute('href') || '';
      const safeHref = /^(https?:|mailto:|#)/i.test(href) ? href : '';
      if (!safeHref) return inner;
      const label = inner.trim() || escapeHtml(safeHref);
      return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
    }

    if (!ctx.inlineContext && isBlockLikeElement(node, tag)) {
      const trimmed = inner.trim();
      if (trimmed && !BLOCK_HTML_RE.test(trimmed)) {
        const { isBold, isItalic } = getComputedTypographyFlags(node);
        const modCls = (isBold ? ' prose-line-strong' : '') + (isItalic ? ' prose-line-italic' : '');
        return `<div class="prose-line${modCls}">${trimmed}</div>\n`;
      }
    }

    return inner;
  }

  async function serializeChildrenToHtml(el, ctx) {
    let out = '';
    if (el.shadowRoot && el.id !== UI_ID && el.shadowRoot.childNodes.length > 0) {
      for (const child of el.shadowRoot.childNodes) out += await serializeNodeToHtml(child, ctx);
    }
    if (!out) {
      for (const child of el.childNodes) out += await serializeNodeToHtml(child, ctx);
    }

    out = out.replace(
      /<div class="prose-line[^"]*">([^<]{4,180})<\/div>\s*<div class="lmdx-elicitations">\s*<div class="lmdx-elicitations-grid">/g,
      '<div class="lmdx-elicitations">\n<div class="lmdx-elicitations-heading">$1</div>\n<div class="lmdx-elicitations-grid">'
    );
    out = out.replace(
      /<p>(?:<(?:strong|b)>)?([^<]{4,180}\?)(?:<\/(?:strong|b)>)?<\/p>\s*<div class="lmdx-elicitations">\s*<div class="lmdx-elicitations-grid">/g,
      '<div class="lmdx-elicitations">\n<div class="lmdx-elicitations-heading">$1</div>\n<div class="lmdx-elicitations-grid">'
    );
    return out;
  }
