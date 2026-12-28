import type { AxisRange, Chart } from "klinecharts";

export type ReplayChartViewport = {
  barSpace: number;
  shift: number;
  anchor?: { timestamp: number; fraction: number };
  priceRange?: AxisRange;
};

const prefix = "kline.replay.viewport:";
const periodPrefix = "kline.replay.period:";
const axisRangeKeys = ["from", "to", "range", "realFrom", "realTo", "realRange", "displayFrom", "displayTo", "displayRange"] as const;

function priceAxis(chart: Chart, paneId: string) {
  // KLineCharts exposes the manual range through the pane's native axis.
  return (chart as Chart & { getDrawPaneById?: (id: string) => {
    getYAxisComponentById?: () => { getAutoCalcTickFlag(): boolean; setAutoCalcTickFlag(flag: boolean): void; getRange(): AxisRange; setRange(range: AxisRange): void };
  } | null }).getDrawPaneById?.(paneId)?.getYAxisComponentById?.();
}

export function readReplayChartViewport(key: string): ReplayChartViewport | undefined {
  try {
    const view = JSON.parse(sessionStorage.getItem(prefix + key) ?? "null") as ReplayChartViewport | null;
    if (!view || !Number.isFinite(view.barSpace) || view.barSpace <= 0 || !Number.isFinite(view.shift)) return undefined;
    const anchor = view.anchor;
    const priceRange = view.priceRange;
    return { barSpace: view.barSpace, shift: Math.max(5, Math.min(50, view.shift)),
      anchor: Number.isFinite(anchor?.timestamp) && Number.isFinite(anchor?.fraction) ? anchor : undefined,
      ...(priceRange && priceRange.range > 0 && axisRangeKeys.every(key => Number.isFinite(priceRange[key])) ? { priceRange } : {}) };
  } catch {
    return undefined;
  }
}

export function readReplayChartPeriod(sessionId: string, instrumentId: string) {
  try {
    return sessionStorage.getItem(periodPrefix + JSON.stringify([sessionId, instrumentId]));
  } catch {
    return null;
  }
}

export function saveReplayChartPeriod(sessionId: string, instrumentId: string, timeframe: string) {
  try {
    sessionStorage.setItem(periodPrefix + JSON.stringify([sessionId, instrumentId]), timeframe);
  } catch {
    // Browser storage is optional for replay.
  }
}

export function captureChartViewport(chart: Chart, paneId: string, shift: number, followLatest: boolean): ReplayChartViewport | undefined {
  const bars = chart.getDataList();
  const width = chart.getSize(paneId, "main")?.width ?? 0;
  if (!bars.length || width <= 0) return;
  const view: ReplayChartViewport = { barSpace: chart.getBarSpace().bar, shift };
  const axis = priceAxis(chart, paneId);
  if (axis && !axis.getAutoCalcTickFlag()) view.priceRange = structuredClone(axis.getRange());
  if (!followLatest) {
    const { from, to } = chart.getVisibleRange();
    const index = Math.max(0, Math.min(bars.length - 1, Math.floor((from + to) / 2)));
    const { timestamp } = bars[index];
    const pixel = chart.convertToPixel({ dataIndex: index }, { paneId });
    if (!Array.isArray(pixel) && pixel.x != null) view.anchor = { timestamp, fraction: pixel.x / width };
  }
  return view;
}

export function saveReplayChartViewport(chart: Chart, key: string, paneId: string, shift: number, followLatest: boolean) {
  const view = captureChartViewport(chart, paneId, shift, followLatest);
  if (!view) return;
  try {
    sessionStorage.setItem(prefix + key, JSON.stringify(view));
  } catch {
    // The chart still works when browser storage is disabled.
  }
}

export function restoreReplayChartPriceRange(chart: Chart, paneId: string, range: AxisRange) {
  const axis = priceAxis(chart, paneId);
  if (!axis) return;
  axis.setRange(range);
  chart.resize();
}

export function resetChartPriceRange(chart: Chart, paneId: string) {
  priceAxis(chart, paneId)?.setAutoCalcTickFlag(true);
  chart.resize();
}

export function restoreReplayChartAnchor(chart: Chart, paneId: string, anchor: NonNullable<ReplayChartViewport["anchor"]>) {
  const width = chart.getSize(paneId, "main")?.width ?? 0;
  const bars = chart.getDataList();
  if (!width || !bars.length || anchor.timestamp < bars[0].timestamp || anchor.timestamp > bars.at(-1)!.timestamp) return false;
  const pixel = chart.convertToPixel({ timestamp: anchor.timestamp }, { paneId });
  if (Array.isArray(pixel) || pixel.x == null) return false;
  // Continuous drawing locks gestures, including programmatic scrolling.
  const locked = !chart.isScrollEnabled();
  try {
    if (locked) chart.setScrollEnabled(true);
    chart.scrollByDistance(anchor.fraction * width - pixel.x, 0);
  } finally {
    if (locked) chart.setScrollEnabled(false);
  }
  return true;
}
