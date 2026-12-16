import type { KLineData } from 'klinecharts';
import { aggregateCandles as aggregateFxCandles, bucketStartTimestamp, nextBucketStartTimestamp, type FxTimeframe } from './fx/dukascopyAggregation.ts';
import { aggregateCandlesToTimeframe, type SupportedTimeframe } from './timeframeAggregation.ts';
import type { TrainingTask } from './trainingTasks.ts';
import { usesFreeAnnotationPosition } from './drawingCatalog.ts';

export type TimestampedBar = { timestamp: number };
type DrawingPoint = { timestamp?: number; dataIndex?: number; value?: number };

export function aggregateReplayChartBars(
  bars: readonly KLineData[], timeframe: SupportedTimeframe,
  instrument: { id: string; market: string; timezone: string },
): KLineData[] {
  const candles = bars.map(bar => ({
    timestamp: bar.timestamp, open: bar.open, high: bar.high, low: bar.low, close: bar.close,
    volume: bar.volume ?? null, turnover: bar.turnover ?? null,
  }));
  const fx = instrument.market.toUpperCase() === "FX" || /\.FX$/i.test(instrument.id);
  const aggregated = fx
    ? aggregateFxCandles(candles, timeframe, { timeZone: instrument.timezone })
    : aggregateCandlesToTimeframe(candles, timeframe, instrument.timezone);
  return aggregated.map(bar => ({ ...bar, volume: bar.volume ?? undefined, turnover: bar.turnover ?? undefined }));
}

/** Sub-bar coordinates keep drawing timestamps stable across paging and timeframes. */
export function interpolatedDrawingIndex(bars: readonly TimestampedBar[], timestamp: number): number | undefined {
  if (!bars.length || !Number.isFinite(timestamp)) return undefined;
  if (bars.length === 1) return 0;
  let left = 0, right = bars.length - 1;
  while (left < right) {
    const middle = Math.ceil((left + right) / 2);
    if (bars[middle].timestamp <= timestamp) left = middle;
    else right = middle - 1;
  }
  const index = Math.min(left, bars.length - 2);
  const span = bars[index + 1].timestamp - bars[index].timestamp;
  return span > 0 ? index + (timestamp - bars[index].timestamp) / span : index;
}

export function interpolatedDrawingTimestamp(bars: readonly TimestampedBar[], index: number): number | undefined {
  if (!bars.length || !Number.isFinite(index)) return undefined;
  if (bars.length === 1) return index === 0 ? bars[0].timestamp : undefined;
  const before = Math.max(0, Math.min(bars.length - 2, Math.floor(index)));
  const start = bars[before].timestamp;
  return Math.round(start + (index - before) * (bars[before + 1].timestamp - start));
}

/** Adapt chart coordinates while keeping the existing drawing format and editor. */
export function remapReplayDrawingPoints<T extends { name?: string; points: DrawingPoint[] }>(
  drawing: T, source: readonly TimestampedBar[], target: readonly TimestampedBar[], sourceOffset = 0, targetOffset = 0,
): T {
  return { ...drawing, points: drawing.points.map(point => {
    const index = point.dataIndex == null ? undefined : point.dataIndex - sourceOffset;
    const timestamp = point.timestamp ?? (index == null ? undefined : interpolatedDrawingTimestamp(source, index));
    if (timestamp == null) return point;
    const projected = interpolatedDrawingIndex(target, timestamp);
    return projected == null ? point : { ...point, timestamp, dataIndex: projected + targetOffset };
  }) };
}

/** Map edits back to the source chart without rounding the untouched anchors. */
export function remapReplayDrawingEdits<T extends { id: string; name?: string; points: DrawingPoint[] }>(
  edited: T[], originals: T[], projected: T[],
  viewBars: readonly TimestampedBar[], sourceBars: readonly TimestampedBar[], sourceOffset: number,
): T[] {
  const firstSource = sourceBars[0]?.timestamp;
  const firstView = viewBars[0]?.timestamp;
  const partialFirstBar = firstSource != null && firstView != null
    && firstView < firstSource && firstSource < (viewBars[1]?.timestamp ?? Infinity);
  return edited.map(drawing => {
    const original = originals.find(item => item.id === drawing.id);
    const projection = projected.find(item => item.id === drawing.id);
    const mapped = remapReplayDrawingPoints(drawing, viewBars, sourceBars, 0, sourceOffset);
    return { ...mapped, points: mapped.points.map((point, index) => {
      const before = projection?.points[index];
      const after = drawing.points[index];
      if (before && original?.points[index] && before.timestamp === after.timestamp
          && before.dataIndex === after.dataIndex && before.value === after.value) return original.points[index];
      const timestamp = after.timestamp ?? (after.dataIndex == null ? undefined : viewBars[after.dataIndex]?.timestamp);
      if (!usesFreeAnnotationPosition(drawing.name) && partialFirstBar && timestamp === firstView) {
        return { ...point, timestamp: firstSource, dataIndex: sourceOffset };
      }
      return point;
    }) };
  });
}

export type TimeframeViewSourceMode = "aggregated" | "direct";

export type TimeframeViewSourceMetadataInput = {
  sourceSnapshotId: string;
  sourceTimeframe: string;
  targetTimeframe: string;
  mode: TimeframeViewSourceMode;
  firstTimestamp: number;
  lastTimestamp: number;
};

export function buildTimeframeViewSourceMetadata({
  sourceSnapshotId,
  sourceTimeframe,
  targetTimeframe,
  mode,
  firstTimestamp,
  lastTimestamp,
}: TimeframeViewSourceMetadataInput) {
  return {
    kind: "timeframe-view" as const,
    version: 1 as const,
    sourceSnapshotId,
    sourceTimeframe,
    targetTimeframe,
    mode,
    firstTimestamp,
    lastTimestamp,
  };
}

export function findTimeframeViewCursor<T extends TimestampedBar>(bars: readonly T[], timestamp: number) {
  if (!Number.isFinite(timestamp)) return -1;
  let cursor = -1;
  bars.forEach((bar, index) => {
    if (Number.isFinite(bar.timestamp) && bar.timestamp <= timestamp) cursor = index;
  });
  return cursor;
}

export function visibleTimeframeViewBars<T extends TimestampedBar>(
  bars: readonly T[],
  timestamp: number,
  inclusive = true,
) {
  if (!Number.isFinite(timestamp)) return [];
  return bars.filter((bar) => (
    Number.isFinite(bar.timestamp)
    && (inclusive ? bar.timestamp <= timestamp : bar.timestamp < timestamp)
  ));
}

/** Reuse the same calendar/session buckets as the chart; the result is exclusive. */
export function replayTimeframeEnd(timestamp: number, timeframe: string, timezone: string, fx: boolean) {
  const session = { timeZone: timezone, sessionStartHour: fx ? 17 : 0, sessionStartMinute: 0, weekStartsOn: fx ? 0 : 1 };
  const start = bucketStartTimestamp(timestamp, timeframe as FxTimeframe, session);
  return nextBucketStartTimestamp(start, timeframe as FxTimeframe, session);
}

/** Preserve the selected random period's fully revealed start and original end. */
export function rebaseReplayTaskToFinerBars(
  task: TrainingTask,
  bars: readonly TimestampedBar[],
  timeframe: string,
  timezone: string,
  fx: boolean,
): TrainingTask {
  const startCursor = findTimeframeViewCursor(bars, replayTimeframeEnd(task.startTimestamp, timeframe, timezone, fx) - 1);
  const endCursor = findTimeframeViewCursor(bars, replayTimeframeEnd(task.endTimestamp, timeframe, timezone, fx) - 1);
  if (startCursor < 0 || endCursor < startCursor
    || bars[startCursor].timestamp < task.startTimestamp || bars[endCursor].timestamp < task.endTimestamp) {
    throw new Error('该训练区间缺少小周期行情，请补齐训练数据后重试。');
  }
  return { ...task, startCursor, endCursor, startTimestamp: bars[startCursor].timestamp,
    endTimestamp: bars[endCursor].timestamp, requestedLength: task.requestedLength == null ? null : endCursor - startCursor };
}
