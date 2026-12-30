# Chrome Web Store Listing — CleanRoom Session Exporter for Gemini

> Last Updated: 2026-12-30

## Store Listing

**Extension Name**
CleanRoom Session Exporter for Gemini

**Short Description** (`108 / 132` chars)
Export Gemini chats to dark-first HTML, PDF, or JSON with local Privacy Scrub and 1-click Clean-Room Handoff.

**Detailed Description**
Save complete Google Gemini conversations as clean, offline archives—and continue long chats in a fresh tab before context loss slows you down.

Key features:
Save full conversations, including expanded thinking steps, uploaded images, generated graphics, Canvas titles, and attached file badges.
Read archives comfortably offline in a calm dark-first HTML viewer with live keyword search, collapsible turn cards, a prompt index sidebar, image lightbox zoom, and code copy buttons.
Print or share low-density PDFs in dark mode for screens or switch to a black-toner grayscale Light Print layout.
Protect sensitive details before sharing with 1-click Privacy Scrub, which masks emails, phone numbers, local home folder paths, IPv4 addresses, API keys, and your own custom words right inside your browser.
Avoid context drift with a live turn and character counter and 1-click Clean-Room Handoff that prepares or launches a fresh Gemini tab with your active summary pre-filled.
The toolbar appears automatically whenever you open or switch to a chat from anywhere on Gemini—no manual page refresh needed.
Control exports from either the movable floating toolbar on Gemini or the browser toolbar popup with keyboard shortcuts (Alt+Shift+E to export HTML, Alt+Shift+H for handoff, Alt+Shift+G to toggle the toolbar).
Optionally preview and delete individual cards before uploading scrubbed HTML snapshots to CleanRoom Pro (https://share.fearthereaper.dev with a CLNRM license key and 1-day, 7-day, or 30-day auto-expiry) or your own self-hosted HTTPS share service in Settings.

How to use:
Open any Google Gemini conversation. Click the floating toolbar or the CleanRoom Exporter icon in your browser bar. Toggle Privacy Scrub on when sharing publicly, then choose HTML, PDF, JSON, or Clean-Room Handoff.

Privacy first:
All core exports and redaction run entirely inside your browser. There is no analytics, telemetry, or ad tracking. Network uploads occur only when you enter an HTTPS share URL in Settings, approve browser access for that single domain, and explicitly click Share Link.

Support:
support@fearthereaper.dev
https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues

**Category**
Productivity

**Single Purpose**
Export Google Gemini conversations locally to offline archives and launch clean continuation tabs with optional privacy redaction.

**Primary Language**
English

## Graphics & Assets

Generate all Chrome Web Store PNG assets deterministically (`24-bit RGB`, `colorType=2`, alpha stripped per Chrome Web Store upload spec) via:

```bash
node tools/generate-cws-assets.mjs
```

| Asset | Dimensions | Status | Filename |
| :--- | :--- | :--- | :--- |
| Store Icon [REQUIRED] | 128x128 PNG | Ready | `dist/chrome-mv3/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280x800 PNG (24-bit RGB) | Ready | `store-assets/cws-01-toolbar-and-handoff-1280x800.png` |
| Screenshot 2 [RECOMMENDED] | 1280x800 PNG (24-bit RGB) | Ready | `store-assets/cws-02-mv3-popup-and-privacy-scrub-1280x800.png` |
| Screenshot 3 [RECOMMENDED] | 1280x800 PNG (24-bit RGB) | Ready | `store-assets/cws-03-offline-html-archive-and-print-1280x800.png` |
| Screenshot 4 [RECOMMENDED] | 1280x800 PNG (24-bit RGB) | Ready | `store-assets/cws-04-ephemeral-hosted-share-1280x800.png` |
| Small Promo Tile [RECOMMENDED] | 440x280 PNG (24-bit RGB) | Ready | `store-assets/cws-promo-small-440x280.png` |

## Permissions Justification

| Permission | Type | Justification |
| :--- | :--- | :--- |
| `storage` | permissions | Stores user preferences locally (Privacy Scrub toggle and custom terms, PDF theme, handoff turn threshold, toolbar position, and optional custom share endpoint settings). |
| `https://gemini.google.com/*` | host_permissions | Mounts the export toolbar on Gemini chat pages, reads visible conversation content when exporting, and pre-fills the composer during a Clean-Room Handoff. |
| `https://*.googleusercontent.com/*` | host_permissions | Downloads the user's conversation images into base64 data URIs so exported HTML and PDF archives work completely offline. |
| `https://*.ggpht.com/*` | host_permissions | Downloads Google-hosted thumbnails and images embedded inside Gemini chats for offline archiving. |
| `https://*/*` | optional_host_permissions | Requested dynamically only when a user configures an HTTPS share endpoint URL and clicks Save & Grant Access. Never requested at install time. |

## Privacy & Data Use

### Data Collection
**Does the extension collect user data?** No (default exports process 100% locally in the browser; optional Hosted Share sends user-selected HTML solely to the user-configured HTTPS endpoint on explicit click).

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy
- **Canonical Web Privacy Policy URL:** `https://fearthereaper.dev/privacy/`
- **Repository Mirror:** `https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/blob/main/PRIVACY.md`

## Distribution
- **Visibility:** Public
- **Regions:** All regions

## Developer Info
- **Publisher Name:** RealFearTheReaper
- **Homepage / Official URL:** https://fearthereaper.dev
- **Support Email:** support@fearthereaper.dev
- **Support / Issue Tracker URL:** https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues
- **Source Repository:** https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter

## Version History

| Version | Date | Changes | Status |
| :--- | :--- | :--- | :--- |
| 1.7.0 | 2026-12-19 | Initial Chrome MV3 release built from shared modular codebase with Userscript `v1.7.0` (`dist/cleanroom-session-exporter-mv3-v1.7.0.zip`) | Ready for CWS Submission |
| 1.7.1 | 2026-12-22 | Preserve rich conversation formatting (Timeline, Sequence, inline Expansion definitions, source chips, attributed photos, and Elicitations follow-up cards) across HTML and PDF exports (`dist/cleanroom-session-exporter-mv3-v1.7.1.zip`) | Ready for CWS Submission |
| 1.7.2 | 2026-12-24 | Appear automatically when navigating into chats from any Gemini page without refreshing, and show accurate live character counts across the Handoff pill, tooltip, menu, and popup (`dist/cleanroom-session-exporter-mv3-v1.7.2.zip`) | Ready for CWS Submission |
| 1.8.0 | 2026-12-30 | Add Live Share Preview with selective card deletion before upload, bounded DOM-settle visible thinking capture, and stranger-safe schemaVersion 1.5 embedded session metadata (`dist/cleanroom-session-exporter-mv3-v1.8.0.zip`) | Ready for CWS Submission |
| 1.8.1 | 2026-12-30 | Fix elicitation vs citation classification, add 1-tap tool-approval stripping, sandbox Print/PDF fallback, collapsed-by-default thinking with parent auto-expand, 2-column desktop Settings with visible version, latest-turn Handoff Ready guard with metrics, and cross-window stale-PWA reload guard (`dist/cleanroom-session-exporter-mv3-v1.8.1.zip`) | Ready for CWS Submission |
| 1.8.2 | 2026-12-30 | Expand automated multi-tab, sandboxed-share, real-DOM, and unpacked extension release verification (`dist/cleanroom-session-exporter-mv3-v1.8.2.zip`) | Ready for CWS Submission |
