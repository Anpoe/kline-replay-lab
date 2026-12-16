import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Mt4Bridge } from "../local-data/mt4-bridge.mjs";

const quote = { symbol: "EURUSD.a", digits: 5, point: 0.00001, bid: 1.1, ask: 1.1002, quoteTime: 1800000000,
  minLot: 0.01, maxLot: 100, lotStep: 0.01, contractSize: 100000, tickValue: 1, tickSize: 0.00001,
  stopLevel: 10, freezeLevel: 0, tradeAllowed: true };
function snapshot(overrides = {}) {
  return { protocolVersion: 1, sessionId: "terminal-1", capturedAt: 1800000000,
    account: { login: "12345", server: "Broker-Demo", mode: "demo", currency: "USD", balance: 10000,
      equity: 10000, margin: 0, freeMargin: 10000, profit: 0, connected: true, tradeAllowed: true, allowReal: false },
    symbols: [quote], orders: [], history: [], chart: { symbol: "EURUSD.a", timeframe: 5, bars: [] }, receipts: [], ...overrides };
}

test('pending modification requires a capable terminal, preserves ticket and protections, and refuses position entry edits',async t=>{
  const f=await fixture(t),order={ticket:42,symbol:quote.symbol,type:2,lots:.1,openPrice:1.09,stopLoss:1.08,takeProfit:1.12,profit:0,swap:0,commission:0,openTime:1799990000,closeTime:0,closePrice:0,magic:1};
  await f.heartbeat(snapshot({executionVersion:2,orders:[order]}));await f.enable();
  const edit={type:'protect',ticket:42,price:1.095,stopLoss:1.08,takeProfit:1.12};
  await assert.rejects(()=>f.command(undefined,edit),/更新/);
  await f.heartbeat(snapshot({executionVersion:3,orders:[order]}));
  await assert.rejects(()=>f.command(undefined,{...edit,price:1.11}),/方向/);
  const queued=await f.command(undefined,edit);assert.equal(queued.commands[0].ticket,42);assert.equal(queued.commands[0].price,1.095);assert.equal(queued.commands[0].stopLoss,1.08);
});
async function fixture(t) {
  const root = await mkdtemp(path.join(os.tmpdir(), "kline-mt4-"));
  let time = 1800000000000;
  const bridge = await new Mt4Bridge({ root, now: () => time }).init();
  t.after(() => rm(root, { force: true, recursive: true }));
  const pairing = await bridge.ui({ action: "pair" });
  const heartbeat = (data = snapshot()) => bridge.terminal(pairing.token, { ...data, capturedAt: Math.floor(time / 1000) });
  const enable = () => bridge.ui({ action: "enable", accountKey: bridge.status().accountKey, confirmation: "12345" });
  const command = (id = "11111111-1111-4111-8111-111111111111", fields = {}) => bridge.ui({ action: "command", command: {
    id, accountKey: bridge.status().accountKey, type: "open", symbol: "EURUSD.a", side: "buy", orderType: "market",
    lots: 0.01, price: 0, stopLoss: 0, takeProfit: 0, slippage: 20, ...fields } });
  return { bridge, root, pairing, heartbeat, enable, command, advance: ms => { time += ms; } };
}

test("pending-price capability downgrade never retries a delivered command", async t => {
  for (const delivered of [false, true]) {
    const f = await fixture(t);
    const order = { ticket: 42, symbol: quote.symbol, type: 2, lots: .1, openPrice: 1.09, stopLoss: 1.08, takeProfit: 1.12, profit: 0, swap: 0, commission: 0, openTime: 1799990000, closeTime: 0, closePrice: 0, magic: 1 };
    const data = snapshot({ executionVersion: 3, orders: [order] });
    await f.heartbeat(data); await f.enable();
    await f.command(undefined, { type: "protect", ticket: 42, price: 1.095, stopLoss: 1.08, takeProfit: 1.12 });
    if (delivered) assert.ok((await f.heartbeat(data)).wire);
    assert.equal((await f.heartbeat({ ...data, executionVersion: 2 })).wire, "");
    assert.equal(f.bridge.status().commands[0].status, delivered ? "unknown" : "failed");
    assert.equal((await f.heartbeat(data)).wire, "");
  }
});
test("first use pairs, validates snapshots and requires explicit enable", async t => {
  const f = await fixture(t);
  assert.equal(f.bridge.status().connection, "waiting");
  await assert.rejects(() => f.bridge.terminal("bad", snapshot()), /凭证/);
  await f.heartbeat();
  await assert.rejects(() => f.command(), /开启/);
  await f.enable();
  const result = await f.command();
  assert.equal(result.commands[0].status, "queued");
  assert.equal(f.bridge.status().snapshot.account.balance, 10000);
});
test("terminal clock offset is optional, preserved and bounded", async t => {
  const f = await fixture(t); await f.heartbeat();
  assert.equal(f.bridge.status().snapshot.serverUtcOffset, undefined);
  await f.heartbeat(snapshot({ serverUtcOffset: 7200 }));
  assert.equal(f.bridge.status().snapshot.serverUtcOffset, 7200);
  assert.equal(f.bridge.status().snapshot.capturedAt, 1800000000);
  await assert.rejects(() => f.heartbeat(snapshot({ serverUtcOffset: 86400 })), /终端时差/);
});
test("risk sizing requires capable EA, recomputes lots and remains idempotent", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable();
  const input = { sizingMode: "risk-percent", riskPercent: 1, lots: 0.01, stopLoss: 1.09 };
  await assert.rejects(() => f.command(undefined, input), /更新/);
  await f.heartbeat(snapshot({ executionVersion: 2 }));
  const result = await f.command(undefined, input);
  assert.equal(result.commands[0].lots, 0.09);
  assert.equal((await f.command(undefined, input)).commands.length, 1);
  const wire = (await f.heartbeat(snapshot({ executionVersion: 2 }))).wire.split("|");
  assert.equal(wire.length, 23); assert.equal(wire[16], "risk-percent"); assert.equal(wire[17], "1");
  assert.equal((await f.heartbeat(snapshot({ executionVersion: 2 }))).wire, "");
});
test("gap filter binds the current market-buy bar and rejects blocked or stale context", async t => {
  const f = await fixture(t);
  const chart = { symbol: quote.symbol, timeframe: 5, bars: [
    { timestamp: 1799999700000, open: 1.1, high: 1.11, low: 1.09, close: 1.1, volume: 10 },
    { timestamp: 1800000000000, open: 1.1001, high: 1.11, low: 1.09, close: 1.1002, volume: 10 }] };
  await f.heartbeat(snapshot({ executionVersion: 2, chart })); await f.enable();
  const input = { gapMode: "high", gapUnit: "percent", gapThreshold: 0.1, gapTimeframe: 5, gapBarTime: 1800000000000 };
  await assert.rejects(() => f.command(undefined, { ...input, gapThreshold: 0.0001 }), /不符合/);
  await assert.rejects(() => f.command(undefined, { ...input, gapBarTime: 1799999700000 }), /重新读取/);
  await f.command(undefined, input);
  const wire = (await f.heartbeat(snapshot({ executionVersion: 2, chart }))).wire.split("|");
  assert.equal(wire[18], "high"); assert.equal(wire[22], "1800000000");
});
test("capability downgrade before delivery rejects advanced command without dispatch", async t => {
  const f = await fixture(t); await f.heartbeat(snapshot({ executionVersion: 2 })); await f.enable();
  await f.command(undefined, { sizingMode: "risk-percent", riskPercent: 1, stopLoss: 1.09 });
  assert.equal((await f.heartbeat()).wire, "");
  assert.equal(f.bridge.status().commands[0].status, "failed");
});
test("same command id is idempotent, conflicting reuse fails and delivery happens once", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable(); await f.command();
  assert.equal((await f.command()).commands.length, 1);
  await assert.rejects(() => f.command(undefined, { lots: 0.02 }), /重复/);
  const delivery = await f.heartbeat();
  assert.match(delivery.wire, /^11111111/);
  assert.equal((await f.heartbeat()).wire, "");
  await f.heartbeat(snapshot({ receipts: [{ id: "11111111-1111-4111-8111-111111111111", status: "succeeded", ticket: 9001, error: "" }] }));
  assert.equal(f.bridge.status().commands[0].ticket, 9001);
  assert.equal(f.bridge.status().commands[0].status, "succeeded");
});
test("lost delivery, heartbeat expiry and restart never replay an order", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable(); await f.command(); await f.heartbeat();
  f.advance(16000);
  assert.equal(f.bridge.status().connection, "offline");
  assert.equal(f.bridge.status().commands[0].status, "unknown");
  assert.equal((await f.heartbeat()).wire, "");
  const restarted = await new Mt4Bridge({ root: f.root, now: () => 1800000016000 }).init();
  assert.equal(restarted.status().enabled, false);
  assert.equal((await restarted.terminal(f.pairing.token, snapshot())).wire, "");
  assert.equal(restarted.status().commands[0].status, "unknown");
});
test("the same demo terminal resumes after a broker disconnect without dispatching old commands", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable(); await f.command();
  const offline = snapshot(); offline.account = { ...offline.account, connected: false, tradeAllowed: false };
  assert.equal((await f.heartbeat(offline)).wire, "");
  const interrupted = f.bridge.status();
  assert.equal(interrupted.connection, "offline");
  assert.equal(interrupted.enabled, false);
  assert.equal(interrupted.reconnecting, true);
  assert.equal(interrupted.commands[0].status, "cancelled");
  await assert.rejects(() => f.command("22222222-2222-4222-8222-222222222222"), /连接/);
  f.advance(23000);
  await f.heartbeat(offline);
  assert.equal(f.bridge.status().reconnecting, true);
  assert.equal((await f.heartbeat()).wire, "");
  assert.equal(f.bridge.status().enabled, true);
  assert.equal(f.bridge.status().reconnecting, false);
  assert.equal((await f.command("22222222-2222-4222-8222-222222222222")).commands[0].status, "queued");
});
test("a brief demo heartbeat gap can recover and a long broker outage requires a new enable", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable();
  f.advance(16000);
  assert.equal(f.bridge.status().connection, "offline");
  assert.equal(f.bridge.status().reconnecting, true);
  await f.heartbeat();
  assert.equal(f.bridge.status().enabled, true);
  const offline = snapshot(); offline.account = { ...offline.account, connected: false, tradeAllowed: false };
  for (let i = 0; i < 4; i++) { f.advance(15000); await f.heartbeat(offline); }
  assert.equal(f.bridge.status().reconnecting, false);
  await f.heartbeat();
  assert.equal(f.bridge.status().enabled, false);
});
test("demo reconnect respects manual pause, permission changes, account identity and delivery uncertainty", async t => {
  for (const scenario of ["pause", "permission", "account", "delivered", "receipt"]) {
    const f = await fixture(t); await f.heartbeat(); await f.enable();
    if (scenario === "delivered" || scenario === "receipt") { await f.command(); assert.ok((await f.heartbeat()).wire); }
    const offline = snapshot(); offline.account = { ...offline.account, connected: false, tradeAllowed: false };
    if (scenario === "receipt") offline.receipts = [{ id: "11111111-1111-4111-8111-111111111111", status: "succeeded", ticket: 42, error: "" }];
    assert.equal((await f.heartbeat(offline)).wire, "");
    if (scenario === "delivered") {
      assert.equal(f.bridge.status().reconnecting, false);
      assert.equal(f.bridge.status().commands[0].status, "unknown");
    }
    if (scenario === "pause") await f.bridge.ui({ action: "pause" });
    if (scenario === "permission") {
      const denied = snapshot(); denied.account.tradeAllowed = false;
      await f.heartbeat(denied);
    }
    if (scenario === "account") {
      const other = snapshot(); other.account.login = "67890";
      await f.heartbeat(other);
    }
    assert.equal((await f.heartbeat()).wire, "");
    assert.equal(f.bridge.status().enabled, scenario === "receipt", scenario);
  }
});
test("real accounts still require manual enable after a broker disconnect", async t => {
  const f = await fixture(t);
  const real = snapshot(); real.account = { ...real.account, mode: "real", allowReal: true };
  await f.heartbeat(real);
  await f.bridge.ui({ action: "enable", accountKey: f.bridge.status().accountKey, confirmation: "12345", acceptReal: true });
  await f.heartbeat({ ...real, account: { ...real.account, connected: false, tradeAllowed: false } });
  assert.equal(f.bridge.status().reconnecting, false);
  await f.heartbeat(real);
  assert.equal(f.bridge.status().enabled, false);
});
test("account switch blocks old commands and real accounts need both approvals", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable(); await f.command();
  const real = snapshot(); real.account = { ...real.account, mode: "real", server: "Broker-Live" };
  assert.equal((await f.heartbeat(real)).wire, "");
  assert.equal(f.bridge.status().commands[0].status, "cancelled");
  await assert.rejects(() => f.enable(), /实盘/);
  real.account.allowReal = true; await f.heartbeat(real);
  await assert.rejects(() => f.enable(), /实盘/);
  await f.bridge.ui({ action: "enable", accountKey: f.bridge.status().accountKey, confirmation: "12345", acceptReal: true });
  assert.equal(f.bridge.status().enabled, true);
});
test("volume, stale quotes, stops and serial queue use broker rules", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable();
  await assert.rejects(() => f.command(undefined, { lots: 0.015 }), /手数/);
  await assert.rejects(() => f.command(undefined, { stopLoss: 1.09999 }), /止损/);
  await f.command();
  await assert.rejects(() => f.command("22222222-2222-4222-8222-222222222222"), /未完成/);
  await f.bridge.ui({ action: "pause" });
  assert.equal((await f.heartbeat()).wire, "");
  f.advance(61000); await f.heartbeat(); await f.enable();
  await assert.rejects(() => f.command("33333333-3333-4333-8333-333333333333"), /报价/);
});
test("different terminal instance cannot hijack a live pairing", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable();
  await assert.rejects(() => f.heartbeat(snapshot({ sessionId: "terminal-2" })), /另一个/);
  f.advance(16000); await f.heartbeat(snapshot({ sessionId: "terminal-2" }));
  assert.equal(f.bridge.status().enabled, false);
});
test("malformed snapshots and unsolicited receipts do not change command state", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable(); await f.command();
  await f.heartbeat(snapshot({ receipts: [{ id: "11111111-1111-4111-8111-111111111111", status: "succeeded", ticket: 1, error: "" }] }));
  assert.equal(f.bridge.status().commands[0].status, "sent");
  await assert.rejects(() => f.heartbeat(snapshot({ symbols: [{ ...quote, ask: NaN }] })), /报价/);
  assert.equal(f.bridge.status().snapshot.symbols[0].ask, quote.ask);
});
test("late and repeated receipts reconcile unknown results without another delivery", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable(); await f.command(); await f.heartbeat();
  f.advance(16000); f.bridge.status();
  const data = snapshot({ receipts: [{ id: "11111111-1111-4111-8111-111111111111", status: "succeeded", ticket: 9010, error: "" }] });
  const first = await f.heartbeat(data), second = await f.heartbeat(data);
  assert.equal(first.wire, ""); assert.equal(second.wire, ""); assert.equal(first.ack, second.ack);
  assert.equal(f.bridge.status().commands[0].status, "succeeded");
});
test("close, cancel and protection target the current broker ticket", async t => {
  const f = await fixture(t);
  const order = { ticket: 123, symbol: quote.symbol, type: 0, lots: 0.01, openPrice: 1.1, stopLoss: 0, takeProfit: 0,
    profit: 2, swap: -1, commission: -1, openTime: 1800000000, closeTime: 0, closePrice: 0, magic: 0 };
  await f.heartbeat(snapshot({ orders: [order] })); await f.enable();
  await assert.rejects(() => f.command(undefined, { type: "cancel", ticket: 123 }), /订单/);
  await assert.rejects(() => f.command(undefined, { type: "close", ticket: 124 }), /订单/);
  await f.command(undefined, { type: "protect", ticket: 123, stopLoss: 1.09, takeProfit: 1.11 });
  assert.equal(f.bridge.status().commands[0].type, "protect");
});
test("concurrent duplicate submissions persist one command and restart cancels an unsent command", async t => {
  const f = await fixture(t); await f.heartbeat(); await f.enable();
  await Promise.all([f.command(), f.command(), f.command()]);
  assert.equal(f.bridge.status().commands.length, 1);
  const restarted = await new Mt4Bridge({ root: f.root, now: () => 1800000000000 }).init();
  assert.equal(restarted.status().commands[0].status, "cancelled");
  assert.equal((await restarted.terminal(f.pairing.token, snapshot())).wire, "");
});
test("broker symbol suffixes survive the wire and missing symbols are rejected", async t => {
  const f = await fixture(t); const name = "EUR/USD:a";
  await assert.rejects(() => f.heartbeat(snapshot({ symbols: [{ ...quote, symbol: undefined }] })), /品种名称/);
  await f.heartbeat(snapshot({ symbols: [{ ...quote, symbol: name }], chart: { symbol: name, timeframe: 5, bars: [] } }));
  await f.enable(); await f.command(undefined, { symbol: name });
  const result = await f.heartbeat(snapshot({ symbols: [{ ...quote, symbol: name }], chart: { symbol: name, timeframe: 5, bars: [] } }));
  assert.equal(result.wire.split("|")[7], name);
});
test("broker tick increments and rejection recovery are explicit", async t => {
  const f = await fixture(t);
  await f.heartbeat(snapshot({ symbols: [{ ...quote, tickSize: 0.001 }] })); await f.enable();
  await assert.rejects(() => f.command(undefined, { stopLoss: 1.0996 }), /跳动单位/);
  await f.command(); await f.heartbeat();
  await f.heartbeat(snapshot({ receipts: [{ id: "11111111-1111-4111-8111-111111111111", status: "failed", ticket: 0, error: "MT4 error 130" }] }));
  const c = f.bridge.status().commands[0];
  assert.equal(c.status, "failed"); assert.match(c.error, /调整价格/); assert.equal(c.rawError, "MT4 error 130");
});

test("MT4 keeps background EMA tickets and their original periods through chart changes and restart", async t => {
  const f = await fixture(t);
  const gold = { ...quote, symbol: "XAUUSD", digits: 2, point: 0.01, tickSize: 0.01, bid: 2001, ask: 2002 };
  const data = snapshot({ executionVersion: 3, emaTrackingVersion: 1, orderCount: 0, symbols: [quote, gold] });
  const orders = [];
  const heartbeat = (extra = {}) => f.heartbeat({ ...data, orderCount: orders.length, orders, ...extra });
  await f.heartbeat(data);
  await f.enable();
  const key = f.bridge.status().accountKey;
  const lastCandle = 1799998800000;
  const eurId = "11111111-1111-4111-8111-111111111111", goldId = "22222222-2222-4222-8222-222222222222";
  const start = (id, symbol, timeframe, price, priceOffset) => ({ action: "ema-start",
    command: { id, accountKey: key, type: "open", symbol, side: "buy", orderType: "limit", price, lots: 0.01 },
    tracking: { timeframe, lastCandle, ema: price - priceOffset, settings: { period: 2, side: "buy", priceOffset } } });
  const eurStart = start(eurId, quote.symbol, 5, 1.09, -0.001);
  await f.bridge.ui(eurStart);
  await f.bridge.ui(eurStart);
  assert.equal(f.bridge.status().commands.length, 1);
  assert.match((await heartbeat()).wire, /^11111111/);
  const order = (ticket, symbol, openPrice, stopLoss, takeProfit) => ({ ticket, symbol, openPrice, stopLoss, takeProfit,
    type: 2, lots: .01, profit: 0, swap: 0, commission: 0, openTime: 1799999810, closeTime: 0, closePrice: 0, magic: 1 });
  const acknowledge = (id, ticket, status = "succeeded") => heartbeat({ receipts: [{ id, status, ticket, error: status === "failed" ? "MT4 error 130" : "" }] });
  orders.push(order(42, quote.symbol, 1.09, 1.08, 1.12));
  assert.match((await acknowledge(eurId, 42)).emaWire, /\|5\|1799998800000/);
  await f.bridge.ui({ action: "select", symbol: gold.symbol, timeframe: 15 });
  await f.bridge.ui(start(goldId, gold.symbol, 15, 1997, -2));
  assert.match((await heartbeat()).wire, /^22222222/);
  orders.push(order(43, gold.symbol, 1997, 1975, 2020));
  await acknowledge(goldId, 43);
  await f.bridge.ui({ action: "select", symbol: gold.symbol, timeframe: 30 });

  // No browser sends the price modifications. Both arrive from their own terminal candle data.
  const clips = [{ id: eurId, timestamp: 1799999400000, closes: [1.098, 1.098] },
    { id: goldId, timestamp: 1799999100000, closes: [2000, 2000] }];
  let result = await heartbeat({ emaBars: clips });
  assert.equal(result.timeframe, 30);
  const eur = result.wire.split("|");
  assert.deepEqual(eur.slice(6, 8), ["protect", quote.symbol]);
  assert.deepEqual(eur.slice(11), ["1.097", "1.08", "1.12", "20", "42", "1799999810", "2", "1.09"]);
  orders[0].openPrice = 1.097;
  await acknowledge(eur[0], 42);
  result = await heartbeat({ emaBars: clips });
  const metal = result.wire.split("|");
  assert.deepEqual(metal.slice(6, 8), ["protect", gold.symbol]);
  assert.deepEqual(metal.slice(11), ["1998", "1975", "2020", "20", "43", "1799999810", "2", "1997"]);
  orders[1].openPrice = 1998;
  await acknowledge(metal[0], 43);
  assert.equal((await heartbeat({ emaBars: clips })).wire, "");

  const restored = await new Mt4Bridge({ root: f.root, now: () => 1800000000000 }).init();
  assert.equal((await restored.terminal(f.pairing.token, { ...data, orders, orderCount: 2, emaBars: clips })).wire, "");
  assert.deepEqual(restored.status().emaTracks.map(run => [run.symbol, run.timeframe, run.ticket]), [[quote.symbol, 5, 42], [gold.symbol, 15, 43]]);
  assert.equal(restored.status().enabled, false);

  // A stop remains associated on a rejected or acknowledged-but-still-present cancel.
  await f.bridge.ui({ action: "ema-stop", id: eurId, accountKey: key });
  let cancel = (await heartbeat()).wire.split("|");
  assert.equal(cancel[6], "cancel"); assert.equal(cancel[15], "42");
  await acknowledge(cancel[0], 42, "failed");
  assert.equal(f.bridge.status().emaTracks[0].finished, undefined);
  assert.equal((await heartbeat({ emaBars: [{ ...clips[0], timestamp: 1799999700000 }] })).wire, "");
  await f.bridge.ui({ action: "ema-stop", id: eurId, accountKey: key });
  cancel = (await heartbeat()).wire.split("|");
  await acknowledge(cancel[0], 42);
  assert.equal(f.bridge.status().emaTracks[0].finished, undefined);
  orders.shift();
  orders[0].type = 0; // Gold pending fills before the next close.
  assert.equal((await heartbeat()).wire, "");
  assert.deepEqual(f.bridge.status().emaTracks.map(run => run.status), ["已停止跟踪并撤单。", "动态挂单已成交，跟踪已停止。"]);
});


test("adopting confirmed browser tracking keeps the ticket without issuing an order", async t => {
  const f = await fixture(t);
  const order = { ticket: 42, symbol: quote.symbol, type: 2, lots: .1, openPrice: 1.09, stopLoss: 1.08,
    takeProfit: 1.12, profit: 0, swap: 0, commission: 0, openTime: 1799998800, closeTime: 0, closePrice: 0, magic: 1, comment: "KLC:tracked" };
  const data = snapshot({ executionVersion: 3, emaTrackingVersion: 1, orders: [order] });
  await f.heartbeat(data);
  await f.enable();
  const tracking = { ticket: 42, identity: "42:1799998800:2", timeframe: 30, orderType: "limit", price: 1.09,
    lastCandle: 1799996400000, settings: { period: 5, side: "buy", priceOffset: -0.002 } };
  const request = { action: "ema-adopt", accountKey: f.bridge.status().accountKey, symbol: quote.symbol, tracking };
  await assert.rejects(() => f.bridge.ui({ ...request, tracking: { ...tracking, identity: "42:1:2" } }), /原挂单已变化/);
  const saved = await f.bridge.ui(request);
  assert.equal(saved.emaTracks[0].ticket, 42);
  assert.equal(saved.emaTracks[0].timeframe, 30);
  assert.equal((await f.bridge.ui(request)).emaTracks[0].id, saved.emaTracks[0].id);
  assert.equal(f.bridge.status().commands.length, 0);
  assert.match((await f.heartbeat(data)).emaWire, /\|30\|1799996400000\|0/);
});

test("continuous EMA renews a filled ticket once per new close and stops while awaiting the next order", async t => {
  const f = await fixture(t);
  const id = "6b9a8a49-368a-4d71-aef3-5319c5d03439";
  const nextOrder = (ticket, type, openPrice) => ({ ticket, type, openPrice, symbol: quote.symbol, lots: .02,
    stopLoss: 1.08, takeProfit: 1.12, openTime: 1799999990, closeTime: 0, closePrice: 0, profit: 0, swap: 0, commission: 0, magic: 1 });
  const setup = { executionVersion: 3, emaTrackingVersion: 1 };
  const start = snapshot(setup);
  await f.heartbeat(start);
  await f.enable();
  const key = f.bridge.status().accountKey;
  const at = 1800000000000;
  const startResult = await f.bridge.ui({ action: "ema-start", command: {
    id, accountKey: key, symbol: quote.symbol, type: "open", side: "buy", orderType: "limit", price: 1.09,
    lots: .02, stopLoss: 1.08, takeProfit: 1.12,
  }, tracking: { timeframe: 5, ema: 1.09, lastCandle: at - 300000,
    settings: { period: 2, side: "buy", priceOffset: 0, mode: "continuous", reentry: { kind: "candle" } } } });
  assert.equal(startResult.emaTracks[0].settings.mode, "continuous");
  const receipt = (commandId, ticket) => [{ id: commandId, ticket, error: "", status: "succeeded" }];
  let time = at;
  const tick = (orders, extra = {}) => f.heartbeat(snapshot({
    ...setup, orders, symbols: [{ ...quote, quoteTime: time / 1000 }], ...extra,
  }));
  assert.match((await tick([])).wire, new RegExp(id));
  assert.equal((await tick([nextOrder(41, 2, 1.09)], { receipts: receipt(id, 41) })).wire, "");
  const filled = nextOrder(41, 0, 1.09);
  assert.equal((await tick([filled], { emaBars: [{ id, timestamp: at - 300000, closes: [1.1, 1.1] }] })).wire, "");
  assert.match(f.bridge.status().emaTracks[0].status, /下一根/);
  assert.match((await tick([filled])).emaWire, new RegExp(id));
  // Keep heartbeats alive while the first eligible five-minute candle closes.
  for (let i = 0; i < 30; i++) { f.advance(10000); time += 10000; await tick([filled]); }
  const sample = { id, timestamp: at, baseTimestamp: at - 300000, closes: [1.115] };
  const wire = (await tick([filled], { emaBars: [sample] })).wire.split("|");
  assert.equal(wire[6], "open");
  assert.equal(wire[9], "stop");
  assert.deepEqual(wire.slice(10, 14), ["0.02", "1.10667", "1.08", "1.12"]);
  assert.notEqual(wire[0], id);
  assert.equal((await tick([filled], { emaBars: [sample] })).wire, "");
  const awaiting = await f.bridge.ui({ action: "ema-stop", id, accountKey: key });
  assert.equal(awaiting.emaTracks[0].finished, undefined);
  const renewalOrder = nextOrder(42, 4, 1.10667);
  const cancel = (await tick([filled, renewalOrder], { receipts: receipt(wire[0], 42) })).wire.split("|");
  assert.equal(cancel[6], "cancel");
  assert.equal(cancel[15], "42");
  await tick([filled], { receipts: receipt(cancel[0], 42) });
  assert.equal(f.bridge.status().emaTracks[0].finished, true);
  assert.equal((await tick([filled], { emaBars: [sample] })).wire, "");
  assert.equal(f.bridge.status().commands.filter(command => command.type === "open").length, 2);
});

test("MT4 EMA rejects an invalid initial ratio and sends the adjusted take profit when repricing", async t => {
  const f = await fixture(t);
  const at = 1800000000000;
  const id = "6b9a8a49-368a-4d71-aef3-5319c5d03439";
  const capabilities = { executionVersion: 3, emaTrackingVersion: 1 };
  await f.heartbeat(snapshot(capabilities));
  await f.enable();
  const command = { id, accountKey: f.bridge.status().accountKey, symbol: quote.symbol, type: "open", side: "buy",
    orderType: "limit", price: 1.09, lots: .02, stopLoss: 1.08, takeProfit: 1.11 };
  const tracking = { timeframe: 5, ema: 1.09, lastCandle: at - 600000,
    settings: { period: 2, side: "buy", priceOffset: 0 },
    discipline: { strictModeEnabled: false, riskRewardDiscipline: { enabled: true, ratio: 2 } } };
  await assert.rejects(() => f.bridge.ui({ action: "ema-start", command: { ...command, takeProfit: 1.12 }, tracking }), /止盈价设为 1\.11/);
  assert.equal(f.bridge.status().commands.length, 0);
  await f.bridge.ui({ action: "ema-start", command, tracking });
  assert.match((await f.heartbeat(snapshot(capabilities))).wire, new RegExp(id));
  const order = { ticket: 41, type: 2, openPrice: 1.09, symbol: quote.symbol, lots: .02, stopLoss: 1.08, takeProfit: 1.11,
    openTime: 1799999990, closeTime: 0, closePrice: 0, profit: 0, swap: 0, commission: 0, magic: 1 };
  await f.heartbeat(snapshot({ ...capabilities, orders: [order], receipts: [{ id, ticket: 41, error: "", status: "succeeded" }] }));
  const result = await f.heartbeat(snapshot({ ...capabilities, orders: [order],
    emaBars: [{ id, timestamp: at - 300000, closes: [1.095, 1.095] }] }));
  const wire = result.wire.split("|");
  assert.equal(wire[6], "protect");
  assert.deepEqual(wire.slice(11, 14), ["1.095", "1.08", "1.125"]);
  assert.equal(f.bridge.status().commands.length, 2);
});

test("continuous EMA interval waits until the delay passes, then sends one renewal even between closes", async t => {
  const f = await fixture(t);
  const at = 1800000000000;
  const id = "66000000-1111-4111-8111-111111111111";
  const data = snapshot({ executionVersion: 3, emaTrackingVersion: 1 });
  await f.heartbeat(data);
  await f.enable();
  const accountKey = f.bridge.status().accountKey;
  const command = { id, accountKey, symbol: quote.symbol, type: "open", side: "buy", orderType: "limit", price: 1.09, lots: .01 };
  const tracking = { timeframe: 5, ema: 1.09, lastCandle: at - 300000,
    settings: { period: 2, side: "buy", priceOffset: 0, mode: "continuous" } };
  await assert.rejects(() => f.bridge.ui({ action: "ema-start", command, tracking: {
    ...tracking, settings: { ...tracking.settings, reentry: { kind: "interval", minutes: 0 } },
  } }), /补单频率/);
  assert.equal(f.bridge.status().commands.length, 0);
  const reentry = { kind: "interval", minutes: 1 };
  const started = await f.bridge.ui({ action: "ema-start", command, tracking: { ...tracking, settings: { ...tracking.settings, reentry } } });
  assert.deepEqual(started.emaTracks[0].settings.reentry, reentry);
  assert.equal(started.emaContinuousVersion, 1);
  assert.equal(started.emaReentryVersion, 1);
  await f.heartbeat(data);
  const fill = { ticket: 66, type: 0, symbol: quote.symbol, lots: .01, openPrice: 1.09, stopLoss: 0, takeProfit: 0,
    openTime: 1799999990, closeTime: 0, closePrice: 0, profit: 0, swap: 0, commission: 0, magic: 1 };
  const receipt = (id, ticket, status = "succeeded", error = "") => ({ id, ticket, status, error });
  let elapsed = 0;
  const tick = (extra = {}) => f.heartbeat({ ...data, orders: [fill], symbols: [{ ...quote, quoteTime: (at + elapsed) / 1000 }], ...extra });
  assert.equal((await tick({ receipts: [receipt(id, 66)] })).wire, "");
  assert.match(f.bridge.status().emaTracks[0].status, /等待 1 分钟/);
  for (const delta of [10000, 10000, 10000, 10000, 10000, 9000]) {
    f.advance(delta); elapsed += delta;
    assert.equal((await tick()).wire, "");
  }
  f.advance(1000); elapsed += 1000;
  const order = (await tick()).wire.split("|");
  assert.equal(order[6], "open");
  assert.notEqual(order[0], id);
  assert.equal((await tick({ receipts: [receipt(order[0], 0, "failed", "130")] })).wire, "");
  f.advance(1000); elapsed += 1000;
  assert.equal((await tick()).wire, "");
  assert.equal(f.bridge.status().commands.length, 2);
});

test("stopping continuous EMA between a fill and renewal sends no cancel or new open", async t => {
  const f = await fixture(t);
  const data = snapshot({ executionVersion: 3, emaTrackingVersion: 1 });
  await f.heartbeat(data);
  await f.enable();
  const key = f.bridge.status().accountKey;
  const id = "44000000-1111-4111-8111-111111111111";
  await f.bridge.ui({ action: "ema-start", command: {
    id, accountKey: key, symbol: quote.symbol, type: "open", side: "buy", orderType: "limit", price: 1.09, lots: .01,
  }, tracking: { timeframe: 5, ema: 1.09, lastCandle: 1799999700000,
    settings: { period: 2, side: "buy", priceOffset: 0, mode: "continuous", reentry: { kind: "candle" } } } });
  await f.heartbeat(data);
  const fill = { ticket: 44, type: 0, symbol: quote.symbol, lots: .01, openPrice: 1.09, stopLoss: 0, takeProfit: 0,
    openTime: 1799999990, closeTime: 0, closePrice: 0, profit: 0, swap: 0, commission: 0, magic: 1 };
  await f.heartbeat({ ...data, orders: [fill], receipts: [{ id, ticket: 44, error: "", status: "succeeded" }] });
  const stopped = await f.bridge.ui({ action: "ema-stop", id, accountKey: key });
  assert.equal(stopped.emaTracks[0].finished, true);
  assert.equal(stopped.commands.length, 1);
});

test("globally paused real trading keeps an EMA stop pending until MT4 confirms a manual cancellation", async t => {
  const f = await fixture(t);
  const data = snapshot({ executionVersion: 3, emaTrackingVersion: 1 });
  data.account = { ...data.account, mode: "real", allowReal: true };
  await f.heartbeat(data);
  const { accountKey } = f.bridge.status();
  await f.bridge.ui({ action: "enable", accountKey, confirmation: "12345", acceptReal: true });
  const id = "78000000-1111-4111-8111-111111111111";
  await f.bridge.ui({ action: "ema-start", command: {
    id, accountKey, symbol: quote.symbol, type: "open", side: "buy", orderType: "limit", price: 1.09, lots: .01,
  }, tracking: { timeframe: 5, ema: 1.09, lastCandle: 1799999700000,
    settings: { period: 2, side: "buy", priceOffset: 0, mode: "continuous" } } });
  await f.heartbeat(data);
  const order = { ticket: 78, type: 2, symbol: quote.symbol, lots: .01, openPrice: 1.09, stopLoss: 0, takeProfit: 0,
    openTime: 1799999990, closeTime: 0, closePrice: 0, profit: 0, swap: 0, commission: 0, magic: 1 };
  await f.heartbeat({ ...data, orders: [order], receipts: [{ id, ticket: order.ticket, error: "", status: "succeeded" }] });
  await f.bridge.ui({ action: "pause" });

  const stopping = await f.bridge.ui({ action: "ema-stop", id, accountKey });
  assert.equal(stopping.enabled, false);
  assert.equal(stopping.emaTracks[0].cancelRequested, true);
  assert.equal(stopping.emaTracks[0].command, undefined);
  assert.equal(stopping.snapshot.orders[0].ticket, order.ticket);
  const pausedHeartbeat = await f.heartbeat({ ...data, orders: [order] });
  assert.equal(pausedHeartbeat.wire, "");
  assert.equal(pausedHeartbeat.emaWire, "");
  assert.equal(f.bridge.status().emaTracks[0].finished, undefined);

  const cancelled = await f.heartbeat({ ...data, history: [{ ...order, closeTime: data.capturedAt, closePrice: order.openPrice }] });
  assert.equal(cancelled.wire, "");
  const reconciled = f.bridge.status();
  assert.equal(reconciled.enabled, false);
  assert.equal(reconciled.emaTracks[0].finished, true);
  assert.equal(reconciled.commands.length, 1);
});

test("pausing EMA waits for confirmed cancellation and continuing reopens a single order", async t => {
  const f = await fixture(t);
  const id = "77000000-1111-4111-8111-111111111111";
  const data = snapshot({ executionVersion: 3, emaTrackingVersion: 1 });
  const pending = { ticket: 77, type: 2, symbol: quote.symbol, lots: .03, openPrice: 1.09, stopLoss: 1.08, takeProfit: 1.12,
    openTime: 1799999990, closeTime: 0, closePrice: 0, profit: 0, swap: 0, commission: 0, magic: 1 };
  const receipt = (id, ticket, status = "succeeded", error = "") => ({ id, ticket, status, error });
  await f.heartbeat(data);
  await f.enable();
  const accountKey = f.bridge.status().accountKey;
  const command = { id, accountKey, symbol: quote.symbol, type: "open", side: "buy", orderType: "limit", price: 1.09, lots: .03 };
  const tracking = { timeframe: 5, ema: 1.09, lastCandle: 1799999700000, settings: { period: 2, side: "buy", priceOffset: 0 } };
  const started = await f.bridge.ui({ action: "ema-start", command, tracking });
  assert.equal(started.emaTracks[0].canPause, true);
  await f.heartbeat(data);
  await f.heartbeat({ ...data, orders: [pending], receipts: [receipt(id, 77)] });
  const pause = paused => f.bridge.ui({ action: "ema-pause", id, accountKey, paused });
  await pause(true);
  const cancel = (await f.heartbeat({ ...data, orders: [pending] })).wire.split("|");
  assert.equal(cancel[6], "cancel");
  assert.equal(cancel[15], "77");
  await f.heartbeat({ ...data, orders: [pending], receipts: [receipt(cancel[0], 77, "failed", "145")] });
  assert.equal(f.bridge.status().emaTracks[0].cancelRequested, false);
  await assert.rejects(() => pause(false), /等待原挂单撤销/);
  await pause(true);
  const retry = (await f.heartbeat({ ...data, orders: [pending] })).wire.split("|");
  assert.equal(retry[6], "cancel");
  await f.heartbeat({ ...data, orders: [pending], receipts: [receipt(retry[0], 77)] });
  await assert.rejects(() => pause(false), /等待原挂单撤销/);
  const paused = await f.heartbeat(data);
  assert.equal(paused.wire, "");
  assert.equal(paused.emaWire, "");
  assert.equal(f.bridge.status().emaTracks[0].ticket, undefined);
  assert.match(f.bridge.status().emaTracks[0].status, /挂单已撤销/);
  await pause(false);
  await pause(false);
  const resumed = (await f.heartbeat(data)).wire.split("|");
  assert.equal(resumed[6], "open");
  assert.deepEqual(resumed.slice(9, 14), ["limit", "0.03", "1.09", "1.08", "1.12"]);
  const filled = { ...pending, ticket: 78, type: 0 };
  await f.heartbeat({ ...data, orders: [filled], receipts: [receipt(resumed[0], 78)] });
  assert.equal(f.bridge.status().emaTracks[0].finished, true);
  assert.equal(f.bridge.status().commands.filter(command => command.type === "open").length, 2);
});
