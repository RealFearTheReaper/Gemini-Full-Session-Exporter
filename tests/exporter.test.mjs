import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { assembleAll, readVersions } from '../tools/build.mjs';
import { readZipEntries } from '../tools/zip-writer.mjs';
import { scrubGeminiDomFixture, NEUTRAL_1X1_SVG_DATA_URI, findColdStartHygieneViolations } from '../tools/scrub-dom-fixture.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_DIR = path.resolve(path.dirname(__filename), '..');

function loadCoreHarness() {
  const coreFiles = [
    'src/platform/adapter-userscript.js',
    'src/core/00-constants-and-prefs.js',
    'src/core/01-dom-utils.js',
    'src/core/02-privacy-scrubber.js',
    'src/core/03-history-and-thoughts.js',
    'src/core/04-image-pipeline.js',
    'src/core/04b-rich-components.js',
    'src/core/05-html-serializer.js',
    'src/core/06-session-extractor.js',
    'src/core/07-archive-styles.js',
    'src/core/08-archive-script.js',
    'src/core/09-archive-html.js',
    'src/core/10-pdf-generator.js',
    'src/core/10a-share-preview-styles.js',
    'src/core/10b-share-preview-modal.js',
    'src/core/11-export-and-share.js',
    'src/core/11b-handoff-engine.js',
  ];
  const src = coreFiles.map(rel => fs.readFileSync(path.join(REPO_DIR, rel), 'utf8')).join('\n');
  const wrapped = `(() => { 'use strict';\n${src}\nreturn { EXPORTER_VERSION, SCHEMA_VERSION, STORAGE_ACTIVE_VERSION_KEY, HANDOFF_SPARK_STEP_WARN_THRESHOLD, compareSemver, syncActiveVersionStamp, isToolApprovalLabel, findToolApprovalTurnIndices, extractCleanUiText, formatCompactChars, normalizeConversationRouteKey, measureLiveSessionState, resetLiveSessionLedger, expandAllThoughts, restoreCollapsedThoughts, parseGeminiRouteMetadata, detectGeminiSurfaceMode, detectGeminiModelLabel, computeThoughtStepRollup, computeTurnAuditMetrics, extractSessionData, serializeNodeToHtml, buildScrubRules, scrubText, scrubHtmlTextOnly, applyPrivacyScrub, normalizeShareTtl, normalizeEndpointUrl, toOriginPattern, buildShareRequestConfig, resolveNewChatUrl, extractHandoffBlockFromText, buildSessionTelemetryPayload, serializeTelemetryScriptTag, findTurnPairIndices, buildCuratedShareSnapshot, mountSafeHtmlFragment, buildStandaloneHtml, buildPrintablePdfHtml, buildFilenameStem, DEFAULT_PREFS };\n})()`;
  const memStore = new Map();
  let mockDocRoot = null;
  const mockDocument = {
    title: 'Test Session - Google Gemini',
    querySelectorAll(sel) {
      return mockDocRoot ? mockDocRoot.querySelectorAll(sel) : [];
    },
    querySelector(sel) {
      return mockDocRoot ? mockDocRoot.querySelector(sel) : null;
    },
    contains(el) {
      return mockDocRoot ? mockDocRoot.contains(el) : false;
    },
  };
  const context = {
    URL,
    Date,
    RegExp,
    Math,
    JSON,
    Number,
    String,
    Boolean,
    Array,
    Set,
    Map,
    WeakMap,
    Error,
    Promise,
    TextEncoder,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    console,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    window: { location: { origin: 'https://gemini.google.com', pathname: '/u/2/app', href: 'https://gemini.google.com/u/2/app' } },
    document: mockDocument,
    localStorage: {
      getItem: k => memStore.has(k) ? memStore.get(k) : null,
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: k => memStore.delete(k),
    },
  };
  const api = vm.runInNewContext(wrapped, context, { filename: 'gfse-core-harness.js' });
  api._ctx = context;
  api._setDocRoot = root => { mockDocRoot = root; };
  return api;
}

function readPngDimensions(buf) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.ok(buf.subarray(0, 8).equals(sig), 'Invalid PNG signature');
  const ihdrType = buf.subarray(12, 16).toString('ascii');
  assert.equal(ihdrType, 'IHDR', 'Expected IHDR chunk first');
  return {
    width: buf.readUInt32BE(16),
    height: buf.readUInt32BE(20),
    bitDepth: buf[24],
    colorType: buf[25],
  };
}

test('scrubText redacts secrets, PII, paths, IPs, and custom terms', () => {
  const h = loadCoreHarness();
  const fakeGh = 'gh' + 'p_' + 'x9K2mP7qR4tW8nB3vC6zL1jH';
  const fakeG = 'AI' + 'za' + 'SyDummyKey1234567890abcdefghijKLMN';
  const fakeOai = 's' + 'k-' + 'projDummyToken9876543210abcdefgh';
  const fakeAws = 'AK' + 'IA' + '1234567890ABCDEF';
  const fakeJwt = 'eyJ' + 'abcdefghijk.lmnopqrstuv.wxyz0123456789';
  const sample = [
    'Auth: Bearer abc.def-123_456',
    `JWT: ${fakeJwt}`,
    `GH: ${fakeGh}`,
    `Google: ${fakeG}`,
    `OpenAI: ${fakeOai}`,
    `AWS: ${fakeAws}`,
    'Mail: sample.user@example.org',
    'Win: C:\\Users\\ExamplePerson\\Documents\\note.txt',
    'Unix: /home/exampleuser/repo and /Users/otherperson/file',
    'Phone: (555) 234-5678',
    'IP: 203.0.113.42',
    'Custom: ProjectZephyr secret item',
  ].join('\n');

  const rules = h.buildScrubRules('ProjectZephyr, OtherTerm');
  const counter = { redactions: 0 };
  const scrubbed = h.scrubText(sample, rules, counter);

  assert.ok(counter.redactions >= 12, `expected >= 12 redactions, got ${counter.redactions}`);
  assert.ok(!scrubbed.includes(fakeGh));
  assert.ok(!scrubbed.includes(fakeG));
  assert.ok(!scrubbed.includes(fakeOai));
  assert.ok(!scrubbed.includes(fakeAws));
  assert.ok(!scrubbed.includes(fakeJwt));
  assert.ok(!scrubbed.includes('sample.user@example.org'));
  assert.ok(!scrubbed.includes('ExamplePerson'));
  assert.ok(!scrubbed.includes('exampleuser'));
  assert.ok(!scrubbed.includes('otherperson'));
  assert.ok(!scrubbed.includes('(555) 234-5678'));
  assert.ok(!scrubbed.includes('203.0.113.42'));
  assert.ok(!scrubbed.includes('ProjectZephyr'));
  assert.ok(scrubbed.includes('C:\\Users\\[USER]\\Documents\\note.txt'));
  assert.ok(scrubbed.includes('/home/[USER]/repo'));
  assert.ok(scrubbed.includes('/Users/[USER]/file'));
});

test('scrubHtmlTextOnly preserves base64 image data URIs and tag attributes', () => {
  const h = loadCoreHarness();
  const rules = h.buildScrubRules('AcmeCorp');
  const counter = { redactions: 0 };
  const fakeDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk';
  const html = `<figure><img src="${fakeDataUrl}" alt="AcmeCorp logo"><p>Contact dev@example.org at AcmeCorp.</p></figure>`;
  const out = h.scrubHtmlTextOnly(html, rules, counter);
  assert.ok(out.includes(fakeDataUrl), 'base64 URI must remain untouched');
  assert.ok(out.includes('[REDACTED_EMAIL]'));
  assert.ok(out.includes('at [REDACTED].'));
});

test('applyPrivacyScrub strips thinking panels and timestamps when enabled', () => {
  const h = loadCoreHarness();
  const session = {
    schemaVersion: '1.4',
    title: 'Debug chat for dev@example.org',
    sourceUrl: 'https://gemini.google.com/u/1/app/abc123',
    exportedAt: '2026-12-19T12:34:56.789Z',
    privacyScrubbed: false,
    stats: { totalTurns: 1, userTurns: 0, modelTurns: 1, thinkingPanels: 1, embeddedImages: 0, attachedFiles: 0 },
    turns: [{
      role: 'model',
      html: '<p>Hello dev@example.org</p>',
      plainText: 'Hello dev@example.org',
      thoughtsHtml: '<p>Internal thought</p>',
      thoughtsText: 'Internal thought',
      thoughtsTitle: 'Thinking',
      thoughtsStepCount: 3,
      files: [{ name: 'C:\\Users\\Alice\\report.txt', meta: 'TXT' }],
      images: [{ dataUrl: 'data:image/png;base64,AA==', alt: 'shot for dev@example.org', embedded: true }],
    }],
  };
  const { session: out, redactionCount } = h.applyPrivacyScrub(session, {
    ...h.DEFAULT_PREFS,
    privacyScrub: true,
    scrubThinking: true,
    scrubTimestamps: true,
  });
  assert.equal(out.privacyScrubbed, true);
  assert.equal(out.sourceUrl, '[REDACTED_URL]');
  assert.equal(out.exportedAt, '2026-12-19');
  assert.equal(out.stats.thinkingPanels, 0);
  assert.equal(out.turns[0].thoughtsHtml, '');
  assert.equal(out.turns[0].thoughtsStepCount, 0);
  assert.ok(out.turns[0].files[0].name.includes('[USER]'));
  assert.ok(redactionCount >= 4);
});

test('extractHandoffBlockFromText and resolveNewChatUrl preserve /u/<N>/ routing', () => {
  const h = loadCoreHarness();
  const validBlock = '[CLEAN-ROOM HANDOFF]\nObjective: Continue refactor.\nNext: Run unit tests and check diff.';
  assert.equal(h.extractHandoffBlockFromText(validBlock), validBlock);
  assert.equal(h.extractHandoffBlockFromText('[CLEAN-ROOM HANDOFF] too short'), '');
  assert.equal(h.extractHandoffBlockFromText('Regular code block content that is fairly long'), '');

  assert.equal(h.resolveNewChatUrl('/app', 'https://gemini.google.com'), 'https://gemini.google.com/app?vm_handoff=1');
  assert.equal(h.resolveNewChatUrl('/u/0/app/xyz', 'https://gemini.google.com'), 'https://gemini.google.com/u/0/app?vm_handoff=1');
  assert.equal(h.resolveNewChatUrl('/u/3/gem/abc', 'https://gemini.google.com'), 'https://gemini.google.com/u/3/app?vm_handoff=1');
  assert.equal(h.resolveNewChatUrl('/u/2/share/deadbeef', 'https://gemini.google.com'), 'https://gemini.google.com/u/2/app?vm_handoff=1');
});

test('buildShareRequestConfig formats URL, ttl_days, Bearer, and X-License-Key headers', () => {
  const h = loadCoreHarness();
  assert.equal(h.normalizeShareTtl(0), 0);
  assert.equal(h.normalizeShareTtl(1), 1);
  assert.equal(h.normalizeShareTtl(7), 7);
  assert.equal(h.normalizeShareTtl(30), 30);
  assert.equal(h.normalizeShareTtl(99), 7);

  const reqBoth = h.buildShareRequestConfig('https://share.example.com///', 'tok123', 'lic_abc', 30);
  assert.equal(reqBoth.url, 'https://share.example.com/api/share?ttl_days=30');
  assert.equal(reqBoth.originPattern, 'https://share.example.com/*');
  assert.equal(reqBoth.headers.Authorization, 'Bearer tok123');
  assert.equal(reqBoth.headers['X-License-Key'], 'lic_abc');
  assert.equal(reqBoth.headers['Content-Type'], 'text/html; charset=utf-8');

  const reqLicOnly = h.buildShareRequestConfig('https://share.example.com/api/share', '', 'lic_only', 0);
  assert.equal(reqLicOnly.url, 'https://share.example.com/api/share?ttl_days=0');
  assert.equal(reqLicOnly.headers.Authorization, undefined);
  assert.equal(reqLicOnly.headers['X-License-Key'], 'lic_only');

  assert.equal(h.toOriginPattern('http://insecure.example.com'), null);
});

test('buildStandaloneHtml and buildPrintablePdfHtml produce valid markup with zero native title=', () => {
  const h = loadCoreHarness();
  const session = {
    schemaVersion: '1.4',
    title: 'Sample Archive',
    sourceUrl: 'https://gemini.google.com/app',
    exportedAt: '2026-12-19T10:00:00.000Z',
    privacyScrubbed: false,
    stats: { totalTurns: 2, userTurns: 1, modelTurns: 1, thinkingPanels: 1, embeddedImages: 0, attachedFiles: 0 },
    turns: [
      { role: 'user', html: '<p>Hi</p>', plainText: 'Hi', images: [], files: [], thoughtsHtml: '', thoughtsText: '', thoughtsTitle: '', thoughtsStepCount: 0 },
      { role: 'model', html: '<p>Hello</p>', plainText: 'Hello', images: [], files: [], thoughtsHtml: '<p>Step 1</p>', thoughtsText: 'Step 1', thoughtsTitle: 'Steps', thoughtsStepCount: 1 },
    ],
  };
  const html = h.buildStandaloneHtml(session, h.DEFAULT_PREFS);
  assert.ok(html.includes('data-theme="dark"'));
  assert.ok(!/\stitle="/i.test(html), 'standalone HTML must contain 0 native title= attributes');
  assert.ok(html.includes('@media print'));
  assert.ok(html.includes('<details class="thinking-panel">'), 'thinking panels must default to collapsed');
  assert.ok(!html.includes('<details class="thinking-panel" open>'), 'thinking panels must not have open attribute by default');
  assert.ok(html.includes('>Expand Thinking</button>'), 'toggleThoughtsBtn initial label must be Expand Thinking');
  assert.ok(html.includes('id="printNotice"') && html.includes('Ctrl+P'), 'standalone HTML must include sandbox print fallback notice');

  const darkPdf = h.buildPrintablePdfHtml(session, 'sample', { ...h.DEFAULT_PREFS, pdfTheme: 'dark' });
  const lightPdf = h.buildPrintablePdfHtml(session, 'sample', { ...h.DEFAULT_PREFS, pdfTheme: 'light' });
  assert.ok(darkPdf.includes('data-pdf-theme="dark"'));
  assert.ok(lightPdf.includes('data-pdf-theme="light"'));
});

test('MV3 manifest enforces minimal permissions, valid PNG icons, CSP-clean popup, and valid ZIP', () => {
  const { version, manifest } = readVersions();
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions, ['storage']);
  for (const forbidden of ['tabs', 'activeTab', 'scripting', 'webRequest', 'webRequestBlocking', '<all_urls>']) {
    assert.ok(!manifest.permissions.includes(forbidden), `forbidden permission: ${forbidden}`);
    assert.ok(!manifest.host_permissions.includes(forbidden), `forbidden host_permission: ${forbidden}`);
  }
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*']);
  assert.deepEqual(manifest.content_scripts[0].matches, ['https://gemini.google.com/*']);
  const userscriptHeader = fs.readFileSync(path.join(REPO_DIR, 'src', 'meta', 'userscript.header.js'), 'utf8');
  const matchLines = [...userscriptHeader.matchAll(/^\/\/\s*@match\s+(\S+)\s*$/gm)].map(m => m[1]);
  assert.deepEqual(matchLines, ['https://gemini.google.com/*']);

  const mv3Dir = path.join(REPO_DIR, 'dist', 'chrome-mv3');
  for (const size of ['16', '32', '48', '128']) {
    const iconRel = manifest.icons[size];
    assert.ok(iconRel, `missing icons[${size}]`);
    assert.equal(manifest.action.default_icon[size], iconRel);
    const pngBuf = fs.readFileSync(path.join(mv3Dir, iconRel));
    const dims = readPngDimensions(pngBuf);
    assert.equal(dims.width, Number(size));
    assert.equal(dims.height, Number(size));
  }

  const popupHtml = fs.readFileSync(path.join(mv3Dir, 'popup.html'), 'utf8');
  const scriptTags = [...popupHtml.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.equal(scriptTags.length, 1, 'popup.html must load exactly one external script');
  assert.ok(/\bsrc="popup\.js"/.test(scriptTags[0][1]), 'popup.html script must reference popup.js');
  assert.equal(scriptTags[0][2].trim(), '', 'popup.html must contain zero inline script code');
  assert.ok(!/\son[a-z]+=/i.test(popupHtml), 'popup.html must contain zero inline event handlers');
  assert.ok(!/\stitle="/i.test(popupHtml), 'popup.html must contain zero native title= attributes');

  const zipPath = path.join(REPO_DIR, 'dist', `cleanroom-session-exporter-mv3-v${version}.zip`);
  const entries = readZipEntries(fs.readFileSync(zipPath));
  const names = entries.map(e => e.name);
  for (const req of ['manifest.json', 'content.js', 'service-worker.js', 'popup.html', 'popup.js', 'icons/icon-16.png', 'icons/icon-32.png', 'icons/icon-48.png', 'icons/icon-128.png']) {
    assert.ok(names.includes(req), `ZIP missing ${req}`);
  }
  assert.ok(!names.some(n => /CHROMEWEBSTORE|PRIVACY|\.git|node_modules/i.test(n)), 'ZIP must only contain extension runtime files');
});

test('version parity across header, manifest, popup, CWS generator, CHANGELOG, and README', () => {
  const { version } = readVersions();
  const popupHtml = fs.readFileSync(path.join(REPO_DIR, 'src', 'mv3-popup.html'), 'utf8');
  const cwsGen = fs.readFileSync(path.join(REPO_DIR, 'tools', 'generate-cws-assets.mjs'), 'utf8');
  const changelog = fs.readFileSync(path.join(REPO_DIR, 'CHANGELOG.md'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_DIR, 'README.md'), 'utf8');
  assert.ok(popupHtml.includes(`v${version}`), `popup.html missing v${version}`);
  assert.ok(cwsGen.includes('readVersions()') && !/·\s*v\d+\.\d+\.\d+/.test(cwsGen), 'generate-cws-assets.mjs must interpolate readVersions() dynamically');
  assert.ok(changelog.includes(`## [v${version}]`), `CHANGELOG.md missing ## [v${version}]`);
  assert.ok(readme.includes(`v${version}`), `README.md missing v${version}`);
});

test('dual build is byte-for-byte deterministic', () => {
  const a = assembleAll();
  const b = assembleAll();
  assert.ok(a.userscriptBuf.equals(b.userscriptBuf), 'userscript build not deterministic');
  assert.ok(a.zipBuf.equals(b.zipBuf), 'MV3 ZIP build not deterministic');
  for (const key of Object.keys(a.mv3Files)) {
    assert.ok(a.mv3Files[key].equals(b.mv3Files[key]), `MV3 file ${key} not deterministic`);
  }
});

test('both platform adapters isolate share credentials away from page localStorage', async () => {
  for (const adapterRel of ['src/platform/adapter-userscript.js', 'src/platform/adapter-mv3-content.js']) {
    const lsMap = new Map();
    const gmMap = new Map();
    const chromeMap = new Map();
    const src = fs.readFileSync(path.join(REPO_DIR, adapterRel), 'utf8') +
      '\n' + fs.readFileSync(path.join(REPO_DIR, 'src/core/00-constants-and-prefs.js'), 'utf8');
    const api = vm.runInNewContext(
      `(() => { 'use strict';\n${src}\nreturn { PlatformAdapter, saveShareConfig, loadShareConfig, savePrefs };\n})()`,
      {
        URL, Date, Math, JSON, Number, String, Boolean, Array, Set, Map, Error, Promise,
        encodeURIComponent, setTimeout, clearTimeout, console,
        localStorage: {
          getItem: k => lsMap.has(k) ? lsMap.get(k) : null,
          setItem: (k, v) => lsMap.set(k, String(v)),
          removeItem: k => lsMap.delete(k),
        },
        GM_getValue: (k, d) => gmMap.has(k) ? gmMap.get(k) : d,
        GM_setValue: (k, v) => gmMap.set(k, v),
        GM_deleteValue: k => gmMap.delete(k),
        chrome: {
          runtime: { id: 'test-ext', sendMessage: async () => ({ ok: true }), onMessage: { addListener() {} } },
          storage: {
            local: {
              get: async k => ({ [k]: chromeMap.get(k) }),
              set: async o => Object.entries(o).forEach(([k, v]) => chromeMap.set(k, v)),
              remove: async k => chromeMap.delete(k),
            },
            onChanged: { addListener() {}, removeListener() {} },
          },
        },
      }
    );
    api.saveShareConfig('https://share.example.com', 'secret-tok', 30, 'secret-lic');
    api.savePrefs({ privacyScrub: true });
    for (const shareKey of ['vm_gemini_share_endpoint_v1', 'vm_gemini_share_token_v1', 'vm_gemini_share_license_v1', 'vm_gemini_share_ttl_v1']) {
      assert.equal(lsMap.has(shareKey), false, `${adapterRel} leaked ${shareKey} into localStorage`);
    }
    assert.equal(lsMap.has('vm_gemini_full_export_prefs_v1'), true, `${adapterRel} should persist non-sensitive prefs`);
    assert.equal(await api.PlatformAdapter.getPref('vm_gemini_share_token_v1', ''), 'secret-tok');
    assert.equal(await api.PlatformAdapter.getPref('vm_gemini_share_license_v1', ''), 'secret-lic');
  }
});

test('MV3 service worker enforces fail-closed sender.id, origin gating, base64 fetch, and safe share URL', async () => {
  const swSrc = fs.readFileSync(path.join(REPO_DIR, 'src/platform/mv3-service-worker.js'), 'utf8');
  let onMsgListener = null;
  const grantedOrigins = new Set();
  let lastFetch = null;
  let nextFetchResp = null;

  vm.runInNewContext(swSrc, {
    URL, AbortController, Uint8Array, ArrayBuffer, Buffer, btoa, setTimeout, clearTimeout, console,
    fetch: async (url, opts) => {
      lastFetch = { url, opts };
      return nextFetchResp;
    },
    chrome: {
      runtime: {
        id: 'ext-123',
        onMessage: { addListener: fn => { onMsgListener = fn; } },
      },
      commands: { onCommand: { addListener() {} } },
      tabs: { query: async () => [], sendMessage: async () => ({}) },
      permissions: {
        contains: async ({ origins }) => origins.every(o => grantedOrigins.has(o)),
        request: async ({ origins }) => { origins.forEach(o => grantedOrigins.add(o)); return true; },
      },
    },
  }, { filename: 'mv3-service-worker.js' });

  assert.equal(typeof onMsgListener, 'function');
  const send = (msg, sender = { id: 'ext-123' }) => new Promise(resolve => {
    let settled = false;
    const ret = onMsgListener(msg, sender, resp => { settled = true; resolve({ ret, resp }); });
    if (ret !== true && !settled) resolve({ ret, resp: undefined });
  });

  // Fail-closed sender check
  const missingSender = await send({ type: 'GFSE_CHECK_ENDPOINT_ORIGIN', originPattern: 'https://share.example.com/*' }, {});
  assert.equal(missingSender.ret, undefined);
  assert.equal(missingSender.resp, undefined);
  const wrongSender = await send({ type: 'GFSE_CHECK_ENDPOINT_ORIGIN', originPattern: 'https://share.example.com/*' }, { id: 'evil' });
  assert.equal(wrongSender.resp, undefined);

  // Blocked non-allowlisted image host before permission
  const imgDenied = await send({ type: 'GFSE_FETCH_IMAGE_DATA_URL', url: 'https://untrusted.example.com/pic.png' });
  assert.equal(imgDenied.resp.ok, false);

  // Allowed Google image host returns base64 data URL
  const pngBytes = new Uint8Array([137, 80, 78, 71]);
  nextFetchResp = {
    ok: true,
    status: 200,
    headers: { get: () => 'image/png' },
    arrayBuffer: async () => pngBytes.buffer,
  };
  const imgOk = await send({ type: 'GFSE_FETCH_IMAGE_DATA_URL', url: 'https://lh3.googleusercontent.com/abc' });
  assert.equal(imgOk.resp.ok, true);
  assert.equal(imgOk.resp.dataUrl, `data:image/png;base64,${Buffer.from(pngBytes).toString('base64')}`);

  // Share blocked without origin permission
  const shareDenied = await send({
    type: 'GFSE_POST_SHARE_PAYLOAD',
    url: 'https://share.example.com/api/share?ttl_days=7',
    originPattern: 'https://share.example.com/*',
    headers: { Authorization: 'Bearer tok', 'X-Extra-Header': 'drop-me' },
    htmlContent: '<html></html>',
  });
  assert.equal(shareDenied.resp.ok, false);
  assert.equal(shareDenied.resp.needsPermission, true);

  // Grant permission synchronously, then reject javascript: URL response
  const grantRes = await send({ type: 'GFSE_REQUEST_ENDPOINT_ORIGIN', originPattern: 'https://share.example.com/*' });
  assert.equal(grantRes.resp.granted, true);
  nextFetchResp = { ok: true, status: 200, text: async () => JSON.stringify({ url: 'javascript:alert(1)' }) };
  const badUrlRes = await send({
    type: 'GFSE_POST_SHARE_PAYLOAD',
    url: 'https://share.example.com/api/share?ttl_days=7',
    originPattern: 'https://share.example.com/*',
    headers: { Authorization: 'Bearer tok', 'X-License-Key': 'lic', 'X-Extra-Header': 'drop-me' },
    htmlContent: '<html></html>',
  });
  assert.equal(badUrlRes.resp.ok, false);
  assert.equal(lastFetch.opts.headers['X-Extra-Header'], undefined);
  assert.equal(lastFetch.opts.headers['X-License-Key'], 'lic');

  // Valid HTTPS URL succeeds
  nextFetchResp = { ok: true, status: 200, text: async () => JSON.stringify({ url: 'https://share.example.com/s/abc12345' }) };
  const okShare = await send({
    type: 'GFSE_POST_SHARE_PAYLOAD',
    url: 'https://share.example.com/api/share?ttl_days=7',
    originPattern: 'https://share.example.com/*',
    headers: { Authorization: 'Bearer tok' },
    htmlContent: '<html></html>',
  });
  assert.equal(okShare.resp.ok, true);
  assert.equal(okShare.resp.data.url, 'https://share.example.com/s/abc12345');
});

test('PDF @bottom-left escapes backslashes and quotes in session title', () => {
  const h = loadCoreHarness();
  const pdf = h.buildPrintablePdfHtml({
    title: 'Path C:\\foo "bar"',
    exportedAt: '2026-12-19T10:00:00.000Z',
    privacyScrubbed: false,
    stats: { userTurns: 0, modelTurns: 0, embeddedImages: 0 },
    turns: [],
  }, 'test', h.DEFAULT_PREFS);
  assert.ok(pdf.includes('content: "Path C:\\\\foo &quot;bar&quot;";') || pdf.includes('content: "Path C:\\\\foo \\"bar\\"";'));
});
function makeMockEl(tag, attrs = {}, children = []) {
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: attrs.id || '',
    className: attrs.class || '',
    attributes: { ...attrs },
    children: [],
    childNodes: [],
    parentElement: null,
    shadowRoot: null,
    naturalWidth: attrs.naturalWidth || 0,
    naturalHeight: attrs.naturalHeight || 0,
    checked: Boolean(attrs.checked),
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k) ? String(this.attributes[k]) : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); },
    contains(target) { let cur = target; while (cur) { if (cur === this) return true; cur = cur.parentElement; } return false; },
    classList: {
      contains(c) { return (el.className || '').split(/\s+/).includes(c); },
    },
    closest(sel) {
      const targets = sel.split(',').map(s => s.trim()).filter(Boolean);
      let cur = this;
      while (cur) {
        const ct = cur.tagName.toLowerCase();
        const cc = (cur.className || '');
        for (const t of targets) {
          const attrContains = t.match(/^\[([a-z0-9-]+)\*="([^"]+)"(?:\s+i)?\]$/i);
          if (attrContains) {
            const val = attrContains[1].toLowerCase() === 'class' ? cc : (cur.getAttribute(attrContains[1]) || '');
            if (val.toLowerCase().includes(attrContains[2].toLowerCase())) return cur;
            continue;
          }
          const tl = t.toLowerCase();
          if (tl.startsWith('.') && cc.toLowerCase().split(/\s+/).includes(tl.slice(1))) return cur;
          const attrEq = tl.match(/^\[([a-z0-9-]+)="([^"]+)"\]$/i);
          if (attrEq && cur.getAttribute(attrEq[1]) === attrEq[2]) return cur;
          const attrOnly = tl.match(/^\[([a-z0-9-]+)\]$/i);
          if (attrOnly && cur.hasAttribute(attrOnly[1])) return cur;
          if (tl === ct) return cur;
        }
        cur = cur.parentElement;
      }
      return null;
    },
    cloneNode(deep) {
      const clonedKids = deep ? this.childNodes.map(c => c.nodeType === 3 ? makeMockText(c.nodeValue) : c.cloneNode(true)) : [];
      return makeMockEl(tag, { ...this.attributes }, clonedKids);
    },
    remove() {
      if (!this.parentElement) return;
      this.parentElement.childNodes = this.parentElement.childNodes.filter(c => c !== this);
      this.parentElement.children = this.parentElement.children.filter(c => c !== this);
      this.parentElement = null;
    },
    querySelectorAll(sel) {
      const parts = sel.split(',').map(s => s.trim()).filter(Boolean);
      const out = [];
      const matchesOne = (node, s) => {
        const nt = node.tagName.toLowerCase();
        const nc = typeof node.className === 'string' ? node.className : '';
        if (s === '*') return true;
        if (s === 'a[href]') return nt === 'a' && Boolean(node.getAttribute('href'));
        if (s === '[role="button"]') return node.getAttribute('role') === 'button';
        if (s === '[role="tooltip"]') return node.getAttribute('role') === 'tooltip';
        const attrContains = s.match(/^\[([a-z0-9-]+)\*="([^"]+)"(?:\s+i)?\]$/i);
        if (attrContains) {
          const val = attrContains[1] === 'class' ? nc : (node.getAttribute(attrContains[1]) || '');
          return val.toLowerCase().includes(attrContains[2].toLowerCase());
        }
        if (s.includes(' ')) {
          const tokens = s.split(/\s+/);
          let cur = node;
          if (!matchesOne(cur, tokens[tokens.length - 1])) return false;
          for (let ti = tokens.length - 2; ti >= 0; ti--) {
            let p = cur.parentElement;
            let matched = null;
            while (p) { if (matchesOne(p, tokens[ti])) { matched = p; break; } p = p.parentElement; }
            if (!matched) return false;
            cur = matched;
          }
          return true;
        }
        const compound = s.match(/^([a-z0-9-]+)?((?:\.[a-z0-9-]+)+)?((?:\[[a-z0-9-]+(?:="[^"]*")?\])+)?$/i);
        if (compound && (compound[2] || compound[3])) {
          if (compound[1] && nt !== compound[1].toLowerCase()) return false;
          if (compound[2]) {
            const needCls = compound[2].split('.').filter(Boolean);
            const haveCls = nc.split(/\s+/);
            if (!needCls.every(c => haveCls.includes(c))) return false;
          }
          if (compound[3]) {
            const attrs = [...compound[3].matchAll(/\[([a-z0-9-]+)(?:="([^"]*)")?\]/gi)];
            for (const am of attrs) {
              if (am[2] !== undefined) {
                if (node.getAttribute(am[1]) !== am[2]) return false;
              } else if (!node.hasAttribute(am[1])) return false;
            }
          }
          return true;
        }
        if (s.startsWith('.')) return nc.split(/\s+/).includes(s.slice(1));
        return nt === s.toLowerCase();
      };
      const walk = n => {
        for (const ch of n.children) {
          if (parts.some(p => matchesOne(ch, p))) out.push(ch);
          walk(ch);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) {
      return this.querySelectorAll(sel)[0] || null;
    },
  };
  for (const ch of children) {
    const node = typeof ch === 'string' ? makeMockText(ch) : ch;
    if (node.nodeType === 1) {
      node.parentElement = el;
      el.children.push(node);
    }
    el.childNodes.push(node);
  }
  Object.defineProperty(el, 'textContent', {
    get() {
      return this.childNodes.map(c => c.nodeType === 3 ? c.nodeValue : c.textContent).join('');
    },
  });
  Object.defineProperty(el, 'innerText', {
    get() { return this.textContent; },
  });
  return el;
}

function makeMockText(val) {
  return { nodeType: 3, nodeValue: String(val) };
}

test('serializeNodeToHtml preserves inline <Expansion> buttons, definitions, source chips, and scrubs hidden defs', async () => {
  const h = loadCoreHarness();
  const expBtn = makeMockEl('button', { 'data-definition': 'Specialized cloud provider for dev@example.org GPU clusters.' }, [
    'neocloud',
    makeMockEl('span', { class: 'q-badge' }, ['?']),
    makeMockEl('mat-icon', {}, ['help_outline']),
  ]);
  const plainExpBtn = makeMockEl('button', {}, ['tensor core', makeMockEl('mat-icon', {}, ['help'])]);
  const srcChip = makeMockEl('source-footnote', {}, [
    makeMockEl('button', { 'aria-label': 'View sources' }, ['Wikipedia + 3', makeMockEl('mat-icon', {}, ['link'])]),
  ]);
  const iconOnlyFootnote = makeMockEl('source-footnote', {}, [makeMockEl('mat-icon', {}, ['link'])]);

  const para = makeMockEl('p', {}, [
    'Volozh pivoted Nebius into a fast-growing ',
    expBtn,
    ' with ',
    plainExpBtn,
    ', landing major AI deals.   ',
    srcChip,
    iconOnlyFootnote,
  ]);

  const ctx = { allowThoughts: false, inlineContext: false, expansionDefs: null, imgCache: new Map(), seenInlineImgs: new Set(), embeddedImageCount: 0 };
  const html = await h.serializeNodeToHtml(para, ctx);

  assert.ok(html.includes('fast-growing <span class="expansion-term" tabindex="0" data-has-def>neocloud<sup class="expansion-mark" aria-hidden="true">?</sup><span class="expansion-def" hidden>Specialized cloud provider for dev@example.org GPU clusters.</span></span>'), html);
  assert.ok(html.includes('with <span class="expansion-term">tensor core<sup class="expansion-mark" aria-hidden="true">?</sup></span>, landing'), html);
  assert.ok(!html.includes('help_outline'), 'Material icon ligature must be stripped');
  assert.ok(html.includes('major AI deals. <span class="source-chip" tabindex="0" data-tip="Inline citation group from Gemini chat (source URLs were inside a collapsed drawer)">Wikipedia + 3</span>'), html);

  const rules = h.buildScrubRules('');
  const scrubbed = h.scrubHtmlTextOnly(html, rules, { redactions: 0 });
  assert.ok(!scrubbed.includes('dev@example.org'), 'Privacy Scrub must redact PII inside hidden expansion-def');
  assert.ok(scrubbed.includes('[REDACTED_EMAIL]'));
});

test('serializeNodeToHtml preserves Timeline and Sequence tracks without concatenating titles and dates', async () => {
  const h = loadCoreHarness();
  const timeline = makeMockEl('div', { class: 'minified-wrapper' }, [
    makeMockEl('div', { class: 'row' }, [
      makeMockEl('div', { class: 'rail' }, [makeMockEl('span', { class: 'circle' }, [])]),
      makeMockEl('div', { class: 'body-col' }, [
        makeMockEl('div', {}, ['Yandex search engine developed']),
        makeMockEl('div', {}, ['1993–2000']),
        makeMockEl('p', {}, ['Volozh and Segalovich build a Russian-language search engine.']),
      ]),
    ]),
    makeMockEl('div', { class: 'row' }, [
      makeMockEl('div', { class: 'rail' }, [makeMockEl('span', { class: 'circle' }, [])]),
      makeMockEl('div', { class: 'body-col' }, [
        makeMockEl('div', {}, ['Death of Ilya Segalovich']),
        makeMockEl('div', {}, ['July 2013']),
        makeMockEl('p', {}, ['Segalovich dies at age 48 in London.']),
      ]),
    ]),
  ]);

  const ctx = { allowThoughts: false, inlineContext: false, expansionDefs: null, imgCache: new Map(), seenInlineImgs: new Set(), embeddedImageCount: 0 };
  const tHtml = await h.serializeNodeToHtml(timeline, ctx);
  assert.ok(tHtml.includes('class="lmdx-timeline"'), tHtml);
  assert.ok(tHtml.includes('<div class="lmdx-timeline-title">Yandex search engine developed</div>'), tHtml);
  assert.ok(tHtml.includes('<div class="lmdx-timeline-time">1993–2000</div>'), tHtml);
  assert.ok(!tHtml.includes('developed1993'), 'Timeline title and timestamp must never concatenate');

  const sequence = makeMockEl('div', { class: 'lmdx-sequence-host' }, [
    makeMockEl('div', {}, [
      makeMockEl('div', {}, ['1']),
      makeMockEl('div', {}, [
        makeMockEl('div', {}, ['Verify build outputs']),
        makeMockEl('div', {}, ['Requires Node.js 24']),
        makeMockEl('p', {}, ['Run build check before tagging.']),
      ]),
    ]),
    makeMockEl('div', {}, [
      makeMockEl('div', {}, ['2']),
      makeMockEl('div', {}, [
        makeMockEl('div', {}, ['Publish release']),
        makeMockEl('p', {}, ['Push tag and upload MV3 archive.']),
      ]),
    ]),
  ]);
  const sHtml = await h.serializeNodeToHtml(sequence, ctx);
  assert.ok(sHtml.includes('<ol class="lmdx-sequence">'), sHtml);
  assert.ok(sHtml.includes('<span class="lmdx-sequence-num">1</span>'), sHtml);
  assert.ok(sHtml.includes('<div class="lmdx-sequence-title">Verify build outputs</div>'), sHtml);
});

test('serializeNodeToHtml preserves inline image Source captions, strips false AI generated alt suffix, and renders Elicitations cards', async () => {
  const h = loadCoreHarness();
  const fakePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
  const imgCard = makeMockEl('div', { class: 'inline-image-container' }, [
    makeMockEl('button', {}, [
      makeMockEl('img', {
        src: fakePng,
        alt: 'Ilya Segalovich, Yandex co-founder and CTO, AI generated',
        naturalWidth: 387,
        naturalHeight: 258,
      }),
    ]),
    makeMockEl('div', { class: 'image-caption', 'aria-hidden': 'true' }, [
      'Ilya Segalovich, Yandex co-founder and CTO. Source: ',
      makeMockEl('a', { href: 'https://en.wikipedia.org/wiki/Ilya_Segalovich' }, ['Wikipedia']),
    ]),
  ]);

  const elicit = makeMockEl('div', { class: 'elicitations-block' }, [
    makeMockEl('div', {}, ['Want to dig deeper into any part of this story?']),
    makeMockEl('div', {}, [
      makeMockEl('button', {}, ['How the Yandex-Nebius split worked', makeMockEl('mat-icon', {}, ['subdirectory_arrow_right'])]),
      makeMockEl('button', {}, ['Nebius Microsoft and Meta AI deals', makeMockEl('mat-icon', {}, ['redo'])]),
      makeMockEl('button', {}, ['What happened to Russian Yandex']),
    ]),
  ]);

  const root = makeMockEl('message-content', {}, [imgCard, elicit]);
  const ctx = { allowThoughts: false, inlineContext: false, expansionDefs: null, imgCache: new Map(), seenInlineImgs: new Set(), embeddedImageCount: 0 };
  const out = await h.serializeNodeToHtml(root, ctx);

  assert.ok(out.includes('alt="Ilya Segalovich, Yandex co-founder and CTO"'), 'False ", AI generated" alt suffix must be stripped on sourced images');
  assert.ok(out.includes('<figcaption>Ilya Segalovich, Yandex co-founder and CTO. Source: <a href="https://en.wikipedia.org/wiki/Ilya_Segalovich" target="_blank" rel="noopener noreferrer">Wikipedia</a></figcaption>'), out);
  assert.ok(out.includes('<div class="lmdx-elicitations-heading">Want to dig deeper into any part of this story?</div>'), out);
  assert.ok(out.includes('How the Yandex-Nebius split worked'), out);
  assert.ok(!out.includes('subdirectory_arrow_right'), 'Icon ligatures must be stripped from elicitation cards');

  const pdf = h.buildPrintablePdfHtml({
    title: 'Rich Format Session',
    exportedAt: '2026-12-22T18:30:00.000Z',
    privacyScrubbed: false,
    stats: { userTurns: 1, modelTurns: 1, embeddedImages: 1 },
    turns: [{ role: 'model', html: out, plainText: 'Test', images: [], files: [], thoughtsHtml: '', thoughtsText: '' }],
  }, 'rich-test', h.DEFAULT_PREFS);
  assert.ok(pdf.includes('<div class="lmdx-elicitation-card">'), 'PDF view must convert interactive elicitation buttons into static print divs');
  assert.ok(!pdf.includes('data-copy-prompt'), 'PDF view must not leave interactive copy-prompt buttons');
  assert.ok(!pdf.includes('Copy prompt ↳'), 'PDF view must strip interactive Copy prompt badge text');
});

test('formatCompactChars formats exact counts, 1-decimal thousands, and integer thousands', () => {
  const h = loadCoreHarness();
  assert.equal(h.formatCompactChars(0), '0 chars');
  assert.equal(h.formatCompactChars(0, { short: true }), '');
  assert.equal(h.formatCompactChars(840), '840 chars');
  assert.equal(h.formatCompactChars(840, { short: true }), '840c');
  assert.equal(h.formatCompactChars(1000), '~1k chars');
  assert.equal(h.formatCompactChars(1041), '~1k chars');
  assert.equal(h.formatCompactChars(1041, { short: true }), '~1k');
  assert.equal(h.formatCompactChars(1160), '~1.2k chars');
  assert.equal(h.formatCompactChars(1800, { short: true }), '~1.8k');
  assert.equal(h.formatCompactChars(54300), '~54.3k chars');
  assert.equal(h.formatCompactChars(99949), '~99.9k chars');
  assert.equal(h.formatCompactChars(99950), '~100k chars');
  assert.equal(h.formatCompactChars(120000), '~120k chars');
  assert.equal(h.formatCompactChars(120000, { short: true }), '~120k');
});

test('extractCleanUiText with skipActionChrome strips CSS/script/action chrome while keeping prose and inline Expansion terms', () => {
  const h = loadCoreHarness();
  const node = makeMockEl('model-response', {}, [
    makeMockEl('style', {}, ['.card { color: red; } ' + 'x'.repeat(3000)]),
    makeMockEl('script', {}, ['window.__boot = {};']),
    makeMockEl('template', {}, ['hidden template text']),
    makeMockEl('span', { class: 'cdk-visually-hidden' }, ['Gemini said']),
    makeMockEl('span', { 'aria-hidden': 'true' }, ['ghost text']),
    makeMockEl('mat-icon', {}, ['thumb_up']),
    makeMockEl('span', { class: 'material-icons' }, ['content_copy']),
    makeMockEl('message-content', {}, [
      makeMockEl('p', {}, [
        'Use ',
        makeMockEl('button', { class: 'expansion-btn' }, ['neocloud']),
        ' GPUs.',
      ]),
      makeMockEl('div', { class: 'code-block-decoration' }, ['javascript Copy code']),
      makeMockEl('pre', {}, [makeMockEl('code', {}, ['const ok = true;'])]),
    ]),
    makeMockEl('div', { class: 'response-footer' }, ['Good response Bad response Share Copy']),
    makeMockEl('message-actions', {}, ['More options']),
  ]);

  const clean = h.extractCleanUiText(node, { skipActionChrome: true });
  assert.ok(clean.includes('Use neocloud GPUs.'), clean);
  assert.ok(clean.includes('const ok = true;'), clean);
  assert.ok(!clean.includes('color: red'), 'style CSS must be excluded');
  assert.ok(!clean.includes('window.__boot'), 'script text must be excluded');
  assert.ok(!clean.includes('hidden template'), 'template text must be excluded');
  assert.ok(!clean.includes('Gemini said'), 'cdk-visually-hidden must be excluded');
  assert.ok(!clean.includes('ghost text'), 'aria-hidden must be excluded');
  assert.ok(!clean.includes('thumb_up'), 'mat-icon ligature must be excluded');
  assert.ok(!clean.includes('content_copy'), 'material-icons ligature must be excluded');
  assert.ok(!clean.includes('Copy code'), 'code-block-decoration must be excluded');
  assert.ok(!clean.includes('Good response'), 'response-footer must be excluded');
  assert.ok(!clean.includes('More options'), 'message-actions must be excluded');
});

test('measureLiveSessionState retains virtualized turns, ignores hidden SPA views, promotes /app to /app/<id>, and resets on route switch', () => {
  const h = loadCoreHarness();
  h.resetLiveSessionLedger();
  h._ctx.window.location.pathname = '/u/0/app';

  const u1 = makeMockEl('user-query', {}, ['First prompt about architecture.']);
  const m1 = makeMockEl('model-response', {}, [
    makeMockEl('style', {}, ['body{display:block}'.repeat(100)]),
    makeMockEl('p', {}, ['First reply body.']),
  ]);
  const hiddenTurn = makeMockEl('div', { hidden: '' }, [
    makeMockEl('user-query', {}, ['Cached inactive view turn should not count.']),
  ]);
  h._setDocRoot(makeMockEl('main', {}, [hiddenTurn, u1, m1]));

  const s1 = h.measureLiveSessionState();
  assert.equal(s1.userTurns, 1);
  assert.equal(s1.modelTurns, 1);
  const expectedTurn1 = 'First prompt about architecture.'.length + 'First reply body.'.length;
  assert.equal(s1.charCount, expectedTurn1);

  // Promote /app -> /app/chat1 keeping Turn 1 mounted (no wipe)
  h._ctx.window.location.pathname = '/u/0/app/chat1';
  const u2 = makeMockEl('user-query', {}, ['Second question on state.']);
  const m2 = makeMockEl('model-response', {}, ['Second reply initial.']);
  h._setDocRoot(makeMockEl('main', {}, [u1, m1, u2, m2]));
  const s2 = h.measureLiveSessionState();
  assert.equal(s2.userTurns, 2);
  assert.equal(s2.modelTurns, 2);
  const expectedTurn2 = 'Second question on state.'.length + 'Second reply initial.'.length;
  assert.equal(s2.charCount, expectedTurn1 + expectedTurn2);

  // Virtualization drops u1 & m1 off top, keeps u2 & m2 anchored, appends u3 & m3
  const u3 = makeMockEl('user-query', {}, ['Third prompt.']);
  const m3 = makeMockEl('model-response', {}, ['Third reply streaming']);
  h._setDocRoot(makeMockEl('main', {}, [u2, m2, u3, m3]));
  const s3 = h.measureLiveSessionState();
  assert.equal(s3.userTurns, 3);
  assert.equal(s3.modelTurns, 3);
  const expectedTurn3 = 'Third prompt.'.length + 'Third reply streaming'.length;
  assert.equal(s3.charCount, expectedTurn1 + expectedTurn2 + expectedTurn3);

  // Stream extra text into m3 (same node reference, updated text)
  m3.childNodes[0].nodeValue = 'Third reply streaming much longer content now.';
  const s4 = h.measureLiveSessionState();
  assert.equal(s4.userTurns, 3);
  assert.equal(s4.modelTurns, 3);
  assert.equal(
    s4.charCount,
    expectedTurn1 + expectedTurn2 + 'Third prompt.'.length + 'Third reply streaming much longer content now.'.length
  );

  // Switch to a different conversation route -> resets cleanly
  h._ctx.window.location.pathname = '/u/0/app/chat2';
  const otherU = makeMockEl('user-query', {}, ['Brand new chat.']);
  h._setDocRoot(makeMockEl('main', {}, [otherU]));
  const s5 = h.measureLiveSessionState();
  assert.equal(s5.userTurns, 1);
  assert.equal(s5.modelTurns, 0);
  assert.equal(s5.charCount, 'Brand new chat.'.length);
});

test('src/core modules enforce <= 600 lines, LF endings, and version parity', () => {
  const { version } = readVersions();
  const h = loadCoreHarness();
  assert.equal(h.EXPORTER_VERSION, version);
  assert.equal(h.SCHEMA_VERSION, '1.5');
  const coreDir = path.join(REPO_DIR, 'src', 'core');
  for (const name of fs.readdirSync(coreDir).filter(f => f.endsWith('.js'))) {
    const raw = fs.readFileSync(path.join(coreDir, name), 'utf8');
    assert.ok(!raw.includes('\r'), `src/core/${name} must use LF line endings`);
    assert.ok(raw.endsWith('\n'), `src/core/${name} must end with trailing newline`);
    const lineCount = raw.split('\n').length - 1;
    assert.ok(lineCount <= 600, `src/core/${name} has ${lineCount} lines (max 600)`);
  }
});

test('extractSessionData captures Spark + Standard thoughtSteps, tool rounds, route/model metadata, and audit signals', async () => {
  const h = loadCoreHarness();
  h._ctx.window.location.pathname = '/u/1/app/threadABC123';
  h._ctx.window.location.href = 'https://gemini.google.com/u/1/app/threadABC123';

  const makeRow = (text, isTool) => makeMockEl('div', { class: 'step-row' }, [
    ...(isTool ? [makeMockEl('gem-icon', { class: 'step-icon' }, [])] : []),
    makeMockEl('div', { class: 'step-text' }, [text]),
  ]);

  const root = makeMockEl('body', {}, [
    makeMockEl('bard-mode-switcher', {}, [
      makeMockEl('button', {}, ['Gemini Carbon']),
    ]),
    makeMockEl('user-query', {}, [
      makeMockEl('div', { class: 'query-text' }, [
        makeMockEl('p', {}, ['[CLEAN-ROOM HANDOFF]\nContinue upgrade safely.']),
      ]),
    ]),
    makeMockEl('model-response', {}, [
      makeMockEl('spark-thinking-steps', {}, [
        makeMockEl('div', { class: 'thinking-header', 'aria-label': 'Analyzed task' }, ['Analyzed task']),
        makeMockEl('div', { class: 'steps-list' }, [
          makeRow('Planning initial audit', false),
          makeRow('Reading file A', true),
          makeRow('Reading file B', true),
          makeRow('Checking diff output', false),
          makeRow('Running unit tests', true),
          makeRow('Complete', true),
        ]),
      ]),
      makeMockEl('message-content', {}, [
        makeMockEl('pre', {}, [makeMockEl('code', {}, ['Assumptions: Read-only\nRejected Interpretations: Full rewrite\nHard Stop Rule: Max 4 rounds'])]),
        makeMockEl('p', {}, ['# Resuming from a compaction\nDevice is no longer connected. UNVERIFIED edge case and UNVERIFIED second note.']),
      ]),
    ]),
    makeMockEl('user-query', {}, [
      makeMockEl('div', { class: 'query-text' }, [makeMockEl('p', {}, ['Follow up question'])]),
    ]),
    makeMockEl('model-response', {}, [
      makeMockEl('model-thoughts', {}, [
        makeMockEl('thought-content', {}, [
          makeMockEl('p', {}, ['First standard thought paragraph.']),
          makeMockEl('p', {}, ['Second standard thought paragraph.']),
        ]),
      ]),
      makeMockEl('message-content', {}, [
        makeMockEl('p', {}, ['Standard answer body.']),
      ]),
    ]),
  ]);
  h._setDocRoot(root);

  const session = await h.extractSessionData(() => {});
  assert.equal(session.schemaVersion, '1.5');
  assert.equal(session.exporterVersion, readVersions().version);
  assert.equal(session.conversationId, 'threadABC123');
  assert.equal(session.routeKind, 'app');
  assert.equal(session.surfaceMode, 'task');
  assert.equal(session.modelLabel, 'Gemini Carbon');
  assert.equal(session.stats.totalTurns, 4);

  const m1 = session.turns[1];
  assert.equal(m1.thoughtsStepCount, 6);
  assert.equal(m1.toolStepCount, 3); // 'Complete' excluded as status
  assert.equal(m1.thoughtStepCount, 2);
  assert.equal(m1.estimatedToolRounds, 2);
  assert.equal(m1.thoughtSteps[5].kind, 'status');
  assert.equal(session.turns[0].signals.hasCleanRoomHandoff, true);
  assert.equal(m1.signals.hasDecisionTrace, true);
  assert.equal(m1.signals.hasCompactionMarker, true);
  assert.equal(m1.signals.hasDeviceDetachWarning, true);
  assert.equal(m1.signals.unverifiedCount, 2);

  const m2 = session.turns[3];
  assert.equal(m2.thoughtsStepCount, 2);
  assert.equal(m2.thoughtStepCount, 2);
  assert.equal(m2.toolStepCount, 0);
  assert.equal(m2.estimatedToolRounds, 0);
});

test('expandAllThoughts polls Spark/Standard/nested disclosures and restores in LIFO order', async () => {
  const h = loadCoreHarness();
  const clicks = [];
  const listEl = makeMockEl('div', { class: 'steps-list' }, []);
  const nestedBtn = makeMockEl('button', { 'aria-expanded': 'false' }, ['Details']);
  nestedBtn.isConnected = true;
  nestedBtn.scrollIntoView = () => {};
  nestedBtn.click = () => {
    clicks.push('nested');
    nestedBtn.attributes['aria-expanded'] = nestedBtn.attributes['aria-expanded'] === 'false' ? 'true' : 'false';
  };
  const headerBtn = makeMockEl('div', { class: 'thinking-header clickable', 'aria-expanded': 'false' }, ['Steps']);
  headerBtn.isConnected = true;
  headerBtn.scrollIntoView = () => {};
  headerBtn.click = () => {
    clicks.push('spark-header');
    const opening = headerBtn.attributes['aria-expanded'] === 'false';
    headerBtn.attributes['aria-expanded'] = opening ? 'true' : 'false';
    if (opening && listEl.children.length === 0) {
      setTimeout(() => {
        const row = makeMockEl('div', { class: 'step-row' }, [
          makeMockEl('div', { class: 'step-text' }, ['Delayed step row']),
          nestedBtn,
        ]);
        row.parentElement = listEl;
        listEl.children.push(row);
        listEl.childNodes.push(row);
      }, 15);
    }
  };
  const stdContent = makeMockEl('thought-content', {}, []);
  const stdBtn = makeMockEl('button', { 'data-test-id': 'thoughts-header-button', 'aria-expanded': 'false' }, ['Show thinking']);
  stdBtn.isConnected = true;
  stdBtn.scrollIntoView = () => {};
  stdBtn.click = () => {
    clicks.push('std-header');
    const opening = stdBtn.attributes['aria-expanded'] === 'false';
    stdBtn.attributes['aria-expanded'] = opening ? 'true' : 'false';
    if (opening && stdContent.childNodes.length === 0) {
      setTimeout(() => {
        const p = makeMockEl('p', {}, ['Delayed standard thought']);
        p.parentElement = stdContent;
        stdContent.children.push(p);
        stdContent.childNodes.push(p);
      }, 15);
    }
  };

  const root = makeMockEl('main', {}, [
    makeMockEl('spark-thinking-steps', {}, [headerBtn, listEl]),
    makeMockEl('model-thoughts', {}, [stdBtn, stdContent]),
  ]);
  h._setDocRoot(root);

  const toggled = await h.expandAllThoughts(() => {}, { maxPollMs: 250, pollIntervalMs: 12 });
  assert.deepEqual(clicks, ['spark-header', 'nested', 'std-header']);
  assert.equal(toggled.length, 3);
  await h.restoreCollapsedThoughts(toggled);
  assert.deepEqual(clicks, ['spark-header', 'nested', 'std-header', 'std-header', 'nested', 'spark-header']);
});

test('HTML archive embeds compact #gfse-session-telemetry when Clean is off and omits it when Clean is on', () => {
  const h = loadCoreHarness();
  const base64Img = 'data:image/png;base64,' + 'A'.repeat(200);
  const rawSession = {
    schemaVersion: '1.5',
    exporterVersion: '1.8.0',
    conversationId: 'privateConv42',
    routeKind: 'app',
    surfaceMode: 'task',
    modelLabel: 'Gemini Neon',
    title: 'Tag </script> Safety Test',
    sourceUrl: 'https://gemini.google.com/app/privateConv42',
    exportedAt: '2026-12-30T05:00:00.000Z',
    privacyScrubbed: false,
    stats: { totalTurns: 2, userTurns: 1, modelTurns: 1, thinkingPanels: 1, embeddedImages: 1, attachedFiles: 0 },
    turns: [
      { role: 'user', html: '<p>Check </script> safety</p>', plainText: 'Check </script> safety', images: [{ dataUrl: base64Img, alt: 'pic', embedded: true }], files: [], thoughtsHtml: '', thoughtsText: '', thoughtsTitle: '', thoughtsStepCount: 0, toolStepCount: 0, thoughtStepCount: 0, estimatedToolRounds: 0, thoughtSteps: [] },
      { role: 'model', html: '<p>Reply</p>', plainText: 'Reply', images: [], files: [], thoughtsHtml: '<p>Thought</p>', thoughtsText: 'Thought', thoughtsTitle: 'Steps', thoughtsStepCount: 1, toolStepCount: 0, thoughtStepCount: 1, estimatedToolRounds: 0, thoughtSteps: [{ index: 1, kind: 'thought', text: 'Thought' }] },
    ],
  };

  const rawHtml = h.buildStandaloneHtml(rawSession, h.DEFAULT_PREFS);
  const m = rawHtml.match(/<script type="application\/json" id="gfse-session-telemetry">([\s\S]*?)<\/script>/);
  assert.ok(m, 'Non-scrubbed HTML must embed #gfse-session-telemetry');
  assert.ok(!m[1].includes('data:image/png;base64'), 'Telemetry manifest must exclude image base64 blobs');
  const parsed = JSON.parse(m[1].replace(/<\\\//g, '</').replace(/<\\!--/g, '<!--'));
  assert.equal(parsed.conversationId, 'privateConv42');
  assert.equal(parsed.modelLabel, 'Gemini Neon');
  assert.equal(parsed.turns[1].thoughtStepCount, 1);

  const cleanSnap = h.buildCuratedShareSnapshot(rawSession, h.DEFAULT_PREFS, { privacyScrub: true, includeThinking: false });
  assert.ok(!cleanSnap.html.includes('id="gfse-session-telemetry"'), 'Privacy-scrubbed HTML must omit #gfse-session-telemetry');
  assert.ok(!cleanSnap.html.includes('privateConv42'), 'Privacy-scrubbed HTML must omit conversationId');
});

test('Share curation helpers support pair removal, non-destructive Clean/Thinking toggles, and renumbering', () => {
  const h = loadCoreHarness();
  const rawSession = {
    schemaVersion: '1.5',
    exporterVersion: '1.8.0',
    conversationId: 'c1',
    routeKind: 'app',
    surfaceMode: 'chat',
    modelLabel: 'Gemini Carbon',
    title: 'Curation Demo',
    sourceUrl: 'https://gemini.google.com/app/c1',
    exportedAt: '2026-12-30T05:00:00.000Z',
    privacyScrubbed: false,
    stats: { totalTurns: 4, userTurns: 2, modelTurns: 2, thinkingPanels: 2, embeddedImages: 0, attachedFiles: 0 },
    turns: [
      { role: 'user', html: '<p>Prompt A dev@example.org</p>', plainText: 'Prompt A dev@example.org', images: [], files: [], thoughtsHtml: '', thoughtsText: '', thoughtsTitle: '', thoughtsStepCount: 0, toolStepCount: 0, thoughtStepCount: 0, estimatedToolRounds: 0, thoughtSteps: [] },
      { role: 'model', html: '<p>Reply A</p>', plainText: 'Reply A', images: [], files: [], thoughtsHtml: '<p>Think A</p>', thoughtsText: 'Think A', thoughtsTitle: 'T1', thoughtsStepCount: 1, toolStepCount: 0, thoughtStepCount: 1, estimatedToolRounds: 0, thoughtSteps: [{ index: 1, kind: 'thought', text: 'Think A' }] },
      { role: 'user', html: '<p>Prompt B</p>', plainText: 'Prompt B', images: [], files: [], thoughtsHtml: '', thoughtsText: '', thoughtsTitle: '', thoughtsStepCount: 0, toolStepCount: 0, thoughtStepCount: 0, estimatedToolRounds: 0, thoughtSteps: [] },
      { role: 'model', html: '<p>Reply B</p>', plainText: 'Reply B', images: [], files: [], thoughtsHtml: '<p>Think B</p>', thoughtsText: 'Think B', thoughtsTitle: 'T2', thoughtsStepCount: 1, toolStepCount: 0, thoughtStepCount: 1, estimatedToolRounds: 0, thoughtSteps: [{ index: 1, kind: 'thought', text: 'Think B' }] },
    ],
  };

  assert.deepEqual([...h.findTurnPairIndices(rawSession.turns, 0)], [0, 1]);
  assert.deepEqual([...h.findTurnPairIndices(rawSession.turns, 1)], [1]);

  const removedPair = new Set(h.findTurnPairIndices(rawSession.turns, 0));
  const snapScrubbed = h.buildCuratedShareSnapshot(rawSession, h.DEFAULT_PREFS, {
    removedSet: removedPair,
    privacyScrub: true,
    includeThinking: false,
  });
  assert.equal(snapScrubbed.session.stats.totalTurns, 2);
  assert.equal(snapScrubbed.session.stats.thinkingPanels, 0);
  assert.ok(!snapScrubbed.html.includes('Prompt A'));
  assert.ok(snapScrubbed.html.includes('Prompt B'));
  assert.ok(snapScrubbed.html.includes('<span class="turn-index">#1</span>'));
  assert.ok(snapScrubbed.html.includes('<span class="toc-num">1</span>'));

  // Re-toggling back proves rawSession was never mutated
  const snapRestored = h.buildCuratedShareSnapshot(rawSession, h.DEFAULT_PREFS, {
    removedSet: new Set(),
    privacyScrub: false,
    includeThinking: true,
  });
  assert.equal(snapRestored.session.stats.totalTurns, 4);
  assert.equal(snapRestored.session.stats.thinkingPanels, 2);
  assert.ok(snapRestored.html.includes('dev@example.org'));
});

test('mountSafeHtmlFragment blocks scripts/on*/javascript URLs without innerHTML', () => {
  const h = loadCoreHarness();
  const makeDomNode = (tag, ns = '') => ({
    tag,
    ns,
    attrs: {},
    children: [],
    get firstChild() { return this.children[0] || null; },
    appendChild(ch) { this.children.push(ch); },
    removeChild(ch) { this.children = this.children.filter(c => c !== ch); },
    setAttribute(k, v) { this.attrs[k] = v; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
  });
  h._ctx.document.createElement = tag => makeDomNode(tag);
  h._ctx.document.createElementNS = (ns, tag) => makeDomNode(tag, ns);
  h._ctx.document.createTextNode = txt => ({ text: txt });

  const host = makeDomNode('div');
  h.mountSafeHtmlFragment(
    host,
    '<p onclick="alert(1)">Hello <a href="javascript:alert(2)">bad</a> <a href="https://example.com">ok</a><script>evil()</script><img src="data:image/png;base64,AA==" alt="safe"></p>'
  );
  assert.equal(host.children.length, 1);
  const p = host.children[0];
  assert.equal(p.tag, 'p');
  assert.equal(p.attrs.onclick, undefined);
  const links = p.children.filter(c => c.tag === 'a');
  assert.equal(links[0].attrs.href, undefined);
  assert.equal(links[1].attrs.href, 'https://example.com');
  assert.equal(p.children.some(c => c.tag === 'script'), false);
  const img = p.children.find(c => c.tag === 'img');
  assert.equal(img.attrs.src, 'data:image/png;base64,AA==');
});

test('F-04: live Gemini <elicitations> DOM serializes as copyable cards without source-chip misdemotion', async () => {
  const h = loadCoreHarness();
  const root = makeMockEl('message-content', {}, [
    makeMockEl('p', {}, ['Which repair scope would you like to apply?']),
    makeMockEl('div', { class: 'attachment-container unknown md-has-block-component' }, [
      makeMockEl('response-element', { class: 'no-md' }, [
        makeMockEl('elicitations', { class: 'lm-enabled' }, [
          makeMockEl('div', { class: 'elicitations-container hide-from-message-actions' }, [
            makeMockEl('button', { class: 'elicitation-item lm-enabled' }, ['Patch all 8 functions with tests']),
            makeMockEl('button', { class: 'elicitation-item lm-enabled' }, ['Patch only 3 critical defects']),
          ]),
        ]),
      ]),
    ]),
  ]);
  const ctx = { allowThoughts: false, inlineContext: false, expansionDefs: null, imgCache: new Map(), seenInlineImgs: new Set(), embeddedImageCount: 0 };
  const html = await h.serializeNodeToHtml(root, ctx);
  assert.ok(html.includes('class="lmdx-elicitations"'), html);
  assert.ok(html.includes('<div class="lmdx-elicitations-heading">Which repair scope would you like to apply?</div>'), html);
  assert.equal((html.match(/class="lmdx-elicitation-card"/g) || []).length, 2, html);
  assert.ok(html.includes('Copy prompt ↳'), html);
  assert.ok(!html.includes('class="source-chip"'), 'elicitation-item must never match citation substring selector');
});

test('F-03: tool-approval buttons are excluded from elicitations and paired turns are flagged for stripping', async () => {
  const h = loadCoreHarness();
  assert.equal(h.isToolApprovalLabel("Don't allow"), true);
  assert.equal(h.isToolApprovalLabel('Allow once'), true);
  assert.equal(h.isToolApprovalLabel('Allow for this chat'), true);
  assert.equal(h.isToolApprovalLabel('Patch all 8 functions'), false);

  const approvalCard = makeMockEl('div', { class: 'permission-card' }, [
    makeMockEl('div', {}, ['Let Gemini run this task on a remote computer with network access?']),
    makeMockEl('button', {}, ["Don't allow"]),
    makeMockEl('button', {}, ['Allow once']),
    makeMockEl('button', {}, ['Allow for this chat']),
  ]);
  const ctx = { allowThoughts: false, inlineContext: false, expansionDefs: null, imgCache: new Map(), seenInlineImgs: new Set(), embeddedImageCount: 0 };
  const html = await h.serializeNodeToHtml(approvalCard, ctx);
  assert.ok(!html.includes('lmdx-elicitation-card'), 'tool approvals must not serialize as elicitation cards');
  assert.ok(!html.includes('Allow for this chat'), 'dead approval buttons must be stripped');
  assert.ok(!html.includes("Don't allow"), 'dead approval buttons must be stripped');

  // Also verify extractSessionData strips tool-approval button labels from model turn plainText / .turn-preview
  h._setDocRoot(makeMockEl('main', {}, [
    makeMockEl('model-response', {}, [makeMockEl('message-content', {}, [approvalCard])]),
  ]));
  const extractedApproval = await h.extractSessionData(() => {});
  assert.equal(extractedApproval.turns[0].plainText, 'Let Gemini run this task on a remote computer with network access?');
  assert.ok(!extractedApproval.turns[0].plainText.includes('Allow once'));

  const turns = [
    { role: 'user', plainText: 'Build the archive.', html: '<p>Build the archive.</p>', images: [], files: [] },
    { role: 'model', plainText: 'Let Gemini run this task on a remote computer with network access?', html: '<p>Let Gemini run this task on a remote computer with network access?</p>', images: [], files: [] },
    { role: 'user', plainText: 'Allow for this chat', html: '<p>Allow for this chat</p>', images: [], files: [] },
    { role: 'model', plainText: 'Done building.', html: '<p>Done building.</p>', images: [], files: [] },
    { role: 'user', plainText: 'Allow once', html: '<p>Allow once</p>', images: [{ dataUrl: 'data:image/png;base64,AA==' }], files: [] },
    { role: 'model', plainText: 'Let Gemini run this task on a remote computer with network access? Detailed answer below.', html: '<h2>Section</h2><pre><code>ok</code></pre>', images: [], files: [] },
  ];
  assert.deepEqual([...h.findToolApprovalTurnIndices(turns)], [1, 2]);
});

test('F-05: Handoff Ready triggers only on latest model turn and counts Spark steps', () => {
  const h = loadCoreHarness();
  h.resetLiveSessionLedger();
  h._ctx.window.location.pathname = '/app/handoff-test';
  const handoffText = '[CLEAN-ROOM HANDOFF]\nObjective: Continue from verified baseline.\nNext: Run checks.';

  const u1 = makeMockEl('user-query', {}, ['Start task']);
  const m1 = makeMockEl('model-response', {}, [
    makeMockEl('message-content', {}, [makeMockEl('pre', {}, [makeMockEl('code', {}, [handoffText])])]),
  ]);
  const u2 = makeMockEl('user-query', {}, ['Actually check one more item']);
  const m2 = makeMockEl('model-response', {}, [
    makeMockEl('spark-thinking-steps', {}, [
      makeMockEl('div', { class: 'thinking-header', 'aria-label': 'Completed 82 steps' }, ['Completed 82 steps']),
    ]),
    makeMockEl('message-content', {}, [makeMockEl('p', {}, ['Checked the extra item.'])]),
  ]);

  // Older handoff in m1 followed by u2 + m2 -> detectedHandoff empty, olderHandoff populated, sparkSteps >= 80
  h._setDocRoot(makeMockEl('main', {}, [u1, m1, u2, m2]));
  const staleState = h.measureLiveSessionState();
  assert.equal(staleState.detectedHandoff, '');
  assert.equal(staleState.olderHandoff, handoffText);
  assert.ok(staleState.totalSparkSteps >= 82, `expected >= 82 spark steps, got ${staleState.totalSparkSteps}`);

  // Handoff in latest model turn with no subsequent user turn -> detectedHandoff populated
  const u3 = makeMockEl('user-query', {}, ['Emit handoff now']);
  const m3 = makeMockEl('model-response', {}, [
    makeMockEl('message-content', {}, [makeMockEl('pre', {}, [makeMockEl('code', {}, [handoffText])])]),
  ]);
  h._setDocRoot(makeMockEl('main', {}, [u1, m1, u2, m2, u3, m3]));
  const readyState = h.measureLiveSessionState();
  assert.equal(readyState.detectedHandoff, handoffText);
  assert.equal(readyState.olderHandoff, handoffText);

  // User turn after handoff clears detectedHandoff back to olderHandoff
  const u4 = makeMockEl('user-query', {}, ['Wait, one more question']);
  h._setDocRoot(makeMockEl('main', {}, [u1, m1, u2, m2, u3, m3, u4]));
  const afterUserState = h.measureLiveSessionState();
  assert.equal(afterUserState.detectedHandoff, '');
  assert.equal(afterUserState.olderHandoff, handoffText);
});

test('F-01: compareSemver and syncActiveVersionStamp detect stale older closures', () => {
  const h = loadCoreHarness();
  assert.equal(h.compareSemver('1.8.1', '1.8.0'), 1);
  assert.equal(h.compareSemver('1.7.2', '1.8.1'), -1);
  assert.equal(h.compareSemver('v1.8.1', '1.8.1'), 0);

  h._ctx.localStorage.removeItem(h.STORAGE_ACTIVE_VERSION_KEY);
  const first = h.syncActiveVersionStamp();
  assert.equal(first.stale, false);
  assert.equal(first.latestVersion, h.EXPORTER_VERSION);
  assert.equal(h._ctx.localStorage.getItem(h.STORAGE_ACTIVE_VERSION_KEY), h.EXPORTER_VERSION);

  h._ctx.localStorage.setItem(h.STORAGE_ACTIVE_VERSION_KEY, '1.9.0');
  const stale = h.syncActiveVersionStamp();
  assert.equal(stale.stale, true);
  assert.equal(stale.latestVersion, '1.9.0');
});

test('scrubGeminiDomFixture strips PII/secrets/URLs/scripts, preserves Angular/Closure structural tokens, and is strictly idempotent', () => {
  const fakeGh = 'gh' + 'p_' + 'x9K2mP7qR4tW8nB3vC6zL1jH5yT0';
  const fakeG = 'AI' + 'za' + 'SyDummyKey1234567890abcdefghijKLMN';
  const fakeWinPath = 'C:\\' + 'Users\\' + 'PrivatePerson\\Secrets\\notes.md';
  const rawHtml = [
    '<!-- internal debug comment for alice.secret@corp.example.org -->',
    '<div _nghost-ng-c101="" class="conversation-root" data-conversation-id="c_987654321secret">',
    '  <script nonce="abc">window.WIZ_global_data = {"email":"alice.secret@corp.example.org","tok":"' + fakeGh + '"};</script>',
    '  <style _ngcontent-ng-c101="">/* secret comment */ .hero { background-image: url("https://private.example.org/u/alice.png"); }</style>',
    '  <user-query _ngcontent-ng-c101="" _nghost-ng-c202="" jsname="r4nke" onclick="alert(1)">',
    '    <div _ngcontent-ng-c202="" class="query-text"><p>Check ' + fakeWinPath + ' and key ' + fakeG + ' for alice.secret@corp.example.org</p></div>',
    '  </user-query>',
    '  <model-response _ngcontent-ng-c101="" _nghost-ng-c303="">',
    '    <spark-thinking-steps _ngcontent-ng-c303=""><div class="thinking-header clickable" role="button" tabindex="0" aria-expanded="true" aria-label="Completed 9 steps">Completed 9 steps</div></spark-thinking-steps>',
    '    <message-content _ngcontent-ng-c303="">',
    '      <p>Term <button class="expansion-btn" data-definition="Private cluster owned by alice.secret@corp.example.org">neocloud<span class="q-badge">?</span><mat-icon>help_outline</mat-icon></button> <source-footnote><button aria-label="View sources">InternalCorpWiki + 4<mat-icon>link</mat-icon></button></source-footnote></p>',
    '      <figure><img src="https://lh3.googleusercontent.com/private-photo-id" srcset="https://lh3.googleusercontent.com/private-2x 2x" alt="Alice private server room, AI generated"><figcaption>Alice private server room. Source: <a href="https://intranet.corp.example.org/doc/42">Intranet</a></figcaption></figure>',
    '      <pre><code class="language-js">const apiKey = "' + fakeG + '";\nconst userDir = "/home/alicedev/.ssh/id_rsa";</code></pre>',
    '      <elicitations class="lm-enabled"><button class="elicitation-item lm-enabled" data-test-id="elicitation-cta">Inspect Alice production cluster logs</button><button class="elicitation-item lm-enabled">Rotate corp credentials</button></elicitations>',
    '    </message-content>',
    '  </model-response>',
    '</div>',
  ].join('\n');

  const once = scrubGeminiDomFixture(rawHtml);
  const twice = scrubGeminiDomFixture(once);

  assert.equal(twice, once, 'scrubGeminiDomFixture must be strictly idempotent on repeated passes');
  assert.deepEqual(findColdStartHygieneViolations(once, 'test'), []);

  // Verify 0 leaked secrets, emails, paths, hostnames, comments, or inline handlers
  for (const forbidden of [
    'alice.secret', 'corp.example.org', 'PrivatePerson', 'alicedev', 'id_rsa',
    'c_987654321secret', 'WIZ_global_data', 'private-photo-id', 'InternalCorpWiki',
    'intranet.corp', 'onclick=', '<!--', fakeGh, fakeG,
  ]) {
    assert.ok(!once.includes(forbidden), `Scrubbed fixture leaked "${forbidden}"`);
  }

  // Verify 100% preservation of Angular/Closure structural attributes, custom elements, roles, and neutral 1x1 SVG
  for (const preserved of [
    '_nghost-ng-c101=""', '_ngcontent-ng-c202=""', '_nghost-ng-c303=""',
    'jsname="r4nke"', 'role="button"', 'tabindex="0"', 'aria-expanded="true"',
    'data-test-id="elicitation-cta"', 'class="elicitation-item lm-enabled"',
    '<user-query', '<model-response', '<spark-thinking-steps', '<source-footnote>', '<elicitations',
    'help_outline', 'Reference Source + 2', ', AI generated"', NEUTRAL_1X1_SVG_DATA_URI,
  ]) {
    assert.ok(once.includes(preserved), `Scrubbed fixture lost structural token "${preserved}"`);
  }

  // Verify committed Golden-DOM fixture exists, passes hygiene, and is idempotent
  const committedPath = path.join(REPO_DIR, 'tests', 'fixtures', 'real-dom', 'gemini-angular-task-turn.html');
  const committedHtml = fs.readFileSync(committedPath, 'utf8');
  assert.deepEqual(findColdStartHygieneViolations(committedHtml, 'gemini-angular-task-turn.html'), []);
  assert.equal(scrubGeminiDomFixture(committedHtml).trim(), committedHtml.trim(), 'Committed Golden-DOM fixture must be idempotent under scrubGeminiDomFixture');
});

test('F-02: standalone archive runtime script tolerates opaque null origin SecurityError on storage/clipboard and reveals #printNotice', async () => {
  const archiveSrc = fs.readFileSync(path.join(REPO_DIR, 'src/core/08-archive-script.js'), 'utf8');
  const getScript = vm.runInNewContext(`(() => { ${archiveSrc}\n return getStandaloneArchiveScript; })()`, {});
  const runtimeCode = getScript();

  const listeners = new Map();
  const winListeners = new Map();
  const makeBtn = (id, text = '') => {
    const btnListeners = new Map();
    const attrs = new Map();
    const classes = new Set();
    return {
      id,
      textContent: text,
      hidden: id === 'printNotice',
      value: '',
      style: {},
      dataset: {},
      classList: {
        add: c => classes.add(c),
        remove: c => classes.delete(c),
        toggle: (c, force) => {
          const next = force === undefined ? !classes.has(c) : Boolean(force);
          if (next) classes.add(c); else classes.delete(c);
          return next;
        },
        contains: c => classes.has(c),
      },
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: k => attrs.has(k) ? attrs.get(k) : null,
      removeAttribute: k => attrs.delete(k),
      addEventListener: (ev, fn) => {
        if (!btnListeners.has(ev)) btnListeners.set(ev, []);
        btnListeners.get(ev).push(fn);
      },
      click() {
        for (const fn of (btnListeners.get('click') || [])) fn({ target: this, preventDefault() {} });
      },
      focus() {},
      select() {},
      remove() {},
      appendChild() {},
      getBoundingClientRect: () => ({ top: 10, bottom: 40, left: 10, right: 90, width: 80, height: 30 }),
    };
  };

  const els = {
    themeBtn: makeBtn('themeBtn', 'Light'),
    toggleCardsBtn: makeBtn('toggleCardsBtn', 'Collapse Cards'),
    toggleThoughtsBtn: makeBtn('toggleThoughtsBtn', 'Expand Thinking'),
    toggleTocBtn: makeBtn('toggleTocBtn', 'Index'),
    printBtn: makeBtn('printBtn', 'Print / PDF'),
    printNotice: makeBtn('printNotice', ''),
    printNoticeClose: makeBtn('printNoticeClose', 'Dismiss'),
    searchInput: makeBtn('searchInput', ''),
    filterStatus: makeBtn('filterStatus', ''),
    emptyFilter: makeBtn('emptyFilter', ''),
    emptyFilterMsg: makeBtn('emptyFilterMsg', ''),
    clearFilterBtn: makeBtn('clearFilterBtn', 'Clear'),
    shell: makeBtn('shell', ''),
    lightbox: makeBtn('lightbox', ''),
    lightboxImg: makeBtn('lightboxImg', ''),
    lightboxClose: makeBtn('lightboxClose', 'Close'),
    uiTooltip: makeBtn('uiTooltip', ''),
  };
  const htmlAttrs = new Map([['data-theme', 'dark']]);
  let pendingTimeoutFn = null;
  let execCopyCalls = 0;

  const throwSecurityError = () => {
    const err = new Error('The document is sandboxed and lacks the allow-same-origin flag.');
    err.name = 'SecurityError';
    throw err;
  };

  const sandboxCtx = {
    Date, Math, String, Boolean, Array, Object, Promise,
    setTimeout: fn => { pendingTimeoutFn = fn; return 1; },
    clearTimeout: () => {},
    navigator: {
      clipboard: { writeText: async () => throwSecurityError() },
    },
    window: {
      origin: 'null',
      innerWidth: 1280,
      innerHeight: 900,
      addEventListener: (ev, fn) => {
        if (!winListeners.has(ev)) winListeners.set(ev, []);
        winListeners.get(ev).push(fn);
      },
      removeEventListener: () => {},
      matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
      print: () => { /* blocked silently by Chromium sandbox without allow-modals */ },
    },
    document: {
      documentElement: {
        getAttribute: k => htmlAttrs.get(k) || null,
        setAttribute: (k, v) => htmlAttrs.set(k, String(v)),
      },
      body: { appendChild() {} },
      getElementById: id => els[id] || null,
      querySelectorAll: () => [],
      createElement: () => makeBtn('temp'),
      execCommand: cmd => { if (cmd === 'copy') { execCopyCalls++; return true; } return false; },
      addEventListener: (ev, fn) => {
        if (!listeners.has(ev)) listeners.set(ev, []);
        listeners.get(ev).push(fn);
      },
    },
  };
  Object.defineProperty(sandboxCtx, 'localStorage', { get: throwSecurityError });

  // Boot under opaque null origin must throw 0 uncaught SecurityErrors
  vm.runInNewContext(runtimeCode, sandboxCtx, { filename: '08-archive-script-sandbox.js' });

  // Theme toggle works in-memory despite localStorage SecurityError
  els.themeBtn.click();
  assert.equal(htmlAttrs.get('data-theme'), 'light');

  // Copy click falls back cleanly to execCommand('copy') when navigator.clipboard rejects
  const copyBtn = makeBtn('copyCode', 'Copy');
  copyBtn.closest = sel => sel === '[data-copy-code]' ? copyBtn : (sel === '.code-card' ? { querySelector: () => ({ textContent: 'const ok = 1;' }) } : null);
  for (const fn of (listeners.get('click') || [])) {
    await fn({ target: copyBtn });
  }
  assert.equal(execCopyCalls, 1);
  assert.equal(copyBtn.textContent, 'Copied');

  // Print click reveals #printNotice when sandbox suppresses beforeprint
  assert.equal(els.printNotice.hidden, true);
  els.printBtn.click();
  if (pendingTimeoutFn) pendingTimeoutFn();
  assert.equal(els.printNotice.hidden, false);
});
