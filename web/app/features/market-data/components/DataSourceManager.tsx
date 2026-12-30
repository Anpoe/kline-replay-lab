"use client";

import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  CircleCheck,
  CloudDownload,
  Database,
  FileArchive,
  HardDrive,
  Pause,
  Play,
  RefreshCw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cnQuickPlan, cnRebuildPlan } from '../cnQuickPlan';
import { MarketDataClearPanel } from "./MarketDataClearPanel";
import {
  DEFAULT_FX_CURRENCY_PAIRS,
  DEFAULT_GOLD_INSTRUMENTS,
  FxDataControlPanel,
  type FxDataControlAction,
  type FxDataTask,
  type FxQualitySummary,
} from "./FxDataControlPanel";
import { acceptsMarketDataResponse, normalizeMarketDataError } from "../marketDataController";
import type { DataMarket } from "../marketDataContracts";
import {
  createMarketDataGateway,
  createMarketDataStorageGateway,
} from "../marketDataGateway";
import {
  isMarketSyncTerminalStatus,
  shouldRefreshMarketSyncJobs,
} from "../../../lib/marketSyncWorkerCoordinator.ts";
import { chooseUsSyncMode } from "../marketDataMode.ts";
import { TIMEFRAME_IDS, timeframeLabel as catalogTimeframeLabel, type TimeframeId } from "../../../lib/timeframeCatalog";

// The worker route remains the polling transport behind marketDataGateway: /api/data-jobs/market/sync/worker.

type DownloadProviderId = "tushare" | "alpaca";
type ProviderId = DownloadProviderId | "baostock" | "tdxquant" | "dukascopy";
type Provider = {
  id: ProviderId;
  name: string;
  market: string;
  configured: boolean;
  supportedTimeframes: string[];
};
type DownloadJob = {
  id: string;
  provider: DownloadProviderId;
  instrumentId: string;
  vendorSymbol: string;
  instrumentName: string;
  market: string;
  timeframe: string;
  startDate: string;
  endDate: string;
  status: "queued" | "running" | "paused" | "completed" | "failed" | "no_data" | "superseded" | "cancelled";
  insertedCount: number;
  qualityReportJson: string;
  lastError?: string;
  syncRunId?: string | null;
  syncBatchId?: string | null;
  feed?: "sip" | "iex" | null;
  attemptCount?: number;
  terminalReason?: string | null;
  updatedAt: string;
};
type DownloadJobSummary = {
  total: number;
  queued: number;
  running: number;
  paused: number;
  completed: number;
  failed: number;
  insertedCount: number;
};
type LegacyUsDataSummary = {
  needsRebuild: boolean;
  instrumentCount: number;
  barCount: number;
  firstTimestamp?: number | null;
  lastTimestamp?: number | null;
};
type JobRunResult = {
  status: DownloadJob["status"];
  insertedCount: number;
};
type MarketSyncStatus = {
  run: {
    id: string;
    mode: "initialize" | "update" | "repair";
    status: "queued" | "running" | "paused" | "completed" | "completed_with_errors" | "failed" | "cancelled";
    feed: "sip" | "iex";
    totalSymbols: number;
    completedSymbols: number;
    failedSymbols: number;
    totalBatches: number;
    completedBatches: number;
    insertedCount: number;
    skippedSymbols: number;
    lastError?: string | null;
    updatedAt: string;
  };
  currentBatch?: {
    batchNo: number;
    symbolCount: number;
    startDate: string;
    endDate: string;
    sessionCount: number;
    estimatedPoints: number;
    attemptCount: number;
    insertedCount: number;
    lastError?: string | null;
  } | null;
  pendingBatches: number;
  runningBatches: number;
  failedBatches: number;
};
type LocalDataTask = {
  storage?: string;
  id: string;
  status: "queued" | "running" | "paused" | "completed" | "failed";
  stage: "waiting" | "cataloging" | "downloading" | "verifying" | "extracting" | "adjusting" | "weekly-ready" | "completed";
  message: string;
  error?: string | null;
  progress: {
    downloadedBytes: number;
    totalBytes: number;
    processedFiles: number;
    totalFiles: number;
    indexedInstruments: number;
    adjustmentProcessed?: number;
    adjustmentTotal?: number;
    adjustmentRows?: number;
    adjustmentMissing?: number;
    totalInstruments?: number;
    processedInstruments?: number;
    receivedBars?: number;
    acceptedBars?: number;
    insertedBars?: number;
    correctedBars?: number;
    unchangedBars?: number;
    skippedInstruments?: number;
    invalidBars?: number;
  };
  plan?: {
    assets?: string[];
    includeDelisted?: boolean;
    historyRange?: "all" | "20y" | "10y";
    keepRawPackage?: boolean;
    adjustmentType?: "qfq" | "hfq" | "none" | "provider-defined";
    source?: string;
    initialSource?: string;
    provider?: string;
    cnIncrementalSource?: string;
    incrementalSource?: string;
    includeCorporateActions?: boolean;
  };
  updatedAt: string;
};
type LocalDatasetStatus = {
  storage?: string;
  instrumentCount?: number;
  quality?: { status: 'accepted' | 'restricted'; held: number; noTrade: number };
  catalogCoverage?: { named: number; day: number; latest: number; latestNamed: number };
  source?: string | null;
  initialSource?: string | null;
  incrementalSource?: string | null;
  includeCorporateActions?: boolean;
  adjustmentType?: "qfq" | "hfq" | "none" | "provider-defined";
  adjustmentStatus?: "pending" | "building" | "ready" | "not-adjusted";
  adjustmentSource?: string | null;
  adjustmentUpdatedAt?: string | null;
  factorCount?: number;
  corporateActions?: {
    enabled?: boolean;
    lastCompletedAt?: string | null;
    eventCount?: number;
    checkedInstruments?: number;
    coverage?: string;
    task?: {
      status?: "queued" | "running" | "paused" | "completed" | "failed";
      total?: number;
      processed?: number;
      failed?: Array<{ instrumentId?: string; error?: string }>;
      message?: string;
      error?: string | null;
      skipped?: number;
    } | null;
  } | null;
};
type CatalogTask = {
  candidates?: {id:string; name:string}[];
  id: string;
  status: "running" | "paused" | "completed" | "failed";
  processed: number;
  total: number;
  resolved: number;
  message: string;
  error?: string | null;
};
type CnMaintenanceTask = {
  stage?: string;
  atomic?: boolean;
  publication?: 'accepted' | 'restricted';
  coverageWarning?: string;
  id: string;
  kind?: "tdx-realtime-daily-maintenance" | "tdx-native-gap-repair" | "tushare-cn-daily-maintenance" | string;
  source?: string;
  mode: "incremental" | "repair";
  status: "queued" | "running" | "paused" | "completed" | "failed";
  message: string;
  error?: string | null;
  deferred?: boolean;
  writeCompleted?: boolean;
  assets?: string[];
  nextDateIndex: number;
  progress: {
    downloadedBytes?: number;
    totalBytes?: number;
    processedFiles?: number;
    totalFiles?: number;
    processedDates: number;
    totalDates: number;
    receivedRows: number;
    acceptedRows: number;
    insertedBars: number;
    correctedBars: number;
    unchangedBars: number;
    factorRows?: number;
    ignoredRows: number;
    invalidRows: number;
    processedInstruments?: number;
    totalInstruments?: number;
    skippedInstruments?: number;
  };
  updatedAt: string;
};
type SetupView = "welcome" | "quick" | "advanced" | "manager";
type AdvancedSetup = {
  cnMarket: boolean;
  usMarket: boolean;
  stocks: boolean;
  indices: boolean;
  funds: boolean;
  convertibleBonds: boolean;
  includeDelisted: boolean;
  minimumTimeframe: TimeframeId;
  historyRange: "all" | "20y" | "10y";
  cnInitialSource: "baostock" | "tdxquant" | "tdx-zip" | "tushare";
  cnIncrementalSource: "baostock" | "tushare" | "tdxquant" | "tdx-realtime" | "tdx-package" | "none";
  usSource: "none" | "alpaca";
  keepRawPackage: boolean;
  includeCorporateActions: boolean;
};

const defaultAdvancedSetup: AdvancedSetup = {
  cnMarket: true,
  usMarket: false,
  stocks: true,
  indices: true,
  funds: false,
  convertibleBonds: false,
  includeDelisted: true,
  minimumTimeframe: "1d",
  historyRange: "all",
  cnInitialSource: "tdx-zip",
  cnIncrementalSource: "tdx-realtime",
  usSource: "none",
  keepRawPackage: false,
  includeCorporateActions: false,
};


function statusLabel(status: DownloadJob["status"]) {
  return {
    queued: "等待下载",
    running: "下载中",
    paused: "已暂停",
    completed: "已完成",
    failed: "失败",
    no_data: "无数据",
    superseded: "已被替换",
    cancelled: "已取消",
  }[status];
}

function isDukascopyRateLimited(message: string) {
  return /HTTP\s*429|Too Many Requests/i.test(message);
}

function timeframeLabel(value: AdvancedSetup["minimumTimeframe"]) {
  if (value === "5m") return `${catalogTimeframeLabel(value)}（自动生成 M15、M30、H1、H4、D1、W1、MN）`;
  if (value === "1h") return `${catalogTimeframeLabel(value)}（自动生成 H4、D1、W1、MN）`;
  if (value === "1d") return `${catalogTimeframeLabel(value)}（自动生成 W1、MN）`;
  return catalogTimeframeLabel(value);
}

function initialSourceLabel(value: string | null | undefined) {
  if (value === "baostock") return "BaoStock 前复权日线";
  if (value === "tushare") return "Tushare daily 不复权日线";
  if (value === "tdxquant") return "TdxQuant 日线";
  return "通达信官方日线包不复权";
}

function incrementalSourceLabel(value: string | null | undefined) {
  if (value === "baostock") return "BaoStock 前复权";
  if (value === "tushare") return "Tushare 分类增量（不复权）";
  if (value === "tdxquant") return "TdxQuant";
  if (value === "tdx-package") return "通达信每日完整包（不复权）";
  if (value === "none") return "未设置增量";
  return "通达信在线增量（不复权）";
}

function cnAssetScopeLabel(assets?: string[]) {
  const labels: Record<string, string> = {
    stock: "A 股股票",
    index: "交易所指数",
    fund: "场内基金",
    "convertible-bond": "可转债",
    other: "其他品种",
  };
  const selected = (Array.isArray(assets) ? assets : [])
    .map((asset) => labels[asset])
    .filter(Boolean);
  return selected.length ? selected.join("、") : "已保存品种范围";
}

const DIRECT_SETUP_TIMEFRAMES = new Set<TimeframeId>(["5m", "1h", "1d"]);

function SetupProgress({ step }: { step: number }) {
  return (
    <div className="setup-progress" aria-label={`高级自定义第 ${step} 步，共 4 步`}>
      {["市场与品种", "周期与范围", "数据来源", "确认方案"].map((label, index) => (
        <div className={index + 1 <= step ? "active" : ""} key={label}>
          <span>{index + 1 < step ? <Check size={12} /> : index + 1}</span>
          <small>{label}</small>
        </div>
      ))}
    </div>
  );
}

export function DataSourceManager({
  market,
  hasData = false,
  onDataChanged,
  onOpenSettings,
}: {
  market: DataMarket;
  hasData?: boolean;
  onDataChanged?: (market: DataMarket) => void | Promise<void>;
  onOpenSettings?: () => void;
}) {
  const [providers, setProviders] = useState<Provider[]>([]);
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [jobSummary, setJobSummary] = useState<DownloadJobSummary>({
    total: 0,
    queued: 0,
    running: 0,
    paused: 0,
    completed: 0,
    failed: 0,
    insertedCount: 0,
  });
  const [marketNotices, setMarketNotices] = useState<Record<DataMarket, string>>({ CN: "", US: "", FX: "", GOLD: "" });
  const [marketSync, setMarketSync] = useState<MarketSyncStatus | null>(null);
  const [legacyUsData, setLegacyUsData] = useState<LegacyUsDataSummary | null>(null);
  const [marketSyncBusy, setMarketSyncBusy] = useState(false);
  const [setupView, setSetupView] = useState<SetupView>(market === "CN" ? "welcome" : "manager");
  const [setupOpenedByUser, setSetupOpenedByUser] = useState(false);
  const [localTask, setLocalTask] = useState<LocalDataTask | null>(null);
  const [localDataset, setLocalDataset] = useState<LocalDatasetStatus | null>(null);
  // Restore the task screen after a reload even before the first dataset exists.
  // Existing data should choose the manager as the initial view, but must not
  // prevent the user from reopening the initialization wizard afterwards.
  const effectiveSetupView: SetupView = market !== "CN"
    ? "manager"
    : (hasData || localTask || localDataset) && !setupOpenedByUser && setupView === "welcome"
      ? "manager"
      : setupView;
  const [advancedStep, setAdvancedStep] = useState(1);
  const [advanced, setAdvanced] = useState<AdvancedSetup>(defaultAdvancedSetup);
  const [savedPlan, setSavedPlan] = useState<Record<string, unknown> | null>(null);
  const [localServiceError, setLocalServiceError] = useState("");
  const [initializationStatus, setInitializationStatus] = useState<"idle" | "starting" | "failed">("idle");
  const initializationPendingRef = useRef(false);
  const [catalogTask, setCatalogTask] = useState<CatalogTask | null>(null);
  const [cnMaintenanceTask, setCnMaintenanceTask] = useState<CnMaintenanceTask | null>(null);
  const [fxTask, setFxTask] = useState<FxDataTask | null>(null);
  const [fxQuality, setFxQuality] = useState<FxQualitySummary | null>(null);
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);
  const [corporateActionsBusy, setCorporateActionsBusy] = useState(false);
  const [localServiceAvailable, setLocalServiceAvailable] = useState(true);
  const aliveRef = useRef(true);
  const marketSyncLoopRef = useRef<string | null>(null);
  const fxTaskLoopRef = useRef<string | null>(null);
  const localServiceAvailableRef = useRef(true);
  const activeMarketRef = useRef(market);
  const marketDataGateway = useMemo(
    () => createMarketDataGateway((input, init) => fetch(input, init)),
    [],
  );
  const marketDataStorageGateway = useMemo(
    () => createMarketDataStorageGateway(
      typeof window === "undefined"
        ? {
            getItem: () => null,
            setItem: () => undefined,
            removeItem: () => undefined,
          }
        : window.localStorage,
    ),
    [],
  );

  const applySavedPlan = useCallback((stored: Record<string, unknown> | null) => {
    if (!stored) {
      setSavedPlan(null);
      return;
    }
    setSavedPlan(stored);
    if (stored.kind === "advanced") {
      setAdvanced((current) => {
        const restored = Object.fromEntries(Object.keys(defaultAdvancedSetup).map((key) => [
          key,
          stored[key] ?? current[key as keyof AdvancedSetup],
        ])) as AdvancedSetup;
        if (restored.cnInitialSource === "tdx-zip"
          && !["none", "tushare", "tdx-package", "tdx-realtime"].includes(restored.cnIncrementalSource)) {
          restored.cnIncrementalSource = "tdx-realtime";
        }
        if (restored.cnInitialSource === "baostock"
          && !["none", "baostock"].includes(restored.cnIncrementalSource)) {
          restored.cnIncrementalSource = "baostock";
        }
        if (restored.cnInitialSource === "tushare") {
          restored.cnInitialSource = 'tdx-zip';
          restored.cnIncrementalSource = "tushare";
        }
        if (restored.cnInitialSource === "tdxquant") {
          restored.cnIncrementalSource = "tdxquant";
        }
        return { ...current, ...restored };
      });
    }
    setSetupView("manager");
  }, []);

  useEffect(() => {
    activeMarketRef.current = market;
  }, [market]);

  const setNotice = useCallback((message: string) => {
    setMarketNotices((current) => current[market] === message
      ? current
      : { ...current, [market]: message });
  }, [market]);
  const notice = marketNotices[market];
  const notifyDataChanged = useCallback(() => {
    if (activeMarketRef.current !== market) return;
    onDataChanged?.(market);
  }, [market, onDataChanged]);

  const loadProviders = useCallback(async () => {
    try {
      const data = await marketDataGateway.loadProviders<{ providers: Provider[] }>();
      setProviders(data.providers);
    } catch {
      // Keep the previous provider state while the settings endpoint is unavailable.
    }
  }, [marketDataGateway]);

  const loadJobs = useCallback(async () => {
    const requestMarket = market;
    try {
      const data = await marketDataGateway.loadJobs<{
        jobs: DownloadJob[];
        summary?: Partial<DownloadJobSummary>;
        legacy?: LegacyUsDataSummary | null;
      }>(requestMarket);
      if (!acceptsMarketDataResponse(activeMarketRef.current, requestMarket)) return;
      setJobs(data.jobs);
      setLegacyUsData(requestMarket === "US" && data.legacy
        ? {
            needsRebuild: Boolean(data.legacy.needsRebuild),
            instrumentCount: Number(data.legacy.instrumentCount ?? 0),
            barCount: Number(data.legacy.barCount ?? 0),
            firstTimestamp: data.legacy.firstTimestamp == null ? null : Number(data.legacy.firstTimestamp),
            lastTimestamp: data.legacy.lastTimestamp == null ? null : Number(data.legacy.lastTimestamp),
          }
        : null);
      setJobSummary({
        total: Number(data.summary?.total ?? 0),
        queued: Number(data.summary?.queued ?? 0),
        running: Number(data.summary?.running ?? 0),
        paused: Number(data.summary?.paused ?? 0),
        completed: Number(data.summary?.completed ?? 0),
        failed: Number(data.summary?.failed ?? 0),
        insertedCount: Number(data.summary?.insertedCount ?? 0),
      });
    } catch {
      // A stale job list is safer than clearing the active market's task state.
    }
  }, [market, marketDataGateway]);

  const loadMarketSync = useCallback(async (runId?: string) => {
    if (market !== "US") return null;
    const requestMarket = market;
    try {
      const data = await marketDataGateway.loadMarketSync<{
        run?: MarketSyncStatus["run"] | null;
        currentBatch?: MarketSyncStatus["currentBatch"];
        pendingBatches?: number;
        runningBatches?: number;
        failedBatches?: number;
      }>(runId);
      if (!acceptsMarketDataResponse(activeMarketRef.current, requestMarket)) return null;
      if (!data.run) {
        setMarketSync(null);
        return null;
      }
      const next: MarketSyncStatus = {
        run: data.run,
        currentBatch: data.currentBatch ?? null,
        pendingBatches: Number(data.pendingBatches ?? 0),
        runningBatches: Number(data.runningBatches ?? 0),
        failedBatches: Number(data.failedBatches ?? 0),
      };
      setMarketSync(next);
      return next;
    } catch {
      return null;
    }
  }, [market, marketDataGateway]);

  const loadLocalTask = useCallback(async () => {
    try {
      const data = await marketDataGateway.loadLocalTask<{
        available?: boolean;
        task?: LocalDataTask | null;
        dataset?: LocalDatasetStatus | null;
        error?: string;
      }>();
      const available = Boolean(data.available);
      const recovered = !localServiceAvailableRef.current && available;
      localServiceAvailableRef.current = available;
      setLocalServiceAvailable(available);
      setLocalTask(data.task ?? null);
      setLocalDataset(data.dataset ?? null);
      setLocalServiceError(available ? "" : data.error ?? "");
      return { available, recovered, initialized: data.task?.status === "completed" };
    } catch (error) {
      localServiceAvailableRef.current = false;
      setLocalServiceAvailable(false);
      setLocalTask(null);
      setLocalDataset(null);
      setLocalServiceError(error instanceof Error && error.message
        ? error.message
        : "本机数据服务未启动。请关闭当前窗口后重新启动本地控制面板。");
      return { available: false, recovered: false, initialized: false };
    }
  }, [marketDataGateway]);

  const restorePackageSelection = () => {
    if (localDataset?.incrementalSource !== "tdx-package") return;
    setAdvanced(value => ({
      ...value,
      cnMarket: true,
      minimumTimeframe: "1d",
      cnInitialSource: "tdx-zip",
      cnIncrementalSource: "tdx-package",
    }));
  };

  const loadCatalogTask = useCallback(async () => {
    try {
      const data = await marketDataGateway.loadCatalogTask<{ catalogTask?: CatalogTask | null }>();
      const task = data.catalogTask ?? null;
      setCatalogTask(task);
      return task;
    } catch {
      // 本机数据服务不可用时由主状态卡统一提示。
      return null;
    }
  }, [marketDataGateway]);

  const loadCnMaintenanceTask = useCallback(async () => {
    try {
      const data = await marketDataGateway.loadCnMaintenanceTask<{ maintenanceTask?: CnMaintenanceTask | null }>();
      const task = data.maintenanceTask ?? null;
      setCnMaintenanceTask(task);
      return task;
    } catch {
      return null;
    }
  }, [marketDataGateway]);

  const loadFxTask = useCallback(async () => {
    if (market !== "FX" && market !== "GOLD") return null;
    try {
      const pairId = market === "GOLD" ? "XAUUSD.GOLD" : undefined;
      const data = await marketDataGateway.loadFxTask<{ task?: FxDataTask | null; qualitySummary?: FxQualitySummary | null }>(pairId, undefined, market);
      if (activeMarketRef.current !== market) return null;
      const task = data.task ?? null;
      setFxTask(task);
      setFxQuality(data.qualitySummary ?? task?.quality ?? null);
      return task;
    } catch {
      return null;
    }
  }, [market, marketDataGateway]);

  useEffect(() => {
    aliveRef.current = true;
    const timer = window.setTimeout(() => {
      const stored = marketDataStorageGateway.loadOnboardingPlan<Record<string, unknown>>();
      if (stored) applySavedPlan(stored);
      void Promise.all([
        loadProviders(),
        loadJobs(),
        loadMarketSync(),
        loadLocalTask(),
        loadCatalogTask(),
        loadCnMaintenanceTask(),
        loadFxTask(),
      ]);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      aliveRef.current = false;
    };
  }, [applySavedPlan, loadCatalogTask, loadCnMaintenanceTask, loadFxTask, loadJobs, loadLocalTask, loadMarketSync, loadProviders, marketDataStorageGateway]);

  useEffect(() => {
    if (market !== "CN" || !localTask || !["queued", "running"].includes(localTask.status)) return;
    const timer = window.setInterval(() => {
      void loadLocalTask().then(({ initialized }) => {
        if (initialized) { void loadCnMaintenanceTask(); void loadCatalogTask(); }
        notifyDataChanged();
      });
    }, 900);
    return () => window.clearInterval(timer);
  }, [loadCnMaintenanceTask, loadCatalogTask, loadLocalTask, localTask, market, notifyDataChanged]);

  useEffect(() => {
    if (market !== "CN") return;
    const timer = window.setInterval(() => {
      void loadLocalTask().then((result) => {
        if (result.recovered) notifyDataChanged();
      });
    }, 4000);
    return () => window.clearInterval(timer);
  }, [loadLocalTask, market, notifyDataChanged]);

  useEffect(() => {
    if (market !== "CN" || catalogTask?.status !== "running") return;
    const timer = window.setInterval(() => {
      void loadCatalogTask().then((task) => {
        if (task?.status === "completed") { void loadLocalTask(); notifyDataChanged(); }
      });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [catalogTask, loadCatalogTask, loadLocalTask, market, notifyDataChanged]);

  useEffect(() => {
    if (market !== "CN" || !cnMaintenanceTask || !["queued", "running"].includes(cnMaintenanceTask.status)) return;
    const timer = window.setInterval(() => {
      void loadCnMaintenanceTask().then((task) => {
        if (task?.status === "completed") {
          if (task.source === "tdx-package" || task.atomic) { void loadLocalTask(); void loadCatalogTask(); }
          notifyDataChanged();
        }
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cnMaintenanceTask, loadCnMaintenanceTask, loadLocalTask, loadCatalogTask, market, notifyDataChanged]);

  useEffect(() => {
    const reload = () => {
      void loadProviders();
    };
    window.addEventListener("provider-settings-updated", reload);
    return () => window.removeEventListener("provider-settings-updated", reload);
  }, [loadProviders]);

  const configured = useMemo(
    () => Object.fromEntries(providers.map((provider) => [provider.id, provider.configured])) as Partial<Record<ProviderId, boolean>>,
    [providers],
  );
  const marketJobs = useMemo(
    () => jobs.filter((job) => job.market === market),
    [jobs, market],
  );
  const usStarted = market === "US" && (jobSummary.total > 0 || Boolean(marketSync));
  const usPending = market === "US" && marketSync
    ? Math.max(0, marketSync.run.totalSymbols - marketSync.run.completedSymbols - marketSync.run.failedSymbols)
    : market === "US"
      ? jobSummary.queued + jobSummary.running + jobSummary.paused
      : 0;
  const usRemaining = usPending + (market === "US" && !marketSync ? jobSummary.failed : 0);
  const usNeedsRebuild = market === "US" && Boolean(legacyUsData?.needsRebuild);
  const usInitialized = market === "US"
    && !usNeedsRebuild
    && ((marketSync?.run.status === "completed" && marketSync.run.failedSymbols === 0)
      || (!marketSync && usStarted && usRemaining === 0));

  const saveSetupPlan = (plan: Record<string, unknown>, message: string) => {
    marketDataStorageGateway.saveOnboardingPlan(plan);
    setSavedPlan(plan);
    setNotice(message);
    setSetupOpenedByUser(false);
    setSetupView("manager");
  };

  const startLocalInitialization = async (
    saved: Record<string, unknown>,
    plan: Record<string, unknown>,
  ) => {
    if (initializationPendingRef.current) return;
    initializationPendingRef.current = true;
    setInitializationStatus("starting");
    setNotice("正在准备训练数据，请稍候……");
    try {
      const result = await marketDataGateway.startLocalInitialization<{ task?: LocalDataTask; error?: string }>(plan);
      if (!result.task) throw new Error(result.error ?? "初始化任务创建失败");
      let planSaved = true;
      try {
        marketDataStorageGateway.saveOnboardingPlan(saved);
      } catch {
        planSaved = false;
      }
      setSavedPlan(saved);
      setLocalTask(result.task);
      if (result.task.status === "completed") void loadCnMaintenanceTask();
      setLocalServiceAvailable(true);
      setLocalServiceError("");
      setNotice(planSaved
        ? "初始化任务已开始。关闭网页不会丢失进度；再次打开后可以继续查看。"
        : "初始化任务已开始，但浏览器未能保存方案。请在数据维护页查看进度，无需重复启动。");
      setInitializationStatus("idle");
      setSetupOpenedByUser(false);
      setSetupView("manager");
    } catch (error) {
      setInitializationStatus("failed");
      setNotice(`初始化启动未确认：${normalizeMarketDataError(error, "暂时无法启动任务")}。请检查数据服务状态后重试；当前选择已保留。`);
    } finally {
      initializationPendingRef.current = false;
    }
  };

  const updateLocalTask = async (action: "pause" | "resume") => {
    try {
      const result = await marketDataGateway.localTaskAction<{ task?: LocalDataTask; error?: string }>(action);
      if (!result.task) throw new Error(result.error ?? "任务操作失败");
    setLocalTask(result.task ?? null);
    setNotice(action === "pause" ? "任务已请求暂停，当前进度会保留。" : "任务已继续。");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "任务操作失败");
    }
  };

  const removeLocalTaskRecord = async () => {
    if (!window.confirm("移除这条初始化任务记录？已经导入的行情文件会保留。")) return;
    try {
      await marketDataGateway.removeLocalTask(false);
      setLocalTask(null);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "移除初始化任务失败");
    }
  };

  const refreshCatalog = async () => {
    setNotice("正在启动中文名称目录更新；期间仍可继续使用训练功能。");
    try {
      const result = await marketDataGateway.localTaskAction<{ catalogTask?: CatalogTask; error?: string }>("catalog-refresh");
      if (!result.catalogTask) throw new Error(result.error ?? "名称目录更新启动失败");
      setCatalogTask(result.catalogTask);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "名称目录更新启动失败");
    }
  };

  const updateCnMaintenance = async (
    action: "start" | "pause" | "resume",
    mode: "incremental" | "repair" | "switch-package" | "switch-tushare" | "switch-tdx" = "incremental",
  ) => {
    if (action === "start" && mode !== 'switch-tdx' && mode !== "switch-package" && !incrementalEnabled) {
      setNotice("初始化方案未设置日线增量来源，当前不能执行每日更新或缺口修复。");
      return;
    }
    if (action === "start") {
      const prompt = mode === 'switch-tdx'
        ? '保留现有日线，后续使用非官方通达信在线接口补缺。无需安装客户端，不自动重下完整包。确认切换？'
        : mode === 'switch-tushare'
        ? '改用 Tushare 分类增量？保留已有历史，仅更新股票、指数和 ETF，不含其他基金和可转债。请确认各类接口权限。切换不验证权限，失败不会自动下载完整包。'
        : mode === "switch-package"
        ? "立即下载通达信官方完整日线包？成功后改为每次更新都重新下载完整包（不复权），会增加流量和临时磁盘占用。每日定时执行需开启自动更新。"
        : dailyPackage
          ? "重新下载通达信官方完整日线包？导入成功后替换本地不复权日线。"
          : localUsesBaoStock
        ? mode === "incremental"
          ? "系统将回查最近 30 个自然日，使用 BaoStock 自动补齐漏掉的前复权日线并校正已有数据。确定开始吗？"
          : "系统将回查最近 30 个自然日，使用 BaoStock 修复 A 股前复权日线缺口；停牌和休市不会造数据。确定开始吗？"
        : localIncrementalSource === "tushare"
          ? mode === "incremental"
            ? "系统将按股票、指数、ETF 分别请求 Tushare 已收盘日线；其他基金不会更新。确定开始吗？"
            : "系统将使用初始化方案绑定的 Tushare daily 回查最近 30 个自然日并修复缺口，不会混入通达信或 BaoStock。确定开始吗？"
        : mode === "incremental"
          ? "系统将从每个品种最后一根完整日线之后继续，更新至最近一个已收盘交易日，并核对近 30 天的缺失日线；未收盘的当天不会写入。确定开始吗？"
          : "系统将回查最近 30 个自然日，使用通达信历史日线补齐和校正 A 股不复权日线缺口；周末、节假日和停牌不会造数据。确定开始吗？";
      if (!window.confirm(prompt)) return;
    }
    setMaintenanceBusy(true);
    setNotice(action === "pause"
      ? "正在安全暂停 A 股维护任务……"
      : mode === 'switch-tdx' ? '正在切换至通达信在线增量……'
      : mode === 'switch-tushare' ? '正在切换至 Tushare 分类增量……'
      : mode === "switch-package" || dailyPackage || (action === "resume" && packageTask)
        ? "正在准备通达信官方完整日线包……"
        : mode === "repair"
        ? "正在建立最近 30 日缺口回查任务……"
        : localUsesBaoStock
          ? "正在建立 BaoStock 每日增量任务……"
          : localIncrementalSource === "tushare"
            ? "正在建立 Tushare 每日增量任务……"
            : "正在准备通达信完整日线增量任务……");
    try {
      const result = await marketDataGateway.cnMaintenanceAction<{
        maintenanceTask?: CnMaintenanceTask | null;
        error?: string;
      }>(action, mode, 30);
      const switched = mode === 'switch-tdx' || mode === 'switch-tushare';
      setCnMaintenanceTask(switched ? null : result.maintenanceTask ?? null);
      if (result.maintenanceTask?.status === 'completed' && (switched || result.maintenanceTask.source === 'tdx-package')) await loadLocalTask();
      setNotice(action === "pause" && !packageTask
        ? result.maintenanceTask?.atomic ? '已暂停，未提交的行情已丢弃，继续时重新检查。' : "任务已暂停，已经写入的日期和游标均已保存。"
        : result.maintenanceTask?.message ?? "任务已开始。");
      if (result.maintenanceTask?.status === "completed") notifyDataChanged();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "A 股维护任务操作失败");
    } finally {
      setMaintenanceBusy(false);
    }
  };

  const updateCorporateActions = async (action: "start" | "pause" | "resume") => {
    setCorporateActionsBusy(true);
    try {
      const result = await marketDataGateway.corporateActionsAction<{
        corporateActions?: LocalDatasetStatus["corporateActions"];
        error?: string;
      }>(action);
      if (!result.corporateActions) throw new Error(result.error ?? "权息维护操作失败");
      setLocalDataset((current) => current ? { ...current, includeCorporateActions: true, corporateActions: result.corporateActions } : current);
      setNotice(action === "start"
        ? "权息信息任务已开始，会在后台逐步完成。"
        : action === "pause" ? "权息信息任务已暂停。" : "权息信息任务已继续。"
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "权息维护操作失败");
    } finally {
      setCorporateActionsBusy(false);
    }
  };

  const runJob = async (id: string): Promise<JobRunResult> => {
    setNotice("正在分批下载并校验 K 线，可以随时暂停。");
    try {
      while (aliveRef.current) {
        const result = await marketDataGateway.runDownloadJob<{
          status?: DownloadJob["status"];
          complete?: boolean;
          insertedCount?: number;
          error?: string;
        }>(id);
        await loadJobs();
        if (result.complete || result.status === "paused" || result.status === "completed") {
          const finalStatus = result.status ?? (result.complete ? "completed" : "queued");
          setNotice(finalStatus === "paused"
            ? "任务已暂停，下载游标和已导入数据均已保存。"
            : `下载完成，累计处理 ${Number(result.insertedCount ?? 0).toLocaleString()} 根 K 线。`);
          notifyDataChanged();
          return {
            status: finalStatus,
            insertedCount: Number(result.insertedCount ?? 0),
          };
        }
        await new Promise((resolve) => window.setTimeout(resolve, 180));
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "下载失败");
      await loadJobs();
      return { status: "failed", insertedCount: 0 };
    }
    return { status: "paused", insertedCount: 0 };
  };

  const refreshCnMarket = async () => {
    if ((!localTask || localTask.status !== "completed") && !localDataset) {
      setNotice("请先完成 A 股全市场日线初始化。");
      return;
    }
    const source = localDataset?.initialSource
      ?? localTask?.plan?.initialSource
      ?? localTask?.plan?.source
      ?? (localDataset?.source?.startsWith("tdx") ? "tdx-zip" : "baostock");
    if (!['baostock', 'tdx-zip'].includes(source)) {
      setNotice(`当前初始化来源为${initialSourceLabel(source)}，本机暂不支持用其他来源替换全量历史数据。`);
      return;
    }
    const usesBaoStock = source === "baostock";
    const incrementalSource = localDataset?.incrementalSource
      ?? localTask?.plan?.cnIncrementalSource
      ?? localTask?.plan?.incrementalSource
      ?? (usesBaoStock ? 'baostock' : 'tdx-package');
    if (!window.confirm(usesBaoStock
      ? "重新从 BaoStock 拉取 A 股前复权历史数据？新任务会替换现有 BaoStock A 股数据。"
      : "重新从通达信官方日线包拉取 A 股数据？行情价格保持不复权，原有 BaoStock 数据不会被删除。")) return;
    setNotice(usesBaoStock
      ? "正在创建 BaoStock A 股市场更新任务；训练数据会统一切换到新版本。"
      : "正在创建通达信 A 股市场更新任务；行情价格保持不复权。"
    );
    try {
      await marketDataGateway.removeLocalTask(false);
    } catch {
      setNotice("无法重置上一条更新任务，请重新启动本地网页版后再试。");
      return;
    }
    setLocalTask(null);
    const saved = savedPlan ?? { ...cnRebuildPlan(usesBaoStock ? 'baostock' : 'tdx').saved, createdAt: new Date().toISOString() };
    await startLocalInitialization(saved, {
      assets: localTask?.plan?.assets ?? ["stock", "index"],
      includeDelisted: localTask?.plan?.includeDelisted ?? true,
      historyRange: localTask?.plan?.historyRange ?? "all",
      keepRawPackage: localTask?.plan?.keepRawPackage ?? false,
      includeCorporateActions: localDataset?.includeCorporateActions
        ?? localTask?.plan?.includeCorporateActions
        ?? false,
      source,
      provider: usesBaoStock ? "baostock" : "tdx",
      adjustmentType: usesBaoStock ? "qfq" : "none",
      cnIncrementalSource: incrementalSource,
    });
  };

  const runMarketSync = useCallback(async (runId: string) => {
    if (marketSyncLoopRef.current === runId) return;
    marketSyncLoopRef.current = runId;
    setMarketSyncBusy(true);
    let networkFailures = 0;
    let lastJobsRefreshAt = Date.now();
    try {
      while (aliveRef.current) {
        let data: {
          run?: MarketSyncStatus["run"];
          currentBatch?: MarketSyncStatus["currentBatch"];
          pendingBatches?: number;
          runningBatches?: number;
          failedBatches?: number;
          error?: string;
        } | null = null;
        try {
          data = await marketDataGateway.marketSyncWorker<{
            run?: MarketSyncStatus["run"];
            currentBatch?: MarketSyncStatus["currentBatch"];
            pendingBatches?: number;
            runningBatches?: number;
            failedBatches?: number;
            error?: string;
          }>(runId);
        } catch (error) {
          networkFailures += 1;
          setNotice(error instanceof Error ? error.message : "美股批次执行网络失败，正在等待后重试");
          if (networkFailures >= 5) break;
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          continue;
        }
        if (!data?.run) {
          networkFailures += 1;
          setNotice(data?.error ?? "美股批次执行失败，正在等待后重试");
          if (networkFailures >= 5) break;
          await new Promise((resolve) => window.setTimeout(resolve, 1500));
          continue;
        }
        networkFailures = 0;
        const next: MarketSyncStatus = {
          run: data.run,
          currentBatch: data.currentBatch ?? null,
          pendingBatches: Number(data.pendingBatches ?? 0),
          runningBatches: Number(data.runningBatches ?? 0),
          failedBatches: Number(data.failedBatches ?? 0),
        };
        setMarketSync(next);
        const title = next.run.mode === "initialize"
          ? "美股历史初始化"
          : next.run.mode === "repair"
            ? "美股缺口修复"
            : "美股最新日线更新";
        const failed = next.run.failedSymbols
          ? "，失败 " + next.run.failedSymbols.toLocaleString() + " 个"
          : "";
        setNotice(title + "：" +
          next.run.completedSymbols.toLocaleString() + " / " +
          next.run.totalSymbols.toLocaleString() + " 个品种，完成 " +
          next.run.completedBatches.toLocaleString() + " / " +
          next.run.totalBatches.toLocaleString() + " 批，写入 " +
          next.run.insertedCount.toLocaleString() + " 根 K 线" + failed);
        const terminal = isMarketSyncTerminalStatus(next.run.status);
        if (!terminal && shouldRefreshMarketSyncJobs(next.run.status, lastJobsRefreshAt, Date.now())) {
          lastJobsRefreshAt = Date.now();
          try {
            await loadJobs();
          } catch {
            // A status update must continue even if the auxiliary job list is offline.
          }
        }
        if (terminal) {
          notifyDataChanged();
          break;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
    } finally {
      marketSyncLoopRef.current = null;
      setMarketSyncBusy(false);
      try {
        await loadMarketSync(runId);
      } catch {
        // Keep the persisted run resumable even when the final refresh is offline.
      }
      try {
        await loadJobs();
      } catch {
        // The next status poll can refresh the job list after a transient failure.
      }
    }
  }, [loadJobs, loadMarketSync, marketDataGateway, notifyDataChanged, setNotice]);

  const syncUsMarket = async (mode: "initialize" | "update" | "repair") => {
    if (!configured.alpaca) {
      setNotice("请先进入“设置 → 数据”配置 Alpaca 免费账户密钥。");
      return;
    }
    const message = mode === "initialize"
      ? usNeedsRebuild
        ? `检测到 ${legacyUsData?.instrumentCount.toLocaleString() ?? "部分"} 个品种只有未复权数据。现有数据会保留，系统将重新下载 Alpaca 全复权历史；任务可能较多，可以随时暂停，确定继续吗？`
        : "初始化会读取 Alpaca 的活跃可交易美股目录，并从 2016 年开始批量下载 SIP/IEX 全复权日线。任务可能较多，可以随时暂停，确定继续吗？"
      : mode === "repair"
        ? "扫描并修复历史缺口：服务端会检查每个品种断档以来的缺失交易日并按批次补全。确定继续吗？"
        : "每日增量更新：默认倒查最近 7 天，服务端会根据缺失交易日和 URL 长度自动计算批量。不会删除旧训练快照，确定继续吗？";
    if (!window.confirm(message)) return;
    try {
    setMarketSyncBusy(true);
    setNotice(mode === "initialize"
      ? "正在创建可恢复的美股历史初始化任务……"
      : "正在创建可恢复的美股最新日线任务……");
    const result = await marketDataGateway.startMarketSync<{
      run?: MarketSyncStatus["run"];
      currentBatch?: MarketSyncStatus["currentBatch"];
      pendingBatches?: number;
      runningBatches?: number;
      failedBatches?: number;
      error?: string;
    }>("US", mode);
    if (!result.run) {
      setMarketSyncBusy(false);
      setNotice(result.error ?? "美股同步任务创建失败");
      return;
    }
    const created: MarketSyncStatus = {
      run: result.run,
      currentBatch: result.currentBatch ?? null,
      pendingBatches: Number(result.pendingBatches ?? 0),
      runningBatches: Number(result.runningBatches ?? 0),
      failedBatches: Number(result.failedBatches ?? 0),
    };
    setMarketSync(created);
    try {
      await loadJobs();
    } catch {
      // The worker can start even when the auxiliary list refresh is offline.
    }
    void runMarketSync(created.run.id);
    return;
    } catch (error) {
      setMarketSyncBusy(false);
      setNotice(error instanceof Error ? error.message : "美股同步任务创建失败");
    }

  };

  const controlUsMarketSync = async (action: "pause" | "resume" | "cancel" | "retry") => {
    const runId = marketSync?.run.id;
    if (!runId) return;
    setMarketSyncBusy(true);
    try {
      const result = await marketDataGateway.marketSyncAction<{ run?: MarketSyncStatus["run"]; error?: string }>(runId, action);
      if (!result.run) throw new Error(result.error ?? "美股同步任务操作失败");
      await loadMarketSync(runId);
      if (action === "resume" || action === "retry") void runMarketSync(runId);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "美股同步任务操作失败");
      setMarketSyncBusy(false);
    }
  };

  useEffect(() => {
    const run = market === "US" ? marketSync?.run : null;
    if (!run || !["queued", "running"].includes(run.status)) return;
    if (marketSyncLoopRef.current !== run.id) void runMarketSync(run.id);
  }, [market, marketSync?.run, runMarketSync]);

  const runFxTask = useCallback(async (taskId: string) => {
    if (fxTaskLoopRef.current === taskId) return;
    fxTaskLoopRef.current = taskId;
    let failures = 0;
    let retryDelayMs = 250;
    try {
      while (aliveRef.current) {
        try {
          const data = await marketDataGateway.runFxTask<{ task?: FxDataTask | null; error?: string }>(taskId);
          if (data.task) {
            setFxTask(data.task);
            setFxQuality(data.task.quality ?? null);
          }
          if (data.task && ["completed", "failed", "cancelled", "paused"].includes(data.task.status)) {
            setNotice(data.task.status === "failed" ? "行情更新未完成，请稍后点击“重试”。" : "");
            if (data.task.status === "completed") notifyDataChanged();
            break;
          }
          if (!data.task) {
            failures += 1;
            retryDelayMs = Math.min(30_000, 1_000 * 2 ** Math.min(failures - 1, 5));
            setNotice(`${data.error ?? `${market === "GOLD" ? "黄金" : "外汇"}任务请求暂时失败`}，${Math.ceil(retryDelayMs / 1_000)} 秒后自动重试（第 ${failures} 次）`);
          } else {
            if (failures) setNotice("");
            failures = 0;
            retryDelayMs = 250;
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : `${market === "GOLD" ? "黄金" : "外汇"}任务网络请求失败`;
          if (isDukascopyRateLimited(message)) {
            setNotice(`${message}，已暂停自动重试，请稍后点击“重试”。`);
            break;
          }
          failures += 1;
          retryDelayMs = Math.min(30_000, 1_000 * 2 ** Math.min(failures - 1, 5));
          setNotice(`${message}，${Math.ceil(retryDelayMs / 1_000)} 秒后自动重试（第 ${failures} 次）`);
        }
        await new Promise((resolve) => window.setTimeout(resolve, retryDelayMs));
      }
    } finally {
      fxTaskLoopRef.current = null;
      await loadFxTask();
    }
  }, [loadFxTask, market, marketDataGateway, notifyDataChanged, setNotice]);

  useEffect(() => {
    if ((market !== "FX" && market !== "GOLD") || !fxTask || !["queued", "running"].includes(fxTask.status)) return;
    if (fxTaskLoopRef.current !== fxTask.id) void runFxTask(fxTask.id);
  }, [fxTask, market, runFxTask]);

  // The /run request can stay open while Dukascopy downloads many daily
  // files. Read the persisted task separately so the UI reflects the claim,
  // stage, errors, and completion instead of remaining on the initial queued
  // snapshot until the long request returns.
  useEffect(() => {
    if ((market !== "FX" && market !== "GOLD") || !fxTask || !["queued", "running"].includes(fxTask.status)) return;
    const timer = window.setInterval(() => {
      void loadFxTask().then((task) => {
        if (task?.status === "completed") notifyDataChanged();
      });
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [fxTask, loadFxTask, market, notifyDataChanged]);

  const handleFxAction = async (action: FxDataControlAction) => {
    const data = await marketDataGateway.fxDataAction<{ task?: FxDataTask | null; error?: string }>(action);
    if (!data.task) throw new Error(data.error ?? "行情任务操作失败");
    setNotice("");
    setFxTask(data.task);
    setFxQuality(data.task.quality ?? null);
    if (action.type !== "task" || action.action === "resume" || action.action === "retry") void runFxTask(data.task.id);
  };

  const updateJob = async (job: DownloadJob, action: "pause" | "resume" | "retry") => {
    if (job.syncRunId) {
      setNotice("美股批量任务请使用市场同步面板操作");
      return;
    }
    await marketDataGateway.updateJob(job.id, action);
    await loadJobs();
    if (action !== "pause") void runJob(job.id);
  };

  const deleteJob = async (job: DownloadJob) => {
    if (job.syncRunId) {
      setNotice("美股批量任务不支持单独删除");
      return;
    }
    if (!window.confirm("只删除这条下载任务记录？已经导入的 K 线会保留。")) return;
    await marketDataGateway.deleteJob(job.id);
    await loadJobs();
  };

  const clearCurrentMarket = async () => {
    const requestMarket = market;
    const result = await marketDataGateway.clearMarketData(requestMarket);
    if (!result.cleared || result.market !== requestMarket) throw new Error("未能确认行情清空结果，请刷新后重试。");
    await onDataChanged?.(requestMarket);
    if (activeMarketRef.current !== requestMarket) return;
    setNotice("");
    setJobs([]);
    setJobSummary({ total: 0, queued: 0, running: 0, paused: 0, completed: 0, failed: 0, insertedCount: 0 });
    if (requestMarket === "CN") {
      setLocalTask(null);
      setLocalDataset(null);
      setCatalogTask(null);
      setCnMaintenanceTask(null);
      await Promise.all([loadLocalTask(), loadCatalogTask(), loadCnMaintenanceTask()]);
    } else if (requestMarket === "US") {
      marketSyncLoopRef.current = null;
      setMarketSync(null);
      setLegacyUsData(null);
      await Promise.all([loadJobs(), loadMarketSync()]);
    } else {
      fxTaskLoopRef.current = null;
      setFxTask(null);
      setFxQuality(null);
      await loadFxTask();
    }
  };
  const unifiedPreview = market === 'CN' && (localDataset?.storage === 'unified' || localTask?.storage === 'unified');
  const clearPanel = <MarketDataClearPanel key={market} market={market} onClear={clearCurrentMarket}
    onRebuild={market === "CN" ? () => { setSetupOpenedByUser(true); setSetupView("welcome"); } : undefined} />;

  if (effectiveSetupView === "welcome") {
    return (
      <section className="data-onboarding">
        <div className="onboarding-hero">
          <div>
            <span className="section-label">首次数据初始化</span>
            <h2>建立你的本地历史行情库</h2>
            <p>行情、训练和数据版本都保存在这台电脑。先选一种初始化方式，之后仍可随时调整。</p>
          </div>
          <div className="onboarding-storage">
            <HardDrive size={18} />
            <span><strong>约 560 MB / 次</strong><small>通达信完整包 · 请预留解压空间</small></span>
          </div>
        </div>

        <div className="onboarding-paths">
          <article className="onboarding-path recommended">
            <div className="path-badge"><Sparkles size={13} />推荐</div>
            <div className="path-icon"><CloudDownload size={25} /></div>
            <span>QUICK START</span>
            <h3>快速初始化</h3>
            <p>首次下载通达信官方完整包，后续按设置补齐已收盘日线。</p>
            <ul>
              <li><CircleCheck size={14} />沪深北股票、指数和场内基金</li>
              <li><CircleCheck size={14} />按所选数据源获取证券目录与名称</li>
              <li><CircleCheck size={14} />根据日线按需生成周线及月线</li>
              <li><CircleCheck size={14} />低占用锁定训练数据版本</li>
            </ul>
            <button className="primary-button" onClick={() => setSetupView("quick")}>
              查看推荐方案<ChevronRight size={16} />
            </button>
          </article>

          <article className="onboarding-path">
            <div className="path-icon"><SlidersHorizontal size={25} /></div>
            <span>ADVANCED</span>
            <h3>高级自定义</h3>
            <p>自行选择市场、品种、最小周期、历史范围以及每一类数据的来源。</p>
            <ul>
              <li><CircleCheck size={14} />可选 BaoStock 前复权，或通达信历史包搭配 Tushare 分类增量</li>
              <li><CircleCheck size={14} />支持不复权日线与可复权行情的不同来源</li>
              <li><CircleCheck size={14} />日线自动生成周线与月线</li>
              <li><CircleCheck size={14} />Alpaca 美股历史行情</li>
              <li><CircleCheck size={14} />本地完成数据连接与版本管理</li>
            </ul>
            <button className="ghost-button" onClick={() => {
              restorePackageSelection();
              setAdvancedStep(1);
              setSetupView("advanced");
            }}>
              开始自定义<ChevronRight size={16} />
            </button>
          </article>
        </div>

        <button className="onboarding-skip" onClick={() => saveSetupPlan(
          { kind: "existing", createdAt: new Date().toISOString() },
          "已进入现有数据管理；初始化向导可随时重新打开。",
        )}>
          已有数据，直接进入数据管理
        </button>
        {clearPanel}
      </section>
    );
  }

  if (effectiveSetupView === "quick") {
    const quickPlan = cnQuickPlan();
    return (
      <section className="data-onboarding setup-detail">
        <button className="setup-back" disabled={initializationStatus === "starting"} onClick={() => setSetupView("welcome")}><ArrowLeft size={15} />返回</button>
        <div className="setup-detail-head">
          <div>
            <span className="section-label">推荐初始化方案</span>
            <h2>通达信 · A 股不复权日线训练库</h2>
            <p>这是最少配置、最适合第一次使用的方案；分钟数据和美股可以以后补充。</p>
          </div>
          <div className="setup-ready"><ShieldCheck size={20} /><span><strong>通达信官方完整包</strong><small>首次手动初始化，后续按设置自动检查</small></span></div>
        </div>

        <div className="quick-plan-grid">
          <div><span>市场与品种</span><strong>沪深北股票、指数、场内基金</strong><small>包含当前上市及已退市股票</small></div>
          <div><span>历史范围</span><strong>全部可用历史</strong><small>避免随机训练出现幸存者偏差</small></div>
          <div><span>基础周期</span><strong>日线</strong><small>按日线生成周线和月线</small></div>
          <div><span>行情来源</span><strong>{quickPlan.saved.source}</strong><small>首次完整包，后续非官方通达信在线增量</small></div>
        </div>

        <div className="snapshot-explainer">
          <ShieldCheck size={20} />
          <div><strong>锁定训练数据版本</strong><p>第一次保存完整版本，后续更新只保存新增或修正的差异；不会为每场训练复制整套数据库，也不会常驻内存。</p></div>
          <span>推荐开启</span>
        </div>

        <p>自动更新沿用「设置 → 数据」中的现有计划。</p>
        <div className="setup-pipeline">
          {['下载官方完整包', '校验行情数据', '解析不复权日线', '写入本地日线库', '更新品种覆盖', '建立版本清单', '匹配中文名称'].map((item, index) => (
            <div key={item}><span>{index + 1}</span><strong>{item}</strong>{index < 6 && <ArrowRight size={14} />}</div>
          ))}
        </div>

        {initializationStatus !== "idle" && notice && <div className={initializationStatus === "failed" ? "task-error" : "status-banner"} role={initializationStatus === "failed" ? "alert" : "status"}>{notice}</div>}
        <div className="setup-actions">
          <button className="ghost-button" disabled={initializationStatus === "starting"} onClick={() => {
            setAdvanced(defaultAdvancedSetup);
            setAdvancedStep(1);
            setSetupView("advanced");
          }}><Settings2 size={15} />改用高级自定义</button>
          <button className="primary-button" disabled={initializationStatus === "starting"} aria-busy={initializationStatus === "starting"} onClick={() => {
            const saved = { ...quickPlan.saved, createdAt: new Date().toISOString() };
            void startLocalInitialization(saved, { ...quickPlan.request, storage: 'unified' });
          }}><CloudDownload size={15} />{initializationStatus === "starting" ? "正在启动初始化…" : "开始快速初始化"}</button>
        </div>
      </section>
    );
  }

  if (effectiveSetupView === "advanced") {
    const assets = [
      advanced.stocks && "A股股票",
      advanced.indices && "交易所指数",
      advanced.funds && "场内基金",
      advanced.convertibleBonds && "可转债",
    ].filter(Boolean).join("、") || "尚未选择";
    const intradaySetup = advanced.minimumTimeframe !== "1d";
    const supportsCorporateActions = advanced.cnMarket
      && !intradaySetup
      && ["tdx-zip", "tushare"].includes(advanced.cnInitialSource);
    return (
      <section className="data-onboarding setup-detail advanced-setup">
        <button className="setup-back" disabled={initializationStatus === "starting"} onClick={() => setSetupView("welcome")}><ArrowLeft size={15} />退出高级自定义</button>
        <div className="setup-detail-head">
          <div><span className="section-label">高级自定义</span><h2 title="凭证只在“设置 → 数据”中管理，这里仅选择每个来源负责什么数据。" tabIndex={0} aria-describedby="initialization-source-help">建立数据初始化方案</h2><span id="initialization-source-help" className="live-sr-only">凭证只在“设置 → 数据”中管理，这里仅选择每个来源负责什么数据。</span></div>
        </div>
        <SetupProgress step={advancedStep} />

        <div className="advanced-step-body">
          {advancedStep === 1 && (
            <>
              <div className="advanced-group">
                <div className="advanced-group-head"><strong>市场</strong><small>可以先完成 A 股，之后再追加美股。</small></div>
                <div className="choice-card-grid two">
                  <button className={advanced.cnMarket ? "selected" : ""} onClick={() => setAdvanced((value) => ({ ...value, cnMarket: !value.cnMarket }))}>
                    <span>{advanced.cnMarket && <Check size={14} />}</span><strong>A 股市场</strong><small>上海、深圳、北京</small>
                  </button>
                  <button className={advanced.usMarket ? "selected" : ""} onClick={() => setAdvanced((value) => ({ ...value, usMarket: !value.usMarket, usSource: !value.usMarket ? "alpaca" : "none" }))}>
                    <span>{advanced.usMarket && <Check size={14} />}</span><strong>美股市场</strong><small>使用 Alpaca 历史行情</small>
                  </button>
                </div>
              </div>
              {advanced.cnMarket && (
                <div className="advanced-group">
                  <div className="advanced-group-head"><strong>A 股品种</strong><small>选择要建立历史日线库的品种，数据来源在后续步骤设置。</small></div>
                  <div className="choice-card-grid">
                    {([
                      ["stocks", "A股股票", "训练主库"],
                      ["indices", "交易所指数", "大盘与行业参照"],
                      ["funds", "场内基金", "ETF、LOF 等"],
                      ["convertibleBonds", "可转债", "沪深京可转债"],
                    ] as const).map(([key, label, hint]) => (
                      <button key={key} className={advanced[key] ? "selected" : ""} onClick={() => setAdvanced((value) => ({ ...value, [key]: !value[key] }))}>
                        <span>{advanced[key] && <Check size={14} />}</span><strong>{label}</strong><small>{hint}</small>
                      </button>
                    ))}
                  </div>
                  <label className="setup-check"><input type="checkbox" checked={advanced.includeDelisted} onChange={(event) => setAdvanced((value) => ({ ...value, includeDelisted: event.target.checked }))} /><span><strong>包含退市和暂停上市股票</strong><small>推荐开启，避免训练样本出现幸存者偏差。</small></span></label>
                </div>
              )}
            </>
          )}

          {advancedStep === 2 && (
            <>
              <div className="advanced-group">
                <div className="advanced-group-head"><strong>最小时间周期</strong><small>更大的周期由最小周期在本地聚合生成。</small></div>
                <div className="choice-card-grid three">
                  {TIMEFRAME_IDS.map((value) => {
                    const available = DIRECT_SETUP_TIMEFRAMES.has(value);
                    const hint = !available
                      ? "当前初始化方案不提供此直接周期"
                      : value === "1d"
                      ? "复权口径取决于所选来源；周线、月线由本地生成"
                      : "TdxQuant 可提供分钟周期，并按服务地址选择复权口径";
                    return (
                      <button
                        key={value}
                        className={advanced.minimumTimeframe === value ? "selected" : ""}
                        disabled={!available}
                        onClick={() => setAdvanced((current) => ({
                          ...current,
                          minimumTimeframe: value,
                          cnInitialSource: value === "1d" ? (current.minimumTimeframe === '1d' ? current.cnInitialSource : 'tdx-zip') : "tdxquant",
                          cnIncrementalSource: value === "1d"
                            ? (current.minimumTimeframe === '1d' ? current.cnIncrementalSource : 'tdx-realtime')
                            : current.cnIncrementalSource === "none" ? "none" : "tdxquant",
                          includeCorporateActions: value === "1d" ? current.includeCorporateActions : false,
                        }))}
                      >
                        <span>{advanced.minimumTimeframe === value && <Check size={14} />}</span><strong>{catalogTimeframeLabel(value)}</strong><small>{hint}</small>
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="advanced-group">
                <div className="advanced-group-head"><strong>历史范围</strong><small>{intradaySetup ? `TdxQuant 按所选 ${catalogTimeframeLabel(advanced.minimumTimeframe)} 周期返回可复权行情。` : "按所选范围保留历史日线。"}</small></div>
                <div className="segmented-choice">
                  {([["all", "全部历史"], ["20y", "最近20年"], ["10y", "最近10年"]] as const).map(([value, label]) => (
                    <button key={value} className={advanced.historyRange === value ? "active" : ""} onClick={() => setAdvanced((current) => ({ ...current, historyRange: value }))}>{label}</button>
                  ))}
                </div>
              </div>
              <label className="setup-check"><input type="checkbox" checked={advanced.keepRawPackage} onChange={(event) => setAdvanced((value) => ({ ...value, keepRawPackage: event.target.checked }))} /><span><strong>导入后保留原始压缩包</strong><small>关闭可节省约 520 MB；数据版本复现不依赖原始 ZIP。</small></span></label>
            </>
          )}

          {advancedStep === 3 && (
            <div className="source-routing">
              <div className="source-routing-intro">
                <div>
                  <span className="section-label">数据来源</span>
                  <strong>选择首次建立和每日更新使用的行情来源</strong>
                </div>
                <small>不复权行情可以单独同步权息信息，用于在图表中识别分红和除权除息日期。</small>
              </div>
              {advanced.cnMarket && (
                <>
                  <label>{intradaySetup ? `首次 A 股完整${catalogTimeframeLabel(advanced.minimumTimeframe)}行情` : "首次 A 股完整日线"}
                    <select value={advanced.cnInitialSource} onChange={(event) => setAdvanced((value) => {
                      const cnInitialSource = event.target.value as AdvancedSetup["cnInitialSource"];
                      const cnIncrementalSource = cnInitialSource === "baostock"
                        ? value.cnIncrementalSource === "none" ? "none" : "baostock"
                        : cnInitialSource === "tushare"
                          ? "tushare"
                          : cnInitialSource === "tdxquant"
                            ? "tdxquant"
                            : 'tdx-realtime';
                      return {
                        ...value,
                        cnInitialSource,
                        cnIncrementalSource,
                        includeCorporateActions: ["tdx-zip", "tushare"].includes(cnInitialSource)
                          ? value.includeCorporateActions
                          : false,
                      };
                    })}>
                      {intradaySetup ? (
                        <option value="tdxquant">TdxQuant {catalogTimeframeLabel(advanced.minimumTimeframe)}（可复权，需本机服务地址）</option>
                      ) : (
                        <>
                          <option value="tdx-zip">通达信官方日线完整包（默认，不复权）</option>
                          <option value="baostock">BaoStock 前复权日线</option>
                          <option value="tdxquant">TdxQuant 前复权日线（需本机服务地址）</option>
                          {/* Tushare is an update source, not a full-history installer. */}
                        </>
                      )}
                    </select>
                  </label>
                  <label>{intradaySetup ? `${catalogTimeframeLabel(advanced.minimumTimeframe)} 增量更新` : "日线更新方式"}
                    <select title={advanced.cnIncrementalSource === "tdx-package" ? "首次和每日更新均使用通达信官方完整日线包，收盘后自动下载需开启自动更新。" : undefined} value={advanced.cnIncrementalSource} onChange={(event) => {
                      const cnIncrementalSource = event.target.value as AdvancedSetup["cnIncrementalSource"];
                      setAdvanced((value) => ({
                        ...value,
                        cnIncrementalSource,
                        cnInitialSource: cnIncrementalSource === "tdx-package" ? "tdx-zip" : value.cnInitialSource,
                      }));
                    }}>
                      {intradaySetup ? (
                        <option value="tdxquant">TdxQuant {catalogTimeframeLabel(advanced.minimumTimeframe)} 增量（可复权）</option>
                      ) : (
                        <>
                          {advanced.cnInitialSource === 'baostock' && <option value="baostock">BaoStock 前复权增量</option>}
                          {advanced.cnInitialSource === 'tdx-zip' && <option value="tdx-realtime">通达信在线增量（推荐，不复权）</option>}
                          <option value="tdx-package">{advanced.cnInitialSource === 'tdx-zip' ? '通达信完整包（临时兜底，不复权）' : '改用通达信完整包（首次日线同步切换为不复权）'}</option>
                          {['tdx-zip', 'tushare'].includes(advanced.cnInitialSource) && <option value="tushare">Tushare 分类增量（需配置）</option>}
                          {advanced.cnInitialSource === 'tdxquant' && <option value="tdxquant">TdxQuant 增量（可复权）</option>}
                        </>
                      )}
                      <option value="none">暂不自动维护日线</option>
                    </select>
                    {advanced.cnIncrementalSource === 'tdx-package' && <small>临时方案：每次更新重下约 560 MB。</small>}
                    {advanced.cnIncrementalSource === 'tdx-realtime' && <small>首次完整包，随后直连行情节点补已收盘日线。非官方接口，无需另装软件。自动检查在「设置 → 数据」开启。</small>}
                    {advanced.cnIncrementalSource === 'tushare' && <small>{configured.tushare ? '已配置密钥，积分待验证。' : '请在「设置 → 数据」保存 Token。'}股票 120、指数 2000、ETF 5000 积分。其他基金及可转债不更新。</small>}
                  </label>
                </>
              )}
              {advanced.usMarket && (
                <label>美股历史行情
                  <select value={advanced.usSource} onChange={(event) => setAdvanced((value) => ({ ...value, usSource: event.target.value as AdvancedSetup["usSource"] }))}>
                    <option value="alpaca">Alpaca Market Data</option>
                    <option value="none">暂不下载美股</option>
                  </select>
                </label>
              )}

              {supportsCorporateActions && (
                <div
                  className={`corporate-actions-option${advanced.includeCorporateActions ? " enabled" : ""}`}
                  role="group"
                  aria-label="权息信息设置"
                >
                  <div className="corporate-actions-option-icon"><Database size={17} /></div>
                  <div className="corporate-actions-option-copy">
                    <div className="corporate-actions-option-heading">
                      <strong>同步权息信息</strong>
                      <span className={advanced.includeCorporateActions ? "enabled" : ""}>
                        {advanced.includeCorporateActions ? "已开启" : "默认关闭"}
                      </span>
                    </div>
                    <p>同步分红、送转和除权除息信息，在图表对应日期显示标记；不会修改不复权行情价格。</p>
                  </div>
                  <button
                    type="button"
                    className={`corporate-actions-toggle${advanced.includeCorporateActions ? " active" : ""}`}
                    aria-label={advanced.includeCorporateActions ? "关闭权息信息同步" : "开启权息信息同步"}
                    aria-pressed={advanced.includeCorporateActions}
                    onClick={() => setAdvanced((value) => ({ ...value, includeCorporateActions: !value.includeCorporateActions }))}
                  >
                    <span className="corporate-actions-toggle-track"><span /></span>
                    {advanced.includeCorporateActions ? "已开启" : "开启"}
                  </button>
                </div>
              )}

              <div className="source-status-grid">
                <div className="ready"><CircleCheck size={16} /><span><strong>品种目录</strong><small>可用 · 自动匹配证券目录</small></span></div>
                {advanced.cnMarket && (intradaySetup ? (
                    <div className={configured.tdxquant ? "ready" : ""}><span className="status-dot" /><span><strong>TdxQuant</strong><small>{configured.tdxquant ? `${catalogTimeframeLabel(advanced.minimumTimeframe)} · 本机已配置 · 可复权` : `${catalogTimeframeLabel(advanced.minimumTimeframe)} · 需配置本机服务地址`}</small></span></div>
                ) : (
                  <>
                    <div className="ready"><CircleCheck size={16} /><span><strong>BaoStock</strong><small>{advanced.cnInitialSource === 'baostock' ? '已选 · 前复权日线' : '可选 · 前复权日线'}</small></span></div>
                    <div className="ready"><CircleCheck size={16} /><span><strong>通达信</strong><small>{advanced.cnInitialSource === 'tdx-zip' ? '已选 · 不复权日线' : '可选 · 不复权日线'}</small></span></div>
                    <div className={configured.tdxquant ? "ready" : ""}><span className="status-dot" /><span><strong>TdxQuant</strong><small>{configured.tdxquant ? "本机已配置 · 日线可复权" : "可配置 · 支持日线复权"}</small></span></div>
                  </>
                ))}
                {advanced.usMarket && <div className={configured.alpaca ? "ready" : ""}><span className="status-dot" /><span><strong>Alpaca</strong><small>{configured.alpaca ? "本机已配置 · 支持当前周期" : "尚未配置 · 支持当前周期"}</small></span></div>}
              </div>

              <button className="ghost-button source-settings-link" onClick={onOpenSettings}><Settings2 size={15} />前往数据</button>
            </div>
          )}

          {advancedStep === 4 && (
            <>
              <div className="plan-review">
                <div><span>市场</span><strong>{[advanced.cnMarket && "沪深京", advanced.usMarket && "美股"].filter(Boolean).join("＋") || "尚未选择"}</strong></div>
                <div><span>品种</span><strong>{advanced.cnMarket ? assets : "美股股票"}</strong></div>
                <div><span>最小周期</span><strong>{timeframeLabel(advanced.minimumTimeframe)}</strong></div>
                <div><span>历史范围</span><strong>{{ all: "全部历史", "20y": "最近20年", "10y": "最近10年" }[advanced.historyRange]}</strong></div>
                <div><span>A股数据来源</span><strong>{!advanced.cnMarket ? "不下载 A 股" : advanced.cnInitialSource === "baostock" ? "BaoStock 前复权日线" : advanced.cnInitialSource === "tdxquant" ? (advanced.minimumTimeframe === "1d" ? "TdxQuant 前复权日线（本机服务地址）" : `TdxQuant ${catalogTimeframeLabel(advanced.minimumTimeframe)}（可复权，本机服务地址）`) : advanced.cnInitialSource === "tushare" ? "Tushare daily（不复权）" : "通达信日线包（不复权）"}</strong></div>
                <div><span>复权口径</span><strong>{!advanced.cnMarket ? "—" : advanced.cnInitialSource === "baostock" || advanced.cnInitialSource === "tdxquant" ? (advanced.usMarket ? "A 股前复权 · 美股全复权" : "A 股前复权") : advanced.cnInitialSource === "tushare" || advanced.cnInitialSource === "tdx-zip" ? "A 股不复权" : "A 股按所选服务地址"}</strong></div>
                <div><span>日线更新方式</span><strong>{!advanced.cnMarket ? "—" : advanced.cnIncrementalSource === "baostock" ? "BaoStock 前复权" : advanced.cnIncrementalSource === "tdxquant" ? `TdxQuant ${intradaySetup ? catalogTimeframeLabel(advanced.minimumTimeframe) : "日线"} 可复权` : advanced.cnIncrementalSource === "tushare" ? "Tushare 不复权" : advanced.cnIncrementalSource === "tdx-package" ? incrementalSourceLabel(advanced.cnIncrementalSource) : advanced.cnIncrementalSource === "tdx-realtime" ? "通达信历史日线（不复权）" : "不设置"}</strong></div>
                <div><span>权息信息</span><strong>{supportsCorporateActions && advanced.includeCorporateActions ? "同步并在图表中标记" : "不建立"}</strong></div>
                <div><span>版本锁定</span><strong>开启 · 仅保存差异和被引用版本</strong></div>
              </div>
              {advanced.cnMarket && advanced.cnIncrementalSource === 'tushare' && <div className="setup-warning">首次仍下载通达信完整包。后续通过 Tushare 补齐已收盘日线，盘中报价单独刷新。请在「设置 → 数据」确认每日启动和 18:00 定时检查。</div>}
              {advanced.usMarket && advanced.usSource === "alpaca" && !configured.alpaca && (
                <div className="setup-warning">美股已选择 Alpaca，但尚未配置访问密钥。可以先完成 A 股初始化。</div>
              )}
              {advanced.cnMarket && advanced.cnInitialSource === "baostock" && (
                <div className="setup-warning">BaoStock 初始化直接返回前复权价格，适合直接开始训练。</div>
              )}
              {advanced.cnMarket && advanced.cnInitialSource === "tdxquant" && (
                <div className="setup-warning">{intradaySetup ? `TdxQuant ${catalogTimeframeLabel(advanced.minimumTimeframe)} 通过本机服务地址返回可复权行情；请先在“数据”完成服务地址配置。全历史初始化目前支持日线数据来源。` : "TdxQuant 日线通过本机服务地址返回前复权价格；请先在“数据”完成服务地址配置。全历史初始化可选择 BaoStock 或通达信日线包。"}</div>
              )}
              {supportsCorporateActions && (
                <div className="setup-warning">
                  当前保存的是不复权行情；{advanced.includeCorporateActions
                    ? "每日更新会保留原始价格，并在图表中标记分红和除权除息事件。"
                    : "权息信息默认关闭，如需图表标记可返回上一步开启。"}
                </div>
              )}
            </>
          )}
        </div>

        {initializationStatus !== "idle" && notice && <div className={initializationStatus === "failed" ? "task-error" : "status-banner"} role={initializationStatus === "failed" ? "alert" : "status"}>{notice}</div>}
        <div className="setup-actions">
          <button className="ghost-button" disabled={advancedStep === 1 || initializationStatus === "starting"} onClick={() => setAdvancedStep((value) => Math.max(1, value - 1))}><ArrowLeft size={15} />上一步</button>
          {advancedStep < 4 ? (
            <button className="primary-button" disabled={advancedStep === 1 && !advanced.cnMarket && !advanced.usMarket} onClick={() => setAdvancedStep((value) => Math.min(4, value + 1))}>下一步<ArrowRight size={15} /></button>
          ) : (
            <button className="primary-button" disabled={initializationStatus === "starting"} aria-busy={initializationStatus === "starting"} onClick={() => {
              const saved = { kind: "advanced", ...advanced, createdAt: new Date().toISOString() };
              if (advanced.cnMarket && advanced.minimumTimeframe === "1d" && ["baostock", "tdx-zip"].includes(advanced.cnInitialSource)) {
                const selectedAssets = [
                  advanced.stocks && "stock",
                  advanced.indices && "index",
                  advanced.funds && "fund",
                  advanced.convertibleBonds && "convertible-bond",
                ].filter(Boolean);
                void startLocalInitialization(saved, {
                  assets: selectedAssets,
                  includeDelisted: advanced.includeDelisted,
                  historyRange: advanced.historyRange,
                  keepRawPackage: advanced.keepRawPackage,
                  includeCorporateActions: supportsCorporateActions && advanced.includeCorporateActions,
                  source: advanced.cnInitialSource,
                  provider: advanced.cnInitialSource === "baostock" ? "baostock" : "tdx",
                  adjustmentType: advanced.cnInitialSource === "baostock" ? "qfq" : "none",
                  cnIncrementalSource: advanced.cnIncrementalSource,
                });
              } else if (advanced.cnMarket) {
                const message = advanced.cnInitialSource === "tdxquant"
                  ? `已保留 TdxQuant ${advanced.minimumTimeframe === "1d" ? "前复权日线" : `${catalogTimeframeLabel(advanced.minimumTimeframe)} 可复权`}方案；使用前请在数据中完成服务地址配置。`
                  : "已保留该自定义方案，可在数据维护页继续执行更新。";
                saveSetupPlan(
                  saved,
                  message,
                );
              } else {
                saveSetupPlan(
                  saved,
                  "高级初始化方案已保存。所选外部数据源可在下方创建下载任务。",
                );
              }
            }}><Check size={15} />{initializationStatus === "starting" ? "正在启动初始化…" : "保存并开始初始化"}</button>
          )}
        </div>
      </section>
    );
  }

  const marketCopy = {
    CN: {
      label: "A股",
      title: "A 股数据维护",
      description: unifiedPreview ? '管理 A 股正式日线，查看初始化、每日更新和待核状态。' : "管理 A 股历史行情和每日更新；全量、增量及缺口修复均遵循初始化方案绑定的数据来源。",
    },
    US: {
      label: "美股",
      title: "美股数据维护",
      description: "使用 Alpaca SIP/IEX 行情批量初始化活跃可交易美股，之后从每个品种最后日期继续更新。",
    },
    FX: {
      label: "外汇",
      title: "外汇数据维护",
      description: "外汇数据独立存放和管理，不与股票代码、任务或覆盖明细混排。",
    },
    GOLD: {
      label: "黄金",
      title: "黄金数据维护",
      description: "黄金与贵金属使用独立数据集，后续可接入专门的历史行情源。",
    },
  }[market];
  const catalogCoverage = localTask?.status === 'completed' ? localDataset?.catalogCoverage : undefined;
  const localInitialSource = localDataset?.initialSource
    ?? localTask?.plan?.initialSource
    ?? localTask?.plan?.source
    ?? (localDataset?.source?.toLowerCase().startsWith("tdx") ? "tdx-zip" : "baostock");
  const localIncrementalSource = localDataset?.incrementalSource
    ?? localTask?.plan?.cnIncrementalSource
    ?? localTask?.plan?.incrementalSource
    ?? (localInitialSource === "baostock" ? "baostock" : "tdx-realtime");
  const localUsesBaoStock = localInitialSource === "baostock";
  const incrementalEnabled = Boolean(localIncrementalSource && localIncrementalSource !== "none");
  const localCorporateActionsEnabled = localDataset?.includeCorporateActions
    ?? localTask?.plan?.includeCorporateActions
    ?? false;
  const localAdjustmentReady = localDataset?.adjustmentStatus === "ready" || localDataset?.adjustmentStatus === "not-adjusted";
  const localSourceTitle = `${initialSourceLabel(localInitialSource)}库`;
  const fullRefreshLabel = localUsesBaoStock
    ? "刷新 BaoStock 全量数据"
    : localInitialSource === "tdx-zip"
      ? "刷新通达信全量数据"
      : `刷新${initialSourceLabel(localInitialSource)}全量数据`;
  const corporateActions = localDataset?.corporateActions ?? null;
  const corporateTaskStatus = corporateActions?.task?.status;
  const corporateTaskBusy = corporateTaskStatus === "queued" || corporateTaskStatus === "running";
  const dailyPackage = localIncrementalSource === "tdx-package";
  const packageTask = cnMaintenanceTask?.source === "tdx-package";
  const packageProgress = packageTask ? cnMaintenanceTask.progress : null;
  const importing = Boolean(packageProgress?.totalFiles);
  const packageDone = (importing ? packageProgress?.processedFiles : packageProgress?.downloadedBytes) ?? 0;
  const packageTotal = (importing ? packageProgress?.totalFiles : packageProgress?.totalBytes) ?? 0;
  const nativeTdxMaintenance = cnMaintenanceTask?.kind === "tdx-realtime-daily-maintenance";
  const nativeTdxGapRepair = cnMaintenanceTask?.kind === "tdx-native-gap-repair";
  const tushareMaintenance = cnMaintenanceTask?.kind === "tushare-cn-daily-maintenance"
    || localIncrementalSource === "tushare";
  const nativeTdxMaintenanceDeferred = (nativeTdxMaintenance || packageTask)
    && cnMaintenanceTask?.status === "completed"
    && cnMaintenanceTask?.deferred === true;
  const instrumentScopedMaintenance = nativeTdxMaintenance || nativeTdxGapRepair || cnMaintenanceTask?.kind === "baostock-cn-daily-maintenance";
  const maintenanceLabel = incrementalSourceLabel(packageTask ? "tdx-package" : localIncrementalSource);
  const displayedPlanInitialSource = localDataset || localTask
    ? localInitialSource
    : String(savedPlan?.cnInitialSource ?? "");
  const displayedPlanIncrementalSource = localDataset || localTask
    ? localIncrementalSource
    : String(savedPlan?.cnIncrementalSource ?? "none");

  return (
    <section className="data-source-manager">
      <div className="data-source-head">
        <div>
          <span className="section-label">{marketCopy.label} · 真实历史行情</span>
          <h2>{marketCopy.title}</h2>
          <p>{marketCopy.description}</p>
        </div>
        <div className="data-source-head-actions">
          {market === "CN" && !unifiedPreview && <button type="button" className="ghost-button" onClick={() => {
            setSetupOpenedByUser(true);
            setSetupView("welcome");
          }}><SlidersHorizontal size={15} />初始化设置</button>}
          <CloudDownload size={24} />
        </div>
      </div>
      {clearPanel}

      {market === "CN" && savedPlan && (
        <div className="saved-data-plan">
          <FileArchive size={19} />
          <span>
            <strong>{savedPlan.kind === "quick" ? "推荐初始化方案" : savedPlan.kind === "advanced" ? "高级初始化方案" : "现有数据库模式"}</strong>
            <small>{savedPlan.kind === "quick" ? "沪深京 A 股全历史日线＋自动周线" : savedPlan.kind === "advanced" ? "已按自定义市场、周期和来源保存" : "保留并管理当前已有行情"}</small>
            {(savedPlan.kind === "advanced" || localDataset || localTask) && <small>
              全量：{initialSourceLabel(displayedPlanInitialSource)} · 增量：{incrementalSourceLabel(displayedPlanIncrementalSource)}
              {((localDataset || localTask) ? localCorporateActionsEnabled : savedPlan.includeCorporateActions) ? " · 权息同步已开启" : ""}
            </small>}
          </span>
          <button type="button" onClick={() => {
            setSetupOpenedByUser(true);
            restorePackageSelection();
            setSetupView(savedPlan.kind === "quick" && !dailyPackage ? "quick" : "advanced");
          }}>查看或修改</button>
        </div>
      )}

      {market === "CN" && (localTask || localDataset) && (
        <div className={`local-initialization-card ${localTask?.status ?? "idle"}`}>
          <div className="local-task-icon"><FileArchive size={20} /></div>
          <div className="local-task-copy">
            <span>{localSourceTitle}</span>
            <strong>{localTask
              ? {
                  queued: "等待开始",
                  running: localTask.stage === 'verifying' ? '正在核验历史行情'
                    : localTask.stage === 'downloading' && localTask.progress.totalBytes > 0 && localTask.progress.downloadedBytes < localTask.progress.totalBytes ? '正在下载通达信历史包'
                    : localTask.stage === "cataloging"
                    ? `正在读取 ${localUsesBaoStock ? "BaoStock" : "通达信"} 品种目录`
                    : localUsesBaoStock ? "正在拉取 BaoStock 前复权日线" : "正在导入通达信日线（不复权）",
                  paused: "已暂停",
                  completed: localAdjustmentReady ? "初始化完成，可拉取更新" : "需要处理",
                  failed: "需要处理",
                }[localTask.status]
              : localServiceAvailable ? "数据已建立，可继续维护" : "本机数据服务未启动"}</strong>
            <small>{catalogCoverage?.day ? `正式日线截至 ${new Date(catalogCoverage.day).toISOString().slice(0, 10)} · 目录 ${localDataset?.instrumentCount?.toLocaleString()} 个品种` : localTask?.error || localTask?.message || (localServiceAvailable
              ? localUsesBaoStock
                ? "从初始化设置开始，一次建立 BaoStock 全市场前复权日线，并在本地生成周线和月线。"
                : localCorporateActionsEnabled
                  ? "已保存通达信不复权日线；按初始化方案继续维护日线和权息信息。"
                  : "已保存通达信不复权日线；初始化方案未开启权息同步。"
              : localServiceError || "请关闭当前窗口后重新启动本地控制面板。")}</small>
            {localDataset?.quality?.status === 'restricted' && <small style={{whiteSpace:'normal',color:'#d4b965'}}>
              {localDataset.quality.held} 个品种待核：仅展示争议日前的行情，暂不参与筛选。
            </small>}
            {catalogCoverage && <small style={{ whiteSpace: 'normal', color: catalogCoverage.latestNamed === catalogCoverage.latest ? 'var(--muted)' : '#d4b965' }}>
              中文名称：最新交易日 {catalogCoverage.latestNamed.toLocaleString()} / {catalogCoverage.latest.toLocaleString()} · 含历史共 {catalogCoverage.named.toLocaleString()} / {localDataset?.instrumentCount?.toLocaleString()}
            </small>}
            {catalogTask?.status === 'completed' && !!catalogTask.candidates?.length && <small title={catalogTask.candidates.map(i=>`${i.id} ${i.name}`).join('\n')}>目录另有 {catalogTask.candidates.length} 个候选，未计入正式日线</small>}
            {catalogTask && (!catalogCoverage || catalogTask.status !== 'completed' || unifiedPreview || catalogTask.message.includes('部分来源不可用')) && <small className="catalog-task-status" style={{ whiteSpace: 'normal' }}>
              {catalogTask.error || catalogTask.message}
            </small>}
            {localTask && !catalogCoverage && (
              <div className="local-task-progress">
                <i style={{ width: `${localTask.status === "completed"
                  ? 100
                  : localTask.stage === 'downloading' && localTask.progress.totalBytes && localTask.progress.downloadedBytes < localTask.progress.totalBytes
                    ? localTask.progress.downloadedBytes / localTask.progress.totalBytes * 100
                  : localTask.progress.totalFiles
                    ? localTask.progress.processedFiles / localTask.progress.totalFiles * 100
                    : localTask.stage === "cataloging" ? 2 : 0}%` }} />
              </div>
            )}
          </div>
          {localTask && !catalogCoverage && (
            <div className="local-task-metrics">
              {localTask.stage === 'downloading' && localTask.progress.totalBytes > 0 && localTask.progress.downloadedBytes < localTask.progress.totalBytes
                ? <span><strong>{(localTask.progress.downloadedBytes / 1048576).toFixed(1)} / {(localTask.progress.totalBytes / 1048576).toFixed(1)}</strong><small>已下载 MB</small></span>
                : <span><strong>{localTask.progress.processedFiles.toLocaleString()} / {Number(localTask.progress.totalFiles ?? 0).toLocaleString()}</strong><small>已处理品种</small></span>}
              <span><strong>{localTask.progress.indexedInstruments.toLocaleString()}</strong><small>已写入品种</small></span>
            </div>
          )}
          <div className="local-task-actions">
            {!unifiedPreview && localDataset && localAdjustmentReady && !dailyPackage && <button disabled={catalogTask?.status === "running" || Boolean(localTask && ["queued", "running"].includes(localTask.status))} onClick={() => void refreshCnMarket()}><CloudDownload size={14} />{fullRefreshLabel}</button>}
            {localDataset && (unifiedPreview || localCorporateActionsEnabled) && !localUsesBaoStock && !corporateTaskBusy && corporateTaskStatus !== "paused" && corporateTaskStatus !== "failed" && <button disabled={corporateActionsBusy} onClick={() => void updateCorporateActions("start")}><Database size={14} />{corporateActions?.enabled ? "更新权息信息" : "建立权息信息"}</button>}
            {localDataset && localCorporateActionsEnabled && !localUsesBaoStock && corporateTaskBusy && <button className="danger" disabled={corporateActionsBusy} onClick={() => void updateCorporateActions("pause")}><Pause size={14} />暂停权息维护</button>}
            {localDataset && localCorporateActionsEnabled && !localUsesBaoStock && ["paused", "failed"].includes(corporateTaskStatus ?? "") && <button disabled={corporateActionsBusy} onClick={() => void updateCorporateActions("resume")}><Play size={14} />继续权息维护</button>}
            {(!unifiedPreview || localIncrementalSource !== 'tushare') && localTask?.status === "completed" && catalogTask?.status !== "running" && <button disabled={maintenanceBusy || ['queued','running'].includes(cnMaintenanceTask?.status ?? '')} onClick={() => void refreshCatalog()}><RefreshCw size={14} />{unifiedPreview ? '更新名称与新上市品种' : '更新中文名称'}</button>}
            {localTask?.status === "running" && <button onClick={() => void updateLocalTask("pause")}><Pause size={14} />暂停</button>}
            {(localTask?.status === "paused" || localTask?.status === "failed") && <button onClick={() => void updateLocalTask("resume")}><Play size={14} />继续</button>}
            {!unifiedPreview && localTask && !["running", "queued"].includes(localTask.status) && <button className="danger" onClick={() => void removeLocalTaskRecord()}><Trash2 size={14} />移除任务记录</button>}
          </div>
          {unifiedPreview && localDataset && <small>权息覆盖沪深北股票，由通达信提供，不改变原始日线。手动建立后，日线更新成功时自动检查，距上次完成至少 24 小时。暂停后需手动继续。</small>}
          {localDataset && localCorporateActionsEnabled && !localUsesBaoStock && corporateActions && (
            <small className="corporate-actions-status">
              权息信息：{corporateTaskBusy
                ? `${corporateActions.task?.processed ?? 0} / ${corporateActions.task?.total ?? 0} 个品种处理中`
                : corporateTaskStatus === "paused"
                  ? `${corporateActions.task?.message ?? "权息维护已暂停"}（已处理 ${corporateActions.task?.processed ?? 0} / ${corporateActions.task?.total ?? 0}，待重试 ${corporateActions.task?.failed?.length ?? 0}）`
                  : corporateTaskStatus === "failed"
                    ? `${corporateActions.task?.message ?? "部分品种更新失败，可重试"}（已处理 ${corporateActions.task?.processed ?? 0} / ${corporateActions.task?.total ?? 0}，失败 ${corporateActions.task?.failed?.length ?? 0}）`
                    : corporateActions.enabled
                      ? `已开启 · 已核对 ${Number(corporateActions.checkedInstruments ?? 0).toLocaleString()} 个品种 · ${Number(corporateActions.eventCount ?? 0).toLocaleString()} 条记录`
                      : "未开启"}
            </small>
          )}
        </div>
      )}

      {market === "CN" && localDataset && localAdjustmentReady && (
        <div className={`market-maintenance-card ${localServiceAvailable ? "ready" : ""} ${cnMaintenanceTask?.status === "failed" ? "failed" : ""}`}>
          <div className="market-maintenance-icon"><Database size={22} /></div>
          <div>
            <span>{localUsesBaoStock
              ? "BAOSTOCK · A 股前复权日线维护"
              : tushareMaintenance && !packageTask
                ? "TUSHARE · A 股不复权日线维护"
                : "通达信 · A 股正式日线"}</span>
            <strong>{cnMaintenanceTask
              ? {
                  queued: "等待开始",
                  running: packageTask ? "正在更新完整日线包" : cnMaintenanceTask.mode === "repair" ? "正在扫描并修复缺口" : "正在拉取每日增量",
                  paused: "维护任务已暂停",
                  completed: nativeTdxMaintenanceDeferred
                    ? "本次未执行（尚未收市）"
                    : cnMaintenanceTask.publication === 'restricted' ? '已更新，部分品种待核'
                    : cnMaintenanceTask.coverageWarning ? '已完成检查，行情覆盖不足'
                    : packageTask ? "完整包更新已完成" : cnMaintenanceTask.mode === "repair" ? "缺口回查已完成" : "每日增量已完成",
                  failed: "维护任务需要处理",
                }[cnMaintenanceTask.status]
              : !incrementalEnabled
                ? "初始化方案未设置增量来源"
                : localServiceAvailable ? dailyPackage ? "每日重新下载完整日线包" : unifiedPreview ? '可以进行每日增量' : "可以进行每日增量和缺口修复" : `本机 ${maintenanceLabel} 服务不可用`}</strong>
            {packageTask ? (
              <small>{cnMaintenanceTask.status === "failed"
                ? `${cnMaintenanceTask.error || cnMaintenanceTask.message} 原行情已保留，可继续维护。`
                : cnMaintenanceTask.message}</small>
            ) : !dailyPackage && <small>{cnMaintenanceTask?.status === "failed"
              ? cnMaintenanceTask.atomic
                ? `${cnMaintenanceTask.error || cnMaintenanceTask.message} 原行情未变，点击“继续维护”重新检查全部品种。`
                : `${cnMaintenanceTask.error || cnMaintenanceTask.message || "本次更新暂未完成"} 已写入的内容和进度已保留，请点击“继续维护”重试。`
              : cnMaintenanceTask?.message || (localServiceAvailable
              ? localUsesBaoStock
                ? "每日更新会回查最近 30 个自然日，自动补齐漏日并校正已有前复权日线；周线和月线继续由本地日线生成。"
                : localIncrementalSource === "tushare"
                  ? "按股票、指数、ETF 分别补齐不复权日线。其他基金和可转债不更新。权限不足时停止，不自动重下完整包。"
                  : unifiedPreview ? '日线保持不复权。更新通过校验后一次生效，暂停后需重新检查。'
                  : "日线价格保持不复权；每日增量会续传并核对近 30 天的缺失日线，缺口修复可单独回查通达信历史日线。"
              : localServiceError || "请检查本机数据服务状态后重试。")}</small>}
            {cnMaintenanceTask && !(packageTask && cnMaintenanceTask.deferred) && (
              <>
                <div className="local-task-progress">
                  <i style={{ width: `${packageTask ? (packageTotal ? Math.min(100, packageDone / packageTotal * 100) : 0) : instrumentScopedMaintenance && cnMaintenanceTask.progress.totalInstruments
                    ? (cnMaintenanceTask.progress.processedInstruments ?? 0) / cnMaintenanceTask.progress.totalInstruments * 100
                    : cnMaintenanceTask.progress.totalDates
                    ? cnMaintenanceTask.progress.processedDates / cnMaintenanceTask.progress.totalDates * 100
                    : cnMaintenanceTask.status === "completed" ? 100 : 0}%` }} />
                </div>
                <small className="maintenance-task-summary">
                  {packageTask ? importing
                    ? `已处理 ${packageDone.toLocaleString()} / ${packageTotal.toLocaleString()} 个文件`
                    : `已下载 ${(packageDone / 1048576).toFixed(1)}${packageTotal ? ` / ${(packageTotal / 1048576).toFixed(1)}` : ""} MB`
                  : instrumentScopedMaintenance
                    ? `品种 ${(cnMaintenanceTask.progress.processedInstruments ?? 0).toLocaleString()} / ${(cnMaintenanceTask.progress.totalInstruments ?? 0).toLocaleString()}`
                    : `日期 ${cnMaintenanceTask.progress.processedDates.toLocaleString()} / ${cnMaintenanceTask.progress.totalDates.toLocaleString()}`}
                  {" · "}范围 {cnAssetScopeLabel(cnMaintenanceTask.assets ?? localTask?.plan?.assets)}
                  {!packageTask && <>
                    {" · "}新增 {cnMaintenanceTask.progress.insertedBars.toLocaleString()}
                    {" · "}校正 {cnMaintenanceTask.progress.correctedBars.toLocaleString()}
                    {!cnMaintenanceTask.atomic && <> · 未变化 {cnMaintenanceTask.progress.unchangedBars.toLocaleString()}</>}
                  </>}
                  {" · "}来源 {maintenanceLabel}
                </small>
              </>
            )}
          </div>
          {localIncrementalSource === 'tdx-realtime' && <small>通达信在线增量 · 非官方接口，无需安装客户端。{unifiedPreview ? '失败保留原行情' : '失败保留进度'}，不自动下载完整包。</small>}
          {unifiedPreview && localIncrementalSource === 'tushare' && <small>仅更新股票、指数和 ETF；其他基金保留原历史。超过 60 天请切回通达信补齐。</small>}
          {localInitialSource === 'tdx-zip' && <small>看盘、列表和沪深北快照筛选优先通达信，沪深缺报时尝试交易所。临时报价不写入历史库。{dailyPackage && ' 自动检查沿用设置中的每日启动或定时任务。'}</small>}
          <div className="market-maintenance-actions">
            {localServiceAvailable && localInitialSource === 'tdx-zip' && (dailyPackage || !incrementalEnabled || (unifiedPreview && localIncrementalSource === 'tushare')) && !['queued','running','paused'].includes(cnMaintenanceTask?.status ?? '') && (
              <button className="primary" disabled={maintenanceBusy || catalogTask?.status === 'running'} onClick={() => void updateCnMaintenance('start','switch-tdx')}>改用通达信在线增量</button>
            )}
            {localServiceAvailable && (dailyPackage || (unifiedPreview && localIncrementalSource === 'tdx-realtime')) && !['queued','running','paused'].includes(cnMaintenanceTask?.status ?? '') && (
              <button disabled={maintenanceBusy || catalogTask?.status === 'running'} onClick={() => void updateCnMaintenance('start', 'switch-tushare')}>改用 Tushare 分类增量</button>
            )}
            {!unifiedPreview && localServiceAvailable && localInitialSource === "tdx-zip" && !dailyPackage && !packageTask
              && !["queued", "running"].includes(cnMaintenanceTask?.status ?? "") && (
              <button disabled={maintenanceBusy || catalogTask?.status === "running"} onClick={() => void updateCnMaintenance("start", "switch-package")}>
                <CloudDownload size={14} />改用每日完整包
              </button>
            )}
            {localServiceAvailable && incrementalEnabled && (!["queued", "running", "paused", "failed"].includes(cnMaintenanceTask?.status ?? "")
              || (packageTask && !dailyPackage && ["paused", "failed"].includes(cnMaintenanceTask.status))) && (
              <>
                <button className="primary" disabled={maintenanceBusy} onClick={() => void updateCnMaintenance("start", "incremental")}>
                  <CloudDownload size={14} />{dailyPackage ? "更新正式日线（下载完整包）" : "每日增量更新"}
                </button>
                {!unifiedPreview && !dailyPackage && <button disabled={maintenanceBusy} onClick={() => void updateCnMaintenance("start", "repair")}>
                  <RefreshCw size={14} />扫描并修复缺口
                </button>}
              </>
            )}
            {localServiceAvailable && !incrementalEnabled && !packageTask && <small>初始化方案未设置增量来源，当前不可执行每日更新或缺口修复。</small>}
            {localServiceAvailable && ["queued", "running"].includes(cnMaintenanceTask?.status ?? "") && (
              <button className="danger" disabled={maintenanceBusy} onClick={() => void updateCnMaintenance("pause")}>
                <Pause size={14} />暂停维护
              </button>
            )}
            {localServiceAvailable && ["paused", "failed"].includes(cnMaintenanceTask?.status ?? "") && (
              <button className="primary" disabled={maintenanceBusy} onClick={() => void updateCnMaintenance("resume", cnMaintenanceTask?.mode ?? "incremental")}>
                <Play size={14} />继续维护
              </button>
            )}
          </div>
        </div>
      )}

      {market === "US" && (
        <div className={`market-maintenance-card ${configured.alpaca ? "ready" : ""} ${usNeedsRebuild ? "needs-rebuild" : ""}`}>
          <div className="market-maintenance-icon"><Database size={22} /></div>
          <div>
            <span>ALPACA · SIP/IEX 历史行情</span>
            <strong>{usNeedsRebuild
              ? "发现未复权数据，需要建立全复权历史"
              : usInitialized
              ? "美股市场库已建立"
              : usStarted ? `初始化未完成：还剩 ${usRemaining.toLocaleString()} 个品种` : "美股市场库尚未初始化"}</strong>
            <small>{usNeedsRebuild
              ? `原有 ${legacyUsData?.instrumentCount.toLocaleString() ?? "部分"} 个品种、约 ${legacyUsData?.barCount.toLocaleString() ?? "—"} 根未复权 K 线仍保留，但已停止用于训练；点击重建后才会恢复全复权历史。`
              : usInitialized
              ? "每日更新默认倒查最近 7 天并高速批量同步；历史存在较长断档时可使用“扫描并修复缺口”。"
              : marketSync
                ? `当前批量任务：${marketSync.run.completedSymbols.toLocaleString()} / ${marketSync.run.totalSymbols.toLocaleString()} 个品种，${marketSync.run.completedBatches.toLocaleString()} / ${marketSync.run.totalBatches.toLocaleString()} 批，数据源 ${marketSync.run.feed.toUpperCase()}。`
                : usStarted
                  ? `已完成 ${jobSummary.completed.toLocaleString()} / ${jobSummary.total.toLocaleString()} 个任务；继续时优先处理未完成任务，不会重下已有 K 线。`
                  : "首次初始化会自动读取活跃可交易美股目录，并建立从 2016 年至今的可恢复批量任务；服务端按交易日数量和 URL 长度自动计算批次。"}</small>
          </div>
          <div className="market-maintenance-actions">
            {!configured.alpaca && <button onClick={onOpenSettings}><Settings2 size={14} />配置 Alpaca</button>}
            {configured.alpaca && !marketSyncBusy && !["queued", "running", "paused"].includes(marketSync?.run.status ?? "") && (
              <>
                <button className="primary" onClick={() => void syncUsMarket(usNeedsRebuild ? "initialize" : chooseUsSyncMode({ started: usStarted, remaining: usRemaining }))}>
                  <CloudDownload size={14} />{usNeedsRebuild
                    ? "重建美股全复权数据"
                    : usInitialized
                    ? "拉取最新美股数据"
                    : usStarted ? "继续初始化美股" : "初始化美股市场库"}
                </button>
                {usInitialized && !usNeedsRebuild && (
                  <button onClick={() => void syncUsMarket("repair")}>
                    <RefreshCw size={14} />扫描并修复缺口
                  </button>
                )}
              </>
            )}
            {marketSync?.run.status === "running" && <button className="danger" disabled={marketSyncBusy} onClick={() => void controlUsMarketSync("pause")}>
              <Pause size={14} />暂停同步
            </button>}
            {marketSync?.run.status === "paused" && <button className="primary" disabled={marketSyncBusy} onClick={() => void controlUsMarketSync("resume")}>
              <Play size={14} />继续同步
            </button>}
            {marketSync?.run.status === "completed_with_errors" && <button className="primary" disabled={marketSyncBusy} onClick={() => void controlUsMarketSync("retry")}>
              <RefreshCw size={14} />重试失败批次
            </button>}
          </div>
        </div>
      )}

      {(market === "FX" || market === "GOLD") && (
        <FxDataControlPanel
          apiPaths={{ initialize: "/api/fx-data/initialize", update: "/api/fx-data/update", repair: "/api/fx-data/repair", task: "/api/fx-data/task" }}
          currentTask={fxTask}
          qualitySummary={fxQuality}
          currencyPairs={market === "GOLD" ? DEFAULT_GOLD_INSTRUMENTS : DEFAULT_FX_CURRENCY_PAIRS}
          defaultStartDate="2020-01-01"
          defaultEndDate={new Date().toISOString().slice(0, 10)}
          datasetLabel={market === "GOLD" ? "黄金" : "外汇"}
          instrumentNoun={market === "GOLD" ? "品种" : "货币对"}
          onAction={handleFxAction}
          onRefreshStatus={async () => { await loadFxTask(); }}
        />
      )}

      <div className="storage-policy-card">
        <ShieldCheck size={18} />
        <span><strong>{marketCopy.label}训练数据版本已锁定</strong><small>相同数据只保存一次；行情更新后只增加变化内容，不会为每场训练复制整套数据库。</small></span>
        <i>低占用</i>
      </div>

      {notice && <div className="status-banner">{notice}</div>}

      {(market === "CN" || market === "US") && (
        <div className="download-job-list">
          <div className="download-job-header"><span>任务</span><span>范围</span><span>进度 / 质量</span><span>状态</span><span>操作</span></div>
          {marketJobs.length ? marketJobs.map((job) => {
            let quality: { invalid?: number; duplicates?: number } = {};
            try {
              quality = JSON.parse(job.qualityReportJson || "{}") as typeof quality;
            } catch {
              quality = {};
            }
            return (
              <div className="download-job-row" key={job.id}>
                <span><strong>{job.instrumentId} · {catalogTimeframeLabel(job.timeframe)}</strong><small>{job.provider} / {job.vendorSymbol}</small></span>
                <span><strong>{job.startDate} — {job.endDate}</strong><small>{job.instrumentName}</small></span>
                <span>
                  <strong>{job.status === "completed" && Number(job.insertedCount) === 0
                    ? "无新增 K 线"
                    : `${Number(job.insertedCount).toLocaleString()} 根`}</strong>
                  <small>{job.status === "completed" && Number(job.insertedCount) === 0
                    ? "休市、当前账户无对应行情或已经是最新"
                    : `无效 ${quality.invalid ?? 0} · 重复 ${quality.duplicates ?? 0}`}</small>
                </span>
                <span><i className={`job-status ${job.status}`} />{statusLabel(job.status)}{job.lastError && <small title={job.lastError}>{job.lastError}</small>}</span>
                <span className="download-job-actions">
                  {(job.status === "queued" || job.status === "running") && <button title="暂停" onClick={() => updateJob(job, "pause")}><Pause size={14} /></button>}
                  {job.status === "paused" && <button title="继续" onClick={() => updateJob(job, "resume")}><Play size={14} /></button>}
                  {job.status === "failed" && <button title="重试" onClick={() => updateJob(job, "retry")}><RefreshCw size={14} /></button>}
                  {job.status === "completed" && <button title="重新读取列表" onClick={loadJobs}><RefreshCw size={14} /></button>}
                  <button title="删除任务记录" onClick={() => deleteJob(job)}><Trash2 size={14} /></button>
                </span>
              </div>
            );
          }) : <div className="download-empty"><Database size={18} />{marketCopy.label}还没有独立下载任务。</div>}
        </div>
      )}
    </section>
  );
}
