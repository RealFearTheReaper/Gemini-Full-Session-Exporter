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
    'src/core/06-session-extractor.js',
    'src/core/07-archive-styles.js',
    'src/core/08-archive-script.js',
    'src/core/09-archive-html.js',
    'src/core/10-pdf-generator.js',
    'src/core/11-handoff-and-share.js',
  ];
  const src = coreFiles.map(rel => fs.readFileSync(path.join(REPO_DIR, rel), 'utf8')).join('\n');
  const wrapped = `(() => { 'use strict';\n${src}\nreturn { buildScrubRules, scrubText, scrubHtmlTextOnly, applyPrivacyScrub, normalizeShareTtl, normalizeEndpointUrl, toOriginPattern, buildShareRequestConfig, resolveNewChatUrl, extractHandoffBlockFromText, buildStandaloneHtml, buildPrintablePdfHtml, buildFilenameStem, DEFAULT_PREFS };\n})()`;
  const memStore = new Map();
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
    Error,
    Promise,
    encodeURIComponent,
    setTimeout,
    clearTimeout,
    console,
    window: { location: { origin: 'https://gemini.google.com', pathname: '/u/2/app', href: 'https://gemini.google.com/u/2/app' } },
    document: { title: 'Test Session - Google Gemini' },
    localStorage: {
      getItem: k => memStore.has(k) ? memStore.get(k) : null,
      setItem: (k, v) => memStore.set(k, String(v)),
      removeItem: k => memStore.delete(k),
    },
  };
  return vm.runInNewContext(wrapped, context, { filename: 'gfse-core-harness.js' });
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

test('version parity across header, manifest, popup, CHANGELOG, and README', () => {
  const { version } = readVersions();
  const popupHtml = fs.readFileSync(path.join(REPO_DIR, 'src', 'mv3-popup.html'), 'utf8');
  const changelog = fs.readFileSync(path.join(REPO_DIR, 'CHANGELOG.md'), 'utf8');
  const readme = fs.readFileSync(path.join(REPO_DIR, 'README.md'), 'utf8');
  assert.ok(popupHtml.includes(`v${version}`), `popup.html missing v${version}`);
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
