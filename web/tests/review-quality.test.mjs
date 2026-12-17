import test from "node:test";
import assert from "node:assert/strict";
import { calculateDeterministicReviewMetrics, refreshReviewEvidence } from "../app/lib/reviewMetrics.ts";
import { analyzeReview } from "../app/features/review/reviewQuality.ts";

const close = { id: "p", side: "long", qty: 1, entryPrice: 100, entryTimestamp: 1,
  initialRisk: 10, exitPrice: 110, exitTimestamp: 2, status: "closed", exitReason: "take_profit", realizedPnl: 10 };
const bars = Array.from({length: 32}, (_, index) => ({
  timestamp: index + 1, open: 100, close: 100, high: [101, 150, 115][index] ?? 101, low: index === 1 ? 50 : 99,
}));
function review(position = close, candles = bars, actions = [], events = []) {
  const positions = [position];
  const metrics = calculateDeterministicReviewMetrics({ positions, bars: candles, initialCapital: 1000 });
  return analyzeReview(metrics.trades, positions, candles, 30, 0, actions, events);
}
test("protective exits use fills, never later extremes on the exit candle", () => {
  const { rows: [{trade, after}], exits } = review();
  assert.equal(trade.mfe, 10);
  assert.equal(trade.mae, -1);
  assert.equal(trade.mfeTimestamp, 2);
  assert.equal(after.bestR, 0.5);
  assert.equal(after.bestTime, 3);
  assert.equal(exits.profit.filters.half.length, 1);
});
test("short stop target and return to entry use the original direction", () => {
  const position = {...close, side: "short", exitReason: "stop_loss", takeProfit: 90, realizedPnl: -10};
  const candles = bars.map(bar => bar.timestamp === 5 ? {...bar, low: 89} : bar);
  const {exits, rows} = review(position, candles);
  assert.equal(exits.loss.filters.target.length, 1);
  assert.equal(rows[0].after.targetTime, 5);
  assert.equal(rows[0].after.entryTime, 3);
  assert.equal(review({...position, takeProfit: undefined}, candles).exits.loss.targets, 0);
});
test("incomplete windows, conflicts and corporate actions stay out of post-exit rates", () => {
  for (const result of [review(close, bars.slice(0,-1)), review({...close, intrabarAmbiguous:true}),
    review(close,bars,[{barTimestamp:3}]), review({...close,initialRisk:undefined}), review(close,bars.slice(1))]) {
    assert.equal(result.exits.profit.qualified, 0);
    assert.equal(result.exits.profit.filters.half.length, 0);
  }
});
test("entry and giveback groups use risk and only evidence during the trade", () => {
  const {groups} = review({...close, exitTimestamp: 3, exitReason: "order", exitPrice: 100, realizedPnl: 0},
    bars.map(bar => bar.timestamp === 2 ? {...bar, close: 94} : bar));
  assert.equal(groups.entry.matches.length, 1);
  assert.equal(groups.manage.matches.length, 1);
  assert.equal(review().groups.entry.total, 0);
});

test("legacy reviews retain saved totals and reconstruct protective fills without mutating the snapshot", () => {
  const state = { positions: [close], events: [], executionProfile: {spreadBps:0} };
  const saved = calculateDeterministicReviewMetrics({positions:[close], bars, initialCapital:1000});
  saved.version = "2026.10-v4";
  saved.trades[0].mfe = 50;
  const current = refreshReviewEvidence(saved, state, bars);
  assert.equal(current.trades[0].mfe, 10);
  assert.equal(current.netPnl, saved.netPnl);
  assert.equal(saved.trades[0].mfe, 50);
  assert.equal(refreshReviewEvidence(saved, state, []).trades[0].evidenceComplete, false);
});

const loss = {...close, exitPrice:90, exitReason:"stop_loss", realizedPnl:-10};
const moved = {...close, exitReason:"stop_loss"};
const change = {type:"trailing_stop_moved", barTimestamp:1, payload:{positionId:"p", previousPrice:90, nextPrice:110}};

test("loss stops without a target use entry, not exit, as the 1R and 2R baseline", () => {
  const {exits,rows} = review(loss);
  assert.equal(exits.loss.rows.length,1);
  assert.equal(rows[0].after.oneTime,3);
  assert.equal(rows[0].after.twoTime,undefined);
  const short = review({...loss, side:"short",exitPrice:110},bars.map(b=>b.timestamp===4?{...b,low:80}:b));
  assert.equal(short.rows[0].after.twoTime,4);
  assert.equal(short.exits.loss.filters.two.length,1);
  assert.equal(review(loss,bars.slice(0,-1)).exits.loss.filters.unavailable.length,1);
});
test("a stop move must belong to this position and holding period, including partial exits", () => {
  for (const event of [{...change,barTimestamp:3},{...change,payload:{...change.payload,positionId:"other"}},
    {...change,payload:{...change.payload,nextPrice:null}}, {...change,payload:{...change.payload,previousPrice:null}}]) {
    assert.equal(review(moved,bars,[],[event]).exits.trailing.rows.length,0);
  }
  const result=review({...moved,id:"p:partial:o:2"},bars,[],[change,change]);
  assert.equal(result.exits.trailing.rows.length,1);
  assert.equal(result.exits.trailing.filters.half.length,1);
  assert.equal(result.exits.trailing.net,10);
  assert.equal(review(close,bars,[],[change]).exits.trailing.rows.length,0);
  assert.equal(review(close).exits.profit.rows.length,1);
});
test("cash continuation remains available without frozen initial risk", () => {
  const {exits,rows}=review({...moved,initialRisk:undefined},bars,[],[change]);
  assert.equal(exits.trailing.rows.length,1);
  assert.equal(exits.trailing.filters.unavailable.length,1);
  assert.equal(rows[0].after.bestCash,5);
  assert.equal(rows[0].after.bestR,undefined);
  assert.equal(exits.trailing.filters.half.length,0);
});
