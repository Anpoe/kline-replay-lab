// KLineCharts measures blank space from the candle edge; the handle marks its center.
export function chartShiftPlacement(width, barSpace, percent) {
  if (!(width > 0) || !Number.isFinite(width) || !(barSpace > 0) || !Number.isFinite(barSpace)) return null;
  const normalized = Math.max(5, Math.min(50, Number.isFinite(percent) ? percent : 20));
  const x = width * (1 - normalized / 100);
  return { x, rightOffset: width - x - barSpace / 2, percent: normalized };
}

// The candle pane uses a linear price axis. KLineCharts adds its own padding.
export function includePriceBounds(defaultRange, min, max) {
  const from = Math.min(defaultRange.from, min);
  const to = Math.max(defaultRange.to, max);
  if (from === defaultRange.from && to === defaultRange.to) return defaultRange;
  const range = to - from;
  return { from, to, range, realFrom: from, realTo: to, realRange: range,
    displayFrom: from, displayTo: to, displayRange: range };
}

export function isCandleInViewport(x, width, candleWidth) {
  return Number.isFinite(x) && Number.isFinite(width) && width > 0
    && Number.isFinite(candleWidth) && candleWidth > 0
    && x + candleWidth / 2 > 0 && x - candleWidth / 2 < width;
}

// Work in candle indices so session gaps and display-period changes do not
// distort the width. Open trades extend only to the last revealed candle.
export function tradeViewportPlacement(bars, trade, width, barSpace, related = []) {
  if (!bars.length || !trade || !(width > 0) || !(barSpace > 0)) return null;
  const indexAt = timestamp => {
    let low = 0, high = bars.length;
    while (low < high) { const middle = (low + high) >>> 1; if (bars[middle].timestamp <= timestamp) low = middle + 1; else high = middle; }
    return Math.max(0, low - 1);
  };
  const entry = trade.entryPlotTimestamp ?? trade.entryTimestamp;
  if (entry > bars.at(-1).timestamp) return null;
  const exit = trade.exitPlotTimestamp ?? trade.exitTimestamp ?? bars.at(-1).timestamp;
  const anchors = related.filter(point => point.timestamp >= bars[0].timestamp && point.timestamp <= bars.at(-1).timestamp);
  const start = Math.min(entry, exit, ...anchors.map(point => point.timestamp));
  const end = Math.max(entry, exit);
  if (end < bars[0].timestamp || start > bars.at(-1).timestamp) return null;
  const from = indexAt(start), to = indexAt(Math.min(end, bars.at(-1).timestamp));
  let min = Math.min(trade.entryPrice, trade.exitPrice ?? trade.entryPrice);
  let max = Math.max(trade.entryPrice, trade.exitPrice ?? trade.entryPrice);
  for (let index = from; index <= to; index++) { min = Math.min(min, bars[index].low); max = Math.max(max, bars[index].high); }
  for (const point of anchors) { min = Math.min(min, point.price); max = Math.max(max, point.price); }
  const padding = Math.max(max - min, Math.abs(max) * 0.0001, Number.EPSILON) * 0.15;
  return { from, to, timestamp: bars[from].timestamp, min: min - padding, max: max + padding,
    barSpace: Math.min(barSpace, width * 0.72 / Math.max(12, to - from + 1)) };
}
