import test from 'node:test';
import assert from 'node:assert/strict';
import { chartShiftPlacement, includePriceBounds, isCandleInViewport, tradeViewportPlacement } from '../app/lib/chartViewport.mjs';
import { captureChartViewport, readReplayChartPeriod, readReplayChartViewport, restoreReplayChartAnchor, saveReplayChartPeriod, saveReplayChartViewport } from '../app/lib/replayChartViewport.ts';

test('the candle center stays under the triangle for every zoom level and shift position', () => {
  for (const width of [280, 640, 1000, 1800]) for (const barSpace of [2, 8, 18, 80, 200]) for (const percent of [5, 20, 38, 50]) {
    const placement = chartShiftPlacement(width, barSpace, percent);
    const candleX = Math.floor(width - placement.rightOffset - barSpace / 2 + 0.5);
    assert.ok(Math.abs(candleX - placement.x) <= 0.5);
    assert.equal(placement.x, width * (1 - percent / 100));
  }
  assert.deepEqual(chartShiftPlacement(1000, 100, 20), { x: 800, rightOffset: 150, percent: 20 });
});
test('placement uses the current plot width and handles unavailable sizes without moving a chart', () => {
  for (const width of [0, -1, NaN, Infinity]) assert.equal(chartShiftPlacement(width, 8, 20), null);
  for (const barSpace of [0, -1, NaN, Infinity]) assert.equal(chartShiftPlacement(1000, barSpace, 20), null);
  assert.equal(chartShiftPlacement(1000, 8, -10).percent, 5);
  assert.equal(chartShiftPlacement(1000, 8, 80).percent, 50);
  assert.equal(chartShiftPlacement(1000, 8, NaN).percent, 20);
});

test('recreating a replay restores the zoom and the same candle at its previous screen position', () => {
  const storage = new Map();
  const originalStorage = globalThis.sessionStorage;
  globalThis.sessionStorage = { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) };
  try {
    const bars = [1000, 2000, 3000, 4000].map(timestamp => ({ timestamp }));
    const previous = { getDataList: () => bars, getSize: () => ({ width: 900 }), getBarSpace: () => ({ bar: 19.36 }),
      getVisibleRange: () => ({ from: 0, to: 3 }), convertToPixel: () => ({ x: 423 }) };
    saveReplayChartViewport(previous, 'session-M1', 'candle_pane', 20, false);
    const saved = readReplayChartViewport('session-M1');
    assert.deepEqual(saved, { barSpace: 19.36, shift: 20, anchor: { timestamp: 2000, fraction: 0.47 } });
    assert.equal(readReplayChartViewport('session-M5'), undefined);
    saveReplayChartPeriod('session', 'EURUSD.FX', '5m');
    assert.equal(readReplayChartPeriod('session', 'EURUSD.FX'), '5m');
    assert.equal(readReplayChartPeriod('different-session', 'EURUSD.FX'), null);
    const moves = [];
    const recreated = { ...previous, isScrollEnabled: () => true, convertToPixel: () => ({ x: 317 }), scrollByDistance: distance => moves.push(distance) };
    assert.equal(restoreReplayChartAnchor(recreated, 'candle_pane', saved.anchor), true);
    assert.deepEqual(moves, [106]);
    assert.equal(restoreReplayChartAnchor(recreated, 'candle_pane', { ...saved.anchor, timestamp: 0 }), false);
    saveReplayChartViewport(previous, 'session-M1', 'candle_pane', 20, true);
    assert.equal(readReplayChartViewport('session-M1').anchor, undefined);
  } finally {
    if (originalStorage === undefined) delete globalThis.sessionStorage;
    else globalThis.sessionStorage = originalStorage;
  }
});

test('automatic price range includes pending order levels above and below the visible candles', () => {
  const candles = { from: 1975, to: 2025, range: 50, realFrom: 1975, realTo: 2025, realRange: 50,
    displayFrom: 1975, displayTo: 2025, displayRange: 50 };
  assert.strictEqual(includePriceBounds(candles, Infinity, -Infinity), candles);
  assert.strictEqual(includePriceBounds(candles, 1997, 2010), candles);
  assert.deepEqual(includePriceBounds(candles, 1875, 2050), {
    from: 1875, to: 2050, range: 175, realFrom: 1875, realTo: 2050, realRange: 175,
    displayFrom: 1875, displayTo: 2050, displayRange: 175,
  });
});

test('inspection captures an independent viewport without saving or changing replay progress', () => {
  const range = { from: 90, to: 120, range: 30, realFrom: 90, realTo: 120, realRange: 30, displayFrom: 90, displayTo: 120, displayRange: 30 };
  const chart = { getDataList: () => [{ timestamp: 1000 }, { timestamp: 2000 }, { timestamp: 3000 }],
    getSize: () => ({ width: 800 }), getBarSpace: () => ({ bar: 18 }), getVisibleRange: () => ({ from: 0, to: 2 }),
    convertToPixel: () => ({ x: 320 }), getDrawPaneById: () => ({ getYAxisComponentById: () => ({ getAutoCalcTickFlag: () => false, getRange: () => range }) }) };
  const view = captureChartViewport(chart, 'candle_pane', 20, false);
  assert.deepEqual(view.anchor, { timestamp: 2000, fraction: .4 });
  assert.equal(view.barSpace, 18); assert.equal(view.shift, 20);
  range.from = 1;
  assert.equal(view.priceRange.from, 90, 'inspection changes must not mutate the return viewport');
});

test('latest-candle visibility includes partially visible bodies and excludes offscreen history', () => {
  for (const x of [0, 5, 800, 999, 1000, -4, 1004]) assert.equal(isCandleInViewport(x,1000,10),true);
  for (const x of [-5,-100,1005,1500,NaN,Infinity,undefined]) assert.equal(isCandleInViewport(x,1000,10),false);
  assert.equal(isCandleInViewport(0,0,10),false);
  assert.equal(isCandleInViewport(0,1000,0),false);
});

test('trade focus fits the entire lifecycle with horizontal and price breathing room at every viewport width', () => {
  const bars = Array.from({ length: 2000 }, (_, index) => ({ timestamp: 1000 + index * 60000, low: 90 + index / 100, high: 110 + index / 100 }));
  const trade = { entryTimestamp: bars[100].timestamp, exitTimestamp: bars[1600].timestamp, entryPrice: 95, exitPrice: 135 };
  for (const width of [250, 800, 1600]) {
    const view = tradeViewportPlacement(bars, trade, width, 16, [{ timestamp: bars[80].timestamp, price: 70 }]);
    assert.equal(view.from, 80); assert.equal(view.to, 1600);
    assert.ok((view.to - view.from + 1) * view.barSpace <= width * .72);
    assert.ok(view.min < 70 && view.max > 135);
    assert.ok(view.barSpace > 0 && view.barSpace < 1);
  }
  const short = tradeViewportPlacement(bars, { ...trade, exitTimestamp: bars[101].timestamp }, 1000, 12);
  assert.equal(short.barSpace, 12, 'short trades preserve a comfortable existing candle scale');
});

test('open trades end at revealed data and gaps use candle counts instead of elapsed wall time', () => {
  const bars = [1000, 2000, 900000, 1000000].map(timestamp => ({ timestamp, low: 90, high: 110 }));
  const open = tradeViewportPlacement(bars, { entryTimestamp: 1500, entryPrice: 100 }, 300, 8);
  assert.equal(open.from, 0); assert.equal(open.to, 3); assert.equal(open.barSpace, 8);
  const aggregated = tradeViewportPlacement(bars, { entryTimestamp: 1500, entryPlotTimestamp: 1000, exitTimestamp: 950000, exitPlotTimestamp: 900000, entryPrice: 100, exitPrice: 80 }, 800, 20);
  assert.equal(aggregated.from, 0); assert.equal(aggregated.to, 2); assert.ok(aggregated.min < 80);
  assert.equal(tradeViewportPlacement([], { entryTimestamp: 1, entryPrice: 1 }, 500, 16), null);
  assert.equal(tradeViewportPlacement(bars, { entryTimestamp: 2000000, entryPrice: 1 }, 500, 16), null);
});

test('a refreshed chart restores the historical candle while continuous drawing keeps scrolling locked', () => {
  let enabled = false;
  let x = -7600;
  const chart = {
    getSize: () => ({ width: 1000 }),
    getDataList: () => [1, 2, 3, 4].map(timestamp => ({ timestamp })),
    convertToPixel: ({ timestamp }) => { assert.equal(timestamp, 2); return { x }; },
    isScrollEnabled: () => enabled,
    setScrollEnabled: value => { enabled = value; },
    scrollByDistance: distance => { if (enabled) x += distance; },
  };
  const anchor = { timestamp: 2, fraction: 0.4 };
  assert.equal(restoreReplayChartAnchor(chart, 'candle_pane', anchor), true);
  assert.equal(x, 400);
  assert.equal(enabled, false);
  chart.scrollByDistance = () => { throw Error('disposed'); };
  assert.throws(() => restoreReplayChartAnchor(chart, 'candle_pane', anchor), /disposed/);
  assert.equal(enabled, false);
});
