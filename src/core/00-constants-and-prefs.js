  // =========================================================================
  // 0. Constants, Storage & Preferences Helpers (Sandboxed / file:// Safe)
  // =========================================================================

  const UI_ID = 'vm-gemini-full-export-bar';
  const MODAL_HOST_ID = 'vm-gemini-share-preview-host';
  const EXPORTER_VERSION = '1.8.2';
  const SCHEMA_VERSION = '1.5';
  const STORAGE_COLLAPSED_KEY = 'vm_gemini_full_export_collapsed';
  const STORAGE_HIDDEN_KEY = 'vm_gemini_full_export_hidden_v1';
  const STORAGE_POS_KEY = 'vm_gemini_full_export_pos_v1';
  const STORAGE_PREFS_KEY = 'vm_gemini_full_export_prefs_v1';
  const STORAGE_ACTIVE_VERSION_KEY = 'vm_gemini_exporter_latest_ver_v1';
  const HANDOFF_SPARK_STEP_WARN_THRESHOLD = 80;
  const PENDING_HANDOFF_KEY = 'vm_gemini_pending_handoff_v1';
  const SHARE_ENDPOINT_KEY = 'vm_gemini_share_endpoint_v1';
  const SHARE_TOKEN_KEY = 'vm_gemini_share_token_v1';
  const SHARE_LICENSE_KEY = 'vm_gemini_share_license_v1';
  const SHARE_TTL_KEY = 'vm_gemini_share_ttl_v1';
  const HANDOFF_TTL_MS = 5 * 60 * 1000;

  const VIEWPORT_MARGIN = 8;
  const MOUSE_DRAG_THRESHOLD_PX = 6;
  const TOUCH_HOLD_MS = 320;
  const TOUCH_CANCEL_MOVE_PX = 10;

  const DEFAULT_PREFS = {
    privacyScrub: false,
    scrubThinking: true,
    scrubTimestamps: true,
    customRedactions: '',
    pdfTheme: 'dark', // 'dark' (default screen/Discord) | 'light' (grayscale/black-toner print)
    showHandoffBtn: true,
    handoffTurnThreshold: 15,
    handoffCharThreshold: 60000,
  };

  let isExporting = false;
  let uiApi = null;
  let currentPrefs = null;
  let cachedShareConfig = null;

  function safeStorageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeStorageSet(key, val) {
    try {
      localStorage.setItem(key, val);
    } catch {
      // ignore
    }
  }

  function safeStorageRemove(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // ignore
    }
  }

  function compareSemver(a, b) {
    const parse = s => String(s || '').trim().replace(/^v/i, '').split('.').slice(0, 3).map(p => {
      const n = parseInt(p, 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
    const pa = parse(a);
    const pb = parse(b);
    for (let i = 0; i < 3; i++) {
      const da = pa[i] || 0;
      const db = pb[i] || 0;
      if (da > db) return 1;
      if (da < db) return -1;
    }
    return 0;
  }

  function syncActiveVersionStamp() {
    const stored = String(safeStorageGet(STORAGE_ACTIVE_VERSION_KEY) || '').trim();
    if (!stored || compareSemver(EXPORTER_VERSION, stored) >= 0) {
      if (stored !== EXPORTER_VERSION) {
        safeStorageSet(STORAGE_ACTIVE_VERSION_KEY, EXPORTER_VERSION);
      }
      return { stale: false, latestVersion: EXPORTER_VERSION };
    }
    return { stale: true, latestVersion: stored };
  }

  function isMv3ContextInvalidated() {
    return typeof PlatformAdapter !== 'undefined' &&
      PlatformAdapter.kind === 'chrome-mv3' &&
      (typeof chrome === 'undefined' || !chrome.runtime || !chrome.runtime.id);
  }

  function normalizePrefs(parsed) {
    const src = parsed && typeof parsed === 'object' ? parsed : {};
    return {
      privacyScrub: Boolean(src.privacyScrub),
      scrubThinking: src.scrubThinking !== false,
      scrubTimestamps: src.scrubTimestamps !== false,
      customRedactions: typeof src.customRedactions === 'string' ? src.customRedactions : '',
      pdfTheme: src.pdfTheme === 'light' ? 'light' : 'dark',
      showHandoffBtn: src.showHandoffBtn !== false,
      handoffTurnThreshold: Number.isFinite(Number(src.handoffTurnThreshold))
        ? Math.min(100, Math.max(4, Math.round(Number(src.handoffTurnThreshold))))
        : DEFAULT_PREFS.handoffTurnThreshold,
      handoffCharThreshold: Number.isFinite(Number(src.handoffCharThreshold))
        ? Math.min(500000, Math.max(10000, Math.round(Number(src.handoffCharThreshold))))
        : DEFAULT_PREFS.handoffCharThreshold,
    };
  }

  function normalizeShareTtl(raw) {
    const n = Number(raw);
    if (n === 0 || n === 1 || n === 7 || n === 30) return n;
    return 7;
  }

  function normalizeEndpointUrl(raw) {
    return String(raw || '').trim().replace(/\/+$/, '');
  }

  function toOriginPattern(endpointUrl) {
    const clean = normalizeEndpointUrl(endpointUrl);
    if (!clean) return null;
    try {
      const parsed = new URL(clean);
      if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
      return `${parsed.origin}/*`;
    } catch {
      return null;
    }
  }

  function buildShareRequestConfig(endpoint, token, licenseKey = '', ttlDays = 7) {
    const cleanEndpoint = normalizeEndpointUrl(endpoint);
    const cleanToken = String(token || '').trim();
    const cleanLicense = String(licenseKey || '').trim();
    const cleanTtl = normalizeShareTtl(ttlDays);
    const baseShare = cleanEndpoint.endsWith('/api/share') ? cleanEndpoint : `${cleanEndpoint}/api/share`;
    const sep = baseShare.includes('?') ? '&' : '?';
    const url = `${baseShare}${sep}ttl_days=${encodeURIComponent(String(cleanTtl))}`;
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
    };
    if (cleanToken) headers.Authorization = `Bearer ${cleanToken}`;
    if (cleanLicense) headers['X-License-Key'] = cleanLicense;
    return {
      url,
      originPattern: toOriginPattern(cleanEndpoint),
      headers,
      ttlDays: cleanTtl,
    };
  }

  function loadPrefs() {
    if (currentPrefs) return currentPrefs;
    try {
      const raw = PlatformAdapter.getPrefSync(STORAGE_PREFS_KEY, null);
      if (!raw) return { ...DEFAULT_PREFS };
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return normalizePrefs(parsed);
    } catch {
      return { ...DEFAULT_PREFS };
    }
  }

  function savePrefs(prefs) {
    currentPrefs = normalizePrefs(prefs);
    PlatformAdapter.setPrefSync(STORAGE_PREFS_KEY, JSON.stringify(currentPrefs));
  }

  function loadShareConfig() {
    if (cachedShareConfig) return { ...cachedShareConfig };
    let endpoint = '';
    let token = '';
    let licenseKey = '';
    let ttlDays = 7;
    try {
      endpoint = normalizeEndpointUrl(PlatformAdapter.getPrefSync(SHARE_ENDPOINT_KEY, ''));
      token = String(PlatformAdapter.getPrefSync(SHARE_TOKEN_KEY, '') || '').trim();
      licenseKey = String(PlatformAdapter.getPrefSync(SHARE_LICENSE_KEY, '') || '').trim();
      ttlDays = normalizeShareTtl(PlatformAdapter.getPrefSync(SHARE_TTL_KEY, 7));
    } catch { /* ignore */ }
    cachedShareConfig = { endpoint, token, licenseKey, ttlDays };
    return { ...cachedShareConfig };
  }

  function saveShareConfig(endpoint, token, ttlDays = 7, licenseKey = '') {
    const cleanUrl = normalizeEndpointUrl(endpoint);
    const cleanTok = String(token || '').trim();
    const cleanLic = String(licenseKey || '').trim();
    const cleanTtl = normalizeShareTtl(ttlDays);
    cachedShareConfig = { endpoint: cleanUrl, token: cleanTok, licenseKey: cleanLic, ttlDays: cleanTtl };
    try {
      PlatformAdapter.setPrefSync(SHARE_ENDPOINT_KEY, cleanUrl);
      PlatformAdapter.setPrefSync(SHARE_TOKEN_KEY, cleanTok);
      PlatformAdapter.setPrefSync(SHARE_LICENSE_KEY, cleanLic);
      PlatformAdapter.setPrefSync(SHARE_TTL_KEY, cleanTtl);
    } catch { /* ignore */ }
  }

  async function initPrefsFromPlatform() {
    try {
      const rawPrefs = await PlatformAdapter.getPref(STORAGE_PREFS_KEY, null);
      if (rawPrefs) {
        const parsed = typeof rawPrefs === 'string' ? JSON.parse(rawPrefs) : rawPrefs;
        currentPrefs = normalizePrefs(parsed);
      } else {
        currentPrefs = loadPrefs();
      }
      const [endpoint, token, licenseKey, ttlRaw] = await Promise.all([
        PlatformAdapter.getPref(SHARE_ENDPOINT_KEY, ''),
        PlatformAdapter.getPref(SHARE_TOKEN_KEY, ''),
        PlatformAdapter.getPref(SHARE_LICENSE_KEY, ''),
        PlatformAdapter.getPref(SHARE_TTL_KEY, 7),
      ]);
      cachedShareConfig = {
        endpoint: normalizeEndpointUrl(endpoint),
        token: String(token || '').trim(),
        licenseKey: String(licenseKey || '').trim(),
        ttlDays: normalizeShareTtl(ttlRaw),
      };
    } catch {
      currentPrefs = currentPrefs || { ...DEFAULT_PREFS };
    }
  }
