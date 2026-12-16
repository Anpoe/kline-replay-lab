import test from "node:test";
import assert from "node:assert/strict";
import { chartLinkIndex, drawingLinkData, drawingTradeKeys, toggleDrawingTrade } from "../app/lib/drawingTradeLinks.ts";
import { buildMt4HistoryMarkers, mt4TradeKey } from "../app/lib/mt4History.mjs";

test("绘图多选、取消与清空保留绘图属性和原始可见状态", () => {
  const source = { visible: true, extendData: { text: "区间", drawingOptions: { timeframes: ["5m"] } } };
  const keys = toggleDrawingTrade(toggleDrawingTrade([], "a"), "b");
  const drawing = JSON.parse(JSON.stringify({ ...source, extendData: drawingLinkData(source, [...keys, "a"]) }));
  assert.deepEqual(drawingTradeKeys(drawing), ["a", "b"]);
  assert.deepEqual(toggleDrawingTrade(keys, "a"), ["b"]);
  assert.deepEqual(drawingLinkData(drawing, []), source.extendData);
  assert.deepEqual(drawingTradeKeys(source), []);
  assert.equal(drawing.visible, true);
});

test("计划与绘图共用交易标记，不重复标记没有关联的交易", () => {
  const links = chartLinkIndex([{ extendData: { linkedTradeKeys: ["a", "b", null] } }],
    new Map([["a", ["p1", "p2"]], ["c", ["p1"]], ["d", []]]));
  assert.deepEqual([...links.trades], ["a", "b", "c"]);
  assert.deepEqual([...links.linkedPlans], ["p1", "p2"]);
});

test("MT4 同一笔开平仓使用相同关联键，隔离账户、品种和重复票号", () => {
  const now = Date.UTC(2026, 10, 2);
  const order = { symbol: "EURUSD", ticket: 5, type: 0, openTime: now / 1000, closeTime: now / 1000 + 3600 };
  const marker = time => buildMt4HistoryMarkers([order], [{ timestamp: time }], 15, "account")[0];
  const key = marker(now).tradeKey;
  assert.equal(marker(now + 3600000).eventKind, "exit");
  assert.equal(marker(now + 3600000).tradeKey, key);
  assert.notEqual(key, mt4TradeKey("other", order.symbol, 5, order.openTime));
  assert.notEqual(key, mt4TradeKey("account", "GBPUSD", 5, order.openTime));
  assert.notEqual(key, mt4TradeKey("account", order.symbol, 5, order.openTime + 1));
});
