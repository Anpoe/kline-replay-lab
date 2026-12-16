import assert from "node:assert/strict";
import test from "node:test";
import {
  advanceReplayCursor,
  rewindReplayCursor,
  firstReplaySkippedBarIndex,
  isReplayOrderDueAtBar,
  isReplayTradingSessionBar,
  normalizeReplayTradingSession,
  replayTradingSessionForAdvance,
} from "../app/lib/replayTradingSession.ts";
import { timeframeBucketKey } from "../app/lib/timeframeAggregation.ts";
import { bucketStartTimestamp } from "../app/lib/fx/dukascopyAggregation.ts";
import { executeBarStep, DEFAULT_EXECUTION_COST_PROFILE } from "../app/lib/executionEngine.ts";

const session = { enabled: true, startTime: "07:00", endTime: "18:00", skipWeekends: false };
const bar = (time, overrides = {}) => ({ timestamp: Date.parse(time), open: 100, high: 101, low: 99, close: 100, ...overrides });
const bars = [
  bar("2026-09-07T17:55:00+08:00"),
  bar("2026-09-07T18:00:00+08:00", { low: 89 }),
  bar("2026-09-08T06:55:00+08:00"),
  bar("2026-09-08T07:00:00+08:00"),
  bar("2026-09-08T07:05:00+08:00"),
  bar("2026-09-08T07:10:00+08:00"),
];
const advance = (options = {}) => advanceReplayCursor({
  bars, cursor: 0, requestedCount: 1, endCursor: bars.length - 1,
  session, timeframe: "5m", timezone: "Asia/Shanghai", ...options,
});

const minuteBars = Array.from({ length: 41 }, (_, index) => bar(
  new Date(Date.parse("2026-09-07T10:00:00Z") + index * 60_000).toISOString(),
));
const chartStep = (options = {}) => advanceReplayCursor({
  bars: minuteBars, cursor: 4, requestedCount: 1, timeframe: "1m", timezone: "UTC",
  stepBucketKey: timestamp => timeframeBucketKey(timestamp, "5m", "UTC"),
  ...options,
});

test("steps by the selected chart candle while keeping the execution timeline unchanged", () => {
  assert.equal(chartStep(), 9);
  assert.equal(chartStep({ cursor: 2 }), 9);
  assert.equal(chartStep({ requestedCount: 5 }), 29);
  assert.equal(chartStep({ stepBucketKey: undefined }), 5);
  assert.equal(chartStep({ stepBucketKey: timestamp => timeframeBucketKey(timestamp, "15m", "UTC") }), 29);
  assert.equal(chartStep({ endCursor: 7 }), 7);
  assert.equal(chartStep({ cursor: 39 }), 40);
  assert.equal(chartStep({ cursor: 40 }), 40);
  assert.equal(minuteBars.length, 41);
});

test("rewinds one chart candle and respects the training start even inside a candle", () => {
  const options = { bars: minuteBars, cursor: 14, startCursor: 0,
    stepBucketKey: timestamp => timeframeBucketKey(timestamp, "5m", "UTC") };
  assert.equal(rewindReplayCursor(options), 9);
  assert.equal(rewindReplayCursor({ ...options, cursor: 12 }), 9);
  assert.equal(rewindReplayCursor({ ...options, cursor: 9, startCursor: 7 }), 7);
  assert.equal(rewindReplayCursor({ ...options, cursor: 8, startCursor: 7 }), 7);
  assert.equal(rewindReplayCursor({ ...options, cursor: 7, startCursor: 7 }), 7);
  assert.equal(rewindReplayCursor({ ...options, stepBucketKey: undefined }), 13);
});

test("chart stepping counts trading-session candles and retains the scheduled-order pause", () => {
  assert.equal(chartStep({ cursor: 4, session: { ...session, startTime: "10:10", endTime: "10:17" } }), 14);
  assert.equal(chartStep({ cursor: 14, session: { ...session, startTime: "10:10", endTime: "10:17" } }), 16);
  assert.equal(chartStep({ scheduledOrderTimestamps: [minuteBars[8].timestamp] }), 7);
  assert.equal(chartStep({ cursor: 7, scheduledOrderTimestamps: [minuteBars[8].timestamp] }), 14);
  const restricted = { ...session, startTime: "10:10", endTime: "10:17" };
  assert.equal(chartStep({ cursor: 4, session: restricted, scheduledOrderTimestamps: [minuteBars[13].timestamp] }), 14);
});

test("calendar chart steps use actual buckets across missing dates and unequal months", () => {
  const calendarBars = ["01-30", "01-31", "02-02", "02-27", "02-28", "03-02", "03-31", "04-01"]
    .map(date => bar(`2026-${date}T12:00:00Z`));
  const options = { bars: calendarBars, cursor: 1, requestedCount: 1, timeframe: "1d", timezone: "UTC",
    stepBucketKey: timestamp => timeframeBucketKey(timestamp, "1mo", "UTC") };
  assert.equal(advanceReplayCursor(options), 4);
  assert.equal(advanceReplayCursor({ ...options, cursor: 4 }), 6);
  assert.equal(advanceReplayCursor({ ...options, requestedCount: 2 }), 6);
  assert.equal(rewindReplayCursor({ ...options, cursor: 6 }), 4);
});

test("FX chart steps reuse the session rollover and historical DST buckets", () => {
  const fxBars = ["03-06T21:55", "03-06T22:00", "03-06T22:05", "03-08T21:00", "03-08T21:05", "03-09T21:00"]
    .map(time => bar(`2026-${time}:00Z`));
  const options = { bars: fxBars, cursor: 0, requestedCount: 1, timeframe: "5m", timezone: "America/New_York",
    stepBucketKey: timestamp => String(bucketStartTimestamp(timestamp, "1d", {
      timeZone: "America/New_York", sessionStartHour: 17, sessionStartMinute: 0, weekStartsOn: 0,
    })) };
  assert.equal(advanceReplayCursor(options), 2);
  assert.equal(advanceReplayCursor({ ...options, cursor: 2 }), 4);
  assert.equal(rewindReplayCursor({ ...options, cursor: 4 }), 2);
});

test("skips from the exclusive session end to its inclusive start without removing history", () => {
  const original = structuredClone(bars);
  const cursor = advance();
  assert.equal(cursor, 3);
  assert.deepEqual(bars.slice(0, cursor + 1), original.slice(0, 4));
  assert.deepEqual(bars, original);
  assert.equal(advance({ cursor }), 4);
});

test("fast forward counts only candles within the chosen session", () => {
  assert.equal(advance({ requestedCount: 3 }), 5);
});

test("reminder mode reveals outside-hours candles and preserves scheduled-order pauses", () => {
  const reminder = { ...session, remindOutsideHours: true };
  assert.equal(isReplayTradingSessionBar(bars[1].timestamp, { session: reminder, timeframe: "5m", timezone: "Asia/Shanghai" }), false);
  assert.equal(advance({ session: reminder }), 1);
  assert.equal(advance({ session: reminder, requestedCount: 5, scheduledOrderTimestamps: [bars[2].timestamp] }), 1);
  assert.equal(replayTradingSessionForAdvance(reminder).enabled, false);
  const weekend = replayTradingSessionForAdvance({ ...reminder, skipWeekends: true });
  assert.equal(weekend.enabled, false);
  assert.equal(weekend.skipWeekends, true);
});

test("manual skip lands on the first in-session candle and requires a destination within the task", () => {
  const reminder = { ...session, remindOutsideHours: true };
  const options = { cursor: 1, session: reminder, manualSessionSkip: true,
    stepBucketKey: () => "same chart candle", scheduledOrderTimestamps: [bars[3].timestamp] };
  assert.equal(advance(options), 3);
  assert.equal(advance({ ...options, endCursor: 2 }), 1);
  assert.equal(advance({ ...options, cursor: 0 }), 0);
  assert.equal(advance({ ...options, randomRun: true }), 1);
  assert.equal(advance({ ...options, liveMode: true }), 1);
  assert.equal(advance({ ...options, timeframe: "1d" }), 1);
  assert.equal(advance({ ...options, session: { ...reminder, enabled: false, skipWeekends: true } }), 1);
});

test("identifies the first candle at which a replay session skip begins", () => {
  assert.equal(firstReplaySkippedBarIndex({
    bars,
    cursor: 0,
    destination: advance(),
    session,
    timeframe: "5m",
    timezone: "Asia/Shanghai",
  }), 1);
  assert.equal(firstReplaySkippedBarIndex({
    bars,
    cursor: 0,
    destination: 1,
    session,
    timeframe: "5m",
    timezone: "Asia/Shanghai",
  }), 1);
  assert.equal(firstReplaySkippedBarIndex({
    bars,
    cursor: 0,
    destination: 0,
    session,
    timeframe: "5m",
    timezone: "Asia/Shanghai",
  }), null);
});

test("automatically skips weekend candles without enabling a daily session", () => {
  const weekendBars = [
    bar("2026-09-11T17:55:00+08:00"),
    bar("2026-09-12T09:00:00+08:00"),
    bar("2026-09-13T09:00:00+08:00"),
    bar("2026-09-14T07:00:00+08:00"),
    bar("2026-09-14T07:05:00+08:00"),
  ];
  const options = {
    bars: weekendBars,
    cursor: 0,
    endCursor: weekendBars.length - 1,
    requestedCount: 1,
    session: { ...session, enabled: false, skipWeekends: true },
    timeframe: "5m",
    timezone: "Asia/Shanghai",
  };
  assert.equal(advanceReplayCursor(options), 3);
  assert.equal(advanceReplayCursor({ ...options, requestedCount: 2 }), 4);
  assert.equal(firstReplaySkippedBarIndex({ ...options, destination: 3 }), 1);
  assert.equal(isReplayTradingSessionBar(weekendBars[1].timestamp, options), false);
  assert.equal(isReplayTradingSessionBar(weekendBars[3].timestamp, options), true);
  assert.equal(advanceReplayCursor({
    ...options,
    session: { ...options.session, skipWeekends: false },
  }), 1);
});

test("evaluates the weekend in the market timezone and keeps exclusions unchanged", () => {
  const boundaryBars = [
    bar("2026-09-12T01:00:00Z"), // Friday evening in New York.
    bar("2026-09-12T04:00:00Z"), // Saturday midnight in New York.
    bar("2026-09-14T13:00:00Z"), // Monday morning in New York.
  ];
  const options = {
    bars: boundaryBars,
    cursor: 0,
    endCursor: boundaryBars.length - 1,
    requestedCount: 1,
    session: { ...session, enabled: false, skipWeekends: true },
    timeframe: "5m",
    timezone: "America/New_York",
  };
  assert.equal(isReplayTradingSessionBar(boundaryBars[0].timestamp, options), true);
  assert.equal(isReplayTradingSessionBar(boundaryBars[1].timestamp, options), false);
  assert.equal(advanceReplayCursor(options), 2);
  for (const excluded of [
    { randomRun: true },
    { liveMode: true },
    { timeframe: "1d" },
  ]) assert.equal(advanceReplayCursor({ ...options, ...excluded }), 1);
  assert.equal(isReplayTradingSessionBar(boundaryBars[1].timestamp, {
    ...options,
    session: { ...options.session, skipWeekends: false },
  }), true);
});

test("does not fill an order when replay re-enters its creation candle", () => {
  const createdAt = bars[3].timestamp;
  assert.equal(isReplayOrderDueAtBar({ createdAt }, createdAt), false);
  assert.equal(isReplayOrderDueAtBar({ createdAt }, bars[4].timestamp), true);
  assert.equal(
    isReplayOrderDueAtBar({ createdAt, executeAtTimestamp: bars[5].timestamp }, bars[4].timestamp),
    false,
  );
  assert.equal(
    isReplayOrderDueAtBar({ createdAt, executeAtTimestamp: bars[5].timestamp }, bars[5].timestamp),
    true,
  );
});

test("uses the chart timezone and supports minute precision", () => {
  assert.equal(advance({ timezone: "UTC" }), 1);
  assert.equal(advance({ session: { ...session, startTime: "07:05" } }), 4);
});

test("uses the selected display timezone for training hours while keeping weekends on market time", () => {
  const goldBars = [
    bar("2026-01-02T09:30:00Z"), // New York 04:30, Beijing 17:30.
    bar("2026-01-02T09:45:00Z"), // New York 04:45, Beijing 17:45.
    bar("2026-01-02T10:00:00Z"), // Beijing 18:00, exclusive end.
  ];
  const options = {
    bars: goldBars,
    cursor: 0,
    requestedCount: 1,
    session,
    timeframe: "15m",
    timezone: "America/New_York",
    sessionTimeZone: "Asia/Shanghai",
  };
  assert.equal(isReplayTradingSessionBar(goldBars[1].timestamp, options), true);
  assert.equal(isReplayTradingSessionBar(goldBars[1].timestamp, { ...options, sessionTimeZone: undefined }), false);
  assert.equal(isReplayTradingSessionBar(goldBars[2].timestamp, options), false);
  assert.equal(advanceReplayCursor(options), 1);
  assert.equal(firstReplaySkippedBarIndex({ ...options, destination: 2 }), 2);

  const fridayNewYork = bar("2026-09-12T01:00:00Z"); // Saturday in Beijing.
  const saturdayNewYork = bar("2026-09-12T04:00:00Z");
  const weekendOptions = {
    ...options,
    session: { ...session, enabled: false, skipWeekends: true },
  };
  assert.equal(isReplayTradingSessionBar(fridayNewYork.timestamp, weekendOptions), true);
  assert.equal(isReplayTradingSessionBar(saturdayNewYork.timestamp, weekendOptions), false);
});

test("supports an overnight session and excludes its end", () => {
  const overnightBars = ["21:55", "22:00", "23:55", "00:00", "06:55", "07:00", "22:00"]
    .map((time, index) => bar(`2026-09-${index < 3 ? "07" : "08"}T${time}:00+08:00`));
  const options = { bars: overnightBars, endCursor: 6, session: { ...session, startTime: "22:00", endTime: "07:00" } };
  assert.equal(advance(options), 1);
  assert.equal(advance({ ...options, cursor: 2 }), 3);
  assert.equal(advance({ ...options, cursor: 4 }), 6);
});

test("uses timezone daylight saving rules for each historical candle", () => {
  const dstBars = [
    bar("2026-03-06T22:55:00Z"), // New York 17:55, before DST
    bar("2026-03-06T23:00:00Z"),
    bar("2026-03-09T10:55:00Z"), // New York 06:55, after DST
    bar("2026-03-09T11:00:00Z"),
  ];
  assert.equal(advance({ bars: dstBars, endCursor: 3, timezone: "America/New_York" }), 3);
});

test("leaves disabled, random, live, daily and larger replay advances unchanged", () => {
  for (const options of [
    { session: { ...session, enabled: false } }, { randomRun: true }, { liveMode: true },
    ...["1d", "1w", "1mo"].map((timeframe) => ({ timeframe })),
  ]) assert.equal(advance(options), 1);
});

test("reaches the original task boundary even when no in-session candle remains", () => {
  assert.equal(advance({ endCursor: 2 }), 2);
  assert.equal(advance({ cursor: 2, endCursor: 2 }), 2);
  assert.equal(advance({ cursor: 5 }), 5);
  assert.equal(advance({ bars: [], cursor: 0, endCursor: 0 }), 0);
});

test("scheduled orders pause stepping within the current session and are cancelled across a skip", () => {
  const scheduledOrderTimestamps = [bars[3].timestamp];
  assert.equal(advance({ requestedCount: 5, session: { ...session, enabled: false }, scheduledOrderTimestamps }), 2);
  assert.equal(advance({ scheduledOrderTimestamps }), 3);
  assert.equal(advance({ requestedCount: 5, scheduledOrderTimestamps: [bars[5].timestamp] }), 5);
  assert.equal(advance({ cursor: 3, requestedCount: 5, scheduledOrderTimestamps: [bars[5].timestamp] }), 4);
});

test("execution engine keeps protective exits available without session settlement", () => {
  let state = { orders: [], positions: [{
    id: "position", side: "long", qty: 1, entryPrice: 100, entryTimestamp: bars[0].timestamp,
    entryOrderId: "open", status: "open", stopLoss: 90,
  }], cashBalance: 900 };
  const fills = [];
  for (let index = 1; index <= advance(); index += 1) {
    const result = executeBarStep({ ...state, bar: bars[index], profile: DEFAULT_EXECUTION_COST_PROFILE, capitalMode: true });
    state = { orders: result.remainingOrders, positions: result.positions, cashBalance: result.cashBalance };
    fills.push(...result.fills);
  }
  assert.equal(fills.length, 1);
  assert.equal(fills[0].reason, "stop_loss");
  assert.equal(fills[0].timestamp, bars[1].timestamp);
  assert.equal(fills[0].price, 90);
  assert.equal(state.positions[0].status, "closed");
  assert.equal(state.cashBalance, 990);
});

test("session-end close exits at the first skipped candle open before protective levels", () => {
  const result = executeBarStep({
    orders: [{
      id: "session-close:position",
      action: "close",
      side: "sell",
      qty: 1,
      createdAt: bars[1].timestamp,
      positionId: "position",
      orderType: "market",
      reason: "session_end",
    }],
    positions: [{
      id: "position", side: "long", qty: 1, entryPrice: 100, entryTimestamp: bars[0].timestamp,
      entryOrderId: "open", status: "open", stopLoss: 90,
    }],
    bar: bars[1],
    profile: DEFAULT_EXECUTION_COST_PROFILE,
    cashBalance: 900,
    capitalMode: true,
    skipProtectiveExits: true,
  });
  assert.equal(result.fills.length, 1);
  assert.equal(result.fills[0].reason, "session_end");
  assert.equal(result.fills[0].timestamp, bars[1].timestamp);
  assert.equal(result.fills[0].price, bars[1].open);
  assert.equal(result.positions[0].status, "closed");
  assert.equal(result.cashBalance, 1000);
});

test("legacy or corrupt stored sessions default to unrestricted replay", () => {
  assert.deepEqual(normalizeReplayTradingSession(undefined), { ...session, enabled: false });
  for (const value of [null, [], { ...session, startTime: "25:00" }, { ...session, endTime: "07:00" }]) {
    assert.equal(normalizeReplayTradingSession(value).enabled, false);
  }
  assert.deepEqual(normalizeReplayTradingSession(session), session);
  assert.equal(normalizeReplayTradingSession({ ...session, skipWeekends: true }).skipWeekends, true);
});
