import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const indicators = await import("../app/lib/chartIndicators.ts");

test("normalizes MA and EMA settings without accepting unusable periods", () => {
  const value = indicators.normalizeMovingAverageSettings({
    ma: { enabled: false, periods: [0, 5.4, 5, 999, "20"] },
    ema: { enabled: true, periods: [] },
  });

  assert.deepEqual(value.ma, { enabled: false, periods: [1, 5, 500, 20] });
  assert.deepEqual(value.ema, { enabled: true, periods: [12, 26] });
});

test("limits each moving-average group to six unique lines", () => {
  assert.deepEqual(
    indicators.normalizeMovingAveragePeriods([2, 3, 5, 8, 13, 21, 34, 34], [5]),
    [2, 3, 5, 8, 13, 21],
  );
});

test("normalizes MACD periods and keeps older preferences disabled by default", () => {
  assert.deepEqual(indicators.normalizeMacdSettings(undefined), indicators.defaultMacdSettings);
  assert.deepEqual(
    indicators.normalizeMacdSettings({ enabled: true, periods: [0, "26.6", 999] }),
    { enabled: true, periods: [12, 27, 500] },
  );
});

test("keeps older indicator preferences compatible and bounds the ATR period", () => {
  assert.deepEqual(indicators.normalizeAtrSettings(undefined), { enabled: false, period: 14 });
  assert.deepEqual(indicators.normalizeAtrSettings({ enabled: true, period: "20.5" }), { enabled: true, period: 21 });
  assert.deepEqual(indicators.normalizeAtrSettings({ enabled: true, period: 999 }), { enabled: true, period: 500 });
  assert.deepEqual(indicators.normalizeAtrSettings({ enabled: true, period: "" }), { enabled: true, period: 14 });
});

test("ATR uses Wilder smoothing, accounts for gaps, and leaves the warm-up blank", () => {
  const bars = [
    { high: 103, low: 101, close: 102 },
    { high: 109, low: 107, close: 108 },
    { high: 109, low: 106, close: 107 },
    { high: 104, low: 102, close: 103 },
  ];
  assert.equal(indicators.calculateLatestAtr(bars, 5), null);
  assert.equal(indicators.calculateLatestAtr(bars, 2, 1), null);
  assert.equal(indicators.calculateLatestAtr(bars, 2, 2), 4.5);
  assert.equal(indicators.calculateLatestAtr(bars, 2, 3), 3.75);
  assert.equal(indicators.calculateLatestAtr(bars, 2), 4.375);
  assert.equal(indicators.calculateLatestAtr(bars, 1), 5);
});

test("wires MA and EMA into the price pane and MACD into a separate pane", async () => {
  const [chart, workbench, styles, menu, editor] = await Promise.all([
    readFile(new URL("../app/components/KLineReplayChart.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/TrainingWorkbench.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../app/components/ChartIndicatorMenu.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/ChartIndicatorEditor.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(chart, /PRICE_INDICATOR_PANE = "candle_pane"/);
  assert.match(chart, /chart\.createIndicator\(override, true\)/);
  assert.match(chart, /chart\.overrideIndicator\(override\)/);
  assert.match(chart, /chart\.createIndicator\(\{ name: "MACD", calcParams: settings\.periods \}, false\)/);
  assert.match(chart, /chart\.removeIndicator\(\{ name: "MACD" \}\)/);
  assert.match(workbench, /<ChartIndicatorMenu settings=\{movingAverageSettings\}/);
  assert.match(menu, /aria-label="图表指标设置"/);
  assert.match(editor, /aria-label="MACD 指标"/);
  assert.match(editor, /aria-label="ATR 周期"/);
  assert.match(workbench, /MOVING_AVERAGE_SETTINGS_KEY/);
  assert.match(workbench, /className="mobile-indicator-settings"/);
  assert.match(styles, /\.indicator-popover/);
});
