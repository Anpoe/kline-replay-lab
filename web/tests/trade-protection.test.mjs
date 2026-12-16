import assert from "node:assert/strict";
import test from "node:test";

import {
  deriveProtectionLines,
  commonPositionStopLoss,
  draftStopLossLine,
  protectionLineText,
  consumeOrderStopDraft,
} from "../app/lib/tradeProtection.ts";

test("risk-sized scaling in can reuse only a common, valid stop from the same side", () => {
  const long = { side: "long", stopLoss: 92 };
  const short = { side: "short", stopLoss: 108 };
  assert.equal(commonPositionStopLoss([long, long, short], "buy", 100), 92);
  assert.equal(commonPositionStopLoss([long, short], "sell", 100), 108);
  assert.equal(commonPositionStopLoss([long], "sell", 100), undefined);
  assert.equal(commonPositionStopLoss([long, { ...long, stopLoss: 90 }], "buy", 100), undefined);
  assert.equal(commonPositionStopLoss([long, { side: "long" }], "buy", 100), undefined);
  assert.equal(commonPositionStopLoss([long], "buy", 92), undefined);
  assert.equal(commonPositionStopLoss([short], "sell", 108), undefined);
  assert.equal(commonPositionStopLoss([short], "sell", 107, 2), undefined);
  assert.equal(commonPositionStopLoss([long], "buy", NaN), undefined);
});

const openPosition = {
  id: "open-1",
  status: "open",
  side: "long",
  entryTimestamp: 1_000,
  stopLoss: 92,
  takeProfit: 115,
};

const closedPosition = {
  id: "closed-1",
  status: "closed",
  side: "long",
  entryTimestamp: 2_000,
  stopLoss: 88,
  takeProfit: 118,
};

test("training protection uses available quantity and the account's display and settlement rules", () => {
  const trade = { ...openPosition, entryPrice: 100, qty: 3 };
  const config = { currentTimestamp: 3_000, positions: [trade], hoveredClosedPositionId: null, movable: true };
  const valuations = { digits: 2, mode: "capital", currency: "CNY" };
  const [stop, target] = deriveProtectionLines({ ...config, valuation: valuations });
  assert.deepEqual(protectionLineText(stop), { label: "SL #1 · 92.00", estimate: "预计 -24.00 CNY" });
  assert.equal(protectionLineText(target).estimate, "预计 +45.00 CNY");
  assert.equal(protectionLineText(stop, 101).estimate, "预计 +3.00 CNY");
  const [returnStop] = deriveProtectionLines({ ...config, valuation: { ...valuations, mode: "return" } });
  assert.equal(protectionLineText(returnStop).estimate, "预计 -8.00%");
  const economics = { settlementMode: "margin", quantityUnit: "lot", quoteBasis: "bid", contractSize: 100_000, baseCurrency: "EUR", quoteCurrency: "USD", accountCurrency: "EUR" };
  const [fxStop] = deriveProtectionLines({ ...config,
    positions: [{ ...trade, side: "short", entryPrice: 1, qty: .01, stopLoss: 1.1, instrumentEconomics: economics }],
    valuation: { ...valuations, digits: 5, currency: "USD" },
  });
  assert.equal(protectionLineText(fxStop).estimate, "预计 -90.91 EUR");
  assert.equal(protectionLineText(fxStop, 1.2).estimate, "预计 -166.67 EUR");
  const [futureStop] = deriveProtectionLines({ ...config, currentTimestamp: 999, valuation: valuations });
  assert.equal(protectionLineText(futureStop).estimate, undefined);
});

test("keeps a closed trade's stop hidden until its history row is hovered", () => {
  const baseInput = {
    currentTimestamp: 3_000,
    positions: [openPosition, closedPosition],
    movable: true,
  };

  const hidden = deriveProtectionLines({
    ...baseInput,
    hoveredClosedPositionId: null,
  });
  assert.deepEqual(hidden.map((line) => line.id), [
    "open-1:stop-loss",
    "open-1:take-profit",
  ]);

  const hovered = deriveProtectionLines({
    ...baseInput,
    hoveredClosedPositionId: "closed-1",
  });
  assert.deepEqual(hovered.at(-1), {
    id: "closed-1:historical-stop-loss",
    kind: "stop-loss",
    price: 88,
    timestamp: 2_000,
    label: "历史 SL",
    movable: false,
    source: "position",
    positionId: "closed-1",
    side: "long",
  });
});

test("formats a preview stop independently of positions, including when valuation is unavailable", () => {
  const draft = { price: 91, timestamp: 3000, digits: 2 };
  const line = draftStopLossLine({ ...draft, loss: { side: "buy", amount: 24, currency: "USD" } });
  assert.equal(line.source, "draft");
  assert.equal(line.movable, false);
  assert.deepEqual(protectionLineText(line), { label: "预设止损 · 91.00", estimate: "买入预计亏损 24.00 USD" });
  const movable = draftStopLossLine({ ...draft, movable: true, loss: { side: "buy", amount: 24, currency: "USD" } });
  assert.equal(movable.movable, true);
  assert.deepEqual(protectionLineText(movable, 93.126), { label: "预设止损 · 93.13" });
  assert.equal(protectionLineText(movable, 91.001).estimate, "买入预计亏损 24.00 USD");
  assert.deepEqual(protectionLineText(draftStopLossLine(draft)), { label: "预设止损 · 91.00", estimate: "预计亏损 —" });
  assert.equal(draftStopLossLine({ ...draft, price: 0 }), undefined);
  assert.equal(draftStopLossLine({ ...draft, price: Infinity }), undefined);
});

test("adds a movable opening-gap threshold guide without exposing a price label", () => {
  const lines = deriveProtectionLines({
    currentTimestamp: 3_000,
    openingGapPreviousClose: 100,
    openingGapMode: "high",
    openingGapUnit: "percent",
    openingGapThreshold: 3,
    positions: [],
    hoveredClosedPositionId: null,
    movable: true,
  });

  assert.deepEqual(lines[0], {
    id: "opening-gap-threshold",
    kind: "opening-gap-threshold",
    price: 103,
    timestamp: 3_000,
    label: "高开不买阈值",
    movable: true,
    source: "rule",
  });
});

test("only the stop price carried by an accepted order consumes the corresponding draft", () => {
  assert.equal(consumeOrderStopDraft("92.00000", 92), "");
  assert.equal(consumeOrderStopDraft("89", 92), "89");
  assert.equal(consumeOrderStopDraft("92", undefined), "92");
  assert.equal(consumeOrderStopDraft("92", 0), "92");
  assert.equal(consumeOrderStopDraft("", 92), "");
});
