  // =========================================================================
  // 11B. Clean-Room Handoff Engine & Virtual-Scroll Session Ledger
  // =========================================================================

  const HANDOFF_REQUEST_PROMPT = [
    'Prepare a self-contained Clean-Room Handoff so I can continue this work in a fresh session without compaction drift.',
    'Output a single fenced `text` code block starting on line 1 with `[CLEAN-ROOM HANDOFF]` covering:',
    '1. Objective (1-2 sentences)',
    '2. Verified State & Settled Decisions (exact figures, IDs, and choices not to re-litigate)',
    '3. Active Files / Staged Specs (exact paths or URLs)',
    '4. Governing Skills & Rules to Load on Turn 1',
    '5. Immediate Next Action',
  ].join('\n');

  function writePendingHandoff(payload) {
    const raw = JSON.stringify(payload);
    PlatformAdapter.setPrefSync(PENDING_HANDOFF_KEY, raw);
  }

  function readPendingHandoff() {
    let raw = PlatformAdapter.getPrefSync(PENDING_HANDOFF_KEY, null);
    if (!raw) raw = safeStorageGet(PENDING_HANDOFF_KEY);
    if (!raw) return null;
    try {
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!parsed || typeof parsed.prompt !== 'string' || !parsed.prompt.trim()) return null;
      if (typeof parsed.createdAt !== 'number' || (Date.now() - parsed.createdAt) > HANDOFF_TTL_MS) {
        clearPendingHandoff();
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  function clearPendingHandoff() {
    PlatformAdapter.deletePrefSync(PENDING_HANDOFF_KEY);
  }

  function resolveNewChatUrl(pathname = window.location.pathname, origin = window.location.origin) {
    const m = String(pathname || '').match(/^\/u\/(\d+)\//);
    const prefix = m ? `/u/${m[1]}` : '';
    return `${origin}${prefix}/app?vm_handoff=1`;
  }

  function extractHandoffBlockFromText(raw) {
    const trimmed = String(raw || '').trim();
    if (/^\[CLEAN-ROOM HANDOFF\]/i.test(trimmed) && trimmed.length >= 40) {
      return trimmed;
    }
    return '';
  }

  function findGeminiComposer() {
    const candidates = queryAllDeep(
      document,
      'rich-textarea .ql-editor[contenteditable="true"], rich-textarea [contenteditable="true"], div[role="textbox"][contenteditable="true"], textarea[aria-label], textarea'
    );
    for (const el of candidates) {
      if (el.closest && el.closest(`#${UI_ID}, #${MODAL_HOST_ID}`)) continue;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
      if (rect.width > 40 && rect.height > 12) return el;
    }
    return candidates.find(el => !(el.closest && el.closest(`#${UI_ID}, #${MODAL_HOST_ID}`))) || null;
  }

  function populateGeminiComposer(el, text) {
    if (!el) return false;
    const tag = (el.tagName || '').toLowerCase();
    el.focus();
    if (tag === 'textarea' || tag === 'input') {
      el.value = text;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    try {
      const sel = window.getSelection();
      if (sel) {
        const range = document.createRange();
        range.selectNodeContents(el);
        sel.removeAllRanges();
        sel.addRange(range);
      }
      const inserted = typeof document.execCommand === 'function'
        ? document.execCommand('insertText', false, text)
        : false;
      if (inserted && cleanText(el.textContent || '').length >= Math.min(12, text.trim().length)) {
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
        return true;
      }
    } catch { /* fallback below */ }

    while (el.firstChild) el.removeChild(el.firstChild);
    const lines = text.split('\n');
    for (const line of lines) {
      const p = document.createElement('p');
      if (line) p.textContent = line;
      else p.appendChild(document.createElement('br'));
      el.appendChild(p);
    }
    el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
    return true;
  }

  let nextTurnUid = 1;
  const turnUidMap = new WeakMap();
  const turnCleanLenCache = new WeakMap();
  let ledgerState = { routeKey: '', entries: [] };
  let consumingHandoff = false;

  function resetLiveSessionLedger() {
    ledgerState = { routeKey: '', entries: [] };
  }

  function formatCompactChars(charCount, { short = false } = {}) {
    const n = Math.max(0, Math.round(Number(charCount) || 0));
    if (n <= 0) return short ? '' : '0 chars';
    if (n < 1000) return short ? `${n}c` : `${n} chars`;
    if (n < 99950) {
      const k = (n / 1000).toFixed(1).replace(/\.0$/, '');
      return short ? `~${k}k` : `~${k}k chars`;
    }
    const wholeK = Math.round(n / 1000);
    return short ? `~${wholeK}k` : `~${wholeK}k chars`;
  }

  function normalizeConversationRouteKey(pathname = window.location.pathname) {
    return String(pathname || '')
      .replace(/^\/u\/\d+(?=\/|$)/, '')
      .replace(/\/+$/, '') || '/';
  }

  function isActiveTurnElement(el) {
    if (!el) return false;
    let cur = el;
    while (cur && cur.nodeType === 1) {
      if ((cur.hasAttribute && cur.hasAttribute('hidden')) || (cur.getAttribute && cur.getAttribute('aria-hidden') === 'true')) {
        return false;
      }
      if (typeof getComputedStyle === 'function') {
        try {
          if (getComputedStyle(cur)?.display === 'none') return false;
        } catch { /* ignore detached or mock nodes */ }
      }
      cur = cur.parentElement || (cur.parentNode && cur.parentNode.host) || null;
    }
    return true;
  }

  function getTurnUid(el) {
    let uid = turnUidMap.get(el);
    if (!uid) {
      uid = nextTurnUid++;
      turnUidMap.set(el, uid);
    }
    return uid;
  }

  function countSparkStepsInTurn(el) {
    const rowCount = queryAllDeep(el, '.step-row').length;
    let maxHeaderSteps = 0;
    const headers = queryAllDeep(el, '.thinking-header, mat-expansion-panel-header');
    for (const h of headers) {
      const raw = `${h.getAttribute('aria-label') || ''} ${h.textContent || ''}`;
      const m = raw.match(/\b(\d+)\s+steps?\b/i);
      if (m) {
        const n = parseInt(m[1], 10);
        if (Number.isFinite(n) && n > maxHeaderSteps) maxHeaderSteps = n;
      }
    }
    return Math.max(rowCount, maxHeaderSteps);
  }

  function measureTurnEntry(el, role, forceFresh) {
    const uid = getTurnUid(el);
    const rawLen = (el.textContent || '').length;
    if (!forceFresh && !el.shadowRoot) {
      const cached = turnCleanLenCache.get(el);
      if (cached && cached.rawLen === rawLen) {
        return { uid, role, sig: cached.sig, chars: cached.cleanLen, sparkSteps: cached.sparkSteps };
      }
    }
    const txt = extractCleanUiText(el, { skipActionChrome: true });
    const sig = `${role}:${txt.slice(0, 120)}`;
    const cleanLen = txt.length;
    const sparkSteps = role === 'model' ? countSparkStepsInTurn(el) : 0;
    turnCleanLenCache.set(el, { rawLen, cleanLen, sig, sparkSteps });
    return { uid, role, sig, chars: cleanLen, sparkSteps };
  }

  function findHandoffInModelNode(mNode) {
    if (!mNode) return '';
    const codeBlocks = queryAllDeep(mNode, 'pre code, pre, code-block');
    for (const cb of codeBlocks) {
      const hit = extractHandoffBlockFromText(cb.innerText || cb.textContent || '');
      if (hit) return hit;
    }
    return '';
  }

  function measureLiveSessionState() {
    const isSharePage = /\/share\//.test(window.location.pathname);
    const routeKey = normalizeConversationRouteKey(window.location.pathname);
    const mountedNodes = filterOutNested(
      queryAllDeep(document, 'user-query, model-response, response-container')
    ).filter(isActiveTurnElement);
    const mounted = mountedNodes.map((el, idx) => {
      const role = el.tagName.toLowerCase() === 'user-query' ? 'user' : 'model';
      const forceFresh = idx >= mountedNodes.length - 2 || Boolean(el.shadowRoot);
      return measureTurnEntry(el, role, forceFresh);
    });

    if (routeKey !== ledgerState.routeKey) {
      const promotedFromNewChat =
        ledgerState.routeKey === '/app' &&
        routeKey.startsWith('/app/') &&
        mounted.length > 0 &&
        ledgerState.entries.length > 0 &&
        mounted[0].uid === ledgerState.entries[0].uid;
      if (promotedFromNewChat) {
        ledgerState.routeKey = routeKey;
      } else {
        ledgerState = { routeKey, entries: [] };
      }
    }
    if (routeKey === '/app' && mounted.length === 0) {
      ledgerState.entries = [];
    }

    if (mounted.length > 0) {
      const entries = ledgerState.entries;
      if (entries.length === 0) {
        ledgerState.entries = mounted.slice();
      } else {
        let offset = null;
        for (let i = 0; i < mounted.length && offset === null; i++) {
          const uid = mounted[i].uid;
          for (let k = 0; k < entries.length; k++) {
            if (entries[k].uid === uid) {
              offset = k - i;
              break;
            }
          }
        }
        if (offset === null && mounted[0].chars > 0) {
          for (let k = 0; k < entries.length; k++) {
            if (entries[k].sig !== mounted[0].sig) continue;
            if (mounted.length > 1 && entries[k + 1]?.sig !== mounted[1].sig) continue;
            offset = k;
            break;
          }
        }

        if (offset !== null && offset >= 0) {
          for (let j = 0; j < mounted.length; j++) {
            entries[offset + j] = mounted[j];
          }
          const scroller = typeof findChatScroller === 'function' ? findChatScroller() : null;
          const hasMetrics = Boolean(
            scroller &&
            Number.isFinite(scroller.scrollHeight) &&
            Number.isFinite(scroller.scrollTop) &&
            Number.isFinite(scroller.clientHeight)
          );
          const nearBottom = !hasMetrics || (scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight) < 160;
          if (nearBottom && offset + mounted.length < entries.length) {
            entries.length = offset + mounted.length;
          }
        } else if (offset !== null && offset < 0) {
          const prefix = mounted.slice(0, -offset);
          const combined = prefix.concat(entries);
          for (let j = -offset; j < mounted.length; j++) {
            combined[j] = mounted[j];
          }
          ledgerState.entries = combined;
        } else {
          ledgerState.entries = mounted.slice();
        }
      }
    }

    let userTurns = 0;
    let modelTurns = 0;
    let charCount = 0;
    let totalSparkSteps = 0;
    for (const entry of ledgerState.entries) {
      if (entry.role === 'user') userTurns++;
      else modelTurns++;
      charCount += entry.chars;
      totalSparkSteps += entry.sparkSteps || 0;
    }

    const lastNode = mountedNodes[mountedNodes.length - 1] || null;
    const detectedHandoff = (lastNode && lastNode.tagName.toLowerCase() !== 'user-query')
      ? findHandoffInModelNode(lastNode)
      : '';

    let olderHandoff = '';
    for (let i = mountedNodes.length - 2; i >= 0; i--) {
      if (mountedNodes[i].tagName.toLowerCase() === 'user-query') continue;
      const hit = findHandoffInModelNode(mountedNodes[i]);
      if (hit) {
        olderHandoff = hit;
        break;
      }
    }

    return {
      isSharePage,
      userTurns,
      modelTurns,
      charCount,
      totalSparkSteps,
      detectedHandoff,
      olderHandoff,
    };
  }

  function buildInstantDomSnapshotPrompt() {
    const prefs = loadPrefs();
    const rules = prefs.privacyScrub ? buildScrubRules(prefs.customRedactions) : [];
    const counter = { redactions: 0 };
    const maybeScrub = s => (prefs.privacyScrub ? scrubText(s, rules, counter) : s);

    const title = maybeScrub(
      (document.title || 'Gemini Session')
        .replace(/\s*[-|–—]\s*Google Gemini.*$/i, '')
        .replace(/^\s*Gemini\s*[-|–—]?\s*/i, '')
        .trim() || 'Gemini Session'
    );
    const userNodes = filterOutNested(queryAllDeep(document, 'user-query')).filter(isActiveTurnElement);
    const modelNodes = filterOutNested(queryAllDeep(document, 'model-response, response-container')).filter(isActiveTurnElement);

    const grabText = (node, maxLen) => {
      if (!node) return '';
      const raw = cleanText((node.innerText || node.textContent || '').replace(/^You said\s*/i, ''));
      const cleaned = maybeScrub(raw);
      return cleaned.length > maxLen ? `${cleaned.slice(0, maxLen).trimEnd()}…` : cleaned;
    };

    const initialGoal = grabText(userNodes[0], 700) || '(See recent context below)';
    const latestUser = userNodes.length > 1 ? grabText(userNodes[userNodes.length - 1], 900) : '';
    const latestModel = grabText(modelNodes[modelNodes.length - 1], 1800);

    const parts = [
      '[CLEAN-ROOM HANDOFF]',
      `Prior Session: ${title} (${userNodes.length} user ${userNodes.length === 1 ? 'turn' : 'turns'} - moved to a fresh clean-room session to prevent context-compaction drift)`,
      '',
      'Initial Goal:',
      initialGoal,
    ];
    if (latestUser) {
      parts.push('', 'Most Recent User Request:', latestUser);
    }
    if (latestModel) {
      parts.push('', 'Latest Verified Assistant Output / State:', latestModel);
    }
    parts.push(
      '',
      'Resume Instructions:',
      '- Treat this as a clean cold-start continuation: re-read any referenced skills, memories, or staged files in full before editing persistent files or emitting structured handoffs.',
      '- Confirm the active state briefly and continue from the latest step above.'
    );
    return parts.join('\n');
  }

  async function launchHandoffToNewTab(promptText) {
    const cleanPrompt = (promptText || '').trim();
    if (!cleanPrompt) return;
    await copyTextToClipboard(cleanPrompt);
    writePendingHandoff({
      prompt: cleanPrompt,
      createdAt: Date.now(),
      sourceUrl: window.location.href,
    });
    const targetUrl = resolveNewChatUrl();
    const win = window.open(targetUrl, '_blank');
    if (!win) {
      uiApi?.setStatus('Popup blocked - handoff copied', true);
    } else {
      uiApi?.setStatus('Opened fresh chat & copied handoff');
      setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 3200);
    }
  }

  async function tryConsumeIncomingHandoff() {
    if (consumingHandoff || !window.location.search.includes('vm_handoff=1')) return;
    consumingHandoff = true;
    try {
      let pending = readPendingHandoff();
      if (!pending) {
        const fromAsync = await PlatformAdapter.getPref(PENDING_HANDOFF_KEY, null);
        if (fromAsync) {
          try {
            const parsed = typeof fromAsync === 'string' ? JSON.parse(fromAsync) : fromAsync;
            if (parsed && typeof parsed.prompt === 'string' && parsed.prompt.trim() &&
                typeof parsed.createdAt === 'number' && (Date.now() - parsed.createdAt) <= HANDOFF_TTL_MS) {
              pending = parsed;
            } else {
              clearPendingHandoff();
            }
          } catch {
            clearPendingHandoff();
          }
        }
      }
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete('vm_handoff');
        window.history.replaceState(null, '', cleanUrl.toString());
      } catch { /* ignore */ }

      if (!pending) {
        consumingHandoff = false;
        return;
      }

      let attempts = 0;
      const maxAttempts = 55;
      const timer = setInterval(() => {
        attempts++;
        const composer = findGeminiComposer();
        if (composer) {
          clearInterval(timer);
          consumingHandoff = false;
          clearPendingHandoff();
          const ok = populateGeminiComposer(composer, pending.prompt);
          if (ok) {
            uiApi?.setStatus('Handoff pre-filled - press Enter');
            setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 6000);
          } else {
            uiApi?.setStatus('Handoff copied - press Ctrl+V', false);
          }
        } else if (attempts >= maxAttempts) {
          clearInterval(timer);
          consumingHandoff = false;
          clearPendingHandoff();
          uiApi?.setStatus('Handoff copied - press Ctrl+V', false);
        }
      }, 150);
    } catch {
      consumingHandoff = false;
    }
  }
