  // =========================================================================
  // 10. Low-Density PDF Document Generator (Dark Default + Grayscale-Safe Light Mode)
  // =========================================================================

  function buildPrintablePdfHtml(session, filenameStem, prefs, { autoPrintOnLoad = false } = {}) {
    const isDark = prefs.pdfTheme !== 'light';
    const exportedReadable = formatExportTimestamp(session.exportedAt, {
      dateOnly: Boolean(session.privacyScrubbed && prefs.scrubTimestamps),
    });

    const turnsHtml = session.turns
      .map((turn, idx) => {
        const isUser = turn.role === 'user';
        const attachmentsBlock = renderAttachmentsHtml(turn, { forPrint: true });

        const thoughtsBlock = turn.thoughtsHtml
          ? `<div class="thinking-box">` +
            `<div class="thinking-heading">Thinking: ${escapeHtml(turn.thoughtsTitle || 'Gemini Thinking Process')}</div>` +
            `<div class="thinking-body">${turn.thoughtsHtml}</div>` +
            `</div>`
          : '';

        const cleanBodyHtml = (turn.html || '')
          .replace(/<button[^>]*data-copy-code[^>]*>.*?<\/button>/gi, '')
          .replace(/<span class="lmdx-elicitation-arrow"[^>]*>[\s\S]*?<\/span>/gi, '')
          .replace(/<button[^>]*class="lmdx-elicitation-card"[^>]*>([\s\S]*?)<\/button>/gi, '<div class="lmdx-elicitation-card">$1</div>')
          .replace(/<span class="expansion-def"[^>]*>[\s\S]*?<\/span>/gi, '');

        return (
          `<section class="turn-block ${isUser ? 'turn-user' : 'turn-gemini'}">` +
          `<div class="turn-header">` +
          `<span class="role-pill ${isUser ? 'role-user' : 'role-gemini'}">${isUser ? 'User' : 'Gemini'}</span>` +
          `<span class="turn-num">#${idx + 1}</span>` +
          `</div>` +
          (isUser ? attachmentsBlock : thoughtsBlock) +
          (cleanBodyHtml ? `<div class="prose">${cleanBodyHtml}</div>` : '') +
          (!isUser ? attachmentsBlock : '') +
          `</section>`
        );
      })
      .join('\n');

    const autoPrintScript = autoPrintOnLoad
      ? `<script>window.addEventListener('load', () => { setTimeout(() => { window.focus(); window.print(); }, 250); });<\/script>`
      : '';

    const themeVars = isDark
      ? `
    --page-bg: #111827; --surface: #1a2234; --user-bg: #182338; --thought-bg: #181c2e;
    --primary: #f1f5f9; --accent: #7dd3fc; --accent-border: #38bdf8;
    --thought: #c4b5fd; --thought-border: #5b4b8a; --border: #2e3a50;
    --text: #e2e8f0; --muted: #94a3b8; --code-head: #243047;
    --pill-user-bg: #162c46; --pill-gemini-bg: #231e3c;`
      : `
    --page-bg: #ffffff; --surface: #f8fafc; --user-bg: #f3f4f6; --thought-bg: #f9fafb;
    --primary: #111827; --accent: #111827; --accent-border: #111827;
    --thought: #1f2937; --thought-border: #6b7280; --border: #9ca3af;
    --text: #111827; --muted: #4b5563; --code-head: #e5e7eb;
    --pill-user-bg: #ffffff; --pill-gemini-bg: #ffffff;`;

    return `<!DOCTYPE html>
<html lang="en" data-pdf-theme="${isDark ? 'dark' : 'light'}">
<head>
<meta charset="UTF-8">
<title>${escapeHtml(filenameStem)}</title>
<style>
  :root {${themeVars}
  }
  @page {
    size: A4; margin: 22mm 24mm 22mm; background: var(--page-bg);
    @bottom-left {
      content: "${escapeHtml(session.title).replace(/\\/g, '\\\\').replace(/"/g, '\\"')}";
      font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
      font-size: 9pt; color: var(--muted);
    }
    @bottom-right {
      content: "Page " counter(page) " of " counter(pages);
      font-family: -apple-system, "Segoe UI", Roboto, Arial, sans-serif;
      font-size: 9pt; white-space: nowrap; color: var(--muted);
    }
  }
  @page :first { @bottom-left { content: none; } }
  *, *::before, *::after { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; background: var(--page-bg); color: var(--text); }
  body {
    font-family: -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    font-size: 11pt; line-height: 1.68; -webkit-print-color-adjust: exact; print-color-adjust: exact;
  }
  main.document-flow { max-width: 64ch; margin: 0 auto; }
  @media screen { body { padding: 32px 24px 56px; } }
  .print-tip-banner {
    max-width: 64ch; margin: 0 auto 20px; padding: 10px 14px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface); color: var(--muted);
    font-size: 9.5pt; line-height: 1.45;
  }
  @media print { .print-tip-banner { display: none !important; } }
  .doc-header { padding-bottom: 14px; margin-bottom: 26px; border-bottom: 2px solid var(--border); }
  h1 { font-size: 20pt; font-weight: 700; line-height: 1.25; margin: 0 0 8px 0; color: var(--primary); text-wrap: balance; }
  .doc-meta { font-size: 9.5pt; color: var(--muted); margin: 0; font-variant-numeric: tabular-nums; }
  .turn-block {
    margin-bottom: 26px; padding-bottom: 20px; border-bottom: 1px solid var(--border);
    break-inside: auto; page-break-inside: auto;
  }
  .turn-block:last-child { border-bottom: none; margin-bottom: 0; }
  .turn-user {
    background: var(--user-bg); border: 1px solid var(--border);
    border-left: 3.5px solid var(--accent-border); border-radius: 8px; padding: 14px 18px;
  }
  .turn-gemini { padding-left: 14px; border-left: 1.5px solid var(--border); }
  .turn-header { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; break-after: avoid; page-break-after: avoid; }
  .role-pill { display: inline-block; font-size: 9.5pt; font-weight: 700; padding: 2px 10px; border-radius: 999px; letter-spacing: 0.02em; }
  .role-user { background: var(--pill-user-bg); color: var(--accent); border: 1.5px solid var(--accent-border); }
  .role-gemini { background: var(--pill-gemini-bg); color: var(--thought); border: 1.5px dashed var(--thought-border); }
  .turn-num { font-size: 9.5pt; color: var(--muted); font-variant-numeric: tabular-nums; }
  .thinking-box {
    background: var(--thought-bg); border: 1px dashed var(--thought-border);
    border-left: 3px solid var(--thought-border); border-radius: 6px; padding: 9px 13px;
    margin: 0 0 16px 0; break-inside: auto;
  }
  .thinking-heading { font-size: 9.5pt; font-weight: 700; color: var(--thought); margin: 0 0 5px 0; break-after: avoid; }
  .thinking-body { font-size: 9.5pt; line-height: 1.48; color: var(--muted); }
  .spark-steps-list { margin: 0; padding-left: 18px; }
  .spark-step { margin-bottom: 3px; }
  .spark-step-dot { display: none; }
  .spark-step-body { display: inline; }
  .file-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
  .file-chip, .canvas-chip {
    display: inline-flex; align-items: center; gap: 6px; padding: 4px 9px;
    background: var(--surface); border: 1px solid var(--border); border-radius: 6px; font-size: 9.5pt;
  }
  .file-chip-badge, .canvas-chip-badge { font-size: 8.5pt; font-weight: 700; text-transform: uppercase; color: var(--accent); }
  .media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px; margin: 12px 0 16px; }
  figure { margin: 14px 0; break-inside: avoid; page-break-inside: avoid; }
  figure img { display: block; max-width: 100%; max-height: 420px; object-fit: contain; border-radius: 4px; border: 1px solid var(--border); }
  figcaption { font-size: 9pt; color: var(--muted); margin-top: 5px; }
  .inline-figure { margin: 16px auto; width: fit-content; max-width: 100%; text-align: center; }
  .inline-figure img { margin: 0 auto; border-radius: 10px; }
  .inline-figure figcaption { font-style: italic; text-align: center; max-width: 52ch; margin: 6px auto 0; }
  .prose p { margin: 0 0 14px 0; overflow-wrap: break-word; }
  .prose p:last-child { margin-bottom: 0; }
  .prose h1, .prose h2, .prose h3, .prose h4 { color: var(--primary); break-after: avoid; page-break-after: avoid; margin: 18px 0 8px; }
  .prose ul, .prose ol { margin: 0 0 14px 0; padding-left: 20px; }
  .prose li { margin-bottom: 5px; }
  .prose li > p { margin-bottom: 5px; }
  .prose li > p:last-child { margin-bottom: 0; }
  .prose blockquote { margin: 14px 0; padding: 9px 14px; border-left: 3px solid var(--accent-border); background: var(--surface); }
  .prose a { color: var(--accent); overflow-wrap: anywhere; }
  .prose code {
    font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 9.5pt;
    background: var(--surface); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere;
  }
  .source-chip {
    display: inline-block; padding: 0 7px; margin: 0 2px; border-radius: 999px;
    font-size: 8.5pt; line-height: 1.45; background: var(--surface);
    border: 1px solid var(--border); color: var(--muted); text-decoration: none; white-space: nowrap;
  }
  .expansion-term { border-bottom: 1.5px dotted var(--muted); text-underline-offset: 2px; }
  .expansion-mark { font-size: 0.72em; font-weight: 700; color: var(--accent); margin-left: 1px; vertical-align: super; }
  .expansion-def { display: none !important; }
  .lmdx-timeline { margin: 12px 0 18px; display: flex; flex-direction: column; }
  .lmdx-timeline-item { display: grid; grid-template-columns: 20px minmax(0, 1fr); gap: 10px; break-inside: avoid; page-break-inside: avoid; }
  .lmdx-timeline-rail { display: flex; flex-direction: column; align-items: center; }
  .lmdx-timeline-dot { width: 9px; height: 9px; border-radius: 999px; border: 1.8px solid var(--muted); background: var(--page-bg); margin-top: 5px; }
  .lmdx-timeline-item:not(:last-child) .lmdx-timeline-rail::after { content: ""; flex: 1 1 auto; width: 0; border-left: 1.8px dotted var(--border); margin-top: 3px; margin-bottom: -5px; }
  .lmdx-timeline-content { padding-bottom: 14px; min-width: 0; }
  .lmdx-timeline-item:last-child .lmdx-timeline-content { padding-bottom: 2px; }
  .lmdx-timeline-title, .lmdx-sequence-title { font-weight: 700; color: var(--primary); line-height: 1.35; }
  .lmdx-timeline-time, .lmdx-sequence-sub { font-style: italic; font-size: 9.5pt; color: var(--muted); margin: 1px 0 5px; }
  .lmdx-sequence { list-style: none !important; padding-left: 0 !important; margin: 12px 0 18px !important; display: flex; flex-direction: column; }
  .lmdx-sequence-item { display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 10px; margin: 0 !important; break-inside: avoid; page-break-inside: avoid; }
  .lmdx-sequence-rail { display: flex; flex-direction: column; align-items: center; }
  .lmdx-sequence-num { width: 19px; height: 19px; border-radius: 999px; border: 1.5px solid var(--accent-border); color: var(--accent); font-size: 8.5pt; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; margin-top: 2px; }
  .lmdx-sequence-item:not(:last-child) .lmdx-sequence-rail::after { content: ""; flex: 1 1 auto; width: 0; border-left: 1.5px dashed var(--border); margin-top: 3px; margin-bottom: -2px; }
  .lmdx-sequence-content { padding-bottom: 14px; min-width: 0; }
  .lmdx-elicitations { margin: 18px 0 4px; break-inside: avoid; page-break-inside: avoid; }
  .lmdx-elicitations-heading { font-weight: 700; color: var(--primary); margin: 0 0 8px; }
  .lmdx-elicitations-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; }
  .lmdx-elicitation-card { display: flex; flex-direction: column; justify-content: space-between; gap: 8px; padding: 9px 11px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); font-size: 9.5pt; line-height: 1.38; }
  .lmdx-elicitation-arrow { font-size: 9pt; color: var(--muted); }
  .prose-checkbox { color: var(--muted); margin-right: 3px; }
  .prose-checkbox.is-checked { color: var(--accent); }
  .prose-details { margin: 10px 0; padding: 8px 12px; background: var(--surface); border: 1px solid var(--border); border-radius: 6px; }
  .prose-line { margin: 0 0 5px; }
  .prose-line-strong { font-weight: 700; color: var(--primary); }
  .prose-line-italic { font-style: italic; color: var(--muted); }
  .code-card { margin: 14px 0; border: 1px solid var(--border); border-radius: 6px; overflow: hidden; background: var(--surface); }
  .code-card-head { padding: 4px 10px; background: var(--code-head); font-size: 9pt; font-family: ui-monospace, Consolas, monospace; color: var(--muted); }
  .code-card pre { margin: 0; padding: 10px 12px; font-size: 9.5pt; line-height: 1.5; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--text); }
  .code-card pre code { background: transparent; padding: 0; }
  .table-wrap { margin: 14px 0; }
  table { width: 100%; border-collapse: collapse; font-size: 10pt; }
  th, td { padding: 7px 9px; border: 1px solid var(--border); text-align: left; vertical-align: top; overflow-wrap: break-word; }
  th { background: var(--surface); font-weight: 700; color: var(--primary); }
  tr { break-inside: avoid; page-break-inside: avoid; }
</style>
</head>
<body>
  ${isDark ? `<div class="print-tip-banner">Tip: In Chrome's Save as PDF dialog, keep <strong>More settings &gt; Background graphics</strong> checked so dark-mode pages render cleanly.</div>` : ''}
  <main class="document-flow">
    <header class="doc-header">
      <h1>${escapeHtml(session.title)}</h1>
      <p class="doc-meta">Gemini Full Session Archive &middot; Exported ${escapeHtml(exportedReadable)} &middot; ${session.stats.userTurns} User &middot; ${session.stats.modelTurns} Gemini${session.stats.embeddedImages ? ` &middot; ${session.stats.embeddedImages} Images` : ''}${session.privacyScrubbed ? ' &middot; Privacy Scrubbed' : ''}</p>
    </header>
    ${turnsHtml}
  </main>
  ${autoPrintScript}
</body>
</html>`;
  }

  function exportAsPdf(session, filenameStem, prefs, setStatus, showFallbackAction) {
    return new Promise(resolve => {
      const printHtml = buildPrintablePdfHtml(session, filenameStem, prefs, { autoPrintOnLoad: false });
      const blob = new Blob([printHtml], { type: 'text/html;charset=utf-8' });
      const blobUrl = URL.createObjectURL(blob);

      const iframe = document.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      Object.assign(iframe.style, {
        position: 'fixed', width: '0', height: '0', border: '0',
        opacity: '0', pointerEvents: 'none', left: '-9999px', top: '0',
      });

      let settled = false;
      const cleanupIframe = () => {
        try { iframe.remove(); } catch { /* ignore */ }
      };

      const triggerTabFallback = () => {
        cleanupIframe();
        URL.revokeObjectURL(blobUrl);
        const tabHtml = buildPrintablePdfHtml(session, filenameStem, prefs, { autoPrintOnLoad: true });
        const tabBlob = new Blob([tabHtml], { type: 'text/html;charset=utf-8' });
        const tabUrl = URL.createObjectURL(tabBlob);
        const win = window.open(tabUrl, '_blank');
        if (win) {
          setStatus('Opened PDF print view');
          setTimeout(() => URL.revokeObjectURL(tabUrl), 60000);
          resolve(true);
        } else {
          setStatus('Popup blocked: click Open PDF View');
          if (typeof showFallbackAction === 'function') {
            showFallbackAction('Open PDF View', () => {
              window.open(tabUrl, '_blank');
              setTimeout(() => URL.revokeObjectURL(tabUrl), 60000);
            });
          }
          resolve(false);
        }
      };

      const failTimer = setTimeout(() => {
        if (!settled) {
          settled = true;
          triggerTabFallback();
        }
      }, 1800);

      iframe.onload = () => {
        if (settled) return;
        clearTimeout(failTimer);
        settled = true;
        try {
          const cw = iframe.contentWindow;
          if (!cw || !cw.document || !cw.document.body || !cw.document.body.textContent.trim()) {
            triggerTabFallback();
            return;
          }
          const origTitle = document.title;
          document.title = filenameStem;

          let restored = false;
          const restore = () => {
            if (restored) return;
            restored = true;
            document.title = origTitle;
            cleanupIframe();
            URL.revokeObjectURL(blobUrl);
          };

          cw.addEventListener('afterprint', restore, { once: true });
          window.addEventListener('afterprint', restore, { once: true });
          setTimeout(restore, 45000);

          cw.focus();
          cw.print();
          resolve(true);
        } catch {
          triggerTabFallback();
        }
      };

      iframe.onerror = () => {
        if (!settled) {
          clearTimeout(failTimer);
          settled = true;
          triggerTabFallback();
        }
      };

      iframe.src = blobUrl;
      document.body.appendChild(iframe);
    });
  }
