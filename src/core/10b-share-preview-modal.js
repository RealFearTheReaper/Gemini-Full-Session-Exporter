  // =========================================================================
  // 10B. Live Share Preview Modal Controller (Shadow DOM, Selective Deletion)
  // =========================================================================

  function openSharePreviewModal({ rawSession, basePrefs, shareConfig, triggerEl = null, onUploadComplete = null }) {
    closeExistingSharePreviewModal();
    const totalOrig = (rawSession?.turns || []).length;
    const approvalIndices = typeof findToolApprovalTurnIndices === 'function'
      ? findToolApprovalTurnIndices(rawSession?.turns || [])
      : [];
    const ttlLabel = shareConfig.ttlDays === 0 ? 'Never' : `${shareConfig.ttlDays}d`;

    const state = {
      removedSet: new Set(),
      selectedSet: new Set(),
      collapsedSet: new Set(),
      undoStack: [],
      lastClickedOrigIdx: null,
      showRemoved: false,
      privacyScrub: Boolean(basePrefs.privacyScrub),
      includeThinking: !(basePrefs.privacyScrub && basePrefs.scrubThinking),
      theme: 'dark',
      tocOpen: false,
      tocHiddenDesktop: false,
      uploading: false,
      uploadedUrl: '',
    };
    let latestSnap = null;
    let lastLbTrigger = null;

    const host = document.createElement('div');
    host.id = MODAL_HOST_ID;
    Object.assign(host.style, { position: 'fixed', inset: '0', zIndex: '2147483647' });
    const shadow = host.attachShadow({ mode: 'open' });

    const archStyle = document.createElement('style');
    archStyle.textContent = getSharePreviewArchiveScopedCss();
    const modalStyle = document.createElement('style');
    modalStyle.textContent = getSharePreviewModalCss();

    const backdrop = document.createElement('div');
    backdrop.className = 'spm-backdrop';
    const dialog = document.createElement('div');
    dialog.className = 'spm-dialog';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', 'spmTitle');
    dialog.setAttribute('data-theme', state.theme);

    const header = document.createElement('div');
    header.className = 'spm-header';
    const titleRow = document.createElement('div');
    titleRow.className = 'spm-title-row';
    const titleBlock = document.createElement('div');
    titleBlock.className = 'spm-title-block';
    const titleLine = document.createElement('div');
    titleLine.className = 'spm-title-line';
    const titleEl = document.createElement('h2');
    titleEl.id = 'spmTitle';
    titleEl.className = 'spm-title';
    titleEl.textContent = 'Preview Before Sharing';
    const ttlPill = document.createElement('span');
    ttlPill.className = 'spm-ttl-pill';
    ttlPill.textContent = `Expires: ${ttlLabel}`;
    titleLine.append(titleEl, ttlPill);
    const subEl = document.createElement('p');
    subEl.className = 'spm-sub';
    subEl.textContent = 'Remove any cards you don\u2019t want to share. Nothing uploads until you click Upload & Copy Link.';
    titleBlock.append(titleLine, subEl);
    const closeBtn = makeSpmBtn('\u00d7', {
      cls: 'spm-pill-btn spm-icon-close',
      ariaLabel: 'Close share preview',
      tip: 'Close without uploading',
      kbd: 'Esc',
    });
    titleRow.append(titleBlock, closeBtn);

    const controlsRow = document.createElement('div');
    controlsRow.className = 'spm-controls-row';
    const kpiBox = document.createElement('div');
    kpiBox.className = 'spm-kpis';
    kpiBox.setAttribute('role', 'status');
    kpiBox.setAttribute('aria-live', 'polite');

    const scrubBtn = makeSpmBtn('Privacy Scrub: Off', {
      cls: 'spm-pill-btn spm-safe',
      tip: 'Redact emails, paths, tokens, and custom words live without altering the original chat',
    });
    const thinkBtn = makeSpmBtn('Thinking: Included', {
      cls: 'spm-pill-btn spm-think',
      tip: 'Include or strip all thinking panels live in the shared archive',
    });
    const stripApprovalsBtn = makeSpmBtn('Strip Tool Approvals', {
      cls: 'spm-pill-btn',
      tip: 'Remove boilerplate tool-permission prompt turns in one click (undoable)',
    });
    stripApprovalsBtn.style.display = 'none';
    const undoBtn = makeSpmBtn('Undo', { tip: 'Restore the last removed card or batch', kbd: 'Ctrl+Z' });
    const restoreAllBtn = makeSpmBtn('Restore All', { tip: 'Restore every removed card' });
    const showRemovedBtn = makeSpmBtn('Show Removed', { tip: 'Toggle inline ghost rows to restore individual removed cards' });
    const spacer = document.createElement('span');
    spacer.className = 'spm-spacer';
    const tocBtn = makeSpmBtn('Index', { tip: 'Show or hide the renumbered prompt index' });
    const themeBtn = makeSpmBtn('Light', { tip: 'Preview dark or light reading theme' });
    controlsRow.append(kpiBox, scrubBtn, thinkBtn, stripApprovalsBtn, undoBtn, restoreAllBtn, showRemovedBtn, spacer, tocBtn, themeBtn);
    header.append(titleRow, controlsRow);

    const batchBar = document.createElement('div');
    batchBar.className = 'spm-batch-bar';
    const batchCount = document.createElement('span');
    const removeSelBtn = makeSpmBtn('Remove Selected', { cls: 'spm-pill-btn spm-btn-danger', tip: 'Remove all checked cards from the shared HTML' });
    const keepSelBtn = makeSpmBtn('Keep Only Selected', { tip: 'Remove every card except the checked ones' });
    const clearSelBtn = makeSpmBtn('Clear Selection', { tip: 'Uncheck all selected cards' });
    batchBar.append(batchCount, removeSelBtn, keepSelBtn, clearSelBtn);

    const body = document.createElement('div');
    body.className = 'spm-body';
    const shell = document.createElement('div');
    shell.className = 'spm-shell';
    const tocAside = document.createElement('aside');
    tocAside.className = 'toc';
    tocAside.setAttribute('aria-label', 'Prompt index');
    const stream = document.createElement('div');
    stream.className = 'stream';
    shell.append(tocAside, stream);
    body.appendChild(shell);

    const footer = document.createElement('div');
    footer.className = 'spm-footer';
    const footerStatus = document.createElement('div');
    footerStatus.className = 'spm-footer-status';
    footerStatus.setAttribute('role', 'status');
    footerStatus.setAttribute('aria-live', 'polite');
    const footerActions = document.createElement('div');
    footerActions.className = 'spm-footer-actions';
    const cancelBtn = makeSpmBtn('Cancel', { tip: 'Close preview without uploading', kbd: 'Esc' });
    const dlBtn = makeSpmBtn('Download Edited HTML', { tip: 'Save the edited HTML archive locally without uploading' });
    const uploadBtn = makeSpmBtn(`Upload & Copy Link (${ttlLabel})`, { cls: 'spm-pill-btn spm-btn-primary' });
    const copyLinkBtn = makeSpmBtn('Copy Link', { tip: 'Copy the uploaded share link again' });
    const openLinkBtn = makeSpmBtn('Open Link', { cls: 'spm-pill-btn spm-btn-primary', tip: 'Open the hosted share link in a new tab' });
    const doneBtn = makeSpmBtn('Done', { tip: 'Close share preview' });
    footerActions.append(cancelBtn, dlBtn, copyLinkBtn, openLinkBtn, doneBtn, uploadBtn);
    footer.append(footerStatus, footerActions);

    dialog.append(header, batchBar, body, footer);
    backdrop.appendChild(dialog);

    const lightbox = document.createElement('div');
    lightbox.className = 'lightbox';
    lightbox.setAttribute('role', 'dialog');
    lightbox.setAttribute('aria-modal', 'true');
    lightbox.setAttribute('aria-label', 'Image preview');
    const lbClose = makeSpmBtn('Close', { cls: 'lightbox-close', tip: 'Close preview', kbd: 'Esc' });
    const lbImg = document.createElement('img');
    lbImg.alt = '';
    lightbox.append(lbClose, lbImg);

    const tooltipEl = document.createElement('div');
    tooltipEl.className = 'ui-tooltip';
    tooltipEl.id = 'spmTooltip';
    tooltipEl.setAttribute('role', 'tooltip');
    tooltipEl.setAttribute('aria-hidden', 'true');

    shadow.append(archStyle, modalStyle, backdrop, lightbox, tooltipEl);
    document.body.appendChild(host);

    const tipCtrl = createSpmTooltipController(shadow, tooltipEl);
    const prevBodyOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const toolbarHost = document.getElementById(UI_ID);
    const prevToolbarVisibility = toolbarHost ? toolbarHost.style.visibility : '';
    const prevToolbarPointerEvents = toolbarHost ? toolbarHost.style.pointerEvents : '';
    if (toolbarHost) {
      toolbarHost.style.visibility = 'hidden';
      toolbarHost.style.pointerEvents = 'none';
    }

    const setFooterStatus = (msg, kind = '') => {
      footerStatus.textContent = msg || '';
      footerStatus.className = 'spm-footer-status' + (kind === 'error' ? ' is-error' : kind === 'ok' ? ' is-ok' : '');
    };

    const closeLightbox = () => {
      lightbox.classList.remove('open');
      lbImg.removeAttribute('src');
      if (lastLbTrigger && typeof lastLbTrigger.focus === 'function') lastLbTrigger.focus();
      lastLbTrigger = null;
    };

    const pushRemoved = indices => {
      const fresh = indices.filter(i => i >= 0 && i < totalOrig && !state.removedSet.has(i));
      if (!fresh.length) return;
      state.undoStack.push(fresh);
      for (const idx of fresh) {
        state.removedSet.add(idx);
        state.selectedSet.delete(idx);
      }
      state.lastClickedOrigIdx = null;
      state.uploadedUrl = '';
      render();
      setFooterStatus(`Removed ${fresh.length} ${fresh.length === 1 ? 'card' : 'cards'}. Press Undo to restore.`);
    };

    const restoreIndices = indices => {
      let count = 0;
      for (const idx of indices) {
        if (state.removedSet.delete(idx)) count++;
      }
      if (count > 0) {
        state.uploadedUrl = '';
        render();
        setFooterStatus(`Restored ${count} ${count === 1 ? 'card' : 'cards'}.`);
      }
    };

    const undoLast = () => {
      const batch = state.undoStack.pop();
      if (!batch || !batch.length) return;
      restoreIndices(batch);
    };

    const render = () => {
      const scrollTop = body.scrollTop;
      tipCtrl.hide(true);
      latestSnap = buildCuratedShareSnapshot(rawSession, basePrefs, {
        removedSet: state.removedSet,
        privacyScrub: state.privacyScrub,
        includeThinking: state.includeThinking,
      });
      const keptTurns = latestSnap.session.turns;
      const stats = latestSnap.session.stats;
      const removedCount = state.removedSet.size;
      const empty = keptTurns.length === 0;
      const hasUploaded = Boolean(state.uploadedUrl);

      dialog.setAttribute('data-theme', state.theme);
      themeBtn.textContent = state.theme === 'light' ? 'Dark' : 'Light';
      scrubBtn.setAttribute('aria-pressed', state.privacyScrub ? 'true' : 'false');
      scrubBtn.textContent = state.privacyScrub ? 'Privacy Scrub: On' : 'Privacy Scrub: Off';
      thinkBtn.setAttribute('aria-pressed', state.includeThinking ? 'true' : 'false');
      thinkBtn.textContent = state.includeThinking ? 'Thinking: Included' : 'Thinking: Stripped';

      const remainingApprovals = approvalIndices.filter(i => !state.removedSet.has(i));
      stripApprovalsBtn.style.display = remainingApprovals.length > 0 ? '' : 'none';
      if (remainingApprovals.length > 0) {
        stripApprovalsBtn.textContent = `Strip Tool Approvals (${remainingApprovals.length})`;
      }

      undoBtn.style.display = state.undoStack.length > 0 ? '' : 'none';
      restoreAllBtn.style.display = removedCount > 0 ? '' : 'none';
      restoreAllBtn.textContent = `Restore All (${removedCount})`;
      showRemovedBtn.style.display = removedCount > 0 ? '' : 'none';
      showRemovedBtn.setAttribute('aria-pressed', state.showRemoved ? 'true' : 'false');
      showRemovedBtn.textContent = state.showRemoved ? `Hide Removed (${removedCount})` : `Show Removed (${removedCount})`;

      kpiBox.textContent = '';
      const addKpi = (txt, muted = false) => {
        const s = document.createElement('span');
        if (muted) s.className = 'spm-kpi-muted';
        s.textContent = txt;
        kpiBox.appendChild(s);
      };
      addKpi(`Keeping ${keptTurns.length} of ${totalOrig} cards`);
      addKpi(`${stats.userTurns}U \u00b7 ${stats.modelTurns}G \u00b7 ${stats.thinkingPanels} Thinking`, true);
      addKpi(formatKbLabel(latestSnap.htmlBytes), true);
      if (state.privacyScrub) addKpi(`${latestSnap.redactionCount} redacted`, true);

      batchBar.classList.toggle('open', state.selectedSet.size > 0);
      batchCount.textContent = `${state.selectedSet.size} selected`;

      if (empty) {
        uploadBtn.setAttribute('aria-disabled', 'true');
        uploadBtn.setAttribute('data-tip', 'Keep at least 1 card to share');
        dlBtn.setAttribute('aria-disabled', 'true');
        dlBtn.setAttribute('data-tip', 'Keep at least 1 card to download');
      } else {
        uploadBtn.removeAttribute('aria-disabled');
        uploadBtn.setAttribute('data-tip', `Upload these ${keptTurns.length} cards and copy the link (${ttlLabel})`);
        dlBtn.removeAttribute('aria-disabled');
        dlBtn.setAttribute('data-tip', 'Save the edited HTML archive locally without uploading');
      }
      uploadBtn.disabled = state.uploading;
      uploadBtn.textContent = state.uploading ? 'Uploading\u2026' : `Upload & Copy Link (${ttlLabel})`;
      uploadBtn.style.display = hasUploaded ? 'none' : '';
      cancelBtn.style.display = hasUploaded ? 'none' : '';
      copyLinkBtn.style.display = hasUploaded ? '' : 'none';
      openLinkBtn.style.display = hasUploaded ? '' : 'none';
      doneBtn.style.display = hasUploaded ? '' : 'none';

      shell.classList.toggle('toc-hidden', state.tocHiddenDesktop);
      shell.classList.toggle('toc-mobile-open', state.tocOpen);
      tocBtn.textContent = `Index (${stats.userTurns})`;

      while (tocAside.firstChild) tocAside.removeChild(tocAside.firstChild);
      const tocHeading = document.createElement('div');
      tocHeading.className = 'toc-heading';
      tocHeading.textContent = `Prompts (${stats.userTurns})`;
      tocAside.appendChild(tocHeading);
      let pNum = 0;
      const keptByOrig = new Map();
      latestSnap.keptOrigIndices.forEach((origIdx, keptPos) => keptByOrig.set(origIdx, keptPos));

      for (let keptPos = 0; keptPos < keptTurns.length; keptPos++) {
        const turn = keptTurns[keptPos];
        if (turn.role !== 'user') continue;
        pNum++;
        const rawPrev = (turn.plainText || (turn.files?.length ? `[File: ${turn.files[0].name}]` : '[Image]')).replace(/\s+/g, ' ').trim();
        const a = document.createElement('a');
        a.className = 'toc-item';
        a.href = `#spm-turn-${keptPos + 1}`;
        const nSpan = document.createElement('span');
        nSpan.className = 'toc-num';
        nSpan.textContent = String(pNum);
        const lSpan = document.createElement('span');
        lSpan.className = 'toc-label';
        lSpan.textContent = rawPrev.slice(0, 68) + (rawPrev.length > 68 ? '\u2026' : '');
        a.append(nSpan, lSpan);
        a.addEventListener('click', e => {
          e.preventDefault();
          const target = shadow.getElementById(`spm-turn-${keptPos + 1}`);
          if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          state.tocOpen = false;
          shell.classList.remove('toc-mobile-open');
        });
        tocAside.appendChild(a);
      }
      if (pNum === 0) {
        const none = document.createElement('div');
        none.style.cssText = 'font-size:12px;color:var(--text-muted);padding:4px;';
        none.textContent = 'No prompts indexed';
        tocAside.appendChild(none);
      }

      while (stream.firstChild) stream.removeChild(stream.firstChild);
      if (empty && !state.showRemoved) {
        const emp = document.createElement('div');
        emp.className = 'spm-empty-card';
        const eh = document.createElement('h3');
        eh.textContent = 'All cards removed';
        const ep = document.createElement('p');
        ep.textContent = 'Upload and download stay paused until at least 1 card remains. Undo your last delete or restore all cards below.';
        const eAct = document.createElement('div');
        eAct.className = 'spm-empty-actions';
        if (state.undoStack.length > 0) {
          const eu = makeSpmBtn('Undo Last Delete', { cls: 'spm-pill-btn spm-btn-primary' });
          eu.addEventListener('click', undoLast);
          eAct.appendChild(eu);
        }
        const er = makeSpmBtn(`Restore All (${totalOrig})`);
        er.addEventListener('click', () => {
          state.removedSet.clear();
          state.undoStack = [];
          state.uploadedUrl = '';
          render();
          setFooterStatus('All cards restored.');
        });
        eAct.appendChild(er);
        emp.append(eh, ep, eAct);
        stream.appendChild(emp);
      }

      for (let origIdx = 0; origIdx < totalOrig; origIdx++) {
        if (state.removedSet.has(origIdx)) {
          if (!state.showRemoved) continue;
          const rt = rawSession.turns[origIdx];
          const ghost = document.createElement('div');
          ghost.className = 'spm-ghost-row';
          const gl = document.createElement('span');
          gl.className = 'spm-ghost-label';
          gl.textContent = `Removed ${rt.role === 'user' ? 'User' : 'Gemini'} card: ${String(rt.plainText || rt.thoughtsTitle || 'Attachment').replace(/\s+/g, ' ').slice(0, 80)}`;
          const rb = makeSpmBtn('Restore', { tip: 'Bring this card back into the shared preview' });
          rb.addEventListener('click', () => restoreIndices([origIdx]));
          ghost.append(gl, rb);
          stream.appendChild(ghost);
          continue;
        }

        const keptPos = keptByOrig.get(origIdx);
        const turn = keptTurns[keptPos];
        const pairIndices = turn.role === 'user' ? findTurnPairIndices(rawSession.turns, origIdx, state.removedSet) : [origIdx];
        const card = buildSpmStreamCardDom({
          turn,
          origIdx,
          keptPos,
          isSelected: state.selectedSet.has(origIdx),
          isCollapsed: state.collapsedSet.has(origIdx),
          pairIndices,
          onSelectClick: (e, checked) => {
            if (e.shiftKey && state.lastClickedOrigIdx !== null) {
              const visible = latestSnap.keptOrigIndices;
              const a = visible.indexOf(state.lastClickedOrigIdx);
              const b = visible.indexOf(origIdx);
              if (a !== -1 && b !== -1) {
                const [lo, hi] = a < b ? [a, b] : [b, a];
                for (let k = lo; k <= hi; k++) {
                  if (checked) state.selectedSet.add(visible[k]);
                  else state.selectedSet.delete(visible[k]);
                }
              }
            } else if (checked) {
              state.selectedSet.add(origIdx);
            } else {
              state.selectedSet.delete(origIdx);
            }
            state.lastClickedOrigIdx = origIdx;
            render();
          },
          onRemovePair: () => pushRemoved(pairIndices),
          onDelete: () => pushRemoved([origIdx]),
          onToggleCollapse: () => {
            if (state.collapsedSet.has(origIdx)) state.collapsedSet.delete(origIdx);
            else state.collapsedSet.add(origIdx);
            render();
          },
        });
        stream.appendChild(card);
      }
      body.scrollTop = scrollTop;
    };

    const cleanup = (restoreFocus = true) => {
      tipCtrl.destroy();
      document.removeEventListener('keydown', onKeyDown, true);
      document.body.style.overflow = prevBodyOverflow;
      if (toolbarHost) {
        toolbarHost.style.visibility = prevToolbarVisibility;
        toolbarHost.style.pointerEvents = prevToolbarPointerEvents;
      }
      host.remove();
      if (restoreFocus && triggerEl && typeof triggerEl.focus === 'function') {
        try { triggerEl.focus(); } catch { /* ignore */ }
      }
    };
    host.__gfseCleanup = cleanup;

    const onKeyDown = e => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (tipCtrl.isOpen()) { tipCtrl.hide(true); return; }
        if (lightbox.classList.contains('open')) { closeLightbox(); return; }
        cleanup(true);
      } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z') {
        if (state.undoStack.length > 0) { e.preventDefault(); e.stopPropagation(); undoLast(); }
      }
    };
    document.addEventListener('keydown', onKeyDown, true);

    shadow.addEventListener('click', async e => {
      const defT = e.target.closest ? e.target.closest('[data-has-def]') : null;
      if (defT) {
        if (tipCtrl.getActiveTrigger() === defT && tipCtrl.isOpen()) tipCtrl.hide(true);
        else tipCtrl.show(defT, true);
        return;
      }
      const img = e.target.closest ? e.target.closest('[data-lightbox-img]') : null;
      if (img) {
        lastLbTrigger = img;
        lbImg.src = img.src;
        lbImg.alt = img.alt || '';
        lightbox.classList.add('open');
        lbClose.focus();
        return;
      }
      const copyBtn = e.target.closest ? e.target.closest('[data-copy-code]') : null;
      if (copyBtn) {
        const code = copyBtn.closest('.code-card')?.querySelector('pre code')?.textContent || '';
        const ok = await copyTextToClipboard(code);
        copyBtn.textContent = ok ? 'Copied' : 'Failed';
        setTimeout(() => { copyBtn.textContent = 'Copy'; }, 1400);
        return;
      }
      const promptBtn = e.target.closest ? e.target.closest('[data-copy-prompt]') : null;
      if (promptBtn) {
        const txt = promptBtn.querySelector('.lmdx-elicitation-text')?.textContent || '';
        const arrow = promptBtn.querySelector('.lmdx-elicitation-arrow');
        const ok = await copyTextToClipboard(txt.trim());
        promptBtn.classList.toggle('is-copied', ok);
        if (arrow) {
          arrow.textContent = ok ? '\u2713 Copied prompt' : 'Copy failed';
          setTimeout(() => {
            promptBtn.classList.remove('is-copied');
            arrow.textContent = 'Copy prompt \u21b3';
          }, 1600);
        }
      }
    });
    lbClose.addEventListener('click', closeLightbox);
    lightbox.addEventListener('click', e => { if (e.target === lightbox) closeLightbox(); });
    backdrop.addEventListener('click', e => { if (e.target === backdrop) cleanup(true); });

    closeBtn.addEventListener('click', () => cleanup(true));
    cancelBtn.addEventListener('click', () => cleanup(true));
    doneBtn.addEventListener('click', () => cleanup(true));
    scrubBtn.addEventListener('click', () => { state.privacyScrub = !state.privacyScrub; state.uploadedUrl = ''; render(); });
    thinkBtn.addEventListener('click', () => { state.includeThinking = !state.includeThinking; state.uploadedUrl = ''; render(); });
    stripApprovalsBtn.addEventListener('click', () => {
      const remaining = approvalIndices.filter(i => !state.removedSet.has(i));
      if (remaining.length > 0) pushRemoved(remaining);
    });
    undoBtn.addEventListener('click', undoLast);
    restoreAllBtn.addEventListener('click', () => {
      state.removedSet.clear();
      state.undoStack = [];
      state.uploadedUrl = '';
      render();
      setFooterStatus('All cards restored.');
    });
    showRemovedBtn.addEventListener('click', () => { state.showRemoved = !state.showRemoved; render(); });
    tocBtn.addEventListener('click', () => {
      if (window.matchMedia('(max-width: 900px)').matches) state.tocOpen = !state.tocOpen;
      else state.tocHiddenDesktop = !state.tocHiddenDesktop;
      shell.classList.toggle('toc-hidden', state.tocHiddenDesktop);
      shell.classList.toggle('toc-mobile-open', state.tocOpen);
    });
    themeBtn.addEventListener('click', () => { state.theme = state.theme === 'dark' ? 'light' : 'dark'; render(); });
    removeSelBtn.addEventListener('click', () => pushRemoved(Array.from(state.selectedSet)));
    keepSelBtn.addEventListener('click', () => pushRemoved(latestSnap.keptOrigIndices.filter(i => !state.selectedSet.has(i))));
    clearSelBtn.addEventListener('click', () => { state.selectedSet.clear(); state.lastClickedOrigIdx = null; render(); });
    dlBtn.addEventListener('click', () => {
      if (!latestSnap || latestSnap.session.turns.length === 0) {
        setFooterStatus('Keep at least 1 card to download.', 'error');
        tipCtrl.show(dlBtn, true);
        return;
      }
      const stem = buildFilenameStem(latestSnap.session.title, latestSnap.effectivePrefs);
      downloadBlob(latestSnap.html, `${stem}.html`, 'text/html');
      setFooterStatus(`Downloaded ${stem}.html (${formatKbLabel(latestSnap.htmlBytes)}).`, 'ok');
    });
    copyLinkBtn.addEventListener('click', async () => {
      if (!state.uploadedUrl) return;
      const ok = await copyTextToClipboard(state.uploadedUrl);
      setFooterStatus(ok ? 'Share link copied to clipboard.' : 'Copy failed; click Open Link.', ok ? 'ok' : 'error');
    });
    openLinkBtn.addEventListener('click', () => {
      if (state.uploadedUrl) window.open(state.uploadedUrl, '_blank', 'noopener,noreferrer');
    });
    uploadBtn.addEventListener('click', async () => {
      if (state.uploading) return;
      if (!latestSnap || latestSnap.session.turns.length === 0) {
        setFooterStatus('Keep at least 1 card to share.', 'error');
        tipCtrl.show(uploadBtn, true);
        return;
      }
      state.uploading = true;
      render();
      setFooterStatus(`Uploading ${latestSnap.session.turns.length} cards (${ttlLabel})\u2026`);
      try {
        const res = await uploadHtmlShare(latestSnap.html, shareConfig.endpoint, shareConfig.token, shareConfig.ttlDays, shareConfig.licenseKey);
        let safeUrl = '';
        try {
          const parsed = new URL(String(res?.url || ''));
          if (parsed.protocol === 'https:' || parsed.protocol === 'http:') safeUrl = parsed.toString();
        } catch { /* invalid */ }
        if (!safeUrl) throw new Error('Share endpoint returned an invalid URL scheme.');
        state.uploadedUrl = safeUrl;
        const copied = await copyTextToClipboard(safeUrl);
        setFooterStatus(`${copied ? 'Link copied' : 'Link ready'} (${ttlLabel}) \u00b7 ${latestSnap.session.stats.userTurns}U \u00b7 ${latestSnap.session.stats.modelTurns}G`, 'ok');
        if (typeof onUploadComplete === 'function') onUploadComplete({ url: safeUrl, copied, ttlLabel, session: latestSnap.session });
      } catch (err) {
        const msg = err?.needsPermission
          ? 'Grant endpoint host access in extension popup Settings, then click Upload again.'
          : (err?.message || 'Share upload failed.');
        setFooterStatus(msg, 'error');
      } finally {
        state.uploading = false;
        render();
      }
    });

    render();
    closeBtn.focus();
  }
