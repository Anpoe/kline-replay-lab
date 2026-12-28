import { TIMEFRAME_IDS } from "../timeframeCatalog.ts";
import {
  aggregate5mToTimeframe, aggregateM1To5m, bucketStartTimestamp, nextBucketStartTimestamp,
  type FxCandle, type FxTimeframe,
} from "./dukascopyAggregation.ts";

// Include the opening of every calendar bucket crossing the left edge.
export function fxAggregationStart(from: number) {
  return Math.min(...TIMEFRAME_IDS.map(tf => bucketStartTimestamp(from, tf)));
}

// The watermark describes fully scanned time, including minutes with no ticks.
// Never close a period using the last quote or synthesize empty intervals.
export function closedFxPeriods(minutes: FxCandle[], from: number, until: number, prefix: FxCandle[] = []) {
  const result = new Map<FxTimeframe, FxCandle[]>();
  const base = aggregateM1To5m(minutes);
  const history = prefix.concat(base);
  for (const tf of TIMEFRAME_IDS) {
    if (tf === "1m") continue;
    const bars = tf === "5m" ? base : aggregate5mToTimeframe(history, tf);
    result.set(tf, bars.filter(bar => {
      const end = nextBucketStartTimestamp(bar.timestamp, tf);
      return end > from && end <= until;
    }));
  }
  return result;
}

export function changedFxCandles(expected: FxCandle[], stored: FxCandle[]) {
  const byTime = new Map(stored.map(bar => [bar.timestamp, bar]));
  return expected.filter(bar => {
    const old = byTime.get(bar.timestamp);
    return !old || old.open !== bar.open || old.high !== bar.high || old.low !== bar.low
      || old.close !== bar.close || old.volume !== bar.volume;
  });
}
