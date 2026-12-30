  // =========================================================================
  // 13B. Floating Toolbar Tooltip & Drag-Reposition Controllers
  // =========================================================================

  function createBarTooltipController({ shadow, tipEl, popover, handoffMenu, isDragging, signal }) {
    let tipTimer = null;
    let tipHideTimer = null;
    let activeTipTrigger = null;
    let tipLastClosed = 0;

    function hide(immediate, resetWarmup = false) {
      clearTimeout(tipTimer);
      clearTimeout(tipHideTimer);
      const closeNow = () => {
        if (activeTipTrigger) {
          activeTipTrigger.removeAttribute('aria-describedby');
          activeTipTrigger = null;
        }
        tipEl.classList.remove('open');
        tipEl.setAttribute('aria-hidden', 'true');
        tipLastClosed = resetWarmup ? 0 : Date.now();
      };
      if (immediate) closeNow();
      else tipHideTimer = setTimeout(closeNow, 100);
    }

    function position(trigger) {
      const rect = trigger.getBoundingClientRect();
      const tRect = tipEl.getBoundingClientRect();
      const gap = 8;
      let top = rect.top - tRect.height - gap;
      if (top < VIEWPORT_MARGIN) top = rect.bottom + gap;
      let left = rect.left + (rect.width - tRect.width) / 2;
      left = Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - tRect.width - VIEWPORT_MARGIN));
      tipEl.style.top = `${Math.round(top)}px`;
      tipEl.style.left = `${Math.round(left)}px`;
    }

    function show(trigger, immediate) {
      if (isDragging()) return;
      const openPanel = popover.classList.contains('open')
        ? popover
        : (handoffMenu.classList.contains('open') ? handoffMenu : null);
      if (openPanel && !openPanel.contains(trigger)) return;
      const text = trigger.getAttribute('data-tip');
      if (!text) return;
      clearTimeout(tipTimer);
      clearTimeout(tipHideTimer);
      const instant = immediate || (Date.now() - tipLastClosed < 320);

      const openNow = () => {
        if (isDragging()) return;
        const curOpenPanel = popover.classList.contains('open')
          ? popover
          : (handoffMenu.classList.contains('open') ? handoffMenu : null);
        if (curOpenPanel && !curOpenPanel.contains(trigger)) return;
        const latestText = trigger.getAttribute('data-tip');
        if (!latestText) return;
        if (activeTipTrigger && activeTipTrigger !== trigger) activeTipTrigger.removeAttribute('aria-describedby');
        activeTipTrigger = trigger;
        tipEl.textContent = latestText;
        tipEl.dataset.instant = instant ? 'true' : 'false';
        tipEl.setAttribute('aria-hidden', 'false');
        tipEl.classList.add('open');
        position(trigger);
        trigger.setAttribute('aria-describedby', tipEl.id);
      };
      if (instant) openNow();
      else tipTimer = setTimeout(openNow, 260);
    }

    function refreshActive() {
      if (!tipEl.classList.contains('open') || !activeTipTrigger) return;
      const nextText = activeTipTrigger.getAttribute('data-tip');
      if (!nextText) { hide(true); return; }
      if (tipEl.textContent !== nextText) tipEl.textContent = nextText;
      position(activeTipTrigger);
    }

    shadow.addEventListener('pointerover', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (t && e.pointerType !== 'touch' && t !== activeTipTrigger) show(t, false);
    });
    shadow.addEventListener('pointerout', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      const rel = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest('[data-tip]') : null;
      if (t && t === activeTipTrigger && rel !== t && e.relatedTarget !== tipEl) hide(false);
    });
    tipEl.addEventListener('pointerenter', () => clearTimeout(tipHideTimer));
    tipEl.addEventListener('pointerleave', () => hide(false));
    shadow.addEventListener('focusin', e => {
      const t = e.target && e.target.closest ? e.target.closest('[data-tip]') : null;
      if (t && t.matches(':focus-visible')) show(t, true);
    });
    shadow.addEventListener('focusout', () => hide(true));
    const onScrollDismiss = () => hide(true);
    shadow.addEventListener('scroll', onScrollDismiss, { passive: true, capture: true });
    shadow.addEventListener('wheel', onScrollDismiss, { passive: true });
    window.addEventListener('scroll', onScrollDismiss, { passive: true, capture: true, signal });
    window.addEventListener('wheel', onScrollDismiss, { passive: true, signal });

    return {
      show,
      hide,
      isOpen: () => tipEl.classList.contains('open'),
      getActiveTrigger: () => activeTipTrigger,
      refreshActive,
    };
  }

  function attachBarDragController({ host, bar, dragHandle, clampToViewport, applySavedPosition, resetPosition, onDragStart }) {
    const dragState = {
      active: false, dragging: false, pointerId: null, pointerType: 'mouse',
      startX: 0, startY: 0, origLeft: 0, origTop: 0, dx: 0, dy: 0,
      holdTimer: null, suppressClickUntil: 0,
    };

    function beginDragVisual() {
      if (dragState.dragging) return;
      dragState.dragging = true;
      onDragStart();
      const rect = host.getBoundingClientRect();
      dragState.origLeft = rect.left;
      dragState.origTop = rect.top;
      host.style.right = 'auto';
      host.style.bottom = 'auto';
      host.style.left = `${Math.round(rect.left)}px`;
      host.style.top = `${Math.round(rect.top)}px`;
      host.style.touchAction = 'none';
      host.style.willChange = 'transform';
      bar.classList.add('is-dragging');
      if (dragState.pointerType === 'touch' && typeof navigator.vibrate === 'function') {
        try { navigator.vibrate(18); } catch { /* ignore */ }
      }
      try { bar.setPointerCapture(dragState.pointerId); } catch { /* ignore */ }
    }

    function finishDrag(commit) {
      clearTimeout(dragState.holdTimer);
      dragState.holdTimer = null;
      if (dragState.dragging) {
        bar.classList.remove('is-dragging');
        host.style.touchAction = 'manipulation';
        host.style.transform = '';
        host.style.willChange = '';
        if (commit) {
          const clamped = clampToViewport(dragState.origLeft + dragState.dx, dragState.origTop + dragState.dy);
          host.style.left = `${Math.round(clamped.left)}px`;
          host.style.top = `${Math.round(clamped.top)}px`;
          savePosition(clamped.left, clamped.top);
        }
        dragState.suppressClickUntil = Date.now() + 350;
        try { bar.releasePointerCapture(dragState.pointerId); } catch { /* ignore */ }
      }
      dragState.active = false;
      dragState.dragging = false;
      dragState.pointerId = null;
      dragState.dx = 0;
      dragState.dy = 0;
    }

    bar.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      dragState.active = true;
      dragState.dragging = false;
      dragState.pointerId = e.pointerId;
      dragState.pointerType = e.pointerType || 'mouse';
      dragState.startX = e.clientX;
      dragState.startY = e.clientY;
      dragState.dx = 0;
      dragState.dy = 0;
      if (dragState.pointerType === 'touch') {
        clearTimeout(dragState.holdTimer);
        dragState.holdTimer = setTimeout(() => {
          if (dragState.active && !dragState.dragging) beginDragVisual();
        }, TOUCH_HOLD_MS);
      }
    });
    bar.addEventListener('pointermove', e => {
      if (!dragState.active || e.pointerId !== dragState.pointerId) return;
      const moveX = e.clientX - dragState.startX;
      const moveY = e.clientY - dragState.startY;
      const dist = Math.hypot(moveX, moveY);
      if (dragState.pointerType === 'touch') {
        if (!dragState.dragging) {
          if (dist > TOUCH_CANCEL_MOVE_PX) { clearTimeout(dragState.holdTimer); dragState.active = false; }
          return;
        }
      } else if (!dragState.dragging) {
        if (dist < MOUSE_DRAG_THRESHOLD_PX) return;
        beginDragVisual();
      }
      e.preventDefault();
      const clamped = clampToViewport(dragState.origLeft + moveX, dragState.origTop + moveY);
      dragState.dx = clamped.left - dragState.origLeft;
      dragState.dy = clamped.top - dragState.origTop;
      host.style.transform = `translate3d(${Math.round(dragState.dx)}px, ${Math.round(dragState.dy)}px, 0)`;
    });
    bar.addEventListener('pointerup', e => { if (e.pointerId === dragState.pointerId) finishDrag(true); });
    bar.addEventListener('pointercancel', e => { if (e.pointerId === dragState.pointerId) finishDrag(false); });
    bar.addEventListener('contextmenu', e => {
      if (dragState.dragging || Date.now() < dragState.suppressClickUntil) e.preventDefault();
    });
    bar.addEventListener('click', e => {
      if (Date.now() < dragState.suppressClickUntil) { e.preventDefault(); e.stopImmediatePropagation(); }
    }, true);

    dragHandle.addEventListener('dblclick', e => { e.preventDefault(); resetPosition(); });
    dragHandle.addEventListener('keydown', e => {
      if (e.key === 'Home') { e.preventDefault(); resetPosition(); return; }
      const step = e.shiftKey ? 48 : 16;
      const deltas = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
      if (!deltas) return;
      e.preventDefault();
      const rect = host.getBoundingClientRect();
      const clamped = clampToViewport(rect.left + deltas[0], rect.top + deltas[1]);
      applySavedPosition(clamped);
      savePosition(clamped.left, clamped.top);
    });

    return { isDragging: () => dragState.dragging };
  }
