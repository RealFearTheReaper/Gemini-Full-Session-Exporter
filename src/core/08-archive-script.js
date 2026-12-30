  // =========================================================================
  // 8. Standalone Offline HTML Archive Runtime Script
  // =========================================================================

  function getStandaloneArchiveScript() {
    return `(() => {
  const htmlEl = document.documentElement;
  const themeBtn = document.getElementById('themeBtn');
  const toggleCardsBtn = document.getElementById('toggleCardsBtn');
  const toggleThoughtsBtn = document.getElementById('toggleThoughtsBtn');
  const toggleTocBtn = document.getElementById('toggleTocBtn');
  const printBtn = document.getElementById('printBtn');
  const printNotice = document.getElementById('printNotice');
  const printNoticeClose = document.getElementById('printNoticeClose');
  const searchInput = document.getElementById('searchInput');
  const filterStatus = document.getElementById('filterStatus');
  const emptyFilter = document.getElementById('emptyFilter');
  const emptyFilterMsg = document.getElementById('emptyFilterMsg');
  const clearFilterBtn = document.getElementById('clearFilterBtn');
  const shell = document.getElementById('shell');
  const lightbox = document.getElementById('lightbox');
  const lightboxImg = document.getElementById('lightboxImg');
  const lightboxClose = document.getElementById('lightboxClose');
  const tooltipEl = document.getElementById('uiTooltip');

  const totalTurns = document.querySelectorAll('details.turn').length;
  const TIP_SELECTOR = '[data-tip], [data-has-def]';

  let tipTimer = null;
  let tipHideTimer = null;
  let tipActiveTrigger = null;
  let tipLastClosedAt = 0;

  async function copyArchiveText(text) {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* sandbox fallback below */ }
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

  function resolveTriggerTipText(trigger) {
    if (!trigger) return '';
    const direct = trigger.getAttribute('data-tip');
    if (direct) return direct;
    const defEl = trigger.querySelector ? trigger.querySelector('.expansion-def') : null;
    return defEl ? (defEl.textContent || '').trim() : '';
  }

  function positionTooltip(trigger) {
    const rects = trigger.getClientRects ? trigger.getClientRects() : null;
    const rect = (rects && rects.length > 0) ? rects[0] : trigger.getBoundingClientRect();
    const tipRect = tooltipEl.getBoundingClientRect();
    const gap = 8;
    let top = rect.bottom + gap;
    if (top + tipRect.height > window.innerHeight - 8) {
      top = Math.max(8, rect.top - tipRect.height - gap);
    }
    let left = rect.left + (rect.width - tipRect.width) / 2;
    left = Math.max(8, Math.min(left, window.innerWidth - tipRect.width - 8));
    tooltipEl.style.top = Math.round(top) + 'px';
    tooltipEl.style.left = Math.round(left) + 'px';
  }

  function showTooltip(trigger, immediate) {
    if (trigger && trigger.classList && trigger.classList.contains('turn-preview')) {
      const parentTurn = trigger.closest('details.turn');
      if (parentTurn && parentTurn.open) return;
    }
    const text = resolveTriggerTipText(trigger);
    if (!text) return;
    clearTimeout(tipTimer);
    clearTimeout(tipHideTimer);

    const kbd = trigger.getAttribute('data-kbd') || '';
    const instant = immediate || (Date.now() - tipLastClosedAt < 320);

    const openNow = () => {
      if (tipActiveTrigger && tipActiveTrigger !== trigger) {
        tipActiveTrigger.removeAttribute('aria-describedby');
      }
      tipActiveTrigger = trigger;
      tooltipEl.textContent = '';
      const span = document.createElement('span');
      span.textContent = text;
      tooltipEl.appendChild(span);
      if (kbd) {
        const kbdEl = document.createElement('kbd');
        kbdEl.textContent = kbd;
        tooltipEl.appendChild(kbdEl);
      }
      tooltipEl.dataset.instant = instant ? 'true' : 'false';
      tooltipEl.setAttribute('aria-hidden', 'false');
      tooltipEl.classList.add('open');
      positionTooltip(trigger);
      trigger.setAttribute('aria-describedby', 'uiTooltip');
    };

    if (instant) openNow();
    else tipTimer = setTimeout(openNow, 260);
  }

  function hideTooltip(immediate) {
    clearTimeout(tipTimer);
    clearTimeout(tipHideTimer);
    const closeNow = () => {
      if (tipActiveTrigger) {
        tipActiveTrigger.removeAttribute('aria-describedby');
        tipActiveTrigger = null;
      }
      tooltipEl.classList.remove('open');
      tooltipEl.setAttribute('aria-hidden', 'true');
      tipLastClosedAt = Date.now();
    };
    if (immediate) closeNow();
    else tipHideTimer = setTimeout(closeNow, 110);
  }

  document.addEventListener('pointerover', e => {
    const trigger = e.target && e.target.closest ? e.target.closest(TIP_SELECTOR) : null;
    if (trigger && e.pointerType !== 'touch' && trigger !== tipActiveTrigger) showTooltip(trigger, false);
  });
  document.addEventListener('pointerout', e => {
    const trigger = e.target && e.target.closest ? e.target.closest(TIP_SELECTOR) : null;
    const rel = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest(TIP_SELECTOR) : null;
    if (trigger && trigger === tipActiveTrigger && rel !== trigger && e.relatedTarget !== tooltipEl) hideTooltip(false);
  });
  tooltipEl.addEventListener('pointerenter', () => clearTimeout(tipHideTimer));
  tooltipEl.addEventListener('pointerleave', () => hideTooltip(false));
  document.addEventListener('focusin', e => {
    const trigger = e.target && e.target.closest ? e.target.closest(TIP_SELECTOR) : null;
    if (trigger && trigger.matches(':focus-visible')) showTooltip(trigger, true);
  });
  document.addEventListener('focusout', () => hideTooltip(true));
  window.addEventListener('scroll', () => hideTooltip(true), { passive: true, capture: true });
  window.addEventListener('wheel', () => hideTooltip(true), { passive: true });

  let savedTheme = null;
  try { savedTheme = localStorage.getItem('gemini_archive_theme'); } catch {}
  if (savedTheme === 'light' || savedTheme === 'dark') htmlEl.setAttribute('data-theme', savedTheme);
  function syncThemeLabel() {
    themeBtn.textContent = htmlEl.getAttribute('data-theme') !== 'light' ? 'Light' : 'Dark';
  }
  syncThemeLabel();
  themeBtn.addEventListener('click', () => {
    const next = htmlEl.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
    htmlEl.setAttribute('data-theme', next);
    try { localStorage.setItem('gemini_archive_theme', next); } catch {}
    syncThemeLabel();
  });

  let allCardsExpanded = true;
  function syncCardsButton() {
    const cards = Array.from(document.querySelectorAll('details.turn'));
    allCardsExpanded = cards.some(c => c.open);
    toggleCardsBtn.textContent = allCardsExpanded ? 'Collapse Cards' : 'Expand Cards';
  }
  function toggleAllCards() {
    const cards = document.querySelectorAll('details.turn');
    const nextOpen = !allCardsExpanded;
    cards.forEach(c => { c.open = nextOpen; });
    allCardsExpanded = nextOpen;
    toggleCardsBtn.textContent = allCardsExpanded ? 'Collapse Cards' : 'Expand Cards';
  }
  toggleCardsBtn.addEventListener('click', toggleAllCards);

  let allThoughtsExpanded = false;
  function syncThoughtsButton() {
    const panels = Array.from(document.querySelectorAll('details.thinking-panel'));
    if (!panels.length) return;
    allThoughtsExpanded = panels.some(p => p.open);
    toggleThoughtsBtn.textContent = allThoughtsExpanded ? 'Collapse Thinking' : 'Expand Thinking';
  }
  function toggleAllThoughts() {
    if (toggleThoughtsBtn.getAttribute('aria-disabled') === 'true') return;
    const panels = document.querySelectorAll('details.thinking-panel');
    if (!panels.length) return;
    const nextOpen = !allThoughtsExpanded;
    panels.forEach(p => {
      p.open = nextOpen;
      if (nextOpen) {
        const parentCard = p.closest('details.turn');
        if (parentCard && !parentCard.open) parentCard.open = true;
      }
    });
    allThoughtsExpanded = nextOpen;
    toggleThoughtsBtn.textContent = allThoughtsExpanded ? 'Collapse Thinking' : 'Expand Thinking';
    if (nextOpen) syncCardsButton();
  }
  syncCardsButton();
  syncThoughtsButton();
  toggleThoughtsBtn.addEventListener('click', toggleAllThoughts);

  document.addEventListener('toggle', e => {
    if (e.target.matches('details.turn')) syncCardsButton();
    if (e.target.matches('details.thinking-panel')) syncThoughtsButton();
  }, true);

  document.querySelectorAll('.toc-item').forEach(link => {
    link.addEventListener('click', () => {
      const targetId = (link.getAttribute('href') || '').replace(/^#/, '');
      const card = document.getElementById(targetId);
      if (card && card.tagName === 'DETAILS') card.open = true;
      if (window.matchMedia('(max-width: 900px)').matches) {
        shell.classList.remove('toc-mobile-open');
        toggleTocBtn.setAttribute('aria-expanded', 'false');
      }
    });
  });

  toggleTocBtn.addEventListener('click', () => {
    if (window.matchMedia('(max-width: 900px)').matches) {
      const open = shell.classList.toggle('toc-mobile-open');
      toggleTocBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
    } else {
      const hidden = shell.classList.toggle('toc-hidden');
      toggleTocBtn.setAttribute('aria-expanded', hidden ? 'false' : 'true');
    }
  });

  function triggerArchivePrint() {
    if (printNotice) printNotice.hidden = true;
    let printOpened = false;
    const markOpened = () => { printOpened = true; };
    const printMq = typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    const onMqChange = evt => { if (evt && evt.matches) markOpened(); };
    window.addEventListener('beforeprint', markOpened, { once: true });
    if (printMq && typeof printMq.addEventListener === 'function') {
      printMq.addEventListener('change', onMqChange);
    }
    try { window.print(); } catch {}
    setTimeout(() => {
      window.removeEventListener('beforeprint', markOpened);
      if (printMq && typeof printMq.removeEventListener === 'function') {
        printMq.removeEventListener('change', onMqChange);
      }
      if (!printOpened && printNotice) {
        printNotice.hidden = false;
      }
    }, 240);
  }
  printBtn.addEventListener('click', triggerArchivePrint);
  if (printNoticeClose) {
    printNoticeClose.addEventListener('click', () => {
      if (printNotice) printNotice.hidden = true;
    });
  }

  function applyFilter() {
    const q = searchInput.value.trim().toLowerCase();
    let visibleCount = 0;
    document.querySelectorAll('details.turn').forEach(turn => {
      if (!q) {
        turn.classList.remove('is-filtered-out');
        visibleCount++;
      } else {
        const hit = (turn.textContent || '').toLowerCase().includes(q);
        turn.classList.toggle('is-filtered-out', !hit);
        if (hit) {
          turn.open = true;
          visibleCount++;
        }
      }
    });
    if (!q) {
      filterStatus.textContent = '';
      emptyFilter.classList.remove('visible');
    } else {
      filterStatus.textContent = visibleCount + ' of ' + totalTurns + ' turns';
      if (visibleCount === 0) {
        emptyFilterMsg.textContent = 'No turns match "' + searchInput.value.trim() + '".';
        emptyFilter.classList.add('visible');
      } else {
        emptyFilter.classList.remove('visible');
      }
    }
  }
  searchInput.addEventListener('input', applyFilter);
  clearFilterBtn.addEventListener('click', () => {
    searchInput.value = '';
    applyFilter();
    searchInput.focus();
  });

  document.addEventListener('click', async e => {
    const defTrigger = e.target.closest('[data-has-def]');
    if (defTrigger) {
      if (tipActiveTrigger === defTrigger && tooltipEl.classList.contains('open')) hideTooltip(true);
      else showTooltip(defTrigger, true);
      return;
    }

    const promptBtn = e.target.closest('[data-copy-prompt]');
    if (promptBtn) {
      const promptTxt = (promptBtn.querySelector('.lmdx-elicitation-text')?.textContent || '').trim();
      const arrowEl = promptBtn.querySelector('.lmdx-elicitation-arrow');
      const ok = promptTxt ? await copyArchiveText(promptTxt) : false;
      promptBtn.classList.toggle('is-copied', ok);
      if (arrowEl) {
        arrowEl.textContent = ok ? '✓ Copied prompt' : 'Copy failed';
        setTimeout(() => {
          promptBtn.classList.remove('is-copied');
          arrowEl.textContent = 'Copy prompt ↳';
        }, 1600);
      }
      return;
    }

    const btn = e.target.closest('[data-copy-code]');
    if (!btn) return;
    const code = btn.closest('.code-card')?.querySelector('pre code')?.textContent || '';
    const orig = btn.textContent;
    const ok = await copyArchiveText(code);
    btn.textContent = ok ? 'Copied' : 'Failed';
    setTimeout(() => { btn.textContent = orig; }, 1600);
  });

  let lastLightboxTrigger = null;
  function openLightbox(img) {
    lastLightboxTrigger = img;
    lightboxImg.src = img.src;
    lightboxImg.alt = img.alt || '';
    lightbox.classList.add('open');
    lightboxClose.focus();
  }
  function closeLightbox() {
    lightbox.classList.remove('open');
    lightboxImg.removeAttribute('src');
    if (lastLightboxTrigger && typeof lastLightboxTrigger.focus === 'function') {
      lastLightboxTrigger.focus();
      lastLightboxTrigger = null;
    }
  }
  document.addEventListener('click', e => {
    const img = e.target.closest('[data-lightbox-img]');
    if (img) openLightbox(img);
  });
  document.addEventListener('keydown', e => {
    const img = e.target && e.target.closest ? e.target.closest('[data-lightbox-img]') : null;
    if (img && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      openLightbox(img);
    }
  });
  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', e => {
    if (e.target === lightbox) closeLightbox();
  });

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (tooltipEl.classList.contains('open')) { hideTooltip(true); return; }
      if (lightbox.classList.contains('open')) { closeLightbox(); return; }
      if (printNotice && !printNotice.hidden) { printNotice.hidden = true; return; }
    }
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.isContentEditable) return;
    if (e.key === '/') { e.preventDefault(); searchInput.focus(); }
    else if (e.key.toLowerCase() === 't') toggleAllThoughts();
    else if (e.key.toLowerCase() === 'c') toggleAllCards();
  });
})();`;
  }
