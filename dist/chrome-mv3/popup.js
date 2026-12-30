(() => {
  'use strict';

  const STORAGE_PREFS_KEY = 'vm_gemini_full_export_prefs_v1';
  const SHARE_ENDPOINT_KEY = 'vm_gemini_share_endpoint_v1';
  const SHARE_TOKEN_KEY = 'vm_gemini_share_token_v1';
  const SHARE_LICENSE_KEY = 'vm_gemini_share_license_v1';
  const SHARE_TTL_KEY = 'vm_gemini_share_ttl_v1';
  const GEMINI_HOME_URL = 'https://gemini.google.com/app';

  const tabStatePill = document.getElementById('tabStatePill');
  const openGeminiBanner = document.getElementById('openGeminiBanner');
  const openGeminiBtn = document.getElementById('openGeminiBtn');
  const btnToggleClean = document.getElementById('btnToggleClean');
  const cleanBadge = document.getElementById('cleanBadge');
  const statusMsg = document.getElementById('statusMsg');
  const shareSettingsPanel = document.getElementById('shareSettingsPanel');
  const shareEndpointInput = document.getElementById('shareEndpointInput');
  const shareTokenInput = document.getElementById('shareTokenInput');
  const shareLicenseInput = document.getElementById('shareLicenseInput');
  const saveShareBtn = document.getElementById('saveShareBtn');
  const permStatus = document.getElementById('permStatus');
  const ttlButtons = Array.from(document.querySelectorAll('[data-ttl-days]'));
  const actionButtons = Array.from(document.querySelectorAll('[data-action]'));
  const tooltipEl = document.getElementById('popup-tooltip');

  let activeTabId = null;
  let currentPrefs = { privacyScrub: false };
  let currentTtlDays = 7;

  function normalizeTtl(raw) {
    const n = Number(raw);
    return n === 0 || n === 1 || n === 7 || n === 30 ? n : 7;
  }

  function normalizeEndpoint(raw) {
    return String(raw || '').trim().replace(/\/+$/, '');
  }

  function toOriginPattern(rawUrl) {
    const clean = normalizeEndpoint(rawUrl);
    if (!clean) return null;
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
      return `${parsed.origin}/*`;
    } catch {
      return null;
    }
  }

  function setStatus(msg, kind = '') {
    statusMsg.textContent = msg || '';
    statusMsg.className = 'status' + (kind === 'error' ? ' is-error' : kind === 'ok' ? ' is-ok' : '');
  }

  function syncCleanUi() {
    const on = Boolean(currentPrefs.privacyScrub);
    btnToggleClean.setAttribute('aria-pressed', on ? 'true' : 'false');
    cleanBadge.textContent = on ? 'ON' : 'OFF';
  }

  function syncTtlUi() {
    for (const btn of ttlButtons) {
      btn.setAttribute('aria-pressed', Number(btn.dataset.ttlDays) === currentTtlDays ? 'true' : 'false');
    }
  }

  function setActionsEnabled(enabled) {
    for (const btn of actionButtons) {
      btn.disabled = !enabled;
    }
  }

  async function refreshPermissionBadge(rawEndpoint) {
    const pattern = toOriginPattern(rawEndpoint);
    if (!pattern) {
      permStatus.textContent = 'Endpoint access: not configured';
      return false;
    }
    try {
      const has = await chrome.permissions.contains({ origins: [pattern] });
      permStatus.textContent = has
        ? `Endpoint access: granted (${pattern})`
        : `Endpoint access: click Save & Grant Access for ${pattern}`;
      return has;
    } catch {
      permStatus.textContent = `Endpoint access: pending (${pattern})`;
      return false;
    }
  }

  async function loadSavedState() {
    try {
      const data = await chrome.storage.local.get([
        STORAGE_PREFS_KEY,
        SHARE_ENDPOINT_KEY,
        SHARE_TOKEN_KEY,
        SHARE_LICENSE_KEY,
        SHARE_TTL_KEY,
      ]);
      if (data[STORAGE_PREFS_KEY]) {
        const parsed = typeof data[STORAGE_PREFS_KEY] === 'string'
          ? JSON.parse(data[STORAGE_PREFS_KEY])
          : data[STORAGE_PREFS_KEY];
        currentPrefs = { ...currentPrefs, ...parsed };
      }
      shareEndpointInput.value = String(data[SHARE_ENDPOINT_KEY] || '');
      shareTokenInput.value = String(data[SHARE_TOKEN_KEY] || '');
      shareLicenseInput.value = String(data[SHARE_LICENSE_KEY] || '');
      currentTtlDays = normalizeTtl(data[SHARE_TTL_KEY] ?? 7);
    } catch {
      // Storage unavailable in standalone test without mock
    }
    syncCleanUi();
    syncTtlUi();
    await refreshPermissionBadge(shareEndpointInput.value);
  }

  async function probeActiveTab() {
    setActionsEnabled(false);
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab || typeof tab.id !== 'number') {
        throw new Error('No active tab');
      }
      activeTabId = tab.id;
      const resp = await chrome.tabs.sendMessage(tab.id, { type: 'GFSE_PING' });
      if (resp && resp.ok && resp.active) {
        const turns = Number(resp.userTurns || 0);
        const warn = Boolean(resp.handoffWarn);
        const ready = Boolean(resp.handoffReady);
        const sparkSteps = Number(resp.totalSparkSteps || 0);
        const stepSuffix = sparkSteps > 0 ? `, ${sparkSteps} tool/thinking steps` : '';
        const charsLabel = resp.formattedChars || (Math.round((resp.charCount || 0) / 1000) + 'k chars');
        const turnWord = turns === 1 ? 'turn' : 'turns';
        tabStatePill.dataset.state = ready ? 'active' : (warn ? 'warn' : 'active');
        tabStatePill.textContent = ready
          ? 'Handoff Ready'
          : (turns > 0 ? `Ready · ${turns}t` : 'Gemini Ready');
        tabStatePill.setAttribute(
          'data-tip',
          ready
            ? `Clean-Room Handoff ready (${turns} ${turnWord}, ${charsLabel}${stepSuffix})`
            : (turns > 0
              ? `Active Gemini session: ${turns} ${turnWord} (${charsLabel}${stepSuffix})`
              : 'Active Gemini tab ready to export')
        );
        const handoffBtn = document.getElementById('btnHandoff');
        if (handoffBtn) {
          handoffBtn.setAttribute(
            'data-tip',
            ready
              ? `Clean-Room Handoff ready (${turns} ${turnWord}, ${charsLabel}${stepSuffix}) — open a fresh Gemini tab pre-filled and copied`
              : (turns > 0
                ? `Open a fresh Gemini chat tab with Clean-Room Handoff context pre-filled (${turns} ${turnWord}, ${charsLabel}${stepSuffix})`
                : 'Open a fresh Gemini chat tab with Clean-Room Handoff context pre-filled')
          );
        }
        openGeminiBanner.classList.remove('visible');
        setActionsEnabled(true);
        return;
      }
    } catch {
      // Active tab is not a Gemini conversation page.
    }
    tabStatePill.dataset.state = 'inactive';
    tabStatePill.textContent = 'Not Gemini';
    tabStatePill.setAttribute('data-tip', 'Shows whether the active tab is a supported Gemini chat page');
    openGeminiBanner.classList.add('visible');
    setActionsEnabled(false);
  }

  async function dispatchTabCommand(command, label) {
    if (typeof activeTabId !== 'number') {
      setStatus('Open a Gemini chat tab first.', 'error');
      return;
    }
    try {
      const resp = await chrome.tabs.sendMessage(activeTabId, { type: 'GFSE_COMMAND', command });
      if (resp && resp.ok) {
        setStatus(`Triggered: ${label}`, 'ok');
      } else {
        setStatus(`Could not run ${label}. Reload the Gemini tab.`, 'error');
      }
    } catch {
      setStatus('Reload the Gemini tab and try again.', 'error');
    }
  }

  openGeminiBtn.addEventListener('click', async () => {
    try {
      await chrome.tabs.create({ url: GEMINI_HOME_URL });
      window.close();
    } catch {
      window.open(GEMINI_HOME_URL, '_blank', 'noopener,noreferrer');
    }
  });

  for (const btn of actionButtons) {
    btn.addEventListener('click', () => {
      const cmd = btn.dataset.action;
      if (cmd === 'export-share') {
        const ep = normalizeEndpoint(shareEndpointInput.value);
        const tok = shareTokenInput.value.trim();
        const lic = shareLicenseInput.value.trim();
        if (!ep || (!tok && !lic)) {
          shareSettingsPanel.open = true;
          if (!ep) shareEndpointInput.focus();
          else shareTokenInput.focus();
          setStatus('Set Share Endpoint & Token/Key first.', 'error');
          return;
        }
        dispatchTabCommand(cmd, btn.textContent.trim()).then(() => {
          setStatus('Opening Share Preview on Gemini tab…', 'ok');
          if (window.location.protocol === 'chrome-extension:') {
            setTimeout(() => { try { window.close(); } catch { /* ignore */ } }, 200);
          }
        });
        return;
      }
      dispatchTabCommand(cmd, btn.textContent.trim());
    });
  }

  btnToggleClean.addEventListener('click', async () => {
    currentPrefs.privacyScrub = !currentPrefs.privacyScrub;
    syncCleanUi();
    try {
      await chrome.storage.local.set({ [STORAGE_PREFS_KEY]: JSON.stringify(currentPrefs) });
      if (typeof activeTabId === 'number') {
        chrome.tabs.sendMessage(activeTabId, { type: 'GFSE_COMMAND', command: 'toggle-clean' }).catch(() => {});
      }
      setStatus(currentPrefs.privacyScrub ? 'Privacy Scrub ON' : 'Privacy Scrub OFF', 'ok');
    } catch {
      setStatus('Could not save Privacy Scrub preference.', 'error');
    }
  });

  for (const btn of ttlButtons) {
    btn.addEventListener('click', async () => {
      currentTtlDays = normalizeTtl(btn.dataset.ttlDays);
      syncTtlUi();
      try {
        await chrome.storage.local.set({ [SHARE_TTL_KEY]: currentTtlDays });
      } catch { /* ignore */ }
    });
  }

  saveShareBtn.addEventListener('click', () => {
    const endpoint = normalizeEndpoint(shareEndpointInput.value);
    const token = shareTokenInput.value.trim();
    const licenseKey = shareLicenseInput.value.trim();
    const originPattern = endpoint ? toOriginPattern(endpoint) : null;

    if (endpoint && !originPattern) {
      setStatus('Endpoint must be a valid https:// URL.', 'error');
      return;
    }

    // Call chrome.permissions.request synchronously in the click handler before any await.
    const permPromise = originPattern
      ? chrome.permissions.request({ origins: [originPattern] })
      : Promise.resolve(true);

    (async () => {
      try {
        await chrome.storage.local.set({
          [SHARE_ENDPOINT_KEY]: endpoint,
          [SHARE_TOKEN_KEY]: token,
          [SHARE_LICENSE_KEY]: licenseKey,
          [SHARE_TTL_KEY]: currentTtlDays,
        });
        const granted = await permPromise;
        await refreshPermissionBadge(endpoint);
        if (!endpoint) {
          setStatus('Share settings cleared.', 'ok');
        } else if (granted) {
          setStatus(`Saved & access granted for ${originPattern}.`, 'ok');
        } else {
          setStatus(`Saved, but access was denied for ${originPattern}.`, 'error');
        }
      } catch (err) {
        setStatus(err?.message || 'Failed to save share settings.', 'error');
      }
    })();
  });

  // --- WCAG 2.2 SC 1.4.13 Custom Tooltip Controller ---
  let tipTimer = null;
  let tipHideTimer = null;
  let tipActiveTrigger = null;
  let tipLastClosedAt = 0;

  function positionTooltip(trigger) {
    const rect = trigger.getBoundingClientRect();
    const tipRect = tooltipEl.getBoundingClientRect();
    const gap = 8;
    let top = rect.top - tipRect.height - gap;
    if (top < 6) top = Math.min(window.innerHeight - tipRect.height - 6, rect.bottom + gap);
    let left = rect.left + (rect.width - tipRect.width) / 2;
    left = Math.max(6, Math.min(left, window.innerWidth - tipRect.width - 6));
    tooltipEl.style.top = `${Math.round(Math.max(6, top))}px`;
    tooltipEl.style.left = `${Math.round(left)}px`;
  }

  function showTooltip(trigger, immediate) {
    const text = trigger.getAttribute('data-tip');
    if (!text) return;
    clearTimeout(tipTimer);
    clearTimeout(tipHideTimer);
    const kbd = trigger.getAttribute('data-kbd') || '';
    const instant = immediate || (Date.now() - tipLastClosedAt < 300);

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
      trigger.setAttribute('aria-describedby', tooltipEl.id);
    };

    if (instant) openNow();
    else tipTimer = setTimeout(openNow, 240);
  }

  function hideTooltip(immediate, resetWarmup = false) {
    clearTimeout(tipTimer);
    clearTimeout(tipHideTimer);
    const closeNow = () => {
      if (tipActiveTrigger) {
        tipActiveTrigger.removeAttribute('aria-describedby');
        tipActiveTrigger = null;
      }
      tooltipEl.classList.remove('open');
      tooltipEl.setAttribute('aria-hidden', 'true');
      tipLastClosedAt = resetWarmup ? 0 : Date.now();
    };
    if (immediate) closeNow();
    else tipHideTimer = setTimeout(closeNow, 100);
  }

  document.addEventListener('pointerover', e => {
    const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (t && e.pointerType !== 'touch' && t !== tipActiveTrigger) showTooltip(t, false);
  });
  document.addEventListener('pointerout', e => {
    const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    const rel = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip]') : null;
    if (t && t === tipActiveTrigger && rel !== t && e.relatedTarget !== tooltipEl) hideTooltip(false);
  });
  tooltipEl.addEventListener('pointerenter', () => clearTimeout(tipHideTimer));
  tooltipEl.addEventListener('pointerleave', () => hideTooltip(false));
  document.addEventListener('focusin', e => {
    const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
    if (t && t.matches(':focus-visible')) showTooltip(t, true);
  });
  document.addEventListener('focusout', () => hideTooltip(true));
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && tooltipEl.classList.contains('open')) {
      e.stopPropagation();
      hideTooltip(true, true);
    }
  });

  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_PREFS_KEY]?.newValue) {
        try {
          const parsed = typeof changes[STORAGE_PREFS_KEY].newValue === 'string'
            ? JSON.parse(changes[STORAGE_PREFS_KEY].newValue)
            : changes[STORAGE_PREFS_KEY].newValue;
          currentPrefs = { ...currentPrefs, ...parsed };
          syncCleanUi();
        } catch { /* ignore */ }
      }
      if (changes[SHARE_TTL_KEY]?.newValue !== undefined) {
        currentTtlDays = normalizeTtl(changes[SHARE_TTL_KEY].newValue);
        syncTtlUi();
      }
    });
  }

  loadSavedState();
  probeActiveTab();
})();
