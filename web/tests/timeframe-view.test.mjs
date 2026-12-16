import assert from "node:assert/strict";
import test from "node:test";

import {
  aggregateReplayChartBars,
  buildTimeframeViewSourceMetadata,
  findTimeframeViewCursor,
  remapReplayDrawingEdits,
  remapReplayDrawingPoints,
  visibleTimeframeViewBars,
} from "../app/lib/timeframeView.ts";

const bars = [
  { timestamp: 1_000, close: 10 },
  { timestamp: 2_000, close: 11 },
  { timestamp: 3_000, close: 12 },
  { timestamp: 4_000, close: 13 },
];

test("maps the current training timestamp to the latest target bar not in the future", () => {
  assert.equal(findTimeframeViewCursor(bars, 3_500), 2);
  assert.equal(findTimeframeViewCursor(bars, 500), -1);
});

test("keeps target-period view bars at or before the current training timestamp", () => {
  assert.deepEqual(visibleTimeframeViewBars(bars, 3_500), bars.slice(0, 3));
  assert.deepEqual(visibleTimeframeViewBars(bars, 500), []);
  assert.deepEqual(visibleTimeframeViewBars(bars, 3_000, false), bars.slice(0, 2));
});

test("larger replay candles use only the revealed source, including the open FX session", () => {
  const times = ["2025-03-09T20:59:00Z", "2025-03-09T21:00:00Z", "2025-03-09T21:01:00Z"];
  const source = times.map((time, index) => ({
    timestamp: Date.parse(time), open: index + 10, high: index + 12,
    low: index + 8, close: index + 11, volume: 100 + index,
  }));
  const instrument = { id: "EURUSD.FX", market: "FX", timezone: "America/New_York" };
  const result = aggregateReplayChartBars(source.slice(0, 2), "1d", instrument);
  assert.deepEqual(result.map(({ timestamp, open, high, low, close, volume }) => (
    { timestamp, open, high, low, close, volume }
  )), [
    { ...source[0], timestamp: Date.parse("2025-03-08T22:00:00Z") },
    source[1],
  ]);
});

test("editing a coarser drawing retains the original timestamp of untouched points", () => {
  const target = [bars[0], bars[2]];
  const drawings = [{ id: "segment", points: [{ timestamp: 2_000, dataIndex: 41, value: 10 },
    { timestamp: 4_000, dataIndex: 43, value: 15 }] }];
  const projected = drawings.map(drawing => remapReplayDrawingPoints(drawing, bars, target, 40));
  const edited = [{ ...projected[0], points: [projected[0].points[0], { timestamp: 1_000, dataIndex: 0, value: 12 }] }];
  assert.deepEqual(remapReplayDrawingEdits(edited, drawings, projected, target, bars, 40)[0].points, [
    drawings[0].points[0], { timestamp: 1_000, dataIndex: 40, value: 12 },
  ]);
});

test("new drawings on the first partial candle map to the first available source bar", () => {
  const view = [{ timestamp: 500 }, { timestamp: 3_000 }];
  const edited = [{ id: "view-drawing", points: [
    { timestamp: 500, dataIndex: 0, value: 12 },
    { timestamp: 3_000, dataIndex: 1, value: 14 },
  ] }];
  assert.deepEqual(remapReplayDrawingEdits(edited, [], [], view, bars, 40)[0].points, [
    { timestamp: 1_000, dataIndex: 40, value: 12 },
    { timestamp: 3_000, dataIndex: 42, value: 14 },
  ]);
});

test("builds a stable source metadata object for cached timeframe views", () => {
  assert.deepEqual(
    buildTimeframeViewSourceMetadata({
      sourceSnapshotId: "snapshot-1",
      sourceTimeframe: "5m",
      targetTimeframe: "1h",
      mode: "aggregated",
      firstTimestamp: 1_000,
      lastTimestamp: 4_000,
    }),
    {
      kind: "timeframe-view",
      version: 1,
      sourceSnapshotId: "snapshot-1",
      sourceTimeframe: "5m",
      targetTimeframe: "1h",
      mode: "aggregated",
      firstTimestamp: 1_000,
      lastTimestamp: 4_000,
    },
  );
});
