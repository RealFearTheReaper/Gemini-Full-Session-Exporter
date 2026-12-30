#!/usr/bin/env node
/**
 * Maintainer-Only Privacy-Scrubbed Golden-DOM Fixture Harvester
 *
 * 1-Line DevTools Console Capture Snippet (run on a live Gemini tab; zero cookies or network calls):
 *   copy(document.querySelector('main')?.outerHTML || document.body.innerHTML)
 *
 * Save the clipboard markup to a temporary file outside the repo, then scrub into a committed fixture:
 *   node tools/scrub-dom-fixture.mjs <input.html> --out tests/fixtures/real-dom/<name>.html
 *
 * Guarantees:
 *   - Preserves 100% of element tag names, custom elements, `class` lists, `role`, `tabindex`,
 *     `aria-expanded`, `aria-disabled`, `aria-pressed`, `data-test-id`, `jsname`, and
 *     `_ngcontent-*` / `_nghost-*` structural tokens.
 *   - Scrubs all text node prose, code strings, `href`/`src`/`poster`/`srcset` values,
 *     inline `url(...)` styles, `<script>` bodies, base64/blob payloads, conversation IDs,
 *     emails/accounts, and Windows/POSIX paths into deterministic length-bucketed synthetic
 *     strings and `1x1` neutral SVG data URIs.
 *   - Deterministic & strictly idempotent: `scrubGeminiDomFixture(scrubGeminiDomFixture(x)) === scrubGeminiDomFixture(x)`.
 *   - Enforces all Cold-Start Stranger hygiene rules before returning or writing output.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);

export const NEUTRAL_1X1_SVG_DATA_URI =
  'data:image/svg+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww.w3.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%201%201%22%3E%3Crect%20width%3D%221%22%20height%3D%221%22%20fill%3D%22%23475569%22%2F%3E%3C%2Fsvg%3E';

export const COLD_START_HYGIENE_RULES = [
  { name: 'local Windows user path', re: new RegExp('[A-Za-z]:\\\\Users\\\\(?!\\[USER\\]|ExamplePerson|Alice)', 'i') },
  { name: 'local Dev directory', re: new RegExp('C:\\\\' + 'Dev\\\\', 'i') },
  { name: 'personal Drive folder', re: new RegExp('My' + ' Drive', 'i') },
  { name: 'personal drop folder', re: new RegExp('_Gemini_' + 'Drop', 'i') },
  { name: 'personal username', re: new RegExp('\\bka' + 'lgs\\b', 'i') },
  { name: 'private Cloud Run URL', re: new RegExp('starforge-share[^\\s"\']*' + '\\.run\\.app', 'i') },
  { name: 'internal telemetry db name', re: new RegExp('harness_' + 'telemetry', 'i') },
  { name: 'literal GitHub token', re: new RegExp('\\bgh' + 'p_[A-Za-z0-9]{20,}\\b') },
  { name: 'literal Google API key', re: new RegExp('\\bAI' + 'za[0-9A-Za-z\\-_]{30,}\\b') },
  { name: 'literal AWS key', re: new RegExp('\\bAK' + 'IA[0-9A-Z]{16}\\b') },
  { name: 'literal OpenAI key', re: new RegExp('\\bsk-[A-Za-z0-9\\-_]{20,}\\b') },
];

export function findColdStartHygieneViolations(text, label = 'output') {
  const violations = [];
  const src = String(text || '');
  for (const rule of COLD_START_HYGIENE_RULES) {
    if (rule.re.test(src)) {
      violations.push(`${label}: matched ${rule.name}`);
    }
  }
  return violations;
}

export function assertColdStartHygiene(text, label = 'scrubbed DOM fixture') {
  const violations = findColdStartHygieneViolations(text, label);
  if (violations.length > 0) {
    throw new Error(`[HYGIENE FAIL]\n- ${violations.join('\n- ')}`);
  }
}

const ICON_LIGATURE_RE = /^(?:link|open_in_new|arrow_outward|arrow_forward|arrow_right_alt|subdirectory_arrow_right|redo|undo|reply|help|help_outline|info|info_outline|expand_more|expand_less|chevron_right|chevron_left|keyboard_arrow_down|keyboard_arrow_up|keyboard_arrow_right|public|language|search|content_copy|check|close|more_vert|more_horiz|thumb_up|thumb_down|volume_up|auto_awesome|spark|edit|share|download)$/i;

const ACTION_CHROME_LABEL_RE = /^(?:copy|copy code|copy table|copy response|copied|share|export to sheets|open in docs|open in colab|listen|read aloud|stop|good response|bad response|modify response|more|more options|show drafts|hide drafts|show thinking|hide thinking|retry|regenerate|edit|cancel|submit|send|google it|search google|double-check response|sources|view sources|show more|show less|enter a prompt)$/i;

const TOOL_APPROVAL_LABEL_RE = /^(?:don['’]t allow|allow once|allow for this chat|always allow|deny|take over task)$/i;

const REMOTE_APPROVAL_PROMPT_RE = /^let gemini run this task on a remote computer with network access\?$/i;

const TERMINAL_SPARK_STATUS_RE = /^(?:complete|completed|finished)$/i;

const GENERIC_MODEL_LABEL_RE = /^gemini(?:\s+(?:pro|flash|ultra|thinking|deep\s*think|carbon|neon|helium|\d+\.\d+))?$/i;

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

const PRESERVED_EXACT_ATTRS = new Set([
  'class', 'role', 'tabindex', 'jsname',
  'aria-expanded', 'aria-disabled', 'aria-pressed', 'aria-checked',
  'aria-hidden', 'aria-modal', 'aria-live', 'aria-busy', 'aria-haspopup', 'aria-current',
  'type', 'hidden', 'open', 'checked', 'disabled', 'readonly', 'contenteditable',
  'encoding', 'target', 'rel', 'loading', 'dir', 'lang',
  'width', 'height', 'viewbox', 'fill', 'stroke', 'stroke-width',
]);

const DEFINITION_ATTRS = new Set([
  'data-definition', 'definition', 'data-tooltip', 'mattooltip', 'aria-description',
]);

function decodeEntities(str) {
  return String(str || '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function escapeAttrValue(str) {
  return escapeHtmlText(str).replace(/"/g, '&quot;');
}

function padSlot(n) {
  return String(((Math.max(1, n) - 1) % 99) + 1).padStart(2, '0');
}

function containsSensitivePattern(val) {
  return /(?:@|https?:\/\/|blob:|data:(?!image\/svg\+xml;utf8,%3Csvg%20xmlns%3D%22http%3A%2F%2Fwww\.w3\.org%2F2000%2Fsvg%22%20viewBox%3D%220%200%201%201%22)|[A-Za-z]:\\|\/(?:Users|home)\/)/i.test(val);
}

function scrubCssStyleContent(cssText) {
  return String(cssText || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/url\s*\(([^)]*)\)/gi, `url('${NEUTRAL_1X1_SVG_DATA_URI}')`)
    .replace(/[A-Za-z]:\\[^\s"'<>|;)]+/g, 'synthetic-path')
    .replace(/\/(?:Users|home)\/[^\s"'<>|;)]+/g, '/synthetic/path');
}

function canonicalPreservedUiText(trimmed) {
  if (!trimmed) return null;
  if (trimmed === '?' || /^[•○●◦▪▸]$/.test(trimmed) || /^\d{1,2}$/.test(trimmed)) return trimmed;
  if (ICON_LIGATURE_RE.test(trimmed)) return trimmed.toLowerCase();
  if (TERMINAL_SPARK_STATUS_RE.test(trimmed)) return 'Complete';
  if (REMOTE_APPROVAL_PROMPT_RE.test(trimmed)) {
    return 'Let Gemini run this task on a remote computer with network access?';
  }
  if (TOOL_APPROVAL_LABEL_RE.test(trimmed)) {
    const norm = trimmed.replace(/’/g, "'").toLowerCase();
    if (norm === "don't allow") return "Don't allow";
    if (norm === 'allow once') return 'Allow once';
    if (norm === 'allow for this chat') return 'Allow for this chat';
    if (norm === 'always allow') return 'Always allow';
    if (norm === 'take over task') return 'Take over task';
    return 'Deny';
  }
  if (ACTION_CHROME_LABEL_RE.test(trimmed)) {
    const low = trimmed.toLowerCase();
    if (low === 'show thinking') return 'Show thinking';
    if (low === 'hide thinking') return 'Hide thinking';
    if (low === 'copy code') return 'Copy code';
    if (low === 'good response') return 'Good response';
    if (low === 'bad response') return 'Bad response';
    if (low === 'more options') return 'More options';
    if (low === 'view sources') return 'View sources';
    if (low === 'enter a prompt') return 'Enter a prompt';
    return trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  }
  if (GENERIC_MODEL_LABEL_RE.test(trimmed)) return 'Gemini Pro';
  return null;
}

function buildSyntheticCodeText(trimmed, slot) {
  if (/^\[CLEAN-ROOM HANDOFF\]/i.test(trimmed)) {
    return (
      `[CLEAN-ROOM HANDOFF]\n` +
      `Objective: Synthetic fixture continuation check (#${slot}).\n` +
      `Verified State: Scrubbed baseline green.\n` +
      `Immediate Next Action: Replay structural gates.`
    );
  }
  const len = trimmed.length;
  if (len <= 32) {
    return `const sampleItem${slot} = true;`; // 26 chars (<= 32)
  }
  if (len <= 96) {
    return `function checkFixture${slot}(input) {\n  return Boolean(input);\n}`; // 59 chars (33..96)
  }
  return (
    `export function runSyntheticVerification${slot}(records) {\n` +
    `  const total = Array.isArray(records) ? records.length : 0;\n` +
    `  return { ok: total > 0, count: total };\n` +
    `}`
  ); // 158 chars (> 96)
}

function buildSyntheticProseText(trimmed, slot, context) {
  const preserved = canonicalPreservedUiText(trimmed);
  if (preserved !== null) return preserved;

  if (context.inCode) {
    return buildSyntheticCodeText(trimmed, slot);
  }

  if (context.inSparkHeader || /^(?:completed|thought for|show)\s+\d+\s+steps?\b/i.test(trimmed)) {
    return 'Completed 4 steps';
  }

  if (context.inSource || /^[^\n]{1,48}\s\+\s*\d+$/.test(trimmed)) {
    return 'Reference Source + 2';
  }
  if (/^\[\d{1,3}\]$/.test(trimmed)) {
    return '[1]';
  }

  if (
    context.inTime ||
    (trimmed.length <= 32 && /^(?:\d{4}\s*[–—-]\s*(?:\d{4}|present)|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s-]+\d{4}|\d{4})$/i.test(trimmed))
  ) {
    return '2021–2024';
  }

  if (/\bSource:\s*$/i.test(trimmed)) {
    return `Synthetic archival caption #${slot}. Source:`;
  }

  if (trimmed.endsWith('?') && trimmed.length <= 180) {
    if (trimmed.length <= 48) {
      return `Explore synthetic follow-up #${slot}?`; // 32 chars (<= 48)
    }
    return `Which synthetic verification branch would you like to inspect next (#${slot})?`; // 73 chars (49..180)
  }

  const len = trimmed.length;
  // Every synthetic output length sits strictly inside its own [min, max] bucket for guaranteed idempotency:
  if (len <= 12) {
    return `Term_${slot}`; // 7 chars (1..12)
  }
  if (len <= 28) {
    return `Synthetic item label #${slot}`; // 24 chars (13..28)
  }
  if (len <= 64) {
    return `Synthetic scrubbed segment text for slot #${slot}.`; // 45 chars (29..64)
  }
  if (len <= 140) {
    return `Synthetic scrubbed paragraph verifying structural DOM tokens, wrapping measure, and zero personal strings (#${slot}).`; // 112 chars (65..140)
  }
  return (
    `Synthetic long-form scrubbed prose block preserving multi-line layout density and structural tag hierarchy ` +
    `while stripping all original conversation text, identifiers, URLs, and file paths (#${slot}).`
  ); // 195 chars (> 140)
}

function scrubAttributeList(rawAttrs, elemIdx) {
  if (!rawAttrs || !rawAttrs.trim()) return { attrString: '', classAttr: '' };
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  const out = [];
  let classAttr = '';
  let keptAttrIdx = 0;
  let m;

  while ((m = attrRe.exec(rawAttrs)) !== null) {
    const attrName = m[1];
    const lower = attrName.toLowerCase();
    if (lower.startsWith('on')) continue; // Drop inline event handlers

    keptAttrIdx++;
    const slot = `${padSlot(elemIdx)}-${padSlot(keptAttrIdx)}`;
    const hasVal = m[2] !== undefined || m[3] !== undefined || m[4] !== undefined;
    const rawVal = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');

    if (lower === 'class') {
      classAttr = rawVal;
      out.push(`${attrName}="${escapeAttrValue(rawVal)}"`);
      continue;
    }

    if (/^_ng(?:content|host)-[a-z0-9_-]+$/i.test(attrName)) {
      out.push(hasVal ? `${attrName}=""` : attrName);
      continue;
    }

    if (lower === 'data-test-id') {
      const safeTid = containsSensitivePattern(rawVal) ? `synthetic-test-id-${slot}` : rawVal;
      out.push(`${attrName}="${escapeAttrValue(safeTid)}"`);
      continue;
    }

    if (PRESERVED_EXACT_ATTRS.has(lower)) {
      if (!hasVal) {
        out.push(attrName);
      } else {
        const safeVal = containsSensitivePattern(rawVal) ? `synthetic-${slot}` : rawVal;
        out.push(`${attrName}="${escapeAttrValue(safeVal)}"`);
      }
      continue;
    }

    if (lower === 'href') {
      const nextHref = rawVal.trim().startsWith('#')
        ? '#synthetic-anchor'
        : 'https://example.com/synthetic-source';
      out.push(`${attrName}="${nextHref}"`);
      continue;
    }

    if (lower === 'src' || lower === 'poster') {
      out.push(`${attrName}="${NEUTRAL_1X1_SVG_DATA_URI}"`);
      continue;
    }

    if (lower === 'srcset') {
      out.push(`${attrName}="${NEUTRAL_1X1_SVG_DATA_URI} 1x"`);
      continue;
    }

    if (lower === 'style') {
      out.push(`${attrName}="${escapeAttrValue(scrubCssStyleContent(rawVal))}"`);
      continue;
    }

    if (DEFINITION_ATTRS.has(lower)) {
      out.push(`${attrName}="Synthetic inline definition for technical term verification (#${slot})."`);
      continue;
    }

    if (lower === 'alt') {
      let nextAlt;
      if (/\b(?:icon|logo|avatar|profile\s*photo|google\s*account|sparkle|badge|favicon)\b/i.test(rawVal)) {
        nextAlt = 'Synthetic icon';
      } else if (/,\s*AI generated\.?$/i.test(rawVal)) {
        nextAlt = `Synthetic archival figure #${slot}, AI generated`;
      } else {
        nextAlt = `Synthetic figure #${slot}`;
      }
      out.push(`${attrName}="${escapeAttrValue(nextAlt)}"`);
      continue;
    }

    if (lower === 'aria-label') {
      const trimmed = rawVal.trim();
      const preserved = canonicalPreservedUiText(trimmed);
      let nextAria;
      if (preserved !== null) {
        nextAria = preserved;
      } else if (/^(?:completed|thought for|show)\s+\d+\s+steps?\b/i.test(trimmed)) {
        nextAria = 'Completed 4 steps';
      } else {
        nextAria = `Synthetic control label #${slot}`;
      }
      out.push(`${attrName}="${escapeAttrValue(nextAria)}"`);
      continue;
    }

    if (lower === 'id') {
      const safeId = rawVal === 'chat' ? 'chat' : `synthetic-node-${slot}`;
      out.push(`${attrName}="${safeId}"`);
      continue;
    }

    if (lower === 'jscontroller' || lower === 'jsaction') {
      const safeJs = containsSensitivePattern(rawVal) ? 'synthetic_action' : rawVal;
      out.push(`${attrName}="${escapeAttrValue(safeJs)}"`);
      continue;
    }

    if (!hasVal) {
      out.push(attrName);
    } else {
      out.push(`${attrName}="synthetic-attr-${slot}"`);
    }
  }

  return {
    attrString: out.length > 0 ? ' ' + out.join(' ') : '',
    classAttr,
  };
}

export function scrubGeminiDomFixture(rawHtml) {
  const normalized = String(rawHtml || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/<!--[\s\S]*?-->/g, '');

  const tokenRe = /<!DOCTYPE[^>]*>|<script\b([^>]*)>[\s\S]*?<\/script>|<style\b([^>]*)>([\s\S]*?)<\/style>|<\/([a-zA-Z][a-zA-Z0-9:-]*)\s*>|<([a-zA-Z][a-zA-Z0-9:-]*)((?:\s+[a-zA-Z_:][a-zA-Z0-9_.:-]*(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)\s*(\/?)>/gi;

  const stack = [];
  const out = [];
  let elemIdx = 0;
  let textIdx = 0;
  let lastIndex = 0;
  let m;

  const currentContext = () => ({
    inCode: stack.some(f => f.tag === 'code' || f.tag === 'pre' || f.tag === 'code-block'),
    inSource: stack.some(f => f.tag === 'source-footnote' || f.tag === 'source-inline-chip' || f.tag === 'citation-chip' || /\b(?:source-footnote|source-chip|citation-chip)\b/i.test(f.cls)),
    inTime: stack.some(f => f.tag === 'time' || /\b(?:timeline-time|date|timestamp)\b/i.test(f.cls)),
    inSparkHeader: stack.some(f => /\bthinking-header\b/i.test(f.cls)),
  });

  const pushTextChunk = rawChunk => {
    if (!rawChunk) return;
    const decoded = decodeEntities(rawChunk);
    const leadMatch = decoded.match(/^\s*/);
    const trailMatch = decoded.match(/\s*$/);
    const lead = leadMatch ? leadMatch[0] : '';
    const trail = trailMatch ? trailMatch[0] : '';
    const trimmed = decoded.trim();
    if (!trimmed) {
      out.push(rawChunk);
      return;
    }
    textIdx++;
    const slot = padSlot(textIdx);
    const synthetic = buildSyntheticProseText(trimmed, slot, currentContext());
    out.push(lead + escapeHtmlText(synthetic) + trail);
  };

  while ((m = tokenRe.exec(normalized)) !== null) {
    if (m.index > lastIndex) {
      pushTextChunk(normalized.slice(lastIndex, m.index));
    }
    lastIndex = tokenRe.lastIndex;
    const full = m[0];

    if (/^<!DOCTYPE/i.test(full)) {
      out.push('<!DOCTYPE html>');
      continue;
    }

    if (/^<script\b/i.test(full)) {
      elemIdx++;
      const { attrString } = scrubAttributeList(m[1] || '', elemIdx);
      // Strip src from scrubbed inline fixture script tags and clear body completely
      const noSrcAttrs = attrString.replace(/\s+src="[^"]*"/gi, '');
      out.push(`<script${noSrcAttrs}></script>`);
      continue;
    }

    if (/^<style\b/i.test(full)) {
      elemIdx++;
      const { attrString } = scrubAttributeList(m[2] || '', elemIdx);
      const cssBody = scrubCssStyleContent(m[3] || '');
      out.push(`<style${attrString}>${cssBody}</style>`);
      continue;
    }

    if (m[4] !== undefined) {
      const closeTagRaw = m[4];
      const closeLower = closeTagRaw.toLowerCase();
      for (let i = stack.length - 1; i >= 0; i--) {
        if (stack[i].tag === closeLower) {
          stack.length = i;
          break;
        }
      }
      out.push(`</${closeTagRaw}>`);
      continue;
    }

    const openTagRaw = m[5];
    const openLower = openTagRaw.toLowerCase();
    const rawAttrs = m[6] || '';
    const selfSlash = m[7] || '';
    elemIdx++;
    const { attrString, classAttr } = scrubAttributeList(rawAttrs, elemIdx);
    out.push(`<${openTagRaw}${attrString}${selfSlash}>`);
    if (!selfSlash && !VOID_TAGS.has(openLower)) {
      stack.push({ tag: openLower, cls: classAttr });
    }
  }

  if (lastIndex < normalized.length) {
    pushTextChunk(normalized.slice(lastIndex));
  }

  const result = out.join('');
  assertColdStartHygiene(result, 'scrubGeminiDomFixture output');
  return result;
}

function isDirectCliRun() {
  if (!process.argv[1]) return false;
  const invoked = path.resolve(process.argv[1]);
  return process.platform === 'win32'
    ? invoked.toLowerCase() === __filename.toLowerCase()
    : invoked === __filename;
}

if (isDirectCliRun()) {
  const args = process.argv.slice(2);
  let inputPath = '';
  let outPath = '';
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) {
      outPath = args[++i];
    } else if (!args[i].startsWith('-') && !inputPath) {
      inputPath = args[i];
    }
  }
  if (!inputPath) {
    console.error('Usage: node tools/scrub-dom-fixture.mjs <input.html> [--out tests/fixtures/real-dom/<name>.html]');
    process.exit(1);
  }
  const absIn = path.resolve(inputPath);
  if (!fs.existsSync(absIn)) {
    console.error(`[FAIL] Input HTML file not found: ${absIn}`);
    process.exit(1);
  }
  const raw = fs.readFileSync(absIn, 'utf8');
  const scrubbed = scrubGeminiDomFixture(raw);
  const finalOut = scrubbed.endsWith('\n') ? scrubbed : `${scrubbed}\n`;

  if (outPath) {
    const absOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(absOut), { recursive: true });
    fs.writeFileSync(absOut, finalOut, 'utf8');
    console.log(`[SCRUB OK] Wrote privacy-scrubbed Golden-DOM fixture to ${absOut} (${Buffer.byteLength(finalOut)} bytes, 0 hygiene matches).`);
  } else {
    process.stdout.write(finalOut);
  }
}
