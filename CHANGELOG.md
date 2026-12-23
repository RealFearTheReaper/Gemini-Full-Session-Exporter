# Changelog

All notable changes to this project are documented in this file.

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
