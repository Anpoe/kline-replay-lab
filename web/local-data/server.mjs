import http from "node:http";
import { candlePageQuery, sliceCandlePage } from '../app/lib/candlePaging.mjs';
import { access, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BaoStockLocalStore } from "./baostock-store.mjs";
import { TdxLocalStore } from "./legacy-tdx-store.mjs";
import { clearLocalMarketData } from "./clear-market-data.mjs";
import { Mt4Bridge } from "./mt4-bridge.mjs";
import { handleMt4Request, startMt4TerminalServer } from "./mt4-http.mjs";
import { createDukascopyBrowserConnection, handleDukascopyBrowserRequest } from "./dukascopy-browser.mjs";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
import { exchangeQuotes } from './cn-exchange.mjs';
const root = path.resolve(process.env.KLINE_DATA_DIR ?? path.join(moduleDir, "..", ".local-data"));
const host = process.env.KLINE_DATA_HOST ?? "127.0.0.1";
const port = Number(process.env.KLINE_DATA_PORT ?? 3100);
const serviceVersion = 7;
import { CnDailyService } from './cn-daily-service.mjs';
const disableTerminal = process.env.KLINE_DISABLE_MT4_TERMINAL === '1';
const commandWakeDirectory = process.platform === "win32" && process.env.APPDATA
  ? path.join(process.env.APPDATA, "MetaQuotes", "Terminal", "Common", "Files") : null;
const mt4Bridge = new Mt4Bridge({ root, commandWakeDirectory });
const dukascopyConnection = createDukascopyBrowserConnection();
let mt4StartupError = null;
try { await mt4Bridge.init(); } catch (error) { mt4StartupError = error; }
const sourceSelectionFile = path.join(root, "source-selection.json");
const stores = {
  baostock: await new BaoStockLocalStore({ root }).init(),
  tdx: await new TdxLocalStore({ root }).init(),
};
const sourceDefinitions = {
  baostock: {
    id: "baostock",
    name: "BaoStock 前复权日线",
    adjustmentType: "qfq",
    adjustmentLabel: "前复权",
    description: "内置免费接口，直接返回前复权日线。",
  },
  tdx: {
    id: "tdx",
    name: "通达信官方日线包",
    adjustmentType: "none",
    adjustmentLabel: "不复权",
    description: "完整历史日线，保留原始交易价格，支持每日最新行情更新及权息标记。",
  },
};

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function loadActiveSource() {
  if (!(await exists(sourceSelectionFile))) {
    return await stores.tdx.getManifest() && !await stores.baostock.getManifest() ? "tdx" : "baostock";
  }
  try {
    const value = JSON.parse(await readFile(sourceSelectionFile, "utf8"));
    return value?.source === "tdx" ? "tdx" : "baostock";
  } catch {
    return "baostock";
  }
}

const daily = new CnDailyService(root, stores);
let dailyError;
try { await daily.restore(); } catch (error) { dailyError = error; }
let activeSource = daily.initialization ? 'tdx' : await loadActiveSource();

async function setActiveSource(source) {
  activeSource = source === "tdx" ? "tdx" : "baostock";
  await mkdir(root, { recursive: true });
  await writeFile(sourceSelectionFile, `${JSON.stringify({ source: activeSource }, null, 2)}\n`, "utf8");
}

function activeStore() {
  return stores[activeSource];
}

function sourceForPlan(payload = {}) {
  const value = String(payload.source ?? payload.provider ?? payload.cnInitialSource ?? "").trim().toLowerCase();
  if (value.includes("bao")) return "baostock";
  if (value === "tdx" || value.includes("tdx-zip") || value.includes("local-zip")) return "tdx";
  if (value === "tushare") return "tushare";
  if (value === "tdxquant") return "tdxquant";
  return "baostock";
}

function sourceList() {
  return [
    { ...sourceDefinitions.baostock, active: activeSource === "baostock" },
    { ...sourceDefinitions.tdx, active: activeSource === "tdx" },
    {
      id: "tushare",
      name: "Tushare daily",
      adjustmentType: "none",
      adjustmentLabel: "不复权",
      description: "提供逐批历史日线与每日增量更新。",
      active: false,
    },
    {
      id: "tdxquant",
      name: "TdxQuant",
      adjustmentType: "provider-defined",
      adjustmentLabel: "可复权（按服务地址口径）",
      description: "提供可配置的分钟及增强行情服务，复权口径由服务地址配置决定。",
      active: false,
    },
  ];
}

async function datasetStatus(source = activeSource) {
  const store = stores[source];
  if (!store) return null;
  const manifest = await store.getManifest();
  if (!manifest) return null;
  const providerStatus = source === "baostock"
    ? await store.getDatasetStatus()
    : {
      initialSource: manifest.initialSource ?? "tdx-zip",
      commonThrough: manifest.incrementalSource === 'tushare' ? store.tushareThrough(manifest) : null,
      incrementalSource: manifest.incrementalSource ?? "tdx-realtime",
      includeCorporateActions: manifest.includeCorporateActions === true,
      source: ["none", "tdx-package"].includes(manifest.incrementalSource)
          ? "tdx-official"
          : manifest.incrementalSource === "tushare"
          ? "tdx-official+tushare-daily"
          : manifest.maintenanceSource === "tdx-realtime-daily"
          ? "tdx-official+tdx-realtime"
          : manifest.maintenanceSource === "tdx-official-gap-repair"
            ? "tdx-official+tdx-gap-repair"
            : manifest.incrementalSource === "tdx-realtime"
              ? "tdx-official+tdx-realtime"
              : manifest.maintenanceSource ? "tdx-official+tushare-legacy" : "tdx-official",
        adjustmentType: "none",
        adjustmentStatus: "not-adjusted",
      adjustmentSource: ["none", "tdx-package"].includes(manifest.incrementalSource)
          ? "tdx-official-hsjday"
          : manifest.incrementalSource === "tushare"
          ? "tushare-daily"
          : manifest.maintenanceSource === "tdx-realtime-daily"
          ? "tdx-realtime-daily"
          : manifest.maintenanceSource === "tdx-official-gap-repair"
            ? "tdx-official-gap-repair"
            : manifest.incrementalSource === "tdx-realtime"
              ? "tdx-realtime-daily"
              : manifest.maintenanceSource ? "tushare-daily-legacy" : "tdx-official-hsjday",
        adjustmentUpdatedAt: null,
        factorCount: 0,
      };
  return {
    datasetVersion: manifest.datasetVersion,
    createdAt: manifest.createdAt,
    instrumentCount: Array.isArray(manifest.instruments) ? manifest.instruments.length : 0,
    ...(source === 'tdx' ? { catalogCoverage: (manifest.instruments ?? []).reduce((s, i) => {
      if (i.nameResolved) s.named++;
      if (i.lastTimestamp > s.day) { s.day = i.lastTimestamp; s.latest = s.latestNamed = 0; }
      if (i.lastTimestamp === s.day) { s.latest++; if (i.nameResolved) s.latestNamed++; }
      return s;
    }, { named: 0, day: 0, latest: 0, latestNamed: 0 }) } : {}),
    corporateActions: source === "tdx" && manifest.includeCorporateActions === true
      ? store.corporateActions.getStatus()
      : null,
    ...providerStatus,
    ...(daily.reader && source === 'tdx' ? {storage:'unified', source:manifest.seriesSource, adjustmentSource:'cn-unified-raw', quality:manifest.quality,
      incrementalSource:manifest.incrementalSource} : {}),
  };
}

function send(response, status, value) {
  const body = JSON.stringify(value);
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "access-control-allow-origin": "http://localhost:3101",
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type",
    "cache-control": "no-store",
  });
  response.end(body);
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error("请求内容过大");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

let clearingMarketData = false;
let activeRequests = 0;
const server = http.createServer(async (request, response) => {
  if (await handleDukascopyBrowserRequest(dukascopyConnection, request, response)) return;
  if (await handleMt4Request(mt4Bridge, request, response, mt4StartupError)) return;
  if (request.method === "OPTIONS") return send(response, 204, {});
  const url = new URL(request.url ?? "/", `http://${request.headers.host ?? `${host}:${port}`}`);
  if (dailyError && url.pathname !== '/health') return send(response,503,{error:'A 股数据目录冲突或损坏，未切换行情库。'});
  const {initialization,maintenance} = daily;
  const maintenanceRoute = maintenance && request.method === 'POST' && /^\/maintenance\/cn\/(start|pause|resume)$/.test(url.pathname);
  const initRoute = initialization && request.method === 'POST' && ['/tasks/current/pause','/tasks/current/resume'].includes(url.pathname);
  const clearRequest = request.method === "DELETE" && url.pathname === "/data/clear-market";
  if (clearingMarketData) return send(response, 409, { error: "正在清空 A 股行情，请等待完成后重试。" });
  const starting = request.method === 'POST' && url.pathname === '/tasks';
  if (clearRequest && activeRequests > 0) return send(response, 409, { error: "行情操作仍在处理中，请稍后重试清空。" });
  // Never retire a WAL snapshot while an asynchronous scan or chart read is using it.
  if (initialization && !activeRequests && !clearRequest && !dailyError) {
    try { daily.refresh(); }
    catch { return send(response, 503, {error:'日线版本尚未通过校验，请稍后重试'}); }
  }
  if (clearRequest || starting) clearingMarketData = true;
  activeRequests += 1;
  const store = activeStore();
  try {
    if (dailyError) return send(response,200,{ok:true,service:'kline-local-data',serviceVersion,cnAvailable:false});
    if (initRoute) {
      const task = url.pathname.endsWith('/pause') ? await initialization.pause() : await initialization.resume();
      return send(response, 200, {activeSource,task});
    }
    if (initialization && request.method === 'POST' && url.pathname === '/catalog/refresh') {
      return send(response,202,{catalogTask:daily.refreshCatalog()});
    }
    if (initialization && !clearRequest && !maintenanceRoute && (request.method === 'DELETE' ||
        (request.method === 'POST' && !['/prices/latest','/prices/exchange','/scan/latest','/corporate-actions'].includes(url.pathname)))) {
      return send(response,409,{error:'当前日线库不支持此操作，不会覆盖已有数据。'});
    }
    if (initialization && !daily.reader && !clearRequest && !['/health','/tasks/current','/market/cn/status','/maintenance/cn/status','/catalog/status'].includes(url.pathname)) {
      return send(response,409,{error:'请先完成 A 股初始化'});
    }
    if (!store && !['/health','/tasks/current','/market/cn/status','/maintenance/cn/status','/catalog/status'].includes(url.pathname)) {
      return send(response,409,{error:'请先完成 A 股初始化'});
    }
    if (clearRequest) {
      const payload = await readJson(request);
      if (payload.market !== "CN" || payload.confirmation !== "CN") return send(response, 400, { error: "请确认要清空 A 股行情。" });
      return send(response, 200, initialization ? await daily.clear() : await clearLocalMarketData(stores));
    }
    if (request.method === "GET" && url.pathname === "/health") {
      return send(response, 200, {
        ok: true,
        service: "kline-local-data",
        serviceVersion,
        activeSource,
        sources: sourceList(),
        task: initialization ? initialization.status() : store.getTask(),
        dataset: await datasetStatus(),
      });
    }
    if (request.method === "GET" && url.pathname === "/tasks/current") {
      return send(response, 200, {
        serviceVersion,
        activeSource,
        task: initialization ? initialization.status() : store.getTask(),
        dataset: await datasetStatus(),
      });
    }
    if (request.method === "GET" && url.pathname === "/catalog/status") {
      return send(response, 200, { serviceVersion, activeSource, catalogTask: daily.catalogTask ?? store?.getCatalogTask() ?? null });
    }
    if (url.pathname === "/corporate-actions" && request.method === "GET") {
      const instrumentId = url.searchParams.get("instrument");
      if (instrumentId && !/^\d{6}\.(SH|SZ|BJ)$/.test(instrumentId)) return send(response, 400, { error: "品种代码无效" });
      const manifest = activeSource === "tdx" ? await stores.tdx.getManifest() : null;
      const enabled = manifest?.includeCorporateActions === true;
      const corporateActions = enabled ? stores.tdx.corporateActions.getStatus() : null;
      return send(response, 200, {
        corporateActions,
        events: enabled && instrumentId ? stores.tdx.corporateActions.getEvents(instrumentId) : [],
      });
    }
    if (url.pathname === "/corporate-actions" && request.method === "POST") {
      if (activeSource !== "tdx") return send(response, 409, { error: "当前数据源不需要建立权息信息" });
      const manifest = await stores.tdx.getManifest();
      if (!daily.reader && manifest?.includeCorporateActions !== true) return send(response, 409, { error: "当前初始化方案未开启权息信息同步" });
      const { action = "start" } = await readJson(request);
      if (!["start", "pause", "resume"].includes(action)) return send(response, 400, { error: "不支持的权息操作" });
      const corporateActions = action === "start" ? (daily.reader ? await daily.syncActions(true) : await store.startCorporateActions())
        : action === "pause" ? await store.corporateActions.pause() : await store.corporateActions.resume();
      return send(response, 202, { corporateActions });
    }
    if (maintenanceRoute) {
      const payload = await readJson(request);
      if (daily.catalogRunning) return send(response,409,{error:'请等待目录更新完成'});
      if(url.pathname.endsWith('/start') && ['switch-tushare','switch-tdx'].includes(payload.mode)){
        const provider=payload.mode==='switch-tushare'?'tushare':'tdx-realtime';
        return send(response,200,{maintenanceTask:await daily.selectIncremental(provider,payload)});
      }
      const provider=store.manifest.incrementalSource;
      const token=typeof payload.token==='string'?payload.token.trim():'';
      const requestDaily=provider==='tushare' && token
        ? (api,params,signal)=>daily.legacy.fetchTushareTradeDate(token,api,params,signal) : undefined;
      const maintenanceTask = url.pathname.endsWith('/pause') ? await maintenance.pause()
        : url.pathname.endsWith('/resume') ? maintenance.resume(requestDaily)
        : maintenance.start({provider,request:requestDaily,mode:payload.mode,automatic:payload.automatic===true,scheduledReview:payload.scheduledReview===true},store.manifest.instruments.length);
      return send(response, url.pathname.endsWith('/start') ? 202 : 200, {maintenanceTask});
    }
    if (request.method === "GET" && url.pathname === "/maintenance/cn/status") {
      return send(response, 200, { serviceVersion, activeSource, maintenanceTask: maintenance ? maintenance.status() : store.getCnMaintenanceTask() });
    }
    if (request.method === "GET" && url.pathname === "/market/cn/status") {
      const dataset = await datasetStatus();
      return send(response, 200, {
        serviceVersion,
        activeSource,
        source: sourceDefinitions[activeSource].id,
        initialSource: dataset?.initialSource ?? null,
        incrementalSource: dataset?.incrementalSource ?? null,
        incrementalEnabled: Boolean(dataset?.incrementalSource && dataset.incrementalSource !== "none"),
        includeCorporateActions: dataset?.includeCorporateActions === true,
        latestClosedDate: store?.getLatestClosedTradeDate ? await store.getLatestClosedTradeDate() : null,
        realtimeQuotes: false,
        realtimeUpdateEligible: false,
      });
    }
    if (request.method === "GET" && url.pathname === "/quality/cn") {
      if (activeSource !== "tdx") return send(response, 409, { error: "当前数据源不是通达信" });
      return send(response, 200, { activeSource, quality: daily.reader ? store.manifest.quality : await stores.tdx.getQualityReport() });
    }
    if (request.method === "POST" && url.pathname === "/tasks") {
      const payload = await readJson(request);
      if (payload.storage === 'unified') {
        const task = await daily.start(payload);
        activeSource = 'tdx';
        return send(response,201,{activeSource,task});
      }
      const requestedSource = sourceForPlan(payload);
      if (requestedSource === "tushare") {
        return send(response, 409, { error: "Tushare daily 保留为逐批增量接口，不能单独替代全历史初始化；请选择 BaoStock 或通达信完整包。" });
      }
      if (requestedSource === "tdxquant") {
        return send(response, 409, { error: "TdxQuant 可用于分钟和增强行情；全历史日线初始化请选择 BaoStock 或通达信日线数据包。" });
      }
      if (requestedSource === 'tdx' && !['tdx-realtime', 'tdx-package', 'tushare', 'none'].includes(payload.cnIncrementalSource)) {
        return send(response, 409, { error: '请选择通达信在线增量、完整包、Tushare 或暂不维护。' });
      }
      await setActiveSource(requestedSource);
      return send(response, 201, { activeSource, task: await activeStore().createTask(payload) });
    }
    if (request.method === "POST" && url.pathname === "/tasks/current/pause") {
      return send(response, 200, { task: await store.pauseTask() });
    }
    if (request.method === "POST" && url.pathname === "/tasks/current/resume") {
      return send(response, 200, { task: await store.resumeTask() });
    }
    if (request.method === "POST" && url.pathname === "/adjustment/start") {
      return send(response, 410, {
        error: activeSource === "baostock"
          ? "BaoStock 初始化时直接返回前复权价格，不再需要单独复权任务。"
          : "当前选择的通达信/Tushare 数据集是不复权数据；如需复权，请切换 BaoStock，或在 TdxQuant 服务地址中选择复权口径。",
      });
    }
    if (request.method === "POST" && url.pathname === "/catalog/refresh") {
      return send(response, 202, { catalogTask: await store.startCatalogRefresh() });
    }
    if (request.method === "POST" && url.pathname === "/maintenance/cn/start") {
      const payload = await readJson(request);
      if (activeSource === "baostock") {
        return send(response, 202, {
          maintenanceTask: await store.startCnMaintenance({
            mode: payload.mode,
            repairDays: payload.repairDays,
          }),
        });
      }
      return send(response, 202, {
        maintenanceTask: await store.startCnMaintenance({
          mode: payload.mode,
          token: payload.token,
          automatic: payload.automatic === true,
          scheduledReview: payload.scheduledReview === true,
          repairDays: payload.repairDays,
        }),
      });
    }
    if (request.method === "POST" && url.pathname === "/maintenance/cn/pause") {
      return send(response, 200, { maintenanceTask: await store.pauseCnMaintenance() });
    }
    if (request.method === "POST" && url.pathname === "/maintenance/cn/resume") {
      const payload = await readJson(request);
      return send(response, 200, {
        maintenanceTask: activeSource === "baostock"
          ? await store.resumeCnMaintenance()
          : await store.resumeCnMaintenance(payload.token),
      });
    }
    if (request.method === "DELETE" && url.pathname === "/data") {
      const payload = await readJson(request);
      return send(response, 200, await store.deleteInstruments(
        Array.isArray(payload.instrumentIds) ? payload.instrumentIds : [],
      ));
    }
    if (request.method === "DELETE" && url.pathname === "/tasks/current") {
      const payload = await readJson(request);
      await store.deleteTask({ removeData: Boolean(payload.removeData) });
      return send(response, 200, { deleted: true, activeSource });
    }
    if (request.method === "GET" && url.pathname === "/instruments") {
      return send(response, 200, { activeSource, instruments: await store.getInstruments() });
    }
    if (request.method === "GET" && url.pathname === "/coverage") {
      return send(response, 200, await store.getCoverage({
        offset: Number(url.searchParams.get("offset") ?? 0),
        limit: Number(url.searchParams.get("limit") ?? 100),
        query: url.searchParams.get("q") ?? "",
      }));
    }
    if (request.method === "GET" && url.pathname === "/candles") {
      const page = candlePageQuery(url.searchParams);
      const result = await store.getCandles(
        url.searchParams.get("instrument") ?? "",
        url.searchParams.get("timeframe") ?? "1d",
        url.searchParams.get("adjustmentType") ?? undefined,
        page,
      );
      return result
        ? send(response, 200, { ...result, ...(result.hasBefore === undefined ? sliceCandlePage(result.candles, page) : {}), activeSource })
        : send(response, 404, { error: `本机 ${activeSource === "baostock" ? "BaoStock" : "TDX"} 数据中未找到该品种或周期` });
    }
    if (request.method === 'POST' && url.pathname === '/prices/exchange') {
      const { instrumentIds } = await readJson(request);
      if (!Array.isArray(instrumentIds) || instrumentIds.length > 80 || instrumentIds.some(id=>typeof id !== 'string' || !/^\d{6}\.(SH|SZ|BJ)$/.test(id))) return send(response,400,{error:'每批最多 80 只沪深北证券'});
      // Use the same observation feed for chart and watchlist. A separate
      // connection handles market-wide scans; none of these are execution data.
      const tdx = await stores.tdx.displayQuotes.get(instrumentIds, instrumentIds.length===1 ? 4800 : 8000);
      const prices = [...tdx.values()];
      if (activeSource==='tdx' && instrumentIds.length===1 && prices[0]?.previousSession && stores.tdx.references) {
        const [last] = await store.getLatestCandles(instrumentIds);
        prices[0] = await stores.tdx.references.verify(last,prices[0],AbortSignal.timeout(3000));
      }
      const fallback = instrumentIds.filter(id=>!tdx.has(id) && !id.endsWith('.BJ'));
      if (fallback.length && fallback.length<=8) prices.push(...await exchangeQuotes(fallback));
      const received = new Set(prices.map(q => q.instrumentId));
      const missing = instrumentIds.filter(id => !received.has(id));
      // Preserve daily coverage for Beijing and on exchange outages. Never return a
      // stored candle as a live quote or as a substitute in the execution endpoint.
      if (missing.length) {
        const stored = await store.getLatestCandles(missing);
        for (const row of stored) prices.push({ ...row, stale: true, stored: true, quoteTimestamp: row.timestamp });
      }
      const diagnostics = Object.fromEntries(missing.map(id => [id, stores.tdx.displayQuotes.issues.get(id) ?? '暂无有效快照']));
      const formalVersion = activeSource === 'tdx' && instrumentIds.length === 1 && !store.maintenanceRunning && !store.running
        ? (await store.getManifest())?.datasetVersion : undefined;
      return send(response, 200, { activeSource, prices, diagnostics, formalVersion, exchangeVersion: 1 });
    }
    if (request.method === "POST" && url.pathname === "/prices/latest") {
      const payload = await readJson(request);
      return send(response, 200, { activeSource, ...(daily.reader ? {datasetVersion:store.manifest.datasetVersion} : {}), prices: await store.getLatestCandles(
        Array.isArray(payload.instrumentIds) ? payload.instrumentIds : [],
        payload.entryAfter && typeof payload.entryAfter === "object" ? payload.entryAfter : {},
      ) });
    }
    if (request.method === "POST" && url.pathname === "/scan/latest") {
      return send(response, 200, { ...await store.scanLatest(await readJson(request)), breakoutStdDevVersion: 1, standardDeviationConditionVersion: 1 });
    }
    return send(response, 404, { error: "接口不存在" });
  } catch (error) {
    return send(response, error?.status === 409 ? 409 : 500, { error: error instanceof Error ? error.message : String(error) });
  } finally {
    activeRequests -= 1;
    if (clearRequest || starting) clearingMarketData = false;
  }
});

server.listen(port, host, () => {
  console.log(`K线训练营本机数据服务：http://${host}:${port}（可按设置选择行情来源）`);
});

const mt4TerminalServer = disableTerminal ? null : await startMt4TerminalServer(mt4Bridge, { startupError: mt4StartupError }).catch(() => null);

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, async () => {
    await daily.initialization?.pause();
    await daily.maintenance?.pause();
    await dukascopyConnection.close();
    mt4TerminalServer?.close();
    server.close(async () => {
      await daily.close();
      stores.baostock.close();
      stores.tdx.close();
      process.exit(0);
    });
  });
}
