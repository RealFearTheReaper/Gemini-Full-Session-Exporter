  // =========================================================================
  // 9. Standalone Offline HTML Archive Generator
  // =========================================================================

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
          ? `<details class="thinking-panel" open>` +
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
        <button type="button" class="tool-btn" id="toggleThoughtsBtn"${hasThoughts ? ' data-tip="Collapse or expand all thinking panels" data-kbd="T"' : ' aria-disabled="true" data-tip="No thinking panels are present in this export"'}>Collapse Thinking</button>
        <button type="button" class="tool-btn" id="toggleTocBtn" aria-expanded="true" data-tip="Show or hide the prompt index">Index</button>
        <button type="button" class="tool-btn" id="themeBtn" data-tip="Switch between dark and light reading themes">Light</button>
        <button type="button" class="tool-btn" id="printBtn" data-tip="Print in black-toner grayscale-safe layout or save as PDF">Print / PDF</button>
      </div>
    </div>
  </header>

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

<script>
${getStandaloneArchiveScript()}
<\/script>
</body>
</html>`;
  }
