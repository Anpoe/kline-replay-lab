import { createHash, randomUUID } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import {
  access,
  mkdir,
  open,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { crc32 } from "node:zlib";
import unzipper from "unzipper";
import { refreshNames } from './cn-catalog.mjs';
import {
  aggregateMonthly,
  aggregateWeekly,
  classifyTdxInstrument,
  cnPriceLimitRatio,
  fallbackInstrumentName,
  instrumentIdFromEntry,
  parseTdxDayBuffer, usesFundTicks,
  TDX_DAY_RECORD_SIZE,
} from "./tdx-day.mjs";
import { mergeSnapshot, shStocks, shanghaiClock } from './cn-exchange.mjs';
import { TdxObservations } from './cn-tdx-snapshot.mjs';
import { scanHistoryLength, screenRecentCandles } from "./pattern-scan.mjs";
import { normalizeLiveScanLookbackDays, restrictMatchesToMarketDays } from "../app/lib/liveScanLookback.mjs";
import { CorporateActionsStore } from "./corporate-actions-store.mjs";
import { TdxCorporateActionsClient } from "./tdx-corporate-actions-client.mjs";
import { writeJsonAtomic } from "./atomic-json.mjs";
import { dailyFirstPageSize, prefetchDailyPages } from './tdx-daily-prefetch.mjs';
import { CN_ASSET_TYPES, DEFAULT_CN_ASSETS, filterCnInstruments, normalizeCnAssets } from "./cn-asset-scope.mjs";
import { ReferenceVerifier } from './cn-reference.mjs';
import { snapshotJoin } from '../app/lib/cnObservationRules.ts';
import { indexOverlay, pendingCoverage, prepareOverlayWindow, withScanOverlay } from './tdx-overlay.mjs';
import { reviewDailyChange } from './cn-daily-review.mjs';
import { cnIngestionTime, closedCnDateWindow, closedCnDatesAfter, latestClosedCnDate, latestClosedRealtimeDate } from "./cn-maintenance.mjs";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE_URL = "https://data.tdx.com.cn/vipdoc/hsjday.zip";
import { packagePublication } from './tdx-publication.mjs';
import { commonThrough, tushareReader } from './tushare-cn.mjs';
const DEFAULT_TUSHARE_URL = "https://api.tushare.pro";
const DAY_MS = 86_400_000;
const PACKAGE_TASK = "tdx-package-daily-maintenance";
const TDX_REALTIME_SOURCE = "tdx-realtime-daily";
const TDX_GAP_REPAIR_SOURCE = "tdx-official-gap-repair";
const TUSHARE_DAILY_SOURCE = "tushare-daily";
const DISABLED_OVERLAY_SOURCE = "__disabled__";
const TDX_OVERLAY_SOURCES = [TDX_REALTIME_SOURCE, TDX_GAP_REPAIR_SOURCE];
const TUSHARE_OVERLAY_SOURCES = [TUSHARE_DAILY_SOURCE];

function now() {
  return new Date().toISOString();
}

function displayDate(value) {
  return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`;
}

function timestampFromCompactDate(value) {
  if (!/^\d{8}$/.test(String(value))) return Number.NaN;
  const text = String(value);
  const timestamp = Date.UTC(Number(text.slice(0, 4)), Number(text.slice(4, 6)) - 1, Number(text.slice(6, 8)));
  return new Date(timestamp).toISOString().slice(0,10).replaceAll('-', '') === text ? timestamp : Number.NaN;
}

function currentCnDateTimestamp(nowProvider) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(nowProvider());
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day));
}

function volumeScaleForAsset(assetType) {
  return assetType === "index" ? 1 : 100;
}

function isTdxOverlaySource(source) {
  return TDX_OVERLAY_SOURCES.includes(String(source ?? ""));
}

function normalizeTdxIncrementalSource(value) {
  if (value === "tdx-package" || value === "none") return value;
  if (value === "tushare") return "tushare";
  return "tdx-realtime";
}

function maintenanceProviderForManifest(manifest) {
  const configured = String(manifest?.incrementalSource ?? "").toLowerCase();
  if (configured === "tdx-package") return configured;
  if (configured === "tushare" || String(manifest?.maintenanceSource ?? "").startsWith("tushare")) return "tushare";
  if (configured === "none") return "none";
  return "tdx-realtime";
}

function overlaySourcesForManifest(manifest) {
  const provider = maintenanceProviderForManifest(manifest);
  if (provider === "none" || provider === "tdx-package") return [DISABLED_OVERLAY_SOURCE];
  return provider === "tushare" ? TUSHARE_OVERLAY_SOURCES : TDX_OVERLAY_SOURCES;
}

function isActiveOverlaySource(source, manifest) {
  return overlaySourcesForManifest(manifest).includes(String(source ?? ""));
}

function tdxDatasetSource(maintenanceSource, incrementalSource) {
  const configured = String(incrementalSource ?? "").toLowerCase();
  if (configured === "none" || configured === "tdx-package") return "tdx-official";
  if (configured === "tushare" || String(maintenanceSource ?? "").startsWith("tushare")) {
    return "tdx-official+tushare-daily";
  }
  if (maintenanceSource === TDX_REALTIME_SOURCE) return "tdx-official+tdx-realtime";
  if (maintenanceSource === TDX_GAP_REPAIR_SOURCE) return "tdx-official+tdx-gap-repair";
  if (configured === "tdx-realtime") return "tdx-official+tdx-realtime";
  if (maintenanceSource) return "tdx-official+tushare-legacy";
  return "tdx-official";
}

function sameCandle(left, right) {
  if (!left || !right) return false;
  const keys = ["open", "high", "low", "close", "volume", "turnover"];
  return keys.every((key) => {
    if (left[key] == null && right[key] == null) return true;
    return Math.abs(Number(left[key]) - Number(right[key])) < 0.000001;
  });
}

function updateDailyCoverage(instrument, timestamp, added) {
  if (added) {
    instrument.barCount = Number(instrument.barCount ?? 0) + 1;
    instrument.firstTimestamp = Math.min(Number(instrument.firstTimestamp) || timestamp, timestamp);
  }
  if (timestamp > Number(instrument.lastTimestamp ?? 0)) instrument.lastTimestamp = timestamp;
}

export function normalizeTdxDailyQuote(instrumentId, quote, timestamp, assetType = "stock") {
  // TDX realtime quotes report volume in hands, while .day files and the
  // training chart use shares. Turnover is already in currency units.
  const rawVolume = quote?.volume == null ? null : Number(quote.volume);
  const volumeScale = volumeScaleForAsset(assetType);
  const candle = {
    timestamp,
    open: Number(quote?.open),
    high: Number(quote?.high),
    low: Number(quote?.low),
    close: Number(quote?.price ?? quote?.close),
    volume: rawVolume == null ? null : rawVolume * volumeScale,
    turnover: quote?.turnover == null ? null : Number(quote.turnover),
  };
  const valid = (
    /^\d{6}\.(SH|SZ|BJ)$/.test(instrumentId)
    && Number.isFinite(timestamp)
    && Number.isFinite(candle.open)
    && Number.isFinite(candle.high)
    && Number.isFinite(candle.low)
    && Number.isFinite(candle.close)
    && quote?.active !== false
    && candle.low > 0
    && candle.low <= Math.min(candle.open, candle.close)
    && candle.high >= Math.max(candle.open, candle.close)
    && (candle.volume == null || (Number.isFinite(candle.volume) && candle.volume >= 0))
    && (candle.turnover == null || (Number.isFinite(candle.turnover) && candle.turnover >= 0))
    && !(['stock','fund'].includes(assetType) && candle.volume === 0 && candle.turnover === 0)
  );
  return valid ? { instrumentId, ...candle } : null;
}

// Multiply decimal provider units without introducing an artificial fraction
// of a share or cent (e.g. 0.29 lots * 100 in binary floating point).
function tushareUnits(value,places){
  if(value==null)return null;
  const text=String(value).trim();
  const match=/^(\d+)(?:\.(\d+))?$/.exec(text);
  if(!match)return Number.NaN;
  const fraction=(match[2]??'').padEnd(places,'0');
  return Number(`${match[1]}${fraction.slice(0,places)}.${fraction.slice(places)}`);
}

export function normalizeTushareDailyRows(payload) {
  if (payload?.code !== 0) throw new Error(payload?.msg || `Tushare 返回错误 ${payload?.code ?? "unknown"}`);
  const fields = Array.isArray(payload?.data?.fields) ? payload.data.fields : [];
  const items = Array.isArray(payload?.data?.items) ? payload.data.items : [];
  if (items.length >= 6000) {
    throw new Error("Tushare 单日返回达到 6000 行上限，为避免截断，本日未写入");
  }
  const rows = [];
  let invalid = 0;
  for (const item of items) {
    const row = Object.fromEntries(fields.map((field, index) => [field, item[index]]));
    const instrumentId = String(row.ts_code ?? "").toUpperCase();
    const timestamp = timestampFromCompactDate(String(row.trade_date ?? ""));
    const candle = {
      timestamp,
      open: Number(row.open),
      high: Number(row.high),
      low: Number(row.low),
      close: Number(row.close),
      volume: tushareUnits(row.vol,2),
      turnover: tushareUnits(row.amount,3),
    };
    const valid = (
      /^\d{6}\.(SH|SZ|BJ)$/.test(instrumentId)
      && Number.isFinite(timestamp)
      && Number.isFinite(candle.open)
      && Number.isFinite(candle.high)
      && Number.isFinite(candle.low)
      && Number.isFinite(candle.close)
      && candle.low > 0
      && candle.low <= Math.min(candle.open, candle.close)
      && candle.high >= Math.max(candle.open, candle.close)
      && (candle.volume == null || (Number.isFinite(candle.volume) && candle.volume >= 0))
      && (candle.turnover == null || (Number.isFinite(candle.turnover) && candle.turnover >= 0))
    );
    if (!valid) {
      invalid += 1;
      continue;
    }
    rows.push({ instrumentId, ...candle });
  }
  return { rows, received: items.length, invalid };
}

async function exists(target) {
  try {
    await access(target);
    return true;
  } catch {
    return false;
  }
}

async function fileSha256(target) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(target)) hash.update(chunk);
  return hash.digest("hex");
}

function safePlan(input = {}) {
  const assets = Array.isArray(input.assets)
    ? input.assets.filter((item) => CN_ASSET_TYPES.has(item))
    : DEFAULT_CN_ASSETS;
  return {
    source: input.source === "local-zip" ? "local-zip" : "tdx-zip",
    initialSource: "tdx-zip",
    provider: "tdx",
    incrementalSource: normalizeTdxIncrementalSource(input.cnIncrementalSource),
    adjustmentType: "none",
    assets: assets.length ? [...new Set(assets)] : [...DEFAULT_CN_ASSETS],
    includeDelisted: input.includeDelisted !== false,
    historyRange: ["all", "20y", "10y"].includes(input.historyRange) ? input.historyRange : "all",
    keepRawPackage: Boolean(input.keepRawPackage),
    includeCorporateActions: input.includeCorporateActions === true,
  };
}

export class TdxReadView {
  async scanLatest(options) { return scanLatest.call(this, options); }
  async scanWindow(options) { return scanWindow.call(this, options); }
  async getCoverage(options) { return getCoverage.call(this, options); }
  async getLatestClosedTradeDate() { return latestClosedCnDate(this.nowProvider); }
  async getInstruments() {
    const instruments = (await this.getManifest())?.instruments ?? [];
    return instruments.map((instrument) => ({
      ...instrument,
      timeframes: instrument.timeframes?.length ? instrument.timeframes : ['1d', '1w', '1mo'],
    }));
  }
}

class TdxMaintenanceStore extends TdxReadView {
  constructor(options = {}) {
    super();
    this.root = path.resolve(options.root ?? process.env.KLINE_DATA_DIR ?? path.join(moduleDir, "..", ".local-data"));
    this.sourceUrl = options.sourceUrl ?? process.env.TDX_DAY_ZIP_URL ?? DEFAULT_SOURCE_URL;
    this.tushareUrl = options.tushareUrl ?? process.env.TUSHARE_API_URL ?? DEFAULT_TUSHARE_URL;
    this.fetcher = options.fetcher ?? fetch;
    this.nowProvider = options.nowProvider ?? (() => new Date());
    this.tushareThrottleMs = options.tushareThrottleMs ?? 1400;
    this.autoRefreshCatalog = options.autoRefreshCatalog ?? this.sourceUrl === DEFAULT_SOURCE_URL;
    this.taskFile = path.join(this.root, "task.json");
    this.catalogTaskFile = path.join(this.root, "catalog-task.json");
    this.maintenanceTaskFile = path.join(this.root, "cn-maintenance-task.json");
    this.manifestFile = path.join(this.root, "tdx", "manifest.json");
    this.overlayDbFile = path.join(this.root, "tdx", "tushare-overlay.sqlite");
    this.catalogFile = path.join(this.root, "catalog.json");
    this.packageFile = path.join(this.root, "packages", "hsjday.zip");
    this.partialPackageFile = `${this.packageFile}.part`;
    this.task = null;
    this.catalogTask = null;
    this.maintenanceTask = null;
    this.overlayDb = null;
    this.running = false;
    this.maintenanceRunning = false;
    this.maintenanceRunPromise = null;
    this.catalogRunning = false;
    this.abortController = null;
    this.maintenanceAbortController = null;
    this.lastPersistAt = 0;
    this.manifestCache = undefined;
    this.corporateActionsClient = options.corporateActionsClient;
    this.dailyQuotesClient = options.dailyQuotesClient ?? new TdxCorporateActionsClient();
    this.dailyLaneCount = [4, 6, 8].includes(options.dailyLaneCount) ? options.dailyLaneCount : 4;
    this.dailyLaneFactory = options.dailyLaneFactory ?? (options.dailyQuotesClient ? null : lane => {
      const client = new TdxCorporateActionsClient({idleTimeoutMs:30000});
      client.hostCursor = lane % client.hosts.length;
      return client;
    });
    this.observations = options.observations ?? new TdxObservations();
    this.displayQuotes = new TdxObservations(undefined, Date.now, 1000);
    this.references = options.references ?? (options.observations || options.dailyQuotesClient ? null : new ReferenceVerifier(new TdxCorporateActionsClient({timeoutMs:1800,idleTimeoutMs:30000})));
    this.corporateActions = new CorporateActionsStore({ root: this.root, client: this.corporateActionsClient });
  }

  async init() {
    await mkdir(this.root, { recursive: true });
    await this.corporateActions.init();
    if (await exists(this.taskFile)) {
      try {
        this.task = JSON.parse(await readFile(this.taskFile, "utf8"));
        if (this.task.status === "running" || this.task.status === "queued") {
          this.task.status = "paused";
          this.task.message = "本地服务上次退出，任务已安全暂停，可继续。";
          this.task.updatedAt = now();
          await this.persistTask(true);
        }
      } catch {
        this.task = null;
      }
    }
    if (await exists(this.catalogTaskFile)) {
      try {
        this.catalogTask = JSON.parse(await readFile(this.catalogTaskFile, "utf8"));
        if (this.catalogTask.status === "running") {
          this.catalogTask.status = "paused";
          this.catalogTask.message = "名称更新因服务退出而暂停，可重新开始。";
          await writeJsonAtomic(this.catalogTaskFile, this.catalogTask);
        }
      } catch {
        this.catalogTask = null;
      }
    }
    if (await exists(this.maintenanceTaskFile)) {
      try {
        this.maintenanceTask = JSON.parse(await readFile(this.maintenanceTaskFile, "utf8"));
        if (["running", "queued"].includes(this.maintenanceTask.status)) {
          this.maintenanceTask.interrupted = true;
          this.maintenanceTask.status = "paused";
          this.maintenanceTask.message = "本地服务上次退出，维护任务已安全暂停；继续时会重新连接数据源。";
          this.maintenanceTask.updatedAt = now();
          await this.persistMaintenanceTask();
        }
      } catch {
        this.maintenanceTask = null;
      }
    }
    return this;
  }

  close() {
    this.corporateActions.close();
    this.maintenanceAbortController?.abort();
    this.dailyQuotesClient?.close();
    this.observations.close();
    this.displayQuotes.close();
    this.references?.close();
    this.overlayDb?.close();
    this.overlayDb = null;
  }

  ensureOverlayDb() {
    if (this.overlayDb) return this.overlayDb;
    this.overlayDb = new DatabaseSync(this.overlayDbFile);
    this.overlayDb.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      CREATE TABLE IF NOT EXISTS daily_overlay (
        instrument_id TEXT NOT NULL,
        timestamp INTEGER NOT NULL,
        open REAL NOT NULL,
        high REAL NOT NULL,
        low REAL NOT NULL,
        close REAL NOT NULL,
        volume REAL,
        turnover REAL,
        source TEXT NOT NULL,
        imported_at TEXT NOT NULL,
        is_new INTEGER NOT NULL DEFAULT 0,
        volume_unit TEXT,
        PRIMARY KEY (instrument_id, timestamp)
      );
      CREATE INDEX IF NOT EXISTS daily_overlay_timestamp_idx ON daily_overlay(timestamp);
    `);
    const columns = this.overlayDb.prepare("PRAGMA table_info(daily_overlay)").all();
    if (!columns.some((column) => column.name === "volume_unit")) {
      this.overlayDb.exec("ALTER TABLE daily_overlay ADD COLUMN volume_unit TEXT");
    }
    indexOverlay(this.overlayDb);
    return this.overlayDb;
  }

  async getManifest() {
    if (this.manifestCache !== undefined) return this.manifestCache;
    if (!(await exists(this.manifestFile))) return null;
    try {
      const manifest = JSON.parse(await readFile(this.manifestFile, "utf8"));
      for (const item of manifest.instruments ?? []) {
        if (usesFundTicks(item.id)) item.pricePrecision = 3;
        if (/^899\d{3}\.BJ$/.test(item.id)) item.assetType = 'index';
      }
      let changed = false;
      if (!manifest.initialSource) {
        manifest.initialSource = "tdx-zip";
        changed = true;
      }
      if (!manifest.incrementalSource) {
        manifest.incrementalSource = normalizeTdxIncrementalSource(
          String(manifest.maintenanceSource ?? "").startsWith("tushare") ? "tushare" : "tdx-realtime",
        );
        changed = true;
      }
      if (manifest.includeCorporateActions == null) {
        manifest.includeCorporateActions = this.corporateActions.state.enabled === true;
        changed = true;
      }
      if (changed) await writeJsonAtomic(this.manifestFile, manifest);
      this.manifestCache = manifest;
      return this.manifestCache;
    } catch {
      this.manifestCache = null;
      return null;
    }
  }

  getTask() {
    return this.task;
  }

  getCatalogTask() {
    return this.catalogTask;
  }

  getCnMaintenanceTask() {
    return this.maintenanceTask;
  }

  async startCorporateActions() {
    const manifest = await this.getManifest();
    if (!manifest?.instruments?.length) throw new Error("请先建立通达信日线数据");
    if (manifest.includeCorporateActions !== true) throw new Error("当前初始化方案未开启权息信息同步");
    return this.corporateActions.start(manifest.instruments);
  }

  async maintainCorporateActions() {
    const manifest = await this.getManifest();
    if (manifest?.includeCorporateActions === true && this.corporateActions.state.enabled) {
      await this.startCorporateActions();
    }
  }

  async persistMaintenanceTask() {
    if (!this.maintenanceTask) return;
    this.maintenanceTask.updatedAt = now();
    await writeJsonAtomic(this.maintenanceTaskFile, this.maintenanceTask);
  }

  purgeCurrentDayRealtimeOverlay() {
    const timestamp = currentCnDateTimestamp(this.nowProvider);
    const result = this.ensureOverlayDb().prepare(`
      DELETE FROM daily_overlay
      WHERE timestamp = ? AND source = ?
    `).run(timestamp, TDX_REALTIME_SOURCE);
    return Number(result.changes ?? result.meta?.changes ?? 0);
  }

  async reconcileManifestAfterRealtimePurge(manifest, removedTimestamp) {
    if (!manifest?.instruments?.length) return false;
    const overlayDb = this.ensureOverlayDb();
    const overlayRows = overlayDb.prepare(`
      SELECT instrument_id, MAX(timestamp) AS timestamp
      FROM daily_overlay WHERE source IN (?, ?) GROUP BY instrument_id
    `).all(...TDX_OVERLAY_SOURCES);
    const overlayDates = new Map(overlayRows.map((row) => [row.instrument_id, Number(row.timestamp)]));
    let changed = false;
    for (const instrument of manifest.instruments) {
      if (Number(instrument.lastTimestamp) !== removedTimestamp) continue;
      const base = await this.readRecentBaseCandles(instrument, removedTimestamp - 14 * DAY_MS);
      const baseTimestamp = [...base.keys()].at(-1) ?? 0;
      const nextTimestamp = Math.max(overlayDates.get(instrument.id) ?? 0, baseTimestamp);
      if (nextTimestamp > 0 && nextTimestamp < removedTimestamp) {
        instrument.lastTimestamp = nextTimestamp;
        changed = true;
      }
    }
    if (changed) {
      manifest.updatedAt = now();
      await writeJsonAtomic(this.manifestFile, manifest);
      this.manifestCache = manifest;
    }
    return changed;
  }

  async startCnMaintenance({ mode = "incremental", repairDays = 30, token, automatic = false, scheduledReview = false } = {}) {
    if (!["incremental", "repair", "switch-package", "switch-tushare", "switch-tdx"].includes(mode)) throw new Error("不支持的 A 股维护模式");
    const manifest = await this.getManifest();
    if (this.maintenanceRunning || ["queued", "running"].includes(this.maintenanceTask?.status)) {
      throw new Error("已有 A 股维护任务正在运行");
    }
    if (this.catalogRunning || this.catalogTask?.status === 'running') throw new Error('请等待中文名称更新完成');
    if (!manifest) throw new Error("请先完成 TDX A 股全市场日线初始化");
    const days = Math.min(120, Math.max(7, Math.trunc(Number(repairDays) || 30)));
    if (this.running || this.task?.status === "queued") throw new Error("请等待日线初始化完成");
    if (mode === 'switch-tdx') {
      if (automatic || !['tdx-package','none'].includes(manifest.incrementalSource) || this.maintenanceTask?.status === 'paused' || this.catalogTask?.status === 'running') throw new Error('请等待现有任务处理完成，再从完整包手动切换');
      if (this.ensureOverlayDb().prepare('SELECT 1 FROM daily_overlay WHERE source IN (?,?) LIMIT 1').get(...TDX_OVERLAY_SOURCES)) throw new Error('检测到旧通达信覆盖记录，请先核对版本。未切换。');
      const next = { ...manifest, incrementalSource:'tdx-realtime' };
      await writeJsonAtomic(this.manifestFile,next);
      this.manifestCache = next;
      this.maintenanceTask = null;
      await rm(this.maintenanceTaskFile,{force:true});
      return {status:'completed',source:'tdx-realtime',message:'已切换通达信在线增量，无需安装客户端。历史数据已保留。'};
    }
    if (mode === 'switch-tushare') {
      if (automatic || manifest.incrementalSource !== 'tdx-package') throw new Error('仅支持手动从完整包切换');
      if (!String(token ?? '').trim()) throw new Error('请先在设置 → 数据中保存 Tushare Token');
      if (this.maintenanceTask?.status === 'paused') throw new Error('请先处理已暂停的维护任务');
      if (!commonThrough(manifest.instruments)) throw new Error('没有可更新的股票、指数或 ETF');
      // Old overlays from a previous source must not override a newer package.
      if (await exists(this.overlayDbFile)) {
        const db = this.ensureOverlayDb();
        if (db.prepare('SELECT 1 FROM daily_overlay WHERE source = ? LIMIT 1').get(TUSHARE_DAILY_SOURCE)) {
          throw new Error('检测到旧版 Tushare 历史覆盖记录，需先核对版本；未切换数据源');
        }
      }
      const next = { ...manifest, incrementalSource:'tushare' };
      await writeJsonAtomic(this.manifestFile, next);
      this.manifestCache = next;
      this.maintenanceTask = null;
      await rm(this.maintenanceTaskFile, {force:true});
      return { status:'completed', source:'tushare', message:'已切换为 Tushare 分类增量，未下载行情。请点击每日增量更新验证权限。' };
    }
    if (mode === "switch-package" && automatic) throw new Error("请在数据页切换日线更新方式");
    const provider = mode === "switch-package" ? "tdx-package" : maintenanceProviderForManifest(manifest);
    if (provider === 'tushare' && automatic && this.maintenanceTask?.status === 'paused' && !this.maintenanceTask.interrupted) {
      throw new Error('维护已暂停，请到数据页继续维护');
    }
    if (provider === "tdx-package") {
      if (mode === "repair") throw new Error("请重新下载完整包以修复日线");
      return this.startPackageMaintenance(manifest, automatic);
    }
    if (provider === "none") throw new Error("当前初始化方案未设置日线增量来源，不能启动增量或缺口修复");
    if (provider === "tushare" && !String(token ?? "").trim()) {
      throw new Error("当前初始化方案绑定 Tushare，请先在数据源设置中配置 Tushare 服务密钥");
    }
    // The maintenance provider is part of the initialization manifest.  A
    // repair task is never allowed to substitute another provider for it.
    const nativeRealtime = provider === 'tdx-realtime' && mode === 'incremental';
    const tushareMaintenance = provider === "tushare";
    // A daily update must be able to catch up a stale local file before the
    // current session closes.  The TDX historical-bars endpoint returns the
    // current in-progress bar too, so the store filters it out and uses the
    // latest calendar date whose daily bar can be complete as the upper bound.
    const supportsHistoricalBars = typeof this.dailyQuotesClient?.fetchDailyBars === "function";
    const realtimeDate = nativeRealtime
      ? supportsHistoricalBars
        ? latestClosedCnDate(this.nowProvider, "compact")
        : latestClosedRealtimeDate(this.nowProvider, "compact")
      : null;
    const historicalWindow = nativeRealtime ? null : closedCnDateWindow(this.nowProvider, days, "compact");
    const review = automatic && scheduledReview && nativeRealtime && supportsHistoricalBars &&
      timestampFromCompactDate(realtimeDate) === currentCnDateTimestamp(this.nowProvider);
    let recheck = false;
    let reviewBaseVersion = null;
    if (automatic && nativeRealtime) {
      const previous = this.maintenanceTask;
      if (previous?.status === "paused" && !previous.interrupted) {
        throw new Error("维护已暂停，请到数据页继续维护");
      }
      if (previous?.kind === "tdx-realtime-daily-maintenance" && realtimeDate
        && previous.dates?.at(-1) === realtimeDate) {
        if (previous.status === 'failed' && previous.invalidDailyResponse) {
          throw new Error('今日通达信增量源连续返回无效数据，自动重试已暂停；可手动重试或改用每日完整包。');
        }
        if (previous.source === provider && (previous.status === "failed" || (previous.interrupted && previous.status === "paused"))) {
          return this.resumeCnMaintenance(token);
        }
        if (previous.source === provider && previous.status === 'completed' && previous.writeCompleted && previous.progress?.targetBars > 0 && previous.progress.processedInstruments === previous.progress.totalInstruments && !previous.coverageWarning &&
            Date.parse(previous.createdAt) >= cnIngestionTime(timestampFromCompactDate(realtimeDate)) &&
            (!previous.resultVersion || previous.resultVersion === manifest.datasetVersion)) {
          if (!review || previous.scheduledReview) {
            previous.recheck = false;
            return previous;
          }
          // Only shorten a second pass over a fully published, versioned day.
          reviewBaseVersion = previous.resultVersion ?? null;
        }
        recheck = previous.status === "completed" && previous.progress?.targetBars === 0;
      }
    }
    const dates = nativeRealtime
      ? realtimeDate ? [realtimeDate] : []
      : mode === "incremental" && tushareMaintenance
        ? closedCnDatesAfter(this.tushareThrough(manifest) ?? this.effectiveLastTimestamp(manifest), this.nowProvider, "compact")
        : historicalWindow.dates;
    const maintenanceAssets = normalizeCnAssets(manifest.assets);
    const selectedInstruments = filterCnInstruments(manifest.instruments, maintenanceAssets);
    const totalInstruments = nativeRealtime ? selectedInstruments.length : 0;
    this.maintenanceTask = {
      id: `${tushareMaintenance ? "tushare" : nativeRealtime ? "tdx_realtime" : "tdx_gap_repair"}_${randomUUID()}`,
      kind: tushareMaintenance
        ? "tushare-cn-daily-maintenance"
        : nativeRealtime ? "tdx-realtime-daily-maintenance" : "tdx-native-gap-repair",
      source: provider,
      mode,
      status: "queued",
      deferred: false,
      recheck,
      automatic,
      scheduledReview: review,
      reviewBaseVersion,
      writeCompleted: false,
      message: dates.length
        ? tushareMaintenance
          ? mode === "incremental" ? "准备从本地最新日线继续更新至最近一个已收盘交易日。" : `准备使用 Tushare daily 回查最近 ${days} 个自然日并修复缺口。`
          : nativeRealtime
            ? supportsHistoricalBars
              ? `准备续传至最近一个已收盘交易日，并核对近 ${days} 天的缺失日线。`
              : "准备在收盘后拉取通达信最新交易日日线快照。"
            : `准备回查最近 ${days} 个自然日并修复缺口。`
        : nativeRealtime ? "当前尚未收市或今天不是交易日，暂不写入实时日线。" : tushareMaintenance ? "本地日线已更新至最近一个已收盘交易日。" : "正在从本地通达信日线文件核对缺口。",
      error: null,
      repairDays: days,
      assets: maintenanceAssets,
      dates,
      nextDateIndex: 0,
      progress: {
        processedDates: 0,
        totalDates: dates.length,
        receivedRows: 0,
        acceptedRows: 0,
        insertedBars: 0,
        correctedBars: 0,
        unchangedBars: 0,
        ignoredRows: 0,
        invalidRows: 0,
        missingRows: 0,
        processedInstruments: 0,
        totalInstruments,
        ...(nativeRealtime && supportsHistoricalBars ? { targetBars: 0, reviewConflicts: 0 } : {}),
        skippedInstruments: 0,
      },
      nextInstrumentIndex: 0,
      createdAt: now(),
      updatedAt: now(),
    };
    await this.persistMaintenanceTask();
    await this.maintainCorporateActions();
    if (!dates.length) {
      if (nativeRealtime) {
        this.maintenanceTask.purgedRows = this.purgeCurrentDayRealtimeOverlay();
        if (this.maintenanceTask.purgedRows) {
          await this.reconcileManifestAfterRealtimePurge(manifest, currentCnDateTimestamp(this.nowProvider));
        }
        this.maintenanceTask.deferred = true;
        this.maintenanceTask.message = "当前尚未收市或今天不是交易日，暂不写入实时日线。";
      }
      this.maintenanceTask.status = "completed";
      await this.persistMaintenanceTask();
      return this.maintenanceTask;
    }
    queueMicrotask(() => {
      this.maintenanceRunPromise = nativeRealtime ? this.runTdxDailyMaintenance()
        : tushareMaintenance ? this.runCnMaintenance(token)
          : this.runTdxGapRepair();
    });
    return this.maintenanceTask;
  }

  async startPackageMaintenance(manifest, automatic) {
    if (this.catalogTask?.status === "running") throw new Error("请等待中文名称更新完成");
    const previous = this.maintenanceTask;
    if (automatic && previous?.status === "paused" && !previous.interrupted) {
      throw new Error("维护已暂停，请到数据页继续维护");
    }
    const target = latestClosedCnDate(this.nowProvider, "compact");
    const deferred = automatic && !latestClosedRealtimeDate(this.nowProvider);
    const plan = safePlan({
      ...manifest,
      cnIncrementalSource: "tdx-package",
      keepRawPackage: manifest.keepRawPackage ?? this.task?.plan?.keepRawPackage,
    });
    this.maintenanceTask = {
      id: `tdx_package_${randomUUID()}`,
      kind: PACKAGE_TASK,
      automatic,
      source: plan.incrementalSource,
      plan,
      assets: plan.assets,
      mode: "incremental",
      dates: [target],
      deferred,
      recheck: automatic && previous?.kind === PACKAGE_TASK && !previous.deferred
        && previous.status === "completed" && previous.dates?.[0] === target && previous.progress.targetBars === 0,
      status: deferred ? "completed" : "queued",
      stage: "waiting",
      message: deferred ? "收盘后再下载通达信官方完整日线包。" : "准备重新下载通达信官方完整日线包。",
      error: null,
      writeCompleted: false,
      nextDateIndex: 0,
      progress: {
        processedDates: 0, totalDates: 1, targetBars: 0,
        downloadedBytes: 0, totalBytes: 0, processedFiles: 0, totalFiles: 0, indexedInstruments: 0,
      },
      createdAt: now(),
    };
    await this.persistMaintenanceTask();
    if (!deferred) this.maintenanceRunPromise = this.runPackageMaintenance();
    return this.maintenanceTask;
  }

  async runPackageMaintenance() {
    const task = this.maintenanceTask;
    if (task.status !== "queued" || this.maintenanceRunning) return;
    this.maintenanceRunning = true;
    task.status = "running";
    this.maintenanceAbortController = new AbortController();
    try {
      if (task.automatic && this.sourceUrl === DEFAULT_SOURCE_URL) {
        const published = await packagePublication(this.fetcher,this.maintenanceAbortController.signal);
        const latest = this.effectiveLastTimestamp(await this.getManifest());
        if (timestampFromCompactDate(published) <= latest) {
          task.status = task.stage = 'completed';
          task.message = `官网最新完整包为 ${displayDate(published)}，未发现新版，未下载。`;
          task.nextDateIndex = task.progress.processedDates = 1;
          return;
        }
      }
      const manifest = await this.importPackage(task, this.maintenanceAbortController.signal);
      task.writeCompleted = true;
      task.nextDateIndex = task.progress.processedDates = 1;
      task.status = task.stage = "completed";
      task.message = task.progress.targetBars
        ? `完整包已更新至 ${displayDate(task.dates[0])}，共 ${manifest.instruments.length.toLocaleString()} 个品种。`
        : `完整包已导入，暂未包含 ${displayDate(task.dates[0])} 的日线。`;
      await this.maintainCorporateActions().catch(() => { task.message += "权息更新未启动，请单独重试。"; });
    } catch (error) {
      if (task.status === "paused") {
        task.message = "完整包更新已暂停，继续时将重新下载。";
      } else {
        task.status = "failed";
        task.error = error instanceof Error ? error.message : String(error);
        task.message = "完整包更新失败，已保留原有行情。";
      }
    } finally {
      this.maintenanceAbortController = null;
      this.maintenanceRunning = false;
      await this.persistMaintenanceTask();
    }
    // Keep metadata independent of package publication: a name lookup failure
    // must never turn a successful daily import into a failed price update.
    if (task.writeCompleted && this.autoRefreshCatalog && this.maintenanceTask === task) {
      await this.startCatalogRefresh().catch(error => console.warn('中文名称更新未启动', error.message));
    }
  }

  async pauseCnMaintenance() {
    if (this.maintenanceTask?.stage === "publishing") return this.maintenanceTask;
    if (!this.maintenanceTask || !["queued", "running"].includes(this.maintenanceTask.status)) {
      return this.maintenanceTask;
    }
    this.maintenanceTask.status = "paused";
    this.maintenanceTask.message = this.maintenanceTask.kind === PACKAGE_TASK
      ? "完整包更新已暂停，继续时将重新下载。"
      : "维护任务已暂停；已写入的日期和进度会保留。";
    this.maintenanceAbortController?.abort();
    await this.persistMaintenanceTask();
    return this.maintenanceTask;
  }

  async resumeCnMaintenance(token) {
    if (this.catalogRunning || this.catalogTask?.status === 'running') throw new Error('请等待中文名称更新完成');
    if (this.maintenanceRunning && this.maintenanceTask?.status === "paused") {
      await this.maintenanceRunPromise;
    }
    if (!this.maintenanceTask || !["paused", "failed"].includes(this.maintenanceTask.status)) {
      return this.maintenanceTask;
    }
    if (this.maintenanceTask.kind === PACKAGE_TASK) {
      if (this.running || this.task?.status === "queued" || this.catalogTask?.status === "running") {
        throw new Error("请等待初始化和中文名称更新完成");
      }
      this.maintenanceTask.status = "queued";
      this.maintenanceTask.error = null;
      this.maintenanceTask.interrupted = false;
      this.maintenanceTask.automatic = false;
      this.maintenanceTask.dates = [latestClosedCnDate(this.nowProvider, "compact")];
      this.maintenanceRunPromise = this.runPackageMaintenance();
      return this.maintenanceTask;
    }
    const nativeRealtime = this.maintenanceTask.kind === "tdx-realtime-daily-maintenance";
    const nativeGapRepair = this.maintenanceTask.kind === "tdx-native-gap-repair";
    const tushareMaintenance = this.maintenanceTask.kind === "tushare-cn-daily-maintenance"
      || this.maintenanceTask.source === "tushare";
    if (tushareMaintenance && !String(token ?? "").trim()) {
      throw new Error("继续 Tushare 维护前，请先完成 Tushare 服务密钥配置");
    }
    if (!nativeRealtime && !nativeGapRepair && !tushareMaintenance && !token) {
      throw new Error("继续缺口修复前，请先完成日线数据源配置");
    }
    this.maintenanceTask.status = "queued";
    this.maintenanceTask.interrupted = false;
    this.maintenanceTask.error = null;
    this.maintenanceTask.message = "维护任务已恢复。";
    await this.persistMaintenanceTask();
    await this.maintainCorporateActions();
    queueMicrotask(() => {
      this.maintenanceRunPromise = nativeRealtime ? this.runTdxDailyMaintenance()
        : nativeGapRepair ? this.runTdxGapRepair()
          : this.runCnMaintenance(token);
    });
    return this.maintenanceTask;
  }

  tushareThrough(manifest) {
    return commonThrough(filterCnInstruments(manifest.instruments, manifest.assets));
  }

  effectiveLastTimestamp(manifest) {
    let value = manifest.instruments.reduce(
      (maximum, instrument) => Math.max(maximum, Number(instrument.lastTimestamp) || 0),
      0,
    );
    const overlaySources = overlaySourcesForManifest(manifest);
    const row = this.ensureOverlayDb().prepare(
      `SELECT MAX(timestamp) AS value FROM daily_overlay WHERE source IN (${overlaySources.map(() => "?").join(", ")})`,
    ).get(...overlaySources);
    value = Math.max(value, Number(row?.value) || 0);
    return value;
  }

  async readRecentBaseCandles(instrument, startTimestamp) {
    const target = path.resolve(this.root, instrument.relativePath);
    if (!target.startsWith(this.root) || !(await exists(target))) return new Map();
    const fileStat = await stat(target);
    const spanDays = Math.max(1, Math.ceil((Date.now() - startTimestamp) / DAY_MS));
    const recordCount = Math.min(
      Math.trunc(fileStat.size / TDX_DAY_RECORD_SIZE),
      Math.ceil(spanDays * 5 / 7) + 24,
    );
    const byteLength = recordCount * TDX_DAY_RECORD_SIZE;
    const buffer = Buffer.allocUnsafe(byteLength);
    const handle = await open(target, "r");
    try {
      await handle.read(buffer, 0, byteLength, Math.max(0, fileStat.size - byteLength));
    } finally {
      await handle.close();
    }
    return new Map(
      parseTdxDayBuffer(buffer, { startTimestamp, instrumentId: instrument.id }).map((candle) => [candle.timestamp, candle]),
    );
  }

  async fetchTushareTradeDate(token, api, params, signal = this.maintenanceAbortController.signal) {
    const response = await this.fetcher(this.tushareUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_name: api,
        token,
        params,
        fields: api === 'trade_cal' ? 'cal_date,is_open' : 'ts_code,trade_date,open,high,low,close,vol,amount',
      }),
      signal: AbortSignal.any([
        signal,
        AbortSignal.timeout(25_000),
      ]),
    });
    if (!response.ok) throw new Error(`Tushare 请求失败（HTTP ${response.status}）`);
    const payload = await response.json();
    if (payload.code !== 0) throw new Error(String(payload.msg || '请检查 Token、积分和调用频次').replaceAll(token, '***'));
    const { items, fields } = payload.data ?? {};
    if (!Array.isArray(items) || !Array.isArray(fields)) throw new Error('返回格式不完整');
    if (api === 'trade_cal') {
      const calendar = new Map();
      for (const row of items) {
        const flag = String(row[fields.indexOf('is_open')]);
        if (['0','1'].includes(flag)) calendar.set(row[fields.indexOf('cal_date')], flag === '1');
      }
      return calendar;
    }
    if (api === 'fund_daily' && items.length >= 5000) throw new Error('ETF 返回达到 5000 行上限，已阻止截断写入');
    return normalizeTushareDailyRows(payload);
  }

  async runTdxDailyMaintenance() {
    if (typeof this.dailyQuotesClient?.fetchDailyBars === "function") {
      return this.runTdxHistoricalDailyMaintenance();
    }
    // Keep injected/older quote clients usable while the native client is
    // upgraded.  The production client always takes the historical-bars path.
    return this.runTdxRealtimeDailyMaintenance();
  }

  async fetchMaintenanceDailyBars(instrumentId, options) {
    const task = this.maintenanceTask;
    const signal = this.maintenanceAbortController?.signal;
    const message = task.message;
    const rows = await this.dailyQuotesClient.fetchDailyBars(instrumentId, {
      ...options,
      signal,
      onRetry: async ({ delayMs, attempt, maxAttempts }) => {
        signal?.throwIfAborted();
        task.message = `行情连接中断，${Math.ceil(delayMs / 1000)} 秒后自动重试 ${instrumentId}（${attempt} / ${maxAttempts}）；已完成进度保留。`;
        await this.persistMaintenanceTask();
      },
    });
    signal?.throwIfAborted();
    if (task.message !== message) {
      task.message = message;
      await this.persistMaintenanceTask();
    }
    return rows;
  }

  async persistTdxMaintenanceManifest(manifest, source) {
    manifest.baseDatasetVersion ??= manifest.datasetVersion;
    manifest.datasetVersion = `${manifest.baseDatasetVersion}-${source === TDX_GAP_REPAIR_SOURCE ? "tdx-gap" : "tdx"}-${Date.now()}`;
    manifest.updatedAt = now();
    manifest.maintenanceSource = source;
    await writeJsonAtomic(this.manifestFile, manifest);
    this.manifestCache = manifest;
  }

  async reconcileMaintenanceCoverage(manifest, instruments) {
    const db = this.ensureOverlayDb();
    const unpublishedIds = pendingCoverage(db, TDX_OVERLAY_SOURCES, manifest.updatedAt);
    const history = db.prepare(`SELECT timestamp FROM daily_overlay WHERE instrument_id = ? AND source IN (?, ?)`);
    let changed = false;
    const saved = this.maintenanceTask.publishedCursor;
    const published = saved?.version === manifest.datasetVersion ? saved.index : 0;
    for (let index = 0; index < instruments.length; index += 1) {
      const instrument = instruments[index];
      const unpublished = unpublishedIds.has(instrument.id);
      if (!unpublished && (index < published || index >= Number(this.maintenanceTask.nextInstrumentIndex ?? 0))) continue;
      // Only interrupted work needs this full local reconciliation. The merged
      // timestamps recover both appended bars and gaps inside the base file.
      const target = path.resolve(this.root, instrument.relativePath);
      const timestamps = new Set(target.startsWith(this.root) && await exists(target)
        ? parseTdxDayBuffer(await readFile(target), { instrumentId: instrument.id }).map(bar => bar.timestamp)
        : []);
      for (const row of history.iterate(instrument.id, ...TDX_OVERLAY_SOURCES)) timestamps.add(Number(row.timestamp));
      if (!timestamps.size) continue;
      const sorted = [...timestamps].sort((left, right) => left - right);
      if (instrument.barCount !== sorted.length || instrument.firstTimestamp !== sorted[0]
        || instrument.lastTimestamp !== sorted.at(-1)) {
        instrument.barCount = sorted.length;
        instrument.firstTimestamp = sorted[0];
        instrument.lastTimestamp = sorted.at(-1);
        changed = true;
      }
      // Millisecond ties between the last SQLite write and manifest publication
      // still require a coverage check. A completed version-matched review base
      // already includes that commit; do not invalidate it solely on a clock tie.
      const publishedTie = this.maintenanceTask.reviewBaseVersion &&
        this.maintenanceTask.reviewBaseVersion === manifest.datasetVersion &&
        unpublishedIds.get(instrument.id) === manifest.updatedAt;
      changed ||= unpublished && !publishedTie;
    }
    return changed;
  }

  async runTdxHistoricalDailyMaintenance() {
    if (
      this.maintenanceRunning
      || !this.maintenanceTask
      || this.maintenanceTask.kind !== "tdx-realtime-daily-maintenance"
      || !["queued", "running"].includes(this.maintenanceTask.status)
    ) return;
    this.maintenanceRunning = true;
    this.maintenanceTask.status = "running";
    this.maintenanceTask.error = null;
    this.maintenanceAbortController = new AbortController();
    let manifest;
    let changed = false;
    try {
      manifest = await this.getManifest();
      const instruments = filterCnInstruments(
        manifest?.instruments,
        this.maintenanceTask.assets ?? manifest?.assets,
      );
      const targetTimestamp = timestampFromCompactDate(this.maintenanceTask.dates?.at(-1));
      if (!Number.isFinite(targetTimestamp)) throw new Error("当前没有可用的完整交易日");
      const cursor = Number(this.maintenanceTask.nextInstrumentIndex) || 0;
      const overlayDb = this.ensureOverlayDb();
      const staleOverlays = overlayDb.prepare(`
        DELETE FROM daily_overlay
        WHERE timestamp > ? AND source IN (?, ?)
      `).run(targetTimestamp, ...TDX_OVERLAY_SOURCES);
      const purgedRows = Number(staleOverlays.changes ?? staleOverlays.meta?.changes ?? 0);
      if (purgedRows) {
        this.maintenanceTask.purgedRows = Number(this.maintenanceTask.purgedRows ?? 0) + purgedRows;
        changed = true;
      }
      changed = await this.reconcileMaintenanceCoverage(manifest, instruments) || changed;
      await this.migrateRealtimeVolumeUnits(manifest);
      const tailReview = this.maintenanceTask.scheduledReview && !!this.maintenanceTask.reviewBaseVersion &&
        this.maintenanceTask.reviewBaseVersion === manifest.datasetVersion && !changed;
      const readWindow = prepareOverlayWindow(overlayDb, TDX_OVERLAY_SOURCES);
      const latestOverlay = overlayDb.prepare(`SELECT timestamp FROM daily_overlay
        WHERE instrument_id = ? AND timestamp <= ? AND source IN (?, ?)
        ORDER BY timestamp DESC LIMIT 1`);
      const upsert = overlayDb.prepare(`
        INSERT INTO daily_overlay (
          instrument_id, timestamp, open, high, low, close, volume, turnover,
          source, imported_at, is_new, volume_unit
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shares')
        ON CONFLICT(instrument_id, timestamp) DO UPDATE SET
          open = excluded.open,
          high = excluded.high,
          low = excluded.low,
          close = excluded.close,
          volume = excluded.volume,
          turnover = excluded.turnover,
          source = excluded.source,
          imported_at = excluded.imported_at,
          is_new = excluded.is_new,
          volume_unit = excluded.volume_unit
      `);
      if (this.dailyLaneFactory && instruments.length - cursor >= 16) {
        const lanes = Array.from({length:this.dailyLaneCount}, (_,lane)=>this.dailyLaneFactory(lane));
        this.dailyPrefetch = prefetchDailyPages(instruments,cursor,lanes,this.maintenanceAbortController.signal,this.dailyLaneFactory,tailReview);
      }
      for (let index = cursor; index < instruments.length; index += 1) {
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const instrument = instruments[index];
        const overlayTimestamp = latestOverlay.get(instrument.id, targetTimestamp, ...TDX_OVERLAY_SOURCES)?.timestamp ?? 0;
        let lastKnownTimestamp = Math.max(Number(instrument.lastTimestamp) || 0, overlayTimestamp);
        let base = null;
        if (lastKnownTimestamp > targetTimestamp) {
          base = await this.readRecentBaseCandles(instrument, targetTimestamp - 14 * DAY_MS);
          const baseTimestamp = [...base.keys()].filter(timestamp => timestamp <= targetTimestamp).at(-1) ?? 0;
          const correctedTimestamp = Math.max(overlayTimestamp, baseTimestamp);
          if (correctedTimestamp !== Number(instrument.lastTimestamp) || correctedTimestamp < lastKnownTimestamp) {
            instrument.lastTimestamp = correctedTimestamp;
            changed = true;
          }
          lastKnownTimestamp = correctedTimestamp;
        }
        const recentDays = Math.min(120, Math.max(7, Math.trunc(Number(this.maintenanceTask.repairDays) || 30)));
        const recentStartTimestamp = Math.max(
          Date.UTC(1990, 0, 1),
          targetTimestamp - (recentDays - 1) * DAY_MS,
        );
        const scanStartTimestamp = tailReview ? targetTimestamp : Math.min(
          Math.max(Date.UTC(1990, 0, 1), lastKnownTimestamp + DAY_MS),
          recentStartTimestamp,
        );
        this.maintenanceTask.message = `正在核对 ${instrument.id} 的完整日线并补齐缺失日期（${index + 1} / ${instruments.length}）。`;
        if (!index) await this.persistMaintenanceTask();
        const rows = [];
        let pageStart = 0;
        let previousOldestTimestamp = Number.POSITIVE_INFINITY;
        let reachedScanStart = false;
        for (let pageIndex = 0; pageIndex < 128; pageIndex += 1) {
          const pageCount = pageStart ? 800 : dailyFirstPageSize(instrument, tailReview);
          const page = !pageStart && this.dailyPrefetch ? await this.dailyPrefetch.take(index) : await this.fetchMaintenanceDailyBars(instrument.id, {
            assetType: instrument.assetType,
            count: pageCount,
            ...(pageStart ? { start: pageStart } : {}),
          });
          rows.push(...page);
          this.maintenanceTask.progress.receivedRows += page.length;
          if (page.length < pageCount || page.some((row) => Number(row?.timestamp) < scanStartTimestamp || (tailReview && row.timestamp === targetTimestamp))) {
            reachedScanStart = true;
            break;
          }
          const oldestTimestamp = Math.min(...page.map(row => Number(row?.timestamp)));
          if (!Number.isFinite(oldestTimestamp) || oldestTimestamp >= previousOldestTimestamp) {
            throw new Error(`通达信历史日线分页未推进：${instrument.id}，请稍后重试`);
          }
          previousOldestTimestamp = oldestTimestamp;
          pageStart += page.length;
        }
        if (!reachedScanStart) throw new Error(`通达信历史日线分页超过安全范围：${instrument.id}，请稍后重试`);
        const existingOverlay = readWindow(instrument.id, scanStartTimestamp, targetTimestamp);
        const needBase = !tailReview || (rows.some(row=>row.timestamp === targetTimestamp) &&
          !existingOverlay.has(targetTimestamp));
        base = rows.length && needBase
          ? await this.readRecentBaseCandles(instrument, scanStartTimestamp)
          : new Map();
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const coverageBeforeWrite = { barCount: instrument.barCount, firstTimestamp: instrument.firstTimestamp, lastTimestamp: instrument.lastTimestamp };
        const progressBeforeWrite = { ...this.maintenanceTask.progress };
        const changedBeforeWrite = changed;
        let targetSeen = false;
        let conflict;
        overlayDb.exec("BEGIN IMMEDIATE");
        try {
          for (const row of rows) {
            const timestamp = Number(row?.timestamp);
            if (!Number.isFinite(timestamp) || timestamp < scanStartTimestamp || timestamp > targetTimestamp) continue;
            const normalized = normalizeTdxDailyQuote(instrument.id, {
              active: true,
              open: row.open,
              high: row.high,
              low: row.low,
              price: row.close,
              volume: row.volume,
              turnover: row.turnover,
            }, timestamp, instrument.assetType);
            if (!normalized) {
              this.maintenanceTask.progress.invalidRows += 1;
              continue;
            }
            this.maintenanceTask.progress.acceptedRows += 1;
            if (timestamp === targetTimestamp) {
              if (targetSeen) throw new Error(`${instrument.id} 通达信目标日日线重复，已停止写入`);
              targetSeen = true;
              if (this.maintenanceTask.progress.targetBars != null) this.maintenanceTask.progress.targetBars++;
            }
            const overlay = existingOverlay.get(timestamp);
            const current = overlay ?? base.get(timestamp);
            // Online quantities can be rounded to whole lots. Do not replace
            // precise official package data during routine incremental checks.
            if (overlay && (this.maintenanceTask.automatic || this.maintenanceTask.scheduledReview || timestamp < targetTimestamp)) {
              const decision = reviewDailyChange(overlay, normalized, instrument.assetType);
              if (decision !== 'increase') {
                if (decision !== 'same' && timestamp === targetTimestamp) {
                  conflict = decision;
                }
                this.maintenanceTask.progress.unchangedBars++;
                continue;
              }
            }
            if ((!overlay && current) || sameCandle(current, normalized)) {
              this.maintenanceTask.progress.unchangedBars += 1;
              if (!overlay && timestamp > Number(instrument.lastTimestamp ?? 0)) {
                instrument.lastTimestamp = timestamp;
                instrument.barCount = Number(instrument.barCount ?? 0) + 1;
                changed = true;
              }
              continue;
            }
            const isNew = overlay ? Number(overlay.is_new ?? 0) : current ? 0 : 1;
            if (current) this.maintenanceTask.progress.correctedBars += 1;
            else this.maintenanceTask.progress.insertedBars += 1;
            upsert.run(
              instrument.id,
              timestamp,
              normalized.open,
              normalized.high,
              normalized.low,
              normalized.close,
              normalized.volume,
              normalized.turnover,
              TDX_REALTIME_SOURCE,
              now(),
              isNew,
            );
            existingOverlay.set(timestamp, { ...normalized, is_new: isNew });
            updateDailyCoverage(instrument, timestamp, !current);
            changed = true;
          }
          overlayDb.exec("COMMIT");
        } catch (error) {
          try { overlayDb.exec("ROLLBACK"); } finally {
            Object.assign(instrument, coverageBeforeWrite);
            this.maintenanceTask.progress = progressBeforeWrite;
            changed = changedBeforeWrite;
          }
          throw error;
        }
        // A stored row cannot stand in for a response during verification.
        // Publish diagnostics only after the instrument transaction commits.
        const currentTask = this.maintenanceTask;
        if (currentTask.scheduledReview && !targetSeen && coverageBeforeWrite.lastTimestamp === targetTimestamp) {
          currentTask.progress.unverifiedBars = (currentTask.progress.unverifiedBars ?? 0) + 1;
          (currentTask.unverifiedIds ??= []).push(instrument.id);
        }
        if (conflict) {
          currentTask.progress.reviewConflicts = (currentTask.progress.reviewConflicts ?? 0) + 1;
          (currentTask.reviewItems ??= {})[instrument.id] = conflict;
        }
        currentTask.nextInstrumentIndex = index + 1;
        currentTask.progress.processedInstruments = index + 1;
        currentTask.progress.processedDates = 1;
        currentTask.progress.totalDates = 1;
        if ((index + 1) % 50 === 0) await this.persistMaintenanceTask();
      }
      if (instruments.length > 0 && Number(this.maintenanceTask.progress.receivedRows ?? 0) === 0) {
        this.maintenanceTask.nextInstrumentIndex = 0;
        this.maintenanceTask.progress.processedInstruments = 0;
        throw new Error("通达信历史日线未返回任何数据");
      }
      this.maintenanceTask.nextDateIndex = this.maintenanceTask.dates.length;
      if (changed) {
        await this.persistTdxMaintenanceManifest(manifest, TDX_REALTIME_SOURCE);
      }
      this.maintenanceTask.status = "completed";
      this.maintenanceTask.writeCompleted = true;
      const task = this.maintenanceTask;
      task.resultVersion = manifest.datasetVersion;
      const groups = new Map();
      for (const instrument of instruments) {
        const key = `${instrument.assetType}.${instrument.id.slice(-2)}`;
        const group = groups.get(key) ?? { recent: 0, current: 0 };
        if (instrument.lastTimestamp >= targetTimestamp - 7 * DAY_MS) group.recent++;
        if (instrument.lastTimestamp === targetTimestamp) group.current++;
        groups.set(key,group);
      }
      task.coverageByGroup = Object.fromEntries(groups);
      const low = [...groups].filter(([,g]) => g.recent && (!g.current || (g.recent >= 20 && g.current < g.recent * 0.9)));
      if (task.progress.targetBars && low.length) {
        task.coverageWarning = `目标日覆盖不足：${low.map(([key,g])=>`${key} ${g.current}/${g.recent}`).join('、')}（近 7 天有记录的品种），请复查`;
      } else delete task.coverageWarning;
      if (task.progress.unverifiedBars) {
        task.coverageWarning = `${task.coverageWarning ?? ''} 复核未收到 ${task.progress.unverifiedBars} 个已有目标日记录的有效响应，已保留原值。`.trim();
      }
      const reviewNote = task.progress.reviewConflicts ? ` ${task.progress.reviewConflicts} 个品种量价不一致，已保留原值待核。` : '';
      task.message = `${task.scheduledReview ? '定时复核' : '每日完整日线更新'}完成：新增 ${task.progress.insertedBars.toLocaleString()} 根，校正 ${task.progress.correctedBars.toLocaleString()} 根。${reviewNote}${task.coverageWarning ?? ''}`;
      await this.persistMaintenanceTask();
    } catch (error) {
      try {
        if (changed && manifest) {
          await this.persistTdxMaintenanceManifest(manifest, TDX_REALTIME_SOURCE);
          this.maintenanceTask.publishedCursor = {version: manifest.datasetVersion, index: this.maintenanceTask.nextInstrumentIndex};
        }
      } catch (persistError) {
        error = persistError;
      }
      if (this.maintenanceTask?.status === "paused" || error?.name === "AbortError") {
        if (this.maintenanceTask) {
          this.maintenanceTask.status = "paused";
          this.maintenanceTask.message = "维护任务已暂停，继续时会从尚未完成的品种恢复。";
          await this.persistMaintenanceTask();
        }
      } else if (this.maintenanceTask) {
        this.maintenanceTask.status = "failed";
        this.maintenanceTask.error = error instanceof Error ? error.message : String(error);
        this.maintenanceTask.message = error?.code === "TDX_DAILY_BARS_UNAVAILABLE"
          ? "行情连接多次重试后仍未恢复；已完成进度保留，请检查网络后继续维护。"
          : String(this.maintenanceTask.error).includes("未返回任何数据")
          ? "通达信暂未返回历史日线，本次没有写入；请检查网络后重试。"
          : String(this.maintenanceTask.error).includes("分页")
            ? "通达信日线读取未继续前进，任务已安全停止；请检查行情连接后继续维护。"
          : "A 股完整日线更新失败；已完成的品种和写入内容均已保留。";
        this.maintenanceTask.invalidDailyResponse = error?.code === 'TDX_INVALID_DAILY_RESPONSE';
        if (this.maintenanceTask.invalidDailyResponse) this.maintenanceTask.message = this.maintenanceTask.error;
        await this.persistMaintenanceTask();
      }
    } finally {
      if (this.dailyPrefetch) await this.dailyPrefetch.stop();
      this.dailyPrefetch = null;
      this.maintenanceAbortController = null;
      this.maintenanceRunning = false;
    }
  }

  async runTdxRealtimeDailyMaintenance() {
    if (
      this.maintenanceRunning
      || !this.maintenanceTask
      || this.maintenanceTask.kind !== "tdx-realtime-daily-maintenance"
      || !["queued", "running"].includes(this.maintenanceTask.status)
    ) return;
    this.maintenanceRunning = true;
    this.maintenanceTask.status = "running";
    this.maintenanceTask.error = null;
    this.maintenanceAbortController = new AbortController();
    try {
      const manifest = await this.getManifest();
      const instruments = filterCnInstruments(
        manifest?.instruments,
        this.maintenanceTask.assets ?? manifest?.assets,
      );
      await this.migrateRealtimeVolumeUnits(manifest);
      const instrumentMap = new Map(instruments.map((instrument) => [instrument.id, instrument]));
      const lastDateIndex = Math.max(0, this.maintenanceTask.dates.length - 1);
      const requestedDateIndex = Math.trunc(Number(this.maintenanceTask.nextDateIndex) || 0);
      const tradeDate = this.maintenanceTask.dates[Math.min(Math.max(0, requestedDateIndex), lastDateIndex)];
      const timestamp = timestampFromCompactDate(tradeDate);
      const overlayDb = this.ensureOverlayDb();
      if (this.maintenanceTask.nextInstrumentIndex === 0) {
        const purged = overlayDb.prepare(`
          DELETE FROM daily_overlay
          WHERE timestamp = ? AND source = ?
        `).run(timestamp, TDX_REALTIME_SOURCE);
        this.maintenanceTask.purgedRows = Number(purged.changes ?? purged.meta?.changes ?? 0);
      }
      const existingRows = Number.isFinite(timestamp)
        ? overlayDb.prepare(`
          SELECT instrument_id, timestamp, open, high, low, close, volume, turnover, is_new, source, volume_unit
          FROM daily_overlay WHERE timestamp = ? AND source IN (?, ?)
        `).all(timestamp, ...TDX_OVERLAY_SOURCES)
        : [];
      const existingOverlay = new Map(
        existingRows.map((row) => [`${row.instrument_id}:${row.timestamp}`, row]),
      );
      const upsert = overlayDb.prepare(`
        INSERT INTO daily_overlay (
        instrument_id, timestamp, open, high, low, close, volume, turnover, source, imported_at, is_new, volume_unit
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shares')
      ON CONFLICT(instrument_id, timestamp) DO UPDATE SET
        open = excluded.open,
        high = excluded.high,
        low = excluded.low,
        close = excluded.close,
        volume = excluded.volume,
        turnover = excluded.turnover,
        source = excluded.source,
        imported_at = excluded.imported_at,
        is_new = excluded.is_new,
        volume_unit = excluded.volume_unit
    `);
      const batchSize = 80;
      while (this.maintenanceTask.nextInstrumentIndex < instruments.length) {
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const startIndex = this.maintenanceTask.nextInstrumentIndex;
        const batch = instruments.slice(startIndex, startIndex + batchSize);
        this.maintenanceTask.message = `正在读取通达信实时日线 ${startIndex.toLocaleString()} / ${instruments.length.toLocaleString()} 个品种。`;
        await this.persistMaintenanceTask();
        const quotes = await this.dailyQuotesClient.fetchDailyQuotes(batch.map((instrument) => instrument.id));
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        this.maintenanceTask.progress.receivedRows += quotes.length;
        const returned = new Set(quotes.map((quote) => String(quote.instrumentId ?? "").toUpperCase()));
        this.maintenanceTask.progress.skippedInstruments += Math.max(0, batch.length - returned.size);
        const hasSessionActivity = quotes.some((quote) => (
          quote?.active !== false && (
            Number(quote.volume) > 0
            || Math.abs(Number(quote.price) - Number(quote.lastClose)) > 0.000001
          )
        ));
        if (!hasSessionActivity) {
          this.maintenanceTask.progress.skippedInstruments += returned.size;
          this.maintenanceTask.nextInstrumentIndex += batch.length;
          this.maintenanceTask.progress.processedInstruments = this.maintenanceTask.nextInstrumentIndex;
          this.maintenanceTask.progress.processedDates = 1;
          this.maintenanceTask.progress.totalDates = 1;
          this.maintenanceTask.message = `已检查 ${this.maintenanceTask.nextInstrumentIndex.toLocaleString()} / ${instruments.length.toLocaleString()} 个品种，当前没有当日成交，暂不写入日线。`;
          await this.persistMaintenanceTask();
          continue;
        }
        let changed = false;
        overlayDb.exec("BEGIN IMMEDIATE");
        try {
          for (const quote of quotes) {
            const instrumentId = String(quote.instrumentId ?? "").toUpperCase();
            const instrument = instrumentMap.get(instrumentId);
            if (!instrument) {
              this.maintenanceTask.progress.ignoredRows += 1;
              continue;
            }
            const row = normalizeTdxDailyQuote(instrumentId, quote, timestamp, instrument.assetType);
            if (!row) {
              this.maintenanceTask.progress.invalidRows += 1;
              continue;
            }
            this.maintenanceTask.progress.acceptedRows += 1;
            const key = `${row.instrumentId}:${row.timestamp}`;
            const overlay = existingOverlay.get(key);
            const hasBaseBar = Number(instrument.lastTimestamp) === row.timestamp;
            if (overlay && sameCandle(overlay, row)) {
              this.maintenanceTask.progress.unchangedBars += 1;
              continue;
            }
            const isNew = overlay ? Number(overlay.is_new ?? 0) : hasBaseBar ? 0 : 1;
            if (overlay || hasBaseBar) this.maintenanceTask.progress.correctedBars += 1;
            else this.maintenanceTask.progress.insertedBars += 1;
            upsert.run(
              row.instrumentId,
              row.timestamp,
              row.open,
              row.high,
              row.low,
              row.close,
              row.volume,
              row.turnover,
              TDX_REALTIME_SOURCE,
              now(),
              isNew,
            );
            existingOverlay.set(key, { ...row, instrument_id: row.instrumentId, is_new: isNew });
            if (isNew) {
              instrument.barCount = Number(instrument.barCount ?? 0) + 1;
              instrument.firstTimestamp = Number.isFinite(Number(instrument.firstTimestamp))
                ? Math.min(Number(instrument.firstTimestamp), row.timestamp)
                : row.timestamp;
              instrument.lastTimestamp = Math.max(Number(instrument.lastTimestamp) || 0, row.timestamp);
            }
            changed = true;
          }
          overlayDb.exec("COMMIT");
        } catch (error) {
          overlayDb.exec("ROLLBACK");
          throw error;
        }
        this.maintenanceTask.nextInstrumentIndex += batch.length;
        this.maintenanceTask.progress.processedInstruments = this.maintenanceTask.nextInstrumentIndex;
        this.maintenanceTask.progress.processedDates = 1;
        this.maintenanceTask.progress.totalDates = 1;
        if (changed) {
          manifest.baseDatasetVersion ??= manifest.datasetVersion;
          manifest.datasetVersion = `${manifest.baseDatasetVersion}-tdx-${Date.now()}`;
          manifest.updatedAt = now();
          manifest.maintenanceSource = "tdx-realtime-daily";
          await writeJsonAtomic(this.manifestFile, manifest);
          this.manifestCache = manifest;
        }
        this.maintenanceTask.message = `已读取通达信实时日线 ${this.maintenanceTask.nextInstrumentIndex.toLocaleString()} / ${instruments.length.toLocaleString()} 个品种。`;
        await this.persistMaintenanceTask();
      }
      if (manifest.maintenanceSource !== "tdx-realtime-daily") {
        manifest.maintenanceSource = "tdx-realtime-daily";
        manifest.updatedAt = now();
        await writeJsonAtomic(this.manifestFile, manifest);
        this.manifestCache = manifest;
      }
      this.maintenanceTask.nextDateIndex = this.maintenanceTask.dates.length;
      this.maintenanceTask.status = "completed";
      this.maintenanceTask.writeCompleted = true;
      this.maintenanceTask.message = `每日实时日线更新完成：新增 ${this.maintenanceTask.progress.insertedBars.toLocaleString()} 根，校正 ${this.maintenanceTask.progress.correctedBars.toLocaleString()} 根。`;
      await this.persistMaintenanceTask();
    } catch (error) {
      if (this.maintenanceTask?.status === "paused" || error?.name === "AbortError") {
        if (this.maintenanceTask) {
          this.maintenanceTask.status = "paused";
          this.maintenanceTask.message = "维护任务已暂停，继续时会从尚未完成的品种恢复。";
          await this.persistMaintenanceTask();
        }
      } else if (this.maintenanceTask) {
        this.maintenanceTask.status = "failed";
        this.maintenanceTask.error = error instanceof Error ? error.message : String(error);
        this.maintenanceTask.message = String(this.maintenanceTask.error).includes("行情节点未返回实时数据")
          ? "通达信暂未返回可用的实时日线，本次没有写入当日 K 线；请稍后重试。"
          : "A 股实时日线更新失败；已完成的品种和写入内容均已保留。";
        await this.persistMaintenanceTask();
      }
    } finally {
      this.maintenanceAbortController = null;
      this.maintenanceRunning = false;
    }
  }

  async runTdxGapRepair() {
    if (typeof this.dailyQuotesClient?.fetchDailyBars === "function") {
      return this.runTdxHistoricalGapRepair();
    }
    // Keep injected/older quote clients usable while the native client is
    // upgraded.  The production client always takes the remote history path.
    return this.runTdxLocalGapRepair();
  }

  async runTdxHistoricalGapRepair() {
    if (
      this.maintenanceRunning
      || !this.maintenanceTask
      || this.maintenanceTask.kind !== "tdx-native-gap-repair"
      || !["queued", "running"].includes(this.maintenanceTask.status)
    ) return;
    this.maintenanceRunning = true;
    this.maintenanceTask.status = "running";
    this.maintenanceTask.error = null;
    this.maintenanceAbortController = new AbortController();
    let manifest;
    let changed = false;
    try {
      manifest = await this.getManifest();
      const instruments = filterCnInstruments(
        manifest?.instruments,
        this.maintenanceTask.assets ?? manifest?.assets,
      );
      const dates = this.maintenanceTask.dates ?? [];
      const startTimestamp = timestampFromCompactDate(dates[0]);
      const endTimestamp = timestampFromCompactDate(dates.at(-1));
      if (!Number.isFinite(startTimestamp) || !Number.isFinite(endTimestamp)) {
        throw new Error("缺口修复没有有效的历史日期范围");
      }
      const overlayDb = this.ensureOverlayDb();
      const staleOverlays = overlayDb.prepare(`
        DELETE FROM daily_overlay
        WHERE timestamp > ? AND source IN (?, ?)
      `).run(endTimestamp, ...TDX_OVERLAY_SOURCES);
      const purgedRows = Number(staleOverlays.changes ?? staleOverlays.meta?.changes ?? 0);
      if (purgedRows) {
        this.maintenanceTask.purgedRows = Number(this.maintenanceTask.purgedRows ?? 0) + purgedRows;
        changed = true;
      }
      changed = await this.reconcileMaintenanceCoverage(manifest, instruments) || changed;
      await this.migrateRealtimeVolumeUnits(manifest);
      const readWindow = prepareOverlayWindow(overlayDb, TDX_OVERLAY_SOURCES);
      const upsert = overlayDb.prepare(`
        INSERT INTO daily_overlay (
          instrument_id, timestamp, open, high, low, close, volume, turnover,
          source, imported_at, is_new, volume_unit
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shares')
        ON CONFLICT(instrument_id, timestamp) DO UPDATE SET
          open = excluded.open,
          high = excluded.high,
          low = excluded.low,
          close = excluded.close,
          volume = excluded.volume,
          turnover = excluded.turnover,
          source = excluded.source,
          imported_at = excluded.imported_at,
          is_new = excluded.is_new,
          volume_unit = excluded.volume_unit
      `);

      for (let index = Number(this.maintenanceTask.nextInstrumentIndex) || 0; index < instruments.length; index += 1) {
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const instrument = instruments[index];
        this.maintenanceTask.message = `正在从通达信历史日线核对 ${instrument.id}（${index + 1} / ${instruments.length}）。`;
        await this.persistMaintenanceTask();

        const rows = [];
        let pageStart = 0;
        for (let pageIndex = 0; pageIndex < 128; pageIndex += 1) {
          if (this.maintenanceTask.status !== "running") {
            const error = new Error("维护任务已暂停");
            error.name = "AbortError";
            throw error;
          }
          const page = await this.fetchMaintenanceDailyBars(instrument.id, {
            assetType: instrument.assetType,
            count: 800,
            ...(pageStart ? { start: pageStart } : {}),
          });
          const safePage = Array.isArray(page) ? page : [];
          rows.push(...safePage);
          this.maintenanceTask.progress.receivedRows += safePage.length;
          if (
            safePage.length < 800
            || safePage.some((row) => Number(row?.timestamp) <= startTimestamp)
          ) break;
          pageStart += safePage.length;
        }

        const base = await this.readRecentBaseCandles(instrument, startTimestamp);
        const existingOverlay = readWindow(instrument.id, startTimestamp, endTimestamp);
        const byTimestamp = new Map();
        for (const row of rows) {
          const timestamp = Number(row?.timestamp);
          if (Number.isFinite(timestamp)) byTimestamp.set(timestamp, row);
        }
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const coverageBeforeWrite = { barCount: instrument.barCount, firstTimestamp: instrument.firstTimestamp, lastTimestamp: instrument.lastTimestamp };
        const progressBeforeWrite = { ...this.maintenanceTask.progress };
        const changedBeforeWrite = changed;
        overlayDb.exec("BEGIN IMMEDIATE");
        try {
          for (const [timestamp, row] of [...byTimestamp.entries()].sort((left, right) => left[0] - right[0])) {
            if (timestamp < startTimestamp || timestamp > endTimestamp) {
              this.maintenanceTask.progress.ignoredRows += 1;
              continue;
            }
            const normalized = normalizeTdxDailyQuote(instrument.id, {
              active: true,
              open: row.open,
              high: row.high,
              low: row.low,
              price: row.close,
              volume: row.volume,
              turnover: row.turnover,
            }, timestamp, instrument.assetType);
            if (!normalized) {
              this.maintenanceTask.progress.invalidRows += 1;
              continue;
            }
            this.maintenanceTask.progress.acceptedRows += 1;
            const overlay = existingOverlay.get(timestamp);
            const current = overlay ?? base.get(timestamp);
            if (sameCandle(current, normalized)) {
              this.maintenanceTask.progress.unchangedBars += 1;
              if (timestamp > Number(instrument.lastTimestamp ?? 0)) {
                instrument.lastTimestamp = timestamp;
                instrument.barCount = Number(instrument.barCount ?? 0) + 1;
                changed = true;
              }
              continue;
            }
            const isNew = overlay ? Number(overlay.is_new ?? 0) : current ? 0 : 1;
            if (current) this.maintenanceTask.progress.correctedBars += 1;
            else this.maintenanceTask.progress.insertedBars += 1;
            upsert.run(
              instrument.id,
              timestamp,
              normalized.open,
              normalized.high,
              normalized.low,
              normalized.close,
              normalized.volume,
              normalized.turnover,
              TDX_GAP_REPAIR_SOURCE,
              now(),
              isNew,
            );
            updateDailyCoverage(instrument, timestamp, !current);
            changed = true;
          }
          overlayDb.exec("COMMIT");
        } catch (error) {
          try { overlayDb.exec("ROLLBACK"); } finally {
            Object.assign(instrument, coverageBeforeWrite);
            this.maintenanceTask.progress = progressBeforeWrite;
            changed = changedBeforeWrite;
          }
          throw error;
        }
        this.maintenanceTask.nextInstrumentIndex = index + 1;
        this.maintenanceTask.progress.processedInstruments = index + 1;
        this.maintenanceTask.progress.processedDates = dates.length;
        this.maintenanceTask.progress.totalDates = dates.length;
        await this.persistMaintenanceTask();
      }
      if (instruments.length > 0 && Number(this.maintenanceTask.progress.receivedRows ?? 0) === 0) {
        throw new Error("通达信历史日线未返回任何数据");
      }
      this.maintenanceTask.nextDateIndex = dates.length;
      if (changed) {
        await this.persistTdxMaintenanceManifest(manifest, TDX_GAP_REPAIR_SOURCE);
      }
      this.maintenanceTask.status = "completed";
      this.maintenanceTask.writeCompleted = true;
      this.maintenanceTask.message = `通达信历史缺口修复完成：新增 ${this.maintenanceTask.progress.insertedBars.toLocaleString()} 根，校正 ${this.maintenanceTask.progress.correctedBars.toLocaleString()} 根，核对 ${this.maintenanceTask.progress.unchangedBars.toLocaleString()} 根。`;
      await this.persistMaintenanceTask();
    } catch (error) {
      try {
        if (changed && manifest) await this.persistTdxMaintenanceManifest(manifest, TDX_GAP_REPAIR_SOURCE);
      } catch (persistError) {
        error = persistError;
      }
      if (this.maintenanceTask?.status === "paused" || error?.name === "AbortError") {
        if (this.maintenanceTask) {
          this.maintenanceTask.status = "paused";
          this.maintenanceTask.message = "维护任务已暂停，继续时会从尚未完成的品种恢复。";
          await this.persistMaintenanceTask();
        }
      } else if (this.maintenanceTask) {
        this.maintenanceTask.status = "failed";
        this.maintenanceTask.error = error instanceof Error ? error.message : String(error);
        this.maintenanceTask.message = error?.code === "TDX_DAILY_BARS_UNAVAILABLE"
          ? "行情连接多次重试后仍未恢复；已完成进度保留，请检查网络后继续维护。"
          : String(this.maintenanceTask.error).includes("未返回任何数据")
          ? "通达信暂未返回历史日线，本次没有写入；请检查网络后重试。"
          : "通达信历史缺口修复失败；已完成的品种和写入内容均已保留。";
        await this.persistMaintenanceTask();
      }
    } finally {
      this.maintenanceAbortController = null;
      this.maintenanceRunning = false;
    }
  }

  async runTdxLocalGapRepair() {
    if (
      this.maintenanceRunning
      || !this.maintenanceTask
      || this.maintenanceTask.kind !== "tdx-native-gap-repair"
      || !["queued", "running"].includes(this.maintenanceTask.status)
    ) return;
    this.maintenanceRunning = true;
    this.maintenanceTask.status = "running";
    this.maintenanceTask.error = null;
    this.maintenanceAbortController = new AbortController();
    try {
      const manifest = await this.getManifest();
      const instruments = filterCnInstruments(
        manifest?.instruments,
        this.maintenanceTask.assets ?? manifest?.assets,
      );
      const dates = this.maintenanceTask.dates ?? [];
      const startTimestamp = timestampFromCompactDate(dates[0]);
      const endTimestamp = timestampFromCompactDate(dates.at(-1));
      const overlayDb = this.ensureOverlayDb();
      const existingRows = Number.isFinite(startTimestamp) && Number.isFinite(endTimestamp)
        ? overlayDb.prepare(`
          SELECT instrument_id, timestamp, open, high, low, close, volume, turnover, is_new, source
          FROM daily_overlay
          WHERE timestamp BETWEEN ? AND ? AND source IN (?, ?)
        `).all(startTimestamp, endTimestamp, ...TDX_OVERLAY_SOURCES)
        : [];
      const existingOverlay = new Map(
        existingRows.map((row) => [`${row.instrument_id}:${row.timestamp}`, row]),
      );
      const upsert = overlayDb.prepare(`
        INSERT INTO daily_overlay (
          instrument_id, timestamp, open, high, low, close, volume, turnover,
          source, imported_at, is_new, volume_unit
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'shares')
        ON CONFLICT(instrument_id, timestamp) DO UPDATE SET
          open = excluded.open,
          high = excluded.high,
          low = excluded.low,
          close = excluded.close,
          volume = excluded.volume,
          turnover = excluded.turnover,
          source = excluded.source,
          imported_at = excluded.imported_at,
          is_new = excluded.is_new,
          volume_unit = excluded.volume_unit
      `);
      const baseCache = new Map();
      const dateTimestamps = dates.map(timestampFromCompactDate).filter(Number.isFinite);
      this.maintenanceTask.progress.totalInstruments = instruments.length;
      this.maintenanceTask.progress.totalDates = dates.length;
      while (this.maintenanceTask.nextInstrumentIndex < instruments.length) {
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const instrument = instruments[this.maintenanceTask.nextInstrumentIndex];
        this.maintenanceTask.message = `正在从本地通达信日线核对 ${this.maintenanceTask.nextInstrumentIndex.toLocaleString()} / ${instruments.length.toLocaleString()} 个品种。`;
        await this.persistMaintenanceTask();
        const base = await this.readRecentBaseCandles(instrument, startTimestamp);
        baseCache.set(instrument.id, base);
        overlayDb.exec("BEGIN IMMEDIATE");
        try {
          for (const timestamp of dateTimestamps) {
            const bar = base.get(timestamp);
            const key = `${instrument.id}:${timestamp}`;
            const overlay = existingOverlay.get(key);
            if (!bar) {
              if (!overlay) this.maintenanceTask.progress.missingRows = Number(this.maintenanceTask.progress.missingRows ?? 0) + 1;
              continue;
            }
            this.maintenanceTask.progress.acceptedRows += 1;
            if (!overlay || (sameCandle(overlay, bar) && isTdxOverlaySource(overlay.source))) {
              this.maintenanceTask.progress.unchangedBars += 1;
              continue;
            }
            this.maintenanceTask.progress.correctedBars += 1;
            upsert.run(
              instrument.id,
              timestamp,
              bar.open,
              bar.high,
              bar.low,
              bar.close,
              bar.volume,
              bar.turnover,
              TDX_GAP_REPAIR_SOURCE,
              now(),
              Number(overlay.is_new ?? 0),
            );
            existingOverlay.set(key, {
              ...bar,
              instrument_id: instrument.id,
              timestamp,
              source: TDX_GAP_REPAIR_SOURCE,
              is_new: Number(overlay.is_new ?? 0),
            });
          }
          overlayDb.exec("COMMIT");
        } catch (error) {
          overlayDb.exec("ROLLBACK");
          throw error;
        }
        this.maintenanceTask.nextInstrumentIndex += 1;
        this.maintenanceTask.progress.processedInstruments = this.maintenanceTask.nextInstrumentIndex;
        this.maintenanceTask.progress.processedDates = dates.length;
        await this.persistMaintenanceTask();
      }
      this.maintenanceTask.nextDateIndex = dates.length;
      this.maintenanceTask.progress.missingRows = Number(this.maintenanceTask.progress.missingRows ?? 0);
      this.maintenanceTask.status = "completed";
      this.maintenanceTask.writeCompleted = true;
      this.maintenanceTask.message = `通达信本地缺口核对完成：校正 ${this.maintenanceTask.progress.correctedBars.toLocaleString()} 根；本地文件未覆盖 ${this.maintenanceTask.progress.missingRows.toLocaleString()} 个日期品种。`;
      if (this.maintenanceTask.progress.correctedBars > 0) {
        manifest.baseDatasetVersion ??= manifest.datasetVersion;
        manifest.datasetVersion = `${manifest.baseDatasetVersion}-tdx-gap-${Date.now()}`;
        manifest.updatedAt = now();
        manifest.maintenanceSource = TDX_GAP_REPAIR_SOURCE;
        await writeJsonAtomic(this.manifestFile, manifest);
        this.manifestCache = manifest;
      }
      await this.persistMaintenanceTask();
    } catch (error) {
      if (this.maintenanceTask?.status === "paused" || error?.name === "AbortError") {
        if (this.maintenanceTask) {
          this.maintenanceTask.status = "paused";
          this.maintenanceTask.message = "维护任务已暂停，继续时会从尚未完成的品种恢复。";
          await this.persistMaintenanceTask();
        }
      } else if (this.maintenanceTask) {
        this.maintenanceTask.status = "failed";
        this.maintenanceTask.error = error instanceof Error ? error.message : String(error);
        this.maintenanceTask.message = "通达信本地缺口核对失败；已完成的品种和写入内容均已保留。";
        await this.persistMaintenanceTask();
      }
    } finally {
      this.maintenanceAbortController = null;
      this.maintenanceRunning = false;
    }
  }

  async migrateRealtimeVolumeUnits(manifest) {
    if (!manifest) return 0;
    const overlayDb = this.ensureOverlayDb();
    const legacy = overlayDb.prepare(`
      SELECT instrument_id, timestamp, volume, turnover, close
      FROM daily_overlay
      WHERE source = ? AND volume IS NOT NULL
        AND (volume_unit IS NULL OR volume_unit <> 'shares') LIMIT 512
    `);
    let rows = legacy.all(TDX_REALTIME_SOURCE);
    if (!rows.length && manifest.realtimeVolumeMigration === 'asset-aware-v1' && manifest.realtimeVolumeUnit === 'shares') return 0;
    const instrumentTypes = new Map(
      (manifest.instruments ?? []).map((instrument) => [
        String(instrument.id).toUpperCase(), instrument.assetType,
      ]),
    );
    let changes = 0;
    overlayDb.exec("BEGIN IMMEDIATE");
    try {
      const updateVolume = overlayDb.prepare(`
        UPDATE daily_overlay
        SET volume = ?, volume_unit = 'shares'
        WHERE instrument_id = ? AND timestamp = ?
      `);
      const markShares = overlayDb.prepare(`
        UPDATE daily_overlay SET volume_unit = 'shares'
        WHERE instrument_id = ? AND timestamp = ?
      `);
      while (rows.length) {
        for (const row of rows) {
          const instrumentId = String(row.instrument_id).toUpperCase();
          const scale = volumeScaleForAsset(instrumentTypes.get(instrumentId) ?? classifyTdxInstrument(instrumentId));
          const rawVolume = Number(row.volume);
          const ratio = rawVolume > 0 ? row.turnover / row.close / rawVolume : Number.NaN;
          const result = scale !== 1 && ratio >= 50 && ratio <= 200
            ? updateVolume.run(rawVolume * scale, row.instrument_id, row.timestamp)
            : markShares.run(row.instrument_id, row.timestamp);
          if (!result.changes) throw new Error('成交量单位迁移未推进');
          changes += Number(result.changes);
        }
        rows = legacy.all(TDX_REALTIME_SOURCE);
      }
      overlayDb.exec("COMMIT");
    } catch (error) {
      overlayDb.exec("ROLLBACK");
      throw error;
    }
    manifest.realtimeVolumeUnit = "shares";
    manifest.realtimeVolumeMigration = "asset-aware-v1";
    manifest.updatedAt = now();
    await writeJsonAtomic(this.manifestFile, manifest);
    this.manifestCache = manifest;
    return changes;
  }

  async runCnMaintenance(token) {
    if (
      this.maintenanceRunning
      || !this.maintenanceTask
      || (this.maintenanceTask.kind && this.maintenanceTask.kind !== "tushare-cn-daily-maintenance"
        && this.maintenanceTask.source !== "tushare")
      || !["queued", "running"].includes(this.maintenanceTask.status)
    ) return;
    this.maintenanceRunning = true;
    this.maintenanceTask.status = "running";
    this.maintenanceTask.error = null;
    const manifest = await this.getManifest();
    const instrumentMap = new Map(
      filterCnInstruments(
        manifest?.instruments,
        this.maintenanceTask.assets ?? manifest?.assets,
      ).map((instrument) => [instrument.id, instrument]),
    );
    await this.migrateRealtimeVolumeUnits(manifest);
    this.maintenanceAbortController = new AbortController();
    const readDate = tushareReader({ instruments:[...instrumentMap.values()], dates:this.maintenanceTask.dates,
      signal:this.maintenanceAbortController.signal, throttle:Math.min(this.tushareThrottleMs, 350),
      repair:this.maintenanceTask.mode === 'repair', request:(api, params) => this.fetchTushareTradeDate(token, api, params),
      progress: async (done,total) => {
        this.maintenanceTask.nextInstrumentIndex = done;
        this.maintenanceTask.message = `正在读取指数区间日线 ${done}/${total}`;
        await this.persistMaintenanceTask();
      },
    });
    const firstDate = this.maintenanceTask.dates[this.maintenanceTask.nextDateIndex];
    const startTimestamp = firstDate ? timestampFromCompactDate(firstDate) : Date.now();
    const baseCache = new Map();
    const overlayDb = this.ensureOverlayDb();
    const overlaySources = TUSHARE_OVERLAY_SOURCES;
    const existingRows = overlayDb.prepare(`
      SELECT instrument_id, timestamp, open, high, low, close, volume, turnover, is_new
      FROM daily_overlay WHERE timestamp >= ? AND source IN (${overlaySources.map(() => "?").join(", ")})
    `).all(startTimestamp, ...overlaySources);
    const existingOverlay = new Map(
      existingRows.map((row) => [`${row.instrument_id}:${row.timestamp}`, row]),
    );
    const upsert = overlayDb.prepare(`
      INSERT INTO daily_overlay (
        instrument_id, timestamp, open, high, low, close, volume, turnover, source, imported_at, is_new, volume_unit
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'tushare-daily', ?, ?, 'shares')
      ON CONFLICT(instrument_id, timestamp) DO UPDATE SET
        open = excluded.open,
        high = excluded.high,
        low = excluded.low,
        close = excluded.close,
        volume = excluded.volume,
        turnover = excluded.turnover,
        source = excluded.source,
        imported_at = excluded.imported_at,
        is_new = excluded.is_new,
        volume_unit = excluded.volume_unit
    `);
    try {
      while (this.maintenanceTask.nextDateIndex < this.maintenanceTask.dates.length) {
        if (this.maintenanceTask.status !== "running") {
          const error = new Error("维护任务已暂停");
          error.name = "AbortError";
          throw error;
        }
        const tradeDate = this.maintenanceTask.dates[this.maintenanceTask.nextDateIndex];
        this.maintenanceTask.message = `正在读取 ${displayDate(tradeDate)} 全市场不复权日线。`;
        await this.persistMaintenanceTask();
        const startedAt = Date.now();
        const normalized = await readDate(tradeDate, this.maintenanceTask.nextDateIndex);
        this.maintenanceAbortController.signal.throwIfAborted();
        this.maintenanceTask.progress.receivedRows += normalized.received;
        this.maintenanceTask.progress.invalidRows += normalized.invalid;
        let changed = false;
        overlayDb.exec("BEGIN IMMEDIATE");
        try {
          for (const row of normalized.rows) {
            const instrument = instrumentMap.get(row.instrumentId);
            if (!instrument) {
              this.maintenanceTask.progress.ignoredRows += 1;
              continue;
            }
            this.maintenanceTask.progress.acceptedRows += 1;
            if (!baseCache.has(row.instrumentId)) {
              baseCache.set(
                row.instrumentId,
                await this.readRecentBaseCandles(instrument, startTimestamp),
              );
            }
            const key = `${row.instrumentId}:${row.timestamp}`;
            const overlay = existingOverlay.get(key);
            const base = baseCache.get(row.instrumentId).get(row.timestamp);
            const current = overlay ?? base;
            if (sameCandle(current, row)) {
              this.maintenanceTask.progress.unchangedBars += 1;
              continue;
            }
            const isNew = current ? Number(overlay?.is_new ?? 0) : 1;
            if (current) this.maintenanceTask.progress.correctedBars += 1;
            else this.maintenanceTask.progress.insertedBars += 1;
            upsert.run(
              row.instrumentId,
              row.timestamp,
              row.open,
              row.high,
              row.low,
              row.close,
              row.volume,
              row.turnover,
              now(),
              isNew,
            );
            existingOverlay.set(key, { ...row, instrument_id: row.instrumentId, is_new: isNew });
            if (!current) {
              instrument.barCount += 1;
              instrument.firstTimestamp = Math.min(instrument.firstTimestamp, row.timestamp);
              instrument.lastTimestamp = Math.max(instrument.lastTimestamp, row.timestamp);
            }
            changed = true;
          }
          overlayDb.exec("COMMIT");
        } catch (error) {
          overlayDb.exec("ROLLBACK");
          throw error;
        }
        this.maintenanceTask.nextDateIndex += 1;
        this.maintenanceTask.progress.processedDates = this.maintenanceTask.nextDateIndex;
        this.maintenanceTask.message = normalized.received
          ? `${displayDate(tradeDate)} 已核对 ${normalized.received.toLocaleString()} 行。`
          : `${displayDate(tradeDate)} 无日线返回，按休市日或尚未入库处理。`;
        if (changed) {
          manifest.baseDatasetVersion ??= manifest.datasetVersion;
          manifest.datasetVersion = `${manifest.baseDatasetVersion}-ts-${Date.now()}`;
          manifest.updatedAt = now();
          manifest.maintenanceSource = "tushare-120-daily";
          manifest.incrementalSource = "tushare";
          await writeJsonAtomic(this.manifestFile, manifest);
          this.manifestCache = manifest;
        }
        await this.persistMaintenanceTask();
        const remainingThrottle = this.tushareThrottleMs - (Date.now() - startedAt);
        if (remainingThrottle > 0 && this.maintenanceTask.nextDateIndex < this.maintenanceTask.dates.length) {
          await new Promise((resolve, reject) => {
            const timer = setTimeout(resolve, remainingThrottle);
            this.maintenanceAbortController.signal.addEventListener("abort", () => {
              clearTimeout(timer);
              const error = new Error("维护任务已暂停");
              error.name = "AbortError";
              reject(error);
            }, { once: true });
          });
        }
      }
      this.maintenanceTask.status = "completed";
      this.maintenanceTask.writeCompleted = true;
      this.maintenanceTask.message = this.maintenanceTask.mode === "incremental"
        ? `增量检查完成：新增 ${this.maintenanceTask.progress.insertedBars.toLocaleString()} 根，校正 ${this.maintenanceTask.progress.correctedBars.toLocaleString()} 根。`
        : `缺口回查完成：补入 ${this.maintenanceTask.progress.insertedBars.toLocaleString()} 根，校正 ${this.maintenanceTask.progress.correctedBars.toLocaleString()} 根。`;
      if (!this.maintenanceTask.progress.receivedRows) this.maintenanceTask.message = '查询区间没有已确认的交易日，未写入行情。';
      await this.persistMaintenanceTask();
    } catch (error) {
      if (this.maintenanceTask?.status === "paused" || error?.name === "AbortError") {
        if (this.maintenanceTask) {
          this.maintenanceTask.status = "paused";
          this.maintenanceTask.message = "维护任务已暂停，继续时会从尚未完成的日期恢复。";
          await this.persistMaintenanceTask();
        }
      } else if (this.maintenanceTask) {
        this.maintenanceTask.status = "failed";
        this.maintenanceTask.error = error instanceof Error ? error.message : String(error);
        this.maintenanceTask.message = "A 股数据维护失败；已完成的日期和写入内容均已保留。";
        await this.persistMaintenanceTask();
      }
    } finally {
      this.maintenanceAbortController = null;
      this.maintenanceRunning = false;
    }
  }

  assertPackageIdle() {
    if (this.maintenanceRunning || this.maintenanceTask?.status === "queued") {
      throw new Error("请等待 A 股维护完成");
    }
  }

  async startCatalogRefresh() {
    if (this.maintenanceRunning || ['queued','running'].includes(this.maintenanceTask?.status)) throw new Error('请等待日线维护完成');
    if (["queued", "running"].includes(this.task?.status)) throw new Error("请等待日线初始化完成");
    if (this.catalogTask?.status === "running") return this.catalogTask;
    const manifest = await this.getManifest();
    if (!manifest) throw new Error("请先完成通达信日线初始化");
    this.catalogTask = {
      id: `catalog_${randomUUID()}`,
      status: "running",
      processed: 0,
      total: manifest.instruments.length,
      resolved: 0,
      message: "正在从在线证券目录匹配中文名称。",
      error: null,
      createdAt: now(),
      updatedAt: now(),
    };
    await writeJsonAtomic(this.catalogTaskFile, this.catalogTask);
    queueMicrotask(() => void this.runCatalogRefresh());
    return this.catalogTask;
  }

  async persistCatalogState(names, manifest) {
    await writeJsonAtomic(this.catalogFile, names);
    await writeJsonAtomic(this.manifestFile, manifest);
    this.manifestCache = manifest;
  }

  async runCatalogRefresh() {
    this.catalogRunning = true;
    try {
      const manifest = await this.getManifest();
      if (!manifest) throw new Error("本机数据版本不存在");
      const { names, failed, verified, candidates } = await refreshNames(manifest.instruments, await this.loadCatalogNames(), this.fetcher);
      if (!verified) throw new Error(`在线名称更新失败，保留本地名称。${failed.join('；')}`);
      if (manifest !== await this.getManifest()) throw new Error('日线库已切换，请重新更新名称');
      this.catalogTask.processed = manifest.instruments.length;
      const next = { ...manifest, instruments: manifest.instruments.map((instrument) => ({
        ...instrument,
        name: names[instrument.id] ?? instrument.name,
        nameResolved: Boolean(names[instrument.id]),
      })), catalogSource: 'cninfo-sse-szse-cache', catalogUpdatedAt: now() };
      const scope = normalizeCnAssets(manifest.assets);
      this.catalogTask.candidates = candidates.filter(i=>scope.includes(i.assetType) && classifyTdxInstrument(i.id)===i.assetType);
      this.catalogTask.resolved = next.instruments.filter((instrument) => instrument.nameResolved).length;
      this.catalogTask.message = `本次在线核对 ${verified.toLocaleString()} 个，未覆盖的保留本地名称。${failed.length ? '部分来源不可用：' + failed.join('；') : ''}`;
      await this.persistCatalogState(names, next);
      const completed = {...this.catalogTask, status: 'completed', updatedAt: now()};
      await writeJsonAtomic(this.catalogTaskFile, completed);
      this.catalogTask = completed;
    } catch (error) {
      if (!this.catalogTask) return;
      this.catalogTask.status = "failed";
      this.catalogTask.error = error instanceof Error ? error.message : String(error);
      this.catalogTask.message = "名称目录更新失败，可稍后重试。";
      this.catalogTask.updatedAt = now();
      await writeJsonAtomic(this.catalogTaskFile, this.catalogTask);
    } finally {
      this.catalogRunning = false;
    }
  }

  async deleteInstruments(instrumentIds) {
    this.assertPackageIdle();
    const manifest = await this.getManifest();
    if (!manifest) return { deletedInstruments: 0 };
    const targets = new Set(instrumentIds.filter((id) => typeof id === "string"));
    const deleted = [];
    for (const instrument of manifest.instruments) {
      if (!targets.has(instrument.id)) continue;
      const target = path.resolve(this.root, instrument.relativePath);
      const relative = path.relative(this.root, target);
      if (!relative.startsWith("..") && !path.isAbsolute(relative)) {
        await rm(target, { force: true });
        deleted.push(instrument.id);
      }
    }
    if (deleted.length) {
      if (await exists(this.overlayDbFile)) {
        const removeOverlay = this.ensureOverlayDb().prepare(
          "DELETE FROM daily_overlay WHERE instrument_id = ?",
        );
        this.overlayDb.exec("BEGIN IMMEDIATE");
        try {
          for (const instrumentId of deleted) removeOverlay.run(instrumentId);
          this.overlayDb.exec("COMMIT");
        } catch (error) {
          this.overlayDb.exec("ROLLBACK");
          throw error;
        }
      }
      this.corporateActions.deleteInstruments(deleted);
      manifest.instruments = manifest.instruments.filter((instrument) => !targets.has(instrument.id));
      manifest.datasetVersion = `${manifest.datasetVersion.split("-edit-")[0]}-edit-${Date.now()}`;
      manifest.updatedAt = now();
      await writeJsonAtomic(this.manifestFile, manifest);
      this.manifestCache = manifest;
    }
    return { deletedInstruments: deleted.length, instrumentIds: deleted };
  }

  async createTask(plan) {
    this.assertPackageIdle();
    if (this.catalogTask?.status === "running") throw new Error("请等待中文名称更新完成");
    if (this.running || ["queued", "running"].includes(this.task?.status)) {
      throw new Error("已有初始化任务正在运行");
    }
    this.task = {
      id: `tdx_${randomUUID()}`,
      kind: "tdx-full-daily",
      status: "queued",
      stage: "waiting",
      plan: safePlan(plan),
      progress: {
        downloadedBytes: 0,
        totalBytes: 0,
        processedFiles: 0,
        totalFiles: 0,
        indexedInstruments: 0,
      },
      message: "任务已创建，准备下载通达信官方日线完整包。",
      error: null,
      createdAt: now(),
      updatedAt: now(),
    };
    await this.persistTask(true);
    queueMicrotask(() => void this.runTask());
    return this.task;
  }

  async pauseTask() {
    if (this.task?.stage === "publishing") return this.task;
    if (!this.task || !["queued", "running"].includes(this.task.status)) return this.task;
    this.task.status = "paused";
    this.task.message = this.task.plan.incrementalSource === "tdx-package" ? "正在暂停，继续时将重新下载完整包。" : "正在安全暂停；已下载的字节和已解压文件会保留。";
    this.task.updatedAt = now();
    this.abortController?.abort();
    await this.persistTask(true);
    return this.task;
  }

  async resumeTask() {
    this.assertPackageIdle();
    if (!this.task || !["paused", "failed"].includes(this.task.status)) return this.task;
    this.task.status = "queued";
    this.task.error = null;
    this.task.message = "任务已恢复。";
    this.task.updatedAt = now();
    await this.persistTask(true);
    queueMicrotask(() => void this.runTask());
    return this.task;
  }

  async deleteTask({ removeData = false } = {}) {
    this.assertPackageIdle();
    await this.pauseTask();
    this.task = null;
    await rm(this.taskFile, { force: true });
    if (removeData) {
      this.corporateActions.close();
      this.overlayDb?.close();
      this.overlayDb = null;
      await rm(path.join(this.root, "tdx"), { recursive: true, force: true });
      await rm(path.join(this.root, "packages"), { recursive: true, force: true });
      this.manifestCache = null;
      this.corporateActions = await new CorporateActionsStore({ root: this.root, client: this.corporateActionsClient }).init();
    }
  }

  async persistTask(force = false) {
    if (!this.task) return;
    const current = Date.now();
    if (!force && current - this.lastPersistAt < 350) return;
    this.lastPersistAt = current;
    this.task.updatedAt = now();
    await writeJsonAtomic(this.taskFile, this.task);
  }

  async runTask() {
    if (this.running || !this.task || !["queued", "running"].includes(this.task.status)) return;
    this.running = true;
    this.task.status = "running";
    this.task.error = null;
    try {
      this.abortController = new AbortController();
      const manifest = await this.importPackage(this.task, this.abortController.signal);
      if (this.maintenanceTask && (this.maintenanceTask.kind === PACKAGE_TASK || manifest.incrementalSource === "tdx-package")) {
        this.maintenanceTask = null;
        await rm(this.maintenanceTaskFile, { force: true }).catch(() => {});
      }
      const completed = { ...this.task, status: 'completed', stage: 'completed', updatedAt: now(),
        message: `初始化完成：${manifest.instruments.length.toLocaleString()} 个品种，日线可直接训练，周线按需生成。` };
      await writeJsonAtomic(this.taskFile, completed);
      if (manifest.includeCorporateActions === true) {
        await this.startCorporateActions();
      } else if (this.corporateActions.state.enabled) {
        this.corporateActions.state.enabled = false;
        this.corporateActions.save();
      }
      Object.assign(this.task, completed);
      if (this.autoRefreshCatalog) await this.startCatalogRefresh();
    } catch (error) {
      if (this.task?.status === "paused" || error?.name === "AbortError") {
        if (this.task) {
          this.task.status = "paused";
          this.task.message = this.task.plan.incrementalSource === "tdx-package" ? "初始化已暂停，继续时将重新下载完整包。" : "任务已暂停，继续时将从已有进度恢复。";
          await this.persistTask(true);
        }
      } else if (this.task) {
        this.task.status = "failed";
        this.task.error = error instanceof Error ? error.message : String(error);
        this.task.message = this.task.plan.incrementalSource === "tdx-package" ? "完整包初始化失败，请点击“继续”重新下载。" : "初始化失败；已保留可恢复进度。";
        await this.persistTask(true);
      }
    } finally {
      this.abortController = null;
      this.running = false;
    }
  }

  async importPackage(task, signal) {
    const fresh = task.plan.incrementalSource === "tdx-package";
    const archive = fresh ? `${this.packageFile}.refresh` : this.packageFile;
    let lastSave = 0;
    const save = async (force = false) => {
      signal.throwIfAborted();
      if (!force && Date.now() - lastSave < 350) return;
      lastSave = Date.now();
      if (task.kind === PACKAGE_TASK) await this.persistMaintenanceTask();
      else await this.persistTask(true);
    };
    try {
      await this.downloadPackage({ task, signal, archive, fresh, save });
      task.stage = "verifying";
      task.message = "正在校验通达信官方日线完整包。";
      await save(true);
      const checksum = await fileSha256(archive);
      const directory = await unzipper.Open.file(archive);
      const entries = directory.files.filter((entry) => instrumentIdFromEntry(entry.path));
      if (!entries.length || (entries.length < 100 && this.sourceUrl === DEFAULT_SOURCE_URL)) {
        throw new Error("完整包校验失败，日线文件不足");
      }
      task.progress.totalFiles = entries.length;
      await save(true);
      const manifest = await this.extractAndIndex({ task, checksum, entries, signal, save });
      signal.throwIfAborted();
      task.stage = "publishing";
      if (fresh && task.plan.keepRawPackage) await rename(archive, this.packageFile);
      await writeJsonAtomic(this.manifestFile, manifest);
      this.manifestCache = manifest;
      if (!task.plan.keepRawPackage) await rm(this.packageFile, { force: true }).catch(() => {});
      return manifest;
    } finally {
      if (fresh) await rm(archive, { force: true }).catch(() => {});
    }
  }

  async downloadPackage({ task, signal, archive, fresh, save }) {
    task.stage = "downloading";
    task.message = fresh ? "正在重新下载通达信官方完整日线包。" : "正在断点下载通达信官方日线完整包。";
    Object.assign(task.progress, { downloadedBytes: 0, totalBytes: 0, processedFiles: 0, totalFiles: 0, indexedInstruments: 0 });
    await save(true);
    await mkdir(path.dirname(archive), { recursive: true });
    if (!fresh && await exists(archive)) {
      task.progress.totalBytes = task.progress.downloadedBytes = (await stat(archive)).size;
      return;
    }

    // Daily refreshes never reuse a retained ZIP or append to yesterday's partial file.
    const partial = fresh ? archive : this.partialPackageFile;
    const offset = !fresh && await exists(partial) ? (await stat(partial)).size : 0;
    const request = (headers) => this.fetcher(this.sourceUrl, { headers, redirect: "follow", signal });
    let response = await request(offset ? { Range: `bytes=${offset}-` } : fresh ? { "Cache-Control": "no-cache" } : {});
    if (response.status === 416 && offset) {
      await response.body?.cancel();
      response = await request({});
    }
    const resumed = offset > 0 && response.status === 206
      && response.headers.get("content-range")?.startsWith(`bytes ${offset}-`);
    if ((!resumed && response.status !== 200) || !response.body) {
      await response.body?.cancel();
      throw new Error(`完整包下载失败（HTTP ${response.status}）`);
    }
    const base = resumed ? offset : 0;
    const size = Number(response.headers.get("content-length") ?? 0);
    task.progress.downloadedBytes = base;
    task.progress.totalBytes = size ? base + size : 0;
    await pipeline(response.body, async function* (chunks) {
      for await (const chunk of chunks) {
        yield chunk;
        task.progress.downloadedBytes += chunk.byteLength;
        await save();
      }
    }, createWriteStream(partial, { flags: resumed ? "a" : "w" }), { signal });
    if (size && !response.headers.get("content-encoding") && task.progress.downloadedBytes !== base + size) {
      throw new Error("完整包下载不完整，请重试");
    }
    if (!fresh) await rename(partial, archive);
  }

  async loadCatalogNames() {
    const seed = JSON.parse(await readFile(path.join(moduleDir, "catalog.seed.json"), "utf8"));
    if (!(await exists(this.catalogFile))) return seed;
    try {
      return { ...seed, ...JSON.parse(await readFile(this.catalogFile, "utf8")) };
    } catch {
      return seed;
    }
  }

  async extractAndIndex({ task, checksum, entries, signal, save }) {
    task.stage = "extracting";
    task.message = "正在导入日线并建立索引。";
    const { plan, progress } = task;
    const previous = await this.getManifest();
    // Only the manifest selects the live directory. Never overwrite files being read.
    const slot = previous && previous.packageSlot !== "day-next" ? "day-next" : "day";
    const dataDir = path.join(this.root, "tdx", slot);
    const names = await this.loadCatalogNames();
    const instruments = [];
    const seen = new Set();
    const startTimestamp = this.historyCutoff(plan);
    const daily = plan.incrementalSource === "tdx-package";
    const closed = Date.parse(latestClosedCnDate(this.nowProvider));
    const target = daily && task.dates?.[0] ? Math.min(closed, timestampFromCompactDate(task.dates[0])) : closed;
    if (!Number.isFinite(target)) throw Error('无效的日线截止日期');
    // Initialization must obey the same publication cutoff as incremental updates.
    const version = createHash("sha256");
    const directories = new Set();

    for (const entry of entries) {
      signal.throwIfAborted();
      const instrumentId = instrumentIdFromEntry(entry.path);
      const assetType = classifyTdxInstrument(instrumentId);
      progress.processedFiles += 1;
      if (!plan.assets.includes(assetType)) continue;
      if (seen.has(instrumentId)) throw new Error(`完整包包含重复品种 ${instrumentId}`);
      seen.add(instrumentId);
      const [code, exchange] = instrumentId.split(".");
      const directory = path.join(dataDir, exchange.toLowerCase());
      if (!directories.has(directory)) {
        await mkdir(directory, { recursive: true });
        directories.add(directory);
      }
      const file = path.join(directory, `${code}.day`);
      const data = await entry.buffer();
      if (data.length !== entry.uncompressedSize || data.length % TDX_DAY_RECORD_SIZE || crc32(data) !== entry.crc32) {
        throw new Error(`${instrumentId} 的日线文件校验失败`);
      }
      const bars = parseTdxDayBuffer(data, { instrumentId, startTimestamp, endTimestamp: target, includeOffset: true });
      if (bars.length) {
        const compact = Buffer.allocUnsafe(bars.length * TDX_DAY_RECORD_SIZE);
        for (let i = 0; i < bars.length; i++) {
          const offset = bars[i].offset;
          data.copy(compact, i * TDX_DAY_RECORD_SIZE, offset, offset + TDX_DAY_RECORD_SIZE);
        }
        version.update(instrumentId).update(compact);
        await writeFile(file, compact);
        instruments.push({
          id: instrumentId,
          symbol: instrumentId,
          name: names[instrumentId] ?? fallbackInstrumentName(instrumentId, assetType),
          nameResolved: Boolean(names[instrumentId]),
          market: "CN",
          exchange,
          timezone: "Asia/Shanghai",
          pricePrecision: usesFundTicks(instrumentId) ? 3 : 2,
          assetType,
          relativePath: path.relative(this.root, file).replaceAll("\\", "/"),
          barCount: bars.length,
          firstTimestamp: bars[0].timestamp,
          lastTimestamp: bars.at(-1).timestamp,
          timeframes: ["1d", "1w", "1mo"],
        });
      }
      progress.indexedInstruments = instruments.length;
      await save();
    }

    if (!instruments.length) throw new Error("完整包中没有所选范围的已收盘日线");
    if (daily) {
      const latest = new Map(instruments.map(item => [item.id, item.lastTimestamp]));
      progress.targetBars = instruments.filter(item => item.lastTimestamp === target).length;
      if (previous) {
        for (const item of previous.instruments) {
          if (!plan.assets.includes(item.assetType) || item.lastTimestamp < startTimestamp) continue;
          if (!latest.has(item.id) || latest.get(item.id) < Math.min(item.lastTimestamp, target)) {
            throw new Error(`完整包缺少 ${item.id} 已有的日线，请稍后重试`);
          }
        }
      }
    }
    instruments.sort((left, right) => left.id.localeCompare(right.id));
    return {
      schemaVersion: 1,
      source: "tdx-official-hsjday",
      initialSource: "tdx-zip",
      incrementalSource: plan.incrementalSource,
      includeCorporateActions: plan.includeCorporateActions === true,
      keepRawPackage: plan.keepRawPackage,
      packageSlot: slot,
      sourceUrl: this.sourceUrl,
      datasetVersion: `tdx-${version.digest("hex").slice(0, 16)}`,
      checksum,
      createdAt: now(),
      historyRange: plan.historyRange,
      assets: plan.assets,
      instruments,
    };
  }

  historyCutoff(plan) {
    if (plan.historyRange === "all") return undefined;
    const years = plan.historyRange === "20y" ? 20 : 10;
    return Date.UTC(this.nowProvider().getUTCFullYear() - years, 0, 1);
  }

}

async function getCoverage({ offset = 0, limit = 100, query = "" } = {}) {
    const manifest = await this.getManifest();
    if (!manifest) return {
      coverage: [],
      total: 0,
      summary: { instrumentCount: 0, barCount: 0, timeframes: [] },
    };
    const normalizedQuery = query.trim().toLowerCase();
    const matched = normalizedQuery
      ? manifest.instruments.filter((instrument) =>
          instrument.id.toLowerCase().includes(normalizedQuery) ||
          instrument.name.toLowerCase().includes(normalizedQuery) ||
          instrument.market.toLowerCase().includes(normalizedQuery) ||
          "tdx-official".includes(normalizedQuery))
      : manifest.instruments;
    const safeOffset = Math.max(0, Math.trunc(Number(offset) || 0));
    const safeLimit = Math.min(500, Math.max(1, Math.trunc(Number(limit) || 100)));
    const total = matched.length * 3;
    const coverage = [];
    for (let rowIndex = safeOffset; rowIndex < Math.min(total, safeOffset + safeLimit); rowIndex += 1) {
      const instrument = matched[Math.floor(rowIndex / 3)];
      const timeframe = ["1d", "1w", "1mo"][rowIndex % 3];
      coverage.push({
        id: instrument.id,
        symbol: instrument.symbol,
        name: instrument.name,
        market: instrument.market,
        timezone: instrument.timezone,
        pricePrecision: instrument.pricePrecision,
        assetType: instrument.assetType,
        timeframe,
        barCount: timeframe === "1d"
          ? instrument.barCount
          : timeframe === "1w"
            ? Math.ceil(instrument.barCount / 5)
            : Math.max(1, Math.ceil(instrument.barCount / 21)),
        firstTimestamp: instrument.firstTimestamp,
        lastTimestamp: instrument.lastTimestamp,
        adjustmentType: "none",
        source: manifest.seriesSource ?? tdxDatasetSource(manifest.maintenanceSource, manifest.incrementalSource),
        ...(instrument.qualityHold ? {qualityHold:instrument.qualityHold} : {}),
        ...(timeframe !== '1d' ? {estimatedCount:true} : {}),
        datasetVersion: manifest.datasetVersion,
      });
    }
    const barCount = manifest.instruments.reduce(
      (sum, instrument) => sum + instrument.barCount + Math.ceil(instrument.barCount / 5) + Math.max(1, Math.ceil(instrument.barCount / 21)),
      0,
    );
    return {
      coverage,
      total,
      summary: {
        instrumentCount: manifest.instruments.length,
        barCount,
        timeframes: ["1d", "1w", "1mo"],
      },
    };
  }

export class TdxLocalStore extends TdxMaintenanceStore {
  async getCandles(instrumentId, timeframe = "1d") {
    if (!["1d", "1w", "1mo"].includes(timeframe)) return null;
    const manifest = await this.getManifest();
    const instrument = manifest?.instruments.find((item) => item.id === instrumentId);
    if (!instrument) return null;
    const target = path.resolve(this.root, instrument.relativePath);
    if (!target.startsWith(this.root) || !(await exists(target))) return null;
    const daily = parseTdxDayBuffer(await readFile(target), { instrumentId });
    const overlaySources = overlaySourcesForManifest(manifest);
    const overlays = (await exists(this.overlayDbFile))
      ? this.ensureOverlayDb().prepare(`
          SELECT timestamp, open, high, low, close, volume, turnover
          FROM daily_overlay WHERE instrument_id = ? AND source IN (${overlaySources.map(() => "?").join(", ")}) ORDER BY timestamp ASC
        `).all(instrumentId, ...overlaySources)
      : [];
    const merged = new Map(daily.map((candle) => [candle.timestamp, candle]));
    for (const overlay of overlays) {
      merged.set(Number(overlay.timestamp), {
        timestamp: Number(overlay.timestamp),
        open: Number(overlay.open),
        high: Number(overlay.high),
        low: Number(overlay.low),
        close: Number(overlay.close),
        volume: overlay.volume == null ? null : Number(overlay.volume),
        turnover: overlay.turnover == null ? null : Number(overlay.turnover),
      });
    }
    const effectiveDaily = [...merged.values()].sort((left, right) => left.timestamp - right.timestamp);
    return {
      instrument: {
        id: instrument.id,
        symbol: instrument.symbol,
        name: instrument.name,
        market: instrument.market,
        timezone: instrument.timezone,
        pricePrecision: instrument.pricePrecision,
        assetType: instrument.assetType,
      },
      timeframe,
      adjustmentType: "none",
      source: overlays.length
        ? tdxDatasetSource(manifest.maintenanceSource, manifest.incrementalSource)
        : "tdx-official",
      datasetVersion: manifest.datasetVersion,
      corporateActions: this.corporateActions.state.enabled
        && manifest.includeCorporateActions === true
        ? this.corporateActions.getEvents(instrumentId)
        : [],
      candles: timeframe === "1w"
        ? aggregateWeekly(effectiveDaily)
        : timeframe === "1mo"
          ? aggregateMonthly(effectiveDaily)
          : effectiveDaily,
    };
  }

  async getLatestCandles(instrumentIds = [], entryAfter = {}) {
    const requested = new Set(instrumentIds.map((value) => String(value)).filter(Boolean));
    if (!requested.size) return [];
    const manifest = await this.getManifest();
    if (!manifest) return [];
    const selected = manifest.instruments.filter((instrument) => requested.has(instrument.id));
    const overlayDbAvailable = await exists(this.overlayDbFile);
    const overlaySources = overlaySourcesForManifest(manifest);
    const overlayPlaceholders = overlaySources.map(() => "?").join(", ");
    const output = [];
    for (const instrument of selected) {
      const target = path.resolve(this.root, instrument.relativePath);
      if (!target.startsWith(this.root) || !(await exists(target))) continue;
      const info = await stat(target);
      const recordCount = Math.min(340, Math.trunc(info.size / TDX_DAY_RECORD_SIZE));
      if (!recordCount) continue;
      const byteLength = recordCount * TDX_DAY_RECORD_SIZE;
      const buffer = Buffer.allocUnsafe(byteLength);
      const handle = await open(target, "r");
      try {
        await handle.read(buffer, 0, byteLength, Math.max(0, info.size - byteLength));
      } finally {
        await handle.close();
      }
      const afterTimestamp = Number(entryAfter?.[instrument.id]);
      let archive = parseTdxDayBuffer(buffer, { instrumentId: instrument.id });
      // A later tail bar is not proof that it is the FIRST session after entry.
      if (info.size > byteLength && Number.isFinite(afterTimestamp) &&
          (!archive.length || afterTimestamp < archive[0].timestamp)) {
        archive = parseTdxDayBuffer(await readFile(target), { instrumentId: instrument.id });
      }
      const merged = new Map(archive.map((bar) => [bar.timestamp, bar]));
      if (overlayDbAvailable) {
        const overlays = Number.isFinite(afterTimestamp)
          ? this.ensureOverlayDb().prepare(`
              SELECT timestamp, open, high, low, close, volume, turnover
              FROM daily_overlay WHERE instrument_id = ? AND source IN (${overlayPlaceholders}) ORDER BY timestamp ASC
            `).all(instrument.id, ...overlaySources)
          : this.ensureOverlayDb().prepare(`
              SELECT timestamp, open, high, low, close, volume, turnover
              FROM daily_overlay WHERE instrument_id = ? AND source IN (${overlayPlaceholders}) ORDER BY timestamp DESC LIMIT 2
            `).all(instrument.id, ...overlaySources);
        for (const overlay of overlays) {
          merged.set(Number(overlay.timestamp), {
            timestamp: Number(overlay.timestamp),
            open: Number(overlay.open),
            high: Number(overlay.high),
            low: Number(overlay.low),
            close: Number(overlay.close),
            volume: overlay.volume == null ? null : Number(overlay.volume),
            turnover: overlay.turnover == null ? null : Number(overlay.turnover),
          });
        }
      }
      const sorted = [...merged.values()].sort((left, right) => left.timestamp - right.timestamp);
      const entry = Number.isFinite(afterTimestamp)
        ? sorted.find((bar) => bar.timestamp > afterTimestamp)
        : undefined;
      const latest = sorted.at(-1);
      const previous = sorted.at(-2);
      if (latest) {
        const allEntryBars = Number.isFinite(afterTimestamp)
          ? sorted.filter((bar) => bar.timestamp > afterTimestamp)
          : [];
        const entryBars = allEntryBars.length
          ? allEntryBars
            .slice(0, 64)
            .map((bar) => ({
              timestamp: Number(bar.timestamp),
              open: Number(bar.open),
              high: Number(bar.high),
              low: Number(bar.low),
              close: Number(bar.close),
              volume: bar.volume == null ? null : Number(bar.volume),
              turnover: bar.turnover == null ? null : Number(bar.turnover),
              closed: true,
            }))
          : [];
        output.push({
          instrumentId: instrument.id,
          timestamp: latest.timestamp,
          open: latest.open,
          high: latest.high,
          low: latest.low,
          close: latest.close,
          volume: latest.volume == null ? null : Number(latest.volume),
          turnover: latest.turnover == null ? null : Number(latest.turnover),
          closed: true,
          ...(previous && Number.isFinite(Number(previous.close)) && Number(previous.close) > 0
            ? { previousClose: Number(previous.close) }
            : {}),
          ...(entry ? { entryTimestamp: entry.timestamp, entryOpen: entry.open } : {}),
          ...(entryBars.length ? { entryBars } : {}),
          ...(allEntryBars.length > 64 ? { hasMoreEntryBars: true } : {}),
        });
      }
    }
    return output;
  }

  async getQualityReport() {
    const manifest = await this.getManifest();
    const overlayDb = this.ensureOverlayDb();
    const overlaySources = overlaySourcesForManifest(manifest);
    const overlayPlaceholders = overlaySources.map(() => "?").join(", ");
    const sourceRows = overlayDb.prepare(`
      SELECT source, COUNT(*) AS row_count, COUNT(DISTINCT instrument_id) AS instrument_count,
        MIN(timestamp) AS first_timestamp, MAX(timestamp) AS last_timestamp
      FROM daily_overlay GROUP BY source ORDER BY source
    `).all();
    const instrumentTypes = new Map(
      (manifest?.instruments ?? []).map((instrument) => [instrument.id, instrument.assetType]),
    );
    const candidates = overlayDb.prepare(`
      SELECT instrument_id, timestamp, volume, turnover, close
      FROM daily_overlay
      WHERE source IN (${overlayPlaceholders}) AND volume IS NOT NULL AND turnover IS NOT NULL
    `).all(...overlaySources);
    const volumeUnitMismatches = candidates.filter((row) => {
      const type = instrumentTypes.get(row.instrument_id) ?? classifyTdxInstrument(row.instrument_id);
      if (type === "index") return false;
      const ratio = Number(row.turnover) / Number(row.close) / Number(row.volume);
      return Number.isFinite(ratio) && ratio >= 50 && ratio <= 200;
    });
    const invalidOhlc = Number(overlayDb.prepare(`
      SELECT COUNT(*) AS count FROM daily_overlay
      WHERE low <= 0 OR high < low OR high < open OR high < close
        OR open <= 0 OR close <= 0
    `).get().count ?? 0);
    const currentTimestamp = currentCnDateTimestamp(this.nowProvider);
    const currentDayRows = Number(overlayDb.prepare(`
      SELECT COUNT(*) AS count FROM daily_overlay
      WHERE timestamp = ? AND source IN (${overlayPlaceholders})
    `).get(currentTimestamp, ...overlaySources).count ?? 0);
    const foreignRows = sourceRows
      .filter((row) => !isActiveOverlaySource(row.source, manifest))
      .reduce((sum, row) => sum + Number(row.row_count ?? 0), 0);
    return {
      checkedAt: now(),
      source: "tdx",
      overlay: {
        totalRows: sourceRows.reduce((sum, row) => sum + Number(row.row_count ?? 0), 0),
        bySource: sourceRows,
        foreignRows,
        currentDayRows,
      },
      anomalies: {
        volumeUnitMismatches: volumeUnitMismatches.length,
        volumeUnitSamples: volumeUnitMismatches.slice(0, 20).map((row) => ({
          instrumentId: row.instrument_id,
          timestamp: Number(row.timestamp),
          volume: Number(row.volume),
          turnover: Number(row.turnover),
          close: Number(row.close),
        })),
        invalidOhlc,
      },
    };
  }

  async scanDayTail(instrument, records, cache) {
    const target = path.resolve(this.root, instrument.relativePath);
    if (!target.startsWith(path.resolve(this.root) + path.sep)) return null;
    const saved = cache.data.get(target);
    if (saved) return saved;
    let handle;
    try {
      handle = await open(target, 'r');
      const {size} = await handle.stat();
      const bytes = Math.min(records, Math.floor(size / TDX_DAY_RECORD_SIZE)) * TDX_DAY_RECORD_SIZE;
      if (!bytes) return null;
      const buffer = Buffer.allocUnsafe(bytes);
      const {bytesRead} = await handle.read(buffer,0,bytes,size-bytes);
      if (bytesRead !== bytes) throw new Error(`${instrument.id} 日线文件读取不完整，请稍后重试`);
      if (cache.bytes + bytes <= 80 * 1024 * 1024) {
        cache.data.set(target,buffer);
        cache.bytes += bytes;
      }
      return buffer;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    } finally { await handle?.close(); }
  }

  async readScanWindow(options) {
    const file = await exists(this.overlayDbFile) ? this.overlayDbFile : null;
    return withScanOverlay(file, overlaySourcesForManifest(options.manifest), scanOverlay => this.scanWindow({...options, scanOverlay}));
  }

  scanLoader(manifest, records, scanOverlay, latestTimestamp) {
    const version = `${manifest.datasetVersion}:${records}`;
    if (this.scanCache?.version !== version || this.scanCache.manifest !== manifest || this.scanCache.until < Date.now()) {
      this.scanCache = {manifest,version,data:new Map(),bytes:0,until:Date.now()+300000};
    }
    const cache = this.scanCache;
    return async batch => Promise.all(batch.map(async instrument => {
      const buffer = await this.scanDayTail(instrument,records,cache);
      if (!buffer) return null;
      const merged = new Map(parseTdxDayBuffer(buffer, { instrumentId: instrument.id }).map((bar) => [bar.timestamp, bar]));
      if (scanOverlay) {
        for (const [timestamp, open, high, low, close, volume, turnover] of scanOverlay(instrument.id, latestTimestamp, records)) {
          merged.set(timestamp, { timestamp, open, high, low, close, volume, turnover });
        }
      }
      return [...merged.values()].sort((left, right) => left.timestamp - right.timestamp).slice(-records);
    }));
  }
}

async function scanLatest({ presets = [], filters = {}, limit = 100, sort = 'turnover', lookbackDays = 1, exchangeView = false } = {}) {
    lookbackDays = normalizeLiveScanLookbackDays(lookbackDays);
    const manifest = await this.getManifest();
    if (!manifest) throw new Error("请先完成 A 股全市场日线初始化");
    const stocks = manifest.instruments.filter((instrument) => instrument.assetType === 'stock' && (!instrument.state || instrument.state === 'listed') && !/^899\d{3}\.BJ$/.test(instrument.id));
    const latestTimestamp = stocks.reduce(
      (maximum, instrument) => Math.max(maximum, Number(instrument.lastTimestamp) || 0),
      0,
    );
    const clock = shanghaiClock(this.nowProvider ? +this.nowProvider() : Date.now());
    const today = Date.parse(clock.day + 'T00:00:00Z');
    let quotes = null;
    let coverage = '沪深北 · 本地正式日线';
    if (exchangeView && clock.weekday % 6 && clock.minutes >= 570 && latestTimestamp < today) {
      const ids = stocks.filter(i=>i.lastTimestamp === latestTimestamp).map(i=>i.id);
      quotes = await this.observations.get(ids,45000);
      const counts = ['SH','SZ','BJ'].map(m=>[...quotes.keys()].filter(id=>id.endsWith('.'+m)).length);
      if (!counts[0]) {
        const backup = await shStocks().catch(()=>new Map());
        for (const id of ids) if (backup.has(id)) { quotes.set(id,backup.get(id)); counts[0]++; }
      }
      if (!quotes.size) throw new Error('暂无可核验日期的当日快照，请改用正式日线');
      coverage = `快照 ${quotes.size}/${ids.length}（沪 ${counts[0]}、深 ${counts[1]}、北 ${counts[2]}）${quotes.size<ids.length ? ' · 部分覆盖' : ''}`;
    }
    if (quotes && clock.minutes === 780) coverage += ' · 复市首分钟，部分报价可能仍为午间值';
    const viewDate = quotes ? today : latestTimestamp;
    return this.readScanWindow({manifest, stocks, quotes, coverage, latestTimestamp, viewDate,
      presets, filters, limit, sort, lookbackDays});
  }

async function scanWindow({scanOverlay, manifest, stocks, quotes, coverage, latestTimestamp, viewDate,
    presets, filters, limit, sort, lookbackDays}) {
    const records = scanHistoryLength(presets, lookbackDays);
    const loadBatch = this.scanLoader(manifest, records, scanOverlay, latestTimestamp);
    let evaluated = 0;
    const matches = [];
    const tradingDates = new Set();
    const eligible = stocks.filter(i => (!quotes || quotes.has(i.id)) && Number(i.lastTimestamp) >= latestTimestamp - 3 * DAY_MS);
    let incompatible = 0, verifiedDividends = 0;
    let referenceBudget;
    for (let offset=0; offset<eligible.length; offset+=8) {
      const batch = eligible.slice(offset,offset+8);
      const series = await loadBatch(batch);
      for (const [index,instrument] of batch.entries()) {
      const candles = series[index];
      if (!candles) continue;
      const scanFilters = filters.excludeLimitUp
        ? { ...filters, limitUpRatio: cnPriceLimitRatio(instrument.id), priceTick: 0.01 }
        : filters;
      if (candles.at(-1)?.timestamp !== latestTimestamp) continue;
      if (quotes) {
        let q = quotes.get(instrument.id);
        if (this.references && snapshotJoin(candles.at(-1),q)==='reference') {
          referenceBudget ??= AbortSignal.timeout(4000);
          q = await this.references.verify(candles.at(-1),q,referenceBudget);
        }
        if (!mergeSnapshot(candles,q)) { incompatible++; continue; }
        if (q.cashDividend) verifiedDividends++;
      }
      evaluated++;
      for (const candle of candles) tradingDates.add(candle.timestamp);
      const match = screenRecentCandles(candles, presets, scanFilters, lookbackDays);
      if (!match || match.timestamp !== viewDate) continue;
      matches.push({
        instrumentId: instrument.id,
        symbol: instrument.symbol,
        name: instrument.name,
        market: "CN",
        ...match,
      });
    }
    }

    if (verifiedDividends) coverage += ` · 已核现金除息 ${verifiedDividends} 只`;
    if (incompatible) coverage += ` · 昨收或日期不符 ${incompatible} 只`;
    if (quotes && !evaluated) throw new Error('当日快照无法与本地上一交易日衔接，请先补齐已收盘日线或使用正式日线筛选');
    const results = restrictMatchesToMarketDays(matches, tradingDates, lookbackDays);
    const sortKey = sort === "change" ? "changePct" : sort === "volume" ? "averageVolume" : "averageTurnover";
    results.sort((left, right) => Number(right[sortKey]) - Number(left[sortKey]));
    const resultLimit = Number(limit);
    return {
      market: "CN",
      latestTimestamp: viewDate,
      lookbackDays,
      scannedCount: evaluated,
      universeCount: stocks.length,
      snapshotCount: quotes?.size ?? 0,
      coverage,
      matchedCount: results.length,
      results: resultLimit === 0
        ? results
        : results.slice(0, Math.min(500, Math.max(1, resultLimit || 100))),
    };
}
