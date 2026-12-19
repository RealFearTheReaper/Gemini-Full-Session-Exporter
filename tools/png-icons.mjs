/**
 * Zero-dependency deterministic PNG icon generator for CleanRoom Session Exporter.
 * Uses 4x4 supersampled anti-aliasing + zlib deflate (level 9) + IEEE CRC32.
 */

import zlib from 'node:zlib';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowOff = y * (stride + 1);
    raw[rowOff] = 0; // filter None
    rgba.copy(raw, rowOff + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([signature, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function signedDistRoundedBox(x, y, cx, cy, halfW, halfH, radius) {
  const dx = Math.abs(x - cx) - halfW + radius;
  const dy = Math.abs(y - cy) - halfH + radius;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - radius;
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * vx + (py - y1) * vy) / len2));
  return Math.hypot(px - (x1 + t * vx), py - (y1 + t * vy));
}

function sampleIconPixel(u, v) {
  // Normalized coordinates in [0, 1] x [0, 1].
  const bgDist = signedDistRoundedBox(u, v, 0.5, 0.5, 0.45, 0.45, 0.22);
  if (bgDist > 0) return [0, 0, 0, 0];

  // Calm dark slate gradient base matching archive/toolbar OKLCH palette.
  let r = Math.round(18 + v * 10);
  let g = Math.round(27 + v * 12);
  let b = Math.round(44 + v * 16);
  let a = 255;

  // Crisp subtle slate border inside the rounded squircle.
  if (bgDist > -0.04) {
    r = 64;
    g = 89;
    b = 128;
  }

  // Document card outline (clean archive sheet).
  const docDist = signedDistRoundedBox(u, v, 0.47, 0.49, 0.23, 0.27, 0.06);
  if (docDist <= 0) {
    r = 28;
    g = 43;
    b = 69;
    if (docDist > -0.045) {
      r = 104;
      g = 178;
      b = 255;
    }
  }

  // Export down-arrow inside the document sheet.
  const stem = distToSegment(u, v, 0.47, 0.34, 0.47, 0.56);
  const leftWing = distToSegment(u, v, 0.37, 0.47, 0.47, 0.57);
  const rightWing = distToSegment(u, v, 0.57, 0.47, 0.47, 0.57);
  const tray = distToSegment(u, v, 0.35, 0.65, 0.59, 0.65);
  const arrowDist = Math.min(stem, leftWing, rightWing, tray);
  if (arrowDist <= 0.042) {
    r = 232;
    g = 244;
    b = 255;
  }

  // Emerald Clean-Room sparkle badge on top-right corner.
  const badgeDist = Math.hypot(u - 0.72, v - 0.28) - 0.145;
  if (badgeDist <= 0) {
    r = 36;
    g = 161;
    b = 106;
    if (badgeDist > -0.028) {
      r = 16;
      g = 24;
      b = 38;
    }
    // Checkmark inside emerald badge.
    const c1 = distToSegment(u, v, 0.66, 0.285, 0.705, 0.33);
    const c2 = distToSegment(u, v, 0.705, 0.33, 0.785, 0.235);
    if (Math.min(c1, c2) <= 0.026) {
      r = 242;
      g = 255;
      b = 248;
    }
  }

  return [r, g, b, a];
}

export function generateIconPng(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const samples = 4;
  const inv = 1 / (samples * samples);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let sr = 0;
      let sg = 0;
      let sb = 0;
      let sa = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;
          const [r, g, b, a] = sampleIconPixel(u, v);
          if (a > 0) {
            sr += r * a;
            sg += g * a;
            sb += b * a;
            sa += a;
          }
        }
      }
      const off = (y * size + x) * 4;
      const outA = Math.round(sa * inv);
      if (outA > 0) {
        rgba[off] = Math.round(sr / sa);
        rgba[off + 1] = Math.round(sg / sa);
        rgba[off + 2] = Math.round(sb / sa);
        rgba[off + 3] = outA;
      }
    }
  }
  return encodePngRgba(size, size, rgba);
}

export function generateAllIcons() {
  const icons = {};
  for (const size of [16, 32, 48, 128]) {
    icons[`icons/icon-${size}.png`] = generateIconPng(size);
  }
  return icons;
}
