<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/workflow-dark.svg">
  <img alt="Gemini Full Session Exporter workflow diagram" src="assets/workflow-light.svg" width="100%">
</picture>

# Gemini Full Session Exporter

Save any Google Gemini conversation in full—thinking steps, timelines, steppers, inline term definitions, source chips, attributed photos, follow-up cards, Canvas chips, and file badges—as a clean offline archive. Preview and delete cards before sharing links, and switch to a fresh tab before long chats lose context using the live clean character meter and 1-click Clean-Room Handoff. Runs 100% locally in your browser with zero external dependencies, shipped as both a **Userscript** and a **Chrome Manifest V3 extension** (`v1.8.2`).

## Install

### Option 1: Userscript (Tampermonkey, Violentmonkey, or any GM-compatible manager)

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open the raw script link for 1-click install and updates:
   - **[Install Gemini Full Session Exporter (`v1.8.2`)](https://raw.githubusercontent.com/RealFearTheReaper/Gemini-Full-Session-Exporter/main/gemini-full-session-exporter.user.js)**
3. Open any Google Gemini chat and use the floating toolbar.

### Option 2: Chrome Manifest V3 Extension (`CleanRoom Session Exporter for Gemini`)

1. Download `dist/cleanroom-session-exporter-mv3-v1.8.2.zip` (unzip it) or use the `dist/chrome-mv3/` folder from this repository.
2. Open `chrome://extensions`, toggle **Developer mode** on (top-right), click **Load unpacked**, and select `dist/chrome-mv3/`.
3. Pin **CleanRoom Exporter** from the Chrome toolbar puzzle menu for 1-click exports, Privacy Scrub toggling, and optional Hosted Share settings.

Chrome Web Store submission metadata lives in [CHROMEWEBSTORE.md](CHROMEWEBSTORE.md), and the plain-English privacy policy is in [PRIVACY.md](PRIVACY.md).

## Key Features

- **Dark-First Offline HTML Archive:** Single-file HTML with collapsible turn cards, prompt index sidebar, live keyword search, base64-embedded images with keyboard lightbox, code copy buttons, and a `65ch` reading measure.
- **Direct PDF Export (Dark or Grayscale Light):** Generates clean, paginated `64ch` PDFs through the browser's print engine. Defaults to dark mode for screens, with a 1-click **Light (Print)** option tuned for black-toner printers.
- **1-Click Privacy Scrub (`Clean` Toggle):** Redacts emails, phone numbers, local home paths, API tokens/JWTs, IPv4 addresses, and custom words locally across exports and instant handoff snapshots, plus optional stripping of thinking panels and timestamps.
- **Session Depth Meter & 1-Click Clean-Room Handoff (`Handoff` Pill):**
  - **Normal (`Handoff · Nt · ~X.Xk`):** Live turn and clean character counter (excluding widget styles and footer chrome) on the floating toolbar, tooltip, menu, and extension popup, retaining earlier turns across virtual scrolling.
  - **Origin-Wide SPA Self-Healing Mount:** Loads across the full Gemini origin so launching from root or sidebar views reveals the toolbar automatically on client-side chat navigation without a manual refresh.
  - **Amber Soft-Nudge (`>= 15` turns or `~60k` chars):** Warns before long sessions compact right before a build or publish step.
  - **Quick Menu (2 Paths):** Insert a structured `[CLEAN-ROOM HANDOFF]` request into Gemini's composer, or snapshot the goal plus latest turn directly into a fresh tab.
  - **Emerald Auto-Detect (`Handoff Ready`):** Detects `[CLEAN-ROOM HANDOFF]` code blocks automatically—1 click opens a fresh Gemini tab (preserving `/u/<N>/` multi-account routing), pre-fills the composer, clears temporary storage once, and cleans the URL.
- **Optional Hosted Share With Live Preview (`Share`):** Opens an isolated preview dialog before any upload occurs so you can delete individual cards, remove a prompt and reply pair in 1 click, `Shift+Click` to batch remove or keep only selected cards, undo (`Ctrl/Cmd+Z`), and toggle **Privacy Scrub** or **Thinking** live. Connect your own HTTPS `POST /api/share` service with optional `Authorization: Bearer` token, optional `X-License-Key` header, and 1-tap expiry (`1d` | `7d` | `30d` | `Never`). The MV3 extension requests host access only for the single HTTPS origin you configure.
- **Structured Session Metadata (`schemaVersion: 1.5`):** JSON exports and non-scrubbed standalone HTML archives embed compact session metadata (route, surface mode, visible model label, per-turn tool/thought steps, estimated tool rounds, media/code/table counts, and follow-up labels) with zero base64 image duplication. Enabling **Privacy Scrub** omits this embedded script block and clears conversation IDs automatically.
- **Draggable, Touch-Friendly & WCAG 2.2 AA Ready:** Isolated Shadow DOM toolbar, custom `role="tooltip"` engine (zero native `title` attributes), visible focus rings, `44x44px` coarse-pointer touch targets, and clean reflow down to `390px` mobile screens.

## Keyboard Shortcuts & Accessibility

| Surface | Key / Gesture | Action |
| :--- | :--- | :--- |
| Chrome MV3 Extension | `Alt+Shift+E` | Export active Gemini session as offline HTML |
| Chrome MV3 Extension | `Alt+Shift+H` | Start Clean-Room Handoff in a fresh Gemini tab |
| Chrome MV3 Extension | `Alt+Shift+G` | Show or hide the floating export toolbar |
| Floating Toolbar | `Arrow` / `Shift+Arrow` (on grip) | Nudge toolbar position (`16px` / `48px`) |
| Floating Toolbar | `Home` or double-click (on grip) | Reset toolbar to bottom-right corner |
| Floating Toolbar | `Esc` | Dismiss active tooltip, handoff menu, or settings |
| Exported HTML Archive | `/` | Focus turn search filter |
| Exported HTML Archive | `C` | Collapse or expand all turn cards |
| Exported HTML Archive | `T` | Collapse or expand all thinking panels |
| Exported HTML Archive | `Esc` | Dismiss active tooltip or image lightbox |

## Clean-Room Handoff Protocol Compatibility

Any agent or prompt outputting a fenced code block starting with `[CLEAN-ROOM HANDOFF]` (such as `epistemic-discipline` Rules 13–14 in [RealFearTheReaper/Shared_AI_Skills](https://github.com/RealFearTheReaper/Shared_AI_Skills)) turns the toolbar pill emerald (`Handoff Ready`) for 1-click continuation in a fresh tab.

## Build & Verify From Source (Zero npm Dependencies)

Requires Node.js 20+ (CI runs Node.js 24).

```bash
# Build both gemini-full-session-exporter.user.js and dist/chrome-mv3/ + ZIP
node tools/build.mjs

# Verify committed build outputs are byte-reproducible and up to date
node tools/build.mjs --check

# Run full verification (build check, hygiene scan, unit tests, Chrome CDP UI gates, MV3 unpacked E2E)
node tools/verify.mjs

# Maintainer-only: scrub a raw DOM capture into a zero-PII regression fixture
node tools/scrub-dom-fixture.mjs raw-capture.html --out tests/fixtures/real-dom/sample.html
```

## Privacy

Default exports (`HTML`, `PDF`, `JSON`, and `Clean-Room Handoff`) run strictly in your browser with zero analytics, telemetry, or ad tracking. See [PRIVACY.md](PRIVACY.md).

## License

MIT License. See [LICENSE](LICENSE).
