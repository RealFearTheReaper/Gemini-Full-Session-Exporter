import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { assembleAll, readVersions } from '../tools/build.mjs';
import { readZipEntries } from '../tools/zip-writer.mjs';

const __filename = fileURLToPath(import.meta.url);
const REPO_DIR = path.resolve(path.dirname(__filename), '..');

function loadCoreHarness() {
  const coreFiles = [
    'src/platform/adapter-userscript.js',
    'src/core/00-constants-and-prefs.js',
    'src/core/01-dom-utils.js',
    'src/core/02-privacy-scrubber.js',
    'src/core/04-image-pipeline.js',
    'src/core/04b-rich-components.js',
    'src/core/05-html-serializer.js',
    'src/core/06-session-extractor.js',
    'src/core/07-archive-styles.js',
    'src/core/08-archive-script.js',
    'src/core/09-archive-html.js',
    'src/core/10-pdf-generator.js',
    'src/core/11-handoff-and-share.js',
  ];
  const src = coreFiles.map(rel => fs.readFileSync(path.join(REPO_DIR, rel), 'utf8')).join('\n');
  const wrapped = `(() => { 'use strict';\n${src}\nreturn { extractCleanUiText, formatCompactChars, normalizeConversationRouteKey, measureLiveSessionState, resetLiveSessionLedger, serializeNodeToHtml, buildScrubRules, scrubText, scrubHtmlTextOnly, applyPrivacyScrub, normalizeShareTtl, normalizeEndpointUrl, toOriginPattern, buildShareRequestConfig, resolveNewChatUrl, extractHandoffBlockFromText, buildStandaloneHtml, buildPrintablePdfHtml, buildFilenameStem, DEFAULT_PREFS };\n})()`;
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
      const targets = sel.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
      let cur = this;
      while (cur) {
        const ct = cur.tagName.toLowerCase();
        const cc = (cur.className || '').toLowerCase();
        for (const t of targets) {
          if (t.startsWith('.') && cc.split(/\s+/).includes(t.slice(1))) return cur;
          const attrEq = t.match(/^\[([a-z0-9-]+)="([^"]+)"\]$/i);
          if (attrEq && cur.getAttribute(attrEq[1]) === attrEq[2]) return cur;
          const attrOnly = t.match(/^\[([a-z0-9-]+)\]$/i);
          if (attrOnly && cur.hasAttribute(attrOnly[1])) return cur;
          if (t === ct) return cur;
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
  assert.ok(html.includes('major AI deals. <span class="source-chip">Wikipedia + 3</span>'), html);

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
