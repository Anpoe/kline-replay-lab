import { readLocalDataJson } from "./localDataService";
import { inspectMarketSyncUpdate } from "./marketSyncService";
import { FX_INSTRUMENT_CATALOG, GOLD_INSTRUMENT_CATALOG } from "./fxDataContracts";

type DatabaseMarketRow = {
  market: string;
  instrumentCount: number;
  barCount: number;
  lastTimestamp: number | null;
};

type LocalInstrumentRow = {
  market?: unknown;
  barCount?: unknown;
  lastTimestamp?: unknown;
};

function marketCode(value: unknown) {
  const normalized = String(value ?? "").trim().toUpperCase();
  if (normalized === "A股") return "CN";
  if (normalized === "美股") return "US";
  if (normalized === "FOREX" || normalized === "外汇") return "FX";
  if (normalized === "METAL" || normalized === "黄金") return "GOLD";
  return normalized;
}

function finiteTimestamp(value: unknown) {
  const timestamp = Number(value);
  return Number.isFinite(timestamp) && timestamp > 0 ? timestamp : null;
}

function maxTimestamp(...values: Array<number | null | undefined>) {
  const finite = values.filter((value): value is number => value != null && Number.isFinite(value));
  return finite.length ? Math.max(...finite) : null;
}

function dateFromTimestamp(timestamp: number | null) {
  if (timestamp == null) return null;
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(timestamp));
}

async function readDatabaseMarketRows(db: D1Database) {
  // CN is owned by the BaoStock local service.  Legacy TDX/Tushare rows in
  // the application database must not make automatic update decisions.
  const result = await db.prepare(`SELECT i.market AS market,
      COUNT(DISTINCT i.id) AS instrumentCount,
      COALESCE(SUM(c.bar_count), 0) AS barCount,
      MAX(c.last_timestamp) AS lastTimestamp
    FROM instruments i
    JOIN candle_coverage c ON c.instrument_id = i.id
    WHERE c.bar_count > 0 AND c.source <> 'sample'
      AND UPPER(i.market) NOT IN ('CN', 'A股')
    GROUP BY i.market`).all<DatabaseMarketRow>();
  return result.results.map((row) => ({
    market: marketCode(row.market),
    instrumentCount: Number(row.instrumentCount ?? 0),
    barCount: Number(row.barCount ?? 0),
    lastTimestamp: finiteTimestamp(row.lastTimestamp),
  }));
}

async function readLocalCnSummary() {
  const response = await readLocalDataJson<{
    activeSource?: string;
    instruments?: LocalInstrumentRow[];
  }>("/instruments", 12_000);
  const status = await readLocalDataJson<{
    activeSource?: string;
    dataset?: {
      initialSource?: string | null;
      commonThrough?: number | null;
      incrementalSource?: string | null;
      includeCorporateActions?: boolean;
      corporateActions?: { enabled?: boolean } | null;
    } | null;
  }>("/tasks/current", 12_000);
  const unavailable = !Array.isArray(response?.instruments) || !status
    || (status.activeSource && status.activeSource !== response?.activeSource);
  const instruments = (response?.instruments ?? []).filter((item) => (
    marketCode(item.market) === "CN" && Number(item.barCount ?? 0) > 0
  ));
  const activeSource = String(response?.activeSource ?? "").toLowerCase();
  const dataset = status?.dataset;
  const incrementalSource = dataset?.incrementalSource
    ?? (activeSource === "baostock" ? "baostock" : activeSource === "tdx" ? "tdx-realtime" : null);
  return {
    source: response?.activeSource,
    unavailable,
    initialSource: dataset?.initialSource ?? null,
    incrementalSource,
    corporateActionsEnabled: typeof dataset?.includeCorporateActions === "boolean"
      ? dataset.includeCorporateActions
      : Boolean(dataset?.corporateActions?.enabled),
    instrumentCount: instruments.length,
    barCount: instruments.reduce((sum, item) => sum + Math.max(0, Number(item.barCount ?? 0)), 0),
    lastTimestamp: finiteTimestamp(dataset?.commonThrough) ?? maxTimestamp(...instruments.map((item) => finiteTimestamp(item.lastTimestamp))),
  };
}

async function latestClosedCnDate() {
  const result = await readLocalDataJson<{ latestClosedDate?: string; error?: string }>("/market/cn/status", 12_000);
  if (!result?.latestClosedDate) {
    return { date: null, error: result?.error ?? "无法连接本机 A 股交易日服务" };
  }
  return { date: result.latestClosedDate, error: null };
}

async function inspectCnUpdate(
  _row: DatabaseMarketRow | undefined,
  local: Awaited<ReturnType<typeof readLocalCnSummary>>,
) {
  const instrumentCount = local.instrumentCount;
  const barCount = local.barCount;
  const latestTimestamp = local.lastTimestamp;
  const existing = instrumentCount > 0 && barCount > 0;
  if (local.unavailable) {
    return {
      existing, configured: false, needsUpdate: false,
      latestDate: null, expectedLatestDate: null,
      reason: "暂时无法读取本地行情，请检查数据服务",
    };
  }
  if (!existing) {
    return {
      existing: false,
      configured: true,
      needsUpdate: false,
      latestDate: null,
      expectedLatestDate: null,
      reason: "A 股尚无可更新的本地历史数据",
    };
  }
  const incrementalSource = String(local.incrementalSource ?? "").trim().toLowerCase();
  if (incrementalSource === "none") {
    return {
      existing: true,
      configured: true,
      needsUpdate: false,
      latestDate: dateFromTimestamp(latestTimestamp),
      expectedLatestDate: null,
      reason: "初始化方案未设置日线增量来源，已跳过自动更新",
    };
  }
  if (incrementalSource === 'tdx-package' && latestTimestamp) {
    // A morning run must still return deferred, or the daily lease swallows the close check.
    const sh = new Date(Date.now() + 8 * 3600_000);
    const today = Date.UTC(sh.getUTCFullYear(), sh.getUTCMonth(), sh.getUTCDate());
    const target = today - (sh.getUTCDay() === 0 ? 2 : sh.getUTCDay() === 6 ? 1 : 0) * 86400000;
    if ((sh.getUTCHours() >= 15 || target !== today) && latestTimestamp === target) {
      return { existing: true, configured: true, needsUpdate: false,
        latestDate: dateFromTimestamp(target), expectedLatestDate: dateFromTimestamp(target),
        reason: '完整包已含目标日记录，不重复下载；如需重新校验可手动更新' };
    }
  }
  if (incrementalSource === "tdx-realtime" || incrementalSource === "tdx-package") {
    return {
      existing: true,
      configured: true,
      needsUpdate: true,
      latestDate: dateFromTimestamp(latestTimestamp),
      expectedLatestDate: null,
      reason: incrementalSource === "tdx-package"
        ? "收盘后重新下载通达信官方完整日线包（不复权）"
        : `通达信在线增量补齐已收盘日线${local.corporateActionsEnabled ? "，并维护权息信息" : ""}`,
    };
  }
  try {
    const provider = await latestClosedCnDate();
    if (!provider.date) {
      return {
        existing: true,
        configured: false,
        needsUpdate: false,
        latestDate: dateFromTimestamp(latestTimestamp),
        expectedLatestDate: null,
        reason: provider.error ?? "无法确认最近 A 股交易日，已跳过自动更新",
      };
    }
    const latestDate = dateFromTimestamp(latestTimestamp);
    const needsUpdate = !latestDate || latestDate < provider.date;
    const sourceLabel = incrementalSource === "tushare"
      ? "Tushare"
      : incrementalSource === "baostock"
        ? "BaoStock"
        : "当前日线来源";
    return {
      existing: true,
      configured: true,
      needsUpdate,
      latestDate,
      expectedLatestDate: provider.date,
      recheckAfterClose: incrementalSource === 'tushare',
      reason: needsUpdate
        ? `${sourceLabel} 增量数据截至 ${latestDate ?? "未知日期"}，最近完整交易日为 ${provider.date}`
        : `${sourceLabel} 已覆盖最近完整交易日 ${provider.date}`,
    };
  } catch {
    return {
      existing: true,
      configured: false,
      needsUpdate: false,
      latestDate: dateFromTimestamp(latestTimestamp),
      expectedLatestDate: null,
      reason: "无法连接本机数据服务检查交易日，已跳过自动更新",
    };
  }
}

async function inspectFxUpdates(
  rows: Array<{ instrumentId: string; lastTimestamp: number | null }>,
  marketLabel = "外汇",
) {
  const pairs = [] as Array<{
    pairId: string;
    latestTimestamp: number | null;
    providerLatestTimestamp: number | null;
    needsUpdate: boolean;
    error?: string;
  }>;
  if (!rows.length) {
    return {
      existing: false,
      configured: true,
      needsUpdate: false,
      duePairIds: [] as string[],
      pairs,
      reason: `${marketLabel}尚无可更新的历史数据`,
    };
  }
  // Dukascopy publishes completed UTC days rather than a reliable latest
  // quote endpoint. Let each task perform its own date-bounded no-op check;
  // this keeps automatic updates independent of credential probes.
  const duePairIds = rows.map((row) => row.instrumentId);
  for (const row of rows) {
    pairs.push({
      pairId: row.instrumentId,
      latestTimestamp: row.lastTimestamp,
      providerLatestTimestamp: null,
      needsUpdate: true,
    });
  }
  return {
    existing: true,
    configured: true,
    needsUpdate: duePairIds.length > 0,
    duePairIds,
    pairs,
    reason: `${marketLabel}每日由 Dukascopy 检查最近完整交易日，任务会跳过未完成或无新数据的日期`,
  };
}

export async function inspectExistingMarkets(db: D1Database) {
  const [databaseRows, localCn] = await Promise.all([
    readDatabaseMarketRows(db),
    readLocalCnSummary(),
  ]);
  const byMarket = new Map(databaseRows.map((row) => [row.market, row]));
  const marketRows = await db.prepare(`SELECT i.id AS instrumentId, i.market AS market, MAX(c.last_timestamp) AS lastTimestamp
    FROM instruments i
    JOIN candle_coverage c ON c.instrument_id = i.id
    WHERE UPPER(i.market) IN ('FX', 'FOREX', 'GOLD', 'METAL')
      AND c.bar_count > 0 AND c.source <> 'sample'
    GROUP BY i.id, i.market`).all<{ instrumentId: string; market: string; lastTimestamp: number | null }>();
  const fxRows = marketRows.results.filter((row) => marketCode(row.market) === "FX");
  const goldRows = marketRows.results.filter((row) => marketCode(row.market) === "GOLD");

  const [cn, us, fx, gold] = await Promise.all([
    inspectCnUpdate(byMarket.get("CN"), localCn),
    inspectMarketSyncUpdate(db),
    inspectFxUpdates(
      fxRows.map((row) => ({
        instrumentId: String(row.instrumentId),
        lastTimestamp: finiteTimestamp(row.lastTimestamp),
      })),
    ),
    inspectFxUpdates(
      goldRows.map((row) => ({
        instrumentId: String(row.instrumentId),
        lastTimestamp: finiteTimestamp(row.lastTimestamp),
      })),
      "黄金",
    ),
  ]);
  return {
    checkedAt: new Date().toISOString(),
    markets: { CN: cn, US: us, FX: fx, GOLD: gold },
    fxCatalogCount: FX_INSTRUMENT_CATALOG.length,
    goldCatalogCount: GOLD_INSTRUMENT_CATALOG.length,
  };
}
