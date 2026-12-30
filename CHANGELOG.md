# Changelog

All notable changes to this project are documented in this file.

## [v1.8.2] - 2026-12-30

### Added
- Standalone zero-dependency Chrome MV3 unpacked extension E2E verifier (`tools/verify-mv3-extension.mjs`, run automatically by `node tools/verify.mjs`) verifying unmodified `dist/chrome-mv3` auto-injection under `require-trusted-types-for 'script'`, live `popup.html` `GFSE_PING` turn/character metrics, `chrome.storage.local` + `chrome.storage.onChanged` Privacy Scrub synchronization, `service-worker.js` dynamic host-permission gating on `POST /api/share`, and `chrome.commands` (`toggle-toolbar`) routing across Chrome 137-159+ (`Extensions.loadUnpacked` debugging pipes) and Chromium (`--load-extension`).
- Maintainer-only Privacy-Scrubbed Golden-DOM Fixture Harvester (`tools/scrub-dom-fixture.mjs`) and committed Angular/Closure Task-turn fixture (`tests/fixtures/real-dom/gemini-angular-task-turn.html`) preserving 100% of custom elements, `_ngcontent-*`/`_nghost-*` tokens, `jsname`, `role`, `aria-*`, and `data-test-id` attributes while replacing all prose, code, URLs, scripts, and media with deterministic idempotent synthetic tokens and `1x1` neutral SVG data URIs.
- Automated UI gates in `tools/verify-ui-gates.mjs` covering 2-tab cross-window native `StorageEvent` stale-version reload prompts, MV3 context-invalidation **Reload Tab** prompts, opaque-origin (`window.origin === 'null'`) hosted-share `Content-Security-Policy: sandbox` archive serving (`/archive-sandboxed.html`) with native `window.print()` blocking and `#printNotice` fallback, Share Preview default-collapsed thinking and `.spm-body` capture-phase scroll tooltip dismissal, and Trusted-Types Golden-DOM replay.

### Changed
- Consolidated Cold-Start Stranger hygiene rules between `tools/verify.mjs` and `tools/scrub-dom-fixture.mjs`, adding `tests/fixtures` to the repository hygiene scan and expanding `tests/exporter.test.mjs` with fixture scrubber idempotency and opaque-origin archive runtime regression tests.

### Fixed
- Fixed `extractModelTurn` plain-text extraction (`extractCleanTurnPlainText`) so remote-tool approval buttons (`Don't allow`, `Allow once`, `Allow for this chat`), Material icon ligatures, and inline `<style>` blocks inside `<message-content>` no longer leak into exported HTML `.turn-preview` summaries or JSON `plainText`.
- Added `chrome.storage.onChanged` synchronization in `src/mv3-popup.js` so an open extension popup stays in sync when **Privacy Scrub** or **Share Expiry** changes from the floating toolbar or background storage.

## [v1.8.1] - 2026-12-30

### Added
- Cross-window stale-session version guard (`src/core/15-boot-lifecycle.js` and `compareSemver` / `syncActiveVersionStamp` in `00-constants-and-prefs.js`) showing a 1-click **Reload for vX.Y.Z** (or **Reload Tab** if MV3 runtime context invalidates) amber action when an unrefreshed PWA window lags behind a newer installed version.
- Hosted-sandbox **Print / PDF** fallback notice (`#printNotice`) in standalone HTML archives when `beforeprint` does not fire within `240ms` under `CSP sandbox` without `allow-modals`, instructing `Ctrl+P` / `Cmd+P` with dismiss button and `Escape` support.
- 1-tap **Strip Tool Approvals (N)** filter button inside **Preview Before Sharing** (`findToolApprovalTurnIndices`) to remove boilerplate remote-task approval prompt pairs in one undoable click.
- **3. Launch Earlier Handoff Block** option in the Handoff quick menu when a `[CLEAN-ROOM HANDOFF]` block exists in an earlier model turn after conversation continued.
- Visible `v1.8.1` pill in the **Export Settings** header and tooltip, plus Spark tool/thinking step soft-nudge (`>= 80` steps) in the Handoff meter.

### Changed
- Split `src/core/11-handoff-and-share.js` into `11-export-and-share.js` and `11b-handoff-engine.js`, and moved SPA/boot lifecycle + version guard out of `14-toolbar-ui.js` into `15-boot-lifecycle.js` to stay comfortably under the 600-line module ceiling.
- Widened desktop **Export Settings** (`>= 720px`) into a zero-scroll 2-column grid while keeping `390x844` mobile single-column with zero overflow.
- Defaulted archive and Share Preview thinking panels to collapsed (`Expand Thinking`), auto-opening collapsed parent Gemini cards when clicking **Expand Thinking**.
- Upgraded `.lmdx-elicitation-card` copy affordance to `Copy prompt ↳` -> `✓ Copied prompt` (stripping interactive prompt chrome cleanly in PDF exports) and added concise tooltip text to unlinked `.source-chip` spans with overflow-safe wrapping.
- Disabled `HTML` / `Share` / `PDF` / `JSON` via `aria-disabled="true"` with an explanatory tooltip on empty `0`-turn `/app` home screens while keeping custom tooltips accessible on hover and focus.
- Preserved live turn count, compact character count, and Spark step count inside the emerald **Handoff Ready** tooltip on both the toolbar and MV3 popup.
- Updated Share helper text in **Export Settings** to mention **Preview Before Sharing** before uploading to `POST /api/share`.

### Fixed
- Fixed `isSourceChipElement` substring bug where `[class*="citation" i]` matched `"elicitation-item"`, demoting live Gemini `<elicitations>` pills into inert `.source-chip` spans.
- Excluded tool-approval buttons (`Don't allow`, `Allow once`, `Allow for this chat`, `Always allow`, `Deny`, `Take over task`) from elicitation serialization and stripped dead approval buttons during HTML export.
- Restricted emerald 1-click **Handoff Ready** strictly to `[CLEAN-ROOM HANDOFF]` blocks inside the latest model turn with no subsequent user turn.
- Suppressed redundant `.turn-preview` tooltips on open archive/preview cards and dismissed all active tooltips immediately on `scroll` and `wheel`.

## [v1.8.0] - 2026-12-30

### Added
- Live Share Preview modal (`src/core/10a-share-preview-styles.js` and `src/core/10b-share-preview-modal.js`) opened before any Share upload so users can delete individual cards, remove User + Gemini pairs in 1 click, batch-select with `Shift+Click` (`Remove Selected`, `Keep Only Selected`, `Clear Selection`), undo (`Ctrl/Cmd+Z`), restore all or individual removed cards, toggle Privacy Scrub and Thinking live, download the edited HTML locally, and upload only the kept cards with renumbered turn indices and Prompt Index links.
- Bounded DOM-settle polling (up to 1800ms) and scroll-into-view expansion across Spark Task-mode, standard Chat-mode, and nested step disclosures with symmetric LIFO collapse restoration.
- Structured `schemaVersion: "1.5"` session and per-turn metadata (`thoughtSteps`, `toolStepCount`, `thoughtStepCount`, `estimatedToolRounds`, `conversationId`, `routeKind`, `surfaceMode`, `modelLabel`, content counts, follow-up labels, and audit flags) embedded inside non-scrubbed standalone HTML archives as `<script type="application/json" id="gfse-session-telemetry">` (omitted automatically when Privacy Scrub is active).

### Changed
- `Share` now expands and extracts thinking steps into memory before opening the preview dialog so Thinking panels can be toggled live without re-scraping the page.
- Local `HTML`, `JSON`, and `PDF` exports now display `thoughts stripped (Clean)` in the toolbar status when latched Privacy Scrub strips thinking panels.
- Updated `tools/build.mjs` to remove older `dist/cleanroom-session-exporter-mv3-v*.zip` bundles during builds.

### Fixed
- Fixed standard thinking panels hardcoding `thoughtsStepCount: 0` instead of counting visible thought blocks and direct text nodes.
- Replaced the blind 220ms sleep on Spark thinking blocks with content-mount and stability polling.

## [v1.7.2] - 2026-12-24

### Added
- Origin-wide Gemini matching (`https://gemini.google.com/*`) in both the userscript header and MV3 `content_scripts` so starting on root `/`, `/u/0/`, or sidebar pages never requires a manual browser refresh before navigating into a chat (MV3 `permissions` remain `["storage"]` only).
- SPA route visibility gating with eager mount, `AbortController` listener cleanup on remounts, `history.pushState`/`replaceState`, `popstate`, `hashchange`, `navigation.navigatesuccess`, and a 1.5s visible-tab self-healing watchdog.
- Compact character formatting (`formatCompactChars`: exact under `1,000`, 1-decimal `~X.Xk` through `99.9k`, integer `~Xk` above) plus a `WeakMap`-cached contiguous-window virtual-scroll ledger so `infinite-scroller` virtualization never drops earlier turns from live counts.
- `skipActionChrome` option on `extractCleanUiText` so live session measurement strips inline `<style>`, `<script>`, `<template>`, icon ligatures, hidden labels, and action-footer chrome while preserving prose, code, and inline `<Expansion>` terms.

### Fixed
- Fixed inflated character counts on the `Handoff` pill, hover tooltip, and Handoff menu caused by raw `textContent` including embedded widget CSS and action chrome.
- Fixed stale `Handoff` tooltips and open menus by refreshing on `pointerenter`/`focus`, observing `characterData` mutations with a 350ms throttle, and updating active tooltips and open Handoff summaries in place.
- Updated the MV3 popup status pill tooltip to report live turn and compact character counts.

## [v1.7.1] - 2026-12-22

### Added
- Rich Gemini component preservation in HTML and PDF exports for chronological `<Timeline>` tracks, numbered `<Sequence>` steppers, inline `<Expansion>` term definitions (with WCAG 2.2 SC 1.4.13 hover, focus, and tap tooltips), inline source attribution pills (`<source-footnote>`), copyable closing `<ElicitationsGroup>` and `<FollowUp>` prompt cards, and checklist checkboxes.
- Non-blocking `harvestInlineExpansions` pass during export to capture live inline term definitions before serialization while keeping Privacy Scrub coverage across hidden definition text and follow-up cards.
- Sandbox-safe clipboard fallback (`execCommand('copy')`) inside standalone HTML archives so code and follow-up prompt copy buttons work inside `sandbox allow-scripts` hosted share viewers.

### Fixed
- Fixed inline `<button>` stripping in `05-html-serializer.js` that deleted `<Expansion>` specialist terms out of mid-sentence prose.
- Fixed adjacent block `<div>` unwrapping that concatenated `<Timeline>` milestone titles and dates without spacing (`Title1993-2000`) and stripped the vertical dotted timeline rail.
- Fixed `<button>`-wrapped inline figures dropping visible `Source:` attribution captions and falsely retaining `, AI generated` `alt` suffixes on sourced web photos, and centered inline figures naturally within the `65ch` prose column instead of stretching small photos to `100%` container width.

## [v1.7.0] - 2026-12-19

### Added
- Modular zero-dependency `src/` architecture with deterministic `tools/build.mjs` compiler outputting both the free MIT userscript (`gemini-full-session-exporter.user.js`) and a Chrome Manifest V3 extension (`dist/chrome-mv3/` + `dist/cleanroom-session-exporter-mv3-v1.7.0.zip`).
- Chrome MV3 extension (`CleanRoom Session Exporter for Gemini`) with minimal permissions (`storage` only, narrow Gemini/Google image `host_permissions`, dynamic `optional_host_permissions: ["https://*/*"]`), background `service-worker.js` for CORS image base64 fetching and `POST /api/share`, dark-first OKLCH popup (`popup.html` / `popup.js`), and keyboard shortcuts (`Alt+Shift+E`, `Alt+Shift+H`, `Alt+Shift+G`).
- Optional `X-License-Key` header field in both the floating toolbar Settings popover and MV3 popup Hosted Share settings alongside `Authorization: Bearer` and `1d | 7d | 30d | Never` expiry.
- Deterministic pure-Node PNG icon generator (`16`, `32`, `48`, `128` px) and deterministic ZIP writer.
- Unit test suite (`tests/exporter.test.mjs`), Cold-Start Stranger hygiene scanner (`tools/verify.mjs`), zero-dependency headless Chrome CDP UI gate suite (`tools/verify-ui-gates.mjs`), Node 24 CI workflow (`.github/workflows/ci.yml`), `PRIVACY.md`, and `CHROMEWEBSTORE.md`.

### Changed
- Split the 4,394-line userscript monolith into focused `src/platform/`, `src/meta/`, and `src/core/` modules (`<= 502` lines each) behind a shared `PlatformAdapter` contract.
- Updated `README.md` to `v1.7.0` with install instructions for both the Userscript and Chrome MV3 extension.

### Fixed
- Tightened mobile toolbar viewport margin (`calc(100vw - 24px)`) and added `44x44px` coarse-pointer sizing on checkboxes and text inputs inside the settings popover.
- Switched archive tooltip hover listeners to `pointerover`/`pointerout` to match the Shadow DOM toolbar behavior.

## [v1.6.1] - 2026-12-16

### Added
- 1-tap **Share Expiry** pill bar (1d | 7d | 30d | Never) in Export Settings under HTML Share Endpoint, persisted in local Tampermonkey storage and sent as ttl_days on POST /api/share.
- Live expiry badge in the Share button tooltip and post-upload status confirmation.
## [v1.6.0] - 2026-12-16

### Added
- 1-click **Share** toolbar button next to **HTML** (and Tampermonkey menu command) that builds the standalone dark-first HTML archive (honoring **Privacy Scrub**), uploads it to a user-configured POST /api/share endpoint via GM_xmlhttpRequest, copies the live link to the clipboard, and shows an **Open Link** action button.
- **HTML Share Endpoint** section in the Settings popover for configuring **Service Base URL** and masked **Upload Bearer Token** in local Tampermonkey storage (GM_setValue, never synced to GitHub), plus scrollable popover overflow protection.
## [v1.5.0] - 2026-12-15

### Added
- Live **Session Depth Meter & 1-Click Clean-Room Handoff** (`Handoff` toolbar button + settings controls):
  - Displays turn count (`Handoff · Nt`) and switches to amber soft-nudge at configurable turn (`15` default) or character (`60k`) thresholds before compaction degrades accuracy.
  - Quick menu offering **1. Ask Gemini to Draft Handoff** (inserts structured `[CLEAN-ROOM HANDOFF]` prompt into composer) and **2. Instant Snapshot -> Open Fresh Chat**.
  - Automatic emerald **Handoff Ready** detection on `[CLEAN-ROOM HANDOFF]` code blocks with 1-click new-tab launch (`GM_setValue` / `localStorage` handoff, `/u/<N>/app` multi-account preservation, automatic Quill `rich-textarea` pre-fill, one-time storage clear, and `history.replaceState` URL cleanup).

### Fixed
- Fixed `buildInstantDomSnapshotPrompt()` calling undefined `scrubString()` instead of `scrubText()` when Privacy Scrub (`Clean`) is active.
- Enlarged `.drag-handle` width under `@media (pointer: coarse)` from `34px` to `44px` so every touch target satisfies `>= 44x44px`.
- Switched Shadow DOM tooltip listeners to `pointerover`/`pointerout`, moved `Escape` dismissal to `document`, and suppressed toolbar tooltips whenever a popover is open so tooltips never obscure popover buttons.
- Raised `.popover` opacity to `0.98` for crisp legibility over bright chat bubbles.

## [v1.4.0] - 2026-12-06

### Added
- 1-click `Clean` Privacy Scrub toggle and Settings popover (`custom redaction terms`, strip thinking panels, strip clock timestamps/URLs).
- Direct PDF export with dark-first `64ch` reading layout and Light (Print) grayscale/black-toner option.
- Click-and-drag (desktop), tap-and-hold (touchscreen), and keyboard arrow repositioning with viewport clamping and `localStorage` persistence.
- Custom WCAG 2.2 SC 1.4.13 tooltip engine across both the Shadow DOM toolbar and exported HTML archive.
- Responsive mobile/tablet layout (`390px` zero-overflow support, `44x44px` coarse-pointer touch targets, mobile prompt index drawer).

### Changed
- Tightened exported HTML and PDF prose reading measure to `64-65ch` with `1.68` line-height and wider paragraph spacing.
- Upgraded floating toolbar to Shadow DOM isolation with OKLCH color tokens and non-blocking inline status feedback.

### Fixed
- Prevented `will-change: transform` from trapping `position: fixed` tooltips off-screen.
- Guarded `localStorage` reads/writes against `SecurityError` on `file://` and restricted frames.
- Replaced `break-inside: avoid` on tall `.turn` cards in print mode so long responses paginate cleanly.
