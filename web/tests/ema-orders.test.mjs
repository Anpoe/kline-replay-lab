import { mt4EmaOrderMatch, mt4EmaTrackingKey, parseMt4EmaTracking } from "../app/features/mt4/mt4EmaTracking.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { calculateEmaSeries } from "../app/lib/chartIndicators.ts";
import { emaOrderChoice, emaOrderPrice, emaOrderOffsetSpec, emaReentryReady, emaSettingsFromDraft } from "../app/lib/emaOrders.ts";
import { emaOrderDraftKey, parseEmaOrderDraft } from "../app/lib/emaOrderPreferences.ts";

test("uses quote prices for stocks and index contracts while honoring the contract tick", () => {
  const draft = { period: 20, side: "buy", direction: "below", offset: "2.13" };
  const indicator = { enabled: true, periods: [12, 20] };
  const index = emaOrderOffsetSpec(undefined, 0.5, 2);
  const stock = emaOrderOffsetSpec(undefined, 0.01, 2);
  assert.equal(index.unit, "price");
  assert.equal(emaOrderPrice(24000.24, emaSettingsFromDraft(draft, indicator, index).priceOffset, index.tick, index.precision), 23998);
  assert.equal(emaOrderPrice(100.05, emaSettingsFromDraft(draft, indicator, stock).priceOffset, stock.tick, stock.precision), 97.92);
  assert.equal(emaOrderOffsetSpec(undefined, 0, 2), null);
  assert.equal(emaOrderOffsetSpec(undefined, 0.01, -1), null);
});

test("restores all EMA choices in the same scope and defaults only for missing or damaged settings", () => {
  const draft = { period: 20, side: "sell", direction: "above", offset: "150.50" };
  assert.deepEqual(parseEmaOrderDraft(JSON.stringify(draft), "pips").draft, draft);
  assert.deepEqual(parseEmaOrderDraft(JSON.stringify({ ...draft, offset: "" }), "pips").draft, { ...draft, offset: "" });
  assert.equal(parseEmaOrderDraft(null, "price").draft.offset, "1");
  assert.equal(parseEmaOrderDraft('{"offset":true}', "pips").error.length > 0, true);
  assert.notEqual(emaOrderDraftKey(["training", "DE40"], "price"), emaOrderDraftKey(["mt4", "a", "DE40"], "price"));
  assert.notEqual(emaOrderDraftKey(["mt4", "a", "DE40"], "price"), emaOrderDraftKey(["mt4", "b", "DE40"], "price"));
  assert.notEqual(emaOrderDraftKey(["mt4", "a", "DE40"], "price"), emaOrderDraftKey(["mt4", "a", "DE40"], "pips"));
});

test("keeps a typed decimal offset and validates the price preview", () => {
  const indicator = { enabled: true, periods: [20] };
  const spec = emaOrderOffsetSpec(0.0001, 0.00001, 5);
  const draft = { period: 20, side: "buy", direction: "above", offset: "0." };
  const restore = offset => parseEmaOrderDraft(JSON.stringify({ ...draft, offset }), "pips").draft;
  assert.equal(restore("0.").offset, "0.");
  assert.equal(emaSettingsFromDraft(restore("0."), indicator, spec).priceOffset, 0);
  for (const value of ["0.5", ".5"]) {
    const settings = emaSettingsFromDraft(restore(value), indicator, spec);
    assert.equal(emaOrderPrice(1.03634, settings.priceOffset, spec.tick, spec.precision), 1.03639);
  }
  for (const value of [".", "1.2.3", "-0.5", "0x10"]) {
    assert.equal(emaSettingsFromDraft(restore(value), indicator, spec), null);
  }
});

test("EMA seeds from the first full period and uses only preceding closes", () => {
  const bars = [100, 102, 104, 110].map(close => ({ close }));
  assert.deepEqual(calculateEmaSeries(bars, [1, 3, 5]), [
    { ema1: 100 }, { ema1: 102 }, { ema1: 104, ema2: 102 }, { ema1: 110, ema2: 106 },
  ]);
  bars[3].close = 1000;
  assert.equal(calculateEmaSeries(bars, [3])[2].ema1, 102);
});

test("converts pip offsets to valid quote increments for FX and gold", () => {
  for (const [ema, offset, pipSize, tick, precision, target] of [
    [1.103456, -2.5, 0.0001, 0.00001, 5, 1.10321],
    [150.123, 2, 0.01, 0.001, 3, 150.143],
    [3100.125, -3, 0.01, 0.01, 2, 3100.1],
    [100.04, 0, 0.01, 0.05, 2, 100.05],
  ]) {
    const spec = emaOrderOffsetSpec(pipSize, tick, precision);
    assert.equal(spec.unit, "pips");
    const settings = emaSettingsFromDraft({ period: 20, side: "buy", direction: offset < 0 ? "below" : "above", offset: String(Math.abs(offset)) }, { enabled: true, periods: [20] }, spec);
    assert.equal(emaOrderPrice(ema, settings.priceOffset, spec.tick, spec.precision), target);
  }
});

test("rejects invalid or non-positive prices and missing tick sizes", () => {
  for (const [ema, offset, tick] of [[NaN, 1, 0.01], [1, -2, 0.01], [1, Infinity, 0.01], [1, 0, 0]]) {
    assert.equal(emaOrderPrice(ema, offset, tick, 2), null);
  }
});

test("tick rounding keeps small nonzero offsets on the chosen side of EMA", () => {
  assert.equal(emaOrderPrice(2000.004, 0.001, 0.01, 2), 2000.01);
  assert.equal(emaOrderPrice(2000.007, -0.001, 0.01, 2), 2000);
  assert.equal(emaOrderPrice(2000.01, -0.001, 0.01, 2), 2000);
});

test("selects limit or stop using the side's executable quote", () => {
  const buy = { period: 20, side: "buy", priceOffset: 0.0003 };
  const sell = { ...buy, side: "sell" };
  assert.equal(emaOrderChoice(buy, 1.101, 1.102, 1.1)?.orderType, "limit");
  assert.equal(emaOrderChoice(buy, 1.103, 1.102, 1.1)?.orderType, "stop");
  assert.equal(emaOrderChoice(sell, 1.101, 1.102, 1.1)?.orderType, "limit");
  assert.equal(emaOrderChoice(sell, 1.099, 1.102, 1.1)?.orderType, "stop");
  assert.equal(emaOrderChoice(buy, 1.102, 1.102, 1.1), undefined);
});

const mt4Run = { timeframe: 15, settings: { period: 20, side: "sell", priceOffset: 10 }, lastCandle: 3600000,
  price: 3740.67, orderType: "limit", ticket: 42, identity: "42:100:3" };

test("MT4 tracks a persisted ticket at its original timeframe and validates in-flight records", () => {
  assert.deepEqual(parseMt4EmaTracking(JSON.stringify(mt4Run)), mt4Run);
  const opening = { ...mt4Run, ticket: undefined, identity: undefined,
    command: { id: "sent-open", type: "open", submittedAt: 3600500 } };
  assert.equal(parseMt4EmaTracking(JSON.stringify(opening))?.command.id, "sent-open");
  assert.equal(parseMt4EmaTracking(JSON.stringify({ ...mt4Run, identity: "43:100:3" })), null);
  assert.equal(parseMt4EmaTracking(JSON.stringify({ ...opening, command: undefined })), null);
  assert.notEqual(mt4EmaTrackingKey("account-A", "XAUUSD"), mt4EmaTrackingKey("account-B", "XAUUSD"));
  assert.notEqual(mt4EmaTrackingKey("account-A", "XAUUSD"), mt4EmaTrackingKey("account-A", "EURUSD"));
});

test("MT4 matches the same pending ticket after a price change and recognizes its fill", () => {
  const pending = { ticket: 42, openTime: 100, type: 3, closeTime: 0, openPrice: 3741 };
  assert.equal(mt4EmaOrderMatch(mt4Run, pending), "pending");
  assert.equal(mt4EmaOrderMatch(mt4Run, { ...pending, type: 1 }), "filled");
  assert.equal(mt4EmaOrderMatch(mt4Run, { ...pending, closeTime: 110 }), "cancelled");
  assert.equal(mt4EmaOrderMatch(mt4Run, { ...pending, openTime: 105 }), undefined);
  assert.equal(mt4EmaOrderMatch(mt4Run, { ...pending, ticket: 43 }), undefined);
});

test("restores explicitly selected continuous mode and defaults old settings to one order", () => {
  const previous = { period: 20, side: "buy", direction: "below", offset: "2" };
  const indicator = { enabled: true, periods: [20] };
  const spec = emaOrderOffsetSpec(undefined, 0.01, 2);
  const stored = parseEmaOrderDraft(JSON.stringify({ ...previous, mode: "continuous" }), "price");
  assert.equal(emaSettingsFromDraft(stored.draft, indicator, spec).mode, "continuous");
  assert.equal(emaSettingsFromDraft(previous, indicator, spec).mode, "single");
  assert.ok(parseEmaOrderDraft(JSON.stringify({ ...previous, mode: "invalid" }), "price").error);
});

test("remembers the continuous schedule and gates the next submission by simulated time or chart candle", () => {
  const draft = { period: 20, side: "buy", direction: "below", offset: "1", mode: "continuous", reentryKind: "interval", intervalMinutes: "3" };
  const indicator = { enabled: true, periods: [20] };
  const spec = emaOrderOffsetSpec(undefined, 0.01, 2);
  const saved = parseEmaOrderDraft(JSON.stringify(draft), "price").draft;
  assert.deepEqual(saved, draft);
  const { reentry } = emaSettingsFromDraft(saved, indicator, spec);
  assert.deepEqual(reentry, { kind: "interval", minutes: 3 });
  assert.equal(emaReentryReady(reentry, 179999, true), false);
  assert.equal(emaReentryReady(reentry, 180000, false), true);
  for (const intervalMinutes of ["", "0", "1.5", "1441"]) {
    assert.equal(emaSettingsFromDraft({ ...saved, intervalMinutes }, indicator, spec), null);
  }
  assert.equal(emaSettingsFromDraft({ ...saved, mode: "single" }, indicator, spec).reentry, undefined);
  const candle = emaSettingsFromDraft({ ...saved, reentryKind: "candle" }, indicator, spec).reentry;
  assert.equal(emaReentryReady(candle, 60000, false), false);
  assert.equal(emaReentryReady(candle, 60000, true), true);
});
