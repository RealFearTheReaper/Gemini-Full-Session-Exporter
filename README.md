<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/workflow-dark.svg">
  <img alt="Gemini Full Session Exporter workflow diagram" src="assets/workflow-light.svg" width="100%">
</picture>

# Gemini Full Session Exporter

Save any Google Gemini conversation in full—including Task-mode thinking steps, uploaded screenshots, generated images, Canvas chips, and attachment badges—plus avoid context-compaction drift with a live session-depth meter and 1-click Clean-Room Handoff launcher. Runs locally in your browser via Tampermonkey or Violentmonkey with zero external dependencies.

## Key Features

- **Dark-First Offline HTML Archive:** Single-file HTML with collapsible turn cards, prompt index sidebar, live keyword search, base64-embedded images with keyboard lightbox, code copy buttons, and a `65ch` reading measure.
- **Direct PDF Export (Dark or Grayscale Light):** Generates clean, paginated `64ch` PDFs through the browser's print engine. Defaults to dark mode for screen sharing, with a 1-click **Light (Print)** option tuned for black-toner printers.
- **1-Click Privacy Scrub (`Clean` Toggle):** Redacts emails, phone numbers, local home paths, API tokens/JWTs, IPv4 addresses, and custom terms across exports and instant handoff snapshots, plus optional stripping of thinking panels and timestamps.
- **Session Depth Meter & 1-Click Clean-Room Handoff (`Handoff` Pill):**
  - **Normal (`Handoff · Nt`):** Live turn counter on the floating toolbar.
  - **Amber Soft-Nudge (`>= 15` turns or `~60k` chars):** Warns before long sessions compact right before a build or publish step.
  - **Quick Menu (2 Paths):** Either insert a structured `[CLEAN-ROOM HANDOFF]` request into Gemini's composer or snapshot the goal + latest turn immediately into a fresh chat tab.
  - **Emerald Auto-Detect (`Handoff Ready`):** Detects `[CLEAN-ROOM HANDOFF]` code blocks in Gemini's reply automatically—1 click opens a fresh Gemini tab (preserving `/u/<N>/` multi-account routing), pre-fills the Quill composer, clears temporary storage once, and cleans the URL.
- **Draggable & Touch-Friendly Toolbar:** Click-and-drag on desktop, tap-and-hold (`320ms`) on touchscreens, or nudge with arrow keys on the grip handle. Double-click the grip handle (or press `Home`) to reset position.
- **WCAG 2.2 AA Ready:** Isolated Shadow DOM toolbar, custom `role="tooltip"` engine (zero native `title` attributes), visible focus rings, `44x44px` coarse-pointer touch targets, and clean reflow down to `390px` mobile screens.

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open the raw script link for 1-click install with automatic updates:
   - **[Install Gemini Full Session Exporter (`v1.5.0`)](https://raw.githubusercontent.com/RealFearTheReaper/Gemini-Full-Session-Exporter/main/gemini-full-session-exporter.user.js)**
3. Open any Google Gemini conversation and use the floating toolbar.

## Clean-Room Handoff Protocol Compatibility

Any agent or prompt outputting a fenced code block starting with `[CLEAN-ROOM HANDOFF]` (such as `epistemic-discipline` Rules 13–14 in [RealFearTheReaper/Shared_AI_Skills](https://github.com/RealFearTheReaper/Shared_AI_Skills)) turns the toolbar pill emerald (`Handoff Ready`) for 1-click continuation in a fresh tab.

## Keyboard Shortcuts & Accessibility

| Surface | Key / Gesture | Action |
| :--- | :--- | :--- |
| Floating Toolbar | `Arrow` / `Shift+Arrow` (on grip) | Nudge toolbar position (`16px` / `48px`) |
| Floating Toolbar | `Home` or double-click (on grip) | Reset toolbar to bottom-right corner |
| Floating Toolbar | `Esc` | Dismiss active tooltip, handoff menu, or settings |
| Exported HTML Archive | `/` | Focus turn search filter |
| Exported HTML Archive | `C` | Collapse or expand all turn cards |
| Exported HTML Archive | `T` | Collapse or expand all thinking panels |
| Exported HTML Archive | `Esc` | Dismiss active tooltip or image lightbox |

## License

MIT License. See [LICENSE](LICENSE).
