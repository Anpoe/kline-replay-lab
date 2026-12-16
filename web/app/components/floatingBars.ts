// Each floating bar keeps its own offset when temporarily dismissed.
function movableBar(preference?: string) {
  let saved = { x: 0, y: 0 };
  return (bar: HTMLElement | null, toggleLock?: () => void) => {
    if (!bar) return;
    const storageKey = preference && "kline.chart.offset." + preference + ".v1";
    if (storageKey) {
      try {
        const offset = JSON.parse(localStorage.getItem(storageKey) ?? "null");
        if (Number.isFinite(offset?.x) && Number.isFinite(offset?.y)) saved = offset;
      } catch { /* Ignore unavailable or invalid preferences. */ }
    }
    bar.dataset.movableBar = "";
    const container = bar.offsetParent;
    let x = 0, y = 0;
    let drag: { id: number; startX: number; startY: number; resizing: boolean; x: number; y: number } | undefined;
    let moved = false;
    let hold: number | undefined;
    const cancelHold = () => { window.clearTimeout(hold); hold = undefined; };
    const move = (nextX: number, nextY: number) => {
      const rect = bar.getBoundingClientRect();
      const bounds = container?.getBoundingClientRect();
      const left = Math.max(0, bounds?.left ?? 0);
      const top = Math.max(0, bounds?.top ?? 0);
      const right = Math.min(window.innerWidth, bounds?.right ?? window.innerWidth);
      const bottom = Math.min(window.innerHeight, bounds?.bottom ?? window.innerHeight);
      if (right <= left || bottom <= top || !rect.width) return;
      x = Math.max(left, Math.min(right - rect.width, rect.left - x + nextX)) - rect.left + x;
      y = Math.max(top, Math.min(bottom - rect.height, rect.top - y + nextY)) - rect.top + y;
      bar.style.translate = x + "px " + y + "px";
      saved = { x, y };
    };
    const start = (e: PointerEvent) => {
      if (e.button !== 0 || !e.isPrimary || drag || !(e.target instanceof Element)) return;
      moved = false;
      const resizing = Boolean(e.target.closest("[role=slider]"));
      if ((resizing && !toggleLock) || e.target.closest("input, select, textarea, label, a, [contenteditable]")) return;
      drag = { id: e.pointerId, startX: e.clientX, startY: e.clientY, resizing, x, y };
      if (toggleLock && !e.target.closest("button")) {
        hold = window.setTimeout(() => {
          drag = undefined;
          toggleLock();
        }, 600);
      }
      // The resize handle owns pointer capture and width changes.
      if (resizing) return;
      // Capture on the actual control so a stationary click keeps its original target.
      (e.target.closest("button") ?? bar).setPointerCapture(e.pointerId);
      e.stopPropagation();
    };
    const update = (e: PointerEvent) => {
      if (!drag || drag.id !== e.pointerId) return;
      const dx = e.clientX - drag.startX, dy = e.clientY - drag.startY;
      if (!moved && Math.hypot(dx, dy) < 5) return;
      cancelHold();
      if (drag.resizing || bar.dataset.locked) return;
      moved = true;
      bar.dataset.dragging = "true";
      move(drag.x + dx, drag.y + dy);
    };
    const end = (e: PointerEvent) => {
      if (drag?.id !== e.pointerId) return;
      cancelHold();
      if (moved && storageKey) {
        try { localStorage.setItem(storageKey, JSON.stringify(saved)); }
        catch { /* Retain the current position for this session. */ }
      }
      drag = undefined;
      delete bar.dataset.dragging;
    };
    move(saved.x, saved.y);
    const resize = () => move(x, y);
    const observer = new ResizeObserver(resize);
    observer.observe(bar);
    if (container) observer.observe(container);
    const listeners = new AbortController();
    const options = { signal: listeners.signal };
    window.addEventListener("resize", resize, options);
    bar.addEventListener("pointerdown", start, options);
    bar.addEventListener("pointermove", update, options);
    bar.addEventListener("lostpointercapture", end, options);
    if (toggleLock) {
      window.addEventListener("blur", cancelHold, options);
      bar.addEventListener("pointerup", end, options);
      bar.addEventListener("pointercancel", end, options);
    }
    bar.addEventListener("click", e => {
      if (moved && e.detail > 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    }, { ...options, capture: true });
    return () => {
      cancelHold();
      listeners.abort();
      observer.disconnect();
      if (storageKey) {
        bar.style.removeProperty("translate");
        delete bar.dataset.movableBar;
      }
    };
  };
}

export const floatingBars = {
  "replay-session-reminder": movableBar(),
  "duplicate-training-preview": movableBar(),
  "duplicate-market-warning": movableBar(),
  "history-load": movableBar(),
  "corporate-action-card": movableBar(),
  "replay-controls": movableBar("replay-controls"),
  "rule-notice": movableBar("rule-notice"),
  "quick-order": movableBar("quick-order"),
  "drawing-link": movableBar(),
  "trade-link": movableBar(),
  "chart-touch-hint": movableBar(),
  "trade-inspection-bar": movableBar(),
  "drawing-text": movableBar(),
  "mt4-pick-status": movableBar(),
  "drawing-path-done": movableBar(),
  "drawing-selection-status": movableBar(),
};
export const priceBarRef = movableBar();
export const historyBarRef = movableBar();
export const liveBarRef = movableBar();
export const propertiesBarRef = movableBar();
export const noticeBarRef = movableBar();
