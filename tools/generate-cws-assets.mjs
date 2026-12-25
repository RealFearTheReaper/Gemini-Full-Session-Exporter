#!/usr/bin/env node
/**
 * Zero-dependency Chrome Web Store Dark-First Asset Generator (v1.7.0+)
 *
 * Renders 5 Chrome Web Store listing graphics from the actual CleanRoom Session
 * Exporter UI (Shadow DOM floating toolbar tokens, MV3 popup.html styles, and
 * buildStandaloneHtml archive layout) via a single headless Chrome/Chromium CDP
 * session (DPI-independent deviceScaleFactor=1) and normalizes every output to
 * strict 24-bit RGB PNG (colorType = 2, zero alpha channel) as required by CWS:
 *
 *   1. cws-01-toolbar-and-handoff-1280x800.png         (1280x800, 24-bit RGB PNG)
 *   2. cws-02-mv3-popup-and-privacy-scrub-1280x800.png (1280x800, 24-bit RGB PNG)
 *   3. cws-03-offline-html-archive-and-print-1280x800.png (1280x800, 24-bit RGB PNG)
 *   4. cws-04-ephemeral-hosted-share-1280x800.png      (1280x800, 24-bit RGB PNG)
 *   5. cws-promo-small-440x280.png                     (440x280,  24-bit RGB PNG)
 *   +  cws-icon-128x128.png                            (128x128,  RGBA Store Icon)
 *
 * Usage:
 *   node tools/generate-cws-assets.mjs [--out-dir <path>]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readVersions } from './build.mjs';
import { crc32, generateIconPng } from './png-icons.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_DIR = path.resolve(path.dirname(__filename), '..');
const MV3_DIR = path.join(REPO_DIR, 'dist', 'chrome-mv3');

function resolveChrome() {
  if (process.env.CHROME_BIN && fs.existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  if (process.platform !== 'win32') {
    for (const bin of ['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge']) {
      for (const dir of [...(process.env.PATH || '').split(path.delimiter), '/usr/bin', '/usr/local/bin']) {
        const candidate = path.join(dir, bin);
        if (dir && fs.existsSync(candidate)) return candidate;
      }
    }
    throw new Error('Could not find Chrome/Chromium binary. Set CHROME_BIN.');
  }
  const candidates = [
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe') : '',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ].filter(Boolean);
  const found = candidates.find(p => fs.existsSync(p));
  if (!found) throw new Error('Could not locate Chrome or Edge executable on Windows.');
  return found;
}

/**
 * Minimal RFC 6455 WebSocket client over node:net so CDP works identically on Node 18, 20, 22, and 24.
 */
class RawWsCdpClient {
  constructor(wsUrl) {
    this.url = new URL(wsUrl);
    this.sock = null;
    this.buf = Buffer.alloc(0);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }

  async connect() {
    const port = Number(this.url.port || 80);
    const host = this.url.hostname;
    const reqPath = `${this.url.pathname}${this.url.search}`;
    const key = crypto.randomBytes(16).toString('base64');

    await new Promise((resolve, reject) => {
      const sock = net.createConnection({ host, port }, () => {
        const req = [
          `GET ${reqPath} HTTP/1.1`,
          `Host: ${host}:${port}`,
          'Upgrade: websocket',
          'Connection: Upgrade',
          `Sec-WebSocket-Key: ${key}`,
          'Sec-WebSocket-Version: 13',
          '',
          '',
        ].join('\r\n');
        sock.write(req);
      });
      this.sock = sock;
      let upgraded = false;

      sock.on('error', err => {
        if (!upgraded) reject(err);
      });

      sock.on('data', chunk => {
        this.buf = Buffer.concat([this.buf, chunk]);
        if (!upgraded) {
          const idx = this.buf.indexOf('\r\n\r\n');
          if (idx === -1) return;
          const head = this.buf.subarray(0, idx).toString('latin1');
          this.buf = this.buf.subarray(idx + 4);
          if (!head.startsWith('HTTP/1.1 101')) {
            reject(new Error(`CDP WebSocket upgrade failed: ${head.split('\r\n')[0]}`));
            return;
          }
          upgraded = true;
          resolve();
        }
        this._drainFrames();
      });
    });
  }

  _drainFrames() {
    while (this.buf.length >= 2) {
      const b0 = this.buf[0];
      const b1 = this.buf[1];
      const opcode = b0 & 0x0f;
      const masked = (b1 & 0x80) !== 0;
      let len = b1 & 0x7f;
      let off = 2;
      if (len === 126) {
        if (this.buf.length < 4) return;
        len = this.buf.readUInt16BE(2);
        off = 4;
      } else if (len === 127) {
        if (this.buf.length < 10) return;
        len = Number(this.buf.readBigUInt64BE(2));
        off = 10;
      }
      const maskLen = masked ? 4 : 0;
      if (this.buf.length < off + maskLen + len) return;
      let payload = this.buf.subarray(off + maskLen, off + maskLen + len);
      if (masked) {
        const mask = this.buf.subarray(off, off + 4);
        payload = Buffer.from(payload);
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
      }
      this.buf = this.buf.subarray(off + maskLen + len);

      if (opcode === 0x1) {
        const msg = JSON.parse(payload.toString('utf8'));
        if (msg.id && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
          else resolve(msg.result);
        } else if (msg.method && this.listeners.has(msg.method)) {
          for (const fn of [...this.listeners.get(msg.method)]) fn(msg.params);
        }
      } else if (opcode === 0x9) {
        this._sendFrame(0xA, payload);
      }
    }
  }

  _sendFrame(opcode, dataBuf) {
    const mask = crypto.randomBytes(4);
    const len = dataBuf.length;
    let head;
    if (len < 126) {
      head = Buffer.alloc(2);
      head[0] = 0x80 | opcode;
      head[1] = 0x80 | len;
    } else if (len < 65536) {
      head = Buffer.alloc(4);
      head[0] = 0x80 | opcode;
      head[1] = 0x80 | 126;
      head.writeUInt16BE(len, 2);
    } else {
      head = Buffer.alloc(10);
      head[0] = 0x80 | opcode;
      head[1] = 0x80 | 127;
      head.writeBigUInt64BE(BigInt(len), 2);
    }
    const masked = Buffer.alloc(len);
    for (let i = 0; i < len; i++) masked[i] = dataBuf[i] ^ mask[i & 3];
    this.sock.write(Buffer.concat([head, mask, masked]));
  }

  once(method, fn) {
    const wrap = params => {
      const arr = this.listeners.get(method) || [];
      this.listeners.set(method, arr.filter(f => f !== wrap));
      fn(params);
    };
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(wrap);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const raw = Buffer.from(JSON.stringify({ id, method, params }), 'utf8');
      this._sendFrame(0x1, raw);
    });
  }

  close() {
    try { this.sock?.destroy(); } catch { /* ignore */ }
  }
}

async function launchChromeCdp(chromeBin, userDataDir) {
  const proc = spawn(chromeBin, [
    '--headless=new',
    '--disable-gpu',
    '--hide-scrollbars',
    '--force-device-scale-factor=1',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    '--disable-extensions',
    '--remote-debugging-port=0',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });

  let stderrText = '';
  proc.stderr.on('data', c => { stderrText += c.toString('utf8'); });
  const portFile = path.join(userDataDir, 'DevToolsActivePort');
  let port = null;
  for (let i = 0; i < 100; i++) {
    const m = stderrText.match(/ws:\/\/127\.0\.0\.1:(\d+)\//);
    if (m) { port = Number(m[1]); break; }
    if (fs.existsSync(portFile)) {
      const line = fs.readFileSync(portFile, 'utf8').split(/\r?\n/)[0];
      if (/^\d+$/.test(line)) { port = Number(line); break; }
    }
    await new Promise(r => setTimeout(r, 100));
  }
  if (!port) {
    proc.kill();
    throw new Error(`Chrome CDP port timeout: ${stderrText.slice(0, 400)}`);
  }
  const listJson = await new Promise((resolve, reject) => {
    http.get(`http://127.0.0.1:${port}/json/list`, res => {
      const chunks = [];
      res.on('data', d => chunks.push(d));
      res.on('end', () => resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    }).on('error', reject);
  });
  const pageTarget = listJson.find(t => t.type === 'page') || listJson[0];
  return { proc, wsUrl: pageTarget.webSocketDebuggerUrl };
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function normalizeTo24BitRgbPng(pngBuf, targetWidth, targetHeight, bgRgb = [16, 22, 34]) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  if (pngBuf.length < 33 || !pngBuf.subarray(0, 8).equals(sig)) {
    throw new Error('Invalid PNG signature from browser screenshot.');
  }
  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts = [];

  while (offset + 8 <= pngBuf.length) {
    const len = pngBuf.readUInt32BE(offset);
    const type = pngBuf.subarray(offset + 4, offset + 8).toString('ascii');
    const data = pngBuf.subarray(offset + 8, offset + 8 + len);
    offset += 12 + len;
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      bitDepth = data[8];
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatParts.push(data);
    } else if (type === 'IEND') {
      break;
    }
  }

  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`Unsupported PNG format bitDepth=${bitDepth} colorType=${colorType}`);
  }
  if (width !== targetWidth || height !== targetHeight) {
    throw new Error(`Screenshot ${width}x${height} did not match exact ${targetWidth}x${targetHeight}`);
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const inflated = zlib.inflateSync(Buffer.concat(idatParts));
  const recon = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)];
    const srcOff = y * (stride + 1) + 1;
    const dstOff = y * stride;
    for (let i = 0; i < stride; i++) {
      const raw = inflated[srcOff + i];
      const left = i >= bpp ? recon[dstOff + i - bpp] : 0;
      const up = y > 0 ? recon[dstOff - stride + i] : 0;
      const upLeft = (y > 0 && i >= bpp) ? recon[dstOff - stride + i - bpp] : 0;
      let val = raw;
      if (filter === 1) val = (raw + left) & 0xff;
      else if (filter === 2) val = (raw + up) & 0xff;
      else if (filter === 3) val = (raw + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) val = (raw + paethPredictor(left, up, upLeft)) & 0xff;
      recon[dstOff + i] = val;
    }
  }

  const outStride = targetWidth * 3;
  const outRaw = Buffer.alloc(targetHeight * (outStride + 1));
  for (let y = 0; y < targetHeight; y++) {
    const rowStart = y * (outStride + 1);
    outRaw[rowStart] = 0;
    const srcRow = y * stride;
    for (let x = 0; x < targetWidth; x++) {
      const s = srcRow + x * bpp;
      const d = rowStart + 1 + x * 3;
      const r = recon[s];
      const g = recon[s + 1];
      const b = recon[s + 2];
      if (bpp === 4) {
        const a = recon[s + 3] / 255;
        outRaw[d] = Math.round(r * a + bgRgb[0] * (1 - a));
        outRaw[d + 1] = Math.round(g * a + bgRgb[1] * (1 - a));
        outRaw[d + 2] = Math.round(b * a + bgRgb[2] * (1 - a));
      } else {
        outRaw[d] = r;
        outRaw[d + 1] = g;
        outRaw[d + 2] = b;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(targetWidth, 0);
  ihdr.writeUInt32BE(targetHeight, 4);
  ihdr[8] = 8;
  ihdr[9] = 2; // strict 24-bit RGB (no alpha)
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(outRaw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', compressed), pngChunk('IEND', Buffer.alloc(0))]);
}

function loadArchiveBuilder() {
  const coreFiles = [
    'src/platform/adapter-userscript.js',
    'src/core/00-constants-and-prefs.js',
    'src/core/01-dom-utils.js',
    'src/core/06-session-extractor.js',
    'src/core/07-archive-styles.js',
    'src/core/08-archive-script.js',
    'src/core/09-archive-html.js',
  ];
  const src = coreFiles.map(rel => fs.readFileSync(path.join(REPO_DIR, rel), 'utf8')).join('\n');
  return vm.runInNewContext(
    `(() => { 'use strict';\n${src}\nreturn { buildStandaloneHtml, DEFAULT_PREFS };\n})()`,
    {
      Date, RegExp, Math, JSON, Number, String, Boolean, Array, Set, Map, Error, Promise,
      encodeURIComponent, setTimeout, clearTimeout, console,
      window: { location: { origin: 'https://gemini.google.com', pathname: '/app' } },
      document: {},
      localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    }
  );
}

const SHARED_FRAME_CSS = `
  :root {
    color-scheme: dark;
    --canvas: oklch(0.135 0.014 255);
    --panel: oklch(0.18 0.016 255);
    --panel-raised: oklch(0.215 0.018 255);
    --panel-inset: oklch(0.15 0.013 255);
    --border: oklch(0.30 0.018 255);
    --border-accent: oklch(0.62 0.15 255);
    --emerald: oklch(0.70 0.15 158);
    --emerald-bg: oklch(0.26 0.07 158);
    --emerald-border: oklch(0.58 0.14 158);
    --amber: oklch(0.80 0.14 78);
    --amber-bg: oklch(0.28 0.07 78);
    --cobalt: oklch(0.58 0.19 258);
    --ink: oklch(0.96 0.006 255);
    --ink-soft: oklch(0.82 0.012 255);
    --muted: oklch(0.68 0.015 255);
    --font-sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    --font-mono: ui-monospace, "Cascadia Code", "Fira Code", Consolas, monospace;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 1280px;
    height: 800px;
    overflow: hidden;
    background: var(--canvas);
    color: var(--ink);
    font-family: var(--font-sans);
    -webkit-font-smoothing: antialiased;
  }
  .slide {
    width: 1280px;
    height: 800px;
    padding: 32px 46px 32px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .top-band {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 24px;
  }
  .brand-row {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 8px;
  }
  .brand-icon {
    width: 32px;
    height: 32px;
    border-radius: 8px;
  }
  .eyebrow {
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    color: var(--emerald);
  }
  h1 {
    margin: 0;
    font-size: 27px;
    line-height: 1.18;
    letter-spacing: -0.02em;
    font-weight: 750;
    color: var(--ink);
  }
  .subhead {
    margin: 6px 0 0;
    font-size: 15.5px;
    line-height: 1.45;
    color: var(--ink-soft);
    max-width: 64ch;
  }
  .pill-cluster {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    justify-content: flex-end;
    padding-top: 4px;
  }
  .kpi-pill {
    font-size: 12px;
    font-weight: 650;
    padding: 6px 12px;
    border-radius: 999px;
    background: var(--panel);
    border: 1px solid var(--border);
    color: var(--ink-soft);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .kpi-pill.emerald {
    background: var(--emerald-bg);
    border-color: var(--emerald-border);
    color: oklch(0.96 0.015 158);
  }
`;

function buildPopupCssScoped() {
  const raw = fs.readFileSync(path.join(MV3_DIR, 'popup.html'), 'utf8');
  const styleMatch = raw.match(/<style>([\s\S]*?)<\/style>/);
  let css = styleMatch ? styleMatch[1] : '';
  css = css
    .replace(/html,\s*body\s*\{[\s\S]*?\}/, '')
    .replace(/body\s*\{[\s\S]*?\}/, '')
    .replace(/@media\s*\(max-width:\s*420px\)[\s\S]*?\}\s*\}/, '');
  return css;
}

function buildSlide1Html(iconDataUrl, version) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
${SHARED_FRAME_CSS}
  .stage {
    flex: 1;
    min-height: 0;
    border-radius: 14px;
    background: var(--panel);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    position: relative;
  }
  .browser-bar {
    height: 42px;
    padding: 0 16px;
    background: var(--panel-inset);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 14px;
  }
  .win-dots { display: flex; gap: 7px; }
  .win-dots span { width: 10px; height: 10px; border-radius: 50%; background: oklch(0.32 0.016 255); }
  .url-pill {
    flex: 1;
    max-width: 520px;
    padding: 5px 14px;
    border-radius: 8px;
    background: var(--panel);
    border: 1px solid var(--border);
    font-family: var(--font-mono);
    font-size: 12px;
    color: var(--muted);
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .url-pill strong { color: var(--ink-soft); font-weight: 600; }
  .chat-body {
    flex: 1;
    padding: 20px 28px 20px;
    display: grid;
    grid-template-columns: 1fr 336px;
    gap: 24px;
    align-items: stretch;
  }
  .chat-stream {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 14px;
  }
  .chat-messages {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .toolbar-dock {
    display: flex;
    justify-content: flex-end;
    padding-top: 4px;
  }
  .turn-user {
    align-self: flex-end;
    max-width: 560px;
    padding: 12px 16px;
    border-radius: 12px;
    background: oklch(0.24 0.03 255);
    border: 1px solid oklch(0.35 0.035 255);
    font-size: 14px;
    line-height: 1.5;
  }
  .turn-model {
    padding: 16px 18px;
    border-radius: 12px;
    background: var(--panel-inset);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .thought-chip {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    align-self: flex-start;
    padding: 4px 10px;
    border-radius: 7px;
    background: var(--panel);
    border: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted);
  }
  .turn-model p {
    margin: 0;
    font-size: 14px;
    line-height: 1.55;
    color: var(--ink-soft);
    max-width: 64ch;
  }
  .handoff-code {
    margin: 2px 0 0;
    padding: 13px 15px;
    border-radius: 10px;
    background: oklch(0.125 0.012 255);
    border: 1px solid var(--emerald-border);
    font-family: var(--font-mono);
    font-size: 12.5px;
    line-height: 1.52;
    color: oklch(0.93 0.02 158);
    white-space: pre-wrap;
  }
  .callout-rail {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .callout-card {
    padding: 14px 16px;
    border-radius: 11px;
    background: var(--panel-raised);
    border: 1px solid var(--border);
  }
  .callout-card.highlight {
    border-color: var(--emerald-border);
    background: oklch(0.20 0.035 158);
  }
  .callout-kicker {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--emerald);
    margin-bottom: 4px;
  }
  .callout-title {
    margin: 0 0 4px;
    font-size: 14.5px;
    font-weight: 700;
    color: var(--ink);
  }
  .callout-copy {
    margin: 0;
    font-size: 13px;
    line-height: 1.45;
    color: var(--ink-soft);
  }
  .floating-bar {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    padding: 8px 11px;
    border-radius: 13px;
    background: oklch(0.18 0.015 255 / 0.98);
    border: 1px solid oklch(0.36 0.02 255);
    box-shadow: 0 12px 32px rgba(0, 0, 0, 0.52);
  }
  .tb-grip {
    padding: 6px 5px;
    color: var(--muted);
    font-size: 14px;
    letter-spacing: -1px;
    user-select: none;
  }
  .tb-btn {
    padding: 7px 12px;
    border-radius: 8px;
    border: 1px solid oklch(0.34 0.018 255);
    background: oklch(0.23 0.016 255);
    color: var(--ink);
    font-size: 13px;
    font-weight: 650;
  }
  .tb-btn.primary {
    background: var(--cobalt);
    border-color: oklch(0.68 0.16 258);
    color: #fff;
  }
  .tb-btn.clean-on {
    background: oklch(0.35 0.11 158);
    border-color: oklch(0.66 0.15 158);
    color: oklch(0.98 0.01 158);
  }
  .tb-btn.handoff-ready {
    background: oklch(0.38 0.13 158);
    border-color: oklch(0.72 0.16 158);
    color: oklch(0.99 0.01 158);
  }
</style>
</head>
<body>
  <div class="slide">
    <header class="top-band">
      <div>
        <div class="brand-row">
          <img class="brand-icon" src="${iconDataUrl}" alt="">
          <span class="eyebrow">CleanRoom Session Exporter for Gemini · v${version}</span>
        </div>
        <h1>Archive Full Chats Offline &amp; Handoff Without Drift</h1>
        <p class="subhead">Save expanded thinking steps, images, code cards, and Canvas titles locally—or jump into a fresh tab in one click when long chats hit compaction thresholds.</p>
      </div>
      <div class="pill-cluster">
        <span class="kpi-pill emerald">100% Local by Default</span>
        <span class="kpi-pill">HTML · PDF · JSON</span>
        <span class="kpi-pill">Manifest V3 · Zero Tracking</span>
      </div>
    </header>

    <section class="stage">
      <div class="browser-bar">
        <div class="win-dots"><span></span><span></span><span></span></div>
        <div class="url-pill"><span>https://<strong>gemini.google.com</strong>/app</span><span>18 turns · 64.2k chars</span></div>
        <span class="kpi-pill" style="padding:3px 10px;font-size:11.5px;">Alt+Shift+E · Export HTML</span>
      </div>

      <div class="chat-body">
        <div class="chat-stream">
          <div class="chat-messages">
            <div class="turn-user">Summarize our architecture decisions and generate a Clean-Room Handoff block so we can run the release build in a fresh tab.</div>
            <div class="turn-model">
              <span class="thought-chip">▾ Thinking Process · 4 reasoning steps captured for archive</span>
              <p>All 12 unit tests and UI verification gates are green. Click <strong>Handoff Ready</strong> on the toolbar below to open a fresh tab with this context pre-filled:</p>
              <div class="handoff-code">[CLEAN-ROOM HANDOFF]
Objective: Cut release v2.4.0 after zero-regression test verification.
Verified State: Build deterministic, 0 personal paths, 12/12 unit tests PASS.
Active Artifacts: src/core/*, dist/app-bundle.zip, CHANGELOG.md
Immediate Next Action: Run release packaging and verify SHA-256 checksums.</div>
            </div>
          </div>
          <div class="toolbar-dock">
            <div class="floating-bar" aria-label="CleanRoom floating export toolbar">
              <span class="tb-grip">⋮⋮</span>
              <span class="tb-btn clean-on">Clean: On</span>
              <span class="tb-btn primary">HTML</span>
              <span class="tb-btn">Share</span>
              <span class="tb-btn">PDF</span>
              <span class="tb-btn">JSON</span>
              <span class="tb-btn handoff-ready">Handoff Ready</span>
              <span class="tb-btn">⚙</span>
              <span class="tb-btn">×</span>
            </div>
          </div>
        </div>

        <aside class="callout-rail">
          <div class="callout-card highlight">
            <div class="callout-kicker">Emerald Auto-Detection</div>
            <h2 class="callout-title">1-Click Clean-Room Handoff</h2>
            <p class="callout-copy">Detects <code>[CLEAN-ROOM HANDOFF]</code> blocks automatically, opens a fresh Gemini tab (preserving multi-account <code>/u/N/</code> routing), and pre-fills the composer.</p>
          </div>
          <div class="callout-card">
            <div class="callout-kicker">Complete Extraction</div>
            <h2 class="callout-title">Thinking Steps + Embedded Media</h2>
            <p class="callout-copy">Auto-scrolls full history, expands collapsed reasoning panels, and inlines images as offline data URIs.</p>
          </div>
          <div class="callout-card">
            <div class="callout-kicker">Isolated &amp; Accessible</div>
            <h2 class="callout-title">Movable Toolbar + Shortcuts</h2>
            <p class="callout-copy">Drag anywhere, nudge with keyboard arrows, or trigger exports anytime via <code>Alt+Shift+E</code> and <code>Alt+Shift+H</code>.</p>
          </div>
        </aside>
      </div>

    </section>
  </div>
</body>
</html>`;
}

function buildSlide2Html(iconDataUrl, popupCss, version) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
${SHARED_FRAME_CSS}
${popupCss}
  .two-col {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 376px 1fr;
    gap: 28px;
    align-items: stretch;
  }
  .popup-frame {
    width: 376px;
    padding: 16px;
    border-radius: 14px;
    background: oklch(0.16 0.014 255);
    border: 1px solid oklch(0.36 0.022 255);
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .scrub-panel {
    border-radius: 14px;
    background: var(--panel);
    border: 1px solid var(--border);
    padding: 22px 26px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 16px;
  }
  .diff-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 16px;
  }
  .diff-box {
    border-radius: 11px;
    padding: 15px 16px;
    background: var(--panel-inset);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .diff-box.after {
    border-color: var(--emerald-border);
    background: oklch(0.155 0.022 158);
  }
  .diff-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.05em;
    text-transform: uppercase;
  }
  .diff-box.before .diff-head { color: var(--amber); }
  .diff-box.after .diff-head { color: var(--emerald); }
  .code-lines {
    margin: 0;
    font-family: var(--font-mono);
    font-size: 12.2px;
    line-height: 1.68;
    color: var(--ink-soft);
    white-space: pre-wrap;
  }
  .tok-warn {
    background: oklch(0.32 0.09 35 / 0.65);
    color: oklch(0.95 0.04 50);
    padding: 1px 5px;
    border-radius: 4px;
  }
  .tok-ok {
    background: oklch(0.33 0.10 158 / 0.65);
    color: oklch(0.97 0.02 158);
    padding: 1px 5px;
    border-radius: 4px;
    font-weight: 600;
  }
  .feature-strip {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 12px;
  }
  .mini-card {
    padding: 13px 14px;
    border-radius: 10px;
    background: var(--panel-raised);
    border: 1px solid var(--border);
  }
  .mini-card h3 {
    margin: 0 0 4px;
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink);
  }
  .mini-card p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.42;
    color: var(--ink-soft);
  }
</style>
</head>
<body>
  <div class="slide">
    <header class="top-band">
      <div>
        <div class="brand-row">
          <img class="brand-icon" src="${iconDataUrl}" alt="">
          <span class="eyebrow">Client-Side Privacy Scrub &amp; Toolbar Popup</span>
        </div>
        <h1>Mask Secrets, Paths &amp; Personal Data Before Anything Saves</h1>
        <p class="subhead">One toggle scrubs API keys, Bearer tokens, emails, phone numbers, home directory usernames, IPv4 addresses, and custom project names right inside your browser.</p>
      </div>
      <div class="pill-cluster">
        <span class="kpi-pill emerald">Permissions: storage only</span>
        <span class="kpi-pill">0 Analytics or SDKs</span>
      </div>
    </header>

    <div class="two-col">
      <div class="popup-frame" aria-label="Chrome MV3 Extension Popup">
        <div>
          <header class="header">
            <div class="brand">
              <div class="brand-mark"><img src="${iconDataUrl}" alt="" width="24" height="24"></div>
              <div class="brand-copy">
                <h2 class="brand-title">CleanRoom Exporter</h2>
                <p class="brand-sub">Gemini Session Archive · v${version}</p>
              </div>
            </div>
            <span class="state-pill" data-state="warn">Ready · 18t</span>
          </header>

          <div class="action-grid">
            <button type="button" class="btn btn-primary">Export HTML</button>
            <button type="button" class="btn">Export PDF</button>
            <button type="button" class="btn">Export JSON</button>
            <button type="button" class="btn">Share Link</button>
            <button type="button" class="btn btn-wide">Clean-Room Handoff</button>
            <button type="button" class="btn btn-wide">Toggle Toolbar</button>
          </div>

          <button type="button" class="btn btn-safe" aria-pressed="true">
            <span>Privacy Scrub (Clean)</span>
            <span class="toggle-state">ON</span>
          </button>

          <p class="status is-ok" style="margin-bottom:10px;">Saved Clean HTML (18U · 18G · 7 redacted)</p>

          <details class="settings-card">
            <summary>
              <span>Hosted Share / Pro Key Settings</span>
              <span class="chev">▸</span>
            </summary>
          </details>
        </div>

        <footer class="footer">
          <span>100% local by default</span>
          <span style="color:oklch(0.75 0.13 245);">Privacy Policy</span>
        </footer>
      </div>

      <section class="scrub-panel">
        <div>
          <h2 style="margin:0 0 4px;font-size:18px;font-weight:700;">Deterministic In-Browser Redaction Preview</h2>
          <p style="margin:0;font-size:13.5px;color:var(--muted);">Text nodes are scrubbed cleanly while preserving inline base64 screenshots, diagrams, and code structure.</p>
        </div>

        <div class="diff-grid">
          <div class="diff-box before">
            <div class="diff-head"><span>Raw Chat Transcript</span><span>Before Clean</span></div>
            <pre class="code-lines">Author: <span class="tok-warn">alex.mercer@acme-corp.org</span>
Path:   C:\\Users\\<span class="tok-warn">amercer</span>\\repos\\billing
Auth:   Bearer <span class="tok-warn">eyJhbGciOiJIUzI1NiJ9...</span>
Key:    <span class="tok-warn">${'sk'}-proj-9f8a7b…3f2a1b</span>
Host:   <span class="tok-warn">198.51.100.42</span>
Phone:  <span class="tok-warn">(410) 555-0194</span></pre>
          </div>

          <div class="diff-box after">
            <div class="diff-head"><span>Exported Clean Archive</span><span>Privacy Scrub: ON</span></div>
            <pre class="code-lines">Author: <span class="tok-ok">[REDACTED_EMAIL]</span>
Path:   C:\\Users\\<span class="tok-ok">[USER]</span>\\repos\\billing
Auth:   Bearer <span class="tok-ok">[REDACTED_TOKEN]</span>
Key:    <span class="tok-ok">[REDACTED_API_KEY]</span>
Host:   <span class="tok-ok">[REDACTED_IP]</span>
Phone:  <span class="tok-ok">[REDACTED_PHONE]</span></pre>
          </div>
        </div>

        <div class="feature-strip">
          <div class="mini-card">
            <h3>Custom Word List</h3>
            <p>Add client names, codenames, or internal hostnames locally—applied across HTML, PDF, JSON, and Handoff.</p>
          </div>
          <div class="mini-card">
            <h3>Optional Thought Strip</h3>
            <p>Keep full model reasoning for engineering audits, or strip thinking panels and timestamps when sharing externally.</p>
          </div>
          <div class="mini-card">
            <h3>Credential Isolation</h3>
            <p>Extension preferences live in isolated <code>chrome.storage.local</code>, never exposed to page scripts.</p>
          </div>
        </div>
      </section>
    </div>
  </div>
</body>
</html>`;
}

function buildSlide3Html(iconDataUrl, archiveHtml) {
  const styleMatch = archiveHtml.match(/<style>([\s\S]*?)<\/style>/);
  const archiveCss = styleMatch ? styleMatch[1] : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
${SHARED_FRAME_CSS}
  .archive-showcase {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 1fr 340px;
    gap: 24px;
    align-items: stretch;
  }
  .dark-reader-window {
    border-radius: 14px;
    background: oklch(0.16 0.014 255);
    border: 1px solid var(--border);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }
  .ar-topbar {
    padding: 11px 16px;
    background: oklch(0.145 0.013 255);
    border-bottom: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }
  .ar-title {
    font-size: 13.5px;
    font-weight: 700;
    color: var(--ink);
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .ar-search {
    padding: 5px 11px;
    border-radius: 7px;
    background: oklch(0.19 0.015 255);
    border: 1px solid var(--border);
    font-size: 12px;
    color: var(--muted);
    min-width: 190px;
    display: flex;
    justify-content: space-between;
  }
  .ar-ctrls {
    display: flex;
    gap: 6px;
  }
  .ar-pill-btn {
    padding: 5px 10px;
    border-radius: 7px;
    background: oklch(0.22 0.016 255);
    border: 1px solid var(--border);
    font-size: 11.5px;
    font-weight: 600;
    color: var(--ink-soft);
    white-space: nowrap;
  }
  .ar-layout {
    flex: 1;
    display: grid;
    grid-template-columns: 205px 1fr;
    min-height: 0;
  }
  .ar-sidebar {
    padding: 14px 12px;
    border-right: 1px solid var(--border);
    background: oklch(0.15 0.013 255);
    display: flex;
    flex-direction: column;
    gap: 7px;
  }
  .ar-side-label {
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--muted);
    margin-bottom: 4px;
  }
  .ar-nav-item {
    padding: 7px 9px;
    border-radius: 7px;
    font-size: 12px;
    color: var(--ink-soft);
    background: transparent;
    border: 1px solid transparent;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .ar-nav-item.active {
    background: oklch(0.22 0.025 255);
    border-color: oklch(0.38 0.04 255);
    color: var(--ink);
    font-weight: 600;
  }
  .ar-content {
    padding: 18px 24px;
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .ar-turn-card {
    border-radius: 11px;
    border: 1px solid var(--border);
    background: oklch(0.19 0.015 255);
    padding: 14px 16px;
  }
  .ar-turn-head {
    display: flex;
    justify-content: space-between;
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--emerald);
    margin-bottom: 8px;
  }
  .ar-prose {
    font-size: 13.8px;
    line-height: 1.65;
    max-width: 65ch;
    color: var(--ink-soft);
    margin: 0 0 10px;
  }
  .ar-code {
    border-radius: 8px;
    background: oklch(0.13 0.012 255);
    border: 1px solid var(--border);
    overflow: hidden;
  }
  .ar-code-bar {
    padding: 5px 10px;
    background: oklch(0.16 0.014 255);
    border-bottom: 1px solid var(--border);
    display: flex;
    justify-content: space-between;
    font-family: var(--font-mono);
    font-size: 11px;
    color: var(--muted);
  }
  .ar-code pre {
    margin: 0;
    padding: 10px 12px;
    font-family: var(--font-mono);
    font-size: 12px;
    line-height: 1.5;
    color: oklch(0.90 0.02 220);
  }
  .print-column {
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  .paper-sheet {
    flex: 1;
    border-radius: 12px;
    background: #f8fafc;
    color: #0f172a;
    border: 1px solid #cbd5e1;
    padding: 18px 20px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    box-shadow: 0 12px 28px rgba(0, 0, 0, 0.38);
  }
  .paper-tag {
    display: inline-block;
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 3px 8px;
    border-radius: 5px;
    border: 1px solid #334155;
    color: #0f172a;
    margin-bottom: 8px;
  }
  .paper-h {
    margin: 0 0 6px;
    font-size: 16px;
    font-weight: 750;
    color: #0f172a;
    border-bottom: 1.5px solid #0f172a;
    padding-bottom: 6px;
  }
  .paper-turn {
    margin-top: 10px;
    padding: 10px 12px;
    border: 1px dashed #64748b;
    border-radius: 7px;
    background: #ffffff;
  }
  .paper-turn-lbl {
    font-size: 10.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: #334155;
    margin-bottom: 4px;
  }
  .paper-p {
    margin: 0;
    font-size: 12.2px;
    line-height: 1.55;
    color: #1e293b;
  }
  .paper-foot {
    font-size: 11px;
    color: #475569;
    border-top: 1px dashed #94a3b8;
    padding-top: 8px;
    display: flex;
    justify-content: space-between;
    font-variant-numeric: tabular-nums;
  }
</style>
</head>
<body>
  <div class="slide">
    <header class="top-band">
      <div>
        <div class="brand-row">
          <img class="brand-icon" src="${iconDataUrl}" alt="">
          <span class="eyebrow">Self-Contained Offline HTML &amp; Low-Density PDF</span>
        </div>
        <h1>65ch Offline Dark-First Reader &amp; Black-Toner Light Print PDF</h1>
        <p class="subhead">Single-file HTML archives open anywhere without internet access, complete with prompt navigation, instant keyword filtering, keyboard shortcuts, and grayscale-ready PDF pagination.</p>
      </div>
      <div class="pill-cluster">
        <span class="kpi-pill emerald">Zero External Assets</span>
        <span class="kpi-pill">/ Filter · C Collapse · T Thoughts</span>
      </div>
    </header>

    <div class="archive-showcase" data-archive-css-len="${archiveCss.length}">
      <section class="dark-reader-window">
        <div class="ar-topbar">
          <div class="ar-title" style="white-space:nowrap;">
            <span class="kpi-pill emerald" style="padding:2px 8px;font-size:11px;">CLEAN</span>
            <span>Cache Migration Review</span>
          </div>
          <div class="ar-search"><span>Filter turns…</span><kbd style="font-family:var(--font-mono);">/</kbd></div>
          <div class="ar-ctrls">
            <span class="ar-pill-btn">Collapse [C]</span>
            <span class="ar-pill-btn">Thoughts [T]</span>
            <span class="ar-pill-btn">Light Theme</span>
          </div>
        </div>

        <div class="ar-layout">
          <aside class="ar-sidebar">
            <div class="ar-side-label">Prompt Index (14 Turns)</div>
            <div class="ar-nav-item">1. Baseline latency profile</div>
            <div class="ar-nav-item">2. Redis vs SQLite WAL trade-offs</div>
            <div class="ar-nav-item active">3. Optimistic concurrency retry</div>
            <div class="ar-nav-item">4. Canary rollout checklist</div>
            <div class="ar-nav-item">5. Clean-Room Handoff summary</div>
          </aside>

          <div class="ar-content">
            <div class="ar-turn-card">
              <div class="ar-turn-head"><span>Gemini Response · Turn 6</span><span>Thinking · 3 steps ▾</span></div>
              <p class="ar-prose">Guard concurrent quota updates with generation-matched atomic writes so two parallel requests never overwrite each other's counter state:</p>
              <div class="ar-code">
                <div class="ar-code-bar"><span>typescript</span><span style="color:var(--ink-soft);">Copy</span></div>
                <pre>const res = await store.putIfMatch(key, nextPayload, currentGen);
if (res.conflict) return retryWithBackoff(attempt + 1);</pre>
              </div>
            </div>

            <div class="ar-turn-card" style="padding:11px 16px;">
              <div class="ar-turn-head" style="color:var(--ink-soft);margin-bottom:4px;"><span>User Prompt · Turn 7</span><span>Attachment: load-test.json</span></div>
              <p class="ar-prose" style="margin:0;">Verify p99 latency stays below 25 ms under 4x burst concurrency.</p>
            </div>

            <div class="ar-turn-card" style="padding:12px 16px;">
              <div class="ar-turn-head"><span>Gemini Response · Turn 8</span><span>Embedded Image · Offline Data URI</span></div>
              <p class="ar-prose" style="margin:0;">Verified: 4x burst p99 measured <strong>14.2 ms</strong> with zero lost updates across 10,000 writes. Diagrams and uploaded screenshots stay base64-embedded for offline viewing.</p>
            </div>
          </div>
        </div>
      </section>

      <aside class="print-column">
        <div class="paper-sheet" aria-label="Grayscale Light Print PDF Preview">
          <div>
            <span class="paper-tag">Light (Print) PDF Mode</span>
            <h2 class="paper-h">Distributed Cache Migration Review</h2>
            <div style="font-size:11px;color:#475569;">2026-12-20 · 14 Turns · Privacy Scrubbed</div>

            <div class="paper-turn">
              <div class="paper-turn-lbl">Prompt 03 · Engineer</div>
              <p class="paper-p">How do we prevent race conditions on daily counters without a central lock server?</p>
            </div>

            <div class="paper-turn" style="border-style:solid;border-width:1.5px;border-color:#1e293b;">
              <div class="paper-turn-lbl">Response 03 · Gemini</div>
              <p class="paper-p">Use optimistic concurrency preconditions (<code>ifGenerationMatch</code>) with bounded exponential retry. Hierarchy uses solid vs. dashed borders—legible on black-toner printers.</p>
            </div>
          </div>

          <div class="paper-foot">
            <span>64ch Print Measure · Auto-Expanded</span>
            <span>Page 1 of 4</span>
          </div>
        </div>
      </aside>
    </div>
  </div>
</body>
</html>`;
}

function buildSlide4Html(iconDataUrl, popupCss) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
${SHARED_FRAME_CSS}
${popupCss}
  .share-grid {
    flex: 1;
    min-height: 0;
    display: grid;
    grid-template-columns: 386px 1fr;
    gap: 28px;
    align-items: stretch;
  }
  .popup-card {
    padding: 16px;
    border-radius: 14px;
    background: oklch(0.16 0.014 255);
    border: 1px solid oklch(0.36 0.022 255);
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.5);
    display: flex;
    flex-direction: column;
    justify-content: space-between;
  }
  .share-flow {
    border-radius: 14px;
    background: var(--panel);
    border: 1px solid var(--border);
    padding: 24px 28px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 18px;
  }
  .toast-preview {
    padding: 16px 20px;
    border-radius: 12px;
    background: oklch(0.19 0.035 158);
    border: 1px solid var(--emerald-border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
  }
  .toast-left {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .toast-status {
    font-size: 14.5px;
    font-weight: 700;
    color: oklch(0.97 0.015 158);
  }
  .toast-url {
    font-family: var(--font-mono);
    font-size: 13px;
    color: var(--ink-soft);
  }
  .open-btn {
    padding: 9px 16px;
    border-radius: 8px;
    background: var(--emerald-bg);
    border: 1px solid var(--emerald-border);
    color: #fff;
    font-size: 13px;
    font-weight: 700;
    white-space: nowrap;
  }
  .step-cards {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 14px;
  }
  .step-card {
    padding: 16px;
    border-radius: 11px;
    background: var(--panel-raised);
    border: 1px solid var(--border);
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .step-num {
    font-family: var(--font-mono);
    font-size: 11.5px;
    font-weight: 700;
    color: var(--emerald);
    text-transform: uppercase;
  }
  .step-card h3 {
    margin: 0;
    font-size: 14.5px;
    font-weight: 700;
    color: var(--ink);
  }
  .step-card p {
    margin: 0;
    font-size: 13px;
    line-height: 1.48;
    color: var(--ink-soft);
  }
  .security-note {
    padding: 14px 18px;
    border-radius: 11px;
    background: var(--panel-inset);
    border: 1px solid var(--border);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 18px;
    font-size: 13px;
    line-height: 1.65;
    color: var(--ink-soft);
  }
  .security-note code {
    font-family: var(--font-mono);
    color: var(--ink);
    background: var(--panel);
    padding: 2px 7px;
    border-radius: 5px;
    border: 1px solid var(--border);
    white-space: nowrap;
  }
</style>
</head>
<body>
  <div class="slide">
    <header class="top-band">
      <div>
        <div class="brand-row">
          <img class="brand-icon" src="${iconDataUrl}" alt="">
          <span class="eyebrow">Optional Ephemeral Share Links · BYO Endpoint or CleanRoom Pro</span>
        </div>
        <h1>Self-Destructing Share Links With Single-Origin Consent</h1>
        <p class="subhead">Connect CleanRoom Share or your own HTTPS endpoint when you want a 1-click expiring link. Chrome requests network permission exclusively for the single origin you configure.</p>
      </div>
      <div class="pill-cluster">
        <span class="kpi-pill emerald">1d · 7d · 30d Auto-Purge</span>
        <span class="kpi-pill">CSP-Sandboxed Viewer</span>
      </div>
    </header>

    <div class="share-grid">
      <div class="popup-card" aria-label="Hosted Share Settings Drawer">
        <details class="settings-card" open>
          <summary>
            <span>Hosted Share / Pro Key Settings</span>
            <span class="chev">▸</span>
          </summary>
          <div class="settings-body">
            <div class="field">
              <label>Service Base URL</label>
              <input class="text-input" type="url" value="https://share.fearthereaper.dev" readonly>
            </div>
            <div class="field">
              <label>Upload Bearer Token</label>
              <input class="text-input" type="password" value="" placeholder="Optional static Bearer token" readonly>
            </div>
            <div class="field">
              <label>Pro License Key (X-License-Key)</label>
              <input class="text-input" type="password" value="CLNRM-XXXX-XXXX-XXXX" readonly>
            </div>
            <div class="field">
              <span class="field-label">Share Expiry</span>
              <div class="seg-row">
                <button type="button" class="seg-btn" aria-pressed="false">1d</button>
                <button type="button" class="seg-btn" aria-pressed="true">7d</button>
                <button type="button" class="seg-btn" aria-pressed="false">30d</button>
                <button type="button" class="seg-btn" aria-pressed="false">Never</button>
              </div>
            </div>
            <button type="button" class="btn btn-primary">Save &amp; Grant Access</button>
            <div class="perm-badge" style="color:oklch(0.76 0.14 158);">Endpoint access: granted (https://share.fearthereaper.dev/*)</div>
          </div>
        </details>
      </div>

      <section class="share-flow">
        <div class="toast-preview">
          <div class="toast-left">
            <span class="toast-status">✓ Link copied (7d TTL) · 14U · 14G · 5 redacted</span>
            <span class="toast-url">https://share.fearthereaper.dev/s/9f4k2m8x7q1p</span>
          </div>
          <span class="open-btn">Open Link ↗</span>
        </div>

        <div class="step-cards">
          <div class="step-card">
            <span class="step-num">Step 01 · Redact Locally</span>
            <h3>Client-Side Scrub First</h3>
            <p>Secrets, paths, emails, and custom terms are stripped inside your browser before the HTML snapshot is uploaded.</p>
          </div>
          <div class="step-card">
            <span class="step-num">Step 02 · Origin Grant</span>
            <h3>Zero Broad Host Access</h3>
            <p>No <code>&lt;all_urls&gt;</code> permission. Chrome prompts only for the exact HTTPS host you enter in Settings.</p>
          </div>
          <div class="step-card">
            <span class="step-num">Step 03 · Automatic Purge</span>
            <h3>TTL Lifecycle Enforcement</h3>
            <p>Choose 1-day, 7-day, or 30-day self-destructing links (or permanent storage on your own self-hosted server).</p>
          </div>
        </div>

        <div class="security-note">
          <span>Viewer Isolation: Hosted snapshots open inside a strict Content-Security-Policy sandbox (no-referrer).</span>
          <code>POST /api/share?ttl_days=7</code>
        </div>
      </section>
    </div>
  </div>
</body>
</html>`;
}

function buildSmallPromoHtml(iconDataUrl) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<style>
  :root {
    color-scheme: dark;
    --bg: oklch(0.145 0.015 255);
    --card: oklch(0.19 0.017 255);
    --border: oklch(0.33 0.02 255);
    --emerald: oklch(0.72 0.15 158);
    --emerald-bg: oklch(0.26 0.07 158);
    --emerald-border: oklch(0.58 0.14 158);
    --cobalt: oklch(0.58 0.19 258);
    --ink: oklch(0.97 0.005 255);
    --ink-soft: oklch(0.82 0.012 255);
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0;
    padding: 0;
    width: 440px;
    height: 280px;
    overflow: hidden;
    background: var(--bg);
    color: var(--ink);
    font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  .tile {
    width: 440px;
    height: 280px;
    padding: 24px 26px;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    border: 1px solid var(--border);
  }
  .top {
    display: flex;
    align-items: center;
    gap: 14px;
  }
  .icon {
    width: 56px;
    height: 56px;
    border-radius: 13px;
    flex-shrink: 0;
  }
  .kicker {
    font-size: 11px;
    font-weight: 700;
    letter-spacing: 0.07em;
    text-transform: uppercase;
    color: var(--emerald);
    margin-bottom: 3px;
  }
  h1 {
    margin: 0;
    font-size: 21px;
    line-height: 1.15;
    letter-spacing: -0.02em;
    font-weight: 780;
  }
  .tagline {
    margin: 0;
    font-size: 14px;
    line-height: 1.45;
    color: var(--ink-soft);
  }
  .chips {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: nowrap;
  }
  .chip {
    padding: 5px 10px;
    border-radius: 7px;
    font-size: 11.5px;
    font-weight: 650;
    background: var(--card);
    border: 1px solid var(--border);
    color: var(--ink-soft);
    white-space: nowrap;
  }
  .chip.primary {
    background: var(--cobalt);
    border-color: oklch(0.68 0.16 258);
    color: #fff;
  }
  .chip.emerald {
    background: var(--emerald-bg);
    border-color: var(--emerald-border);
    color: oklch(0.97 0.015 158);
  }
</style>
</head>
<body>
  <div class="tile">
    <div class="top">
      <img class="icon" src="${iconDataUrl}" alt="">
      <div>
        <div class="kicker">For Google Gemini</div>
        <h1>CleanRoom Session Exporter</h1>
      </div>
    </div>

    <p class="tagline">Export full chats to dark-first HTML, PDF, or JSON with local Privacy Scrub and 1-click Clean-Room Handoff.</p>

    <div class="chips">
      <span class="chip emerald">Clean: ON</span>
      <span class="chip primary">HTML · PDF · JSON</span>
      <span class="chip">Handoff ↗</span>
    </div>
  </div>
</body>
</html>`;
}

async function main() {
  let outDir = path.join(REPO_DIR, 'store-assets');
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out-dir' && args[i + 1]) outDir = path.resolve(args[++i]);
  }

  const { version } = readVersions();
  const chromeBin = resolveChrome();
  const icon128Buf = generateIconPng(128);
  const iconDataUrl = `data:image/png;base64,${icon128Buf.toString('base64')}`;
  const popupCss = buildPopupCssScoped();

  const archiveMod = loadArchiveBuilder();
  const archiveSample = archiveMod.buildStandaloneHtml({
    schemaVersion: '1.4',
    title: 'Sample',
    sourceUrl: 'https://gemini.google.com/app',
    exportedAt: '2026-12-20T12:00:00.000Z',
    privacyScrubbed: true,
    stats: { totalTurns: 2, userTurns: 1, modelTurns: 1, thinkingPanels: 1, embeddedImages: 0, attachedFiles: 0 },
    turns: [
      { role: 'user', html: '<p>Test</p>', plainText: 'Test', images: [], files: [], thoughtsHtml: '', thoughtsText: '', thoughtsTitle: '', thoughtsStepCount: 0 },
      { role: 'model', html: '<p>Ok</p>', plainText: 'Ok', images: [], files: [], thoughtsHtml: '<p>Step</p>', thoughtsText: 'Step', thoughtsTitle: 'Thinking', thoughtsStepCount: 1 },
    ],
  }, archiveMod.DEFAULT_PREFS);

  const specs = [
    { slug: 'slide1', file: 'cws-01-toolbar-and-handoff-1280x800.png', width: 1280, height: 800, html: buildSlide1Html(iconDataUrl, version) },
    { slug: 'slide2', file: 'cws-02-mv3-popup-and-privacy-scrub-1280x800.png', width: 1280, height: 800, html: buildSlide2Html(iconDataUrl, popupCss, version) },
    { slug: 'slide3', file: 'cws-03-offline-html-archive-and-print-1280x800.png', width: 1280, height: 800, html: buildSlide3Html(iconDataUrl, archiveSample) },
    { slug: 'slide4', file: 'cws-04-ephemeral-hosted-share-1280x800.png', width: 1280, height: 800, html: buildSlide4Html(iconDataUrl, popupCss) },
    { slug: 'promo_small', file: 'cws-promo-small-440x280.png', width: 440, height: 280, html: buildSmallPromoHtml(iconDataUrl) },
  ];

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gfse-cws-'));
  let proc = null;
  let cdp = null;

  try {
    const launched = await launchChromeCdp(chromeBin, tempDir);
    proc = launched.proc;
    cdp = new RawWsCdpClient(launched.wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    const tree = await cdp.send('Page.getFrameTree');
    const frameId = tree.frameTree.frame.id;

    fs.mkdirSync(outDir, { recursive: true });

    for (const sp of specs) {
      await cdp.send('Emulation.setDeviceMetricsOverride', {
        width: sp.width,
        height: sp.height,
        deviceScaleFactor: 1,
        mobile: false,
      });
      await cdp.send('Page.setDocumentContent', { frameId, html: sp.html });
      await cdp.send('Runtime.evaluate', {
        expression: 'document.fonts.ready.then(() => new Promise(r => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 80)))',
        awaitPromise: true,
      });
      const shot = await cdp.send('Page.captureScreenshot', {
        format: 'png',
        captureBeyondViewport: false,
        clip: { x: 0, y: 0, width: sp.width, height: sp.height, scale: 1 },
      });
      const rawBuf = Buffer.from(shot.data, 'base64');
      const rgb24 = normalizeTo24BitRgbPng(rawBuf, sp.width, sp.height);
      const outPath = path.join(outDir, sp.file);
      fs.writeFileSync(outPath, rgb24);
      const w = rgb24.readUInt32BE(16);
      const h = rgb24.readUInt32BE(20);
      const ct = rgb24[25];
      if (w !== sp.width || h !== sp.height || ct !== 2) {
        throw new Error(`Invalid PNG output for ${sp.file}: ${w}x${h} colorType=${ct}`);
      }
      console.log(`[CWS ASSET OK] ${sp.file} | ${w}x${h} | colorType=${ct} (24-bit RGB) | ${rgb24.length}B`);
    }

    const iconOut = path.join(outDir, 'cws-icon-128x128.png');
    fs.writeFileSync(iconOut, icon128Buf);
    console.log(`[CWS ASSET OK] cws-icon-128x128.png | 128x128 | ${icon128Buf.length}B`);
  } finally {
    if (cdp) cdp.close();
    if (proc) {
      await new Promise(resolve => {
        proc.once('exit', resolve);
        try { proc.kill('SIGKILL'); } catch { resolve(); }
        setTimeout(resolve, 1500);
      });
    }
    try {
      fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 150 });
    } catch { /* ignore */ }
  }
}

main().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
