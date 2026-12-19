  // =========================================================================
  // Platform Adapter: Chrome Manifest V3 Content Script
  // =========================================================================

  function safeLocalGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeLocalSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {
      // ignore
    }
  }

  function safeLocalRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  const PRIVATE_PREF_KEYS = new Set([
    'vm_gemini_share_endpoint_v1',
    'vm_gemini_share_token_v1',
    'vm_gemini_share_license_v1',
    'vm_gemini_share_ttl_v1',
  ]);

  function isPrivatePrefKey(key) {
    return PRIVATE_PREF_KEYS.has(key);
  }

  function isSafeHttpUrl(rawUrl) {
    try {
      const u = new URL(String(rawUrl || ''));
      return u.protocol === 'https:' || u.protocol === 'http:';
    } catch {
      return false;
    }
  }

  const mv3PrefCache = new Map();

  function hasChromeStorage() {
    return typeof chrome !== 'undefined' && Boolean(chrome.storage && chrome.storage.local);
  }

  function hasChromeRuntime() {
    return typeof chrome !== 'undefined' && Boolean(chrome.runtime && typeof chrome.runtime.sendMessage === 'function');
  }

  async function sendRuntimeMessage(payload) {
    if (!hasChromeRuntime()) {
      throw new Error('Extension runtime messaging is unavailable.');
    }
    return chrome.runtime.sendMessage(payload);
  }

  const PlatformAdapter = {
    kind: 'chrome-mv3',

    async getPref(key, defaultValue = null) {
      if (hasChromeStorage()) {
        try {
          const result = await chrome.storage.local.get(key);
          if (Object.prototype.hasOwnProperty.call(result, key) && result[key] !== undefined && result[key] !== null) {
            mv3PrefCache.set(key, result[key]);
            return result[key];
          }
        } catch { /* fall through */ }
      }
      if (mv3PrefCache.has(key)) return mv3PrefCache.get(key);
      if (isPrivatePrefKey(key)) return defaultValue;
      const raw = safeLocalGet(key);
      if (raw !== null) {
        mv3PrefCache.set(key, raw);
        return raw;
      }
      return defaultValue;
    },

    getPrefSync(key, defaultValue = null) {
      if (mv3PrefCache.has(key)) return mv3PrefCache.get(key);
      if (isPrivatePrefKey(key)) return defaultValue;
      const raw = safeLocalGet(key);
      return raw !== null ? raw : defaultValue;
    },

    async setPref(key, value) {
      mv3PrefCache.set(key, value);
      if (hasChromeStorage()) {
        try {
          await chrome.storage.local.set({ [key]: value });
        } catch { /* ignore */ }
      }
      if (!isPrivatePrefKey(key)) {
        safeLocalSet(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    },

    setPrefSync(key, value) {
      mv3PrefCache.set(key, value);
      if (hasChromeStorage()) {
        try {
          chrome.storage.local.set({ [key]: value }).catch(() => {});
        } catch { /* ignore */ }
      }
      if (!isPrivatePrefKey(key)) {
        safeLocalSet(key, typeof value === 'string' ? value : JSON.stringify(value));
      }
    },

    async deletePref(key) {
      mv3PrefCache.delete(key);
      if (hasChromeStorage()) {
        try {
          await chrome.storage.local.remove(key);
        } catch { /* ignore */ }
      }
      if (!isPrivatePrefKey(key)) safeLocalRemove(key);
    },

    deletePrefSync(key) {
      mv3PrefCache.delete(key);
      if (hasChromeStorage()) {
        try {
          chrome.storage.local.remove(key).catch(() => {});
        } catch { /* ignore */ }
      }
      if (!isPrivatePrefKey(key)) safeLocalRemove(key);
    },

    onPrefChanged(callback) {
      if (typeof chrome === 'undefined' || !chrome.storage || !chrome.storage.onChanged) {
        return () => {};
      }
      const listener = (changes, areaName) => {
        if (areaName !== 'local') return;
        for (const [key, change] of Object.entries(changes)) {
          if (change.newValue === undefined) mv3PrefCache.delete(key);
          else mv3PrefCache.set(key, change.newValue);
        }
        callback(changes);
      };
      chrome.storage.onChanged.addListener(listener);
      return () => chrome.storage.onChanged.removeListener(listener);
    },

    async fetchBinaryAsDataUrl(url) {
      const resp = await sendRuntimeMessage({ type: 'GFSE_FETCH_IMAGE_DATA_URL', url });
      if (!resp || !resp.ok || !resp.dataUrl) {
        throw new Error(resp?.error || 'Background image fetch failed');
      }
      return resp.dataUrl;
    },

    async requestEndpointOrigin(originPattern) {
      if (!originPattern) return { ok: false, granted: false, error: 'Invalid HTTPS endpoint origin.' };
      // Host permissions are requested synchronously in popup.js during a direct click gesture;
      // content scripts only check whether access is already granted.
      try {
        const check = await sendRuntimeMessage({ type: 'GFSE_CHECK_ENDPOINT_ORIGIN', originPattern });
        return check || { ok: false, granted: false, error: 'Permission check returned no response.' };
      } catch (err) {
        return { ok: false, granted: false, error: err?.message || String(err) };
      }
    },

    async postSharePayload({ url, headers, htmlContent, originPattern }) {
      const resp = await sendRuntimeMessage({
        type: 'GFSE_POST_SHARE_PAYLOAD',
        url,
        headers,
        htmlContent,
        originPattern,
      });
      if (!resp || !resp.ok) {
        const err = new Error(resp?.error || 'Share upload failed via extension background worker.');
        if (resp?.needsPermission) err.needsPermission = true;
        throw err;
      }
      if (!resp.data || !resp.data.url || !isSafeHttpUrl(resp.data.url)) {
        throw new Error('Share endpoint did not return a valid http(s) url field.');
      }
      return resp.data;
    },

    registerCommands(handlers) {
      if (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.onMessage) return;
      chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
        if (!sender || !chrome.runtime.id || sender.id !== chrome.runtime.id) return undefined;
        if (!message || typeof message.type !== 'string') return undefined;

        if (message.type === 'GFSE_PING') {
          const state = handlers.getState ? handlers.getState() : {};
          sendResponse({ ok: true, active: true, ...state });
          return undefined;
        }
        if (message.type === 'GFSE_GET_STATE') {
          const state = handlers.getState ? handlers.getState() : {};
          sendResponse({ ok: true, ...state });
          return undefined;
        }
        if (message.type === 'GFSE_COMMAND') {
          const cmd = message.command;
          let handled = true;
          switch (cmd) {
            case 'export-html': handlers.exportHtml?.(); break;
            case 'export-pdf': handlers.exportPdf?.(); break;
            case 'export-json': handlers.exportJson?.(); break;
            case 'export-share': handlers.exportShare?.(); break;
            case 'cleanroom-handoff': handlers.cleanroomHandoff?.(); break;
            case 'toggle-toolbar': handlers.toggleToolbar?.(); break;
            case 'reset-position': handlers.resetPosition?.(); break;
            case 'toggle-clean': handlers.toggleClean?.(); break;
            case 'open-share-settings': handlers.openShareSettings?.(); break;
            default: handled = false; break;
          }
          const state = handlers.getState ? handlers.getState() : {};
          sendResponse({ ok: handled, command: cmd, ...state });
          return undefined;
        }
        return undefined;
      });
    },
  };
