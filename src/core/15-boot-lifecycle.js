  // =========================================================================
  // 15. SPA Routing, Cross-Window Stale-PWA Version Guard & Boot Lifecycle
  // =========================================================================

  function checkRuntimeVersionGuard() {
    if (isMv3ContextInvalidated()) {
      uiApi?.showFallbackAction?.(
        'Reload Tab',
        () => window.location.reload(),
        'Extension was updated in Chrome. Click to reload this tab.',
        { variant: 'warn' }
      );
      return { stale: true, latestVersion: '' };
    }
    const status = syncActiveVersionStamp();
    if (status.stale) {
      uiApi?.showFallbackAction?.(
        `Reload for v${status.latestVersion}`,
        () => window.location.reload(),
        `Newer exporter v${status.latestVersion} is installed in this browser (this window is running v${EXPORTER_VERSION}). Click to reload.`,
        { variant: 'warn' }
      );
    }
    return status;
  }

  PlatformAdapter.registerCommands({
    exportHtml: () => runExport('html'),
    exportShare: () => runExport('share'),
    exportPdf: () => runExport('pdf'),
    exportJson: () => runExport('json'),
    cleanroomHandoff: () => {
      const st = measureLiveSessionState();
      launchHandoffToNewTab(st.detectedHandoff || st.olderHandoff || buildInstantDomSnapshotPrompt());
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
    checkRuntimeVersionGuard();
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
    checkRuntimeVersionGuard();
    const observer = new MutationObserver(() => {
      if (window.location.href !== lastSeenHref) onSpaUrlCheck(true);
      else { mountUI(); uiApi?.syncRouteVisibility?.(); }
      scheduleHandoffMeterRefresh();
    });
    if (document.documentElement) {
      observer.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    }
    window.addEventListener('storage', e => {
      if (!e || !e.key || e.key === STORAGE_ACTIVE_VERSION_KEY) checkRuntimeVersionGuard();
    });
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
      checkRuntimeVersionGuard();
      uiApi?.syncFromStorage?.();
      tryConsumeIncomingHandoff();
    });
  }

  if (document.body || document.readyState !== 'loading') bootExporter();
  else document.addEventListener('DOMContentLoaded', bootExporter, { once: true });
