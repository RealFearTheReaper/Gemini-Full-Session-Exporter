  // =========================================================================
  // 11. Export Orchestrator, Hosted Share Client & Clean-Room Handoff Engine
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

  function buildFilenameStem(title, prefs) {
    const safe = (title || 'gemini-session')
      .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 56) || 'gemini-session';

    const now = new Date();
    const pad = n => String(n).padStart(2, '0');
    const datePart = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const timePart = `${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}`;

    if (prefs.privacyScrub) {
      return prefs.scrubTimestamps
        ? `${safe}_Clean_${datePart}`
        : `${safe}_Clean_${datePart}_${timePart}`;
    }
    return `${safe}_FullSession_${datePart}_${timePart}`;
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      a.remove();
      URL.revokeObjectURL(url);
    }, 1500);
  }

  async function uploadHtmlShare(htmlContent, endpoint, token, ttlDays = 7, licenseKey = '') {
    const req = buildShareRequestConfig(endpoint, token, licenseKey, ttlDays);
    if (!req.originPattern) {
      throw new Error('Share endpoint must be a valid https:// URL.');
    }
    return PlatformAdapter.postSharePayload({
      url: req.url,
      originPattern: req.originPattern,
      headers: req.headers,
      htmlContent,
    });
  }

  async function runExport(format) {
    if (isExporting) return;
    if (format === 'share') {
      const cfg = loadShareConfig();
      if (!cfg.endpoint || (!cfg.token && !cfg.licenseKey)) {
        uiApi?.openShareSettings?.();
        uiApi?.setStatus('Set Share Endpoint & Token/Key in Settings', true);
        return;
      }
    }
    isExporting = true;
    const prefs = loadPrefs();
    uiApi?.setBusy(true, format);
    uiApi?.clearFallbackAction();

    const setStatus = (msg, isError = false) => {
      uiApi?.setStatus(msg, isError);
    };

    let clickedThoughtToggles = [];
    try {
      await loadFullHistory(setStatus);
      if (!(prefs.privacyScrub && prefs.scrubThinking)) {
        clickedThoughtToggles = await expandAllThoughts(setStatus);
      }
      const expansionDefs = await harvestInlineExpansions(setStatus);
      let session = await extractSessionData(setStatus, expansionDefs);

      if (!session.turns.length) {
        setStatus('No conversation turns found on this page', true);
        return;
      }

      let redactionCount = 0;
      if (prefs.privacyScrub) {
        setStatus('Scrubbing private data…');
        const res = applyPrivacyScrub(session, prefs);
        session = res.session;
        redactionCount = res.redactionCount;
      }

      const stem = buildFilenameStem(session.title, prefs);
      const s = session.stats;
      const scrubSuffix = prefs.privacyScrub
        ? ` · ${redactionCount} redacted${s.embeddedImages ? ' (check imgs)' : ''}`
        : '';

      if (format === 'json') {
        setStatus('Building JSON…');
        const json = JSON.stringify(session, null, 2);
        downloadBlob(json, `${stem}.json`, 'application/json');
        setStatus(`Saved ${prefs.privacyScrub ? 'Clean ' : ''}JSON (${s.userTurns}U · ${s.modelTurns}G${scrubSuffix})`);
      } else if (format === 'pdf') {
        setStatus(`Preparing ${prefs.pdfTheme === 'light' ? 'Light' : 'Dark'} PDF…`);
        const ok = await exportAsPdf(session, stem, prefs, setStatus, (label, onClick) => {
          uiApi?.showFallbackAction(label, onClick);
        });
        if (ok) {
          setStatus(`${prefs.privacyScrub ? 'Clean ' : ''}PDF ready (${s.userTurns}U · ${s.modelTurns}G${scrubSuffix})`);
        }
      } else if (format === 'share') {
        setStatus('Building HTML archive…');
        const html = buildStandaloneHtml(session, prefs);
        const cfg = loadShareConfig();
        const ttlLabel = cfg.ttlDays === 0 ? 'Never' : `${cfg.ttlDays}d`;
        setStatus(`Uploading share link (${ttlLabel})…`);
        const res = await uploadHtmlShare(html, cfg.endpoint, cfg.token, cfg.ttlDays, cfg.licenseKey);
        let safeShareUrl = '';
        try {
          const parsedShare = new URL(String(res?.url || ''));
          if (parsedShare.protocol === 'https:' || parsedShare.protocol === 'http:') safeShareUrl = parsedShare.toString();
        } catch { /* invalid URL */ }
        if (!safeShareUrl) throw new Error('Share endpoint returned an invalid URL scheme.');
        const copied = await copyTextToClipboard(safeShareUrl);
        setStatus(`${copied ? 'Link copied' : 'Link ready'} (${ttlLabel}) · ${s.userTurns}U · ${s.modelTurns}G${scrubSuffix}`);
        uiApi?.showFallbackAction('Open Link', () => {
          window.open(safeShareUrl, '_blank', 'noopener,noreferrer');
        }, 'Open your hosted HTML share link in a new tab');
      } else {
        setStatus('Building HTML archive…');
        const html = buildStandaloneHtml(session, prefs);
        downloadBlob(html, `${stem}.html`, 'text/html');
        setStatus(`Saved ${prefs.privacyScrub ? 'Clean ' : ''}HTML (${s.userTurns}U · ${s.modelTurns}G${scrubSuffix})`);
      }

      setTimeout(() => {
        if (!isExporting) setStatus('');
      }, 6000);
    } catch (err) {
      console.error('[Gemini Full Session Exporter]', err);
      const msg = err?.needsPermission
        ? 'Grant endpoint host access in extension popup Settings'
        : 'Export failed (check browser console)';
      setStatus(msg, true);
      setTimeout(() => {
        if (!isExporting) setStatus('');
      }, 5500);
    } finally {
      if (clickedThoughtToggles.length) {
        await restoreCollapsedThoughts(clickedThoughtToggles);
      }
      isExporting = false;
      uiApi?.setBusy(false, null);
    }
  }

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
      if (el.closest && el.closest(`#${UI_ID}`)) continue;
      const rect = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0 };
      if (rect.width > 40 && rect.height > 12) return el;
    }
    return candidates.find(el => !(el.closest && el.closest(`#${UI_ID}`))) || null;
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

  function measureTurnEntry(el, role, forceFresh) {
    const uid = getTurnUid(el);
    const rawLen = (el.textContent || '').length;
    if (!forceFresh && !el.shadowRoot) {
      const cached = turnCleanLenCache.get(el);
      if (cached && cached.rawLen === rawLen) {
        return { uid, role, sig: cached.sig, chars: cached.cleanLen };
      }
    }
    const txt = extractCleanUiText(el, { skipActionChrome: true });
    const sig = `${role}:${txt.slice(0, 120)}`;
    const cleanLen = txt.length;
    turnCleanLenCache.set(el, { rawLen, cleanLen, sig });
    return { uid, role, sig, chars: cleanLen };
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
    for (const entry of ledgerState.entries) {
      if (entry.role === 'user') userTurns++;
      else modelTurns++;
      charCount += entry.chars;
    }

    let detectedHandoff = '';
    const recentModels = mountedNodes
      .filter(el => el.tagName.toLowerCase() !== 'user-query')
      .slice(-2)
      .reverse();
    for (const mNode of recentModels) {
      const codeBlocks = queryAllDeep(mNode, 'pre code, pre, code-block');
      for (const cb of codeBlocks) {
        const hit = extractHandoffBlockFromText(cb.innerText || cb.textContent || '');
        if (hit) {
          detectedHandoff = hit;
          break;
        }
      }
      if (detectedHandoff) break;
    }

    return {
      isSharePage,
      userTurns,
      modelTurns,
      charCount,
      detectedHandoff,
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
