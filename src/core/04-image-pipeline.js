  // =========================================================================
  // 4. Image Embedding Pipeline (CORS-Bypassing via PlatformAdapter)
  // =========================================================================

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => resolve(reader.result);
      reader.onerror = () => reject(new Error('FileReader failed'));
      reader.readAsDataURL(blob);
    });
  }

  function canvasToDataUrl(imgEl) {
    try {
      const w = imgEl.naturalWidth || imgEl.width;
      const h = imgEl.naturalHeight || imgEl.height;
      if (!w || !h) return null;
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(imgEl, 0, 0, w, h);
      return canvas.toDataURL('image/png');
    } catch {
      return null;
    }
  }

  async function imageElementToDataUrl(imgEl, cache) {
    const src = imgEl.currentSrc || imgEl.getAttribute('src') || '';
    if (!src) return { dataUrl: '', originalSrc: '', embedded: false };
    if (src.startsWith('data:')) return { dataUrl: src, originalSrc: src, embedded: true };
    if (cache.has(src)) return cache.get(src);

    let result = { dataUrl: src, originalSrc: src, embedded: false };

    if (src.startsWith('blob:') || src.startsWith(window.location.origin)) {
      try {
        const res = await fetch(src, { credentials: 'include' });
        if (res.ok) {
          const blob = await res.blob();
          if (blob.size > 0) {
            result = { dataUrl: await blobToDataUrl(blob), originalSrc: src, embedded: true };
            cache.set(src, result);
            return result;
          }
        }
      } catch { /* fall through */ }
    }

    try {
      const dataUrl = await PlatformAdapter.fetchBinaryAsDataUrl(src);
      if (dataUrl && String(dataUrl).startsWith('data:')) {
        result = { dataUrl, originalSrc: src, embedded: true };
        cache.set(src, result);
        return result;
      }
    } catch { /* fall through */ }

    try {
      const res = await fetch(src, { credentials: 'include', mode: 'cors' });
      if (res.ok) {
        const blob = await res.blob();
        if (blob.size > 0) {
          result = { dataUrl: await blobToDataUrl(blob), originalSrc: src, embedded: true };
          cache.set(src, result);
          return result;
        }
      }
    } catch { /* fall through */ }

    const fromCanvas = canvasToDataUrl(imgEl);
    if (fromCanvas) result = { dataUrl: fromCanvas, originalSrc: src, embedded: true };

    cache.set(src, result);
    return result;
  }

  function isContentImage(imgEl) {
    if (!imgEl || imgEl.tagName.toLowerCase() !== 'img') return false;
    const src = imgEl.currentSrc || imgEl.getAttribute('src') || '';
    if (!src) return false;

    if (
      imgEl.closest(
        'mat-icon, gem-icon, gem-icon-button, response-actions, message-actions, .response-footer, .action-buttons, .feedback-buttons'
      )
    ) {
      return false;
    }

    const alt = (imgEl.getAttribute('alt') || '').trim().toLowerCase();
    if (/\b(icon|logo|avatar|profile\s*photo|google\s*account|sparkle|badge|favicon)\b/i.test(alt)) {
      return false;
    }
    if (/gstatic\.com\/.*(mediatype|icon|favicon|symbol)/i.test(src)) return false;

    const w = imgEl.naturalWidth || imgEl.clientWidth || 0;
    const h = imgEl.naturalHeight || imgEl.clientHeight || 0;
    if (w > 0 && h > 0 && w <= 44 && h <= 44) return false;

    return true;
  }
