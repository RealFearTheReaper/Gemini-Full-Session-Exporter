#!/usr/bin/env node
/**
 * Zero-dependency Unmodified Chrome MV3 Unpacked Extension E2E Verifier
 *
 * Loads the exact built `dist/chrome-mv3` unpacked extension in `--headless=new`
 * against an ephemeral `os.tmpdir()` profile (zero cookies, zero disk mutations,
 * zero external network traffic via `--host-resolver-rules` + CDP `Fetch.enable`)
 * and verifies:
 *   1. Real Chrome MV3 `content_scripts` auto-injection on `https://gemini.google.com/app/*`
 *      under `Content-Security-Policy: require-trusted-types-for 'script'` (0 `<script>` tags).
 *   2. Real `popup.html` + `popup.js` `GFSE_PING` live turn & compact char counts.
 *   3. Real `chrome.storage.local` + `chrome.storage.onChanged` Privacy Scrub sync
 *      between `popup.html`, `service-worker.js`, and the Gemini content-script toolbar.
 *   4. Real `service-worker.js` `GFSE_POST_SHARE_PAYLOAD` dynamic origin permission
 *      enforcement (`needsPermission: true` before grant -> `ok: true` + allowlisted headers after grant).
 *   5. Real `chrome.commands` (`toggle-toolbar`) dispatch from `service-worker.js` to the active tab.
 *
 * Supports Chrome 137-159+ (`--remote-debugging-pipe` + `Extensions.loadUnpacked`)
 * and Playwright Chromium / unbranded Chromium / Edge (`--load-extension`).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const REPO_DIR = path.resolve(path.dirname(__filename), '..');
const MV3_DIR = path.join(REPO_DIR, 'dist', 'chrome-mv3');
const MANIFEST_PATH = path.join(MV3_DIR, 'manifest.json');

const HOST_RESOLVER_RULES = [
  'MAP gemini.google.com 127.0.0.1',
  'MAP share.example.com 127.0.0.1',
  'MAP share.ggpht.com 127.0.0.1',
  'MAP lh3.googleusercontent.com 127.0.0.1',
].join(', ');

function sha256File(filePath) {
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex');
}

function assertE2E(cond, msg) {
  if (!cond) throw new Error(`[MV3 E2E FAIL] ${msg}`);
}

function findPlaywrightChromiumBins() {
  const roots = [];
  if (process.platform === 'win32' && process.env.LOCALAPPDATA) {
    roots.push(path.join(process.env.LOCALAPPDATA, 'ms-playwright'));
  } else if (process.platform === 'darwin' && process.env.HOME) {
    roots.push(path.join(process.env.HOME, 'Library', 'Caches', 'ms-playwright'));
  } else if (process.env.HOME) {
    roots.push(path.join(process.env.HOME, '.cache', 'ms-playwright'));
  }

  const found = [];
  for (const root of roots) {
    if (!fs.existsSync(root)) continue;
    const entries = fs.readdirSync(root)
      .filter(n => /^chromium-\d+/i.test(n))
      .sort()
      .reverse();
    for (const dirName of entries) {
      const subCandidates = process.platform === 'win32'
        ? [
            path.join(root, dirName, 'chrome-win', 'chrome.exe'),
            path.join(root, dirName, 'chrome-win64', 'chrome.exe'),
          ]
        : process.platform === 'darwin'
          ? [path.join(root, dirName, 'chrome-mac', 'Chromium.app', 'Contents', 'MacOS', 'Chromium')]
          : [path.join(root, dirName, 'chrome-linux', 'chrome')];
      for (const bin of subCandidates) {
        if (fs.existsSync(bin)) found.push({ bin, preferFlag: true });
      }
    }
  }
  return found;
}

function discoverBrowserCandidates() {
  const candidates = [];
  const seen = new Set();
  const add = (bin, preferFlag) => {
    if (!bin || !fs.existsSync(bin)) return;
    const key = process.platform === 'win32' ? bin.toLowerCase() : bin;
    if (seen.has(key)) return;
    seen.add(key);
    candidates.push({ bin, preferFlag });
  };

  if (process.env.CHROME_EXTENSION_TEST_BIN) {
    add(process.env.CHROME_EXTENSION_TEST_BIN, /playwright|chromium|msedge/i.test(process.env.CHROME_EXTENSION_TEST_BIN));
  }
  for (const pw of findPlaywrightChromiumBins()) {
    add(pw.bin, pw.preferFlag);
  }
  if (process.env.CHROME_BIN) {
    add(process.env.CHROME_BIN, /playwright|chromium|msedge/i.test(process.env.CHROME_BIN));
  }

  if (process.platform === 'win32') {
    const pf = process.env.PROGRAMFILES || 'C:/Program Files';
    const pfx86 = process.env['PROGRAMFILES(X86)'] || 'C:/Program Files (x86)';
    const localApp = process.env.LOCALAPPDATA || '';
    add(path.join(pf, 'Google/Chrome/Application/chrome.exe'), false);
    add(path.join(pfx86, 'Google/Chrome/Application/chrome.exe'), false);
    if (localApp) add(path.join(localApp, 'Google/Chrome/Application/chrome.exe'), false);
    add(path.join(pfx86, 'Microsoft/Edge/Application/msedge.exe'), true);
    add(path.join(pf, 'Microsoft/Edge/Application/msedge.exe'), true);
  } else {
    const dirs = [...(process.env.PATH || '').split(path.delimiter), '/usr/bin', '/usr/local/bin'];
    for (const name of ['chromium', 'chromium-browser', 'google-chrome', 'microsoft-edge']) {
      for (const d of dirs) {
        if (d) add(path.join(d, name), name !== 'google-chrome');
      }
    }
  }
  return candidates;
}

class RootCdpBroker {
  constructor(writeFn) {
    this.writeFn = writeFn;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = [];
  }

  handleRawMessage(raw) {
    if (!raw || !raw.trim()) return;
    const msg = JSON.parse(raw);
    if (msg.id && this.pending.has(msg.id)) {
      const { resolve, reject } = this.pending.get(msg.id);
      this.pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.code}: ${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const fn of [...this.listeners]) fn(msg);
    }
  }

  onEvent(fn) {
    this.listeners.push(fn);
    return () => {
      this.listeners = this.listeners.filter(f => f !== fn);
    };
  }

  send(method, params = {}, sessionId = undefined) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      const payload = sessionId ? { id, method, params, sessionId } : { id, method, params };
      this.writeFn(JSON.stringify(payload));
    });
  }

  async evalInSession(sessionId, expression, { userGesture = false } = {}) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      awaitPromise: true,
      returnByValue: true,
      userGesture,
    }, sessionId);
    if (res.exceptionDetails) {
      throw new Error(`Runtime exception: ${res.exceptionDetails.text} ${res.exceptionDetails.exception?.description || ''}`);
    }
    return res.result?.value;
  }

  rejectAll(err) {
    for (const { reject } of this.pending.values()) reject(err);
    this.pending.clear();
  }
}

async function waitForServiceWorkerTarget(broker, expectedExtId = '', timeoutMs = 3000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const { targetInfos = [] } = await broker.send('Target.getTargets');
    const sw = targetInfos.find(t => {
      if (t.type !== 'service_worker') return false;
      if (typeof t.url !== 'string' || !t.url.endsWith('/service-worker.js')) return false;
      if (expectedExtId && !t.url.startsWith(`chrome-extension://${expectedExtId}/`)) return false;
      return true;
    });
    if (sw) {
      const m = sw.url.match(/^chrome-extension:\/\/([a-p]{32})\//);
      return { swTarget: sw, extId: expectedExtId || (m ? m[1] : '') };
    }
    await new Promise(r => setTimeout(r, 90));
  }
  return null;
}

async function tryLaunchViaPipeLoadUnpacked(bin, userDataDir) {
  const commonArgs = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    `--host-resolver-rules=${HOST_RESOLVER_RULES}`,
    '--window-size=1280,900',
    '--enable-unsafe-extension-debugging',
    '--remote-debugging-pipe',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const proc = spawn(bin, commonArgs, { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const pipeOut = proc.stdio[3];
  const pipeIn = proc.stdio[4];
  if (!pipeOut || !pipeIn) {
    try { proc.kill(); } catch { /* ignore */ }
    throw new Error('Debugging pipes stdio[3]/stdio[4] unavailable');
  }

  const broker = new RootCdpBroker(json => pipeOut.write(json + '\0'));
  let buf = '';
  pipeIn.on('data', chunk => {
    buf += chunk.toString('utf8');
    let idx;
    while ((idx = buf.indexOf('\0')) !== -1) {
      const raw = buf.slice(0, idx);
      buf = buf.slice(idx + 1);
      broker.handleRawMessage(raw);
    }
  });
  proc.once('exit', code => broker.rejectAll(new Error(`Browser exited prematurely (code ${code})`)));

  try {
    const loadRes = await Promise.race([
      broker.send('Extensions.loadUnpacked', { path: MV3_DIR }),
      new Promise((_, rej) => setTimeout(() => rej(new Error('Extensions.loadUnpacked timeout')), 3000)),
    ]);
    const extId = loadRes?.id || '';
    if (!extId) throw new Error('Extensions.loadUnpacked returned empty id');
    const found = await waitForServiceWorkerTarget(broker, extId, 3000);
    if (!found) throw new Error(`service-worker.js target did not start within 3s for ${extId}`);
    return {
      proc,
      broker,
      extId: found.extId,
      swTarget: found.swTarget,
      mode: 'pipe+Extensions.loadUnpacked',
      close: async () => {
        try { await broker.send('Browser.close'); } catch { /* ignore */ }
        try { proc.kill(); } catch { /* ignore */ }
      },
    };
  } catch (err) {
    try { proc.kill(); } catch { /* ignore */ }
    throw err;
  }
}

async function tryLaunchViaLoadExtensionFlag(bin, userDataDir) {
  const commonArgs = [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-background-networking',
    `--host-resolver-rules=${HOST_RESOLVER_RULES}`,
    '--window-size=1280,900',
    `--disable-extensions-except=${MV3_DIR}`,
    `--load-extension=${MV3_DIR}`,
    '--remote-debugging-port=0',
    ...(process.platform === 'linux' ? ['--no-sandbox', '--disable-dev-shm-usage'] : []),
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];
  const proc = spawn(bin, commonArgs, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderrText = '';
  proc.stderr.on('data', c => { stderrText += c.toString('utf8'); });
  const portFile = path.join(userDataDir, 'DevToolsActivePort');

  let wsBrowserUrl = '';
  for (let i = 0; i < 40; i++) {
    const m = stderrText.match(/(ws:\/\/127\.0\.0\.1:\d+\/devtools\/browser\/[^\s]+)/);
    if (m) { wsBrowserUrl = m[1]; break; }
    if (fs.existsSync(portFile)) {
      const lines = fs.readFileSync(portFile, 'utf8').split(/\r?\n/);
      if (/^\d+$/.test(lines[0] || '') && lines[1]) {
        wsBrowserUrl = `ws://127.0.0.1:${lines[0]}${lines[1]}`;
        break;
      }
    }
    await new Promise(r => setTimeout(r, 75));
  }
  if (!wsBrowserUrl) {
    try { proc.kill(); } catch { /* ignore */ }
    throw new Error('Timed out waiting for browser WebSocket URL');
  }

  const ws = new WebSocket(wsBrowserUrl);
  const broker = new RootCdpBroker(json => ws.send(json));
  try {
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', e => reject(e?.error || new Error('WS error')), { once: true });
    });
    ws.addEventListener('message', evt => broker.handleRawMessage(String(evt.data)));
    proc.once('exit', code => broker.rejectAll(new Error(`Browser exited prematurely (code ${code})`)));

    const found = await waitForServiceWorkerTarget(broker, '', 3000);
    if (!found || !found.extId) {
      throw new Error('--load-extension ignored or service-worker.js did not start within 3s');
    }
    return {
      proc,
      broker,
      extId: found.extId,
      swTarget: found.swTarget,
      mode: 'ws+--load-extension',
      close: async () => {
        try { await broker.send('Browser.close'); } catch { /* ignore */ }
        try { ws.close(); } catch { /* ignore */ }
        try { proc.kill(); } catch { /* ignore */ }
      },
    };
  } catch (err) {
    try { ws.close(); } catch { /* ignore */ }
    try { proc.kill(); } catch { /* ignore */ }
    throw err;
  }
}

async function launchWithTwoTierExtensionLoader(baseTempDir) {
  const candidates = discoverBrowserCandidates();
  const attempts = [];

  for (let idx = 0; idx < candidates.length; idx++) {
    const { bin, preferFlag } = candidates[idx];
    const strategies = preferFlag
      ? [
          ['flag', dir => tryLaunchViaLoadExtensionFlag(bin, dir)],
          ['pipe', dir => tryLaunchViaPipeLoadUnpacked(bin, dir)],
        ]
      : [
          ['pipe', dir => tryLaunchViaPipeLoadUnpacked(bin, dir)],
          ['flag', dir => tryLaunchViaLoadExtensionFlag(bin, dir)],
        ];

    for (const [tierName, fn] of strategies) {
      const attemptDir = path.join(baseTempDir, `profile-${idx}-${tierName}`);
      fs.mkdirSync(attemptDir, { recursive: true });
      try {
        const loaded = await fn(attemptDir);
        return { ...loaded, bin };
      } catch (err) {
        attempts.push(`${path.basename(bin)}[${tierName}]: ${err.message}`);
        await new Promise(r => setTimeout(r, 150));
      }
    }
  }

  const checkedList = candidates.length
    ? candidates.map(c => c.bin).join(', ')
    : '(no Chrome/Chromium/Edge binaries found)';
  throw new Error(
    `[FAIL] No installed browser binary permitted headless unpacked MV3 extension loading.\n` +
    `Checked binaries: ${checkedList}\n` +
    `Diagnostics:\n- ${attempts.join('\n- ')}`
  );
}

function buildTrustedTypesGeminiFixtureHtml() {
  const filler = 'Clean character accounting verifies live turn metrics without inline scripts. '.repeat(6);
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>MV3 E2E Conversation - Google Gemini</title>
</head>
<body>
  <main id="chat">
    <user-query><div class="query-text"><p>Turn 1: Audit MV3 extension isolation and Trusted Types safety.</p></div></user-query>
    <model-response><message-content><div class="markdown"><p>${filler}</p></div></message-content></model-response>
    <user-query><div class="query-text"><p>Turn 2: Confirm popup GFSE_PING and chrome.storage.onChanged sync.</p></div></user-query>
    <model-response><message-content><div class="markdown"><p>${filler}</p></div></message-content></model-response>
    <user-query><div class="query-text"><p>Turn 3: Confirm dynamic host permission gating on share uploads.</p></div></user-query>
    <model-response><message-content><div class="markdown"><p>${filler}</p></div></message-content></model-response>
  </main>
  <rich-textarea><div class="ql-editor" contenteditable="true" role="textbox" aria-label="Enter a prompt"></div></rich-textarea>
</body>
</html>`;
}

async function runMv3E2E() {
  assertE2E(fs.existsSync(MANIFEST_PATH), 'dist/chrome-mv3/manifest.json missing; run node tools/build.mjs first.');
  const manifestShaBefore = sha256File(MANIFEST_PATH);
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gfse-mv3-e2e-'));
  let session = null;

  try {
    session = await launchWithTwoTierExtensionLoader(tempRoot);
    const { broker, extId, swTarget, mode, bin } = session;

    const geminiHtml = buildTrustedTypesGeminiFixtureHtml();
    const tinyPngBuf = fs.readFileSync(path.join(MV3_DIR, 'icons', 'icon-16.png'));
    const capturedSharePosts = [];

    broker.onEvent(async msg => {
      if (msg.method !== 'Fetch.requestPaused') return;
      const { requestId, request } = msg.params;
      const sid = msg.sessionId;
      try {
        if (request.url.startsWith('https://gemini.google.com/')) {
          await broker.send('Fetch.fulfillRequest', {
            requestId,
            responseCode: 200,
            responseHeaders: [
              { name: 'Content-Type', value: 'text/html; charset=utf-8' },
              { name: 'Content-Security-Policy', value: "require-trusted-types-for 'script'" },
            ],
            body: Buffer.from(geminiHtml, 'utf8').toString('base64'),
          }, sid);
        } else if (
          request.url.startsWith('https://share.ggpht.com/api/share') ||
          request.url.startsWith('https://share.example.com/api/share')
        ) {
          capturedSharePosts.push({
            url: request.url,
            method: request.method,
            headers: request.headers || {},
            postData: request.postData || '',
          });
          const hostOrigin = new URL(request.url).origin;
          await broker.send('Fetch.fulfillRequest', {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }],
            body: Buffer.from(JSON.stringify({ url: `${hostOrigin}/s/mv3e2e01` }), 'utf8').toString('base64'),
          }, sid);
        } else if (request.url.startsWith('https://lh3.googleusercontent.com/')) {
          await broker.send('Fetch.fulfillRequest', {
            requestId,
            responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'image/png' }],
            body: tinyPngBuf.toString('base64'),
          }, sid);
        } else {
          await broker.send('Fetch.continueRequest', { requestId }, sid);
        }
      } catch {
        // Target closed during teardown
      }
    });

    const interceptPatterns = [
      { urlPattern: 'https://gemini.google.com/*' },
      { urlPattern: 'https://share.example.com/*' },
      { urlPattern: 'https://share.ggpht.com/*' },
      { urlPattern: 'https://lh3.googleusercontent.com/*' },
    ];
    await broker.send('Fetch.enable', { patterns: interceptPatterns });

    // Attach to real service-worker.js target
    const { sessionId: swSid } = await broker.send('Target.attachToTarget', {
      targetId: swTarget.targetId,
      flatten: true,
    });
    await broker.send('Runtime.enable', {}, swSid);
    await broker.send('Fetch.enable', { patterns: interceptPatterns }, swSid);

    // Attach to active browser tab and navigate to intercepted https://gemini.google.com/app/e2e-session-01
    const { targetInfos } = await broker.send('Target.getTargets');
    const pageTarget = targetInfos.find(t => t.type === 'page' && !t.url.startsWith('chrome-extension://'));
    assertE2E(Boolean(pageTarget), 'No initial page target available');

    const { sessionId: pageSid } = await broker.send('Target.attachToTarget', {
      targetId: pageTarget.targetId,
      flatten: true,
    });
    await broker.send('Page.enable', {}, pageSid);
    await broker.send('Runtime.enable', {}, pageSid);

    const pageExceptions = [];
    broker.onEvent(msg => {
      if (msg.sessionId === pageSid && msg.method === 'Runtime.exceptionThrown') {
        pageExceptions.push(msg.params?.exceptionDetails?.text || 'exception');
      }
    });

    await broker.send('Page.navigate', { url: 'https://gemini.google.com/app/e2e-session-01' }, pageSid);

    // 1. Assert dist/chrome-mv3/content.js auto-mounts Shadow DOM under Trusted Types CSP with 0 <script> tags
    let mountCheck = null;
    const mountDeadline = Date.now() + 5000;
    while (Date.now() < mountDeadline) {
      mountCheck = await broker.evalInSession(pageSid, `(() => {
        const host = document.getElementById('vm-gemini-full-export-bar');
        const sr = host?.shadowRoot;
        const bar = sr?.querySelector('.bar');
        if (!bar) return null;
        return {
          scriptTagCount: document.querySelectorAll('script').length,
          origin: window.location.origin,
          handoffPill: sr.querySelector('.btn-handoff')?.textContent || '',
          handoffTip: sr.querySelector('.btn-handoff')?.getAttribute('data-tip') || '',
          cleanPressed: sr.querySelector('.btn-safe')?.getAttribute('aria-pressed') || '',
        };
      })()`);
      if (mountCheck) break;
      await new Promise(r => setTimeout(r, 90));
    }
    assertE2E(Boolean(mountCheck), 'dist/chrome-mv3/content.js did not auto-mount #vm-gemini-full-export-bar on https://gemini.google.com/app/*');
    assertE2E(mountCheck.scriptTagCount === 0, `Expected 0 <script> tags in host HTML, got ${mountCheck.scriptTagCount}`);
    assertE2E(mountCheck.origin === 'https://gemini.google.com', `Unexpected host origin: ${mountCheck.origin}`);
    assertE2E(mountCheck.handoffPill.includes('3t') && /~\d+(\.\d+)?k/.test(mountCheck.handoffPill), `Expected live 3t + ~k chars on handoff pill, got "${mountCheck.handoffPill}"`);
    assertE2E(pageExceptions.length === 0, `Trusted-Types page threw uncaught exceptions: ${pageExceptions.join(' ; ')}`);

    // 2. Open real extension popup.html in background tab so Gemini tab remains active in currentWindow
    const { targetId: popupTid } = await broker.send('Target.createTarget', {
      url: `chrome-extension://${extId}/popup.html`,
      background: true,
    });
    const { sessionId: popSid } = await broker.send('Target.attachToTarget', {
      targetId: popupTid,
      flatten: true,
    });
    await broker.send('Page.enable', {}, popSid);
    await broker.send('Runtime.enable', {}, popSid);

    let popupPing = null;
    const pingDeadline = Date.now() + 4000;
    while (Date.now() < pingDeadline) {
      popupPing = await broker.evalInSession(popSid, `(() => {
        const pill = document.getElementById('tabStatePill');
        if (!pill || pill.textContent === 'Checking…' || pill.dataset.state === 'inactive') return null;
        return {
          text: pill.textContent,
          tip: pill.getAttribute('data-tip') || '',
          exportDisabled: document.getElementById('btnExportHtml')?.disabled,
        };
      })()`);
      if (popupPing) break;
      await new Promise(r => setTimeout(r, 90));
    }
    assertE2E(
      popupPing && popupPing.text === 'Ready · 3t' && popupPing.tip.includes('3 turns') && /~\d+(\.\d+)?k chars/.test(popupPing.tip) && !popupPing.exportDisabled,
      `Popup GFSE_PING failed to display live turn & compact character counts: ${JSON.stringify(popupPing)}`
    );

    // 3. Toggle Privacy Scrub (Clean) in popup.html -> persists in chrome.storage.local & updates content-script via chrome.storage.onChanged
    await broker.evalInSession(popSid, `document.getElementById('btnToggleClean').click()`);
    let cleanSyncedTrue = false;
    for (let i = 0; i < 25; i++) {
      cleanSyncedTrue = await broker.evalInSession(
        pageSid,
        `document.getElementById('vm-gemini-full-export-bar')?.shadowRoot?.querySelector('.btn-safe')?.getAttribute('aria-pressed') === 'true'`
      );
      if (cleanSyncedTrue) break;
      await new Promise(r => setTimeout(r, 70));
    }
    const storedAfterClick = await broker.evalInSession(
      swSid,
      `chrome.storage.local.get('vm_gemini_full_export_prefs_v1')`
    );
    const parsedStored = JSON.parse(storedAfterClick?.vm_gemini_full_export_prefs_v1 || '{}');
    assertE2E(parsedStored.privacyScrub === true, `chrome.storage.local did not persist privacyScrub=true: ${JSON.stringify(storedAfterClick)}`);
    assertE2E(cleanSyncedTrue, 'Content-script .btn-safe did not update to aria-pressed="true" after popup Clean toggle');

    // Also verify pure chrome.storage.onChanged propagation directly from service-worker storage write (no tabs.sendMessage)
    await broker.evalInSession(
      swSid,
      `chrome.storage.local.set({ vm_gemini_full_export_prefs_v1: JSON.stringify({ privacyScrub: false }) })`
    );
    let cleanSyncedFalse = false;
    for (let i = 0; i < 25; i++) {
      cleanSyncedFalse = await broker.evalInSession(
        pageSid,
        `document.getElementById('vm-gemini-full-export-bar')?.shadowRoot?.querySelector('.btn-safe')?.getAttribute('aria-pressed') === 'false'`
      );
      if (cleanSyncedFalse) break;
      await new Promise(r => setTimeout(r, 70));
    }
    assertE2E(cleanSyncedFalse, 'chrome.storage.onChanged did not propagate privacyScrub=false to content-script toolbar');

    // Re-enable Clean via popup click so final state matches aria-pressed="true"
    await broker.evalInSession(popSid, `document.getElementById('btnToggleClean').click()`);
    let cleanReEnabled = false;
    for (let i = 0; i < 25; i++) {
      cleanReEnabled = await broker.evalInSession(
        pageSid,
        `document.getElementById('vm-gemini-full-export-bar')?.shadowRoot?.querySelector('.btn-safe')?.getAttribute('aria-pressed') === 'true'`
      );
      if (cleanReEnabled) break;
      await new Promise(r => setTimeout(r, 70));
    }
    assertE2E(cleanReEnabled, 'Content-script .btn-safe did not re-enable aria-pressed="true"');

    // 4. Verify GFSE_POST_SHARE_PAYLOAD returns needsPermission: true before grant, and succeeds after origin grant
    const { targetId: extUiTid } = await broker.send('Target.createTarget', {
      url: 'chrome://extensions',
      background: true,
    });
    const { sessionId: extUiSid } = await broker.send('Target.attachToTarget', {
      targetId: extUiTid,
      flatten: true,
    });
    await broker.send('Page.enable', {}, extUiSid);
    await broker.send('Runtime.enable', {}, extUiSid);
    for (let i = 0; i < 25; i++) {
      const hasDevPriv = await broker.evalInSession(extUiSid, `Boolean(globalThis.chrome?.developerPrivate)`);
      if (hasDevPriv) break;
      await new Promise(r => setTimeout(r, 80));
    }

    // Withhold *.ggpht.com initially while keeping gemini.google.com and *.googleusercontent.com active
    await broker.evalInSession(extUiSid, `(async () => {
      await chrome.developerPrivate.updateExtensionConfiguration({ extensionId: '${extId}', hostAccess: 'ON_SPECIFIC_SITES' });
      await chrome.developerPrivate.addHostPermission('${extId}', 'https://gemini.google.com/*');
      await chrome.developerPrivate.addHostPermission('${extId}', 'https://*.googleusercontent.com/*');
    })()`);

    const ungrantedOptional = await broker.evalInSession(popSid, `chrome.runtime.sendMessage({
      type: 'GFSE_POST_SHARE_PAYLOAD',
      url: 'https://share.example.com/api/share?ttl_days=7',
      originPattern: 'https://share.example.com/*',
      headers: { Authorization: 'Bearer tok-opt' },
      htmlContent: '<!DOCTYPE html><html><body>Denied</body></html>',
    })`);
    assertE2E(
      ungrantedOptional && ungrantedOptional.ok === false && ungrantedOptional.needsPermission === true,
      `Expected needsPermission=true on ungranted optional origin, got ${JSON.stringify(ungrantedOptional)}`
    );

    const ungrantedShare = await broker.evalInSession(popSid, `chrome.runtime.sendMessage({
      type: 'GFSE_POST_SHARE_PAYLOAD',
      url: 'https://share.ggpht.com/api/share?ttl_days=7',
      originPattern: 'https://share.ggpht.com/*',
      headers: { Authorization: 'Bearer tok-e2e', 'X-License-Key': 'CLNRM-E2E' },
      htmlContent: '<!DOCTYPE html><html><body>MV3 Share Payload</body></html>',
    })`);
    assertE2E(
      ungrantedShare && ungrantedShare.ok === false && ungrantedShare.needsPermission === true,
      `Expected needsPermission=true before granting test share origin, got ${JSON.stringify(ungrantedShare)}`
    );
    assertE2E(capturedSharePosts.length === 0, 'service-worker fetched share endpoint before permission was granted');

    // Grant test share origin and verify service-worker fetch succeeds
    await broker.evalInSession(extUiSid, `chrome.developerPrivate.addHostPermission('${extId}', 'https://share.ggpht.com/*')`);
    const grantedCheck = await broker.evalInSession(popSid, `chrome.runtime.sendMessage({
      type: 'GFSE_CHECK_ENDPOINT_ORIGIN',
      originPattern: 'https://share.ggpht.com/*',
    })`);
    assertE2E(grantedCheck?.ok === true && grantedCheck?.granted === true, `Origin check after grant failed: ${JSON.stringify(grantedCheck)}`);

    const grantedShare = await broker.evalInSession(popSid, `chrome.runtime.sendMessage({
      type: 'GFSE_POST_SHARE_PAYLOAD',
      url: 'https://share.ggpht.com/api/share?ttl_days=7',
      originPattern: 'https://share.ggpht.com/*',
      headers: { Authorization: 'Bearer tok-e2e', 'X-License-Key': 'CLNRM-E2E', 'X-Unapproved': 'strip-me' },
      htmlContent: '<!DOCTYPE html><html><body>MV3 Share Payload</body></html>',
    })`);
    assertE2E(
      grantedShare && grantedShare.ok === true && grantedShare.data?.url === 'https://share.ggpht.com/s/mv3e2e01',
      `Expected share POST to succeed after origin grant, got ${JSON.stringify(grantedShare)}`
    );
    assertE2E(capturedSharePosts.length === 1, `Expected 1 captured SW share POST, got ${capturedSharePosts.length}`);
    const cap = capturedSharePosts[0];
    const hdrLower = Object.fromEntries(Object.entries(cap.headers).map(([k, v]) => [k.toLowerCase(), v]));
    assertE2E(
      cap.method === 'POST' &&
      hdrLower.authorization === 'Bearer tok-e2e' &&
      hdrLower['x-license-key'] === 'CLNRM-E2E' &&
      hdrLower['x-unapproved'] === undefined &&
      cap.postData.includes('MV3 Share Payload'),
      `Captured SW share POST mismatch: ${JSON.stringify(cap)}`
    );

    // Verify background CORS image fetch returns base64 data URI for allowlisted Google image host
    const imgFetchRes = await broker.evalInSession(popSid, `chrome.runtime.sendMessage({
      type: 'GFSE_FETCH_IMAGE_DATA_URL',
      url: 'https://lh3.googleusercontent.com/mv3-e2e-pic.png',
    })`);
    assertE2E(
      imgFetchRes?.ok === true && typeof imgFetchRes.dataUrl === 'string' && imgFetchRes.dataUrl.startsWith('data:image/png;base64,'),
      `Background image fetch failed: ${JSON.stringify(imgFetchRes)}`
    );

    // 5. Verify chrome.commands routing (toggle-toolbar) dispatches GFSE_COMMAND to active Gemini tab
    await broker.evalInSession(swSid, `chrome.commands.onCommand.dispatch('toggle-toolbar')`);
    let hiddenDisplay = '';
    for (let i = 0; i < 25; i++) {
      hiddenDisplay = await broker.evalInSession(
        pageSid,
        `getComputedStyle(document.getElementById('vm-gemini-full-export-bar')).display`
      );
      if (hiddenDisplay === 'none') break;
      await new Promise(r => setTimeout(r, 70));
    }
    assertE2E(hiddenDisplay === 'none', `chrome.commands toggle-toolbar did not hide toolbar (display=${hiddenDisplay})`);

    await broker.evalInSession(swSid, `chrome.commands.onCommand.dispatch('toggle-toolbar')`);
    let shownDisplay = 'none';
    for (let i = 0; i < 25; i++) {
      shownDisplay = await broker.evalInSession(
        pageSid,
        `getComputedStyle(document.getElementById('vm-gemini-full-export-bar')).display`
      );
      if (shownDisplay !== 'none') break;
      await new Promise(r => setTimeout(r, 70));
    }
    assertE2E(shownDisplay !== 'none', `chrome.commands toggle-toolbar did not restore toolbar (display=${shownDisplay})`);

    const manifestShaAfter = sha256File(MANIFEST_PATH);
    assertE2E(manifestShaBefore === manifestShaAfter, 'dist/chrome-mv3/manifest.json was modified during E2E test');

    console.log(
      `[MV3 E2E PASS] Unmodified dist/chrome-mv3 verified (${path.basename(bin)}, ${mode}) | ` +
      `extId=${extId} | autoMount=TrustedTypes(0-script) | ping="Ready · 3t" | storageSync=ok | sharePermGate=ok | commands=ok`
    );
  } finally {
    if (session) await session.close();
    await new Promise(r => setTimeout(r, 250));
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

runMv3E2E().catch(err => {
  console.error(err.message || err);
  process.exit(1);
});
