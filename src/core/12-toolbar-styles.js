  // =========================================================================
  // 12. Floating Control Bar Styles (Shadow DOM, OKLCH, Touch-Safe, SC 1.4.13)
  // =========================================================================

  function getToolbarCss() {
    return `
      :host {
        color-scheme: dark;
        --bg: oklch(0.18 0.016 255 / 0.95);
        --surface: oklch(0.24 0.018 255);
        --surface-hover: oklch(0.29 0.02 255);
        --primary: oklch(0.57 0.19 258);
        --primary-hover: oklch(0.51 0.20 258);
        --safe-bg: oklch(0.38 0.12 158);
        --safe-border: oklch(0.66 0.15 158);
        --border: oklch(0.38 0.02 255 / 0.85);
        --border-strong: oklch(0.68 0.14 252);
        --text: oklch(0.96 0.006 255);
        --text-muted: oklch(0.77 0.015 255);
        --danger: oklch(0.72 0.18 25);
        --tip-bg: oklch(0.14 0.015 255);
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
        color: var(--text);
        user-select: none;
        -webkit-user-select: none;
      }
      * { box-sizing: border-box; }

      .bar {
        display: inline-flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 6px;
        padding: 6px;
        max-width: calc(100vw - 24px);
        background: var(--bg);
        backdrop-filter: blur(12px);
        -webkit-backdrop-filter: blur(12px);
        border: 1px solid var(--border);
        border-radius: 12px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38), 0 1px 2px rgba(0, 0, 0, 0.25);
        transition: box-shadow 150ms ease-out, border-color 150ms ease-out, transform 150ms ease-out;
      }
      .bar.is-dragging {
        border-color: var(--border-strong);
        box-shadow: 0 14px 36px rgba(0, 0, 0, 0.52), 0 0 0 2px oklch(0.65 0.16 252 / 0.35);
        transform: scale(1.02);
        cursor: grabbing;
      }

      .drag-handle {
        display: inline-flex; align-items: center; justify-content: center;
        width: 24px; height: 30px; padding: 0; border: 1px solid transparent; border-radius: 7px;
        background: transparent; color: var(--text-muted); cursor: grab; flex-shrink: 0;
        transition: color 120ms ease-out, background 120ms ease-out;
      }
      .drag-handle:hover { color: var(--text); background: oklch(1 0 0 / 0.08); }
      .drag-handle:active, .bar.is-dragging .drag-handle { cursor: grabbing; }
      .drag-handle:focus-visible { outline: 2px solid var(--border-strong); outline-offset: 2px; color: var(--text); }
      .grip-dots { display: grid; grid-template-columns: repeat(2, 3px); gap: 3px; }
      .grip-dots span { width: 3px; height: 3px; border-radius: 50%; background: currentColor; }

      .status {
        color: var(--text-muted); font-size: 12px; padding: 0 4px; font-variant-numeric: tabular-nums;
        max-width: min(440px, calc(100vw - 44px)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
      }
      .status:empty { display: none; }
      .status.is-error { color: var(--danger); font-weight: 550; }

      .btn {
        display: inline-flex; align-items: center; justify-content: center; gap: 5px;
        width: auto; flex-shrink: 0;
        background: var(--surface); color: var(--text); border: 1px solid var(--border);
        border-radius: 8px; padding: 6px 10px; min-height: 30px; min-width: 30px;
        font-size: 12px; font-weight: 600; font-family: inherit; line-height: 1.2;
        white-space: nowrap; cursor: pointer;
        transition: background 130ms ease-out, border-color 130ms ease-out, opacity 130ms ease-out;
      }
      .btn:hover:not(:disabled):not([aria-disabled="true"]) { background: var(--surface-hover); border-color: var(--border-strong); }
      .btn:focus-visible { outline: 2px solid var(--border-strong); outline-offset: 2px; }
      .btn:disabled { opacity: 0.52; cursor: wait; }
      .btn[aria-disabled="true"] { opacity: 0.45; cursor: not-allowed; }
      .btn-primary { background: var(--primary); border-color: oklch(0.66 0.17 258); }
      .btn-primary:hover:not(:disabled):not([aria-disabled="true"]) { background: var(--primary-hover); border-color: oklch(0.72 0.17 258); }
      .btn-safe[aria-pressed="true"] {
        background: var(--safe-bg); border-color: var(--safe-border); color: oklch(0.97 0.01 158);
      }
      .btn-icon { padding: 6px 8px; font-size: 13.5px; }
      .btn-fallback { background: oklch(0.48 0.15 150); border-color: oklch(0.62 0.15 150); }
      .btn-reload { background: oklch(0.36 0.10 75); border-color: oklch(0.74 0.15 75); color: oklch(0.98 0.02 80); }
      .btn-reload:hover:not(:disabled):not([aria-disabled="true"]) { background: oklch(0.42 0.11 75); border-color: oklch(0.82 0.16 75); }
      .btn-handoff { font-variant-numeric: tabular-nums; }
      .btn-handoff[data-state="warn"] {
        background: oklch(0.32 0.08 75); border-color: oklch(0.72 0.15 75); color: oklch(0.97 0.02 80);
      }
      .btn-handoff[data-state="warn"]:hover:not(:disabled) {
        background: oklch(0.37 0.09 75); border-color: oklch(0.80 0.16 75);
      }
      .btn-handoff[data-state="ready"] {
        background: oklch(0.40 0.13 158); border-color: oklch(0.72 0.16 158); color: oklch(0.98 0.01 158);
      }
      .btn-handoff[data-state="ready"]:hover:not(:disabled) {
        background: oklch(0.45 0.14 158); border-color: oklch(0.78 0.16 158);
      }
      .handoff-actions { display: flex; flex-direction: column; gap: 7px; }
      .handoff-action-btn {
        display: flex; flex-direction: column; align-items: flex-start; gap: 2px;
        width: 100%; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--border);
        background: var(--surface); color: var(--text); font-family: inherit; text-align: left;
        cursor: pointer; transition: background 120ms ease-out, border-color 120ms ease-out;
      }
      .handoff-action-btn:hover { background: var(--surface-hover); border-color: var(--border-strong); }
      .handoff-action-btn:focus-visible { outline: 2px solid var(--border-strong); outline-offset: 2px; }
      .handoff-action-title { font-size: 12.5px; font-weight: 650; }
      .handoff-action-sub { font-size: 11.5px; color: var(--text-muted); line-height: 1.35; }

      .popover {
        max-height: min(84vh, calc(100vh - 76px)); overflow-y: auto; scrollbar-width: thin; position: fixed; z-index: 2147483647;
        width: 312px; max-width: calc(100vw - 24px); padding: 14px; border-radius: 12px;
        background: oklch(0.18 0.016 255 / 0.98); backdrop-filter: blur(14px); -webkit-backdrop-filter: blur(14px);
        border: 1px solid var(--border); box-shadow: 0 14px 36px rgba(0, 0, 0, 0.52);
        color: var(--text); font-size: 12.5px; line-height: 1.45;
        opacity: 0; visibility: hidden; pointer-events: none; transform: scale(0.97);
        transition: opacity 140ms ease-out, transform 140ms ease-out, visibility 140ms ease-out;
      }
      .popover.open { opacity: 1; visibility: visible; pointer-events: auto; transform: scale(1); }
      .pop-head {
        display: flex; align-items: center; justify-content: space-between; gap: 8px;
        margin-bottom: 10px; padding-bottom: 8px; border-bottom: 1px solid var(--border);
      }
      .pop-head-title { display: inline-flex; align-items: center; gap: 7px; min-width: 0; }
      .pop-title { font-size: 13px; font-weight: 700; margin: 0; }
      .pop-ver {
        font-family: ui-monospace, "Cascadia Code", Consolas, monospace; font-size: 11px; font-weight: 650;
        color: var(--text-muted); background: var(--surface); border: 1px solid var(--border);
        border-radius: 999px; padding: 1px 7px; font-variant-numeric: tabular-nums; flex-shrink: 0;
      }
      .pop-grid { display: flex; flex-direction: column; gap: 12px; }
      .pop-col { display: flex; flex-direction: column; gap: 12px; min-width: 0; }
      .pop-col .pop-section { margin-bottom: 0; }
      .pop-section { margin-bottom: 12px; }
      .pop-section:last-child { margin-bottom: 0; }
      @media (min-width: 720px) and (min-height: 540px) {
        .popover.popover-settings { width: min(588px, calc(100vw - 24px)); }
        .popover-settings .pop-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px 18px; align-items: start; }
      }
      .pop-label {
        display: block; font-size: 11.5px; font-weight: 650; color: var(--text-muted);
        margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.04em;
      }
      .check-row { display: flex; align-items: center; gap: 8px; margin-bottom: 7px; cursor: pointer; font-size: 12.5px; }
      .check-row input { width: 15px; height: 15px; accent-color: var(--primary); cursor: pointer; }
      .text-input {
        width: 100%; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--border);
        background: oklch(0.14 0.014 255); color: var(--text); font-family: inherit;
        font-size: 12.5px; user-select: text; -webkit-user-select: text;
      }
      .text-input:focus-visible { outline: 2px solid var(--border-strong); outline-offset: 1px; }
      .helper { font-size: 11.5px; color: var(--text-muted); margin-top: 4px; }
      .seg-row { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
      .seg-row-4 { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
      .seg-btn {
        padding: 6px 8px; border-radius: 8px; border: 1px solid var(--border);
        background: var(--surface); color: var(--text); font-size: 12px; font-weight: 600; cursor: pointer;
      }
      .seg-btn[aria-pressed="true"] { background: var(--primary); border-color: oklch(0.70 0.16 258); }
      .seg-btn:focus-visible { outline: 2px solid var(--border-strong); outline-offset: 2px; }

      .tip {
        position: fixed; z-index: 2147483647; max-width: 260px; padding: 6px 10px; border-radius: 8px;
        background: var(--tip-bg); color: var(--text); border: 1px solid var(--border);
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48); font-size: 12px; line-height: 1.35;
        opacity: 0; visibility: hidden; pointer-events: none; transform: scale(0.97);
        transition: opacity 125ms ease-out, transform 125ms ease-out, visibility 125ms ease-out;
      }
      .tip.open { opacity: 1; visibility: visible; pointer-events: auto; transform: scale(1); }
      .tip[data-instant="true"] { transition-duration: 0ms; }

      @media (pointer: coarse) {
        .btn, .seg-btn { min-height: 44px; min-width: 44px; padding: 10px 12px; font-size: 13px; }
        .drag-handle { width: 44px; height: 44px; }
        .check-row { min-height: 44px; }
        .check-row input { width: 20px; height: 20px; }
        .text-input { min-height: 44px; font-size: 14px; }
      }
      @media (max-width: 460px) {
        .bar { gap: 5px; padding: 5px; }
        .status { max-width: calc(100vw - 44px); }
      }
      @media (prefers-reduced-motion: reduce) {
        .bar, .btn, .drag-handle, .tip, .popover { transition: none !important; transform: none !important; }
      }`;
  }
