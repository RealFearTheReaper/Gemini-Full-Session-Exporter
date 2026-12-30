  // =========================================================================
  // 13. Floating Toolbar Popover Builders (Settings + Handoff Quick Menu)
  // =========================================================================

  function makeToolbarButton(label, { cls = 'btn', tip = '', ariaLabel = '' } = {}) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = label;
    if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
    if (tip) btn.setAttribute('data-tip', tip);
    return btn;
  }

  function buildSettingsPopoverDom() {
    const popover = document.createElement('div');
    popover.className = 'popover popover-settings';
    popover.setAttribute('role', 'dialog');
    popover.setAttribute('aria-label', 'Export settings');
    popover.setAttribute('aria-hidden', 'true');

    const popHead = document.createElement('div');
    popHead.className = 'pop-head';
    const popHeadTitle = document.createElement('div');
    popHeadTitle.className = 'pop-head-title';
    const popTitle = document.createElement('h2');
    popTitle.className = 'pop-title';
    popTitle.textContent = 'Export Settings';
    const popVer = document.createElement('span');
    popVer.className = 'pop-ver';
    popVer.textContent = `v${EXPORTER_VERSION}`;
    popHeadTitle.append(popTitle, popVer);
    const popClose = makeToolbarButton('×', { cls: 'btn btn-icon', ariaLabel: 'Close settings', tip: 'Close settings' });
    popHead.append(popHeadTitle, popClose);

    const makeCheckbox = (id, labelText) => {
      const row = document.createElement('label');
      row.className = 'check-row';
      row.setAttribute('for', id);
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = id;
      const span = document.createElement('span');
      span.textContent = labelText;
      row.append(cb, span);
      return { row, cb };
    };

    const makeField = (id, labelText, { type = 'text', placeholder = '', marginTop = '6px', autocomplete = '' } = {}) => {
      const lbl = document.createElement('label');
      lbl.className = 'pop-label';
      lbl.setAttribute('for', id);
      if (marginTop) lbl.style.marginTop = marginTop;
      lbl.textContent = labelText;
      const inp = document.createElement('input');
      inp.type = type;
      inp.id = id;
      inp.className = 'text-input';
      if (placeholder) inp.placeholder = placeholder;
      if (autocomplete) inp.autocomplete = autocomplete;
      return { lbl, inp };
    };

    const secTheme = document.createElement('div');
    secTheme.className = 'pop-section';
    const lblTheme = document.createElement('span');
    lblTheme.className = 'pop-label';
    lblTheme.textContent = 'PDF Theme';
    const segRow = document.createElement('div');
    segRow.className = 'seg-row';
    const darkPdfBtn = makeToolbarButton('Dark (Screen)', { cls: 'seg-btn' });
    const lightPdfBtn = makeToolbarButton('Light (Print)', { cls: 'seg-btn' });
    segRow.append(darkPdfBtn, lightPdfBtn);
    const themeHelper = document.createElement('div');
    themeHelper.className = 'helper';
    themeHelper.textContent = 'Dark is optimized for screens. Light is tuned for black-toner grayscale printing.';
    secTheme.append(lblTheme, segRow, themeHelper);

    const secScrub = document.createElement('div');
    secScrub.className = 'pop-section';
    const lblScrub = document.createElement('span');
    lblScrub.className = 'pop-label';
    lblScrub.textContent = 'Privacy Scrub Rules';
    const chkThink = makeCheckbox('vm-scrub-thinking', 'Strip Thinking panels when Clean is on');
    const chkTime = makeCheckbox('vm-scrub-time', 'Strip clock time & URLs when Clean is on');
    const customField = makeField('vm-custom-redact', 'Custom Redaction Terms', {
      placeholder: 'e.g. Alex, Springfield, secret-project',
      marginTop: '8px',
    });
    const customHelper = document.createElement('div');
    customHelper.className = 'helper';
    customHelper.textContent = 'Comma-separated words redacted when Clean is enabled. Saved locally in your browser.';
    secScrub.append(lblScrub, chkThink.row, chkTime.row, customField.lbl, customField.inp, customHelper);

    const secHandoff = document.createElement('div');
    secHandoff.className = 'pop-section';
    const lblHandoff = document.createElement('span');
    lblHandoff.className = 'pop-label';
    lblHandoff.textContent = 'Clean-Room Handoff Meter';
    const chkHandoffShow = makeCheckbox('vm-show-handoff', 'Show Handoff button in toolbar');
    const turnField = makeField('vm-handoff-turns', 'Soft-Nudge Turn Threshold', { type: 'number' });
    turnField.inp.min = '4';
    turnField.inp.max = '100';
    const turnHelper = document.createElement('div');
    turnHelper.className = 'helper';
    turnHelper.textContent = 'Highlights Handoff in amber at this turn count (or ~60k chars), and turns emerald automatically when Gemini outputs [CLEAN-ROOM HANDOFF].';
    secHandoff.append(lblHandoff, chkHandoffShow.row, turnField.lbl, turnField.inp, turnHelper);

    const secShare = document.createElement('div');
    secShare.className = 'pop-section';
    const lblShare = document.createElement('span');
    lblShare.className = 'pop-label';
    lblShare.textContent = 'HTML Share Endpoint (1-Click Link)';
    const shareUrlField = makeField('vm-share-endpoint', 'Service Base URL', {
      type: 'url',
      placeholder: 'https://your-share-service.example',
      marginTop: '4px',
      autocomplete: 'off',
    });
    const shareTokField = makeField('vm-share-token', 'Upload Bearer Token', {
      type: 'password',
      placeholder: 'Optional Bearer token',
      autocomplete: 'off',
    });
    const shareLicField = makeField('vm-share-license', 'Pro License Key (X-License-Key)', {
      type: 'password',
      placeholder: 'Optional license key header',
      autocomplete: 'off',
    });
    const shareTtlLbl = document.createElement('span');
    shareTtlLbl.className = 'pop-label';
    shareTtlLbl.style.marginTop = '8px';
    shareTtlLbl.textContent = 'Share Expiry';
    const ttlRow = document.createElement('div');
    ttlRow.className = 'seg-row-4';
    const ttlOptions = [
      { days: 1, label: '1d', tip: 'Self-destruct after 1 day' },
      { days: 7, label: '7d', tip: 'Self-destruct after 7 days (default)' },
      { days: 30, label: '30d', tip: 'Self-destruct after 30 days' },
      { days: 0, label: 'Never', tip: 'Keep permanently until manually deleted' },
    ];
    const ttlButtons = ttlOptions.map(opt => {
      const b = makeToolbarButton(opt.label, { cls: 'seg-btn', tip: opt.tip });
      b.dataset.ttlDays = String(opt.days);
      b.setAttribute('aria-pressed', 'false');
      ttlRow.appendChild(b);
      return b;
    });
    const shareHelper = document.createElement('div');
    shareHelper.className = 'helper';
    shareHelper.textContent = PlatformAdapter.kind === 'chrome-mv3'
      ? 'Stored locally in Chrome extension storage. Clicking Share opens Preview Before Sharing to remove cards or toggle Privacy Scrub before uploading to POST /api/share.'
      : 'Stored locally in your userscript manager (never synced). Clicking Share opens Preview Before Sharing to remove cards or toggle Privacy Scrub before uploading to POST /api/share.';
    secShare.append(
      lblShare, shareUrlField.lbl, shareUrlField.inp,
      shareTokField.lbl, shareTokField.inp,
      shareLicField.lbl, shareLicField.inp,
      shareTtlLbl, ttlRow, shareHelper
    );

    const popGrid = document.createElement('div');
    popGrid.className = 'pop-grid';
    const col1 = document.createElement('div');
    col1.className = 'pop-col';
    col1.append(secTheme, secScrub);
    const col2 = document.createElement('div');
    col2.className = 'pop-col';
    col2.append(secHandoff, secShare);
    popGrid.append(col1, col2);
    popover.append(popHead, popGrid);

    return {
      popover,
      popClose,
      darkPdfBtn,
      lightPdfBtn,
      chkThink,
      chkTime,
      customField,
      chkHandoffShow,
      turnField,
      shareUrlField,
      shareTokField,
      shareLicField,
      ttlButtons,
    };
  }

  function buildHandoffMenuDom() {
    const handoffMenu = document.createElement('div');
    handoffMenu.className = 'popover';
    handoffMenu.setAttribute('role', 'dialog');
    handoffMenu.setAttribute('aria-label', 'Clean-Room Handoff options');
    handoffMenu.setAttribute('aria-hidden', 'true');

    const hmHead = document.createElement('div');
    hmHead.className = 'pop-head';
    const hmTitle = document.createElement('h2');
    hmTitle.className = 'pop-title';
    hmTitle.textContent = 'Clean-Room Handoff';
    const hmClose = makeToolbarButton('×', { cls: 'btn btn-icon', ariaLabel: 'Close handoff menu', tip: 'Close handoff menu' });
    hmHead.append(hmTitle, hmClose);

    const hmSummary = document.createElement('div');
    hmSummary.className = 'helper';
    hmSummary.style.marginBottom = '10px';
    hmSummary.textContent = 'Start a fresh session with clean context before compaction evicts active rules.';

    const hmActions = document.createElement('div');
    hmActions.className = 'handoff-actions';
    const makeHandoffOption = (titleTxt, subTxt) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'handoff-action-btn';
      const t = document.createElement('span');
      t.className = 'handoff-action-title';
      t.textContent = titleTxt;
      const s = document.createElement('span');
      s.className = 'handoff-action-sub';
      s.textContent = subTxt;
      b.append(t, s);
      return b;
    };
    const hmAskBtn = makeHandoffOption(
      '1. Ask Gemini to Draft Handoff',
      'Fills composer with a structured [CLEAN-ROOM HANDOFF] request; once Gemini replies, click Handoff Ready to launch.'
    );
    const hmInstantBtn = makeHandoffOption(
      '2. Instant Snapshot -> Open Fresh Chat',
      'Builds a handoff from the session goal + latest turn, copies it, and pre-fills a new Gemini tab immediately.'
    );
    const hmOlderBtn = makeHandoffOption(
      '3. Launch Earlier Handoff Block',
      'Opens a fresh Gemini tab pre-filled with the [CLEAN-ROOM HANDOFF] block from an earlier turn in this chat.'
    );
    hmOlderBtn.style.display = 'none';
    hmActions.append(hmAskBtn, hmInstantBtn, hmOlderBtn);
    handoffMenu.append(hmHead, hmSummary, hmActions);

    return { handoffMenu, hmClose, hmSummary, hmAskBtn, hmInstantBtn, hmOlderBtn };
  }
