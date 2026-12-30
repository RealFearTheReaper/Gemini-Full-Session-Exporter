# Privacy Policy for CleanRoom Session Exporter for Gemini

Last updated: 2026-12-30

Canonical web policy: [fearthereaper.dev/privacy](https://fearthereaper.dev/privacy/)

CleanRoom Session Exporter for Gemini (Chrome Manifest V3 extension and companion userscript) processes your conversations **100% locally in your browser by default**. We do not operate a tracking server, collect analytics, sell data, or display ads.

## What Data Is Processed Locally

When you click **Export HTML**, **Export PDF**, **Export JSON**, or **Clean-Room Handoff**, the extension reads the visible conversation on `gemini.google.com` inside your browser to build the output file or copy your handoff prompt to the next tab. All redaction performed by **Privacy Scrub (Clean)** runs locally on your device.

## What Settings Are Stored

The extension saves your preferences locally in `chrome.storage.local` (or userscript manager storage for the `.user.js` edition):

- Privacy Scrub toggle, strip-thinking option, strip-timestamps option, and your custom redaction word list.
- PDF theme choice (`dark` or `light`).
- Clean-Room Handoff turn threshold and toolbar visibility/position.
- Optional **Hosted Share** configuration: your chosen Service Base URL, Upload Bearer Token, optional Pro License Key (`X-License-Key`), and link expiry (`1d`, `7d`, `30d`, or `Never` on self-hosted servers).

These settings stay on your device and are never synced by this extension to the developer.

## Network Transmission (Explicit User Action Only)

- **Default exports (`HTML`, `PDF`, `JSON`, `Clean-Room Handoff`):** Zero conversation text is sent to any external server.
- **Image embedding:** When building an offline HTML or PDF export, embedded images hosted on Google image domains (`*.googleusercontent.com`, `*.ggpht.com`) are fetched directly by your browser to inline them into your local file.
- **Hosted Share (`Share Link` button):** Clicking **Share** / **Share Link** first opens a local **Live Share Preview** dialog inside your browser so you can remove cards or toggle **Privacy Scrub** / **Thinking** before any upload happens. Only after you click **Upload & Copy Link** does the extension send the curated HTML archive (omitting embedded session metadata and conversation IDs when Privacy Scrub is enabled) to your configured HTTPS endpoint with your `Authorization` or `X-License-Key` header and `ttl_days` expiry. Chrome prompts you to grant host access exclusively for that single origin before any upload occurs.

## Third-Party Services & Tracking

This extension does not include analytics, telemetry, crash reporting, advertising SDKs, or third-party trackers.

## Data Retention and Deletion

- Local settings remain until you clear them in the popup or uninstall the extension.
- Hosted Share snapshots are stored and expired according to the retention policy of the HTTPS endpoint you configured. On CleanRoom Pro (`https://share.fearthereaper.dev`), uploaded snapshots enforce mandatory ephemeral expiry (`1d`, `7d`, or `30d`, `<= 5 MiB`) and are automatically deleted upon expiration (`HTTP 410 Gone`).

## Changes to This Policy

Material updates to this policy will be published at `https://fearthereaper.dev/privacy/` and in this repository's `PRIVACY.md` alongside a changelog entry.

## Contact

For privacy questions or reports, email `support@fearthereaper.dev` or open an issue at [github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues](https://github.com/RealFearTheReaper/Gemini-Full-Session-Exporter/issues).
