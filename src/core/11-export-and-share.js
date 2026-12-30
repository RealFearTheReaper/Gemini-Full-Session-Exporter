  // =========================================================================
  // 11. Export Orchestrator, Tool-Approval Filter & Hosted Share Client
  // =========================================================================

  const SYNTHETIC_APPROVAL_REPLY_RE = /^(?:allow (?:for this chat|once)|always allow|don['’]t allow)$/i;
  const TOOL_APPROVAL_PROMPT_RE = /^let gemini run this task\b/i;
  const TOOL_APPROVAL_REMOTE_RE = /\blet gemini run this task on a remote computer\b/i;
  const STANDALONE_APPROVAL_REMOTE_RE = /^let gemini run this task on a remote computer\b/i;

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

  function findToolApprovalTurnIndices(turns) {
    const list = Array.isArray(turns) ? turns : [];
    const matched = new Set();

    for (let idx = 0; idx < list.length; idx++) {
      const t = list[idx];
      if (!t) continue;
      const plain = String(t.plainText || '').replace(/\s+/g, ' ').trim();
      const html = String(t.html || '');
      const hasImages = Array.isArray(t.images) && t.images.length > 0;
      const hasFiles = Array.isArray(t.files) && t.files.length > 0;

      if (t.role === 'user') {
        if (!hasImages && !hasFiles && SYNTHETIC_APPROVAL_REPLY_RE.test(plain)) {
          matched.add(idx);
          if (idx > 0) {
            const prev = list[idx - 1];
            if (prev && prev.role !== 'user') {
              const prevPlain = String(prev.plainText || '').replace(/\s+/g, ' ').trim();
              const prevHtml = String(prev.html || '');
              const prevHasCodeOrTable = /<div class="code-card">|<pre\b|<table\b/i.test(prevHtml);
              if (
                prevPlain.length > 0 &&
                prevPlain.length < 650 &&
                !prevHasCodeOrTable &&
                (TOOL_APPROVAL_PROMPT_RE.test(prevPlain) || TOOL_APPROVAL_REMOTE_RE.test(prevPlain))
              ) {
                matched.add(idx - 1);
              }
            }
          }
        }
      } else {
        const hasStructuredBlocks = /<div class="code-card">|<pre\b|<table\b|<h[1-6]\b/i.test(html);
        if (
          plain.length > 0 &&
          plain.length < 650 &&
          !hasImages &&
          !hasStructuredBlocks &&
          STANDALONE_APPROVAL_REMOTE_RE.test(plain)
        ) {
          matched.add(idx);
        }
      }
    }

    return Array.from(matched).sort((a, b) => a - b);
  }

  async function runExport(format) {
    if (isExporting) return;
    if (typeof checkRuntimeVersionGuard === 'function') checkRuntimeVersionGuard();
    if (isMv3ContextInvalidated() && format === 'share') {
      uiApi?.setStatus('Extension updated — click Reload Tab to share', true);
      return;
    }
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
    let historyScrollState = null;
    let mountedExportFallback = false;
    try {
      historyScrollState = await loadFullHistory(setStatus, { restoreScroll: false });
      const stripThoughtsNow = format !== 'share' && Boolean(prefs.privacyScrub && prefs.scrubThinking);
      if (!stripThoughtsNow) {
        clickedThoughtToggles = await expandAllThoughts(setStatus);
      }
      const expansionDefs = await harvestInlineExpansions(setStatus);
      let session = await extractSessionData(setStatus, expansionDefs);

      if (!session.turns.length) {
        setStatus('No conversation turns found on this page', true);
        return;
      }

      if (format === 'share') {
        const shareCfg = loadShareConfig();
        const triggerEl = document.getElementById(UI_ID)?.shadowRoot?.querySelector('button[aria-label="Upload HTML and copy share link"]') || null;
        if (clickedThoughtToggles.length) {
          await restoreCollapsedThoughts(clickedThoughtToggles);
          clickedThoughtToggles = [];
        }
        if (historyScrollState?.scroller) {
          historyScrollState.scroller.scrollTop = historyScrollState.initialScrollTop;
          historyScrollState = null;
        }
        isExporting = false;
        uiApi?.setBusy(false, null);
        setStatus('Preview open \u2014 nothing uploaded yet');
        openSharePreviewModal({
          rawSession: session,
          basePrefs: prefs,
          shareConfig: shareCfg,
          triggerEl,
          onUploadComplete: ({ url, copied, ttlLabel, session: shared }) => {
            const st = shared.stats;
            uiApi?.setStatus(`${copied ? 'Link copied' : 'Link ready'} (${ttlLabel}) \u00b7 ${st.userTurns}U \u00b7 ${st.modelTurns}G`);
            uiApi?.showFallbackAction('Open Link', () => {
              window.open(url, '_blank', 'noopener,noreferrer');
            }, 'Open your hosted HTML share link in a new tab');
            setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 6000);
          },
        });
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
      const thoughtStripNote = prefs.privacyScrub && prefs.scrubThinking ? ' · thoughts stripped (Clean)' : '';
      const scrubSuffix = prefs.privacyScrub
        ? ` · ${redactionCount} redacted${thoughtStripNote}${s.embeddedImages ? ' (check imgs)' : ''}`
        : '';

      if (format === 'json') {
        setStatus('Building JSON…');
        const json = JSON.stringify(session, null, 2);
        downloadBlob(json, `${stem}.json`, 'application/json');
        setStatus(`Saved ${prefs.privacyScrub ? 'Clean ' : ''}JSON (${s.userTurns}U · ${s.modelTurns}G${scrubSuffix})`);
      } else if (format === 'pdf') {
        setStatus(`Preparing ${prefs.pdfTheme === 'light' ? 'Light' : 'Dark'} PDF…`);
        const ok = await exportAsPdf(session, stem, prefs, setStatus, (label, onClick) => {
          mountedExportFallback = true;
          uiApi?.showFallbackAction(label, onClick);
        });
        if (ok) {
          setStatus(`${prefs.privacyScrub ? 'Clean ' : ''}PDF ready (${s.userTurns}U · ${s.modelTurns}G${scrubSuffix})`);
        }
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
      if (historyScrollState?.scroller) {
        try { historyScrollState.scroller.scrollTop = historyScrollState.initialScrollTop; } catch { /* ignore */ }
      }
      isExporting = false;
      uiApi?.setBusy(false, null);
      if (!mountedExportFallback && typeof checkRuntimeVersionGuard === 'function') {
        checkRuntimeVersionGuard();
      }
    }
  }
