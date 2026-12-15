<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/workflow-dark.svg">
  <img alt="Gemini Full Session Exporter workflow diagram" src="assets/workflow-light.svg" width="100%">
</picture>

# Gemini Full Session Exporter

Save any Google Gemini conversation in full—including Task-mode thinking steps, uploaded screenshots, generated images, Canvas chips, and attachment badges. Runs locally in your browser via Tampermonkey or Violentmonkey with zero external dependencies.

## Key Features

- **Dark-First Offline HTML Archive:** Single-file HTML with collapsible turn cards, prompt index sidebar, live keyword search, base64-embedded images with keyboard lightbox, code copy buttons, and a `65ch` reading measure.
- **Direct PDF Export (Dark or Grayscale Light):** Generates clean, paginated `64ch` PDFs through the browser's print engine. Defaults to dark mode for screen sharing, with a 1-click **Light (Print)** option tuned for black-toner printers.
- **1-Click Privacy Scrub (`Clean` Toggle):** Redacts emails, phone numbers, local home paths, API tokens/JWTs, IPv4 addresses, and custom terms, plus optional stripping of thinking panels and timestamps.
- **Draggable & Touch-Friendly Toolbar:** Click-and-drag on desktop, tap-and-hold (`320ms`) on touchscreens, or nudge with arrow keys on the grip handle. Double-click the grip handle (or press `Home`) to reset position.
- **WCAG 2.2 AA Ready:** Isolated Shadow DOM toolbar, custom `role="tooltip"` engine (zero native `title` attributes), visible focus rings, `44x44px` touch targets, and clean reflow down to `390px` mobile screens.

## Installation

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Open the raw script link for 1-click install with automatic updates:
   - **[Install Gemini Full Session Exporter (`v1.4.0`)](https://raw.githubusercontent.com/RealFearTheReaper/Gemini-Full-Session-Exporter/main/gemini-full-session-exporter.user.js)**
3. Open any Google Gemini conversation and use the floating toolbar.

## Keyboard Shortcuts (Exported HTML Archive)

| Key | Action |
| :--- | :--- |
| `/` | Focus turn search filter |
| `C` | Collapse or expand all turn cards |
| `T` | Collapse or expand all thinking panels |
| `Esc` | Dismiss active tooltip or image lightbox |

## License

MIT License. See [LICENSE](LICENSE).
