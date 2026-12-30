// Pointer state is private to the OHLC readout. Never feed it to a strategy or order.
export function createChartInspection(scope?: { instrumentId: string; chartTimeframe: string; liveMode: boolean }) {
  let timestamp: number | null = null;
  const listeners = new Set<() => void>();
  return {
    scope,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    read: () => timestamp,
    set(next: number | null) {
      if (timestamp === next) return;
      timestamp = next;
      for (const listener of listeners) listener();
    },
  };
}

export function inspectedIndex<T extends {timestamp: number}>(bars: readonly T[], timestamp: number | null) {
  // Re-resolve by timestamp: prepending history shifts indices and live bars are replaced in place.
  if (timestamp !== null) {
    let lo = 0, hi = bars.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      if (bars[mid].timestamp === timestamp) return mid;
      if (bars[mid].timestamp < timestamp) lo = mid + 1;
      else hi = mid - 1;
    }
  }
  return bars.length - 1;
}

export function quoteDirection(value: number, previousClose: number | undefined, precision: number) {
  if (previousClose == null || !Number.isFinite(previousClose)) return '';
  const delta = Number(value.toFixed(precision)) - Number(previousClose.toFixed(precision));
  return delta > 0 ? 'up' : delta < 0 ? 'down' : '';
}
