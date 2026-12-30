  // =========================================================================
  // 9. Standalone Offline HTML Archive Generator & Share Curation Helpers
  // =========================================================================

  function buildSessionTelemetryPayload(session) {
    if (!session || session.privacyScrubbed) return null;
    const turns = (session.turns || []).map((t, idx) => {
      const m = typeof computeTurnAuditMetrics === 'function' ? computeTurnAuditMetrics(t, idx + 1) : {};
      const thoughtSteps = Array.isArray(t.thoughtSteps)
        ? t.thoughtSteps.map((st, sIdx) => ({
            index: Number(st.index) || (sIdx + 1),
            kind: st.kind === 'tool' || st.kind === 'status' ? st.kind : 'thought',
            text: String(st.text || ''),
          }))
        : [];
      const fallbackToolCount = thoughtSteps.filter(st => st.kind === 'tool').length;
      const fallbackThoughtCount = thoughtSteps.filter(st => st.kind === 'thought').length;
      const attachedFiles = (t.files || []).map(f => ({
        name: String(f?.name || ''),
        meta: String(f?.meta || ''),
      }));
      return {
        turnIndex: idx + 1,
        role: t.role || 'model',
        charCount: Number.isFinite(m.charCount) ? m.charCount : String(t.plainText || '').length,
        wordCount: Number.isFinite(m.wordCount) ? m.wordCount : 0,
        thinkingChars: Number.isFinite(m.thinkingChars) ? m.thinkingChars : String(t.thoughtsText || '').length,
        thoughtsTitle: String(t.thoughtsTitle || ''),
        thoughtsStepCount: Number(t.thoughtsStepCount || thoughtSteps.length || 0),
        toolStepCount: Number.isFinite(t.toolStepCount) ? t.toolStepCount : fallbackToolCount,
        thoughtStepCount: Number.isFinite(t.thoughtStepCount) ? t.thoughtStepCount : fallbackThoughtCount,
        estimatedToolRounds: Number(t.estimatedToolRounds || 0),
        thoughtSteps,
        codeBlockCount: Number.isFinite(m.codeBlockCount) ? m.codeBlockCount : 0,
        tableCount: Number.isFinite(m.tableCount) ? m.tableCount : 0,
        imageCount: Number.isFinite(m.imageCount) ? m.imageCount : 0,
        attachedFiles,
        elicitationLabels: Array.isArray(m.elicitationLabels) ? m.elicitationLabels : [],
        signals: m.signals || {
          hasDecisionTrace: false,
          hasCleanRoomHandoff: false,
          hasCompactionMarker: false,
          hasDeviceDetachWarning: false,
          unverifiedCount: 0,
        },
      };
    });

    return {
      schemaVersion: String(session.schemaVersion || (typeof SCHEMA_VERSION === 'string' ? SCHEMA_VERSION : '1.5')),
      exporterVersion: String(session.exporterVersion || (typeof EXPORTER_VERSION === 'string' ? EXPORTER_VERSION : '1.8.0')),
      conversationId: String(session.conversationId || ''),
      routeKind: String(session.routeKind || 'unknown'),
      surfaceMode: String(session.surfaceMode || 'unknown'),
      modelLabel: String(session.modelLabel || ''),
      title: String(session.title || ''),
      sourceUrl: String(session.sourceUrl || ''),
      exportedAt: String(session.exportedAt || ''),
      privacyScrubbed: false,
      stats: session.stats || {},
      turns,
    };
  }

  function serializeTelemetryScriptTag(session) {
    const payload = buildSessionTelemetryPayload(session);
    if (!payload) return '';
    const safeJson = JSON.stringify(payload)
      .replace(/<\//g, '<\\/')
      .replace(/<!--/g, '<\\!--');
    return `<script type="application/json" id="gfse-session-telemetry">${safeJson}<\/script>`;
  }

  function findTurnPairIndices(turns, origIdx, removedSet = new Set()) {
    const list = Array.isArray(turns) ? turns : [];
    if (origIdx < 0 || origIdx >= list.length || removedSet.has(origIdx)) return [];
    const target = list[origIdx];
    if (!target || target.role !== 'user') return [origIdx];
    const indices = [origIdx];
    for (let i = origIdx + 1; i < list.length; i++) {
      if (list[i]?.role === 'user') break;
      if (!removedSet.has(i)) indices.push(i);
    }
    return indices;
  }

  function computeUtf8ByteLength(str) {
    const s = String(str || '');
    if (typeof TextEncoder === 'function') {
      return new TextEncoder().encode(s).length;
    }
    return encodeURIComponent(s).replace(/%[0-9A-F]{2}/g, 'x').length;
  }

  function recomputeSessionStats(turns) {
    const list = Array.isArray(turns) ? turns : [];
    return {
      totalTurns: list.length,
      userTurns: list.filter(t => t.role === 'user').length,
      modelTurns: list.filter(t => t.role !== 'user').length,
      thinkingPanels: list.filter(t => Boolean(t.thoughtsText || t.thoughtsHtml)).length,
      embeddedImages: list.reduce(
        (sum, t) => sum + ((t.images ? t.images.length : 0) + ((t.html || '').match(/<figure class="inline-figure">/g) || []).length),
        0
      ),
      attachedFiles: list.reduce((sum, t) => sum + (t.files ? t.files.length : 0), 0),
    };
  }

  function buildCuratedShareSnapshot(rawSession, basePrefs, { removedSet = new Set(), privacyScrub = false, includeThinking = true } = {}) {
    const keptOrigIndices = [];
    const keptRawTurns = [];
    const sourceTurns = rawSession && Array.isArray(rawSession.turns) ? rawSession.turns : [];

    for (let i = 0; i < sourceTurns.length; i++) {
      if (removedSet && removedSet.has(i)) continue;
      keptOrigIndices.push(i);
      keptRawTurns.push(sourceTurns[i]);
    }

    const effectivePrefs = {
      ...(basePrefs || (typeof DEFAULT_PREFS !== 'undefined' ? DEFAULT_PREFS : {})),
      privacyScrub: Boolean(privacyScrub),
      scrubThinking: !includeThinking,
    };

    let curatedSession;
    let redactionCount = 0;

    if (effectivePrefs.privacyScrub && typeof applyPrivacyScrub === 'function') {
      const subsetSession = {
        ...rawSession,
        turns: keptRawTurns,
        stats: recomputeSessionStats(keptRawTurns),
      };
      const res = applyPrivacyScrub(subsetSession, effectivePrefs);
      curatedSession = res.session;
      redactionCount = res.redactionCount;
    } else {
      const nextTurns = keptRawTurns.map((t, idx) => {
        const cloned = includeThinking
          ? { ...t }
          : {
              ...t,
              thoughtsHtml: '',
              thoughtsText: '',
              thoughtsTitle: '',
              thoughtsStepCount: 0,
              toolStepCount: 0,
              thoughtStepCount: 0,
              estimatedToolRounds: 0,
              thoughtSteps: [],
            };
        if (typeof computeTurnAuditMetrics === 'function') {
          Object.assign(cloned, computeTurnAuditMetrics(cloned, idx + 1));
        } else {
          cloned.turnIndex = idx + 1;
        }
        return cloned;
      });
      curatedSession = {
        ...rawSession,
        privacyScrubbed: false,
        stats: recomputeSessionStats(nextTurns),
        turns: nextTurns,
      };
    }

    const html = buildStandaloneHtml(curatedSession, effectivePrefs);
    return {
      session: curatedSession,
      effectivePrefs,
      keptOrigIndices,
      html,
      htmlBytes: computeUtf8ByteLength(html),
      redactionCount,
    };
  }

  function buildStandaloneHtml(session, prefs) {
    const exportedReadable = formatExportTimestamp(session.exportedAt, {
      dateOnly: Boolean(session.privacyScrubbed && prefs.scrubTimestamps),
    });
    const hasThoughts = session.stats.thinkingPanels > 0;
    const tocItems = [];
    let promptNum = 0;

    const turnsHtml = session.turns
      .map((turn, idx) => {
        const turnId = `turn-${idx + 1}`;
        const isUser = turn.role === 'user';

        const rawPreview = (
          turn.plainText ||
          turn.thoughtsTitle ||
          (turn.images.length ? '[Image attachment]' : turn.files.length ? `[File: ${turn.files[0].name}]` : '')
        ).replace(/\s+/g, ' ').trim();

        const shortPreview = rawPreview.slice(0, 90) + (rawPreview.length > 90 ? '…' : '');
        const previewTipAttr = rawPreview.length > 90 ? ` data-tip="${escapeHtml(rawPreview.slice(0, 240))}"` : '';

        if (isUser) {
          promptNum++;
          const tocPreview = rawPreview.slice(0, 68) + (rawPreview.length > 68 ? '…' : '');
          const tocTipAttr = rawPreview.length > 68 ? ` data-tip="${escapeHtml(rawPreview.slice(0, 200))}"` : '';
          tocItems.push(
            `<a class="toc-item" href="#${turnId}"${tocTipAttr}><span class="toc-num">${promptNum}</span><span class="toc-label">${escapeHtml(tocPreview)}</span></a>`
          );
        }

        const thinkingWordCount = turn.thoughtsText
          ? turn.thoughtsText.split(/\s+/).filter(Boolean).length
          : 0;
        const thinkingMetaText = turn.thoughtsStepCount
          ? `${turn.thoughtsStepCount} steps · ${thinkingWordCount.toLocaleString()} words`
          : `${thinkingWordCount.toLocaleString()} words`;

        const thoughtsBlock = turn.thoughtsHtml
          ? `<details class="thinking-panel">` +
            `<summary class="thinking-summary">` +
            `<span class="thinking-chevron" aria-hidden="true">▸</span>` +
            `<span class="thinking-title">${escapeHtml(turn.thoughtsTitle || 'Gemini Thinking Process')}</span>` +
            `<span class="thinking-meta">${escapeHtml(thinkingMetaText)}</span>` +
            `</summary>` +
            `<div class="thinking-body prose">${turn.thoughtsHtml}</div>` +
            `</details>`
          : '';

        const attachmentsBlock = renderAttachmentsHtml(turn, { forPrint: false });

        const inlineImgCount = (turn.html.match(/<figure class="inline-figure">/g) || []).length;
        const totalTurnImgs = (turn.images ? turn.images.length : 0) + inlineImgCount;

        const cardMetaParts = [];
        if (turn.thoughtsHtml) {
          cardMetaParts.push(turn.thoughtsStepCount ? `${turn.thoughtsStepCount} steps` : 'thinking');
        }
        if (totalTurnImgs > 0) cardMetaParts.push(`${totalTurnImgs} img`);
        if (turn.files && turn.files.length) {
          cardMetaParts.push(`${turn.files.length} file${turn.files.length > 1 ? 's' : ''}`);
        }
        const cardMetaHtml = cardMetaParts.length
          ? `<span class="turn-meta-pill">${escapeHtml(cardMetaParts.join(' · '))}</span>`
          : '';

        return (
          `<details class="turn turn-${turn.role}" id="${turnId}" data-turn-role="${turn.role}" open>` +
          `<summary class="turn-head">` +
          `<span class="turn-chevron" aria-hidden="true">▸</span>` +
          `<span class="role-badge role-${turn.role}">${isUser ? 'User' : 'Gemini'}</span>` +
          `<span class="turn-preview"${previewTipAttr}>${escapeHtml(shortPreview)}</span>` +
          `<span class="turn-head-right">${cardMetaHtml}<span class="turn-index">#${idx + 1}</span></span>` +
          `</summary>` +
          `<div class="turn-content">` +
          (isUser ? attachmentsBlock : thoughtsBlock) +
          (turn.html ? `<div class="prose">${turn.html}</div>` : '') +
          (!isUser ? attachmentsBlock : '') +
          `</div>` +
          `</details>`
        );
      })
      .join('\n');

    return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(session.title)} | Gemini Full Session Archive</title>
<style>${getStandaloneArchiveCss()}
</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <div class="brand-block">
        <h1 class="session-title" tabindex="0" data-tip="${escapeHtml(session.title)}">${escapeHtml(session.title)}</h1>
        <div class="session-meta">
          <span>Exported ${escapeHtml(exportedReadable)}</span>
          <span>${session.stats.userTurns} User · ${session.stats.modelTurns} Gemini</span>
          <span>${session.stats.thinkingPanels} Thinking</span>
          <span>${session.stats.embeddedImages} Images</span>
          ${session.stats.attachedFiles ? `<span>${session.stats.attachedFiles} Files</span>` : ''}
          ${session.privacyScrubbed ? `<span class="clean-pill">Privacy Scrubbed</span>` : ''}
        </div>
      </div>
      <div class="controls" role="toolbar" aria-label="Archive controls">
        <div class="search-wrap">
          <label for="searchInput" class="sr-only">Filter conversation turns</label>
          <input type="search" id="searchInput" class="search-input" placeholder="Filter turns… (/)" data-tip="Filter turns by keyword" data-kbd="/">
        </div>
        <span class="filter-status" id="filterStatus" role="status" aria-live="polite"></span>
        <button type="button" class="tool-btn" id="toggleCardsBtn" data-tip="Collapse or expand all conversation turns" data-kbd="C">Collapse Cards</button>
        <button type="button" class="tool-btn" id="toggleThoughtsBtn"${hasThoughts ? ' data-tip="Collapse or expand all thinking panels" data-kbd="T"' : ' aria-disabled="true" data-tip="No thinking panels are present in this export"'}>Expand Thinking</button>
        <button type="button" class="tool-btn" id="toggleTocBtn" aria-expanded="true" data-tip="Show or hide the prompt index">Index</button>
        <button type="button" class="tool-btn" id="themeBtn" data-tip="Switch between dark and light reading themes">Light</button>
        <button type="button" class="tool-btn" id="printBtn" data-tip="Print in black-toner grayscale-safe layout or save as PDF">Print / PDF</button>
      </div>
    </div>
  </header>

  <div class="print-notice" id="printNotice" role="status" aria-live="polite" hidden>
    <div class="print-notice-inner">
      <span>Auto-print is blocked by this host’s security sandbox. Press <kbd>Ctrl+P</kbd> (or <kbd>Cmd+P</kbd> on Mac) to print or save as PDF.</span>
      <button type="button" class="tool-btn print-notice-close" id="printNoticeClose" aria-label="Dismiss print notice" data-tip="Dismiss notice" data-kbd="Esc">Dismiss ×</button>
    </div>
  </div>

  <div class="shell" id="shell">
    <aside class="toc" id="tocPanel" aria-label="Prompt index">
      <div class="toc-heading">Prompts (${promptNum})</div>
      ${tocItems.join('\n') || '<div style="font-size:12px;color:var(--text-muted);padding:4px;">No prompts indexed</div>'}
    </aside>
    <main class="stream" id="stream">
      <div class="empty-filter" id="emptyFilter" role="status" aria-live="polite">
        <p id="emptyFilterMsg">No turns match your filter.</p>
        <button type="button" class="tool-btn" id="clearFilterBtn">Clear filter</button>
      </div>
      ${turnsHtml}
    </main>
  </div>

  <div class="lightbox" id="lightbox" role="dialog" aria-modal="true" aria-label="Image preview">
    <button type="button" class="lightbox-close" id="lightboxClose" data-tip="Close preview" data-kbd="Esc">Close</button>
    <img id="lightboxImg" alt="">
  </div>

  <div class="ui-tooltip" id="uiTooltip" role="tooltip" aria-hidden="true"></div>

${serializeTelemetryScriptTag(session)}
<script>
${getStandaloneArchiveScript()}
<\/script>
</body>
</html>`;
  }
