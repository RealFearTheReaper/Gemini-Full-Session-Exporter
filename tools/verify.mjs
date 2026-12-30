#!/usr/bin/env node
/**
 * Unified verification runner for Gemini Full Session Exporter (v1.7.0+):
 *   1. Build freshness check (`node tools/build.mjs --check`)
 *   2. Cold-Start Stranger hygiene scan (blocks personal paths/usernames/token literals)
 *   3. Unit tests (`node --test tests/exporter.test.mjs`)
 *   4. Headless Chrome CDP UI Gates 1-6 (`node tools/verify-ui-gates.mjs`)
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const REPO_DIR = path.resolve(path.dirname(__filename), '..');

const args = process.argv.slice(2);
const skipUi = args.includes('--skip-ui');
let outDir = '';
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out-dir' && args[i + 1]) outDir = args[++i];
}

function runStep(label, cmdArgs) {
  console.log(`\n=== [VERIFY] ${label} ===`);
  execFileSync(process.execPath, cmdArgs, { cwd: REPO_DIR, stdio: 'inherit' });
}

function collectFiles(relPath, acc = []) {
  const full = path.join(REPO_DIR, relPath);
  if (!fs.existsSync(full)) return acc;
  const stat = fs.statSync(full);
  if (stat.isFile()) {
    acc.push({ rel: relPath.replace(/\\/g, '/'), full });
    return acc;
  }
  for (const name of fs.readdirSync(full)) {
    if (name === '.git' || name === 'node_modules') continue;
    collectFiles(path.join(relPath, name), acc);
  }
  return acc;
}

function runHygieneScan() {
  console.log('\n=== [VERIFY] Cold-Start Stranger hygiene scan ===');
  const targets = [
    'src', 'tools', 'tests', '.github',
    'dist/chrome-mv3', 'gemini-full-session-exporter.user.js',
    'README.md', 'CHANGELOG.md', 'PRIVACY.md', 'CHROMEWEBSTORE.md',
  ];
  const files = targets.flatMap(t => collectFiles(t));
  const forbidden = [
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
  const violations = [];
  for (const f of files) {
    if (/\.(png|jpg|jpeg|webp|zip|ico)$/i.test(f.rel)) continue;
    const text = fs.readFileSync(f.full, 'utf8');
    for (const rule of forbidden) {
      if (rule.re.test(text)) {
        violations.push(`${f.rel}: matched ${rule.name}`);
      }
    }
  }
  if (violations.length > 0) {
    throw new Error(`[HYGIENE FAIL]\n- ${violations.join('\n- ')}`);
  }
  console.log(`[HYGIENE OK] Scanned ${files.length} files, 0 personal paths or secret literals.`);
}

runStep('Build freshness check', ['tools/build.mjs', '--check']);
runHygieneScan();
runStep('Unit tests (node --test)', ['--test', 'tests/exporter.test.mjs']);
if (!skipUi) {
  const uiArgs = ['tools/verify-ui-gates.mjs'];
  if (outDir) uiArgs.push('--out-dir', outDir);
  runStep('Chrome CDP UI Gates 1-6', uiArgs);
}
console.log('\n[VERIFY PASS] All checks passed.');
