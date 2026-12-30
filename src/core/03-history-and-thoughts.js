  // =========================================================================
  // 3. Auto-Scroll History Loader, Thinking Expander & Inline Definition Harvester
  // =========================================================================

  function findChatScroller() {
    const candidates = [
      ...queryAllDeep(document, 'infinite-scroller'),
      ...queryAllDeep(document, '.chat-history, [data-test-id="chat-history-container"], .conversation-container'),
    ];
    for (const el of candidates) {
      if (el.scrollHeight > el.clientHeight + 40) return el;
    }
    const firstTurn = queryAllDeep(document, 'user-query, model-response')[0];
    let cur = firstTurn ? firstTurn.parentElement : null;
    while (cur && cur !== document.body && typeof getComputedStyle === 'function') {
      const style = getComputedStyle(cur);
      if (/(auto|scroll)/i.test(style.overflowY) && cur.scrollHeight > cur.clientHeight + 40) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  const SPARK_BLOCK_SEL = 'spark-thinking-steps, .spark-thinking-container, thinking-process, [data-test-id*="spark-thinking" i]';
  const STD_THOUGHT_BLOCK_SEL = 'model-thoughts, thought-view, .thoughts-container, [data-test-id*="thoughts" i]';
  const SPARK_HEADER_SEL = '.thinking-header.clickable, .thinking-header[aria-expanded], .thinking-header button, button[aria-expanded][class*="thinking" i], [data-test-id*="thinking-header" i], mat-expansion-panel-header';
  const NESTED_DISCLOSURE_SEL = 'button[aria-expanded="false"], [role="button"][aria-expanded="false"], mat-expansion-panel-header[aria-expanded="false"], details:not([open]) > summary';
  const NESTED_CHROME_EXCLUDE_SEL = 'source-footnote, sources-carousel-inline, message-actions, response-actions, copy-button, code-block';

  async function loadFullHistory(setStatus, { restoreScroll = true } = {}) {
    const scroller = findChatScroller();
    if (!scroller) return { scroller: null, initialScrollTop: 0 };

    const initialScrollTop = scroller.scrollTop;
    let prevCount = queryAllDeep(document, 'user-query, model-response').length;
    let stableRounds = 0;

    setStatus('Loading full history…');
    for (let i = 0; i < 18; i++) {
      scroller.scrollTop = 0;
      await sleep(350);
      const currentCount = queryAllDeep(document, 'user-query, model-response').length;
      if (currentCount > prevCount) {
        prevCount = currentCount;
        stableRounds = 0;
        setStatus(`Loading history (${currentCount} blocks)…`);
      } else {
        stableRounds++;
        if (stableRounds >= 2) break;
      }
    }

    if (restoreScroll) {
      scroller.scrollTop = initialScrollTop;
      await sleep(150);
    }
    return { scroller, initialScrollTop };
  }

  function getStandardThoughtContentNodes(thoughtsEl) {
    const direct = queryAllDeep(
      thoughtsEl,
      'thought-content, .thoughts-content, .thought-content, [class*="thoughts-content"], .markdown, message-content'
    );
    const filtered = filterOutNested(direct).filter(el => {
      const txt = (el.innerText || el.textContent || '').trim();
      return txt.length > 0;
    });
    if (filtered.length > 0) return filtered;

    // Fallback: direct text/elements inside thought wrappers without <p> / .thoughts-content
    const fallback = [];
    const headerOrChromeRe = /\b(thoughts-header|thinking-header|header-button)\b/i;
    const skipTags = new Set(['button', 'mat-icon', 'gem-icon', 'svg', 'script', 'style', 'mat-expansion-panel-header']);
    for (const ch of Array.from(thoughtsEl.children || [])) {
      const tag = (ch.tagName || '').toLowerCase();
      if (skipTags.has(tag)) continue;
      const cls = typeof ch.className === 'string' ? ch.className : '';
      const tid = ch.getAttribute ? (ch.getAttribute('data-test-id') || '') : '';
      if (headerOrChromeRe.test(cls) || /header/i.test(tid)) continue;
      if (ch.querySelector && ch.querySelector('button[data-test-id="thoughts-header-button"], button.thoughts-header-button')) continue;
      const txt = (ch.innerText || ch.textContent || '').trim();
      if (txt.length > 0) fallback.push(ch);
    }
    return fallback;
  }

  function findStandardThoughtToggle(thoughtsEl) {
    const selectors = [
      'button[data-test-id="thoughts-header-button"]',
      'button.thoughts-header-button',
      'button[aria-label*="thinking" i]',
      'button[aria-label*="thought" i]',
      '.thoughts-header button',
      '.thinking-header button',
      'mat-expansion-panel-header',
      '[role="button"][aria-expanded]',
      'button',
    ];
    for (const sel of selectors) {
      const btns = queryAllDeep(thoughtsEl, sel);
      for (const btn of btns) {
        const label = ((btn.getAttribute('aria-label') || '') + ' ' + (btn.textContent || '')).trim();
        if (/thinking|thought/i.test(label) || sel !== 'button') return btn;
      }
    }
    return null;
  }

  function isStandardThoughtCollapsed(thoughtsEl, toggleBtn) {
    if (toggleBtn) {
      const expandedAttr = toggleBtn.getAttribute('aria-expanded');
      if (expandedAttr === 'false') return true;
      if (expandedAttr === 'true') return getStandardThoughtContentNodes(thoughtsEl).length === 0;
      const label = ((toggleBtn.getAttribute('aria-label') || '') + ' ' + (toggleBtn.textContent || '')).trim();
      if (/hide\s+thinking/i.test(label)) return false;
      if (/show\s+thinking/i.test(label)) return true;
    }
    return getStandardThoughtContentNodes(thoughtsEl).length === 0;
  }

  function measureSparkContent(block) {
    const rows = queryAllDeep(block, '.step-row').filter(el => (el.innerText || el.textContent || '').trim().length > 0);
    if (rows.length > 0) {
      let textLen = 0;
      for (const r of rows) textLen += (r.innerText || r.textContent || '').trim().length;
      return { count: rows.length, textLen };
    }
    const bodyNodes = queryAllDeep(block, '.thinking-collapsible:not(.collapsed), .steps-list').filter(
      el => (el.innerText || el.textContent || '').trim().length > 0
    );
    let textLen = 0;
    for (const n of bodyNodes) textLen += (n.innerText || n.textContent || '').trim().length;
    return { count: bodyNodes.length, textLen };
  }

  function measureStdContent(block) {
    const nodes = getStandardThoughtContentNodes(block);
    let textLen = 0;
    for (const n of nodes) textLen += (n.innerText || n.textContent || '').trim().length;
    return { count: nodes.length, textLen };
  }

  async function pollUntilThoughtSettled(measureFn, maxMs = 1800, intervalMs = 75) {
    const deadline = Date.now() + Math.max(0, maxMs);
    let prev = null;
    let stableTicks = 0;
    while (Date.now() <= deadline) {
      await sleep(intervalMs);
      const cur = measureFn();
      if (cur && cur.textLen > 0) {
        if (prev && prev.count === cur.count && prev.textLen === cur.textLen) {
          stableTicks++;
          if (stableTicks >= 1) return cur;
        } else {
          stableTicks = 0;
        }
      }
      prev = cur;
    }
    return measureFn();
  }

  function isSparkBlockCollapsed(block, header) {
    if (header && header.getAttribute('aria-expanded') === 'false') return true;
    if (queryAllDeep(block, '.thinking-collapsible.collapsed').length > 0) return true;
    if (queryAllDeep(block, 'mat-expansion-panel:not(.mat-expanded)').length > 0) return true;
    if (header && header.getAttribute('aria-expanded') !== 'true' && measureSparkContent(block).textLen === 0) {
      return true;
    }
    return false;
  }

  async function expandAllThoughts(setStatus, opts = {}) {
    const maxPollMs = Number.isFinite(opts.maxPollMs) ? opts.maxPollMs : 1800;
    const pollIntervalMs = Number.isFinite(opts.pollIntervalMs) ? opts.pollIntervalMs : 75;
    const clickedToggles = [];

    const sparkBlocks = filterOutNested(queryAllDeep(document, SPARK_BLOCK_SEL));
    let expandedSpark = 0;
    for (const block of sparkBlocks) {
      const header = queryAllDeep(block, SPARK_HEADER_SEL)[0];
      if (header) {
        const isCollapsed = isSparkBlockCollapsed(block, header);
        if (isCollapsed) {
          expandedSpark++;
          if (typeof setStatus === 'function') setStatus(`Expanding steps (${expandedSpark}/${sparkBlocks.length})…`);
          try { header.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch { /* ignore */ }
          header.click();
          clickedToggles.push(header);
          await pollUntilThoughtSettled(() => measureSparkContent(block), maxPollMs, pollIntervalMs);
        }
      }

      const nestedScopes = queryAllDeep(block, '.steps-list, .thinking-collapsible, .step-row');
      const seenNested = new Set();
      for (const scope of nestedScopes) {
        const toggles = queryAllDeep(scope, NESTED_DISCLOSURE_SEL);
        for (const toggle of toggles) {
          if (toggle === header || seenNested.has(toggle)) continue;
          if (toggle.closest && toggle.closest(NESTED_CHROME_EXCLUDE_SEL)) continue;
          seenNested.add(toggle);
          try { toggle.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch { /* ignore */ }
          toggle.click();
          clickedToggles.push(toggle);
          await pollUntilThoughtSettled(() => measureSparkContent(block), Math.min(600, maxPollMs), pollIntervalMs);
        }
      }
    }

    const thoughtBlocks = filterOutNested(queryAllDeep(document, STD_THOUGHT_BLOCK_SEL))
      .filter(el => !(el.closest && el.closest(SPARK_BLOCK_SEL)));
    let expandedStd = 0;
    for (const block of thoughtBlocks) {
      const btn = findStandardThoughtToggle(block);
      if (!btn) continue;
      if (isStandardThoughtCollapsed(block, btn)) {
        expandedStd++;
        if (typeof setStatus === 'function') setStatus(`Expanding thinking (${expandedStd}/${thoughtBlocks.length})…`);
        try { btn.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch { /* ignore */ }
        btn.click();
        clickedToggles.push(btn);
        await pollUntilThoughtSettled(() => measureStdContent(block), maxPollMs, pollIntervalMs);
      }
    }

    return clickedToggles;
  }

  async function restoreCollapsedThoughts(clickedToggles) {
    if (!Array.isArray(clickedToggles)) return;
    // LIFO order so nested child disclosures close before their parent headers
    for (let i = clickedToggles.length - 1; i >= 0; i--) {
      const el = clickedToggles[i];
      try {
        if (el && (el.isConnected || (document.contains && document.contains(el)))) {
          el.click();
        }
      } catch {
        // ignore
      }
    }
  }

  async function harvestInlineExpansions(setStatus) {
    const defsMap = new WeakMap();
    try {
      const proseScopes = queryAllDeep(document, 'message-content p, message-content li, message-content td, message-content blockquote');
      const candidates = [];
      const seen = new Set();

      for (const scope of proseScopes) {
        if (scope.closest && scope.closest('model-thoughts, thought-content, spark-thinking-steps, code-block, pre')) continue;
        const btns = queryAllDeep(scope, 'button, [role="button"]');
        for (const btn of btns) {
          if (seen.has(btn)) continue;
          seen.add(btn);
          if (btn.closest && btn.closest('source-footnote, sources-carousel-inline, [class*="source" i], [class*="citation" i], [class*="footnote" i]')) continue;
          if (queryAllDeep(btn, 'img').some(isContentImage)) continue;
          const term = extractCleanUiText(btn, { stripQuestionMarkBadge: true });
          if (!term || term.length > 72 || isKnownActionChromeLabel(term) || /^[^\n]{1,48}\s\+\s*\d+$/.test(term) || /^\[\d+\]$/.test(term)) continue;
          candidates.push({ btn, term });
        }
      }

      const limit = Math.min(candidates.length, 15);
      for (let i = 0; i < limit; i++) {
        const { btn, term } = candidates[i];
        const directAttr =
          btn.getAttribute('data-definition') ||
          btn.getAttribute('definition') ||
          btn.getAttribute('data-tooltip') ||
          btn.getAttribute('mattooltip') ||
          btn.getAttribute('aria-description') || '';
        if (directAttr.trim()) {
          defsMap.set(btn, cleanText(directAttr));
          continue;
        }

        const overlayRoot = document.querySelector('.cdk-overlay-container');
        const beforeOverlay = overlayRoot ? cleanText(overlayRoot.innerText || overlayRoot.textContent || '') : '';
        const parentEl = btn.parentElement;
        const beforeParent = parentEl ? extractCleanUiText(parentEl, { stripQuestionMarkBadge: true }) : '';

        if (typeof setStatus === 'function' && limit > 2) {
          setStatus(`Capturing inline definitions (${i + 1}/${limit})…`);
        }

        try {
          btn.click();
          await sleep(85);

          let foundDef = '';
          if (overlayRoot) {
            const panes = Array.from(overlayRoot.querySelectorAll('.cdk-overlay-pane, [role="tooltip"], [role="dialog"]'));
            for (const pane of panes) {
              const txt = extractCleanUiText(pane);
              if (txt && txt !== term && txt !== beforeOverlay && txt.length >= 6 && txt.length <= 360) {
                foundDef = txt.startsWith(term) ? txt.slice(term.length).replace(/^[\s:—–-]+/, '').trim() || txt : txt;
              }
            }
          }
          if (!foundDef && parentEl) {
            const afterParent = extractCleanUiText(parentEl, { stripQuestionMarkBadge: true });
            if (afterParent && afterParent.length > beforeParent.length + 5) {
              const diff = afterParent.replace(beforeParent, '').replace(/^[\s?:—–-]+/, '').trim();
              if (diff.length >= 6 && diff.length <= 360) foundDef = diff;
            }
          }
          if (foundDef) defsMap.set(btn, foundDef);

          if (btn.getAttribute('aria-expanded') === 'true') {
            btn.click();
          } else {
            document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true }));
            document.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape', code: 'Escape', bubbles: true }));
          }
          await sleep(35);
        } catch {
          // Non-fatal: term text itself is still preserved during HTML serialization.
        }
      }
    } catch {
      // Non-fatal
    }
    return defsMap;
  }
