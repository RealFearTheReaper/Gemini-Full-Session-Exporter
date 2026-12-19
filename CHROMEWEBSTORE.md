# Chrome Web Store Listing — CleanRoom Session Exporter for Gemini

> Last Updated: 2026-12-19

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
Avoid context drift with a live turn counter and 1-click Clean-Room Handoff that prepares or launches a fresh Gemini tab with your active summary pre-filled.
Control exports from either the movable floating toolbar on Gemini or the browser toolbar popup with keyboard shortcuts (Alt+Shift+E to export HTML, Alt+Shift+H for handoff, Alt+Shift+G to toggle the toolbar).
Optionally connect your own HTTPS share service in Settings to upload scrubbed HTML snapshots and copy a link with selectable expiry (1 day, 7 days, 30 days, or permanent).

How to use:
Open any Google Gemini conversation. Click the floating toolbar or the CleanRoom Exporter icon in your browser bar. Toggle Privacy Scrub on when sharing publicly, then choose HTML, PDF, JSON, or Clean-Room Handoff.

Privacy first:
All core exports and redaction run entirely inside your browser. There is no analytics, telemetry, or ad tracking. Network uploads occur only when you enter your own HTTPS share URL, approve browser access for that single domain, and explicitly click Share Link.

Support:
https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues

**Category**
Productivity

**Single Purpose**
Export Google Gemini conversations locally to offline archives and launch clean continuation tabs with optional privacy redaction.

**Primary Language**
English

## Graphics & Assets

| Asset | Dimensions | Status | Filename |
| :--- | :--- | :--- | :--- |
| Store Icon [REQUIRED] | 128×128 PNG | ✅ Ready | `dist/chrome-mv3/icons/icon-128.png` |
| Screenshot 1 [REQUIRED] | 1280×800 | ⬜ Capture from live Gemini tab before upload | |
| Screenshot 2 [RECOMMENDED] | 1280×800 | ⬜ Popup + Privacy Scrub view | |
| Screenshot 3 [RECOMMENDED] | 1280×800 | ⬜ Generated dark-first HTML archive | |

## Permissions Justification

| Permission | Type | Justification |
| :--- | :--- | :--- |
| `storage` | permissions | Stores user preferences locally (Privacy Scrub toggle and custom terms, PDF theme, handoff turn threshold, toolbar position, and optional custom share endpoint settings). |
| `https://gemini.google.com/*` | host_permissions | Mounts the export toolbar on Gemini chat pages, reads visible conversation content when exporting, and pre-fills the composer during a Clean-Room Handoff. |
| `https://*.googleusercontent.com/*` | host_permissions | Downloads the user's conversation images into base64 data URIs so exported HTML and PDF archives work completely offline. |
| `https://*.ggpht.com/*` | host_permissions | Downloads Google-hosted thumbnails and images embedded inside Gemini chats for offline archiving. |
| `https://*/*` | optional_host_permissions | Requested dynamically only when a user configures their own HTTPS share endpoint URL and clicks Save & Grant Access. Never requested at install time. |

## Privacy & Data Use

### Data Collection
**Does the extension collect user data?** No (developer collects zero data; optional upload sends user-selected HTML solely to the user's own configured HTTPS endpoint on explicit click).

### Data Use Certification
- [x] Data is NOT sold to third parties
- [x] Data is NOT used for purposes unrelated to the extension's core functionality
- [x] Data is NOT used for creditworthiness or lending purposes

## Privacy Policy
`https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/blob/main/PRIVACY.md`

## Distribution
- **Visibility:** Public
- **Regions:** All regions

## Developer Info
- **Publisher Name:** RealFearTheReaper
- **Support URL:** https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues
- **Homepage URL:** https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter

## Version History

| Version | Date | Changes | Status |
| :--- | :--- | :--- | :--- |
| 1.7.0 | 2026-12-19 | Initial Chrome MV3 release built from shared modular codebase with Userscript `v1.7.0` | Draft |
