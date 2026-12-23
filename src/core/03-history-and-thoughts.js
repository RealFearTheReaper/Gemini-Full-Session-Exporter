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
    while (cur && cur !== document.body) {
      const style = getComputedStyle(cur);
      if (/(auto|scroll)/i.test(style.overflowY) && cur.scrollHeight > cur.clientHeight + 40) {
        return cur;
      }
      cur = cur.parentElement;
    }
    return document.scrollingElement || document.documentElement;
  }

  async function loadFullHistory(setStatus) {
    const scroller = findChatScroller();
    if (!scroller) return;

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

    scroller.scrollTop = initialScrollTop;
    await sleep(150);
  }

  function getStandardThoughtContentNodes(thoughtsEl) {
    const direct = queryAllDeep(
      thoughtsEl,
      'thought-content, .thoughts-content, .thought-content, [class*="thoughts-content"], .markdown, message-content'
    );
    return filterOutNested(direct).filter(el => {
      const txt = (el.innerText || el.textContent || '').trim();
      return txt.length > 0;
    });
  }

  function findStandardThoughtToggle(thoughtsEl) {
    const selectors = [
      'button[data-test-id="thoughts-header-button"]',
      'button.thoughts-header-button',
      'button[aria-label*="thinking" i]',
      'button[aria-label*="thought" i]',
      '.thoughts-header button',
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

  async function expandAllThoughts(setStatus) {
    const clickedToggles = [];

    const sparkBlocks = filterOutNested(queryAllDeep(document, 'spark-thinking-steps, .spark-thinking-container'));
    let expandedSpark = 0;
    for (const block of sparkBlocks) {
      const header = queryAllDeep(block, '.thinking-header.clickable, .thinking-header[aria-expanded]')[0];
      if (!header) continue;
      const isCollapsed =
        header.getAttribute('aria-expanded') === 'false' ||
        Boolean(queryAllDeep(block, '.thinking-collapsible.collapsed')[0]);

      if (isCollapsed) {
        expandedSpark++;
        setStatus(`Expanding steps (${expandedSpark}/${sparkBlocks.length})…`);
        try { header.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch { /* ignore */ }
        header.click();
        clickedToggles.push(header);
        await sleep(220);
      }
    }

    const thoughtBlocks = filterOutNested(queryAllDeep(document, 'model-thoughts, .thoughts-container'));
    let expandedStd = 0;
    for (const block of thoughtBlocks) {
      const btn = findStandardThoughtToggle(block);
      if (!btn) continue;
      if (isStandardThoughtCollapsed(block, btn)) {
        expandedStd++;
        setStatus(`Expanding thinking (${expandedStd}/${thoughtBlocks.length})…`);
        try { btn.scrollIntoView({ block: 'center', behavior: 'instant' }); } catch { /* ignore */ }
        btn.click();
        clickedToggles.push(btn);

        const deadline = Date.now() + 2200;
        while (Date.now() < deadline) {
          await sleep(90);
          if (getStandardThoughtContentNodes(block).length > 0) break;
        }
      }
    }

    if (clickedToggles.length > 0) await sleep(200);
    return clickedToggles;
  }

  async function restoreCollapsedThoughts(clickedToggles) {
    for (const el of clickedToggles) {
      try {
        if (document.contains(el)) el.click();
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
