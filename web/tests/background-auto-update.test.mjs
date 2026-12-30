import assert from "node:assert/strict";
import test from "node:test";

import {
  createBackgroundAutoUpdateRunner,
  isScheduledAutoUpdateDue,
  localDateInTimeZone,
} from "../local-data/background-auto-update.mjs";

function response(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload;
    },
  };
}

function createFakeFetch(routes) {
  const calls = [];
  const counts = new Map();
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(input);
    const method = String(init.method ?? "GET").toUpperCase();
    const key = `${method} ${url.pathname}${url.search}`;
    const baseKey = `${method} ${url.pathname}`;
    const count = (counts.get(key) ?? 0) + 1;
    counts.set(key, count);
    calls.push({ key, baseKey, count, body: init.body ? JSON.parse(init.body) : undefined });
    const route = routes[key] ?? routes[baseKey];
    if (route == null) throw new Error(`未配置 fake route: ${key}`);
    const value = typeof route === "function" ? await route({ key, count, calls }) : route;
    return value && typeof value.json === "function" ? value : response(value);
  };
  return { fetchImpl, calls };
}

test('BaoStock 历史请求结束但当日日线尚未发布，不得报告 A 股已更新',async()=>{
  const {fetchImpl}=createFakeFetch({
    'GET /api/data-auto-update':{settings:{enabled:true}},
    'POST /api/data-auto-update':{shouldRun:true,completed:true},
    'GET /api/data-auto-update?scope=existing':{markets:{CN:{existing:true,needsUpdate:true}}},
    'POST /api/cn-maintenance':{maintenanceTask:{id:'bao'}},
    'GET /api/cn-maintenance':{maintenanceTask:{id:'bao',kind:'baostock-cn-daily-maintenance',status:'completed',coverageWarning:'目标日延迟发布'}},
  });
  const result=await createBackgroundAutoUpdateRunner({fetchImpl,now:()=>new Date('2026-12-30T07:36Z'),timeZone:'Asia/Shanghai'}).runIfDue();
  assert.deepEqual(result.updated,[]);
  assert.match(result.failures.join(' '),/延迟发布/);
});

test('Tushare 早间已是最新也要收盘复查，盘中反复启动不请求行情', async () => {
  let clock = '2026-12-28T02:30Z';
  const settings = {enabled:true};
  const {fetchImpl,calls} = createFakeFetch({
    'GET /api/data-auto-update':{settings},
    'POST /api/data-auto-update':({calls})=>{
      const body = calls.at(-1).body;
      if (body.action === 'claim') {settings.lastCheckDate=body.date;return {shouldRun:true};}
      settings.lastStatus=body.status;return {completed:true};
    },
    'GET /api/data-auto-update?scope=existing':({count})=>({markets:{CN:{existing:true,needsUpdate:count>1,recheckAfterClose:true}}}),
    'POST /api/cn-maintenance':{maintenanceTask:{id:'ts'}},
    'GET /api/cn-maintenance':{maintenanceTask:{id:'ts',kind:'tushare-cn-daily-maintenance',status:'completed'}},
  });
  const run=()=>createBackgroundAutoUpdateRunner({fetchImpl,now:()=>new Date(clock),timeZone:'Asia/Shanghai'}).runIfDue();
  assert.equal((await run()).status,'deferred');
  assert.equal((await run()).claimed,false);
  clock='2026-12-28T10:00Z';
  assert.equal((await run()).status,'completed');
  assert.equal(calls.filter(c=>c.key==='POST /api/cn-maintenance').length,1);
});

test("盘中通达信补齐昨日后等待收盘，重启不重复扫，收盘后只再更新 A 股", async () => {
  let clock = "2026-12-28T06:30Z";
  const settings = { enabled: true, scheduledEnabled: true, scheduledTime: "18:00" };
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings },
    "POST /api/data-auto-update": ({ calls }) => {
      const body = calls.at(-1).body;
      if (body.action === "claim") {
        settings.lastCheckDate = body.date;
        return { shouldRun: true };
      }
      settings.lastStatus = body.status;
      settings.lastMessage = body.message;
      return { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": { markets: {
      CN: { existing: true, needsUpdate: true }, US: { existing: true, needsUpdate: true },
    } },
    "POST /api/data-jobs/market/sync": { run: { status: "completed" } },
    "POST /api/cn-maintenance": { maintenanceTask: { id: "tdx" } },
    "GET /api/cn-maintenance": ({ count }) => ({ maintenanceTask: {
      id: "tdx", status: "completed", kind: "tdx-realtime-daily-maintenance",
      dates: [count === 1 ? "20261225" : "20261228"], writeCompleted: true,
    } }),
  });
  const run = () => createBackgroundAutoUpdateRunner({ fetchImpl, now: () => new Date(clock), timeZone: "Asia/Shanghai" }).runIfDue();
  assert.equal((await run()).status, "deferred");
  assert.match(settings.lastMessage, /收盘/);
  assert.equal((await run()).claimed, false);
  clock = "2026-12-28T07:06Z";
  assert.equal((await run()).claimed, false);
  clock = "2026-12-28T07:35Z";
  assert.equal((await run()).status, "completed");
  const starts = calls.filter(c => c.key === "POST /api/cn-maintenance");
  assert.equal(starts.length, 2);
  assert.ok(starts.every(c => c.body.automatic && !c.body.scheduledReview));
  assert.equal(calls.filter(c => c.key === "POST /api/data-jobs/market/sync").length, 1);
  clock = '2026-12-28T10:00Z';
  assert.equal((await run()).status,'completed');
  assert.equal(calls.findLast(c=>c.body?.action==='claim').body.trigger,'scheduled');
  assert.equal(calls.findLast(c=>c.key==='POST /api/cn-maintenance').body.scheduledReview,true);
});

for (const kind of ["tdx-realtime-daily-maintenance", "tdx-package-daily-maintenance"]) {
  test(`${kind} 持续推进时不超时，收盘后未收到目标日日线先重试，再明确显示缺失`, async () => {
    let recheck = false;
    const { fetchImpl } = createFakeFetch({
      "GET /api/data-auto-update": { settings: { enabled: true } },
      "POST /api/data-auto-update": { shouldRun: true },
      "GET /api/data-auto-update?scope=existing": { markets: { CN: { existing: true, needsUpdate: true } } },
      "POST /api/cn-maintenance": { maintenanceTask: { id: "tdx" } },
      "GET /api/cn-maintenance": ({ count }) => ({ maintenanceTask: {
        id: "tdx", kind, dates: ["20261228"],
        status: count > 905 ? "completed" : "running", nextInstrumentIndex: kind === "tdx-realtime-daily-maintenance" ? count : 0,
        progress: { targetBars: 0, downloadedBytes: Math.min(450, count), processedFiles: Math.max(0, count - 450) }, recheck,
      } }),
    });
    const runner = createBackgroundAutoUpdateRunner({ fetchImpl, now: () => new Date("2026-12-28T08:00Z"), sleep: async () => {} });
    const first = await runner.runIfDue();
    assert.equal(first.status, "failed");
    assert.match(first.failures[0], /未收到/);
    recheck = true;
    const second = await runner.runIfDue();
    assert.deepEqual(second.updated, []);
    assert.match(second.skipped[0], /休市/);
  });
}

test('only committed restricted publication reports held symbols without repeated failure retries',async()=>{
  let committed=false;
  const {fetchImpl}=createFakeFetch({
    'GET /api/data-auto-update':{settings:{enabled:true}},
    'POST /api/data-auto-update':{shouldRun:true},
    'GET /api/data-auto-update?scope=existing':{markets:{CN:{existing:true,needsUpdate:true}}},
    'POST /api/cn-maintenance':{maintenanceTask:{id:'daily'}},
    'GET /api/cn-maintenance':()=>({maintenanceTask:{id:'daily',status:'completed',kind:'tdx-realtime-daily-maintenance',
      dates:['20261228'],publication:'restricted',writeCompleted:committed,coverageWarning:'部分隔离',progress:{targetBars:8301,held:3}}}),
  });
  const runner=createBackgroundAutoUpdateRunner({fetchImpl,now:()=>new Date('2026-12-28T10:05Z'),timeZone:'Asia/Shanghai'});
  assert.equal((await runner.runIfDue()).status,'failed');
  committed=true;
  const result=await runner.runIfDue();assert.equal(result.status,'completed');assert.match(result.updated[0],/3 个品种待核/);
});

test('scheduled worker reviews the full day once after finishing an interrupted earlier task',async()=>{
  const {fetchImpl,calls}=createFakeFetch({
    'GET /api/data-auto-update':{settings:{enabled:true,scheduledEnabled:true,scheduledTime:'18:00'}},
    'POST /api/data-auto-update':{shouldRun:true},
    'GET /api/data-auto-update?scope=existing':{markets:{CN:{existing:true,needsUpdate:true}}},
    'POST /api/cn-maintenance':({count})=>({maintenanceTask:{id:`job-${count}`}}),
    'GET /api/cn-maintenance':({count})=>({maintenanceTask:{id:`job-${count}`,status:'completed',kind:'tdx-realtime-daily-maintenance',dates:['20261228'],scheduledReview:count===2}}),
  });
  const runner=createBackgroundAutoUpdateRunner({fetchImpl,now:()=>new Date('2026-12-28T10:05Z'),timeZone:'Asia/Shanghai'});
  assert.equal((await runner.runIfDue()).status,'completed');
  assert.equal(calls.filter(c=>c.body?.scheduledReview).length,2);
});

for (const task of [null, { id: "replacement", status: "completed" }, { mode: "repair", status: "completed" }]) {
  test("任务缺失、被替换或仅为缺口修复不能算作增量成功 " + JSON.stringify(task), async () => {
    const { fetchImpl } = createFakeFetch({
      "GET /api/data-auto-update": { settings: { enabled: true } },
      "POST /api/data-auto-update": { shouldRun: true },
      "GET /api/data-auto-update?scope=existing": { markets: { CN: { existing: true, needsUpdate: true } } },
      "POST /api/cn-maintenance": { maintenanceTask: { id: "expected" } },
      "GET /api/cn-maintenance": { maintenanceTask: task },
    });
    assert.equal((await createBackgroundAutoUpdateRunner({ fetchImpl }).runIfDue()).status, "failed");
  });
}

for (const failure of ["network", 502, 503, 504]) for (const recoveredStatus of ["running", "completed", "paused"]) {
  test(`美股批次 ${failure} 中断后读取原任务并尊重 ${recoveredStatus} 状态`, async () => {
    const { fetchImpl, calls } = createFakeFetch({
      "GET /api/data-auto-update": { settings: { enabled: true } },
      "POST /api/data-auto-update": ({ calls }) => calls.at(-1).body.action === "claim" ? { shouldRun: true } : { completed: true },
      "GET /api/data-auto-update?scope=existing": { markets: { US: { existing: true, needsUpdate: true } } },
      "POST /api/data-jobs/market/sync": { run: { id: "same-run", status: "running" } },
      "POST /api/data-jobs/market/sync/worker": ({ count }) => {
        if (count === 1) {
          if (failure === "network") throw new TypeError("fetch failed", { cause: { code: "UND_ERR_HEADERS_TIMEOUT" } });
          return response({}, failure);
        }
        return { run: { id: "same-run", status: "completed" } };
      },
      "GET /api/data-jobs/market/sync?runId=same-run": { run: { id: "same-run", status: recoveredStatus } },
    });
    const logs = [];
    const runner = createBackgroundAutoUpdateRunner({ fetchImpl, sleep: async () => undefined, onLog: (entry) => logs.push(entry) });
    const result = await runner.runIfDue();
    assert.equal(result.status, recoveredStatus === "paused" ? "failed" : "completed");
    assert.equal(calls.filter(c => c.key === "POST /api/data-jobs/market/sync").length, 1);
    assert.equal(calls.filter(c => c.key === "POST /api/data-jobs/market/sync/worker").length, recoveredStatus === "running" ? 2 : 1);
    assert.ok(calls.some(c => c.key === "GET /api/data-jobs/market/sync?runId=same-run"));
    assert.ok(logs.some(entry => entry.path === "/api/data-jobs/market/sync/worker" && entry.code === (failure === "network" ? "UND_ERR_HEADERS_TIMEOUT" : `HTTP_${failure}`)));
  });
}

test("按系统本地日期计算跨午夜日期", () => {
  assert.equal(
    localDateInTimeZone(new Date(2026, 7, 24, 0, 30)),
    "2026-08-24",
  );
});

test("自动更新关闭时不 claim 也不创建市场任务", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: false, lastStatus: "idle" } },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
  });

  const result = await runner.runIfDue();

  assert.deepEqual(result, { claimed: false, reason: "disabled" });
  assert.deepEqual(calls.map((call) => call.key), ["GET /api/data-auto-update"]);
});

test("定时点前不 claim，定时点后才允许执行", () => {
  const settings = { scheduledEnabled: true, scheduledTime: "18:00" };
  assert.equal(
    isScheduledAutoUpdateDue(settings, new Date(2026, 7, 23, 17, 59)),
    false,
  );
  assert.equal(
    isScheduledAutoUpdateDue(settings, new Date(2026, 7, 23, 18, 0)),
    true,
  );
});

test("仅开启定时更新且晚于时间启动时会立即 claim", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": {
      settings: {
        enabled: false,
        scheduledEnabled: true,
        scheduledTime: "09:00",
        lastCheckDate: "2026-08-22",
        lastStatus: "completed",
      },
    },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      if (body.action === "claim") return { shouldRun: true };
      assert.equal(body.action, "complete");
      return { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: { existing: false, needsUpdate: false },
        US: { existing: false, needsUpdate: false },
        FX: { existing: false, needsUpdate: false, duePairIds: [] },
      },
    },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date(2026, 7, 23, 10, 0),
    randomUUID: () => "safe-token",
    sleep: async () => undefined,
  });

  const result = await runner.runIfDue();

  assert.equal(result.claimed, true);
  assert.equal(result.status, "completed");
  assert.deepEqual(calls.map((call) => call.key), [
    "GET /api/data-auto-update",
    "POST /api/data-auto-update",
    "GET /api/data-auto-update?scope=existing",
    "POST /api/data-auto-update",
  ]);
});

test("仅开启定时更新且尚未到时间时不 claim", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": {
      settings: { enabled: false, scheduledEnabled: true, scheduledTime: "18:00" },
    },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date(2026, 7, 23, 9, 0),
  });

  const result = await runner.runIfDue();

  assert.deepEqual(result, { claimed: false, reason: "scheduled-not-due" });
  assert.deepEqual(calls.map((call) => call.key), ["GET /api/data-auto-update"]);
});

test("已完成当天的 claim 不会启动市场任务", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "completed" } },
    "POST /api/data-auto-update": {
      shouldRun: false,
      settings: { enabled: true, lastStatus: "completed", lastCheckDate: "2026-08-23" },
    },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "safe-token",
  });

  const result = await runner.runIfDue();

  assert.deepEqual(result, { claimed: false, reason: "already-checked" });
  assert.deepEqual(calls.map((call) => call.key), [
    "GET /api/data-auto-update",
    "POST /api/data-auto-update",
  ]);
});

test("按 A 股、美股、外汇顺序执行并用同一 token 完成", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "idle" } },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      if (body.action === "claim") return { shouldRun: true, runToken: "safe-token" };
      assert.equal(body.action, "complete");
      assert.equal(body.runToken, "safe-token");
      assert.equal(body.status, "completed");
      return { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: { existing: true, needsUpdate: true, reason: "有新数据" },
        US: { existing: true, needsUpdate: true, reason: "有新数据" },
        FX: { existing: true, needsUpdate: true, duePairIds: ["EUR/USD"], pairs: [], reason: "有新数据" },
        GOLD: { existing: false, needsUpdate: false, reason: "未接入" },
      },
    },
    "POST /api/cn-maintenance": { maintenanceTask: { status: "running" } },
    "GET /api/cn-maintenance": ({ count }) => count === 1
      ? { maintenanceTask: { status: "running" } }
      : { maintenanceTask: { status: "completed" } },
    "POST /api/data-jobs/market/sync": { run: { id: "us-run", status: "running" } },
    "POST /api/data-jobs/market/sync/worker": { run: { id: "us-run", status: "completed" } },
    "GET /api/fx-data?pairId=EUR%2FUSD": { task: null },
    "POST /api/fx-data/update": { task: { id: "fx-task", status: "queued" } },
    "POST /api/fx-data/run": { task: { id: "fx-task", status: "completed" } },
  });
  const logs = [];
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "safe-token",
    sleep: async () => undefined,
    onLog: (entry) => logs.push(entry),
  });

  const result = await runner.runIfDue();

  assert.equal(result.claimed, true);
  assert.equal(result.status, "completed");
  assert.deepEqual(result.updated, ["A股", "美股", "EUR/USD"]);
  const keys = calls.map((call) => call.key);
  assert.ok(keys.indexOf("POST /api/cn-maintenance") < keys.indexOf("POST /api/data-jobs/market/sync"));
  assert.ok(keys.indexOf("POST /api/data-jobs/market/sync/worker") < keys.indexOf("POST /api/fx-data/update"));
  assert.doesNotMatch(JSON.stringify(logs), /safe-token/);
});

test("初始化未设置 A 股增量来源时后台不会创建维护任务", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "idle" } },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      if (body.action === "claim") return { shouldRun: true, runToken: "no-increment-token" };
      assert.equal(body.action, "complete");
      assert.equal(body.status, "completed");
      return { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: {
          existing: true,
          needsUpdate: false,
          incrementalSource: "none",
          reason: "初始化方案未设置日线增量来源，已跳过自动更新",
        },
        US: { existing: false, needsUpdate: false },
        FX: { existing: false, needsUpdate: false, duePairIds: [] },
        GOLD: { existing: false, needsUpdate: false, duePairIds: [] },
      },
    },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "no-increment-token",
    sleep: async () => undefined,
  });

  const result = await runner.runIfDue();

  assert.equal(result.status, "completed");
  assert.deepEqual(result.updated, []);
  assert.ok(result.skipped.some((item) => item.includes("初始化方案未设置日线增量来源")));
  assert.doesNotMatch(calls.map((call) => call.key).join("\n"), /cn-maintenance/);
});

test("A 股尚未收市时自动更新完成为 deferred，并保留同日重试机会", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "idle" } },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      if (body.action === "claim") return { shouldRun: true, runToken: "deferred-token" };
      assert.equal(body.action, "complete");
      assert.equal(body.status, "deferred");
      return { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: { existing: true, needsUpdate: true, reason: "尚未收市" },
        US: { existing: false, needsUpdate: false },
        FX: { existing: false, needsUpdate: false, duePairIds: [] },
        GOLD: { existing: false, needsUpdate: false, duePairIds: [] },
      },
    },
    "POST /api/cn-maintenance": { maintenanceTask: { status: "completed", deferred: true } },
    "GET /api/cn-maintenance": { maintenanceTask: { status: "completed", deferred: true } },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "deferred-token",
    sleep: async () => undefined,
  });

  const result = await runner.runIfDue();

  assert.equal(result.claimed, true);
  assert.equal(result.status, "deferred");
  assert.deepEqual(result.updated, []);
  assert.ok(calls.some((call) => call.body?.action === "complete" && call.body.status === "deferred"));
});

test("已有黄金数据且有新 M1 时会调度 XAUUSD.GOLD 增量任务", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "idle" } },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      return body.action === "claim"
        ? { shouldRun: true, runToken: "gold-token" }
        : { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: { existing: false, needsUpdate: false },
        US: { existing: false, needsUpdate: false },
        FX: { existing: false, needsUpdate: false, duePairIds: [] },
        GOLD: { existing: true, needsUpdate: true, duePairIds: ["XAUUSD.GOLD"] },
      },
    },
    "GET /api/fx-data?pairId=XAUUSD.GOLD": { task: null },
    "POST /api/fx-data/update": { task: { id: "gold-task", status: "queued" } },
    "POST /api/fx-data/run": { task: { id: "gold-task", status: "completed" } },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "gold-token",
    sleep: async () => undefined,
  });

  const result = await runner.runIfDue();

  assert.equal(result.status, "completed");
  assert.deepEqual(result.updated, ["XAUUSD.GOLD"]);
  assert.ok(calls.some((call) => call.key === "POST /api/fx-data/update" && call.body.pairId === "XAUUSD.GOLD"));
  assert.ok(!calls.some((call) => call.key === "POST /api/fx-data/repair"), "自动更新必须继续使用每日增量接口");
});

test("长任务会用 claim token 续租", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "idle" } },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      if (body.action === "claim") return { shouldRun: true, runToken: "safe-token" };
      if (body.action === "renew") return { renewed: true };
      return { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: { existing: true, needsUpdate: true, reason: "有新数据" },
        US: { existing: false, needsUpdate: false },
        FX: { existing: false, needsUpdate: false, duePairIds: [] },
      },
    },
    "POST /api/cn-maintenance": { maintenanceTask: { status: "running" } },
    "GET /api/cn-maintenance": ({ count }) => count === 1
      ? { maintenanceTask: { status: "running" } }
      : { maintenanceTask: { status: "completed" } },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "safe-token",
    leaseRenewIntervalMs: 1,
    sleep: async () => new Promise((resolve) => setTimeout(resolve, 8)),
  });

  const result = await runner.runIfDue();

  assert.equal(result.status, "completed");
  assert.ok(calls.some((call) => call.body?.action === "renew"));
});

test("单个市场失败后继续执行其他市场并记录 partial", async () => {
  const { fetchImpl, calls } = createFakeFetch({
    "GET /api/data-auto-update": { settings: { enabled: true, lastStatus: "idle" } },
    "POST /api/data-auto-update": ({ calls: currentCalls }) => {
      const body = currentCalls.at(-1).body;
      return body.action === "claim"
        ? { shouldRun: true, runToken: "safe-token" }
        : { completed: true };
    },
    "GET /api/data-auto-update?scope=existing": {
      markets: {
        CN: { existing: true, needsUpdate: true, reason: "有新数据" },
        US: { existing: true, needsUpdate: true, reason: "有新数据" },
        FX: { existing: false, needsUpdate: false, duePairIds: [], pairs: [], reason: "没有外汇数据" },
        GOLD: { existing: false, needsUpdate: false, reason: "未接入" },
      },
    },
    "POST /api/cn-maintenance": response({ error: "BaoStock 不可用" }, 400),
    "POST /api/data-jobs/market/sync": { run: { id: "us-run", status: "running" } },
    "POST /api/data-jobs/market/sync/worker": { run: { id: "us-run", status: "completed" } },
  });
  const runner = createBackgroundAutoUpdateRunner({
    fetchImpl,
    now: () => new Date("2026-08-23T08:00:00.000Z"),
    randomUUID: () => "safe-token",
    sleep: async () => undefined,
  });

  const result = await runner.runIfDue();

  assert.equal(result.status, "partial");
  assert.deepEqual(result.updated, ["美股"]);
  assert.equal(result.failures.length, 1);
  assert.match(runner.getState().message, /15 分钟.*自动重试/);
  assert.ok(calls.some((call) => call.key === "POST /api/data-jobs/market/sync"));
});

test("失败等待重试时保留失败状态和恢复动作，不显示为已完成检查", async () => {
  const settings = { enabled: true, lastStatus: "partial", lastMessage: "美股更新失败" };
  const { fetchImpl } = createFakeFetch({
    "GET /api/data-auto-update": { settings },
    "POST /api/data-auto-update": { shouldRun: false, settings },
  });
  const runner = createBackgroundAutoUpdateRunner({ fetchImpl });
  await runner.runIfDue();
  assert.equal(runner.getState().phase, "partial");
  assert.match(runner.getState().message, /自动重试/);
  assert.match(runner.getState().error, /美股更新失败/);
});
