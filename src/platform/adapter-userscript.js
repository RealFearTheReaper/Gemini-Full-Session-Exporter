  // =========================================================================
  // Platform Adapter: Userscript (Tampermonkey / Violentmonkey + localStorage fallback)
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

  function gmBlobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }

  function gmFetchBinaryAsDataUrl(url) {
    return new Promise((resolve, reject) => {
      if (typeof GM_xmlhttpRequest !== 'function') {
        reject(new Error('GM_xmlhttpRequest unavailable'));
        return;
      }
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        responseType: 'blob',
        anonymous: false,
        timeout: 20000,
        onload: async res => {
          if (res.status >= 200 && res.status < 300 && res.response) {
            try {
              const dataUrl = await gmBlobToDataUrl(res.response);
              resolve(dataUrl);
            } catch (err) {
              reject(err);
            }
          } else {
            reject(new Error(`GM HTTP ${res.status}`));
          }
        },
        onerror: () => reject(new Error('GM network error')),
        ontimeout: () => reject(new Error('GM timeout')),
      });
    });
  }

  const PlatformAdapter = {
    kind: 'userscript',

    async getPref(key, defaultValue = null) {
      try {
        if (typeof GM_getValue === 'function') {
          const val = GM_getValue(key, undefined);
          if (val !== undefined && val !== null) return val;
        }
      } catch { /* ignore */ }
      const raw = safeLocalGet(key);
      return raw !== null ? raw : defaultValue;
    },

    getPrefSync(key, defaultValue = null) {
      try {
        if (typeof GM_getValue === 'function') {
          const val = GM_getValue(key, undefined);
          if (val !== undefined && val !== null) return val;
        }
      } catch { /* ignore */ }
      const raw = safeLocalGet(key);
      return raw !== null ? raw : defaultValue;
    },

    async setPref(key, value) {
      try {
        if (typeof GM_setValue === 'function') GM_setValue(key, value);
      } catch { /* ignore */ }
      safeLocalSet(key, typeof value === 'string' ? value : JSON.stringify(value));
    },

    setPrefSync(key, value) {
      try {
        if (typeof GM_setValue === 'function') GM_setValue(key, value);
      } catch { /* ignore */ }
      safeLocalSet(key, typeof value === 'string' ? value : JSON.stringify(value));
    },

    async deletePref(key) {
      try {
        if (typeof GM_deleteValue === 'function') GM_deleteValue(key);
      } catch { /* ignore */ }
      safeLocalRemove(key);
    },

    deletePrefSync(key) {
      try {
        if (typeof GM_deleteValue === 'function') GM_deleteValue(key);
      } catch { /* ignore */ }
      safeLocalRemove(key);
    },

    onPrefChanged(_callback) {
      return () => {};
    },

    async fetchBinaryAsDataUrl(url) {
      return gmFetchBinaryAsDataUrl(url);
    },

    async requestEndpointOrigin(_originPattern) {
      return { ok: true, granted: true };
    },

    postSharePayload({ url, headers, htmlContent }) {
      return new Promise((resolve, reject) => {
        if (typeof GM_xmlhttpRequest !== 'function') {
          reject(new Error('GM_xmlhttpRequest is unavailable in this userscript manager.'));
          return;
        }
        GM_xmlhttpRequest({
          method: 'POST',
          url,
          headers,
          data: htmlContent,
          timeout: 45000,
          onload(resp) {
            if (resp.status < 200 || resp.status >= 300) {
              reject(new Error(`Upload failed (HTTP ${resp.status}): ${(resp.responseText || '').slice(0, 180)}`));
              return;
            }
            try {
              const parsed = JSON.parse(resp.responseText || '{}');
              if (!parsed.url) {
                reject(new Error('Share endpoint did not return a url field.'));
                return;
              }
              resolve(parsed);
            } catch (e) {
              reject(new Error(`Invalid JSON response from share endpoint: ${e.message}`));
            }
          },
          onerror() {
            reject(new Error('Network error while uploading HTML share.'));
          },
          ontimeout() {
            reject(new Error('Timed out waiting for share endpoint.'));
          },
        });
      });
    },

    registerCommands(handlers) {
      if (typeof GM_registerMenuCommand !== 'function') return;
      GM_registerMenuCommand('Export Full Gemini Session (.html)', () => handlers.exportHtml?.());
      GM_registerMenuCommand('Share Full Gemini Session (Copy Link)', () => handlers.exportShare?.());
      GM_registerMenuCommand('Export Full Gemini Session (.pdf)', () => handlers.exportPdf?.());
      GM_registerMenuCommand('Export Full Gemini Session (.json)', () => handlers.exportJson?.());
      GM_registerMenuCommand('Start Clean-Room Handoff in New Tab', () => handlers.cleanroomHandoff?.());
      GM_registerMenuCommand('Show / Hide Export Toolbar', () => handlers.toggleToolbar?.());
      GM_registerMenuCommand('Reset Export Toolbar Position', () => handlers.resetPosition?.());
    },
  };
