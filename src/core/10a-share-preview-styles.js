  // =========================================================================
  // 10A. Live Share Preview Styles, Trusted-Types Fragment Builder & Card DOM
  // =========================================================================

  const SPM_ALLOWED_HTML_TAGS = new Set([
    'a', 'b', 'blockquote', 'br', 'code', 'dd', 'del', 'details', 'div', 'dl', 'dt',
    'em', 'figcaption', 'figure', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i',
    'img', 'li', 'mark', 'ol', 'p', 'pre', 's', 'section', 'span', 'strong', 'sub',
    'summary', 'sup', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'time', 'tr',
    'u', 'ul', 'button',
  ]);
  const SPM_ALLOWED_MATH_TAGS = new Set([
    'math', 'mi', 'mn', 'mo', 'ms', 'mtext', 'mrow', 'mfrac', 'msqrt', 'mroot',
    'msub', 'msup', 'msubsup', 'mover', 'munder', 'munderover', 'mtable', 'mtr',
    'mtd', 'mspace', 'annotation', 'semantics',
  ]);
  const SPM_VOID_TAGS = new Set(['br', 'hr', 'img']);
  const SPM_ALLOWED_ATTRS = new Set([
    'class', 'id', 'href', 'target', 'rel', 'src', 'alt', 'loading', 'tabindex',
    'role', 'aria-label', 'aria-hidden', 'aria-expanded', 'aria-pressed', 'aria-disabled',
    'data-tip', 'data-kbd', 'data-has-def', 'data-copy-code', 'data-copy-prompt',
    'data-lightbox-img', 'hidden', 'open', 'encoding', 'type',
  ]);

  function decodeXmlEntities(str) {
    return String(str || '')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&');
  }

  function isSafeFragmentUrl(attrName, value) {
    const v = String(value || '').trim();
    if (!v) return false;
    if (attrName === 'href') return /^(?:https?:|mailto:|#)/i.test(v);
    if (attrName === 'src') return /^(?:data:image\/|https?:|blob:)/i.test(v);
    return true;
  }

  function mountSafeHtmlFragment(container, htmlStr) {
    while (container.firstChild) container.removeChild(container.firstChild);
    const input = String(htmlStr || '');
    if (!input) return container;

    const stack = [{ node: container, tag: '#root', mathDepth: 0 }];
    const tokenRe = /<\/?([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z0-9:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*\/?>|<!--[\s\S]*?-->/g;
    const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let lastIdx = 0;
    let m;

    const appendText = raw => {
      if (!raw) return;
      stack[stack.length - 1].node.appendChild(document.createTextNode(decodeXmlEntities(raw)));
    };

    while ((m = tokenRe.exec(input)) !== null) {
      if (m.index > lastIdx) appendText(input.slice(lastIdx, m.index));
      lastIdx = tokenRe.lastIndex;
      const full = m[0];
      if (full.startsWith('<!--')) continue;

      const isClose = full.startsWith('</');
      const tag = m[1].toLowerCase();
      if (isClose) {
        for (let i = stack.length - 1; i >= 1; i--) {
          if (stack[i].tag === tag) {
            stack.length = i;
            break;
          }
        }
        continue;
      }

      const parentFrame = stack[stack.length - 1];
      const inMath = parentFrame.mathDepth > 0 || tag === 'math';
      const allowed = inMath ? SPM_ALLOWED_MATH_TAGS.has(tag) : SPM_ALLOWED_HTML_TAGS.has(tag);
      if (!allowed) continue;

      const el = (inMath && typeof document.createElementNS === 'function')
        ? document.createElementNS('http://www.w3.org/1998/Math/MathML', tag)
        : document.createElement(tag);

      const rawAttrs = m[2] || '';
      attrRe.lastIndex = 0;
      let am;
      while ((am = attrRe.exec(rawAttrs)) !== null) {
        const attrName = am[1].toLowerCase();
        if (attrName.startsWith('on') || !SPM_ALLOWED_ATTRS.has(attrName)) continue;
        const val = am[2] !== undefined ? am[2] : (am[3] !== undefined ? am[3] : (am[4] !== undefined ? am[4] : ''));
        const decodedVal = decodeXmlEntities(val);
        if ((attrName === 'href' || attrName === 'src') && !isSafeFragmentUrl(attrName, decodedVal)) continue;
        el.setAttribute(attrName, decodedVal);
      }
      if (tag === 'button' && !el.hasAttribute('type')) el.setAttribute('type', 'button');

      parentFrame.node.appendChild(el);
      const selfClosing = full.endsWith('/>') || SPM_VOID_TAGS.has(tag);
      if (!selfClosing) {
        stack.push({ node: el, tag, mathDepth: inMath ? parentFrame.mathDepth + 1 : 0 });
      }
    }
    if (lastIdx < input.length) appendText(input.slice(lastIdx));
    return container;
  }

  function getSharePreviewArchiveScopedCss() {
    return getStandaloneArchiveCss()
      .replace(/:root\s*\{/g, ':host, .spm-dialog {')
      .replace(/\[data-theme="light"\]\s*\{/g, ':host([data-theme="light"]), .spm-dialog[data-theme="light"] {');
  }

  function getSharePreviewModalCss() {
    return `
      :host {
        display: block; color-scheme: dark;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      }
      * { box-sizing: border-box; }
      .spm-dialog, .ui-tooltip, .lightbox {
        font-family: var(--font-sans); font-size: 15px; line-height: 1.65;
        letter-spacing: normal; text-transform: none; text-align: left; color: var(--text);
      }
      .spm-backdrop {
        position: fixed; inset: 0; z-index: 2147483647;
        background: rgba(6, 9, 16, 0.78); backdrop-filter: blur(6px); -webkit-backdrop-filter: blur(6px);
        display: flex; align-items: center; justify-content: center; padding: 16px;
      }
      .spm-dialog {
        width: min(1180px, 100%); height: min(90vh, 920px); max-width: 100%;
        display: flex; flex-direction: column; overflow: hidden;
        background: var(--bg); color: var(--text); border: 1px solid var(--border);
        border-radius: 14px; box-shadow: 0 24px 64px rgba(0, 0, 0, 0.62);
      }
      .spm-header {
        flex: 0 0 auto; padding: 12px 16px; background: var(--surface);
        border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 9px;
      }
      .spm-title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
      .spm-title-block { min-width: 0; flex: 1 1 auto; }
      .spm-title-line { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .spm-title { margin: 0; font-size: 16px; font-weight: 700; line-height: 1.25; }
      .spm-ttl-pill {
        font-size: 11px; font-weight: 700; padding: 2px 8px; border-radius: 999px;
        border: 1px solid var(--accent); color: var(--accent);
        background: color-mix(in oklch, var(--accent) 14%, transparent); font-variant-numeric: tabular-nums;
      }
      .spm-sub { margin: 3px 0 0; font-size: 12.5px; color: var(--text-muted); line-height: 1.4; }
      .spm-controls-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
      .spm-kpis {
        display: inline-flex; flex-wrap: wrap; align-items: center; gap: 4px 10px;
        font-size: 12px; font-weight: 600; color: var(--text); font-variant-numeric: tabular-nums;
        padding: 4px 10px; border-radius: 8px; background: var(--surface-2); border: 1px solid var(--border);
      }
      .spm-kpis .spm-kpi-muted { color: var(--text-muted); font-weight: 500; }
      .spm-spacer { flex: 1 1 auto; min-width: 4px; }
      .spm-pill-btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        min-height: 30px; padding: 5px 10px; border-radius: 8px;
        border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
        font-family: inherit; font-size: 12px; font-weight: 600; line-height: 1.2;
        cursor: pointer; white-space: nowrap; user-select: none;
        transition: background 120ms ease-out, border-color 120ms ease-out, opacity 120ms ease-out;
      }
      .spm-pill-btn:hover:not([aria-disabled="true"]):not(:disabled) { border-color: var(--accent); }
      .spm-pill-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
      .spm-pill-btn[aria-pressed="true"].spm-safe {
        background: oklch(0.36 0.12 158); border-color: oklch(0.66 0.15 158); color: oklch(0.98 0.01 158);
      }
      .spm-pill-btn[aria-pressed="true"].spm-think {
        background: color-mix(in oklch, var(--accent-thought) 22%, var(--surface-2));
        border-color: var(--accent-thought); color: var(--text);
      }
      .spm-pill-btn[aria-disabled="true"], .spm-pill-btn:disabled { opacity: 0.45; cursor: not-allowed; }
      .spm-btn-primary {
        background: oklch(0.56 0.19 258); border-color: oklch(0.68 0.16 258); color: oklch(0.98 0.005 255);
      }
      .spm-btn-primary:hover:not([aria-disabled="true"]):not(:disabled) { background: oklch(0.50 0.20 258); }
      .spm-btn-danger {
        color: oklch(0.84 0.11 25); border-color: oklch(0.56 0.14 25);
        background: oklch(0.28 0.07 25 / 0.55);
      }
      .spm-btn-danger:hover:not([aria-disabled="true"]):not(:disabled) {
        background: oklch(0.36 0.11 25); border-color: oklch(0.70 0.16 25);
      }
      .spm-icon-close { min-width: 30px; padding: 4px 8px; font-size: 16px; line-height: 1; }
      .spm-batch-bar {
        display: none; flex: 0 0 auto; align-items: center; flex-wrap: wrap; gap: 8px;
        padding: 8px 16px; background: color-mix(in oklch, var(--accent) 16%, var(--surface));
        border-bottom: 1px solid color-mix(in oklch, var(--accent) 45%, var(--border));
        font-size: 12.5px; font-weight: 600; font-variant-numeric: tabular-nums;
      }
      .spm-batch-bar.open { display: flex; }
      .spm-body {
        flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
        background: var(--bg); padding: 16px;
      }
      .spm-shell {
        max-width: 1120px; margin: 0 auto; display: grid;
        grid-template-columns: 224px minmax(0, 1fr); gap: 18px; align-items: start;
      }
      .spm-shell.toc-hidden { grid-template-columns: minmax(0, 1fr); }
      .spm-shell.toc-hidden .toc { display: none; }
      .spm-shell .toc { position: sticky; top: 0; max-height: calc(90vh - 220px); }
      .spm-card {
        background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
        overflow: hidden; scroll-margin-top: 12px;
      }
      .spm-card.turn-user {
        background: var(--surface-user);
        border-color: color-mix(in oklch, var(--accent) 32%, var(--border));
        border-left: 3px solid var(--accent);
      }
      .spm-card.is-selected {
        box-shadow: 0 0 0 2px color-mix(in oklch, var(--accent) 70%, transparent);
        border-color: var(--accent);
      }
      .spm-card-bar {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
        gap: 6px 10px; padding: 8px 12px;
        background: color-mix(in oklch, var(--surface-2) 60%, transparent);
        border-bottom: 1px solid color-mix(in oklch, var(--border) 60%, transparent);
      }
      .spm-card-left { display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1 1 auto; }
      .spm-card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; flex: 0 0 auto; }
      .spm-select-label {
        display: inline-flex; align-items: center; gap: 7px; cursor: pointer;
        padding: 2px 4px; border-radius: 6px; user-select: none; min-height: 28px;
      }
      .spm-select-label input[type="checkbox"] {
        width: 16px; height: 16px; accent-color: var(--accent); cursor: pointer; margin: 0;
      }
      .spm-preview-snippet {
        min-width: 0; flex: 1 1 120px; font-size: 12px; color: var(--text-muted);
        white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
      }
      .spm-card-body { padding: 12px 18px 16px; }
      .spm-card.is-collapsed .spm-card-body { display: none; }
      .spm-ghost-row {
        display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
        gap: 8px; padding: 8px 12px; border-radius: 10px;
        border: 1px dashed var(--border); background: color-mix(in oklch, var(--surface) 55%, transparent);
        color: var(--text-muted); font-size: 12px;
      }
      .spm-ghost-label { min-width: 0; flex: 1 1 180px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .spm-empty-card {
        padding: 36px 20px; text-align: center; background: var(--surface);
        border: 1px dashed var(--border); border-radius: var(--radius);
        display: flex; flex-direction: column; align-items: center; gap: 12px;
      }
      .spm-empty-card h3 { margin: 0; font-size: 15px; }
      .spm-empty-card p { margin: 0; max-width: 48ch; font-size: 13px; color: var(--text-muted); }
      .spm-empty-actions { display: flex; flex-wrap: wrap; gap: 8px; justify-content: center; }
      .spm-footer {
        flex: 0 0 auto; padding: 10px 16px; background: var(--surface);
        border-top: 1px solid var(--border); display: flex; flex-wrap: wrap;
        align-items: center; justify-content: space-between; gap: 8px 12px;
      }
      .spm-footer-status {
        font-size: 12.5px; color: var(--text-muted); min-width: 0; flex: 1 1 180px;
        font-variant-numeric: tabular-nums; overflow-wrap: anywhere;
      }
      .spm-footer-status.is-error { color: oklch(0.76 0.17 25); font-weight: 600; }
      .spm-footer-status.is-ok { color: oklch(0.76 0.15 158); font-weight: 600; }
      .spm-footer-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .spm-dialog[data-theme="light"] .spm-btn-danger {
        color: oklch(0.45 0.18 25); border-color: oklch(0.65 0.14 25); background: oklch(0.95 0.03 25);
      }
      .spm-dialog[data-theme="light"] .spm-pill-btn[aria-pressed="true"].spm-safe { color: oklch(0.98 0.01 158); }
      .ui-tooltip { position: fixed; z-index: 2147483647; font-size: 12px; line-height: 1.4; }
      .lightbox { z-index: 2147483647; }
      @media (max-width: 900px) {
        .spm-shell { grid-template-columns: minmax(0, 1fr); }
        .spm-shell .toc { display: none; position: static; max-height: 240px; margin-bottom: 10px; }
        .spm-shell.toc-mobile-open .toc { display: block; }
      }
      @media (max-width: 640px) {
        .spm-backdrop { padding: 0; }
        .spm-dialog { width: 100vw; height: 100dvh; border-radius: 0; border: 0; }
        .spm-header { padding: 8px 10px; gap: 6px; }
        .spm-sub { font-size: 11.5px; line-height: 1.3; margin-top: 2px; }
        .spm-controls-row { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; gap: 6px; padding-bottom: 2px; }
        .spm-controls-row::-webkit-scrollbar { display: none; }
        .spm-controls-row > * { flex: 0 0 auto; }
        .spm-controls-row .spm-kpis { flex-wrap: nowrap; width: max-content; white-space: nowrap; font-size: 11.5px; }
        .spm-controls-row .spm-spacer { display: none; }
        .spm-batch-bar { padding: 6px 10px; gap: 6px; flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
        .spm-batch-bar::-webkit-scrollbar { display: none; }
        .spm-batch-bar > * { flex: 0 0 auto; }
        .spm-footer { padding: 8px 10px; gap: 6px; }
        .spm-footer-status { flex: 1 1 100%; font-size: 11.5px; }
        .spm-footer-status:empty { display: none; }
        .spm-body { padding: 10px 10px 18px; }
        .spm-card-body { padding: 10px 12px 14px; }
        .spm-preview-snippet { display: none; }
        .spm-footer-actions { width: 100%; justify-content: flex-end; gap: 6px; }
        .spm-footer-actions .spm-pill-btn { padding: 6px 10px; font-size: 12px; }
      }
      @media (pointer: coarse) {
        .spm-pill-btn, .spm-icon-close, .spm-select-label { min-height: 44px; min-width: 44px; }
        .spm-select-label input[type="checkbox"] { width: 20px; height: 20px; }
        .copy-code-btn, .lightbox-close { min-height: 44px; padding: 10px 14px; }
      }
      @media (prefers-reduced-motion: reduce) {
        * { transition: none !important; scroll-behavior: auto !important; }
      }
    `;
  }

  function makeSpmBtn(label, { cls = 'spm-pill-btn', tip = '', kbd = '', ariaLabel = '' } = {}) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    if (ariaLabel) b.setAttribute('aria-label', ariaLabel);
    if (tip) b.setAttribute('data-tip', tip);
    if (kbd) b.setAttribute('data-kbd', kbd);
    return b;
  }

  function formatKbLabel(bytes) {
    const kb = Math.max(1, Math.round((Number(bytes) || 0) / 1024));
    return `~${kb.toLocaleString()} KB`;
  }

  function closeExistingSharePreviewModal() {
    const prev = document.getElementById(MODAL_HOST_ID);
    if (prev && typeof prev.__gfseCleanup === 'function') prev.__gfseCleanup(false);
    else if (prev) prev.remove();
  }

  function createSpmTooltipController(shadow, tooltipEl) {
    let tipTimer = null;
    let tipHideTimer = null;
    let tipTrigger = null;
    let tipLastClosed = 0;

    const resolveTip = trigger => {
      if (!trigger) return '';
      const d = trigger.getAttribute('data-tip');
      if (d) return d;
      const def = trigger.querySelector ? trigger.querySelector('.expansion-def') : null;
      return def ? (def.textContent || '').trim() : '';
    };

    const position = trigger => {
      const rects = trigger.getClientRects ? trigger.getClientRects() : null;
      const rect = (rects && rects.length > 0) ? rects[0] : trigger.getBoundingClientRect();
      const tipRect = tooltipEl.getBoundingClientRect();
      let top = rect.bottom + 8;
      if (top + tipRect.height > window.innerHeight - 8) top = Math.max(8, rect.top - tipRect.height - 8);
      let left = rect.left + (rect.width - tipRect.width) / 2;
      left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));
      tooltipEl.style.top = `${Math.round(top)}px`;
      tooltipEl.style.left = `${Math.round(left)}px`;
    };

    const hide = immediate => {
      clearTimeout(tipTimer);
      clearTimeout(tipHideTimer);
      const closeNow = () => {
        if (tipTrigger) { tipTrigger.removeAttribute('aria-describedby'); tipTrigger = null; }
        tooltipEl.classList.remove('open');
        tooltipEl.setAttribute('aria-hidden', 'true');
        tipLastClosed = Date.now();
      };
      if (immediate) closeNow();
      else tipHideTimer = setTimeout(closeNow, 100);
    };

    const show = (trigger, immediate) => {
      if (trigger && trigger.classList && (trigger.classList.contains('turn-preview') || trigger.classList.contains('spm-preview-snippet'))) {
        const parentCard = trigger.closest('.spm-card');
        if (parentCard && !parentCard.classList.contains('is-collapsed')) return;
      }
      const text = resolveTip(trigger);
      if (!text) return;
      clearTimeout(tipTimer);
      clearTimeout(tipHideTimer);
      const kbd = trigger.getAttribute('data-kbd') || '';
      const instant = immediate || (Date.now() - tipLastClosed < 320);
      const openNow = () => {
        if (tipTrigger && tipTrigger !== trigger) tipTrigger.removeAttribute('aria-describedby');
        tipTrigger = trigger;
        tooltipEl.textContent = '';
        const span = document.createElement('span');
        span.textContent = text;
        tooltipEl.appendChild(span);
        if (kbd) {
          const kEl = document.createElement('kbd');
          kEl.textContent = kbd;
          tooltipEl.appendChild(kEl);
        }
        tooltipEl.dataset.instant = instant ? 'true' : 'false';
        tooltipEl.setAttribute('aria-hidden', 'false');
        tooltipEl.classList.add('open');
        position(trigger);
        trigger.setAttribute('aria-describedby', tooltipEl.id);
      };
      if (instant) openNow();
      else tipTimer = setTimeout(openNow, 260);
    };

    shadow.addEventListener('pointerover', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-tip], [data-has-def]') : null;
      if (t && e.pointerType !== 'touch' && t !== tipTrigger) show(t, false);
    });
    shadow.addEventListener('pointerout', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-tip], [data-has-def]') : null;
      const rel = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip], [data-has-def]') : null;
      if (t && t === tipTrigger && rel !== t && e.relatedTarget !== tooltipEl) hide(false);
    });
    tooltipEl.addEventListener('pointerenter', () => clearTimeout(tipHideTimer));
    tooltipEl.addEventListener('pointerleave', () => hide(false));
    shadow.addEventListener('focusin', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-tip], [data-has-def]') : null;
      if (t && t.matches && t.matches(':focus-visible')) show(t, true);
    });
    shadow.addEventListener('focusout', () => hide(true));
    const onScrollDismiss = () => hide(true);
    shadow.addEventListener('scroll', onScrollDismiss, { passive: true, capture: true });
    shadow.addEventListener('wheel', onScrollDismiss, { passive: true });
    window.addEventListener('scroll', onScrollDismiss, { passive: true, capture: true });
    window.addEventListener('wheel', onScrollDismiss, { passive: true });

    return {
      show,
      hide,
      isOpen: () => tooltipEl.classList.contains('open'),
      getActiveTrigger: () => tipTrigger,
      destroy: () => {
        clearTimeout(tipTimer);
        clearTimeout(tipHideTimer);
        window.removeEventListener('scroll', onScrollDismiss, { capture: true });
        window.removeEventListener('wheel', onScrollDismiss);
      },
    };
  }

  function buildSpmStreamCardDom({
    turn, origIdx, keptPos, isSelected, isCollapsed, pairIndices,
    onSelectClick, onRemovePair, onDelete, onToggleCollapse,
  }) {
    const isUser = turn.role === 'user';
    const card = document.createElement('article');
    card.id = `spm-turn-${keptPos + 1}`;
    card.className = `spm-card ${isUser ? 'turn-user' : 'turn-model'}${isSelected ? ' is-selected' : ''}${isCollapsed ? ' is-collapsed' : ''}`;
    card.dataset.origIdx = String(origIdx);

    const bar = document.createElement('div');
    bar.className = 'spm-card-bar';
    const left = document.createElement('div');
    left.className = 'spm-card-left';
    const selLabel = document.createElement('label');
    selLabel.className = 'spm-select-label';
    selLabel.setAttribute('data-tip', 'Select card (Shift+Click for range)');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'spm-card-check';
    cb.checked = Boolean(isSelected);
    cb.setAttribute('aria-label', `Select ${isUser ? 'User' : 'Gemini'} card #${keptPos + 1}`);
    cb.addEventListener('click', e => onSelectClick(e, cb.checked));
    const badge = document.createElement('span');
    badge.className = `role-badge role-${turn.role}`;
    badge.textContent = isUser ? 'User' : 'Gemini';
    const idxEl = document.createElement('span');
    idxEl.className = 'turn-index';
    idxEl.textContent = `#${keptPos + 1}`;
    selLabel.append(cb, badge, idxEl);
    const snippet = document.createElement('span');
    snippet.className = 'spm-preview-snippet turn-preview';
    const rawPreview = String(turn.plainText || turn.thoughtsTitle || '').replace(/\s+/g, ' ').trim();
    snippet.textContent = rawPreview.slice(0, 72) + (rawPreview.length > 72 ? '\u2026' : '');
    if (isCollapsed && rawPreview.length > 72) snippet.setAttribute('data-tip', rawPreview.slice(0, 240));
    left.append(selLabel, snippet);

    const actions = document.createElement('div');
    actions.className = 'spm-card-actions';
    if (isUser && pairIndices.length > 1) {
      const pairBtn = makeSpmBtn('Remove Pair', { cls: 'spm-pill-btn', tip: 'Remove this prompt and its paired Gemini reply' });
      pairBtn.addEventListener('click', onRemovePair);
      actions.appendChild(pairBtn);
    }
    const delBtn = makeSpmBtn('Delete', { cls: 'spm-pill-btn spm-btn-danger', tip: 'Remove this card from shared HTML' });
    delBtn.addEventListener('click', onDelete);
    const colBtn = makeSpmBtn(isCollapsed ? '\u25b8' : '\u25be', {
      cls: 'spm-pill-btn spm-icon-close',
      ariaLabel: isCollapsed ? `Expand card #${keptPos + 1}` : `Collapse card #${keptPos + 1}`,
      tip: isCollapsed ? 'Expand card body' : 'Collapse card body',
    });
    colBtn.setAttribute('aria-expanded', isCollapsed ? 'false' : 'true');
    colBtn.addEventListener('click', onToggleCollapse);
    actions.append(delBtn, colBtn);
    bar.append(left, actions);

    const cBody = document.createElement('div');
    cBody.className = 'spm-card-body';
    const attachHtml = renderAttachmentsHtml(turn, { forPrint: false });
    if (isUser && attachHtml) {
      const aWrap = document.createElement('div');
      mountSafeHtmlFragment(aWrap, attachHtml);
      cBody.appendChild(aWrap);
    }
    if (!isUser && turn.thoughtsHtml) {
      const tp = document.createElement('details');
      tp.className = 'thinking-panel';
      tp.open = false;
      const ts = document.createElement('summary');
      ts.className = 'thinking-summary';
      const tc = document.createElement('span');
      tc.className = 'thinking-chevron';
      tc.setAttribute('aria-hidden', 'true');
      tc.textContent = '\u25b8';
      const tt = document.createElement('span');
      tt.className = 'thinking-title';
      tt.textContent = turn.thoughtsTitle || 'Gemini Thinking Process';
      const tm = document.createElement('span');
      tm.className = 'thinking-meta';
      const wc = turn.thoughtsText ? turn.thoughtsText.split(/\s+/).filter(Boolean).length : 0;
      tm.textContent = turn.thoughtsStepCount ? `${turn.thoughtsStepCount} steps \u00b7 ${wc.toLocaleString()} words` : `${wc.toLocaleString()} words`;
      ts.append(tc, tt, tm);
      const tb = document.createElement('div');
      tb.className = 'thinking-body prose';
      mountSafeHtmlFragment(tb, turn.thoughtsHtml);
      tp.append(ts, tb);
      cBody.appendChild(tp);
    }
    if (turn.html) {
      const prose = document.createElement('div');
      prose.className = 'prose';
      mountSafeHtmlFragment(prose, turn.html);
      cBody.appendChild(prose);
    }
    if (!isUser && attachHtml) {
      const aWrap = document.createElement('div');
      mountSafeHtmlFragment(aWrap, attachHtml);
      cBody.appendChild(aWrap);
    }
    card.append(bar, cBody);
    return card;
  }
