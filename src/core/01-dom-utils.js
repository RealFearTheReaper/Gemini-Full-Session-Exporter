  // =========================================================================
  // 1. DOM & Shadow-DOM Traversal Helpers (Trusted Types Safe)
  // =========================================================================

  const ICON_LIGATURE_RE = /^(?:link|open_in_new|arrow_outward|arrow_forward|arrow_right_alt|subdirectory_arrow_right|redo|undo|reply|help|help_outline|info|info_outline|expand_more|expand_less|chevron_right|chevron_left|keyboard_arrow_down|keyboard_arrow_up|keyboard_arrow_right|public|language|search|content_copy|check|close|more_vert|more_horiz|thumb_up|thumb_down|volume_up|auto_awesome|spark|edit|share|download)$/i;

  const ACTION_CHROME_LABEL_RE = /^(?:copy|copy code|copy table|copy response|copied|share|export to sheets|open in docs|open in colab|listen|read aloud|stop|good response|bad response|modify response|more|more options|show drafts|hide drafts|show thinking|hide thinking|retry|regenerate|edit|cancel|submit|send|google it|search google|double-check response|sources|view sources|show more|show less)$/i;

  const TOOL_APPROVAL_LABEL_RE = /^(?:don['’]t allow|allow once|allow for this chat|always allow|deny|take over task)$/i;

  function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
  }

  function queryAllDeep(root, selector, results = []) {
    if (!root || !root.querySelectorAll) return results;
    let matches;
    try {
      matches = root.querySelectorAll(selector);
    } catch {
      return results;
    }
    for (const el of matches) results.push(el);

    const all = root.querySelectorAll('*');
    for (const el of all) {
      if (el.shadowRoot && el.id !== UI_ID && el.id !== MODAL_HOST_ID) {
        queryAllDeep(el.shadowRoot, selector, results);
      }
    }
    return results;
  }

  function filterOutNested(elements) {
    const unique = Array.from(new Set(elements));
    return unique.filter(el => !unique.some(other => other !== el && other.contains(el)));
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  function cleanText(str) {
    return String(str ?? '')
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  function isIconLigatureText(str) {
    const t = String(str ?? '').trim();
    return Boolean(t) && ICON_LIGATURE_RE.test(t);
  }

  function isKnownActionChromeLabel(str) {
    const t = String(str ?? '').replace(/\s+/g, ' ').trim();
    return Boolean(t) && ACTION_CHROME_LABEL_RE.test(t);
  }

  function isToolApprovalLabel(str) {
    const t = String(str ?? '').replace(/\s+/g, ' ').trim();
    return Boolean(t) && TOOL_APPROVAL_LABEL_RE.test(t);
  }

  const ACTION_CHROME_TAGS = new Set([
    'message-actions', 'response-actions', 'tts-control',
    'thumb-up-button', 'thumb-down-button', 'copy-button', 'share-button',
  ]);

  const ACTION_CHROME_CLASS_RE = /\b(code-block-decoration|buttons-container|action-buttons|response-footer|model-response-footer|feedback-buttons|copy-button|edit-button|thoughts-header-button)\b/i;

  function extractCleanUiText(root, { stripQuestionMarkBadge = false, allowRootAriaHidden = false, skipActionChrome = false } = {}) {
    if (!root) return '';
    const skippedTags = new Set([
      'script', 'style', 'noscript', 'template', 'svg',
      'mat-icon', 'gem-icon', 'gem-icon-button', 'mat-ripple',
      'mat-progress-spinner', 'mat-progress-bar',
    ]);

    function walk(node, isRoot) {
      if (!node) return '';
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      if (node.id === UI_ID || node.id === MODAL_HOST_ID) return '';

      const tag = node.tagName.toLowerCase();
      if (skippedTags.has(tag)) return '';
      if (skipActionChrome && ACTION_CHROME_TAGS.has(tag)) return '';
      if (skipActionChrome && (tag === 'button' || node.getAttribute('role') === 'button')) {
        if (isToolApprovalLabel(extractCleanUiText(node))) return '';
      }

      if ((!isRoot || !allowRootAriaHidden) && node.getAttribute('aria-hidden') === 'true') {
        return '';
      }

      const cls = typeof node.className === 'string' ? node.className : '';
      if (skipActionChrome && ACTION_CHROME_CLASS_RE.test(cls)) {
        return '';
      }
      if (/\b(cdk-visually-hidden|visually-hidden|sr-only|screen-reader-model-response-label)\b/i.test(cls)) {
        return '';
      }
      if (/\b(material-icons|material-symbols|google-symbols)\b/i.test(cls)) {
        return '';
      }

      if (!isRoot && stripQuestionMarkBadge && node.children.length === 0) {
        const leaf = (node.textContent || '').trim();
        if (leaf === '?') return '';
      }

      if (!isRoot && node.children.length === 0 && isIconLigatureText(node.textContent || '')) {
        if (/\bicon\b/i.test(cls) || tag === 'i') return '';
      }

      if (tag === 'slot' && typeof node.assignedNodes === 'function') {
        const assigned = node.assignedNodes({ flatten: true });
        if (assigned && assigned.length > 0) {
          let slottedAcc = '';
          for (const ch of assigned) slottedAcc += walk(ch, false);
          return slottedAcc;
        }
      }

      const childHost = (node.shadowRoot && node.shadowRoot.childNodes.length > 0)
        ? node.shadowRoot
        : node;
      let acc = '';
      for (const ch of childHost.childNodes) {
        acc += walk(ch, false);
      }
      return acc;
    }

    const raw = walk(root, true).replace(/\s+/g, ' ').trim();
    if (!raw || isIconLigatureText(raw)) return '';
    return raw;
  }

  function extractCleanTurnPlainText(root) {
    if (!root) return '';
    const skippedTags = new Set([
      'script', 'style', 'noscript', 'template', 'svg',
      'mat-icon', 'gem-icon', 'gem-icon-button', 'mat-ripple',
      'mat-progress-spinner', 'mat-progress-bar',
    ]);
    const blockTags = new Set([
      'p', 'div', 'pre', 'code-block', 'li', 'ul', 'ol', 'tr', 'table',
      'blockquote', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    ]);

    function walk(node) {
      if (!node) return '';
      if (node.nodeType === Node.TEXT_NODE) return node.nodeValue || '';
      if (node.nodeType !== Node.ELEMENT_NODE) return '';
      if (node.id === UI_ID || node.id === MODAL_HOST_ID) return '';

      const tag = node.tagName.toLowerCase();
      if (tag === 'br') return '\n';
      if (skippedTags.has(tag) || ACTION_CHROME_TAGS.has(tag)) return '';
      if (node.getAttribute('aria-hidden') === 'true') return '';

      const cls = typeof node.className === 'string' ? node.className : '';
      if (ACTION_CHROME_CLASS_RE.test(cls)) return '';
      if (/\b(cdk-visually-hidden|visually-hidden|sr-only|screen-reader-model-response-label|material-icons|material-symbols|google-symbols)\b/i.test(cls)) {
        return '';
      }
      if ((tag === 'button' || node.getAttribute('role') === 'button') && isToolApprovalLabel(extractCleanUiText(node))) {
        return '';
      }
      if (node.children && node.children.length === 0 && isIconLigatureText(node.textContent || '') && (/\bicon\b/i.test(cls) || tag === 'i')) {
        return '';
      }

      const host = (node.shadowRoot && node.shadowRoot.childNodes.length > 0) ? node.shadowRoot : node;
      let inner = '';
      for (const ch of host.childNodes) inner += walk(ch);
      return blockTags.has(tag) ? `\n${inner}\n` : inner;
    }

    return cleanText(walk(root));
  }

  function formatExportTimestamp(isoStr, { dateOnly = false } = {}) {
    const d = new Date(isoStr);
    if (dateOnly) {
      return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
    }
    return d.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  }

  function isIgnoredChrome(el, { allowThoughts = false } = {}) {
    if (!el || el.nodeType !== Node.ELEMENT_NODE) return false;
    if (el.id === UI_ID || el.id === MODAL_HOST_ID) return true;
    const tag = el.tagName.toLowerCase();

    const blockedTags = new Set([
      'script', 'style', 'noscript', 'template', 'iframe',
      'button', 'mat-icon', 'gem-icon', 'gem-icon-button',
      'mat-ripple', 'mat-progress-spinner', 'mat-progress-bar',
      'tts-control', 'message-actions',
      'response-actions', 'thumb-up-button', 'thumb-down-button',
      'copy-button', 'share-button',
    ]);
    if (!allowThoughts) {
      blockedTags.add('model-thoughts');
      blockedTags.add('thought-content');
      blockedTags.add('spark-thinking-steps');
    }
    if (blockedTags.has(tag)) return true;

    if (el.getAttribute('aria-hidden') === 'true' && tag !== 'math') {
      if (!el.classList.contains('katex-mathml')) return true;
    }

    const cls = typeof el.className === 'string' ? el.className : '';
    if (
      /\b(cdk-visually-hidden|visually-hidden|sr-only|screen-reader-model-response-label|code-block-decoration|buttons-container|action-buttons|response-footer|model-response-footer|feedback-buttons|copy-button|edit-button|thoughts-header|thoughts-header-button|thinking-header|new-file-preview-file|file-preview-container)\b/i.test(cls)
    ) {
      return true;
    }
    if (!allowThoughts && /\b(thoughts-container|model-thoughts|spark-thinking-container|thinking-collapsible)\b/i.test(cls)) {
      return true;
    }

    return false;
  }

  async function copyTextToClipboard(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fallback below */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      Object.assign(ta.style, { position: 'fixed', top: '-9999px', left: '-9999px', opacity: '0' });
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return Boolean(ok);
    } catch {
      return false;
    }
  }
