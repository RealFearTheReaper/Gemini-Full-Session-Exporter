#!/usr/bin/env node
/**
 * Zero-dependency Headless Chrome CDP UI Gate Verifier (Gates 1-6)
 *
 * Tests all 3 rendered surfaces across 1280x900 (fine pointer) and 390x844 (mobile coarse pointer):
 *   1. Simulated Gemini chat host DOM (105 turns, long unbroken tokens, collapsed thoughts,
 *      [CLEAN-ROOM HANDOFF] fence, host flex action rows) with injected userscript & MV3 content.js
 *   2. Chrome MV3 popup.html + popup.js (with mocked chrome.* APIs)
 *   3. Generated offline HTML archive (from real buildStandaloneHtml over 105 turns)
 *
 * Usage:
 *   node tools/verify-ui-gates.mjs [--out-dir <path>]
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import vm from 'node:vm';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readVersions } from './build.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_DIR = path.resolve(path.dirname(__filename), '..');
const USERSCRIPT_PATH = path.join(REPO_DIR, 'gemini-full-session-exporter.user.js');
const MV3_DIR = path.join(REPO_DIR, 'dist', 'chrome-mv3');
const GOLDEN_DOM_FIXTURE_PATH = path.join(REPO_DIR, 'tests', 'fixtures', 'real-dom', 'gemini-angular-task-turn.html');

function resolveChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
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
  ].filter(Boolean);
  const found = candidates.find(p => fs.existsSync(p));
  if (!found) throw new Error('Could not locate Chrome or Edge executable on Windows.');
  return found;
}

function buildArchiveHtmlFixture() {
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
  const mod = vm.runInNewContext(
    `(() => { 'use strict';\n${src}\nreturn { buildStandaloneHtml, DEFAULT_PREFS };\n})()`,
    { Date, RegExp, Math, JSON, Number, String, Boolean, Array, Set, Map, Error, Promise, encodeURIComponent, setTimeout, clearTimeout, console, window: { location: { origin: 'https://gemini.google.com', pathname: '/app' } }, document: {}, localStorage: { getItem: () => null, setItem() {}, removeItem() {} } }
  );
  const longToken = 'https://example.invalid/artifacts/' + 'very_long_segment_'.repeat(10) + 'bundle.json';
  const turns = [];
  for (let i = 0; i < 105; i++) {
    const isUser = i % 2 === 0;
    turns.push({
      role: isUser ? 'user' : 'model',
      html: isUser
        ? `<p>Turn #${i + 1}: Inspect <code>${longToken}</code> and confirm layout integrity.</p>`
        : (i === 1
          ? `<p>Yandex co-founders <b>Ilya Segalovich</b> and <b>Arkady Volozh</b> took divergent paths as Volozh built <span class="expansion-term" tabindex="0" data-has-def>neocloud<sup class="expansion-mark" aria-hidden="true">?</sup><span class="expansion-def" hidden>A specialized cloud provider focused on high-density GPU infrastructure for AI workloads.</span></span> infrastructure in Europe. <span class="source-chip">Wikipedia + 3</span></p>` +
            `<h3>Founder Overview</h3>` +
            `<figure class="inline-figure"><img src="data:image/svg+xml;utf8,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22360%22 height=%22230%22 viewBox=%220 0 360 230%22%3E%3Cdefs%3E%3ClinearGradient id=%22g%22 x1=%220%22 y1=%220%22 x2=%221%22 y2=%221%22%3E%3Cstop offset=%220%25%22 stop-color=%22%231e293b%22/%3E%3Cstop offset=%22100%25%22 stop-color=%22%230f172a%22/%3E%3C/linearGradient%3E%3C/defs%3E%3Crect width=%22360%22 height=%22230%22 rx=%2212%22 fill=%22url(%23g)%22/%3E%3Ccircle cx=%22180%22 cy=%2286%22 r=%2234%22 fill=%22%2338bdf8%22 fill-opacity=%220.22%22 stroke=%22%237dd3fc%22 stroke-width=%222%22/%3E%3Cpath d=%22M124 190c10-34 102-34 112 0%22 fill=%22%2338bdf8%22 fill-opacity=%220.18%22 stroke=%22%237dd3fc%22 stroke-width=%222%22/%3E%3Ctext x=%22180%22 y=%22214%22 fill=%22%2394a3b8%22 font-family=%22system-ui,sans-serif%22 font-size=%2212%22 text-anchor=%22middle%22%3E360x230 Centered Figure%3C/text%3E%3C/svg%3E" alt="Founder archival portrait" loading="lazy" tabindex="0" role="button" aria-label="View full-size image: Founder archival portrait" data-lightbox-img data-tip="Open full-size preview"><figcaption>Arkady Volozh, founder and CEO of Nebius Group. Source: <a href="https://en.wikipedia.org/wiki/Arkady_Volozh" target="_blank" rel="noopener noreferrer">Wikipedia</a></figcaption></figure>` +
            `<h3>Key Milestones</h3>` +
            `<div class="lmdx-timeline" role="list">` +
            `<div class="lmdx-timeline-item" role="listitem"><div class="lmdx-timeline-rail" aria-hidden="true"><span class="lmdx-timeline-dot"></span></div><div class="lmdx-timeline-content"><div class="lmdx-timeline-title">Yandex search engine developed</div><div class="lmdx-timeline-time">1993-2000</div><div class="lmdx-timeline-body"><p>Volozh and Segalovich build a Russian-language search engine and incorporate Yandex in 2000.</p></div></div></div>` +
            `<div class="lmdx-timeline-item" role="listitem"><div class="lmdx-timeline-rail" aria-hidden="true"><span class="lmdx-timeline-dot"></span></div><div class="lmdx-timeline-content"><div class="lmdx-timeline-title">Sanctions lifted and Nebius launched</div><div class="lmdx-timeline-time">March-August 2024</div><div class="lmdx-timeline-body"><p>Yandex N.V. divests Russian operations and rebrands as Nebius Group with Volozh as CEO. <span class="source-chip">Forbes + 2</span></p></div></div></div>` +
            `<div class="lmdx-timeline-item" role="listitem"><div class="lmdx-timeline-rail" aria-hidden="true"><span class="lmdx-timeline-dot"></span></div><div class="lmdx-timeline-content"><div class="lmdx-timeline-title">AI infrastructure expansion</div><div class="lmdx-timeline-time">2025-2026</div><div class="lmdx-timeline-body"><p>Nebius signs multi-billion-dollar GPU cluster contracts across Europe and North America.</p></div></div></div>` +
            `</div>` +
            `<div class="lmdx-elicitations"><div class="lmdx-elicitations-heading">Want to dig deeper into any part of this story?</div><div class="lmdx-elicitations-grid">` +
            `<button type="button" class="lmdx-elicitation-card" data-copy-prompt data-tip="Copy follow-up prompt to clipboard"><span class="lmdx-elicitation-text">How the Yandex-Nebius split worked</span><span class="lmdx-elicitation-arrow" aria-hidden="true">Copy prompt ↳</span></button>` +
            `<button type="button" class="lmdx-elicitation-card" data-copy-prompt data-tip="Copy follow-up prompt to clipboard"><span class="lmdx-elicitation-text">Nebius Microsoft and Meta AI deals</span><span class="lmdx-elicitation-arrow" aria-hidden="true">Copy prompt ↳</span></button>` +
            `<button type="button" class="lmdx-elicitation-card" data-copy-prompt data-tip="Copy follow-up prompt to clipboard"><span class="lmdx-elicitation-text">What happened to Russian Yandex</span><span class="lmdx-elicitation-arrow" aria-hidden="true">Copy prompt ↳</span></button>` +
            `</div></div>`
          : `<p>Response #${i + 1}: Verified dark-first typography, wrapping rules, and zero horizontal overflow.</p><div class="code-card"><div class="code-card-head"><span class="code-lang">text</span><button type="button" class="copy-code-btn" data-copy-code data-tip="Copy code block to clipboard">Copy</button></div><pre><code class="language-text">${longToken}</code></pre></div>`),
      plainText: isUser ? `Turn #${i + 1}: Inspect ${longToken}` : `Response #${i + 1}: Verified layout.`,
      thoughtsHtml: isUser ? '' : `<p>Checked turn ${i + 1} tokens.</p>`,
      thoughtsText: isUser ? '' : `Checked turn ${i + 1} tokens.`,
      thoughtsTitle: isUser ? '' : 'Gemini Thinking Process',
      thoughtsStepCount: isUser ? 0 : 2,
      images: [],
      files: [],
    });
  }
  return mod.buildStandaloneHtml({
    schemaVersion: '1.4',
    title: 'UI Gate Audit 105-Turn Archive',
    sourceUrl: 'https://gemini.google.com/app',
    exportedAt: '2026-12-19T12:00:00.000Z',
    privacyScrubbed: true,
    stats: {
      totalTurns: turns.length,
      userTurns: turns.filter(t => t.role === 'user').length,
      modelTurns: turns.filter(t => t.role === 'model').length,
      thinkingPanels: turns.filter(t => t.thoughtsHtml).length,
      embeddedImages: 0,
      attachedFiles: 0,
    },
    turns,
  }, { ...mod.DEFAULT_PREFS, privacyScrub: true });
}

function buildGeminiHostHtml(useMv3Content = false) {
  const longToken = 'C:\\workspace\\archives\\' + 'deep_nested_folder_'.repeat(8) + 'report.html';
  const blocks = [];
  for (let i = 0; i < 106; i++) {
    if (i === 3) {
      blocks.push(`<model-response><message-content><p>Let Gemini run this task on a remote computer with network access?</p></message-content></model-response>`);
    } else if (i === 4) {
      blocks.push(`<user-query><div class="query-text"><p>Allow for this chat</p></div></user-query>`);
    } else if (i % 2 === 0) {
      blocks.push(`<user-query><div class="query-text"><p>Prompt #${i + 1}: Analyze ${longToken}</p></div></user-query>`);
    } else {
      const handoff = i === 105
        ? `<pre><code>[CLEAN-ROOM HANDOFF]\nObjective: Finish dual-build MV3 audit cleanly.\nVerified State: All unit tests green and icons generated.\nImmediate Next Action: Run screenshot critique.</code></pre>`
        : '';
      blocks.push(
        `<model-response>` +
        `<model-thoughts><button data-test-id="thoughts-header-button" aria-expanded="false">Show thinking</button></model-thoughts>` +
        `<message-content><div class="markdown"><p>Reply #${i + 1}: Summary of checks.</p>${handoff}</div></message-content>` +
        `<div class="host-action-row" style="display:flex;align-items:center;gap:8px;margin-top:6px;">` +
        `<button type="button" class="host-icon-btn" aria-label="Copy reply ${i + 1}" style="width:28px;height:28px;border:1px solid #444;border-radius:6px;background:#222;color:#eee;"><svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="3" y="3" width="10" height="10" rx="2"/></svg></button>` +
        `<button type="button" class="host-icon-btn" aria-label="Share reply ${i + 1}" style="width:auto;min-width:28px;height:28px;padding:0 10px;border:1px solid #444;border-radius:6px;background:#222;color:#eee;white-space:nowrap;">Share</button>` +
        `</div></model-response>`
      );
    }
  }
  const scriptSrc = useMv3Content ? '/content.js' : '/userscript.js';
  const thoughtToggleScript = `<script>
    document.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-test-id="thoughts-header-button"]') : null;
      if (!btn) return;
      const box = btn.closest('model-thoughts');
      if (!box) return;
      const opening = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      let tc = box.querySelector('thought-content');
      if (opening && !tc) {
        tc = document.createElement('thought-content');
        const p = document.createElement('p');
        p.textContent = 'Analyzed constraints and checked verification steps.';
        tc.appendChild(p);
        box.appendChild(tc);
      } else if (!opening && tc) {
        tc.remove();
      }
    });
  </script>`;
  const mockUserscript = !useMv3Content ? `<script>
    window.__gmShareUploads = [];
    window.GM_xmlhttpRequest = opts => {
      if (opts.method === 'POST') {
        window.__gmShareUploads.push({ url: opts.url, headers: opts.headers, data: opts.data });
        setTimeout(() => opts.onload?.({ status: 200, responseText: JSON.stringify({ url: 'https://share.example.com/s/demo123' }) }), 20);
      } else {
        setTimeout(() => opts.onerror?.(), 10);
      }
    };
  </script>` : '';
  const mockChrome = useMv3Content ? `<script>
    const __store = {};
    window.chrome = {
      runtime: { id: 'mock-ext', sendMessage: async () => ({ ok: true, granted: true }), onMessage: { addListener() {} } },
      storage: { local: { get: async k => { if (Array.isArray(k)) return Object.fromEntries(k.map(x => [x, __store[x]])); return { [k]: __store[k] }; }, set: async o => Object.assign(__store, o), remove: async k => { delete __store[k]; } }, onChanged: { addListener() {}, removeListener() {} } },
    };
  </script>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Audit Conversation - Google Gemini</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; background: #131314; color: #e3e3e3; padding: 16px 16px 120px; overflow-x: hidden; }
  user-query, model-response { display: block; max-width: 760px; margin: 0 auto 14px; padding: 12px 16px; border-radius: 12px; background: #1e1f20; overflow-wrap: anywhere; }
  user-query { background: #263142; }
  pre { overflow-x: auto; background: #0f1115; padding: 10px; border-radius: 8px; }
  rich-textarea { display: block; max-width: 760px; margin: 20px auto; }
  .ql-editor { min-height: 44px; border: 1px solid #444; border-radius: 10px; padding: 10px; background: #1e1f20; color: #fff; }
</style>
</head>
<body>
  <main id="chat">${blocks.join('\n')}</main>
  <rich-textarea><div class="ql-editor" contenteditable="true" role="textbox" aria-label="Enter a prompt"></div></rich-textarea>
  ${thoughtToggleScript}
  ${mockUserscript}${mockChrome}
  <script src="${scriptSrc}"></script>
</body>
</html>`;
}

function buildGeminiScheduledHtml(useMv3Content = false) {
  const scriptSrc = useMv3Content ? '/content.js' : '/userscript.js';
  const thoughtToggleScript = `<script>
    document.addEventListener('click', e => {
      const btn = e.target && e.target.closest ? e.target.closest('button[data-test-id="thoughts-header-button"]') : null;
      if (!btn) return;
      const box = btn.closest('model-thoughts');
      if (!box) return;
      const opening = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', opening ? 'true' : 'false');
      let tc = box.querySelector('thought-content');
      if (opening && !tc) {
        tc = document.createElement('thought-content');
        const p = document.createElement('p');
        p.textContent = 'Analyzed constraints and checked verification steps.';
        tc.appendChild(p);
        box.appendChild(tc);
      } else if (!opening && tc) {
        tc.remove();
      }
    });
  </script>`;
  const mockUserscript = !useMv3Content ? `<script>
    window.__gmShareUploads = [];
    window.GM_xmlhttpRequest = opts => {
      if (opts.method === 'POST') {
        window.__gmShareUploads.push({ url: opts.url, headers: opts.headers, data: opts.data });
        setTimeout(() => opts.onload?.({ status: 200, responseText: JSON.stringify({ url: 'https://share.example.com/s/demo123' }) }), 20);
      } else {
        setTimeout(() => opts.onerror?.(), 10);
      }
    };
  </script>` : '';
  const mockChrome = useMv3Content ? `<script>
    const __store = {};
    window.chrome = {
      runtime: { id: 'mock-ext', sendMessage: async () => ({ ok: true, granted: true }), onMessage: { addListener() {} } },
      storage: { local: { get: async k => { if (Array.isArray(k)) return Object.fromEntries(k.map(x => [x, __store[x]])); return { [k]: __store[k] }; }, set: async o => Object.assign(__store, o), remove: async k => { delete __store[k]; } }, onChanged: { addListener() {}, removeListener() {} } },
    };
  </script>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Scheduled Actions - Google Gemini</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; background: #131314; color: #e3e3e3; padding: 16px 16px 120px; overflow-x: hidden; }
  user-query, model-response { display: block; max-width: 760px; margin: 0 auto 14px; padding: 12px 16px; border-radius: 12px; background: #1e1f20; overflow-wrap: anywhere; }
  user-query { background: #263142; }
</style>
</head>
<body>
  <main id="chat"><h1>Scheduled Actions</h1><p>No active conversation yet.</p></main>
  ${thoughtToggleScript}
  ${mockUserscript}${mockChrome}
  <script src="${scriptSrc}"></script>
</body>
</html>`;
}

function buildPopupHarnessHtml() {
  const rawHtml = fs.readFileSync(path.join(MV3_DIR, 'popup.html'), 'utf8');
  const mockChrome = `<script>
    const __store = { vm_gemini_full_export_prefs_v1: JSON.stringify({ privacyScrub: false }), vm_gemini_share_ttl_v1: 7 };
    const __granted = new Set();
    window.__popupCalls = [];
    window.chrome = {
      tabs: {
        query: async () => [{ id: 42, active: true }],
        sendMessage: async (tabId, msg) => {
          window.__popupCalls.push({ tabId, msg });
          if (msg.type === 'GFSE_PING') return { ok: true, active: true, userTurns: 18, charCount: 54300, formattedChars: '~54.3k chars', routeEligible: true, handoffWarn: true, handoffReady: false };
          return { ok: true };
        },
        create: async () => ({}),
      },
      storage: {
        local: {
          get: async keys => Array.isArray(keys) ? Object.fromEntries(keys.map(k => [k, __store[k]])) : { [keys]: __store[keys] },
          set: async obj => Object.assign(__store, obj),
        },
      },
      permissions: {
        contains: async ({ origins }) => origins.every(o => __granted.has(o)),
        request: async ({ origins }) => { origins.forEach(o => __granted.add(o)); return true; },
      },
      runtime: { sendMessage: async () => ({ ok: true }) },
    };
  </script>`;
  return rawHtml.replace('<script src="popup.js"></script>', `${mockChrome}\n  <script src="/popup.js"></script>`);
}

function buildGoldenDomHostHtml() {
  const fixtureBody = fs.readFileSync(GOLDEN_DOM_FIXTURE_PATH, 'utf8');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Angular Closure Replay - Google Gemini</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, sans-serif; background: #131314; color: #e3e3e3; padding: 16px 16px 120px; overflow-x: hidden; }
  user-query, model-response { display: block; max-width: 760px; margin: 0 auto 14px; padding: 12px 16px; border-radius: 12px; background: #1e1f20; overflow-wrap: anywhere; }
  user-query { background: #263142; }
</style>
</head>
<body>
  ${fixtureBody}
  <script>
    window.__gmShareUploads = [];
    window.GM_xmlhttpRequest = opts => {
      if (opts.method === 'POST') {
        window.__gmShareUploads.push({ url: opts.url, headers: opts.headers, data: opts.data });
        setTimeout(() => opts.onload?.({ status: 200, responseText: JSON.stringify({ url: 'https://share.example.com/s/golden01' }) }), 20);
      } else {
        setTimeout(() => opts.onerror?.(), 10);
      }
    };
  </script>
  <script src="/userscript.js"></script>
</body>
</html>`;
}

function startFixtureServer(archiveHtml) {
  const userscript = fs.readFileSync(USERSCRIPT_PATH, 'utf8');
  const contentJs = fs.readFileSync(path.join(MV3_DIR, 'content.js'), 'utf8');
  const popupJs = fs.readFileSync(path.join(MV3_DIR, 'popup.js'), 'utf8');
  const server = http.createServer((req, res) => {
    const urlPath = (req.url || '/').split('?')[0];
    if (urlPath === '/app') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "require-trusted-types-for 'script'",
      });
      res.end(buildGeminiHostHtml(false));
    } else if (urlPath === '/app/golden-dom') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "require-trusted-types-for 'script'",
      });
      res.end(buildGoldenDomHostHtml());
    } else if (urlPath === '/app-mv3') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "require-trusted-types-for 'script'",
      });
      res.end(buildGeminiHostHtml(true));
    } else if (urlPath === '/scheduled') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildGeminiScheduledHtml(false));
    } else if (urlPath === '/scheduled-mv3') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildGeminiScheduledHtml(true));
    } else if (urlPath === '/userscript.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(userscript);
    } else if (urlPath === '/content.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(contentJs);
    } else if (urlPath === '/popup.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(buildPopupHarnessHtml());
    } else if (urlPath === '/popup.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
      res.end(popupJs);
    } else if (urlPath.startsWith('/icons/')) {
      const iconPath = path.join(MV3_DIR, urlPath.slice(1));
      if (fs.existsSync(iconPath)) {
        res.writeHead(200, { 'Content-Type': 'image/png' });
        res.end(fs.readFileSync(iconPath));
      } else {
        res.writeHead(404); res.end();
      }
    } else if (urlPath === '/archive.html') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(archiveHtml);
    } else if (urlPath === '/archive-sandboxed.html') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': 'sandbox allow-scripts allow-downloads allow-popups allow-popups-to-escape-sandbox',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
      });
      res.end(archiveHtml);
    } else {
      res.writeHead(404); res.end('not found');
    }
  });
  return new Promise(resolve => {
    const loopHost = process.env.GFSE_LOOPBACK_HOST || '127.0.0.1';
    server.listen(0, loopHost, () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://${loopHost}:${addr.port}` });
    });
  });
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async connect() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener('error', e => reject(e?.error || new Error('CDP WS error')), { once: true });
    });
    this.ws.addEventListener('message', evt => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async evalExpr(expression) {
    const res = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) {
      throw new Error(`Runtime exception: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }
  async realClick(x, y, modifiers = 0) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, modifiers });
    await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, modifiers });
    await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, modifiers });
  }
  async hoverAt(x, y) {
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  }
  async pressKey(key, code = key) {
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code });
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code });
  }
  close() {
    try { this.ws.close(); } catch { /* ignore */ }
  }
}

async function launchChrome(userDataDir) {
  const chrome = resolveChrome();
  const proc = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-background-networking', '--disable-extensions', '--remote-debugging-port=0',
    '--window-size=1280,900',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    `--user-data-dir=${userDataDir}`, 'about:blank',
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
  if (!port) { proc.kill(); throw new Error(`Chrome CDP port timeout: ${stderrText}`); }
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const pageTarget = targets.find(t => t.type === 'page') || targets[0];
  return { proc, port, wsUrl: pageTarget.webSocketDebuggerUrl };
}

function assertOk(cond, msg) {
  if (!cond) throw new Error(`[UI GATE FAIL] ${msg}`);
}

async function navigate(cdp, url) {
  const loaded = new Promise(resolve => cdp.on('Page.loadEventFired', resolve));
  await cdp.send('Page.navigate', { url });
  await loaded;
  await cdp.evalExpr(`new Promise(r => setTimeout(r, 250))`);
}

async function setViewport(cdp, width, height, mobile) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: mobile, maxTouchPoints: mobile ? 5 : 1 });
  await cdp.send('Emulation.setEmulatedMedia', {
    media: '',
    features: [{ name: 'pointer', value: mobile ? 'coarse' : 'fine' }],
  });
  await cdp.evalExpr(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
}

async function saveShot(cdp, outDir, name) {
  if (!outDir) return;
  fs.mkdirSync(outDir, { recursive: true });
  const shot = await cdp.send('Page.captureScreenshot', { format: 'png' });
  fs.writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(shot.data, 'base64'));
}

async function runAudit(outDir) {
  const archiveHtml = buildArchiveHtmlFixture();
  const { server, baseUrl } = await startFixtureServer(archiveHtml);
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'gfse-ui-'));
  let proc = null;
  let cdp = null;

  try {
    const { version: expectedVersion } = readVersions();
    const launched = await launchChrome(tempDir);
    proc = launched.proc;
    const debugPort = launched.port;
    cdp = new CdpClient(launched.wsUrl);
    await cdp.connect();
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    const pageErrors = [];
    const runtimeExceptions = [];
    cdp.on('Runtime.exceptionThrown', p => {
      const desc = p?.exceptionDetails?.exception?.description || p?.exceptionDetails?.text || 'exception';
      pageErrors.push(desc);
      runtimeExceptions.push(desc);
    });
    cdp.on('Runtime.consoleAPICalled', p => {
      if (p?.type === 'error') pageErrors.push((p.args || []).map(a => a.value || a.description || '').join(' '));
    });

    // --- 1. Host Gemini DOM + Userscript (1280x900) ---
    await setViewport(cdp, 1280, 900, false);
    await navigate(cdp, `${baseUrl}/app`);
    const toolbarDesk = await cdp.evalExpr(`(() => {
      const host = document.getElementById('vm-gemini-full-export-bar');
      if (!host || !host.shadowRoot) throw new Error('Shadow DOM toolbar did not mount');
      const sr = host.shadowRoot;
      const bar = sr.querySelector('.bar');
      const closedPop = sr.querySelector('.popover');
      const closedTip = sr.querySelector('.tip');
      const btns = Array.from(bar.querySelectorAll('button')).filter(b => b.offsetParent !== null);
      const hitFails = [];
      const tiny = [];
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        if (r.width < 24 || r.height < 24) tiny.push(b.textContent + ':' + r.width + 'x' + r.height);
        const hit = sr.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit !== b && !b.contains(hit)) hitFails.push(b.textContent);
      }
      const hostIcons = Array.from(document.querySelectorAll('.host-icon-btn')).slice(0, 4);
      for (const hb of hostIcons) {
        hb.scrollIntoView({ block: 'center', behavior: 'instant' });
        const r = hb.getBoundingClientRect();
        const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit !== hb && !hb.contains(hit)) hitFails.push('host-btn');
      }
      const nativeTitles = document.querySelectorAll('[title]').length + sr.querySelectorAll('[title]').length;
      return {
        willChangeRest: getComputedStyle(host).willChange,
        popPointerEvents: getComputedStyle(closedPop).pointerEvents,
        tipPointerEvents: getComputedStyle(closedTip).pointerEvents,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        btnCount: btns.length,
        hitFails,
        tiny,
        nativeTitles,
        handoffState: sr.querySelector('.btn-handoff')?.dataset.state,
        handoffTip: sr.querySelector('.btn-handoff')?.getAttribute('data-tip') || '',
      };
    })()`);
    assertOk(toolbarDesk.willChangeRest !== 'transform', 'will-change must not be transform at rest');
    assertOk(toolbarDesk.popPointerEvents === 'none', 'closed popover must have pointer-events: none');
    assertOk(toolbarDesk.tipPointerEvents === 'none', 'closed tooltip must have pointer-events: none');
    assertOk(toolbarDesk.overflowX <= 0, `desktop host overflow ${toolbarDesk.overflowX}px`);
    assertOk(toolbarDesk.hitFails.length === 0, `desktop hit-test fails: ${toolbarDesk.hitFails.join(', ')}`);
    assertOk(toolbarDesk.tiny.length === 0, `desktop buttons < 24px: ${toolbarDesk.tiny.join(', ')}`);
    assertOk(toolbarDesk.nativeTitles === 0, `found ${toolbarDesk.nativeTitles} native title= attributes`);
    assertOk(toolbarDesk.handoffState === 'ready', `expected Handoff Ready state, got ${toolbarDesk.handoffState}`);
    assertOk(toolbarDesk.handoffTip.includes('53 turns') && /~\d+(\.\d+)?k chars/.test(toolbarDesk.handoffTip), `F-05 Handoff Ready tooltip missing live metrics: ${toolbarDesk.handoffTip}`);

    await cdp.evalExpr(`window.scrollTo(0, document.body.scrollHeight)`);
    await cdp.hoverAt(0, 0);
    await saveShot(cdp, outDir, 'toolbar_1280x900_rest');

    // Gate 4: Tooltip hover + Escape dismissal
    const cleanRect = await cdp.evalExpr(`(() => {
      const r = document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('.btn-safe').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.hoverAt(cleanRect.x, cleanRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 340))`);
    const tipOpen = await cdp.evalExpr(`document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('.tip').classList.contains('open')`);
    assertOk(tipOpen, 'tooltip did not open on pointer hover');
    await cdp.pressKey('Escape');
    const tipAfterEsc = await cdp.evalExpr(`document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('.tip').classList.contains('open')`);
    assertOk(!tipAfterEsc, 'tooltip did not close on Escape');

    // Gate 3: Real pointer click Clean toggle + Settings popover
    await cdp.realClick(cleanRect.x, cleanRect.y);
    const cleanPressed = await cdp.evalExpr(`document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('.btn-safe').getAttribute('aria-pressed')`);
    assertOk(cleanPressed === 'true', 'Clean toggle did not activate on real pointer click');

    const settingsRect = await cdp.evalExpr(`(() => {
      const r = document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('button[aria-label="Open export settings"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(settingsRect.x, settingsRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 220))`);
    const popOpen = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
      const p = sr.querySelector('.popover[aria-label="Export settings"]');
      const r = p.getBoundingClientRect();
      const verTxt = p.querySelector('.pop-ver')?.textContent || '';
      const gridCols = getComputedStyle(p.querySelector('.pop-grid')).gridTemplateColumns;
      return {
        open: p.classList.contains('open'),
        inBounds: r.left >= 0 && r.top >= 0 && r.right <= window.innerWidth && r.bottom <= window.innerHeight,
        verTxt,
        noVScroll: p.scrollHeight <= p.clientHeight + 1,
        scrollH: p.scrollHeight,
        clientH: p.clientHeight,
        gridCols,
      };
    })()`);
    assertOk(popOpen.open && popOpen.inBounds, 'settings popover failed to open within viewport');
    assertOk(popOpen.verTxt === `v${expectedVersion}`, `F-01 expected .pop-ver v${expectedVersion}, got ${popOpen.verTxt}`);
    assertOk(popOpen.noVScroll, `F-08 desktop Export Settings must fit without vertical scrollbar: ${JSON.stringify(popOpen)}`);
    await saveShot(cdp, outDir, 'toolbar_1280x900_settings_open');
    await cdp.pressKey('Escape');

    // F-01: 2-target cross-window native StorageEvent triggers amber Reload for v1.8.9 pill in Tab A
    {
      const { targetId: tabBId } = await cdp.send('Target.createTarget', { url: `${baseUrl}/app` });
      let cdpB = null;
      try {
        let tabBWsUrl = '';
        for (let i = 0; i < 30; i++) {
          const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
          const found = list.find(t => t.id === tabBId && t.webSocketDebuggerUrl);
          if (found) { tabBWsUrl = found.webSocketDebuggerUrl; break; }
          await new Promise(r => setTimeout(r, 100));
        }
        assertOk(Boolean(tabBWsUrl), 'F-01 Tab B WebSocket debugger URL not found');
        cdpB = new CdpClient(tabBWsUrl);
        await cdpB.connect();
        await cdpB.send('Page.enable');
        await cdpB.send('Runtime.enable');
        for (let i = 0; i < 25; i++) {
          const ready = await cdpB.evalExpr(`Boolean(document.getElementById('vm-gemini-full-export-bar')?.shadowRoot)`);
          if (ready) break;
          await new Promise(r => setTimeout(r, 80));
        }
        await cdpB.evalExpr(`localStorage.setItem('vm_gemini_exporter_latest_ver_v1', '1.8.9')`);

        let reloadPill = null;
        const pillDeadline = Date.now() + 2000;
        while (Date.now() < pillDeadline) {
          reloadPill = await cdp.evalExpr(`(() => {
            const sr = document.getElementById('vm-gemini-full-export-bar')?.shadowRoot;
            const btn = sr?.querySelector('.btn-reload');
            if (!btn || btn.offsetParent === null) return null;
            return { text: btn.textContent, tip: btn.getAttribute('data-tip') || '' };
          })()`);
          if (reloadPill) break;
          await new Promise(r => setTimeout(r, 60));
        }
        assertOk(
          reloadPill && reloadPill.text === 'Reload for v1.8.9' && reloadPill.tip.includes('Newer exporter v1.8.9 is installed'),
          `F-01 cross-tab StorageEvent did not render Reload for v1.8.9 pill: ${JSON.stringify(reloadPill)}`
        );
      } finally {
        if (cdpB) cdpB.close();
        await cdp.send('Target.closeTarget', { targetId: tabBId }).catch(() => {});
        await cdp.evalExpr(`(() => {
          localStorage.setItem('vm_gemini_exporter_latest_ver_v1', '${expectedVersion}');
          const sr = document.getElementById('vm-gemini-full-export-bar')?.shadowRoot;
          const btn = sr?.querySelector('.btn-reload');
          const slot = btn?.parentElement;
          if (slot) {
            slot.textContent = '';
            slot.style.display = 'none';
          }
        })()`);
      }
    }

    // --- 1B. Live Share Preview Modal (Trusted Types CSP, 1280x900 + 390x844) ---
    await cdp.realClick(cleanRect.x, cleanRect.y); // Turn Clean OFF before Share so initial preview shows full thinking
    await cdp.realClick(settingsRect.x, settingsRect.y);
    await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
      const urlInp = sr.getElementById('vm-share-endpoint');
      const tokInp = sr.getElementById('vm-share-token');
      urlInp.value = 'https://share.example.com';
      urlInp.dispatchEvent(new Event('input', { bubbles: true }));
      tokInp.value = 'demo-tok-123';
      tokInp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.pressKey('Escape');
    const shareRect = await cdp.evalExpr(`(() => {
      const r = document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('button[aria-label="Upload HTML and copy share link"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(shareRect.x, shareRect.y);
    let modalReady = false;
    const modalDeadline = Date.now() + 25000;
    while (Date.now() < modalDeadline) {
      modalReady = await cdp.evalExpr(`Boolean(document.getElementById('vm-gemini-share-preview-host')?.shadowRoot?.querySelector('.spm-dialog'))`);
      if (modalReady) break;
      await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    }
    assertOk(modalReady, `Live Share Preview modal did not open under Trusted Types CSP | errors=${pageErrors.join(' ; ')}`);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 200))`);

    const spmDesk = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const dlg = sr.querySelector('.spm-dialog');
      const tip = sr.getElementById('spmTooltip');
      const cards = sr.querySelectorAll('.spm-card').length;
      const nativeTitles = sr.querySelectorAll('[title]').length;
      const hitFails = [];
      const btns = Array.from(dlg.querySelectorAll('.spm-header button, .spm-footer button')).filter(b => b.offsetParent !== null);
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        const hit = sr.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (hit !== b && !b.contains(hit)) hitFails.push(b.textContent);
      }
      const dlgRect = dlg.getBoundingClientRect();
      return {
        uploadsBefore: window.__gmShareUploads.length,
        cards,
        nativeTitles,
        tipPE: getComputedStyle(tip).pointerEvents,
        hitFails,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        dlgInBounds: dlgRect.left >= 0 && dlgRect.right <= window.innerWidth && dlgRect.top >= 0 && dlgRect.bottom <= window.innerHeight,
        kpiText: sr.querySelector('.spm-kpis').textContent,
        totalThinkingPanels: sr.querySelectorAll('details.spm-thinking, details.thinking-panel').length,
        openThinkingPanels: sr.querySelectorAll('details.spm-thinking[open], details.thinking-panel[open]').length,
      };
    })()`);
    assertOk(spmDesk.uploadsBefore === 0, 'Share uploaded before user clicked Upload & Copy Link');
    assertOk(spmDesk.cards === 106, `expected 106 preview cards, got ${spmDesk.cards}`);
    assertOk(spmDesk.nativeTitles === 0, `Share Preview modal has ${spmDesk.nativeTitles} native title= attributes`);
    assertOk(spmDesk.tipPE === 'none', 'closed #spmTooltip must be pointer-events: none');
    assertOk(spmDesk.hitFails.length === 0, `Share Preview modal hit-test fails: ${spmDesk.hitFails.join(', ')}`);
    assertOk(spmDesk.overflowX <= 0 && spmDesk.dlgInBounds, `Share Preview desktop overflow/bounds fail: ${JSON.stringify(spmDesk)}`);
    assertOk(spmDesk.totalThinkingPanels > 0 && spmDesk.openThinkingPanels === 0, `F-07 expected Share Preview thinking panels collapsed by default, got ${JSON.stringify(spmDesk)}`);
    await saveShot(cdp, outDir, 'share_preview_1280x900_normal');

    // F-03: Strip Tool Approvals (2) one-tap button removes both approval turns and Undo restores them
    const stripBtnInfo = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const btn = Array.from(sr.querySelectorAll('.spm-controls-row button')).find(b => b.textContent.startsWith('Strip Tool Approvals'));
      if (!btn || btn.offsetParent === null) return null;
      const r = btn.getBoundingClientRect();
      return { text: btn.textContent, x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    assertOk(stripBtnInfo && stripBtnInfo.text === 'Strip Tool Approvals (2)', `F-03 expected Strip Tool Approvals (2), got ${JSON.stringify(stripBtnInfo)}`);
    await cdp.realClick(stripBtnInfo.x, stripBtnInfo.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const afterStrip = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const btn = Array.from(sr.querySelectorAll('.spm-controls-row button')).find(b => b.textContent.startsWith('Strip Tool Approvals'));
      return { cards: sr.querySelectorAll('.spm-card').length, btnVisible: Boolean(btn && btn.offsetParent !== null) };
    })()`);
    assertOk(afterStrip.cards === 104 && !afterStrip.btnVisible, `F-03 expected 104 cards and hidden strip button, got ${JSON.stringify(afterStrip)}`);
    const undoStripPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const r = Array.from(sr.querySelectorAll('.spm-controls-row button')).find(b => b.textContent === 'Undo').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(undoStripPt.x, undoStripPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const afterUndoStrip = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.querySelectorAll('.spm-card').length`);
    assertOk(afterUndoStrip === 106, `F-03 expected 106 cards after Undo, got ${afterUndoStrip}`);

    // Gate 4 + F-06 tooltip check inside modal (hover, Escape dismissal, and .spm-body capture-phase scroll dismissal)
    const spmScrubRect = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const r = sr.querySelector('.spm-safe').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.hoverAt(spmScrubRect.x, spmScrubRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 340))`);
    const spmTipOpen = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.getElementById('spmTooltip').classList.contains('open')`);
    assertOk(spmTipOpen, 'Share Preview tooltip did not open on hover');
    await cdp.pressKey('Escape');
    const spmStillOpen = await cdp.evalExpr(`Boolean(document.getElementById('vm-gemini-share-preview-host'))`);
    assertOk(spmStillOpen, 'Escape closed modal instead of open tooltip first');

    await cdp.hoverAt(0, 0);
    await cdp.hoverAt(spmScrubRect.x, spmScrubRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 340))`);
    const spmTipBeforeScroll = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.getElementById('spmTooltip').classList.contains('open')`);
    assertOk(spmTipBeforeScroll, 'F-06 Share Preview tooltip did not reopen on .spm-safe before scroll test');
    const spmTipAfterScroll = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      sr.querySelector('.spm-body').dispatchEvent(new Event('scroll'));
      return sr.getElementById('spmTooltip').classList.contains('open');
    })()`);
    assertOk(!spmTipAfterScroll, 'F-06 .spm-body scroll event did not dismiss #spmTooltip immediately');

    // Delete card #1 (User), Remove Pair on next User card, then Shift+Click 3 cards to reveal batch bar
    const delFirst = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const r = sr.querySelector('.spm-card .spm-btn-danger').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(delFirst.x, delFirst.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const afterDel1 = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.querySelectorAll('.spm-card').length`);
    assertOk(afterDel1 === 105, `expected 105 cards after deleting 1, got ${afterDel1}`);

    const removePairPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const btn = Array.from(sr.querySelectorAll('.spm-card-actions button')).find(b => b.textContent === 'Remove Pair');
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(removePairPt.x, removePairPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const afterPair = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.querySelectorAll('.spm-card').length`);
    assertOk(afterPair === 103, `expected 103 cards after Remove Pair, got ${afterPair}`);

    // Shift+Click range select (checkbox 0 -> Shift+Click checkbox 2 => 3 selected)
    const cbPts = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const cbs = Array.from(sr.querySelectorAll('.spm-card-check')).slice(0, 3);
      cbs[0].scrollIntoView({ block: 'center', behavior: 'instant' });
      return cbs.map(el => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
    })()`);
    await cdp.realClick(cbPts[0].x, cbPts[0].y, 0);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 100))`);
    const cb2Pt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const el = Array.from(sr.querySelectorAll('.spm-card-check'))[2];
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(cb2Pt.x, cb2Pt.y, 8); // Shift modifier = 8
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const batchText = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.querySelector('.spm-batch-bar').textContent`);
    assertOk(batchText.includes('3 selected'), `expected 3 selected in batch bar, got ${batchText}`);
    await cdp.hoverAt(0, 0);
    await saveShot(cdp, outDir, 'share_preview_1280x900_batch_pruned');

    // Mobile 390x844 coarse-pointer audit of live Share Preview Modal (batch bar open + normal)
    await setViewport(cdp, 390, 844, true);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 150))`);
    const spmMob = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const dlg = sr.querySelector('.spm-dialog');
      const btns = Array.from(dlg.querySelectorAll('button')).filter(b => b.offsetParent !== null && !b.classList.contains('copy-code-btn'));
      const tiny = [];
      for (const b of btns.slice(0, 20)) {
        const r = b.getBoundingClientRect();
        if (r.height < 43.5 || r.width < 43.5) tiny.push(b.textContent + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      const kpiR = sr.querySelector('.spm-kpis').getBoundingClientRect();
      const scrubR = sr.querySelector('.spm-safe').getBoundingClientRect();
      const controlsOverlap = kpiR.right > scrubR.left + 1;
      return { overflowX: document.documentElement.scrollWidth - window.innerWidth, dlgOverflowX: dlg.scrollWidth - dlg.clientWidth, tiny, controlsOverlap, kpiRight: Math.round(kpiR.right), scrubLeft: Math.round(scrubR.left) };
    })()`);
    assertOk(spmMob.overflowX <= 0 && spmMob.dlgOverflowX <= 1, `Share Preview mobile overflow: ${JSON.stringify(spmMob)}`);
    assertOk(!spmMob.controlsOverlap, `Share Preview mobile KPI/scrub overlapped: ${JSON.stringify(spmMob)}`);
    assertOk(spmMob.tiny.length === 0, `Share Preview mobile buttons < 44x44: ${spmMob.tiny.join(', ')}`);
    const mobToolbarHiddenAndFooterHit = await cdp.evalExpr(`(() => {
      const tb = document.getElementById('vm-gemini-full-export-bar');
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const up = Array.from(sr.querySelectorAll('.spm-footer button')).find(b => b.textContent.startsWith('Upload'));
      const r = up.getBoundingClientRect();
      const docHit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      const srHit = sr.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return {
        tbVis: getComputedStyle(tb).visibility,
        tbPE: getComputedStyle(tb).pointerEvents,
        docHitId: docHit ? docHit.id : '',
        upHitOk: srHit === up || up.contains(srHit),
      };
    })()`);
    assertOk(
      mobToolbarHiddenAndFooterHit.tbVis === 'hidden' &&
      mobToolbarHiddenAndFooterHit.tbPE === 'none' &&
      mobToolbarHiddenAndFooterHit.docHitId !== 'vm-gemini-full-export-bar' &&
      mobToolbarHiddenAndFooterHit.upHitOk,
      `Toolbar intercepted mobile Share Preview footer: ${JSON.stringify(mobToolbarHiddenAndFooterHit)}`
    );
    await saveShot(cdp, outDir, 'share_preview_390x844_batch_pruned');

    // Clear selection on mobile and capture normal mobile state
    const clearMobPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const btn = Array.from(sr.querySelectorAll('.spm-batch-bar button')).find(b => b.textContent === 'Clear Selection');
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(clearMobPt.x, clearMobPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    await saveShot(cdp, outDir, 'share_preview_390x844_normal');

    // Switch back to 1280x900 desktop: Undo -> Keep Only 1 -> Delete to empty disabled -> Restore All -> Delete Pair #1 -> Upload
    await setViewport(cdp, 1280, 900, false);
    const undoPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const btn = Array.from(sr.querySelectorAll('.spm-controls-row button')).find(b => b.textContent === 'Undo');
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(undoPt.x, undoPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 100))`);
    const afterUndo = await cdp.evalExpr(`document.getElementById('vm-gemini-share-preview-host').shadowRoot.querySelectorAll('.spm-card').length`);
    assertOk(afterUndo === 105, `expected 105 cards after Undo, got ${afterUndo}`);

    // Reversible Privacy Scrub & Thinking toggles
    await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      sr.querySelector('.spm-safe').click();
      sr.querySelector('.spm-think').click();
    })()`);
    const toggledTxt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      return sr.querySelector('.spm-safe').textContent + '|' + sr.querySelector('.spm-think').textContent;
    })()`);
    assertOk(toggledTxt === 'Privacy Scrub: On|Thinking: Stripped', `unexpected toggle state: ${toggledTxt}`);
    await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      sr.querySelector('.spm-safe').click();
      sr.querySelector('.spm-think').click();
    })()`);

    // Reach 0-card empty state (select 1 card -> Keep Only Selected -> Delete it)
    const keepZeroRes = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      sr.querySelector('.spm-card-check').click();
      Array.from(sr.querySelectorAll('.spm-batch-bar button')).find(b => b.textContent === 'Keep Only Selected').click();
      sr.querySelector('.spm-card .spm-btn-danger').click();
      const up = Array.from(sr.querySelectorAll('.spm-footer button')).find(b => b.textContent.startsWith('Upload'));
      return { cards: sr.querySelectorAll('.spm-card').length, ariaDisabled: up.getAttribute('aria-disabled'), tip: up.getAttribute('data-tip') };
    })()`);
    assertOk(keepZeroRes.cards === 0 && keepZeroRes.ariaDisabled === 'true' && keepZeroRes.tip.includes('Keep at least 1 card'), `empty state check failed: ${JSON.stringify(keepZeroRes)}`);
    await saveShot(cdp, outDir, 'share_preview_1280x900_empty_disabled');

    // Click disabled upload CTA -> assert 0 uploads
    const upDisabledPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const r = Array.from(sr.querySelectorAll('.spm-footer button')).find(b => b.textContent.startsWith('Upload')).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(upDisabledPt.x, upDisabledPt.y);
    const uploadsAfterDisabled = await cdp.evalExpr(`window.__gmShareUploads.length`);
    assertOk(uploadsAfterDisabled === 0, 'aria-disabled Upload button must not upload');

    // Restore All -> Remove Pair #1 (Prompt #1 + Reply #2) -> Upload & Copy Link
    await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      Array.from(sr.querySelectorAll('.spm-empty-actions button')).find(b => b.textContent.startsWith('Restore All')).click();
      Array.from(sr.querySelectorAll('.spm-card-actions button')).find(b => b.textContent === 'Remove Pair').click();
    })()`);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const uploadPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const r = Array.from(sr.querySelectorAll('.spm-footer button')).find(b => b.textContent.startsWith('Upload')).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(uploadPt.x, uploadPt.y);
    let uploadDone = false;
    const upDeadline = Date.now() + 3000;
    while (Date.now() < upDeadline) {
      uploadDone = await cdp.evalExpr(`window.__gmShareUploads.length === 1`);
      if (uploadDone) break;
      await cdp.evalExpr(`new Promise(r => setTimeout(r, 80))`);
    }
    assertOk(uploadDone, 'Upload & Copy Link did not invoke GM_xmlhttpRequest POST');
    const uploadedPayloadCheck = await cdp.evalExpr(`(() => {
      const html = window.__gmShareUploads[0].data;
      return {
        hasPrompt1: html.includes('Prompt #1:'),
        hasPrompt3: html.includes('Prompt #3:'),
        hasTelemetry: html.includes('id="gfse-session-telemetry"'),
        renumberedFirst: html.includes('<span class="turn-index">#1</span>'),
      };
    })()`);
    assertOk(!uploadedPayloadCheck.hasPrompt1 && uploadedPayloadCheck.hasPrompt3 && uploadedPayloadCheck.hasTelemetry && uploadedPayloadCheck.renumberedFirst, `uploaded HTML curation failed: ${JSON.stringify(uploadedPayloadCheck)}`);
    await cdp.pressKey('Escape');

    // --- 2. Mobile Coarse Pointer (390x844) ---
    await setViewport(cdp, 390, 844, true);
    await navigate(cdp, `${baseUrl}/app`);
    const toolbarMob = await cdp.evalExpr(`(() => {
      const host = document.getElementById('vm-gemini-full-export-bar');
      const sr = host.shadowRoot;
      const bar = sr.querySelector('.bar');
      const barRect = bar.getBoundingClientRect();
      const coarse = window.matchMedia('(pointer: coarse)').matches;
      const btns = Array.from(bar.querySelectorAll('button')).filter(b => b.offsetParent !== null);
      const undersized = [];
      for (const b of btns) {
        const r = b.getBoundingClientRect();
        if (r.width < 43.5 || r.height < 43.5) undersized.push(b.textContent + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
      }
      return {
        coarse,
        overflowX: document.documentElement.scrollWidth - window.innerWidth,
        barRightClip: barRect.right - window.innerWidth,
        undersized,
      };
    })()`);
    assertOk(toolbarMob.overflowX <= 0, `mobile host overflow ${toolbarMob.overflowX}px`);
    assertOk(toolbarMob.barRightClip <= 1, `mobile toolbar clipped right edge by ${toolbarMob.barRightClip}px`);
    assertOk(!toolbarMob.coarse || toolbarMob.undersized.length === 0, `mobile coarse buttons < 44x44: ${toolbarMob.undersized.join(', ')}`);
    await saveShot(cdp, outDir, 'toolbar_390x844_rest');

    // F-08: Mobile 390x844 Export Settings collapses to 1 column with 0 horizontal overflow and >= 44x44 targets
    const mobSetPt = await cdp.evalExpr(`(() => {
      const r = document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('button[aria-label="Open export settings"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(mobSetPt.x, mobSetPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 220))`);
    const mobPopCheck = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
      const p = sr.querySelector('.popover[aria-label="Export settings"]');
      const bRect = sr.querySelector('.bar').getBoundingClientRect();
      const g = p.querySelector('.pop-grid');
      const r = p.getBoundingClientRect();
      const btns = Array.from(p.querySelectorAll('button')).filter(b => b.offsetParent !== null);
      const tiny = btns.filter(b => { const br = b.getBoundingClientRect(); return br.height < 43.5 || br.width < 43.5; }).map(b => b.textContent);
      const noBarOverlap = r.bottom <= bRect.top + 1 || r.top >= bRect.bottom - 1;
      return {
        open: p.classList.contains('open'),
        display: getComputedStyle(g).display,
        overflowX: p.scrollWidth - p.clientWidth,
        inBounds: r.left >= -1 && r.right <= window.innerWidth + 1 && r.top >= -1,
        noBarOverlap,
        popBottom: Math.round(r.bottom),
        barTop: Math.round(bRect.top),
        tiny,
      };
    })()`);
    assertOk(mobPopCheck.open && mobPopCheck.display === 'flex' && mobPopCheck.overflowX <= 1 && mobPopCheck.inBounds && mobPopCheck.noBarOverlap && mobPopCheck.tiny.length === 0, `F-08 mobile settings failed: ${JSON.stringify(mobPopCheck)}`);
    await saveShot(cdp, outDir, 'toolbar_390x844_settings_open');
    await cdp.pressKey('Escape');

    // F-05: Empty /app home screen (0 turns) sets aria-disabled="true" with explanatory tooltip
    await setViewport(cdp, 1280, 900, false);
    await cdp.evalExpr(`(() => {
      history.pushState({}, '', '/app');
      document.getElementById('chat').replaceChildren();
    })()`);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 220))`);
    const emptyAppCheck = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
      const labels = ['Export full session as offline HTML', 'Upload HTML and copy share link', 'Export full session as PDF', 'Export full session as JSON'];
      return labels.map(l => {
        const b = sr.querySelector('button[aria-label="' + l + '"]');
        return { l, ad: b?.getAttribute('aria-disabled'), tip: b?.getAttribute('data-tip') || '' };
      });
    })()`);
    assertOk(emptyAppCheck.every(x => x.ad === 'true' && x.tip.includes('Open or start a Gemini conversation')), `F-05 empty /app aria-disabled failed: ${JSON.stringify(emptyAppCheck)}`);

    // --- 3. MV3 Content Script smoke mount + F-01 context-invalidation Reload Tab pill ---
    await setViewport(cdp, 1280, 900, false);
    await navigate(cdp, `${baseUrl}/app-mv3`);
    const mv3Mounted = await cdp.evalExpr(`Boolean(document.getElementById('vm-gemini-full-export-bar')?.shadowRoot?.querySelector('.bar'))`);
    assertOk(mv3Mounted, 'MV3 content.js did not mount Shadow DOM toolbar');
    const mv3InvalidExcBase = runtimeExceptions.length;
    const mv3InvalidPill = await cdp.evalExpr(`(() => {
      window.chrome.runtime.id = undefined;
      document.dispatchEvent(new Event('visibilitychange'));
      window.dispatchEvent(new StorageEvent('storage', { key: 'vm_gemini_exporter_latest_ver_v1', newValue: '1.8.9' }));
      const sr = document.getElementById('vm-gemini-full-export-bar')?.shadowRoot;
      const btn = sr?.querySelector('.btn-reload');
      if (!btn || btn.offsetParent === null) return null;
      return { text: btn.textContent, tip: btn.getAttribute('data-tip') || '' };
    })()`);
    assertOk(
      mv3InvalidPill && mv3InvalidPill.text === 'Reload Tab' && mv3InvalidPill.tip.includes('Extension was updated in Chrome'),
      `F-01 MV3 context-invalidated Reload Tab pill failed: ${JSON.stringify(mv3InvalidPill)}`
    );
    assertOk(runtimeExceptions.length === mv3InvalidExcBase, `F-01 MV3 invalidation threw uncaught exceptions: ${runtimeExceptions.slice(mv3InvalidExcBase).join(' ; ')}`);

    // --- 3B. SPA Route Visibility & Live Clean Meter (Userscript + MV3) ---
    async function verifySpaAndLiveMeter(routePath, label, captureMobileShot) {
      await setViewport(cdp, 1280, 900, false);
      await navigate(cdp, `${baseUrl}${routePath}`);
      const initial = await cdp.evalExpr(`(() => {
        const host = document.getElementById('vm-gemini-full-export-bar');
        if (!host) return null;
        return { routeHidden: host.dataset.routeHidden, display: getComputedStyle(host).display };
      })()`);
      assertOk(initial && initial.routeHidden === 'true' && initial.display === 'none', `${label}: expected hidden toolbar on ${routePath}, got ${JSON.stringify(initial)}`);

      await cdp.evalExpr(`(() => {
        history.pushState({}, '', '/app/live123');
        const main = document.getElementById('chat');
        const cssBloat = '.widget-bloat{color:transparent;}'.repeat(140);
        main.innerHTML =
          '<user-query><div class="query-text"><p>Summarize the clean character meter requirements clearly.</p></div></user-query>' +
          '<model-response>' +
          '<style>' + cssBloat + '</style>' +
          '<message-content><div class="markdown"><p id="live-prose">The meter strips inline widget styles and footer chrome so short answers never inflate into thousands of characters.</p></div></message-content>' +
          '<div class="response-footer">Good response Bad response Share Copy More options</div>' +
          '</model-response>';
      })()`);

      let liveState = null;
      const deadline = Date.now() + 1800;
      while (Date.now() < deadline) {
        liveState = await cdp.evalExpr(`(() => {
          const host = document.getElementById('vm-gemini-full-export-bar');
          const sr = host?.shadowRoot;
          const btn = sr?.querySelector('.btn-handoff');
          return {
            routeHidden: host?.dataset.routeHidden,
            display: host ? getComputedStyle(host).display : '',
            pill: btn?.textContent || '',
          };
        })()`);
        if (liveState.routeHidden === 'false' && liveState.display !== 'none' && liveState.pill.includes('1t') && /c$/.test(liveState.pill)) break;
        await cdp.evalExpr(`new Promise(r => setTimeout(r, 80))`);
      }
      assertOk(liveState.routeHidden === 'false' && liveState.display !== 'none', `${label}: toolbar did not reveal after SPA pushState: ${JSON.stringify(liveState)}`);
      assertOk(liveState.pill.includes('1t') && /\d+c$/.test(liveState.pill), `${label}: expected clean <500c pill without CSS bloat, got "${liveState.pill}"`);

      // Hover handoff pill and verify live tooltip updates in place while open
      await cdp.hoverAt(0, 0);
      await cdp.evalExpr(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const hRect = await cdp.evalExpr(`(() => {
        const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
        const el = sr.querySelector('.btn-handoff');
        const r = el.getBoundingClientRect();
        const cx = r.left + r.width / 2;
        const cy = r.top + r.height / 2;
        const hit = sr.elementFromPoint(cx, cy);
        return { x: cx, y: cy, hitCls: hit?.className || '', dataTip: el.getAttribute('data-tip') || '' };
      })()`);
      await cdp.hoverAt(hRect.x, hRect.y);
      await cdp.evalExpr(`new Promise(r => setTimeout(r, 450))`);
      const tipBefore = await cdp.evalExpr(`(() => {
        const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
        const tip = sr.querySelector('.tip');
        return { open: tip.classList.contains('open'), text: tip.textContent, aria: tip.getAttribute('aria-hidden') };
      })()`);
      assertOk(tipBefore.open && tipBefore.text.includes('1 turn') && /\b\d+ chars\b/.test(tipBefore.text), `${label}: handoff tooltip missing live clean count: ${JSON.stringify({ tipBefore, hRect })}`);

      await cdp.evalExpr(`(() => {
        const p = document.getElementById('live-prose');
        p.textContent += ' ' + 'Streaming output token '.repeat(50);
      })()`);

      let afterStream = null;
      const streamDeadline = Date.now() + 1800;
      while (Date.now() < streamDeadline) {
        afterStream = await cdp.evalExpr(`(() => {
          const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
          return {
            pill: sr.querySelector('.btn-handoff')?.textContent || '',
            tipOpen: sr.querySelector('.tip')?.classList.contains('open'),
            tipText: sr.querySelector('.tip')?.textContent || '',
          };
        })()`);
        if (afterStream.pill.includes('~1.3k') && afterStream.tipText.includes('~1.3k chars')) break;
        await cdp.evalExpr(`new Promise(r => setTimeout(r, 80))`);
      }
      assertOk(afterStream.tipOpen && afterStream.pill.includes('~1.3k') && afterStream.tipText.includes('~1.3k chars'), `${label}: expected in-place ~1.3k update on pill and open tooltip, got ${JSON.stringify(afterStream)}`);
      await cdp.pressKey('Escape');

      if (captureMobileShot) {
        await setViewport(cdp, 390, 844, true);
        await cdp.hoverAt(0, 0);
        const mobLive = await cdp.evalExpr(`(() => {
          const host = document.getElementById('vm-gemini-full-export-bar');
          const sr = host.shadowRoot;
          const bar = sr.querySelector('.bar');
          const barRect = bar.getBoundingClientRect();
          const btns = Array.from(bar.querySelectorAll('button')).filter(b => b.offsetParent !== null);
          const undersized = [];
          for (const b of btns) {
            const r = b.getBoundingClientRect();
            if (r.width < 43.5 || r.height < 43.5) undersized.push(b.textContent + ':' + Math.round(r.width) + 'x' + Math.round(r.height));
          }
          return {
            coarse: window.matchMedia('(pointer: coarse)').matches,
            overflowX: document.documentElement.scrollWidth - window.innerWidth,
            barRightClip: barRect.right - window.innerWidth,
            undersized,
          };
        })()`);
        assertOk(mobLive.overflowX <= 0, `${label}: mobile live-meter overflow ${mobLive.overflowX}px`);
        assertOk(mobLive.barRightClip <= 1, `${label}: mobile live-meter clipped right edge by ${mobLive.barRightClip}px`);
        assertOk(!mobLive.coarse || mobLive.undersized.length === 0, `${label}: mobile live-meter buttons < 44x44: ${mobLive.undersized.join(', ')}`);
        await saveShot(cdp, outDir, 'toolbar_390x844_live_meter');
        await setViewport(cdp, 1280, 900, false);
      }
    }

    await verifySpaAndLiveMeter('/scheduled', 'Userscript SPA', true);
    await verifySpaAndLiveMeter('/scheduled-mv3', 'MV3 SPA', false);

    // --- 4. MV3 Popup (1280x900 + 390x844) ---
    await navigate(cdp, `${baseUrl}/popup.html`);
    const popupCheck = await cdp.evalExpr(`(() => {
      const nativeTitles = document.querySelectorAll('[title]').length;
      const pill = document.getElementById('tabStatePill').textContent;
      const pillTip = document.getElementById('tabStatePill').getAttribute('data-tip') || '';
      const tipPE = getComputedStyle(document.getElementById('popup-tooltip')).pointerEvents;
      const htmlBtn = document.getElementById('btnExportHtml');
      const r = htmlBtn.getBoundingClientRect();
      return { nativeTitles, pill, pillTip, tipPE, primaryVisible: r.bottom <= window.innerHeight && r.width >= 24, overflowX: document.documentElement.scrollWidth - window.innerWidth };
    })()`);
    assertOk(popupCheck.nativeTitles === 0, 'popup has native title= attributes');
    assertOk(popupCheck.pill.includes('18t'), `unexpected popup state pill: ${popupCheck.pill}`);
    assertOk(popupCheck.pillTip.includes('~54.3k chars'), `unexpected popup state pill tooltip: ${popupCheck.pillTip}`);
    assertOk(popupCheck.tipPE === 'none', 'closed popup tooltip must be pointer-events: none');
    assertOk(popupCheck.primaryVisible, 'popup primary action not visible above fold');
    await saveShot(cdp, outDir, 'popup_1280x900_default');

    // Expand Hosted Share settings in popup and test Save & Grant Access
    const sumRect = await cdp.evalExpr(`(() => {
      const r = document.querySelector('#shareSettingsPanel summary').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(sumRect.x, sumRect.y);
    await cdp.evalExpr(`(() => {
      document.getElementById('shareEndpointInput').value = 'https://share.example.com';
      document.getElementById('shareLicenseInput').value = 'demo-key-123';
    })()`);
    const saveRect = await cdp.evalExpr(`(() => {
      const el = document.getElementById('saveShareBtn');
      el.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(saveRect.x, saveRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 150))`);
    const permText = await cdp.evalExpr(`document.getElementById('permStatus').textContent`);
    assertOk(permText.includes('granted'), `popup permission grant failed: ${permText}`);
    await saveShot(cdp, outDir, 'popup_1280x900_settings_open');

    await setViewport(cdp, 390, 844, true);
    await cdp.evalExpr(`window.scrollTo(0, 0)`);
    const popupMobOverflow = await cdp.evalExpr(`document.documentElement.scrollWidth - window.innerWidth`);
    assertOk(popupMobOverflow <= 0, `popup mobile overflow ${popupMobOverflow}px`);
    await saveShot(cdp, outDir, 'popup_390x844_settings_open');

    // --- 5. Generated Offline HTML Archive (105 turns) ---
    await setViewport(cdp, 1280, 900, false);
    await navigate(cdp, `${baseUrl}/archive.html`);
    const archDesk = await cdp.evalExpr(`(() => {
      const turns = document.querySelectorAll('details.turn').length;
      const nativeTitles = document.querySelectorAll('[title]').length;
      const selects = document.querySelectorAll('select').length;
      const tipPE = getComputedStyle(document.getElementById('uiTooltip')).pointerEvents;
      const proseMax = getComputedStyle(document.querySelector('.prose p')).maxWidth;
      return { turns, nativeTitles, selects, tipPE, proseMax, overflowX: document.documentElement.scrollWidth - window.innerWidth };
    })()`);
    assertOk(archDesk.turns === 105, `expected 105 turns, got ${archDesk.turns}`);
    assertOk(archDesk.nativeTitles === 0, 'archive contains native title= attributes');
    assertOk(archDesk.selects === 0, 'archive uses unexpected <select>');
    assertOk(archDesk.tipPE === 'none', 'closed archive tooltip must be pointer-events: none');
    assertOk(archDesk.overflowX <= 0, `archive desktop overflow ${archDesk.overflowX}px`);
    await saveShot(cdp, outDir, 'archive_1280x900_dark');

    // Verify rich components in Turn #2: hit-test, expansion definition tooltip, elicitation card click, and scrolled screenshot
    const richAudit = await cdp.evalExpr(`(() => {
      const term = document.querySelector('.expansion-term[data-has-def]');
      const card = document.querySelector('.lmdx-elicitation-card');
      const figImg = document.querySelector('.inline-figure img');
      if (!term || !card || !figImg) throw new Error('Missing rich components in archive fixture');
      term.scrollIntoView({ block: 'center', behavior: 'instant' });
      const tr = term.getClientRects()[0];
      const tHit = document.elementFromPoint(tr.left + tr.width / 2, tr.top + tr.height / 2);
      const termHitOk = (tHit === term || term.contains(tHit));

      const imgRect = figImg.getBoundingClientRect();
      const turnRect = figImg.closest('.turn-content').getBoundingClientRect();
      const centeredOk = imgRect.width <= 380 && Math.abs((imgRect.left + imgRect.right) / 2 - (turnRect.left + turnRect.right) / 2) < 180;

      card.scrollIntoView({ block: 'center', behavior: 'instant' });
      const cr = card.getBoundingClientRect();
      const cHit = document.elementFromPoint(cr.left + cr.width / 2, cr.top + cr.height / 2);
      const cardHitOk = (cHit === card || card.contains(cHit));
      return { termHitOk, centeredOk, cardHitOk, cardHeight: cr.height };
    })()`);
    assertOk(richAudit.termHitOk, 'expansion-term failed elementFromPoint hit-test');
    assertOk(richAudit.centeredOk, 'inline-figure img failed natural centered sizing');
    assertOk(richAudit.cardHitOk && richAudit.cardHeight >= 60, 'lmdx-elicitation-card failed hit-test or min-height');

    // F-04: Clicking .lmdx-elicitation-card updates badge to "✓ Copied prompt"
    const elicitPt = await cdp.evalExpr(`(() => {
      const card = document.querySelector('.lmdx-elicitation-card');
      card.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = card.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(elicitPt.x, elicitPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const elicitBadge = await cdp.evalExpr(`(() => {
      const c = document.querySelector('.lmdx-elicitation-card');
      return { copied: c.classList.contains('is-copied'), text: c.querySelector('.lmdx-elicitation-arrow')?.textContent || '' };
    })()`);
    assertOk(elicitBadge.text.includes('Copied prompt') || elicitBadge.text.includes('Copy failed'), `F-04 elicitation badge did not update on click: ${JSON.stringify(elicitBadge)}`);

    // F-06: Open-card .turn-preview suppresses tooltip; collapsed-card shows it; wheel dismisses immediately
    const openPreviewHover = await cdp.evalExpr(`(() => {
      const prev = document.querySelector('details.turn[open] .turn-preview[data-tip]');
      if (!prev) return null;
      prev.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = prev.getBoundingClientRect();
      return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2, id: prev.closest('details.turn').id };
    })()`);
    assertOk(Boolean(openPreviewHover), 'F-06 expected at least one .turn-preview[data-tip] in archive fixture');
    await cdp.hoverAt(openPreviewHover.x, openPreviewHover.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 340))`);
    const tipOnOpenCard = await cdp.evalExpr(`document.getElementById('uiTooltip').classList.contains('open')`);
    assertOk(!tipOnOpenCard, 'F-06 .turn-preview must NOT open tooltip when its card is open');

    await cdp.evalExpr(`(() => {
      document.getElementById('${openPreviewHover.id}').open = false;
    })()`);
    await cdp.hoverAt(0, 0);
    await cdp.evalExpr(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
    const colPreviewPt = await cdp.evalExpr(`(() => {
      const prev = document.querySelector('#${openPreviewHover.id} .turn-preview[data-tip]');
      prev.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = prev.getBoundingClientRect();
      return { x: r.left + Math.min(40, r.width / 2), y: r.top + r.height / 2 };
    })()`);
    await cdp.hoverAt(colPreviewPt.x, colPreviewPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 340))`);
    const tipOnCollapsed = await cdp.evalExpr(`document.getElementById('uiTooltip').classList.contains('open')`);
    assertOk(tipOnCollapsed, 'F-06 .turn-preview MUST open tooltip when its card is collapsed');
    await cdp.evalExpr(`window.dispatchEvent(new WheelEvent('wheel', { deltaY: 120, bubbles: true }))`);
    const tipAfterWheel = await cdp.evalExpr(`document.getElementById('uiTooltip').classList.contains('open')`);
    assertOk(!tipAfterWheel, 'F-06 wheel event did not dismiss #uiTooltip immediately');
    await cdp.evalExpr(`document.getElementById('${openPreviewHover.id}').open = true`);

    // F-07: Thinking panels default collapsed; Collapse Cards -> Expand Thinking auto-opens Gemini cards
    const thinkDefault = await cdp.evalExpr(`({
      openPanels: document.querySelectorAll('details.thinking-panel[open]').length,
      btnText: document.getElementById('toggleThoughtsBtn').textContent,
    })`);
    assertOk(thinkDefault.openPanels === 0 && thinkDefault.btnText === 'Expand Thinking', `F-07 unexpected initial thinking state: ${JSON.stringify(thinkDefault)}`);
    await cdp.evalExpr(`window.scrollTo(0, 0)`);
    const autoExpandRes = await cdp.evalExpr(`(() => {
      document.getElementById('toggleCardsBtn').click();
      const collapsedCards = document.querySelectorAll('details.turn[open]').length;
      document.getElementById('toggleThoughtsBtn').click();
      const openPanels = document.querySelectorAll('details.thinking-panel[open]').length;
      const openParentCards = Array.from(document.querySelectorAll('details.thinking-panel[open]')).every(p => p.closest('details.turn').open);
      document.getElementById('toggleThoughtsBtn').click();
      return { collapsedCards, openPanels, openParentCards };
    })()`);
    assertOk(autoExpandRes.collapsedCards === 0 && autoExpandRes.openPanels > 0 && autoExpandRes.openParentCards, `F-07 Expand Thinking failed to auto-open parent cards: ${JSON.stringify(autoExpandRes)}`);

    // F-02: Hosted-sandbox Print/PDF fallback shows #printNotice when beforeprint never fires
    await cdp.evalExpr(`(() => { window.__origPrint = window.print; window.print = () => {}; })()`);
    const printBtnPt = await cdp.evalExpr(`(() => {
      const r = document.getElementById('printBtn').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(printBtnPt.x, printBtnPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 360))`);
    const noticeOpen = await cdp.evalExpr(`!document.getElementById('printNotice').hidden`);
    assertOk(noticeOpen, 'F-02 #printNotice did not reveal when window.print() was suppressed');
    await saveShot(cdp, outDir, 'archive_1280x900_print_notice');
    await cdp.pressKey('Escape');
    const noticeAfterEsc = await cdp.evalExpr(`document.getElementById('printNotice').hidden`);
    assertOk(noticeAfterEsc, 'F-02 Escape did not dismiss #printNotice');
    await cdp.evalExpr(`(() => { if (window.__origPrint) window.print = window.__origPrint; })()`);

    // Scroll to timeline + elicitations and capture rich view screenshot
    await cdp.evalExpr(`document.querySelector('.lmdx-timeline').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    await saveShot(cdp, outDir, 'archive_1280x900_rich_dark');

    // Click expansion-term to open definition tooltip, verify text, and dismiss with Escape
    const termPt = await cdp.evalExpr(`(() => {
      const term = document.querySelector('.expansion-term[data-has-def]');
      term.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = term.getClientRects()[0];
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(termPt.x, termPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 120))`);
    const defTipState = await cdp.evalExpr(`({
      open: document.getElementById('uiTooltip').classList.contains('open'),
      txt: document.getElementById('uiTooltip').textContent,
    })`);
    assertOk(defTipState.open && defTipState.txt.includes('high-density GPU'), 'expansion definition tooltip failed to open on click');
    await saveShot(cdp, outDir, 'archive_1280x900_expansion_tip');
    await cdp.pressKey('Escape');
    await cdp.evalExpr(`window.scrollTo(0, 0)`);

    const themeRect = await cdp.evalExpr(`(() => { const r = document.getElementById('themeBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp.realClick(themeRect.x, themeRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 260))`);
    await cdp.hoverAt(0, 0);
    await saveShot(cdp, outDir, 'archive_1280x900_light');
    await cdp.realClick(themeRect.x, themeRect.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 260))`);

    // Check @media print hides topbar & tooltip
    await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
    const printCheck = await cdp.evalExpr(`({
      topbar: getComputedStyle(document.querySelector('.topbar')).display,
      tip: getComputedStyle(document.getElementById('uiTooltip')).display,
    })`);
    await cdp.evalExpr(`document.querySelector('.lmdx-timeline').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await saveShot(cdp, outDir, 'archive_1280x900_rich_print');
    await cdp.evalExpr(`window.scrollTo(0, 0)`);
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
    assertOk(printCheck.topbar === 'none' && printCheck.tip === 'none', '@media print did not hide archive chrome');

    await setViewport(cdp, 390, 844, true);
    const archMobOverflow = await cdp.evalExpr(`document.documentElement.scrollWidth - window.innerWidth`);
    assertOk(archMobOverflow <= 0, `archive mobile overflow ${archMobOverflow}px`);
    await saveShot(cdp, outDir, 'archive_390x844_dark');
    await cdp.evalExpr(`document.querySelector('.lmdx-elicitations').scrollIntoView({ block: 'center', behavior: 'instant' })`);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 100))`);
    await saveShot(cdp, outDir, 'archive_390x844_rich_dark');

    // --- 5B. F-02 Real CleanRoom Share SANDBOX_CSP Opaque-Origin Route (/archive-sandboxed.html) ---
    await setViewport(cdp, 1280, 900, false);
    const sbExcStart = runtimeExceptions.length;
    const sbErrStart = pageErrors.length;
    await navigate(cdp, `${baseUrl}/archive-sandboxed.html`);
    const sbOrigin = await cdp.evalExpr(`window.origin`);
    assertOk(sbOrigin === 'null', `F-02 expected opaque window.origin === 'null' under SANDBOX_CSP, got ${sbOrigin}`);

    // Theme toggle, keyword filter, collapse/thinking toggles under opaque null origin
    const sbThemePt = await cdp.evalExpr(`(() => { const r = document.getElementById('themeBtn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    await cdp.realClick(sbThemePt.x, sbThemePt.y);
    const sbThemeAfter1 = await cdp.evalExpr(`document.documentElement.getAttribute('data-theme')`);
    assertOk(sbThemeAfter1 === 'light', `F-02 sandboxed theme toggle failed: ${sbThemeAfter1}`);
    await cdp.realClick(sbThemePt.x, sbThemePt.y);

    const sbControlsRes = await cdp.evalExpr(`(() => {
      const s = document.getElementById('searchInput');
      s.value = 'Volozh';
      s.dispatchEvent(new Event('input', { bubbles: true }));
      const statusWhileFiltered = document.getElementById('filterStatus').textContent;
      document.getElementById('clearFilterBtn').click();
      document.getElementById('toggleCardsBtn').click();
      const cardsCollapsed = document.querySelectorAll('details.turn[open]').length;
      document.getElementById('toggleThoughtsBtn').click();
      const thoughtsOpened = document.querySelectorAll('details.thinking-panel[open]').length;
      document.getElementById('toggleThoughtsBtn').click();
      return { statusWhileFiltered, cardsCollapsed, thoughtsOpened };
    })()`);
    assertOk(
      sbControlsRes.statusWhileFiltered.startsWith('1 of ') && sbControlsRes.cardsCollapsed === 0 && sbControlsRes.thoughtsOpened > 0,
      `F-02 sandboxed filter/collapse/thinking controls failed: ${JSON.stringify(sbControlsRes)}`
    );

    // Code copy & elicitation copy under opaque null origin (execCommand('copy') fallback)
    const sbCopyCodePt = await cdp.evalExpr(`(() => {
      const btn = document.querySelector('[data-copy-code]');
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(sbCopyCodePt.x, sbCopyCodePt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 80))`);
    const sbCodeBtnTxt = await cdp.evalExpr(`document.querySelector('[data-copy-code]').textContent`);
    assertOk(sbCodeBtnTxt === 'Copied', `F-02 sandboxed code copy fallback failed: ${sbCodeBtnTxt}`);

    const sbElicitPt = await cdp.evalExpr(`(() => {
      const btn = document.querySelector('[data-copy-prompt]');
      btn.scrollIntoView({ block: 'center', behavior: 'instant' });
      const r = btn.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(sbElicitPt.x, sbElicitPt.y);
    await cdp.evalExpr(`new Promise(r => setTimeout(r, 80))`);
    const sbElicitTxt = await cdp.evalExpr(`document.querySelector('[data-copy-prompt] .lmdx-elicitation-arrow')?.textContent || ''`);
    assertOk(sbElicitTxt.includes('Copied prompt'), `F-02 sandboxed elicitation copy fallback failed: ${sbElicitTxt}`);

    // Real pointer click on #printBtn with ZERO window.print monkey-patching -> #printNotice reveals within <= 360ms
    await cdp.evalExpr(`window.scrollTo(0, 0)`);
    const sbPrintPt = await cdp.evalExpr(`(() => {
      const r = document.getElementById('printBtn').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(sbPrintPt.x, sbPrintPt.y);
    let sbNoticeVisible = false;
    const sbPrintStart = Date.now();
    while (Date.now() - sbPrintStart <= 360) {
      sbNoticeVisible = await cdp.evalExpr(`!document.getElementById('printNotice').hidden`);
      if (sbNoticeVisible) break;
      await new Promise(r => setTimeout(r, 30));
    }
    assertOk(sbNoticeVisible, 'F-02 real SANDBOX_CSP #printBtn click did not reveal #printNotice within <= 360ms');
    await cdp.pressKey('Escape');
    const sbNoticeDismissed = await cdp.evalExpr(`document.getElementById('printNotice').hidden`);
    assertOk(sbNoticeDismissed, 'F-02 Escape did not dismiss #printNotice on /archive-sandboxed.html');
    assertOk(
      runtimeExceptions.length === sbExcStart && !pageErrors.slice(sbErrStart).some(e => /SecurityError|Uncaught/i.test(e)),
      `F-02 /archive-sandboxed.html threw SecurityError or runtime exception: ${pageErrors.slice(sbErrStart).join(' ; ')}`
    );

    // --- 6. Golden-DOM Angular/Closure Fixture Replay under Trusted Types CSP (/app/golden-dom) ---
    await setViewport(cdp, 1280, 900, false);
    const goldenExcStart = runtimeExceptions.length;
    await navigate(cdp, `${baseUrl}/app/golden-dom`);
    const goldenToolbarOk = await cdp.evalExpr(`Boolean(document.getElementById('vm-gemini-full-export-bar')?.shadowRoot?.querySelector('.bar'))`);
    assertOk(goldenToolbarOk, 'Golden-DOM fixture failed to mount toolbar under Trusted Types CSP');

    // Configure share endpoint and open Share Preview to run full live session extractor + Trusted-Types modal mount
    const goldenSetPt = await cdp.evalExpr(`(() => {
      const r = document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('button[aria-label="Open export settings"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(goldenSetPt.x, goldenSetPt.y);
    await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-full-export-bar').shadowRoot;
      const urlInp = sr.getElementById('vm-share-endpoint');
      const tokInp = sr.getElementById('vm-share-token');
      urlInp.value = 'https://share.example.com';
      urlInp.dispatchEvent(new Event('input', { bubbles: true }));
      tokInp.value = 'golden-tok';
      tokInp.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    await cdp.pressKey('Escape');

    const goldenSharePt = await cdp.evalExpr(`(() => {
      const r = document.getElementById('vm-gemini-full-export-bar').shadowRoot.querySelector('button[aria-label="Upload HTML and copy share link"]').getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(goldenSharePt.x, goldenSharePt.y);

    let goldenModalOpen = false;
    for (let i = 0; i < 60; i++) {
      goldenModalOpen = await cdp.evalExpr(`Boolean(document.getElementById('vm-gemini-share-preview-host')?.shadowRoot?.querySelector('.spm-dialog'))`);
      if (goldenModalOpen) break;
      await new Promise(r => setTimeout(r, 100));
    }
    assertOk(goldenModalOpen, 'Golden-DOM Share Preview modal failed to open under Trusted Types CSP');

    const goldenModalAudit = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const stripBtn = Array.from(sr.querySelectorAll('.spm-controls-row button')).find(b => b.textContent.startsWith('Strip Tool Approvals'));
      const bodyButtons = Array.from(sr.querySelectorAll('.spm-card-body button')).map(b => b.textContent.trim());
      return {
        cards: sr.querySelectorAll('.spm-card').length,
        stripBtnText: stripBtn ? stripBtn.textContent : '',
        expansions: sr.querySelectorAll('.expansion-term[data-has-def]').length,
        timelineItems: sr.querySelectorAll('.lmdx-timeline-item').length,
        sourceChips: sr.querySelectorAll('.source-chip').length,
        elicitations: sr.querySelectorAll('.lmdx-elicitation-card[data-copy-prompt]').length,
        leakedApprovalBtns: bodyButtons.filter(t => /allow once|allow for this chat|don't allow/i.test(t)),
      };
    })()`);
    assertOk(goldenModalAudit.cards === 6, `Golden-DOM expected 6 turns, got ${goldenModalAudit.cards}`);
    assertOk(goldenModalAudit.stripBtnText === 'Strip Tool Approvals (2)', `Golden-DOM expected Strip Tool Approvals (2), got "${goldenModalAudit.stripBtnText}"`);
    assertOk(goldenModalAudit.expansions >= 1, `Golden-DOM expected >= 1 inline expansion with definition, got ${goldenModalAudit.expansions}`);
    assertOk(goldenModalAudit.timelineItems === 2, `Golden-DOM expected 2 timeline items, got ${goldenModalAudit.timelineItems}`);
    assertOk(goldenModalAudit.sourceChips === 2, `Golden-DOM expected 2 source chips (0 elicitations demoted), got ${goldenModalAudit.sourceChips}`);
    assertOk(goldenModalAudit.elicitations === 3, `Golden-DOM expected 3 elicitation copy cards, got ${goldenModalAudit.elicitations}`);
    assertOk(goldenModalAudit.leakedApprovalBtns.length === 0, `Golden-DOM leaked tool-approval buttons: ${goldenModalAudit.leakedApprovalBtns.join(', ')}`);

    // Upload from Share Preview and verify exported HTML + embedded schemaVersion 1.5 telemetry
    const goldenUpPt = await cdp.evalExpr(`(() => {
      const sr = document.getElementById('vm-gemini-share-preview-host').shadowRoot;
      const r = Array.from(sr.querySelectorAll('.spm-footer button')).find(b => b.textContent.startsWith('Upload')).getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    await cdp.realClick(goldenUpPt.x, goldenUpPt.y);
    for (let i = 0; i < 30; i++) {
      const sent = await cdp.evalExpr(`window.__gmShareUploads.length === 1`);
      if (sent) break;
      await new Promise(r => setTimeout(r, 70));
    }
    const goldenExportCheck = await cdp.evalExpr(`(() => {
      const html = window.__gmShareUploads[0]?.data || '';
      const m = html.match(/<script type="application\\/json" id="gfse-session-telemetry">([\\s\\S]*?)<\\/script>/);
      const telemetry = m ? JSON.parse(m[1].replace(/<\\\\\\//g, '</').replace(/<\\\\!--/g, '<!--')) : null;
      return {
        hasAllowOnce: /allow once/i.test(html),
        hasDontAllow: /don(?:'|&#39;)t allow/i.test(html),
        elicitationCards: (html.match(/class="lmdx-elicitation-card"/g) || []).length,
        sourceChips: (html.match(/class="source-chip"/g) || []).length,
        timelineItems: (html.match(/class="lmdx-timeline-item"/g) || []).length,
        telemetry: telemetry ? {
          routeKind: telemetry.routeKind,
          surfaceMode: telemetry.surfaceMode,
          modelLabel: telemetry.modelLabel,
          totalTurns: telemetry.stats?.totalTurns,
          sparkTurn: telemetry.turns?.[3] ? {
            thoughtsStepCount: telemetry.turns[3].thoughtsStepCount,
            toolStepCount: telemetry.turns[3].toolStepCount,
            thoughtStepCount: telemetry.turns[3].thoughtStepCount,
            estimatedToolRounds: telemetry.turns[3].estimatedToolRounds,
            elicitations: telemetry.turns[3].elicitationLabels?.length || 0,
          } : null,
          stdThoughtTurnSteps: telemetry.turns?.[5]?.thoughtsStepCount || 0,
        } : null,
      };
    })()`);
    assertOk(
      !goldenExportCheck.hasAllowOnce &&
      !goldenExportCheck.hasDontAllow &&
      goldenExportCheck.elicitationCards === 3 &&
      goldenExportCheck.sourceChips === 2 &&
      goldenExportCheck.timelineItems === 2 &&
      goldenExportCheck.telemetry?.surfaceMode === 'task' &&
      goldenExportCheck.telemetry?.modelLabel === 'Gemini Pro' &&
      goldenExportCheck.telemetry?.totalTurns === 6 &&
      goldenExportCheck.telemetry?.sparkTurn?.thoughtsStepCount === 4 &&
      goldenExportCheck.telemetry?.sparkTurn?.toolStepCount === 2 &&
      goldenExportCheck.telemetry?.sparkTurn?.thoughtStepCount === 1 &&
      goldenExportCheck.telemetry?.sparkTurn?.estimatedToolRounds === 1 &&
      goldenExportCheck.telemetry?.sparkTurn?.elicitations === 3 &&
      goldenExportCheck.telemetry?.stdThoughtTurnSteps === 1,
      `Golden-DOM exported HTML/telemetry mismatch: ${JSON.stringify(goldenExportCheck)}`
    );
    await cdp.pressKey('Escape');
    assertOk(runtimeExceptions.length === goldenExcStart, `Golden-DOM replay threw uncaught exceptions: ${runtimeExceptions.slice(goldenExcStart).join(' ; ')}`);
    assertOk(runtimeExceptions.length === 0, `Uncaught runtime exceptions during UI gate audit: ${runtimeExceptions.join(' ; ')}`);

    console.log(
      `[UI GATES PASS] Gates 1-6 verified across 1280x900 + 390x844 | ` +
      `toolbar(${toolbarDesk.btnCount} btns, 0 title=, coarse=${toolbarMob.coarse}, F-01=ok) | ` +
      `mv3(mounted=true, invalidPill=ok, popup=ok, perm=granted) | archive(105 turns, 0 overflow, sandboxCsp=null-origin-ok) | goldenDom(6t, spark=4, elicit=3)`
    );
  } finally {
    if (cdp) cdp.close();
    if (proc) { try { proc.kill(); } catch { /* ignore */ } }
    server.close();
    fs.rmSync(tempDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

let outDir = '';
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out-dir' && args[i + 1]) outDir = path.resolve(args[++i]);
}
runAudit(outDir).catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
