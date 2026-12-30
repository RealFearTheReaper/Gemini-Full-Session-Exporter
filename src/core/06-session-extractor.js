  const TERMINAL_SPARK_STATUS_RE = /^(?:complete|completed|finished)$/i;

  function decodeHtmlEntitiesBasic(str) {
    return String(str || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function parseGeminiRouteMetadata(pathname = (typeof window !== 'undefined' && window.location ? window.location.pathname : '')) {
    const stripped = String(pathname || '').replace(/^\/u\/\d+(?=\/|$)/, '').replace(/\/+$/, '') || '/';
    let m;
    if ((m = stripped.match(/^\/app\/([^/?#]+)/i))) return { routeKind: 'app', conversationId: m[1] };
    if (/^\/app$/i.test(stripped)) return { routeKind: 'app', conversationId: '' };
    if ((m = stripped.match(/^\/chat\/([^/?#]+)/i))) return { routeKind: 'chat', conversationId: m[1] };
    if (/^\/chat$/i.test(stripped)) return { routeKind: 'chat', conversationId: '' };
    if ((m = stripped.match(/^\/gem\/[^/?#]+\/([^/?#]+)/i))) return { routeKind: 'gem', conversationId: m[1] };
    if (/^\/gem\//i.test(stripped)) return { routeKind: 'gem', conversationId: '' };
    if ((m = stripped.match(/^\/share\/([^/?#]+)/i))) return { routeKind: 'share', conversationId: m[1] };
    return { routeKind: 'unknown', conversationId: '' };
  }

  function detectGeminiSurfaceMode(routeKind, docRoot = document) {
    if (routeKind === 'share' || queryAllDeep(docRoot, 'share-turn-viewer').length > 0) return 'share';
    const sparkSel = typeof SPARK_BLOCK_SEL === 'string'
      ? SPARK_BLOCK_SEL
      : 'spark-thinking-steps, .spark-thinking-container, thinking-process, [data-test-id*="spark-thinking" i]';
    const stdSel = typeof STD_THOUGHT_BLOCK_SEL === 'string'
      ? STD_THOUGHT_BLOCK_SEL
      : 'model-thoughts, thought-view, .thoughts-container, [data-test-id*="thoughts" i]';
    if (queryAllDeep(docRoot, `${sparkSel}, [data-test-id*="task-progress" i], task-progress`).length > 0) {
      return 'task';
    }
    if (
      routeKind === 'chat' ||
      queryAllDeep(docRoot, `${stdSel}, [data-test-id*="thinking-level" i], [aria-label*="Thinking level" i]`).length > 0
    ) {
      return 'chat';
    }
    if (
      (routeKind === 'app' || routeKind === 'gem') &&
      queryAllDeep(docRoot, 'user-query, model-response, response-container').length > 0
    ) {
      return 'chat';
    }
    return 'unknown';
  }

  function detectGeminiModelLabel(docRoot = document) {
    const sel = 'bard-mode-switcher button, [data-test-id*="model" i] button, [data-test-id*="mode-switcher" i] button, button[data-test-id*="bard-mode" i], button[aria-label*="model" i], [class*="model-selector" i] button';
    const labelRe = /\b(?:gemini|neon|carbon|helium|argon|pro|flash|ultra|thinking|deep\s*think|\d+\.\d+)\b/i;
    const btns = queryAllDeep(docRoot, sel);
    for (const btn of btns) {
      if (btn.closest && btn.closest(`#${UI_ID}, #${MODAL_HOST_ID}, user-query, model-response, response-container, share-turn-viewer`)) {
        continue;
      }
      const txt = extractCleanUiText(btn);
      if (txt && txt.length < 40 && labelRe.test(txt)) {
        return txt;
      }
    }
    return '';
  }

  function computeThoughtStepRollup(rawSteps) {
    const thoughtSteps = (rawSteps || [])
      .filter(s => s && typeof s.text === 'string' && s.text.trim())
      .map((s, idx) => ({
        index: idx + 1,
        kind: s.kind === 'tool' || s.kind === 'status' ? s.kind : 'thought',
        text: cleanText(s.text),
      }));
    let toolStepCount = 0;
    let thoughtStepCount = 0;
    let estimatedToolRounds = 0;
    let inToolGroup = false;
    for (const s of thoughtSteps) {
      if (s.kind === 'tool') {
        toolStepCount++;
        if (!inToolGroup) {
          estimatedToolRounds++;
          inToolGroup = true;
        }
      } else if (s.kind === 'thought') {
        thoughtStepCount++;
        inToolGroup = false;
      } else {
        inToolGroup = false;
      }
    }
    return { thoughtSteps, toolStepCount, thoughtStepCount, estimatedToolRounds };
  }

  function computeTurnAuditMetrics(turn, turnIndex = 1) {
    const plain = String(turn.plainText || '');
    const thoughts = String(turn.thoughtsText || '');
    const combined = thoughts ? `${plain}\n${thoughts}` : plain;
    const html = String(turn.html || '');
    const elicitationLabels = [];
    const eRe = /<span class="lmdx-elicitation-text">([\s\S]*?)<\/span>/gi;
    let em;
    while ((em = eRe.exec(html)) !== null) {
      const label = cleanText(decodeHtmlEntitiesBasic(em[1].replace(/<[^>]+>/g, '')));
      if (label) elicitationLabels.push(label);
    }
    const inlineImgCount = (html.match(/<figure class="inline-figure">/g) || []).length;
    const imageCount = (turn.images ? turn.images.length : 0) + inlineImgCount;
    const codeBlockCount = (html.match(/<div class="code-card">/g) || []).length;
    const tableCount = (html.match(/<table\b/gi) || []).length;
    const unverifiedMatches = plain.match(/\bUNVERIFIED\b/g);
    const words = plain.trim() ? plain.trim().split(/\s+/).length : 0;

    return {
      turnIndex,
      charCount: plain.length,
      wordCount: words,
      thinkingChars: thoughts.length,
      codeBlockCount,
      tableCount,
      imageCount,
      elicitationLabels: elicitationLabels.length ? elicitationLabels : (Array.isArray(turn.elicitationLabels) ? turn.elicitationLabels : []),
      signals: {
        hasDecisionTrace: /\bAssumptions\s*:[\s\S]{1,1200}?\bRejected Interpretations\s*:[\s\S]{1,1200}?\bHard Stop Rule\s*:/i.test(plain),
        hasCleanRoomHandoff: /(?:^|\n)\s*\[CLEAN-ROOM HANDOFF\]/i.test(plain),
        hasCompactionMarker: /#+\s*Resuming from a compaction\b/i.test(combined),
        hasDeviceDetachWarning: /\bis no longer connected\b|\bdevice change\b[\s\S]{0,160}\b(?:connected|folder|detach)/i.test(combined),
        unverifiedCount: unverifiedMatches ? unverifiedMatches.length : 0,
      },
    };
  }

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

    const userTurn = {
      role: 'user',
      html: finalHtml,
      plainText: plainFromDom,
      images,
      files,
      thoughtsHtml: '',
      thoughtsText: '',
      thoughtsTitle: '',
      thoughtsStepCount: 0,
      toolStepCount: 0,
      thoughtStepCount: 0,
      estimatedToolRounds: 0,
      thoughtSteps: [],
    };
    return { ...userTurn, ...computeTurnAuditMetrics(userTurn, 1) };
  }

  async function extractSparkThinking(container, imgCache, counters, expansionDefs = null) {
    const sparkSel = typeof SPARK_BLOCK_SEL === 'string'
      ? SPARK_BLOCK_SEL
      : 'spark-thinking-steps, .spark-thinking-container, thinking-process, [data-test-id*="spark-thinking" i]';
    const sparkBlocks = filterOutNested(queryAllDeep(container, sparkSel));
    if (!sparkBlocks.length) return null;

    let title = '';
    const stepItemsHtml = [];
    const stepTexts = [];
    const steps = [];

    for (const block of sparkBlocks) {
      const headerEl = queryAllDeep(block, '.thinking-header, mat-expansion-panel-header')[0];
      if (headerEl && !title) {
        title = cleanText(headerEl.getAttribute('aria-label') || headerEl.innerText || headerEl.textContent || '');
      }

      const rows = queryAllDeep(block, '.step-row');
      if (rows.length > 0) {
        for (const row of rows) {
          const hasToolIcon = Boolean(row.querySelector('gem-icon, .step-icon, mat-icon, [class*="step-icon" i]'));
          const textNode = row.querySelector('.step-text') || row;
          const tCtx = { allowThoughts: true, inlineContext: false, expansionDefs, imgCache, seenInlineImgs: new Set(), embeddedImageCount: 0 };
          const rowHtml = (await serializeNodeToHtml(textNode, tCtx)).trim();
          const rowTxt = cleanText(textNode.innerText || textNode.textContent || '');
          counters.images += tCtx.embeddedImageCount;
          if (!rowHtml && !rowTxt) continue;

          const stepKind = (hasToolIcon && TERMINAL_SPARK_STATUS_RE.test(rowTxt))
            ? 'status'
            : (hasToolIcon ? 'tool' : 'thought');
          const isToolVisual = hasToolIcon;
          steps.push({ kind: stepKind, text: rowTxt });
          stepTexts.push(rowTxt);
          stepItemsHtml.push(
            `<li class="spark-step ${isToolVisual ? 'spark-step-tool' : 'spark-step-thought'}">` +
            `<span class="spark-step-dot" aria-hidden="true">${isToolVisual ? '⚙' : '•'}</span>` +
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
            const segs = txt.split(/\n{2,}|\n/).map(s => cleanText(s)).filter(Boolean);
            for (const seg of (segs.length ? segs : [txt])) {
              steps.push({ kind: 'thought', text: seg });
            }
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
      steps,
      stepCount: steps.length,
    };
  }

  async function extractStandardThinking(container, imgCache, counters, expansionDefs = null) {
    const sparkSel = typeof SPARK_BLOCK_SEL === 'string'
      ? SPARK_BLOCK_SEL
      : 'spark-thinking-steps, .spark-thinking-container, thinking-process, [data-test-id*="spark-thinking" i]';
    const stdSel = typeof STD_THOUGHT_BLOCK_SEL === 'string'
      ? STD_THOUGHT_BLOCK_SEL
      : 'model-thoughts, thought-view, .thoughts-container, [data-test-id*="thoughts" i]';
    const thoughtBlocks = filterOutNested(queryAllDeep(container, stdSel))
      .filter(el => !(el.closest && el.closest(sparkSel)));
    if (!thoughtBlocks.length) return null;

    const htmlParts = [];
    const textParts = [];
    const steps = [];

    for (const tb of thoughtBlocks) {
      const contentNodes = getStandardThoughtContentNodes(tb);
      const targets = contentNodes.length ? contentNodes : [];
      if (!targets.length) {
        const directTxt = cleanText(extractCleanUiText(tb, { skipActionChrome: true }));
        if (directTxt) {
          htmlParts.push(`<p>${escapeHtml(directTxt).replace(/\n/g, '<br>')}</p>`);
          textParts.push(directTxt);
          for (const seg of directTxt.split(/\n{2,}|\n/).map(s => cleanText(s)).filter(Boolean)) {
            steps.push({ kind: 'thought', text: seg });
          }
        }
        continue;
      }

      for (const target of targets) {
        const tCtx = { allowThoughts: true, inlineContext: false, expansionDefs, imgCache, seenInlineImgs: new Set(), embeddedImageCount: 0 };
        const tHtml = (await serializeNodeToHtml(target, tCtx)).trim();
        const tTxt = cleanText(target.innerText || target.textContent || '');
        counters.images += tCtx.embeddedImageCount;
        if (!tHtml && !tTxt) continue;
        htmlParts.push(tHtml || `<p>${escapeHtml(tTxt).replace(/\n/g, '<br>')}</p>`);
        textParts.push(tTxt);

        const blockEls = filterOutNested(queryAllDeep(target, 'p, li, blockquote, pre, h1, h2, h3, h4'));
        let addedSeg = false;
        for (const bEl of blockEls) {
          const seg = cleanText(bEl.innerText || bEl.textContent || '');
          if (seg) {
            steps.push({ kind: 'thought', text: seg });
            addedSeg = true;
          }
        }
        if (!addedSeg && tTxt) {
          const segs = tTxt.split(/\n{2,}/).map(s => cleanText(s)).filter(Boolean);
          for (const seg of (segs.length ? segs : [tTxt])) {
            steps.push({ kind: 'thought', text: seg });
          }
        }
      }
    }

    if (!htmlParts.length) return null;

    return {
      title: 'Gemini Thinking Process',
      html: htmlParts.join('\n'),
      text: cleanText(textParts.join('\n\n')),
      steps,
      stepCount: steps.length,
    };
  }

  async function extractModelTurn(container, imgCache, counters, expansionDefs = null) {
    const sparkThoughts = await extractSparkThinking(container, imgCache, counters, expansionDefs);
    const stdThoughts = await extractStandardThinking(container, imgCache, counters, expansionDefs);

    let thoughtsTitle = '';
    let thoughtsHtml = '';
    let thoughtsText = '';
    let rawSteps = [];

    if (sparkThoughts && stdThoughts) {
      thoughtsTitle = sparkThoughts.title;
      thoughtsHtml = sparkThoughts.html + '\n' + stdThoughts.html;
      thoughtsText = cleanText(sparkThoughts.text + '\n\n' + stdThoughts.text);
      rawSteps = [...(sparkThoughts.steps || []), ...(stdThoughts.steps || [])];
    } else if (sparkThoughts) {
      thoughtsTitle = sparkThoughts.title;
      thoughtsHtml = sparkThoughts.html;
      thoughtsText = sparkThoughts.text;
      rawSteps = sparkThoughts.steps || [];
    } else if (stdThoughts) {
      thoughtsTitle = stdThoughts.title;
      thoughtsHtml = stdThoughts.html;
      thoughtsText = stdThoughts.text;
      rawSteps = stdThoughts.steps || [];
    }

    const stepRollup = computeThoughtStepRollup(rawSteps);
    const thoughtsStepCount = stepRollup.thoughtSteps.length;

    if (thoughtsText) counters.thoughts++;

    const thoughtAncestorSel = 'model-thoughts, thought-view, thought-content, .thoughts-container, spark-thinking-steps, .spark-thinking-container, thinking-process, [data-test-id*="spark-thinking" i], [data-test-id*="thoughts" i]';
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

    const modelTurn = {
      role: 'model',
      html: htmlParts.join('\n'),
      plainText: cleanText(textParts.join('\n\n')),
      images: extraImages,
      files: [],
      thoughtsHtml,
      thoughtsText,
      thoughtsTitle,
      thoughtsStepCount,
      toolStepCount: stepRollup.toolStepCount,
      thoughtStepCount: stepRollup.thoughtStepCount,
      estimatedToolRounds: stepRollup.estimatedToolRounds,
      thoughtSteps: stepRollup.thoughtSteps,
    };
    return { ...modelTurn, ...computeTurnAuditMetrics(modelTurn, 1) };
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

    const indexedTurns = turns.map((t, idx) => ({ ...t, ...computeTurnAuditMetrics(t, idx + 1) }));
    const { routeKind, conversationId } = parseGeminiRouteMetadata(window.location.pathname);
    const surfaceMode = detectGeminiSurfaceMode(routeKind, document);
    const modelLabel = detectGeminiModelLabel(document);

    const title = (document.title || 'Gemini Session')
      .replace(/\s*[-|–—]\s*Google Gemini.*$/i, '')
      .replace(/^\s*Gemini\s*[-|–—]?\s*/i, '')
      .trim() || 'Gemini Session';

    return {
      schemaVersion: typeof SCHEMA_VERSION === 'string' ? SCHEMA_VERSION : '1.5',
      exporterVersion: typeof EXPORTER_VERSION === 'string' ? EXPORTER_VERSION : '1.8.0',
      conversationId,
      routeKind,
      surfaceMode,
      modelLabel,
      title,
      sourceUrl: window.location.href,
      exportedAt: new Date().toISOString(),
      privacyScrubbed: false,
      stats: {
        totalTurns: indexedTurns.length,
        userTurns: indexedTurns.filter(t => t.role === 'user').length,
        modelTurns: indexedTurns.filter(t => t.role === 'model').length,
        thinkingPanels: counters.thoughts,
        embeddedImages: counters.images,
        attachedFiles: counters.files,
      },
      turns: indexedTurns,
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
