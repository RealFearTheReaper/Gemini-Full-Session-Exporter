  // =========================================================================
  // 1. DOM & Shadow-DOM Traversal Helpers (Trusted Types Safe)
  // =========================================================================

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
      if (el.shadowRoot && el.id !== UI_ID) {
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
    if (el.id === UI_ID) return true;
    const tag = el.tagName.toLowerCase();

    const blockedTags = new Set([
      'script', 'style', 'noscript', 'template', 'iframe',
      'button', 'mat-icon', 'gem-icon', 'gem-icon-button',
      'mat-ripple', 'mat-progress-spinner', 'mat-progress-bar',
      'source-footnote', 'tts-control', 'message-actions',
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
