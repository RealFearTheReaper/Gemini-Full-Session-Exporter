  // =========================================================================
  // 6. Structured Turn Extraction (User + Attachments + Thoughts + Gemini)
  // =========================================================================

  async function extractAttachmentsFromUserEl(userEl, imgCache) {
    const images = [];
    const files = [];
    const seenImgSrcs = new Set();
    const seenFileNames = new Set();

    const imgs = queryAllDeep(userEl, 'img').filter(isContentImage);
    for (const img of imgs) {
      const info = await imageElementToDataUrl(img, imgCache);
      if (!info.dataUrl || seenImgSrcs.has(info.originalSrc)) continue;
      seenImgSrcs.add(info.originalSrc);
      images.push({
        dataUrl: info.dataUrl,
        alt: img.getAttribute('alt') || 'Uploaded image',
        embedded: info.embedded,
        width: img.naturalWidth || null,
        height: img.naturalHeight || null,
      });
    }

    const fileButtons = queryAllDeep(userEl, 'button.new-file-preview-file, [class*="new-file-preview-file"]');
    for (const btn of fileButtons) {
      if (queryAllDeep(btn, 'img').some(isContentImage)) continue;
      const ariaName = (btn.getAttribute('aria-label') || '').trim();
      const rawText = cleanText(btn.innerText || btn.textContent || '');
      const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);

      let badge = '';
      let name = ariaName;
      if (lines.length >= 2 && lines[0].length <= 8 && /^[A-Z0-9._-]+$/.test(lines[0])) {
        badge = lines[0];
        if (!name) name = lines.slice(1).join(' ');
      } else if (!name) {
        name = lines[0] || rawText;
      }

      if (!name || seenFileNames.has(name)) continue;
      seenFileNames.add(name);
      files.push({ name, meta: badge });
    }

    if (!files.length) {
      const fileNodes = filterOutNested(
        queryAllDeep(
          userEl,
          'user-query-file-preview, uploader-file-preview, file-preview, [data-test-id*="file-preview"], [class*="attachment-card"]'
        )
      );
      for (const node of fileNodes) {
        if (queryAllDeep(node, 'img').some(isContentImage)) continue;
        const rawText = cleanText(node.innerText || node.textContent || '');
        if (!rawText) continue;
        const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
        let name = lines[0] || rawText;
        let meta = lines.slice(1).join(' · ');
        if (lines.length >= 2 && lines[0].length <= 8 && /^[A-Z0-9._-]+$/.test(lines[0])) {
          meta = lines[0];
          name = lines.slice(1).join(' ');
        }
        if (seenFileNames.has(name)) continue;
        seenFileNames.add(name);
        files.push({ name, meta });
      }
    }

    return { images, files, seenImgSrcs };
  }

  async function extractUserTurn(userEl, imgCache, counters) {
    const { images, files, seenImgSrcs } = await extractAttachmentsFromUserEl(userEl, imgCache);
    counters.images += images.length;
    counters.files += files.length;

    const textContainer =
      queryAllDeep(userEl, '.query-text, [class*="query-text"], user-query-content')[0] || userEl;

    const ctx = {
      allowThoughts: false,
      inlineContext: false,
      expansionDefs: null,
      imgCache,
      seenInlineImgs: new Set(seenImgSrcs),
      embeddedImageCount: 0,
    };

    const html = (await serializeNodeToHtml(textContainer, ctx)).trim();
    const plainFromDom = cleanText(
      Array.from(queryAllDeep(textContainer, 'p, .query-text-line'))
        .map(el => el.innerText || el.textContent || '')
        .filter(Boolean)
        .join('\n') ||
        (textContainer.innerText || textContainer.textContent || '').replace(/^You said\s*/i, '')
    );

    counters.images += ctx.embeddedImageCount;

    const finalHtml = /<(p|div|ul|ol|pre|blockquote|h[1-6]|table)\b/i.test(html)
      ? html
      : plainFromDom
        ? `<p>${escapeHtml(plainFromDom).replace(/\n/g, '<br>')}</p>`
        : '';

    return {
      role: 'user',
      html: finalHtml,
      plainText: plainFromDom,
      images,
      files,
      thoughtsHtml: '',
      thoughtsText: '',
      thoughtsTitle: '',
      thoughtsStepCount: 0,
    };
  }

  async function extractSparkThinking(container, imgCache, counters, expansionDefs = null) {
    const sparkBlocks = filterOutNested(queryAllDeep(container, 'spark-thinking-steps, .spark-thinking-container'));
    if (!sparkBlocks.length) return null;

    let title = '';
    const stepItemsHtml = [];
    const stepTexts = [];

    for (const block of sparkBlocks) {
      const headerEl = queryAllDeep(block, '.thinking-header')[0];
      if (headerEl && !title) {
        title = cleanText(headerEl.getAttribute('aria-label') || headerEl.innerText || headerEl.textContent || '');
      }

      const rows = queryAllDeep(block, '.step-row');
      if (rows.length > 0) {
        for (const row of rows) {
          const isToolStep = Boolean(row.querySelector('gem-icon, .step-icon, mat-icon'));
          const textNode = row.querySelector('.step-text') || row;
          const tCtx = { allowThoughts: true, inlineContext: false, expansionDefs, imgCache, seenInlineImgs: new Set(), embeddedImageCount: 0 };
          const rowHtml = (await serializeNodeToHtml(textNode, tCtx)).trim();
          const rowTxt = cleanText(textNode.innerText || textNode.textContent || '');
          counters.images += tCtx.embeddedImageCount;
          if (!rowHtml && !rowTxt) continue;

          stepTexts.push(rowTxt);
          stepItemsHtml.push(
            `<li class="spark-step ${isToolStep ? 'spark-step-tool' : 'spark-step-thought'}">` +
            `<span class="spark-step-dot" aria-hidden="true">${isToolStep ? '⚙' : '•'}</span>` +
            `<div class="spark-step-body">${rowHtml || escapeHtml(rowTxt)}</div>` +
            `</li>`
          );
        }
      } else {
        const collapsible = queryAllDeep(block, '.thinking-collapsible, .steps-list')[0];
        if (collapsible) {
          const tCtx = { allowThoughts: true, inlineContext: false, expansionDefs, imgCache, seenInlineImgs: new Set(), embeddedImageCount: 0 };
          const h = (await serializeNodeToHtml(collapsible, tCtx)).trim();
          const txt = cleanText(collapsible.innerText || collapsible.textContent || '');
          counters.images += tCtx.embeddedImageCount;
          if (h || txt) {
            stepTexts.push(txt);
            stepItemsHtml.push(`<li class="spark-step"><div class="spark-step-body">${h || escapeHtml(txt)}</div></li>`);
          }
        }
      }
    }

    if (!stepItemsHtml.length) return null;

    return {
      title: title || 'Gemini Thinking & Steps',
      html: `<ol class="spark-steps-list">${stepItemsHtml.join('')}</ol>`,
      text: cleanText(stepTexts.join('\n')),
      stepCount: stepItemsHtml.length,
    };
  }

  async function extractStandardThinking(container, imgCache, counters, expansionDefs = null) {
    const thoughtBlocks = filterOutNested(queryAllDeep(container, 'model-thoughts, .thoughts-container'));
    if (!thoughtBlocks.length) return null;

    const htmlParts = [];
    const textParts = [];

    for (const tb of thoughtBlocks) {
      const contentNodes = getStandardThoughtContentNodes(tb);
      for (const target of contentNodes) {
        const tCtx = { allowThoughts: true, inlineContext: false, expansionDefs, imgCache, seenInlineImgs: new Set(), embeddedImageCount: 0 };
        const tHtml = (await serializeNodeToHtml(target, tCtx)).trim();
        const tTxt = cleanText(target.innerText || target.textContent || '');
        counters.images += tCtx.embeddedImageCount;
        if (tHtml || tTxt) {
          htmlParts.push(tHtml || `<p>${escapeHtml(tTxt).replace(/\n/g, '<br>')}</p>`);
          textParts.push(tTxt);
        }
      }
    }

    if (!htmlParts.length) return null;

    return {
      title: 'Gemini Thinking Process',
      html: htmlParts.join('\n'),
      text: cleanText(textParts.join('\n\n')),
      stepCount: 0,
    };
  }

  async function extractModelTurn(container, imgCache, counters, expansionDefs = null) {
    const sparkThoughts = await extractSparkThinking(container, imgCache, counters, expansionDefs);
    const stdThoughts = await extractStandardThinking(container, imgCache, counters, expansionDefs);

    let thoughtsTitle = '';
    let thoughtsHtml = '';
    let thoughtsText = '';
    let thoughtsStepCount = 0;

    if (sparkThoughts && stdThoughts) {
      thoughtsTitle = sparkThoughts.title;
      thoughtsHtml = sparkThoughts.html + '\n' + stdThoughts.html;
      thoughtsText = cleanText(sparkThoughts.text + '\n\n' + stdThoughts.text);
      thoughtsStepCount = sparkThoughts.stepCount;
    } else if (sparkThoughts) {
      thoughtsTitle = sparkThoughts.title;
      thoughtsHtml = sparkThoughts.html;
      thoughtsText = sparkThoughts.text;
      thoughtsStepCount = sparkThoughts.stepCount;
    } else if (stdThoughts) {
      thoughtsTitle = stdThoughts.title;
      thoughtsHtml = stdThoughts.html;
      thoughtsText = stdThoughts.text;
    }

    if (thoughtsText) counters.thoughts++;

    const thoughtAncestorSel = 'model-thoughts, thought-content, .thoughts-container, spark-thinking-steps, .spark-thinking-container';
    let contentBlocks = queryAllDeep(container, 'message-content').filter(el => !el.closest(thoughtAncestorSel));
    if (!contentBlocks.length) {
      contentBlocks = queryAllDeep(container, '.markdown, .model-response-text').filter(
        el => !el.closest(thoughtAncestorSel)
      );
    }
    const targets = contentBlocks.length ? filterOutNested(contentBlocks) : [container];

    const seenInlineImgs = new Set();
    const rCtx = { allowThoughts: false, inlineContext: false, expansionDefs, imgCache, seenInlineImgs, embeddedImageCount: 0 };

    const htmlParts = [];
    const textParts = [];
    for (const t of targets) {
      const h = (await serializeNodeToHtml(t, rCtx)).trim();
      const txt = cleanText(t.innerText || t.textContent || '');
      if (h) htmlParts.push(h);
      if (txt) textParts.push(txt);
    }
    counters.images += rCtx.embeddedImageCount;

    const extraImages = [];
    const allImgs = queryAllDeep(container, 'img').filter(
      img => !img.closest(thoughtAncestorSel) && isContentImage(img)
    );
    for (const img of allImgs) {
      const info = await imageElementToDataUrl(img, imgCache);
      if (!info.dataUrl || seenInlineImgs.has(info.originalSrc)) continue;
      seenInlineImgs.add(info.originalSrc);
      extraImages.push({
        dataUrl: info.dataUrl,
        alt: img.getAttribute('alt') || 'Generated image',
        embedded: info.embedded,
        width: img.naturalWidth || null,
        height: img.naturalHeight || null,
      });
      counters.images++;
    }

    return {
      role: 'model',
      html: htmlParts.join('\n'),
      plainText: cleanText(textParts.join('\n\n')),
      images: extraImages,
      files: [],
      thoughtsHtml,
      thoughtsText,
      thoughtsTitle,
      thoughtsStepCount,
    };
  }

  async function extractSessionData(setStatus, expansionDefs = null) {
    const imgCache = new Map();
    const counters = { images: 0, files: 0, thoughts: 0 };
    const turns = [];

    const shareTurns = filterOutNested(queryAllDeep(document, 'share-turn-viewer'));
    if (shareTurns.length > 0) {
      for (let i = 0; i < shareTurns.length; i++) {
        setStatus(`Capturing turn ${i + 1}/${shareTurns.length}…`);
        const viewer = shareTurns[i];
        const userEl = queryAllDeep(viewer, 'user-query')[0];
        if (userEl) {
          const u = await extractUserTurn(userEl, imgCache, counters);
          if (u.plainText || u.images.length || u.files.length) turns.push(u);
        }
        const respEl =
          queryAllDeep(viewer, 'model-response')[0] ||
          queryAllDeep(viewer, 'response-container')[0] ||
          queryAllDeep(viewer, 'message-content')[0];
        if (respEl) {
          const m = await extractModelTurn(respEl, imgCache, counters, expansionDefs);
          if (m.plainText || m.thoughtsText || m.images.length) turns.push(m);
        }
      }
    } else {
      const nodes = filterOutNested(
        queryAllDeep(document, 'user-query, model-response, response-container')
      );
      for (let i = 0; i < nodes.length; i++) {
        setStatus(`Capturing block ${i + 1}/${nodes.length}…`);
        const el = nodes[i];
        const tag = el.tagName.toLowerCase();
        if (tag === 'user-query') {
          const u = await extractUserTurn(el, imgCache, counters);
          if (u.plainText || u.images.length || u.files.length) turns.push(u);
        } else {
          const m = await extractModelTurn(el, imgCache, counters, expansionDefs);
          if (m.plainText || m.thoughtsText || m.images.length) turns.push(m);
        }
      }
    }

    const title = (document.title || 'Gemini Session')
      .replace(/\s*[-|–—]\s*Google Gemini.*$/i, '')
      .replace(/^\s*Gemini\s*[-|–—]?\s*/i, '')
      .trim() || 'Gemini Session';

    return {
      schemaVersion: '1.4',
      title,
      sourceUrl: window.location.href,
      exportedAt: new Date().toISOString(),
      privacyScrubbed: false,
      stats: {
        totalTurns: turns.length,
        userTurns: turns.filter(t => t.role === 'user').length,
        modelTurns: turns.filter(t => t.role === 'model').length,
        thinkingPanels: counters.thoughts,
        embeddedImages: counters.images,
        attachedFiles: counters.files,
      },
      turns,
    };
  }

  function renderAttachmentsHtml(turn, { forPrint = false } = {}) {
    const parts = [];

    if (turn.files && turn.files.length > 0) {
      const chips = turn.files
        .map(
          f =>
            `<div class="file-chip">` +
            (f.meta
              ? `<span class="file-chip-badge">${escapeHtml(f.meta)}</span>`
              : `<span class="file-chip-badge">FILE</span>`) +
            `<span class="file-chip-name">${escapeHtml(f.name)}</span>` +
            `</div>`
        )
        .join('');
      parts.push(`<div class="file-chips">${chips}</div>`);
    }

    if (turn.images && turn.images.length > 0) {
      const cards = turn.images
        .map((img, idx) => {
          const altText = img.alt || `Attachment ${idx + 1}`;
          const interactiveAttrs = forPrint
            ? ''
            : ` loading="lazy" tabindex="0" role="button" aria-label="View full-size image: ${escapeHtml(altText)}" data-lightbox-img data-tip="Open full-size preview"`;
          return (
            `<figure class="media-card">` +
            `<img src="${escapeHtml(img.dataUrl)}" alt="${escapeHtml(altText)}"${interactiveAttrs}>` +
            `<figcaption>${escapeHtml(img.alt || `Image ${idx + 1}`)}${img.width && img.height ? ` · ${img.width}×${img.height}` : ''}${img.embedded ? '' : ' (external)'}</figcaption>` +
            `</figure>`
          );
        })
        .join('');
      parts.push(`<div class="media-grid">${cards}</div>`);
    }

    return parts.join('');
  }
