'use strict';

const ALLOWED_IMAGE_SUFFIXES = ['.googleusercontent.com', '.ggpht.com'];

function isValidHttpsOriginPattern(pattern) {
  if (typeof pattern !== 'string') return false;
  if (!/^https:\/\/[^/*]+\/\*$/.test(pattern)) return false;
  try {
    const parsed = new URL(pattern.slice(0, -1));
    return parsed.protocol === 'https:' && Boolean(parsed.hostname) && !parsed.hostname.includes('*');
  } catch {
    return false;
  }
}

function toOriginPatternFromUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    if (parsed.protocol !== 'https:' || !parsed.hostname) return null;
    return `${parsed.origin}/*`;
  } catch {
    return null;
  }
}

function isSafeHttpUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || ''));
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isBuiltInImageHost(hostname) {
  const host = String(hostname || '').toLowerCase();
  if (host === 'gemini.google.com') return true;
  return ALLOWED_IMAGE_SUFFIXES.some(suffix => host.endsWith(suffix));
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function handleFetchImageDataUrl(url) {
  let parsed;
  try {
    parsed = new URL(String(url || ''));
  } catch {
    return { ok: false, error: 'Invalid image URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Only HTTPS image URLs are supported.' };
  }

  if (!isBuiltInImageHost(parsed.hostname)) {
    const originPattern = `${parsed.origin}/*`;
    const hasOrigin = await chrome.permissions.contains({ origins: [originPattern] });
    if (!hasOrigin) {
      return { ok: false, error: `Host permission not granted for ${parsed.origin}.` };
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const resp = await fetch(parsed.toString(), {
      method: 'GET',
      credentials: 'include',
      signal: controller.signal,
    });
    if (!resp.ok) {
      return { ok: false, error: `HTTP ${resp.status} fetching image.` };
    }
    const contentType = (resp.headers.get('content-type') || 'image/png').split(';')[0].trim();
    const buf = await resp.arrayBuffer();
    if (!buf.byteLength) {
      return { ok: false, error: 'Empty image payload.' };
    }
    const b64 = arrayBufferToBase64(buf);
    return { ok: true, dataUrl: `data:${contentType};base64,${b64}` };
  } catch (err) {
    return { ok: false, error: err?.name === 'AbortError' ? 'Image fetch timed out.' : (err?.message || 'Image fetch error.') };
  } finally {
    clearTimeout(timer);
  }
}

async function handlePostSharePayload(message) {
  const targetUrl = String(message.url || '');
  const originPattern = isValidHttpsOriginPattern(message.originPattern)
    ? message.originPattern
    : toOriginPatternFromUrl(targetUrl);

  let parsed;
  try {
    parsed = new URL(targetUrl);
  } catch {
    return { ok: false, error: 'Invalid share endpoint URL.' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, error: 'Share endpoint must use HTTPS.' };
  }
  if (!originPattern || !isValidHttpsOriginPattern(originPattern)) {
    return { ok: false, error: 'Invalid HTTPS origin pattern for share endpoint.' };
  }

  const granted = await chrome.permissions.contains({ origins: [originPattern] });
  if (!granted) {
    return {
      ok: false,
      needsPermission: true,
      error: `Grant host access to ${originPattern} in the extension popup Settings before sharing.`,
    };
  }

  const headers = {};
  const rawHeaders = message.headers && typeof message.headers === 'object' ? message.headers : {};
  for (const [k, v] of Object.entries(rawHeaders)) {
    const lk = k.toLowerCase();
    if (lk === 'content-type' || lk === 'authorization' || lk === 'x-license-key') {
      if (typeof v === 'string' && v.trim()) headers[k] = v;
    }
  }
  if (!headers['Content-Type']) headers['Content-Type'] = 'text/html; charset=utf-8';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 45000);
  try {
    const resp = await fetch(parsed.toString(), {
      method: 'POST',
      headers,
      body: String(message.htmlContent || ''),
      signal: controller.signal,
    });
    const text = await resp.text();
    if (!resp.ok) {
      return {
        ok: false,
        status: resp.status,
        error: `Upload failed (HTTP ${resp.status}): ${text.slice(0, 180)}`,
      };
    }
    let data;
    try {
      data = JSON.parse(text || '{}');
    } catch (err) {
      return { ok: false, error: `Invalid JSON response from share endpoint: ${err.message}` };
    }
    if (!data || !data.url || !isSafeHttpUrl(data.url)) {
      return { ok: false, error: 'Share endpoint did not return a valid http(s) url field.' };
    }
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: err?.name === 'AbortError'
        ? 'Timed out waiting for share endpoint.'
        : (err?.message || 'Network error while uploading HTML share.'),
    };
  } finally {
    clearTimeout(timer);
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!sender || !chrome.runtime.id || sender.id !== chrome.runtime.id) {
    return undefined;
  }
  if (!message || typeof message.type !== 'string') return undefined;

  // Preserve the user gesture by invoking chrome.permissions.request synchronously before any await.
  if (message.type === 'GFSE_REQUEST_ENDPOINT_ORIGIN') {
    const originPattern = message.originPattern;
    if (!isValidHttpsOriginPattern(originPattern)) {
      sendResponse({ ok: false, granted: false, error: 'Enter a valid https:// endpoint URL first.' });
      return undefined;
    }
    chrome.permissions.request({ origins: [originPattern] })
      .then(granted => sendResponse({ ok: Boolean(granted), granted: Boolean(granted) }))
      .catch(err => sendResponse({ ok: false, granted: false, error: err?.message || 'Permission request failed.' }));
    return true;
  }

  if (message.type === 'GFSE_CHECK_ENDPOINT_ORIGIN') {
    const originPattern = message.originPattern;
    if (!isValidHttpsOriginPattern(originPattern)) {
      sendResponse({ ok: false, granted: false, error: 'Invalid HTTPS origin pattern.' });
      return undefined;
    }
    (async () => {
      try {
        const granted = await chrome.permissions.contains({ origins: [originPattern] });
        sendResponse({ ok: true, granted: Boolean(granted) });
      } catch (err) {
        sendResponse({ ok: false, granted: false, error: err?.message || 'Permission check failed.' });
      }
    })();
    return true;
  }

  if (message.type === 'GFSE_FETCH_IMAGE_DATA_URL') {
    (async () => {
      const result = await handleFetchImageDataUrl(message.url);
      sendResponse(result);
    })();
    return true;
  }

  if (message.type === 'GFSE_POST_SHARE_PAYLOAD') {
    (async () => {
      const result = await handlePostSharePayload(message);
      sendResponse(result);
    })();
    return true;
  }

  return undefined;
});

chrome.commands.onCommand.addListener(async command => {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab || typeof tab.id !== 'number') return;
    await chrome.tabs.sendMessage(tab.id, { type: 'GFSE_COMMAND', command });
  } catch {
    // Active tab is not a supported Gemini page or content script is not ready.
  }
});
