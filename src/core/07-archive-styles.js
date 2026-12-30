  // =========================================================================
  // 7. Standalone Offline HTML Archive Styles (Dark-First, 65ch, Grayscale-Safe Print)
  // =========================================================================

  function getStandaloneArchiveCss() {
    return `
  :root {
    color-scheme: dark;
    --bg: oklch(0.155 0.012 255);
    --surface: oklch(0.195 0.014 255);
    --surface-2: oklch(0.235 0.016 255);
    --surface-float: oklch(0.25 0.018 255);
    --surface-user: oklch(0.22 0.026 250);
    --surface-thought: oklch(0.18 0.016 285);
    --border: oklch(0.32 0.015 255);
    --border-thought: oklch(0.37 0.042 285);
    --text: oklch(0.91 0.008 255);
    --text-muted: oklch(0.73 0.015 255);
    --accent: oklch(0.74 0.14 240);
    --accent-thought: oklch(0.77 0.12 295);
    --code-bg: oklch(0.13 0.012 255);
    --shadow: 0 8px 28px rgba(0, 0, 0, 0.35);
    --radius: 12px;
    --measure: 65ch;
    --font-sans: system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
    --font-mono: ui-monospace, "Cascadia Code", "Fira Code", Consolas, monospace;
  }

  [data-theme="light"] {
    color-scheme: light;
    --bg: oklch(0.975 0.004 255);
    --surface: oklch(1 0 0);
    --surface-2: oklch(0.955 0.007 255);
    --surface-float: oklch(0.21 0.016 255);
    --surface-user: oklch(0.955 0.02 245);
    --surface-thought: oklch(0.965 0.014 290);
    --border: oklch(0.84 0.012 255);
    --border-thought: oklch(0.82 0.036 290);
    --text: oklch(0.20 0.015 255);
    --text-muted: oklch(0.44 0.018 255);
    --accent: oklch(0.48 0.17 245);
    --accent-thought: oklch(0.46 0.15 292);
    --code-bg: oklch(0.96 0.006 255);
    --shadow: 0 6px 20px rgba(15, 23, 42, 0.1);
  }

  * { box-sizing: border-box; }
  html { scroll-behavior: smooth; }
  body {
    margin: 0;
    background: var(--bg);
    color: var(--text);
    font-family: var(--font-sans);
    font-size: clamp(15px, 0.4vw + 14.5px, 16px);
    line-height: 1.68;
    -webkit-font-smoothing: antialiased;
  }

  .sr-only {
    position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px;
    overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0;
  }

  .topbar {
    position: sticky; top: 0; z-index: 40;
    background: color-mix(in oklch, var(--surface) 92%, transparent);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
    padding: 10px 16px;
  }
  .topbar-inner {
    max-width: 1140px; margin: 0 auto;
    display: flex; flex-wrap: wrap; align-items: center; gap: 10px 14px; justify-content: space-between;
  }
  .brand-block { min-width: 0; flex: 1 1 220px; }
  .session-title {
    margin: 0; font-size: 16px; font-weight: 650; line-height: 1.3;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .session-meta {
    display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px;
    color: var(--text-muted); font-variant-numeric: tabular-nums; margin-top: 2px;
  }
  .clean-pill {
    font-size: 11px; font-weight: 700; padding: 1px 7px; border-radius: 999px;
    border: 1px solid var(--accent); color: var(--accent);
  }
  .controls { display: flex; flex-wrap: wrap; align-items: center; gap: 7px; }
  .search-wrap { position: relative; display: inline-flex; align-items: center; }
  .search-input {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 13px; min-height: 32px;
    width: 185px; max-width: 100%; outline: none; transition: border-color 140ms ease-out;
  }
  .search-input:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-color: var(--accent); }
  .filter-status { font-size: 12px; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .tool-btn {
    background: var(--surface-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 8px; padding: 6px 10px; font-size: 12.5px; font-weight: 550; cursor: pointer;
    min-height: 32px; user-select: none;
    transition: background 140ms ease-out, border-color 140ms ease-out, opacity 140ms ease-out;
  }
  .tool-btn:hover:not([aria-disabled="true"]) { border-color: var(--accent); }
  .tool-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .tool-btn[aria-disabled="true"] { opacity: 0.48; cursor: not-allowed; }

  .shell {
    max-width: 1140px; margin: 0 auto; display: grid;
    grid-template-columns: 232px minmax(0, 1fr); gap: 24px; padding: 22px 16px 64px; align-items: start;
  }
  .shell.toc-hidden { grid-template-columns: minmax(0, 1fr); }
  .shell.toc-hidden .toc { display: none; }

  .toc {
    position: sticky; top: 80px; max-height: calc(100vh - 100px); overflow-y: auto; scrollbar-width: thin;
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 12px;
  }
  .toc-heading {
    font-size: 11.5px; text-transform: uppercase; letter-spacing: 0.06em;
    color: var(--text-muted); font-weight: 650; margin: 0 0 8px 4px;
  }
  .toc-item {
    display: flex; align-items: flex-start; gap: 8px; padding: 6px 8px; border-radius: 7px;
    text-decoration: none; color: var(--text); font-size: 12.5px; line-height: 1.35;
    transition: background 120ms ease-out;
  }
  .toc-item:hover { background: var(--surface-2); }
  .toc-item:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
  .toc-num {
    flex: 0 0 auto; font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 650;
    color: var(--accent); background: color-mix(in oklch, var(--accent) 14%, transparent);
    border-radius: 5px; padding: 1px 6px; margin-top: 1px;
  }
  .toc-label { overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

  .stream { display: flex; flex-direction: column; gap: 18px; min-width: 0; }
  .empty-filter {
    display: none; padding: 28px 20px; text-align: center;
    background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); color: var(--text-muted);
  }
  .empty-filter.visible { display: block; }
  .empty-filter p { margin: 0 0 12px; font-size: 14px; }

  .turn {
    scroll-margin-top: 88px; background: var(--surface); border: 1px solid var(--border);
    border-radius: var(--radius); overflow: hidden;
  }
  .turn-user {
    background: var(--surface-user);
    border-color: color-mix(in oklch, var(--accent) 32%, var(--border));
    border-left: 3px solid var(--accent);
  }
  .turn.is-filtered-out { display: none; }
  .turn-head {
    list-style: none; cursor: pointer; display: flex; align-items: center; gap: 10px;
    padding: 12px 18px; user-select: none; transition: background 140ms ease-out;
  }
  .turn-head::-webkit-details-marker { display: none; }
  .turn-head:hover { background: color-mix(in oklch, var(--text) 4%, transparent); }
  .turn-head:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .turn-chevron { flex: 0 0 auto; font-size: 12px; color: var(--text-muted); transition: transform 150ms ease-out; }
  .turn[open] > .turn-head .turn-chevron { transform: rotate(90deg); }
  .role-badge {
    flex: 0 0 auto; font-size: 12px; font-weight: 700; letter-spacing: 0.02em;
    padding: 2px 9px; border-radius: 999px; border: 1px solid transparent;
  }
  .role-user {
    background: color-mix(in oklch, var(--accent) 18%, transparent); color: var(--accent);
    border-color: color-mix(in oklch, var(--accent) 40%, transparent);
  }
  .role-model {
    background: color-mix(in oklch, var(--accent-thought) 18%, transparent); color: var(--accent-thought);
    border-color: color-mix(in oklch, var(--accent-thought) 40%, transparent);
  }
  .turn-preview {
    min-width: 0; flex: 1 1 auto; font-size: 13px; color: var(--text-muted);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .turn[open] > .turn-head .turn-preview { opacity: 0.5; }
  .turn-head-right { flex: 0 0 auto; display: inline-flex; align-items: center; gap: 8px; margin-left: auto; }
  .turn-meta-pill {
    font-size: 11px; color: var(--text-muted);
    background: color-mix(in oklch, var(--surface-2) 85%, transparent);
    border: 1px solid var(--border); border-radius: 999px; padding: 1px 8px; font-variant-numeric: tabular-nums;
  }
  .turn-index { font-size: 12px; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .turn-content { padding: 6px 22px 22px; border-top: 1px solid color-mix(in oklch, var(--border) 55%, transparent); }
  .turn-content > :first-child { margin-top: 14px; }

  .thinking-panel {
    margin: 0 0 18px; max-width: var(--measure); background: var(--surface-thought);
    border: 1px solid var(--border-thought); border-radius: 10px; overflow: hidden;
  }
  .thinking-summary {
    list-style: none; cursor: pointer; display: flex; align-items: center; gap: 8px;
    padding: 9px 13px; font-size: 13px; font-weight: 600; color: var(--accent-thought); user-select: none;
  }
  .thinking-summary::-webkit-details-marker { display: none; }
  .thinking-summary:focus-visible { outline: 2px solid var(--accent-thought); outline-offset: -2px; }
  .thinking-title { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .thinking-chevron { flex: 0 0 auto; display: inline-block; transition: transform 150ms ease-out; }
  .thinking-panel[open] .thinking-chevron { transform: rotate(90deg); }
  .thinking-meta {
    flex: 0 0 auto; margin-left: auto; font-size: 11.5px; font-weight: 500;
    color: var(--text-muted); font-variant-numeric: tabular-nums;
  }
  .thinking-body {
    border-top: 1px solid color-mix(in oklch, var(--border-thought) 65%, transparent);
    padding: 12px 15px; font-size: 13.5px; color: color-mix(in oklch, var(--text) 85%, var(--text-muted));
  }
  .spark-steps-list { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 7px; max-width: none; }
  .spark-step {
    display: flex; align-items: flex-start; gap: 10px; margin: 0; padding: 6px 10px; border-radius: 8px;
    background: color-mix(in oklch, var(--surface) 55%, transparent);
    border: 1px solid color-mix(in oklch, var(--border-thought) 45%, transparent);
  }
  .spark-step-tool {
    background: color-mix(in oklch, var(--accent) 8%, var(--surface));
    border-color: color-mix(in oklch, var(--accent) 26%, var(--border));
  }
  .spark-step-dot { flex: 0 0 auto; font-size: 12px; line-height: 1.5; color: var(--accent-thought); }
  .spark-step-tool .spark-step-dot { color: var(--accent); }
  .spark-step-body { min-width: 0; flex: 1 1 auto; }

  .file-chips { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 12px; }
  .file-chip, .canvas-chip {
    display: inline-flex; align-items: center; gap: 8px; padding: 6px 11px;
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px; font-size: 12.5px;
  }
  .canvas-chip { margin: 8px 0; }
  .file-chip-badge, .canvas-chip-badge {
    font-size: 11px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
    padding: 2px 6px; border-radius: 5px; background: color-mix(in oklch, var(--accent) 18%, transparent); color: var(--accent);
  }
  .file-chip-name, .canvas-chip-title { font-weight: 600; overflow-wrap: anywhere; }

  .media-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(240px, 1fr)); gap: 12px; margin: 10px 0 14px; }
  .media-card {
    margin: 0; background: var(--surface-2); border: 1px solid var(--border); border-radius: 10px; overflow: hidden;
  }
  .media-card img {
    display: block; width: 100%; max-height: 520px; object-fit: contain;
    background: rgba(0, 0, 0, 0.2); cursor: zoom-in;
  }
  .media-card img:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .media-card figcaption {
    padding: 6px 10px; font-size: 11.5px; color: var(--text-muted); border-top: 1px solid var(--border);
  }

  .inline-figure {
    margin: 18px auto; width: fit-content; max-width: min(100%, var(--measure));
    display: block; text-align: center;
  }
  .inline-figure img {
    display: block; width: auto; max-width: 100%; max-height: 460px; height: auto;
    margin: 0 auto; border-radius: 14px; border: 1px solid var(--border);
    background: var(--surface-2); cursor: zoom-in;
  }
  .inline-figure img:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .inline-figure figcaption {
    padding: 8px 4px 0; font-size: 12.5px; font-style: italic; line-height: 1.45;
    color: var(--text-muted); text-align: center; max-width: 54ch; margin: 0 auto;
    overflow-wrap: break-word;
  }

  .prose > :first-child { margin-top: 0; }
  .prose > :last-child { margin-bottom: 0; }
  .prose p { margin: 0 0 1.05em; max-width: var(--measure); overflow-wrap: break-word; text-wrap: pretty; }
  .prose h1, .prose h2, .prose h3, .prose h4 { margin: 1.35em 0 0.55em; line-height: 1.3; font-weight: 650; max-width: var(--measure); text-wrap: balance; }
  .prose h1 { font-size: 1.35em; }
  .prose h2 { font-size: 1.2em; }
  .prose h3 { font-size: 1.08em; }
  .prose ul, .prose ol { margin: 0 0 1.05em; padding-left: 1.45em; max-width: var(--measure); }
  .prose li { margin: 0.35em 0; }
  .prose li > p { margin-bottom: 0.45em; }
  .prose li > p:last-child { margin-bottom: 0; }
  .prose blockquote {
    margin: 1.05em 0; max-width: var(--measure); padding: 10px 16px;
    border-left: 3px solid var(--accent); background: var(--surface-2); border-radius: 0 8px 8px 0;
  }
  .prose a { color: var(--accent); text-underline-offset: 2px; overflow-wrap: anywhere; }
  .prose code {
    font-family: var(--font-mono); font-size: 0.88em; background: var(--surface-2);
    padding: 1px 5px; border-radius: 5px; overflow-wrap: anywhere;
  }
  .prose hr { border: 0; border-top: 1px solid var(--border); margin: 1.3em 0; max-width: var(--measure); }

  .source-chip {
    display: inline-block; max-width: 100%; overflow: hidden; text-overflow: ellipsis;
    padding: 1px 8px; margin: 0 2px; border-radius: 999px; font-size: 11.5px; font-weight: 550; line-height: 1.45;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text-muted);
    text-decoration: none; white-space: nowrap; vertical-align: bottom;
  }
  a.source-chip:hover, span.source-chip[data-tip]:hover { border-color: var(--accent); color: var(--accent); }
  span.source-chip[data-tip] { cursor: help; }
  .source-chip:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  .expansion-term {
    border-bottom: 1.5px dotted color-mix(in oklch, var(--accent) 75%, var(--text-muted));
    text-underline-offset: 3px; color: var(--text);
  }
  .expansion-term[data-has-def] { cursor: help; border-radius: 3px; }
  .expansion-term[data-has-def]:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .expansion-mark {
    font-size: 0.72em; font-weight: 700; color: var(--accent);
    margin-left: 1.5px; vertical-align: super; line-height: 1;
  }
  .expansion-def { display: none !important; }

  .lmdx-timeline {
    margin: 14px 0 20px; max-width: var(--measure); display: flex; flex-direction: column;
  }
  .lmdx-timeline-item {
    display: grid; grid-template-columns: 24px minmax(0, 1fr); gap: 12px;
  }
  .lmdx-timeline-rail {
    display: flex; flex-direction: column; align-items: center;
  }
  .lmdx-timeline-dot {
    width: 11px; height: 11px; border-radius: 999px;
    border: 2px solid var(--text-muted); background: var(--surface);
    margin-top: 6px; flex-shrink: 0;
  }
  .lmdx-timeline-item:not(:last-child) .lmdx-timeline-rail::after {
    content: ""; flex: 1 1 auto; width: 0;
    border-left: 2px dotted color-mix(in oklch, var(--text-muted) 55%, var(--border));
    margin-top: 4px; margin-bottom: -6px;
  }
  .lmdx-timeline-content { padding-bottom: 18px; min-width: 0; }
  .lmdx-timeline-item:last-child .lmdx-timeline-content { padding-bottom: 2px; }
  .lmdx-timeline-title { font-weight: 650; color: var(--text); line-height: 1.38; margin: 0; }
  .lmdx-timeline-time {
    font-style: italic; font-size: 0.9em; color: var(--text-muted);
    line-height: 1.4; margin: 2px 0 6px; font-variant-numeric: tabular-nums;
  }
  .lmdx-timeline-body > :first-child { margin-top: 0; }
  .lmdx-timeline-body > :last-child { margin-bottom: 0; }

  .lmdx-sequence {
    list-style: none !important; padding-left: 0 !important;
    margin: 14px 0 20px !important; max-width: var(--measure); display: flex; flex-direction: column;
  }
  .lmdx-sequence-item {
    display: grid; grid-template-columns: 28px minmax(0, 1fr); gap: 12px; margin: 0 !important;
  }
  .lmdx-sequence-rail { display: flex; flex-direction: column; align-items: center; }
  .lmdx-sequence-num {
    width: 22px; height: 22px; border-radius: 999px;
    border: 1.5px solid var(--accent);
    background: color-mix(in oklch, var(--accent) 14%, var(--surface));
    color: var(--accent); font-size: 11.5px; font-weight: 700;
    font-variant-numeric: tabular-nums; display: inline-flex;
    align-items: center; justify-content: center; margin-top: 2px; flex-shrink: 0;
  }
  .lmdx-sequence-item:not(:last-child) .lmdx-sequence-rail::after {
    content: ""; flex: 1 1 auto; width: 0;
    border-left: 1.5px dashed var(--border); margin-top: 4px; margin-bottom: -2px;
  }
  .lmdx-sequence-content { padding-bottom: 18px; min-width: 0; }
  .lmdx-sequence-item:last-child .lmdx-sequence-content { padding-bottom: 2px; }
  .lmdx-sequence-title { font-weight: 650; color: var(--text); line-height: 1.38; margin: 0; }
  .lmdx-sequence-sub { font-size: 0.88em; color: var(--text-muted); line-height: 1.4; margin: 2px 0 6px; }
  .lmdx-sequence-body > :first-child { margin-top: 0; }
  .lmdx-sequence-body > :last-child { margin-bottom: 0; }

  .lmdx-elicitations { margin: 22px 0 4px; max-width: var(--measure); }
  .lmdx-elicitations-heading {
    font-size: 1.04em; font-weight: 650; color: var(--text);
    margin: 0 0 10px; line-height: 1.35;
  }
  .lmdx-elicitations-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px;
  }
  .lmdx-elicitation-card {
    display: flex; flex-direction: column; justify-content: space-between; align-items: flex-start;
    gap: 10px; width: 100%; min-height: 76px; padding: 12px 14px; text-align: left;
    font-family: inherit; font-size: 13px; font-weight: 500; line-height: 1.4;
    color: var(--text); background: var(--surface-2); border: 1px solid var(--border);
    border-radius: 12px; cursor: pointer; user-select: none;
    transition: border-color 140ms ease-out, background 140ms ease-out;
  }
  .lmdx-elicitation-card:hover {
    border-color: var(--accent);
    background: color-mix(in oklch, var(--accent) 7%, var(--surface-2));
  }
  .lmdx-elicitation-card:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .lmdx-elicitation-text { overflow-wrap: break-word; width: 100%; }
  .lmdx-elicitation-arrow { font-size: 12px; font-weight: 600; color: var(--text-muted); font-variant-numeric: tabular-nums; }
  .lmdx-elicitation-card.is-copied {
    border-color: oklch(0.66 0.15 158);
    background: color-mix(in oklch, oklch(0.45 0.14 158) 18%, var(--surface-2));
  }
  .lmdx-elicitation-card.is-copied .lmdx-elicitation-arrow { color: oklch(0.78 0.14 158); }
  [data-theme="light"] .lmdx-elicitation-card.is-copied .lmdx-elicitation-arrow { color: oklch(0.42 0.14 158); }

  .print-notice {
    border-bottom: 1px solid color-mix(in oklch, var(--accent) 42%, var(--border));
    background: color-mix(in oklch, var(--accent) 12%, var(--surface));
    padding: 8px 16px; font-size: 13px; color: var(--text);
  }
  .print-notice[hidden] { display: none !important; pointer-events: none; }
  .print-notice-inner {
    max-width: 1140px; margin: 0 auto; display: flex; flex-wrap: wrap;
    align-items: center; justify-content: space-between; gap: 8px 14px;
  }
  .print-notice kbd {
    font-family: var(--font-mono); font-size: 11.5px; padding: 1px 6px; border-radius: 4px;
    background: var(--surface-2); border: 1px solid var(--border); color: var(--text);
  }
  .print-notice-close { padding: 4px 10px; min-height: 28px; flex: 0 0 auto; }

  .prose-checkbox { font-size: 1.02em; color: var(--text-muted); margin-right: 3px; user-select: none; }
  .prose-checkbox.is-checked { color: var(--accent); }
  .prose-details {
    margin: 12px 0; max-width: var(--measure); padding: 10px 14px;
    background: var(--surface-2); border: 1px solid var(--border); border-radius: 8px;
  }
  .prose-details > summary { cursor: pointer; font-weight: 600; user-select: none; }
  .prose-line { margin: 0 0 0.45em; max-width: var(--measure); overflow-wrap: break-word; }
  .prose-line-strong { font-weight: 650; color: var(--text); }
  .prose-line-italic { font-style: italic; color: var(--text-muted); }

  .code-card { margin: 14px 0; border: 1px solid var(--border); border-radius: 10px; overflow: hidden; background: var(--code-bg); }
  .code-card-head {
    display: flex; align-items: center; justify-content: space-between; padding: 6px 12px;
    background: var(--surface-2); border-bottom: 1px solid var(--border); font-size: 12px; color: var(--text-muted);
  }
  .code-lang { font-family: var(--font-mono); text-transform: lowercase; }
  .copy-code-btn {
    background: transparent; color: var(--text); border: 1px solid var(--border); border-radius: 6px;
    padding: 3px 9px; min-height: 26px; font-size: 12px; cursor: pointer; transition: border-color 140ms ease-out;
  }
  .copy-code-btn:hover { border-color: var(--accent); }
  .copy-code-btn:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
  .code-card pre { margin: 0; padding: 12px 14px; overflow-x: auto; font-size: 13px; line-height: 1.5; }
  .code-card pre code { background: transparent; padding: 0; font-size: inherit; overflow-wrap: normal; }

  .table-wrap { overflow-x: auto; margin: 14px 0; border: 1px solid var(--border); border-radius: 10px; }
  .prose table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  .prose th, .prose td { padding: 8px 12px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
  .prose th { background: var(--surface-2); font-weight: 650; }
  .prose tr:last-child td { border-bottom: 0; }
  .math-block { margin: 14px 0; overflow-x: auto; text-align: center; }

  .lightbox {
    position: fixed; inset: 0; z-index: 100; background: rgba(0, 0, 0, 0.86);
    display: none; align-items: center; justify-content: center; padding: 24px;
  }
  .lightbox.open { display: flex; }
  .lightbox img { max-width: 94vw; max-height: 88vh; object-fit: contain; border-radius: 8px; box-shadow: var(--shadow); }
  .lightbox-close {
    position: fixed; top: 16px; right: 20px; background: rgba(20, 24, 34, 0.94); color: #fff;
    border: 1px solid rgba(255, 255, 255, 0.3); border-radius: 8px; padding: 8px 14px;
    min-height: 36px; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .lightbox-close:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }

  .ui-tooltip {
    position: fixed; z-index: 120; max-width: 280px; padding: 6px 10px; border-radius: 8px;
    background: var(--surface-float); color: oklch(0.96 0.006 255);
    border: 1px solid oklch(1 0 0 / 0.14); box-shadow: 0 8px 24px rgba(0, 0, 0, 0.36);
    font-size: 12px; line-height: 1.4; display: inline-flex; align-items: center; gap: 8px;
    opacity: 0; visibility: hidden; pointer-events: none; transform: scale(0.97);
    transition: opacity 130ms ease-out, transform 130ms ease-out, visibility 130ms ease-out;
  }
  .ui-tooltip.open { opacity: 1; visibility: visible; pointer-events: auto; transform: scale(1); }
  .ui-tooltip[data-instant="true"] { transition-duration: 0ms; }
  .ui-tooltip kbd {
    font-family: var(--font-mono); font-size: 11px; padding: 1px 5px; border-radius: 4px;
    background: oklch(1 0 0 / 0.14); border: 1px solid oklch(1 0 0 / 0.2);
    color: oklch(0.97 0.005 255); flex-shrink: 0;
  }

  @media (pointer: coarse) {
    .tool-btn, .copy-code-btn, .lightbox-close, .print-notice-close { min-height: 44px; min-width: 44px; padding: 10px 14px; }
    .search-input { min-height: 44px; }
    .toc-item { min-height: 44px; align-items: center; }
    .lmdx-elicitation-card { min-height: 64px; }
  }
  @media (max-width: 900px) {
    .shell { grid-template-columns: minmax(0, 1fr); padding: 16px 12px 48px; }
    .toc { display: none; position: static; max-height: none; margin-bottom: 12px; }
    .shell.toc-mobile-open .toc { display: block; }
    .turn-content { padding: 6px 14px 16px; }
    .turn-head { padding: 11px 14px; }
    .search-input { width: 150px; }
  }
  @media (prefers-reduced-motion: reduce) {
    * { transition: none !important; scroll-behavior: auto !important; }
    .ui-tooltip { transform: none !important; }
  }
  @media print {
    :root { color-scheme: light !important; }
    @page { size: A4; margin: 20mm 22mm 22mm; }
    .topbar, .print-notice, .toc, .copy-code-btn, .lmdx-elicitation-arrow, .lightbox, .ui-tooltip, .empty-filter { display: none !important; }
    body { background: #fff !important; color: #111 !important; font-size: 10.5pt; line-height: 1.65; }
    .shell { display: block; padding: 0; max-width: 65ch; margin: 0 auto; }
    .turn {
      break-inside: auto; page-break-inside: auto;
      background: #fff !important; border: 1px solid #444 !important; margin-bottom: 16px;
    }
    .turn-user { border-left: 4px solid #111 !important; }
    .turn-model { border-left: 1px solid #444 !important; }
    .turn-head { break-after: avoid; page-break-after: avoid; background: #f3f4f6 !important; border-bottom: 1px solid #666 !important; }
    .role-badge { background: #fff !important; color: #111 !important; border: 1.5px solid #111 !important; }
    .role-model { border-style: dashed !important; }
    .turn-preview, .turn-chevron { display: none; }
    .thinking-panel { background: #f9fafb !important; border: 1px dashed #666 !important; }
    .thinking-summary { color: #111 !important; }
    .code-card { background: #f9fafb !important; border: 1px solid #666 !important; }
    .code-card pre, .code-card code { white-space: pre-wrap !important; overflow-wrap: anywhere !important; color: #111 !important; }
    .source-chip { background: #f3f4f6 !important; color: #222 !important; border: 1px solid #777 !important; }
    .expansion-term { border-bottom: 1.5px dotted #222 !important; color: #111 !important; }
    .expansion-mark { color: #333 !important; }
    .lmdx-timeline-dot { background: #fff !important; border: 2px solid #222 !important; }
    .lmdx-timeline-item:not(:last-child) .lmdx-timeline-rail::after { border-left: 2px dotted #666 !important; }
    .lmdx-timeline-title, .lmdx-sequence-title, .lmdx-elicitations-heading { color: #111 !important; }
    .lmdx-timeline-time, .lmdx-sequence-sub { color: #444 !important; }
    .lmdx-sequence-num { background: #fff !important; color: #111 !important; border: 1.5px solid #111 !important; }
    .lmdx-sequence-item:not(:last-child) .lmdx-sequence-rail::after { border-left: 1.5px dashed #666 !important; }
    .lmdx-elicitations-grid { grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)) !important; gap: 8px !important; }
    .lmdx-elicitation-card { -webkit-appearance: none !important; appearance: none !important; background: #fff !important; color: #111 !important; border: 1px solid #555 !important; min-height: 0 !important; padding: 9px 11px !important; break-inside: avoid; }
    .lmdx-timeline-item, .lmdx-sequence-item, figure, tr { break-inside: avoid; page-break-inside: avoid; }
  }`;
  }
