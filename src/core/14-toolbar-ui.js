  // =========================================================================
  // 14. Floating Control Bar Controller & Boot Lifecycle
  // =========================================================================

  function loadSavedPosition() {
    try {
      const parsed = JSON.parse(safeStorageGet(STORAGE_POS_KEY) || 'null');
      if (Number.isFinite(parsed?.left) && Number.isFinite(parsed?.top)) return { left: parsed.left, top: parsed.top };
    } catch { /* ignore */ }
    return null;
  }

  function savePosition(left, top) { safeStorageSet(STORAGE_POS_KEY, JSON.stringify({ left: Math.round(left), top: Math.round(top) })); }
  function clearSavedPosition() { safeStorageRemove(STORAGE_POS_KEY); }

  let mountAbortCtrl = null;

  function isExportableGeminiRoute() {
    const routeKey = normalizeConversationRouteKey(window.location.pathname);
    if (/^\/(?:app|chat)(?:\/|$)/i.test(routeKey) || /^\/(?:gem|share)\//i.test(routeKey)) return true;
    const activeTurns = queryAllDeep(document, 'user-query, model-response, response-container, share-turn-viewer');
    if (activeTurns.some(isActiveTurnElement)) return true;
    const composer = findGeminiComposer();
    if (composer && isActiveTurnElement(composer)) {
      const r = composer.getBoundingClientRect ? composer.getBoundingClientRect() : null;
      if (!r || (r.width > 40 && r.height > 12)) return true;
    }
    return false;
  }

  function formatHandoffMenuSummary(state) {
    const charsLabel = formatCompactChars(state.charCount);
    const turnWord = state.userTurns === 1 ? 'turn' : 'turns';
    return state.userTurns > 0
      ? `Current session: ${state.userTurns} ${turnWord} (${charsLabel}). Choose how to launch a clean-room continuation:`
      : 'Start a fresh Gemini tab with clean context:';
  }

  function mountUI() {
    const existing = document.getElementById(UI_ID);
    if (existing && existing.isConnected) { uiApi?.syncRouteVisibility?.(); return; }
    if (!document.body) return;
    if (mountAbortCtrl) mountAbortCtrl.abort();
    mountAbortCtrl = new AbortController();
    const { signal } = mountAbortCtrl;

    currentPrefs = loadPrefs();
    const prefs = currentPrefs;

    const host = document.createElement('div');
    host.id = UI_ID;
    Object.assign(host.style, { position: 'fixed', right: '12px', bottom: '12px', zIndex: '2147483647', touchAction: 'manipulation', maxWidth: 'calc(100vw - 24px)' });

    const shadow = host.attachShadow({ mode: 'open' });
    const styleEl = document.createElement('style');
    styleEl.textContent = getToolbarCss();

    const bar = document.createElement('div');
    bar.className = 'bar';
    bar.setAttribute('role', 'toolbar');
    bar.setAttribute('aria-label', 'Gemini Full Session Exporter');

    const dragHandle = document.createElement('button');
    dragHandle.type = 'button';
    dragHandle.className = 'drag-handle';
    dragHandle.setAttribute('aria-label', 'Move export toolbar. Drag or use arrow keys. Double-click or press Home to reset.');
    dragHandle.setAttribute('data-tip', 'Drag to move (tap and hold on touch). Double-click to reset.');
    const gripDots = document.createElement('span');
    gripDots.className = 'grip-dots';
    gripDots.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < 6; i++) gripDots.appendChild(document.createElement('span'));
    dragHandle.appendChild(gripDots);

    const statusSpan = document.createElement('span');
    statusSpan.className = 'status';
    statusSpan.setAttribute('role', 'status');
    statusSpan.setAttribute('aria-live', 'polite');

    const fallbackSlot = document.createElement('span');
    fallbackSlot.style.display = 'none';

    const cleanBtn = makeToolbarButton('Clean', {
      cls: 'btn btn-safe',
      tip: 'Toggle Privacy Scrub: redacts emails, phones, user paths, API tokens, custom terms, and optional thinking/timestamps',
      ariaLabel: 'Toggle Privacy Scrub for safe sharing',
    });
    const htmlBtn = makeToolbarButton('HTML', {
      cls: 'btn btn-primary',
      tip: 'Export full session as dark-first offline HTML archive',
      ariaLabel: 'Export full session as offline HTML',
    });
    const shareBtn = makeToolbarButton('Share', {
      cls: 'btn',
      tip: 'Upload standalone HTML to your share endpoint and copy a 1-click link for Discord',
      ariaLabel: 'Upload HTML and copy share link',
    });
    const pdfBtn = makeToolbarButton('PDF', {
      cls: 'btn',
      tip: 'Export full session as low-density PDF (Dark by default; switchable to Light Grayscale in Settings)',
      ariaLabel: 'Export full session as PDF',
    });
    const jsonBtn = makeToolbarButton('JSON', {
      cls: 'btn',
      tip: 'Export structured session data as JSON',
      ariaLabel: 'Export full session as JSON',
    });
    const handoffBtn = makeToolbarButton('Handoff', {
      cls: 'btn btn-handoff',
      tip: 'Clean-Room Handoff: start a fresh Gemini chat tab with context pre-filled before compaction degrades accuracy',
      ariaLabel: 'Start Clean-Room Handoff in a fresh Gemini chat tab',
    });
    handoffBtn.setAttribute('aria-expanded', 'false');
    const settingsBtn = makeToolbarButton('⚙', {
      cls: 'btn btn-icon',
      tip: 'Export settings: PDF theme, privacy scrub, and hosted share options',
      ariaLabel: 'Open export settings',
    });
    settingsBtn.setAttribute('aria-expanded', 'false');
    const collapseBtn = makeToolbarButton('×', {
      cls: 'btn btn-icon',
      tip: 'Minimize export toolbar',
      ariaLabel: 'Minimize export toolbar',
    });

    const settings = buildSettingsPopoverDom();
    const hm = buildHandoffMenuDom();
    const { popover } = settings;
    const { handoffMenu } = hm;

    const tipEl = document.createElement('div');
    tipEl.className = 'tip';
    tipEl.id = 'vm-bar-tooltip';
    tipEl.setAttribute('role', 'tooltip');
    tipEl.setAttribute('aria-hidden', 'true');

    bar.append(dragHandle, statusSpan, fallbackSlot, cleanBtn, htmlBtn, shareBtn, pdfBtn, jsonBtn, handoffBtn, settingsBtn, collapseBtn);
    shadow.append(styleEl, bar, popover, handoffMenu, tipEl);
    document.body.appendChild(host);

    let collapsed = safeStorageGet(STORAGE_COLLAPSED_KEY) === '1';
    let toolbarHidden = safeStorageGet(STORAGE_HIDDEN_KEY) === '1';
    let routeEligible = isExportableGeminiRoute();
    let latestHandoffState = { isSharePage: false, userTurns: 0, modelTurns: 0, charCount: 0, detectedHandoff: '' };
    let dragCtrl = { isDragging: () => false };

    const tipCtrl = createBarTooltipController({
      shadow, tipEl, popover, handoffMenu, isDragging: () => dragCtrl.isDragging(),
    });

    function positionFloatingPanel(panelEl) {
      const bRect = bar.getBoundingClientRect();
      const pRect = panelEl.getBoundingClientRect();
      const gap = 8;
      let top = bRect.top - pRect.height - gap;
      if (top < VIEWPORT_MARGIN) top = Math.min(bRect.bottom + gap, window.innerHeight - pRect.height - VIEWPORT_MARGIN);
      let left = bRect.right - pRect.width;
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - pRect.width - VIEWPORT_MARGIN));
      panelEl.style.top = `${Math.round(Math.max(VIEWPORT_MARGIN, top))}px`;
      panelEl.style.left = `${Math.round(left)}px`;
    }

    function closeHandoffMenu(restoreFocus = false) {
      if (!handoffMenu.classList.contains('open')) return;
      handoffMenu.classList.remove('open');
      handoffMenu.setAttribute('aria-hidden', 'true');
      handoffBtn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) handoffBtn.focus();
    }

    function openHandoffMenu() {
      tipCtrl.hide(true, true);
      closePopover(false);
      hm.hmSummary.textContent = formatHandoffMenuSummary(latestHandoffState);
      hm.hmAskBtn.style.display = latestHandoffState.isSharePage ? 'none' : '';
      handoffMenu.classList.add('open');
      handoffMenu.setAttribute('aria-hidden', 'false');
      handoffBtn.setAttribute('aria-expanded', 'true');
      positionFloatingPanel(handoffMenu);
      (latestHandoffState.isSharePage ? hm.hmInstantBtn : hm.hmAskBtn).focus();
    }

    function openPopover() {
      tipCtrl.hide(true, true);
      closeHandoffMenu(false);
      popover.classList.add('open');
      popover.setAttribute('aria-hidden', 'false');
      settingsBtn.setAttribute('aria-expanded', 'true');
      positionFloatingPanel(popover);
      settings.darkPdfBtn.focus();
    }

    function closePopover(restoreFocus = false) {
      if (!popover.classList.contains('open')) return;
      popover.classList.remove('open');
      popover.setAttribute('aria-hidden', 'true');
      settingsBtn.setAttribute('aria-expanded', 'false');
      if (restoreFocus) settingsBtn.focus();
    }

    function refreshHandoffMeter() {
      latestHandoffState = measureLiveSessionState();
      const visible = !collapsed && prefs.showHandoffBtn !== false;
      handoffBtn.style.display = visible ? '' : 'none';
      if (!visible) return;
      const { userTurns, charCount, detectedHandoff } = latestHandoffState;
      const turnWord = userTurns === 1 ? 'turn' : 'turns';
      const fullLabel = formatCompactChars(charCount);
      const shortLabel = formatCompactChars(charCount, { short: true });
      const prevLabel = handoffBtn.textContent;
      if (detectedHandoff) {
        handoffBtn.dataset.state = 'ready';
        handoffBtn.textContent = 'Handoff Ready';
        handoffBtn.setAttribute('data-tip', 'Clean-Room Handoff detected! Click once to open a fresh Gemini tab with this handoff pre-filled (and copied).');
      } else if (userTurns >= prefs.handoffTurnThreshold || charCount >= prefs.handoffCharThreshold) {
        handoffBtn.dataset.state = 'warn';
        handoffBtn.textContent = shortLabel ? `Handoff · ${userTurns}t · ${shortLabel}` : `Handoff · ${userTurns}t`;
        handoffBtn.setAttribute('data-tip', `Session depth: ${userTurns} ${turnWord} (${fullLabel}). Recommended before starting a new build phase to avoid compaction drift.`);
      } else {
        handoffBtn.dataset.state = 'normal';
        handoffBtn.textContent = userTurns > 0 ? `Handoff · ${userTurns}t${shortLabel ? ' · ' + shortLabel : ''}` : 'Handoff';
        handoffBtn.setAttribute('data-tip', `Clean-Room Handoff (${userTurns} ${turnWord}, ${fullLabel}): launch a fresh Gemini chat tab with context pre-filled`);
      }
      if (handoffBtn.textContent !== prevLabel && host.style.left) {
        requestAnimationFrame(reclampIfPositioned);
      }
      if (tipCtrl.getActiveTrigger() === handoffBtn) tipCtrl.refreshActive();
      if (handoffMenu.classList.contains('open')) {
        hm.hmSummary.textContent = formatHandoffMenuSummary(latestHandoffState);
        hm.hmAskBtn.style.display = latestHandoffState.isSharePage ? 'none' : '';
      }
    }

    function syncPrefsUI() {
      cleanBtn.setAttribute('aria-pressed', prefs.privacyScrub ? 'true' : 'false');
      cleanBtn.textContent = prefs.privacyScrub ? 'Clean: On' : 'Clean';
      settings.darkPdfBtn.setAttribute('aria-pressed', prefs.pdfTheme !== 'light' ? 'true' : 'false');
      settings.lightPdfBtn.setAttribute('aria-pressed', prefs.pdfTheme === 'light' ? 'true' : 'false');
      settings.chkThink.cb.checked = prefs.scrubThinking;
      settings.chkTime.cb.checked = prefs.scrubTimestamps;
      if (settings.customField.inp.value !== prefs.customRedactions) settings.customField.inp.value = prefs.customRedactions;
      settings.chkHandoffShow.cb.checked = prefs.showHandoffBtn !== false;
      if (String(settings.turnField.inp.value) !== String(prefs.handoffTurnThreshold)) settings.turnField.inp.value = String(prefs.handoffTurnThreshold);
      const shareCfg = loadShareConfig();
      if (settings.shareUrlField.inp.value !== shareCfg.endpoint) settings.shareUrlField.inp.value = shareCfg.endpoint;
      if (settings.shareTokField.inp.value !== shareCfg.token) settings.shareTokField.inp.value = shareCfg.token;
      if (settings.shareLicField.inp.value !== shareCfg.licenseKey) settings.shareLicField.inp.value = shareCfg.licenseKey;
      settings.ttlButtons.forEach(b => b.setAttribute('aria-pressed', Number(b.dataset.ttlDays) === shareCfg.ttlDays ? 'true' : 'false'));
      const expDesc = shareCfg.ttlDays === 0 ? 'permanent' : `expires in ${shareCfg.ttlDays}d`;
      shareBtn.setAttribute('data-tip', `Upload standalone HTML to your share endpoint and copy a 1-click link (${expDesc})`);
      refreshHandoffMeter();
    }
    syncPrefsUI();

    const persistShareInputs = overrideTtl => {
      const currentTtl = overrideTtl !== undefined ? overrideTtl : loadShareConfig().ttlDays;
      saveShareConfig(settings.shareUrlField.inp.value, settings.shareTokField.inp.value, currentTtl, settings.shareLicField.inp.value);
    };

    cleanBtn.addEventListener('click', () => {
      prefs.privacyScrub = !prefs.privacyScrub;
      savePrefs(prefs);
      syncPrefsUI();
      uiApi?.setStatus(prefs.privacyScrub ? 'Privacy Scrub ON' : 'Privacy Scrub OFF');
      setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 2200);
    });
    settings.darkPdfBtn.addEventListener('click', () => { prefs.pdfTheme = 'dark'; savePrefs(prefs); syncPrefsUI(); });
    settings.lightPdfBtn.addEventListener('click', () => { prefs.pdfTheme = 'light'; savePrefs(prefs); syncPrefsUI(); });
    settings.chkThink.cb.addEventListener('change', () => { prefs.scrubThinking = settings.chkThink.cb.checked; savePrefs(prefs); });
    settings.chkTime.cb.addEventListener('change', () => { prefs.scrubTimestamps = settings.chkTime.cb.checked; savePrefs(prefs); });
    settings.customField.inp.addEventListener('input', () => { prefs.customRedactions = settings.customField.inp.value; savePrefs(prefs); });
    settings.chkHandoffShow.cb.addEventListener('change', () => {
      prefs.showHandoffBtn = settings.chkHandoffShow.cb.checked;
      savePrefs(prefs);
      if (!prefs.showHandoffBtn) closeHandoffMenu(false);
      syncPrefsUI();
    });
    settings.shareUrlField.inp.addEventListener('input', () => persistShareInputs());
    settings.shareTokField.inp.addEventListener('input', () => persistShareInputs());
    settings.shareLicField.inp.addEventListener('input', () => persistShareInputs());
    settings.ttlButtons.forEach(b => b.addEventListener('click', () => { persistShareInputs(Number(b.dataset.ttlDays)); syncPrefsUI(); }));
    settings.turnField.inp.addEventListener('change', () => {
      const v = Math.min(100, Math.max(4, Math.round(Number(settings.turnField.inp.value) || DEFAULT_PREFS.handoffTurnThreshold)));
      prefs.handoffTurnThreshold = v;
      settings.turnField.inp.value = String(v);
      savePrefs(prefs);
      refreshHandoffMeter();
    });

    handoffBtn.addEventListener('pointerenter', () => refreshHandoffMeter());
    handoffBtn.addEventListener('focus', () => refreshHandoffMeter());
    handoffBtn.addEventListener('click', () => {
      refreshHandoffMeter();
      if (latestHandoffState.detectedHandoff) {
        closeHandoffMenu(false);
        launchHandoffToNewTab(latestHandoffState.detectedHandoff);
        return;
      }
      if (handoffMenu.classList.contains('open')) closeHandoffMenu(true);
      else openHandoffMenu();
    });
    hm.hmClose.addEventListener('click', () => closeHandoffMenu(true));
    hm.hmAskBtn.addEventListener('click', async () => {
      closeHandoffMenu(false);
      const composer = findGeminiComposer();
      if (composer && populateGeminiComposer(composer, HANDOFF_REQUEST_PROMPT)) {
        uiApi?.setStatus('Prompt inserted - press Enter');
        setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 4500);
      } else {
        await copyTextToClipboard(HANDOFF_REQUEST_PROMPT);
        uiApi?.setStatus('Request copied - paste in chat');
        setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 4500);
      }
    });
    hm.hmInstantBtn.addEventListener('click', () => {
      closeHandoffMenu(false);
      launchHandoffToNewTab(buildInstantDomSnapshotPrompt());
    });

    settingsBtn.addEventListener('click', () => {
      if (popover.classList.contains('open')) closePopover(true);
      else openPopover();
    });
    settings.popClose.addEventListener('click', () => closePopover(true));
    document.addEventListener('pointerdown', e => {
      const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
      if (popover.classList.contains('open') && !path.includes(popover) && !path.includes(settingsBtn)) closePopover(false);
      if (handoffMenu.classList.contains('open') && !path.includes(handoffMenu) && !path.includes(handoffBtn)) closeHandoffMenu(false);
    }, { signal });
    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        if (tipCtrl.isOpen()) { e.stopPropagation(); tipCtrl.hide(true, true); }
        else if (handoffMenu.classList.contains('open')) { e.stopPropagation(); closeHandoffMenu(true); }
        else if (popover.classList.contains('open')) { e.stopPropagation(); closePopover(true); }
      }
    }, { signal });

    function clampToViewport(left, top) {
      const rect = host.getBoundingClientRect();
      const maxLeft = Math.max(VIEWPORT_MARGIN, window.innerWidth - rect.width - VIEWPORT_MARGIN);
      const maxTop = Math.max(VIEWPORT_MARGIN, window.innerHeight - rect.height - VIEWPORT_MARGIN);
      return { left: Math.min(Math.max(VIEWPORT_MARGIN, left), maxLeft), top: Math.min(Math.max(VIEWPORT_MARGIN, top), maxTop) };
    }

    function applySavedPosition(pos) {
      if (!pos) return;
      host.style.right = 'auto';
      host.style.bottom = 'auto';
      const clamped = clampToViewport(pos.left, pos.top);
      host.style.left = `${Math.round(clamped.left)}px`;
      host.style.top = `${Math.round(clamped.top)}px`;
    }

    function resetPosition() {
      clearSavedPosition();
      closePopover(false);
      host.style.left = '';
      host.style.top = '';
      host.style.right = '12px';
      host.style.bottom = '12px';
      host.style.transform = '';
      host.style.willChange = '';
      uiApi?.setStatus('Position reset');
      setTimeout(() => { if (!isExporting) uiApi?.setStatus(''); }, 2000);
    }

    function reclampIfPositioned() {
      if (host.style.left && host.style.top) {
        const curLeft = parseFloat(host.style.left);
        const curTop = parseFloat(host.style.top);
        if (Number.isFinite(curLeft) && Number.isFinite(curTop)) {
          const clamped = clampToViewport(curLeft, curTop);
          host.style.left = `${Math.round(clamped.left)}px`;
          host.style.top = `${Math.round(clamped.top)}px`;
        }
      }
      if (popover.classList.contains('open')) positionFloatingPanel(popover);
      if (handoffMenu.classList.contains('open')) positionFloatingPanel(handoffMenu);
    }

    function applyHiddenState() {
      host.dataset.routeHidden = routeEligible ? 'false' : 'true';
      if (toolbarHidden || !routeEligible) {
        closePopover(false);
        closeHandoffMenu(false);
        tipCtrl.hide(true, true);
        host.style.display = 'none';
      } else {
        host.style.display = '';
        requestAnimationFrame(reclampIfPositioned);
      }
    }

    function syncRouteVisibility() {
      const nextEligible = isExportableGeminiRoute();
      if (nextEligible !== routeEligible || host.dataset.routeHidden !== (nextEligible ? 'false' : 'true')) {
        routeEligible = nextEligible;
        applyHiddenState();
      }
    }

    function applyCollapsedState() {
      if (collapsed) { closePopover(false); closeHandoffMenu(false); }
      cleanBtn.style.display = collapsed ? 'none' : '';
      htmlBtn.style.display = collapsed ? 'none' : '';
      shareBtn.style.display = collapsed ? 'none' : '';
      pdfBtn.style.display = collapsed ? 'none' : '';
      jsonBtn.style.display = collapsed ? 'none' : '';
      handoffBtn.style.display = (collapsed || prefs.showHandoffBtn === false) ? 'none' : '';
      settingsBtn.style.display = collapsed ? 'none' : '';
      statusSpan.style.display = collapsed ? 'none' : '';
      fallbackSlot.style.display = (!collapsed && fallbackSlot.childNodes.length) ? '' : 'none';
      collapseBtn.textContent = collapsed ? 'Export' : '×';
      collapseBtn.className = collapsed ? 'btn btn-primary' : 'btn btn-icon';
      collapseBtn.setAttribute('aria-label', collapsed ? 'Expand Gemini export toolbar' : 'Minimize export toolbar');
      collapseBtn.setAttribute('data-tip', collapsed ? 'Expand Gemini export toolbar (drag or tap-hold to move)' : 'Minimize export toolbar');
      requestAnimationFrame(reclampIfPositioned);
    }

    dragCtrl = attachBarDragController({
      host, bar, dragHandle, clampToViewport, applySavedPosition, resetPosition,
      onDragStart: () => { tipCtrl.hide(true); closePopover(false); closeHandoffMenu(false); },
    });

    htmlBtn.addEventListener('click', () => runExport('html'));
    shareBtn.addEventListener('click', () => runExport('share'));
    pdfBtn.addEventListener('click', () => runExport('pdf'));
    jsonBtn.addEventListener('click', () => runExport('json'));
    collapseBtn.addEventListener('click', () => {
      collapsed = !collapsed;
      safeStorageSet(STORAGE_COLLAPSED_KEY, collapsed ? '1' : '0');
      applyCollapsedState();
    });

    applyCollapsedState();
    applyHiddenState();
    const savedPos = loadSavedPosition();
    if (savedPos) requestAnimationFrame(() => applySavedPosition(savedPos));
    window.addEventListener('resize', reclampIfPositioned, { signal });

    uiApi = {
      setStatus(msg, isError = false) {
        statusSpan.textContent = msg || '';
        statusSpan.classList.toggle('is-error', Boolean(isError));
        requestAnimationFrame(reclampIfPositioned);
      },
      setBusy(busy, activeFormat) {
        cleanBtn.disabled = busy; htmlBtn.disabled = busy; shareBtn.disabled = busy;
        pdfBtn.disabled = busy; jsonBtn.disabled = busy; handoffBtn.disabled = busy; settingsBtn.disabled = busy;
        bar.setAttribute('aria-busy', busy ? 'true' : 'false');
        htmlBtn.textContent = busy && activeFormat === 'html' ? 'HTML…' : 'HTML';
        shareBtn.textContent = busy && activeFormat === 'share' ? 'Sharing…' : 'Share';
        pdfBtn.textContent = busy && activeFormat === 'pdf' ? 'PDF…' : 'PDF';
        jsonBtn.textContent = busy && activeFormat === 'json' ? 'JSON…' : 'JSON';
      },
      showFallbackAction(label, onClick, tipText = 'Open print-ready PDF view in a new tab') {
        fallbackSlot.textContent = '';
        const btn = makeToolbarButton(label, { cls: 'btn btn-fallback', tip: tipText });
        btn.addEventListener('click', () => { onClick(); uiApi.clearFallbackAction(); });
        fallbackSlot.appendChild(btn);
        if (!collapsed) fallbackSlot.style.display = '';
        requestAnimationFrame(reclampIfPositioned);
      },
      clearFallbackAction() { fallbackSlot.textContent = ''; fallbackSlot.style.display = 'none'; },
      openShareSettings() {
        toolbarHidden = false;
        safeStorageSet(STORAGE_HIDDEN_KEY, '0');
        applyHiddenState();
        if (collapsed) { collapsed = false; safeStorageSet(STORAGE_COLLAPSED_KEY, '0'); applyCollapsedState(); }
        if (!popover.classList.contains('open')) openPopover();
        requestAnimationFrame(() => { settings.shareUrlField.inp.scrollIntoView({ block: 'nearest' }); settings.shareUrlField.inp.focus(); });
      },
      toggleHidden() {
        toolbarHidden = !toolbarHidden;
        safeStorageSet(STORAGE_HIDDEN_KEY, toolbarHidden ? '1' : '0');
        applyHiddenState();
      },
      syncFromStorage() {
        currentPrefs = loadPrefs();
        Object.assign(prefs, currentPrefs);
        cachedShareConfig = null;
        syncPrefsUI();
      },
      getState() {
        syncRouteVisibility();
        refreshHandoffMeter();
        return {
          userTurns: latestHandoffState.userTurns,
          charCount: latestHandoffState.charCount,
          formattedChars: formatCompactChars(latestHandoffState.charCount),
          routeEligible,
          handoffReady: Boolean(latestHandoffState.detectedHandoff),
          handoffWarn: latestHandoffState.userTurns >= prefs.handoffTurnThreshold || latestHandoffState.charCount >= prefs.handoffCharThreshold,
          privacyScrub: Boolean(prefs.privacyScrub),
          toolbarHidden,
        };
      },
      resetPosition,
      refreshHandoffMeter,
      syncRouteVisibility,
    };
  }

  PlatformAdapter.registerCommands({
    exportHtml: () => runExport('html'),
    exportShare: () => runExport('share'),
    exportPdf: () => runExport('pdf'),
    exportJson: () => runExport('json'),
    cleanroomHandoff: () => {
      const st = measureLiveSessionState();
      launchHandoffToNewTab(st.detectedHandoff || buildInstantDomSnapshotPrompt());
    },
    toggleToolbar: () => uiApi?.toggleHidden?.(),
    resetPosition: () => uiApi?.resetPosition?.(),
    toggleClean: () => { uiApi?.syncFromStorage?.(); },
    openShareSettings: () => uiApi?.openShareSettings?.(),
    getState: () => uiApi?.getState?.() || {},
  });

  PlatformAdapter.onPrefChanged(() => {
    currentPrefs = null;
    cachedShareConfig = null;
    uiApi?.syncFromStorage?.();
  });

  let meterDebounceTimer = null;
  let lastSeenHref = window.location.href;
  let exporterBooted = false;

  function scheduleHandoffMeterRefresh() {
    if (meterDebounceTimer) return;
    meterDebounceTimer = setTimeout(() => { meterDebounceTimer = null; uiApi?.refreshHandoffMeter?.(); }, 350);
  }

  function onSpaUrlCheck(forceRefresh = false) {
    const changed = window.location.href !== lastSeenHref;
    if (changed) lastSeenHref = window.location.href;
    mountUI();
    uiApi?.syncRouteVisibility?.();
    if (changed || forceRefresh) uiApi?.refreshHandoffMeter?.();
    if (changed) tryConsumeIncomingHandoff();
  }

  function patchHistoryForSpa() {
    if (!window.history || window.history.__gfseHistoryPatched) return;
    try {
      Object.defineProperty(window.history, '__gfseHistoryPatched', { value: true, enumerable: false, configurable: true });
      for (const method of ['pushState', 'replaceState']) {
        const orig = window.history[method];
        if (typeof orig !== 'function') continue;
        window.history[method] = function (...args) {
          const ret = orig.apply(this, args);
          queueMicrotask(() => onSpaUrlCheck(true));
          return ret;
        };
      }
    } catch { /* ignore read-only history */ }
  }

  function bootExporter() {
    if (exporterBooted) return;
    exporterBooted = true;
    patchHistoryForSpa();
    mountUI();
    const observer = new MutationObserver(() => {
      if (window.location.href !== lastSeenHref) onSpaUrlCheck(true);
      else { mountUI(); uiApi?.syncRouteVisibility?.(); }
      scheduleHandoffMeterRefresh();
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
    window.addEventListener('popstate', () => onSpaUrlCheck(true));
    window.addEventListener('hashchange', () => onSpaUrlCheck(true));
    window.navigation?.addEventListener?.('navigatesuccess', () => onSpaUrlCheck(true));
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') onSpaUrlCheck(true);
    });
    setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      onSpaUrlCheck(true);
    }, 1500);
    Promise.race([initPrefsFromPlatform(), sleep(1500)]).finally(() => {
      mountUI();
      uiApi?.syncFromStorage?.();
      tryConsumeIncomingHandoff();
    });
  }

  if (document.body || document.readyState !== 'loading') bootExporter();
  else document.addEventListener('DOMContentLoaded', bootExporter, { once: true });
