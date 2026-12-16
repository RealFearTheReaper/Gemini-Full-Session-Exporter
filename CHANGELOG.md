# Changelog

All notable changes to this project are documented in this file.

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