// Shanghai wall clock, independent of the browser timezone. The server verifies
// the actual trading date (including holidays) before returning a TDX snapshot.
export function cnQuoteInterval(count: number, now = Date.now()) {
  const d = new Date(now + 8 * 3600000);
  const minute = d.getUTCHours() * 60 + d.getUTCMinutes();
  if (!count || !(d.getUTCDay() % 6)) return 60_000;
  if ((minute >= 570 && minute < 690) || (minute >= 780 && minute < 900)) {
    return count <= 80 ? 3000 : count <= 240 ? 6000 : count <= 500 ? 15000 : 60000;
  }
  return minute === 690 || minute === 691 || (minute >= 900 && minute < 905) ? 10000 : 60000;
}

// Only one request in flight. Skip hidden tabs, refresh on return, and back
// off unhealthy feeds. Keep the slow schedule separate from US/FX data reads.
export function pollCnQuotes(count: number, run: (signal: AbortSignal, first: boolean) => Promise<boolean>) {
  const controller = new AbortController();
  let timer = 0, running = false, last = 0, failures = 0;
  async function tick(force = false) {
    if (running || document.hidden || controller.signal.aborted) return;
    const now = Date.now();
    const minute = Math.floor((now + 28800000) / 60000) % 1440;
    const boundary = count > 0 && [570,690,692,780,900,905].includes(minute) && Math.floor(last/60000) !== Math.floor(now/60000);
    if (boundary) failures = 0;
    const interval = Math.max(cnQuoteInterval(count, now), failures ? Math.min(60000,3000 * 2 ** failures) : 0);
    if (!boundary && last && now - last < (force ? 1000 : interval)) return;
    const first = !last;
    last = now;
    running = true;
    try { failures = await run(controller.signal, first) ? 0 : failures + 1; }
    catch { failures++; }
    finally { running = false; }
  }
  const resume = () => void tick(true);
  const initial = window.setTimeout(resume, 0);
  timer = window.setInterval(() => void tick(), 1000);
  document.addEventListener('visibilitychange', resume);
  window.addEventListener('focus', resume);
  return () => {
    controller.abort(); window.clearInterval(timer); window.clearTimeout(initial);
    document.removeEventListener('visibilitychange', resume); window.removeEventListener('focus', resume);
  };
}
