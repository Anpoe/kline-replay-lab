import assert from "node:assert/strict";
import http from "node:http";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { zipSync } from "fflate";
import { TdxLocalStore } from "../local-data/store.mjs";
import {
  aggregateMonthly,
  aggregateWeekly,
  classifyTdxInstrument,
  cnPriceLimitRatio,
  instrumentIdFromEntry,
  parseTdxDayBuffer,
} from "../local-data/tdx-day.mjs";

function dayBuffer(rows) {
  const buffer = Buffer.alloc(rows.length * 32);
  rows.forEach((row, index) => {
    const offset = index * 32;
    buffer.writeInt32LE(row.date, offset);
    buffer.writeInt32LE(Math.round(row.open * 100), offset + 4);
    buffer.writeInt32LE(Math.round(row.high * 100), offset + 8);
    buffer.writeInt32LE(Math.round(row.low * 100), offset + 12);
    buffer.writeInt32LE(Math.round(row.close * 100), offset + 16);
    buffer.writeFloatLE(row.turnover ?? 1000, offset + 20);
    buffer.writeInt32LE(row.volume ?? 100, offset + 24);
  });
  return buffer;
}

const sampleRows = [
  { date: 20260720, open: 10, high: 11, low: 9.8, close: 10.5, volume: 100 },
  { date: 20260721, open: 10.5, high: 12, low: 10.2, close: 11.8, volume: 200 },
  { date: 20260727, open: 11.8, high: 12.2, low: 11, close: 11.2, volume: 300 },
];

test("stored watchlist change uses the preceding updated session, not the archive tail", async context => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kline-watchlist-previous-close-'));
  const store = await new TdxLocalStore({ root, dailyQuotesClient: { close() {} } }).init();
  context.after(async () => { store.close(); await rm(root, { recursive: true, force: true }); });
  await writeFile(path.join(root, 'sample.day'), dayBuffer(sampleRows));
  store.getManifest = async () => ({ incrementalSource: 'tdx-realtime', instruments: [{ id: '600519.SH', relativePath: 'sample.day' }] });
  const db = store.ensureOverlayDb();
  const insert = (timestamp, close, source = 'tdx-realtime-daily') => db.prepare(`INSERT INTO daily_overlay
    (instrument_id, timestamp, open, high, low, close, source, imported_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run('600519.SH', timestamp, close, close, close, close, source, 'fixture');
  let quote = (await store.getLatestCandles(['600519.SH']))[0];
  assert.equal(quote.close, 11.2); assert.equal(quote.previousClose, 11.8);
  insert(Date.UTC(2026, 6, 28), 12.1);
  quote = (await store.getLatestCandles(['600519.SH']))[0];
  assert.equal(quote.previousClose, 11.2);
  insert(Date.UTC(2026, 6, 29), 11.5);
  insert(Date.UTC(2026, 6, 30), 10.7);
  insert(Date.UTC(2026, 6, 31), 99, 'tushare-daily');
  quote = (await store.getLatestCandles(['600519.SH']))[0];
  assert.equal(quote.timestamp, Date.UTC(2026, 6, 30));
  assert.equal(quote.close, 10.7);
  assert.equal(quote.previousClose, 11.5);
  const withEntry = (await store.getLatestCandles(['600519.SH'], { '600519.SH': Date.UTC(2026, 6, 27) }))[0];
  assert.equal(withEntry.previousClose, quote.previousClose);
  assert.equal(withEntry.entryTimestamp, Date.UTC(2026, 6, 28));
});

test('entry evidence starts at the first later session even beyond the 340-row tail', async context => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kline-old-entry-'));
  const store = await new TdxLocalStore({root}).init();
  context.after(async () => { store.close(); await rm(root, {recursive:true, force:true}); });
  const id = '600519.SH';
  const times = Array.from({length: 401}, (_, i) => Date.UTC(2024, 0, 1 + i));
  const rows = times.map(t => ({...sampleRows[0], date:Number(new Date(t).toISOString().slice(0,10).replaceAll('-', ''))}));
  await writeFile(path.join(root, 'long.day'), dayBuffer(rows));
  store.getManifest = async () => ({incrementalSource:'tdx-realtime', instruments:[{id,relativePath:'long.day'}]});
  const [result] = await store.getLatestCandles([id], {[id]:times[0]});
  assert.equal(result.entryTimestamp, times[1]);
  assert.deepEqual(result.entryBars.map(b => b.timestamp), times.slice(1,65));
  assert.equal(result.hasMoreEntryBars, true);
});

test("TDX .day records decode and aggregate into calendar weeks", () => {
  const bars = parseTdxDayBuffer(dayBuffer(sampleRows));
  assert.equal(bars.length, 3);
  assert.deepEqual(
    { open: bars[0].open, high: bars[1].high, close: bars[2].close },
    { open: 10, high: 12, close: 11.2 },
  );
  const weekly = aggregateWeekly(bars);
  assert.equal(weekly.length, 2);
  assert.deepEqual(
    { open: weekly[0].open, high: weekly[0].high, low: weekly[0].low, close: weekly[0].close, volume: weekly[0].volume },
    { open: 10, high: 12, low: 9.8, close: 11.8, volume: 300 },
  );
  const monthly = aggregateMonthly(bars);
  assert.equal(monthly.length, 1);
  assert.deepEqual(
    { open: monthly[0].open, high: monthly[0].high, low: monthly[0].low, close: monthly[0].close, volume: monthly[0].volume },
    { open: 10, high: 12.2, low: 9.8, close: 11.2, volume: 600 },
  );
});

test("TDX .day duplicate sessions are canonicalized before chart aggregation", () => {
  const bars = parseTdxDayBuffer(dayBuffer([
    { date: 20260721, open: 10, high: 11, low: 9, close: 10.5 },
    { date: 20260720, open: 9, high: 10, low: 8.5, close: 9.5 },
    { date: 20260721, open: 10, high: 11, low: 9, close: 10.5 },
  ]));
  assert.deepEqual(bars.map((bar) => bar.timestamp), [
    Date.UTC(2026, 6, 20),
    Date.UTC(2026, 6, 21),
  ]);
});

test("TDX paths map to stable ids and common asset classes", () => {
  assert.equal(instrumentIdFromEntry("sh/lday/sh600519.day"), "600519.SH");
  assert.equal(instrumentIdFromEntry("sz\\lday\\sz399001.day"), "399001.SZ");
  assert.equal(classifyTdxInstrument("600519.SH"), "stock");
  assert.equal(classifyTdxInstrument("000001.SH"), "index");
  assert.equal(classifyTdxInstrument("510300.SH"), "fund");
  assert.equal(classifyTdxInstrument("123001.SZ"), "convertible-bond");
});

test("CN stock codes resolve to their board price-limit ratios", () => {
  assert.equal(cnPriceLimitRatio("600519.SH"), 0.1);
  assert.equal(cnPriceLimitRatio("688001.SH"), 0.2);
  assert.equal(cnPriceLimitRatio("300001.SZ"), 0.2);
  assert.equal(cnPriceLimitRatio("430001.BJ"), 0.3);
});

test("local store downloads, indexes and serves daily/weekly/monthly candles", async (context) => {
  const archive = Buffer.from(zipSync({
    "sh/lday/sh600519.day": new Uint8Array(dayBuffer(sampleRows)),
    "sz/lday/sz399001.day": new Uint8Array(dayBuffer(sampleRows)),
  }));
  const server = http.createServer(async (request, response) => {
    if (request.method === "POST") {
      const chunks = [];
      for await (const chunk of request) chunks.push(chunk);
      const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      const tradeDate = body.params?.trade_date;
      const items = tradeDate === "20260721"
        ? [["600519.SH", tradeDate, 10.5, 12, 10.2, 11.9, 2, 1]]
        : tradeDate === "20260728"
          ? [["600519.SH", tradeDate, 11.2, 12.4, 11.1, 12.1, 4, 2]]
          : [];
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({
        code: 0,
        data: {
          fields: ["ts_code", "trade_date", "open", "high", "low", "close", "vol", "amount"],
          items,
        },
      }));
      return;
    }
    const range = request.headers.range?.match(/^bytes=(\d+)-$/);
    const offset = range ? Number(range[1]) : 0;
    response.writeHead(offset ? 206 : 200, {
      "content-type": "application/zip",
      "content-length": archive.length - offset,
      ...(offset ? { "content-range": `bytes ${offset}-${archive.length - 1}/${archive.length}` } : {}),
    });
    response.end(archive.subarray(offset));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  context.after(() => server.close());
  const address = server.address();
  const root = await mkdtemp(path.join(os.tmpdir(), "kline-tdx-test-"));

  const store = await new TdxLocalStore({
    root,
    sourceUrl: `http://127.0.0.1:${address.port}/hsjday.zip`,
    tushareUrl: `http://127.0.0.1:${address.port}/`,
    nowProvider: () => new Date("2026-07-28T16:00:00+08:00"),
    tushareThrottleMs: 0,
    // This fixture explicitly covers the legacy local-file fallback.
    dailyQuotesClient: { close() {} },
  }).init();
  context.after(async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await store.createTask({
    assets: ["stock", "index"],
    historyRange: "all",
    keepRawPackage: false,
  });
  const deadline = Date.now() + 5000;
  while (!["completed", "failed"].includes(store.getTask()?.status) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(store.getTask()?.status, "completed", store.getTask()?.error);
  assert.equal((await store.getInstruments()).length, 2);
  const daily = await store.getCandles("600519.SH", "1d");
  const weekly = await store.getCandles("600519.SH", "1w");
  const monthly = await store.getCandles("600519.SH", "1mo");
  assert.equal(daily.candles.length, 3);
  assert.equal(weekly.candles.length, 2);
  assert.equal(monthly.candles.length, 1);
  const coverage = await store.getCoverage({ offset: 1, limit: 2 });
  assert.equal(coverage.total, 6);
  assert.equal(coverage.coverage.length, 2);
  assert.deepEqual(coverage.coverage.map((item) => item.timeframe), ["1w", "1mo"]);
  assert.match((await store.getManifest()).datasetVersion, /^tdx-[a-f0-9]{16}$/);

  await store.startCnMaintenance({ mode: "repair", repairDays: 8 });
  const maintenanceDeadline = Date.now() + 5000;
  while (
    !["completed", "failed"].includes(store.getCnMaintenanceTask()?.status)
    && Date.now() < maintenanceDeadline
  ) {
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  assert.equal(
    store.getCnMaintenanceTask()?.status,
    "completed",
    store.getCnMaintenanceTask()?.error,
  );
  assert.equal(store.getCnMaintenanceTask()?.kind, "tdx-native-gap-repair");
  assert.equal(store.getCnMaintenanceTask()?.progress.insertedBars, 0);
  assert.equal(store.getCnMaintenanceTask()?.progress.correctedBars, 0);
  const maintainedDaily = await store.getCandles("600519.SH", "1d");
  assert.equal(maintainedDaily.candles.length, 3);
  assert.equal(maintainedDaily.candles.find((item) =>
    new Date(item.timestamp).toISOString().startsWith("2026-07-21"))?.close, 11.8);
  assert.equal(maintainedDaily.candles.at(-1).close, 11.2);
  assert.equal((await store.getCandles("600519.SH", "1w")).candles.length, 2);
  assert.match((await store.getManifest()).datasetVersion, /^tdx-[a-f0-9]{16}$/);
  const refreshed = await store.getLatestCandles(
    ["600519.SH"],
    { "600519.SH": Date.UTC(2026, 6, 21) },
  );
  assert.equal(refreshed[0].entryTimestamp, Date.UTC(2026, 6, 27));
  assert.equal(refreshed[0].entryOpen, 11.8);
  assert.deepEqual(refreshed[0].entryBars.map((bar) => bar.timestamp), [Date.UTC(2026, 6, 27)]);

  const deletion = await store.deleteInstruments(["600519.SH"]);
  assert.deepEqual(deletion, { deletedInstruments: 1, instrumentIds: ["600519.SH"] });
  assert.equal(await store.getCandles("600519.SH", "1d"), null);
  assert.equal((await store.getInstruments()).length, 1);
  assert.match((await store.getManifest()).datasetVersion, /^tdx-[a-f0-9]{16}-edit-\d+$/);
});

async function packageFixture(context, initialSource = "tdx-package") {
  const root = await mkdtemp(path.join(os.tmpdir(), "kline-package-"));
  const fixture = {
    clock: "2026-07-27T16:00:00+08:00",
    requests: 0,
    zip: zipSync({ "sh600519.day": dayBuffer(sampleRows) }),
  };
  const store = await new TdxLocalStore({
    root,
    autoRefreshCatalog: false,
    sourceUrl: "https://tdx.invalid/hsjday.zip",
    nowProvider: () => new Date(fixture.clock),
    fetcher: async (url, { headers, signal }) => {
      fixture.requests++;
      assert.equal(url, "https://tdx.invalid/hsjday.zip");
      assert.equal(headers.Range, undefined);
      if (fixture.pending) return new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
        fixture.pending();
      });
      return new Response(fixture.zip, { status: fixture.status ?? 200 });
    },
  }).init();
  context.after(async () => {
    store.close();
    await rm(root, { recursive: true, force: true });
  });
  await store.createTask({ cnIncrementalSource: initialSource, assets: ["stock"], keepRawPackage: true });
  // Completion is published before final persistence releases the running guard.
  for (let i = 0; i < 300 && (store.running || !['completed', 'failed'].includes(store.task.status)); i++) {
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.equal(store.running, false);
  assert.equal(store.task.status, "completed", store.task.error);
  assert.equal((await store.getManifest()).incrementalSource, initialSource);
  fixture.store = store;
  fixture.run = async (options = {}) => {
    const task = await store.startCnMaintenance(options);
    await store.maintenanceRunPromise;
    return task;
  };
  return fixture;
}

test("每日完整包重新下载并替换同长度修订，保留范围、原始包和新上市品种，排除盘中日线", async context => {
  const f = await packageFixture(context);
  const { store } = f;
  const revised = sampleRows.map(row => ({ ...row, close: 10.9, low: 9.8 }));
  f.zip = zipSync({ "sh600519.day": dayBuffer(revised) });
  assert.equal((await f.run()).status, "completed");
  assert.equal((await store.getCandles("600519.SH")).candles.at(-1).close, 10.9);
  assert.deepEqual(await readFile(store.packageFile), Buffer.from(f.zip));
  f.clock = "2026-07-28T14:59:00+08:00";
  assert.equal((await f.run({ automatic: true })).deferred, true);
  assert.equal(f.requests, 2);
  const today = { ...sampleRows[2], date: 20260728 };
  f.zip = zipSync({
    "sh600519.day": dayBuffer([...sampleRows, today, { ...today, date: 20260729 }]),
    "sz000001.day": dayBuffer([today]),
    "sh000001.day": dayBuffer([today]),
  });
  assert.equal((await f.run()).status, "completed");
  const beforeClose = await store.getManifest();
  assert.equal(beforeClose.instruments.length, 1);
  assert.equal((await store.getCandles("600519.SH")).candles.length, 3);
  f.clock = "2026-07-28T15:01:00+08:00";
  assert.equal((await f.run({ automatic: true })).deferred, true);
  f.clock = "2026-07-28T15:35:00+08:00";
  const updated = await f.run({ automatic: true });
  assert.equal(updated.status, "completed", updated.error);
  assert.equal(updated.progress.targetBars, 2);
  assert.equal(f.requests, 4);
  const afterClose = await store.getManifest();
  assert.equal(beforeClose.checksum, afterClose.checksum);
  assert.notEqual(beforeClose.datasetVersion, afterClose.datasetVersion);
  assert.deepEqual((await store.getInstruments()).map(i => i.id), ["000001.SZ", "600519.SH"]);
  assert.equal((await store.getCandles("600519.SH")).candles.length, 4);
  assert.equal((await store.getManifest()).incrementalSource, "tdx-package");
  await assert.rejects(store.startCnMaintenance({ mode: "repair" }), /完整包/);
});

test("切换完整包失败、旧包和坏包都保留原数据及备份，继续维护时重新下载", async context => {
  const f = await packageFixture(context, "tdx-realtime");
  const { store } = f;
  const original = await store.getManifest();
  const backup = await readFile(store.packageFile);
  for (const zip of [
    Buffer.from("invalid"),
    zipSync({ "sh600519.day": dayBuffer(sampleRows.slice(0, 2)) }),
    zipSync({ "sh600519.day": dayBuffer(sampleRows), "sz000001.day": Buffer.alloc(33) }),
  ]) {
    f.zip = zip;
    const failed = await f.run({ mode: "switch-package" });
    assert.equal(failed.status, "failed");
    assert.equal(await store.getManifest(), original);
    assert.deepEqual(await readFile(store.packageFile), backup);
    assert.equal((await store.getCandles("600519.SH")).candles.at(-1).close, 11.2);
  }
  f.zip = backup;
  await store.resumeCnMaintenance();
  await store.maintenanceRunPromise;
  assert.equal(store.maintenanceTask.status, "completed", store.maintenanceTask.error);
  assert.equal((await store.getManifest()).incrementalSource, "tdx-package");
  assert.equal(f.requests, 5);
});

test("完整包暂停后自动更新尊重手动暂停，重新下载未发布的目标日只补查一次", async context => {
  const f = await packageFixture(context);
  const { store } = f;
  const downloading = new Promise(resolve => { f.pending = resolve; });
  await store.startCnMaintenance();
  await downloading;
  await store.pauseCnMaintenance();
  await store.maintenanceRunPromise;
  assert.equal(store.maintenanceTask.status, "paused");
  await assert.rejects(store.startCnMaintenance({ automatic: true }), /暂停/);
  f.pending = null;
  f.clock = "2026-07-28T16:00:00+08:00";
  await store.resumeCnMaintenance();
  await store.maintenanceRunPromise;
  assert.equal(store.maintenanceTask.progress.targetBars, 0);
  assert.equal((await f.run({ automatic: true })).recheck, true);
});
