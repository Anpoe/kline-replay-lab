import { defaultEconomicFilter, normalizeEconomicFilter, type EconomicFilter } from "../../lib/economicCalendar.ts";
import { DEFAULT_MT4_CHART_MOTION, normalizeMt4ChartMotion, type Mt4ChartMotionSettings } from "../../lib/mt4ChartWindow.mjs";
import { defaultShortcutSettings, normalizeShortcutSettings, type ShortcutSettings } from "../../lib/keyboardShortcuts.ts";
import { validRiskRewardRatio, type RiskRewardDiscipline } from "../../lib/orderPriceValidation.ts";
import { marketSelectionLabel, type DataMarket } from "../../lib/dataMarkets.ts";
import {
  DEFAULT_EXECUTION_COST_PROFILE,
  normalizeExecutionCostProfile,
  type ExecutionCostProfile,
  type OrderType,
} from "../../lib/executionEngine.ts";
import {
  DEFAULT_FX_ACCOUNT_CONFIG,
  normalizeFxAccountConfig,
  type FxAccountConfig,
} from "../../lib/fxTrading.ts";
import {
  normalizeOpeningGapFilter,
  type OpeningGapMode,
  type OpeningGapUnit,
} from "../../lib/openingGapFilter.ts";
import {
  normalizeBuyQuantity,
  type MarketRuleProfile,
} from "../../lib/marketRules.ts";
import {
  normalizePersonalSopRule,
  type PersonalSopRule,
} from "../../lib/performanceSop.ts";
import {
  DEFAULT_REPLAY_HISTORY_BARS,
  MAX_REPLAY_HISTORY_BARS,
  MIN_REPLAY_HISTORY_BARS,
  normalizeReplayHistoryBars,
} from "../../lib/trainingTasks.ts";
import type { TradingMode } from "../../lib/tradingAccount.ts";
import { TIMEFRAME_IDS } from "../../lib/timeframeCatalog.ts";
import {
  DEFAULT_REPLAY_TRADING_SESSION,
  normalizeReplayTradingSession,
  type ReplayTradingSession,
} from "../../lib/replayTradingSession.ts";

export type { DataMarket } from "../../lib/dataMarkets.ts";

export type PositionSizeMode = "fixed" | "risk-percent";
export type MarketOrderQtySettings = Record<DataMarket, number>;
export type ChartTimeZonePreference = "market" | "Asia/Shanghai" | "America/New_York" | "Europe/London" | "UTC";
export type ChartTimeZoneSettings = Record<DataMarket, ChartTimeZonePreference>;
export type SettingsTab = "basic" | "training" | "accounts" | "orders" | "discipline" | "data" | "connections" | "mt4" | "storage" | "shortcuts";
export type LiveAccountMarket = "CN" | "US" | "FX" | "GOLD";

export type TrainingAccountDefaults = {
  tradingMode: TradingMode;
  /** Starting cash for capital mode. */
  initialCapital: number;
  /** Risk calculation base for return mode. */
  riskCapital: number;
};

export type LiveAccountDefaults = {
  tradingMode: TradingMode;
  /** Starting cash for each market in capital mode. */
  initialCapitalByMarket: Record<LiveAccountMarket, number>;
  /** Risk calculation base for each market in return mode. */
  riskCapitalByMarket: Record<LiveAccountMarket, number>;
};

export type PretradePlanField = "marketState" | "location" | "reasons" | "stop" | "target" | "note";

export const pretradePlanFieldOptions: Array<{ key: PretradePlanField; label: string; description: string }> = [
  { key: "marketState", label: "市场状态", description: "趋势、震荡或反转背景" },
  { key: "location", label: "当前位置", description: "突破、回调、区间等位置" },
  { key: "reasons", label: "交易理由", description: "至少填写一个理由标签" },
  { key: "stop", label: "止损", description: "失效点或保护性止损" },
  { key: "target", label: "第一目标", description: "计划中的第一止盈目标" },
  { key: "note", label: "计划说明", description: "入场触发与失效条件说明" },
];

export const defaultRequiredPretradeFields: PretradePlanField[] = ["marketState", "location", "reasons", "stop", "target"];

export const timeframes: string[] = [...TIMEFRAME_IDS];

export const DEFAULT_MARKET_ORDER_QTYS: MarketOrderQtySettings = {
  CN: 100,
  US: 1,
  FX: 1,
  GOLD: 1,
};

export const DEFAULT_CHART_TIME_ZONES: ChartTimeZoneSettings = {
  CN: "market",
  US: "market",
  FX: "market",
  GOLD: "market",
};

const CHART_TIME_ZONE_OPTIONS: readonly ChartTimeZonePreference[] = [
  "market", "Asia/Shanghai", "America/New_York", "Europe/London", "UTC",
];

export function normalizeChartTimeZones(value: unknown): ChartTimeZoneSettings {
  const stored = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<Record<DataMarket, unknown>>
    : {};
  const normalize = (market: DataMarket): ChartTimeZonePreference => (
    CHART_TIME_ZONE_OPTIONS.includes(stored[market] as ChartTimeZonePreference)
      ? stored[market] as ChartTimeZonePreference
      : DEFAULT_CHART_TIME_ZONES[market]
  );
  return { CN: normalize("CN"), US: normalize("US"), FX: normalize("FX"), GOLD: normalize("GOLD") };
}

export const marketOrderQuantityFields: Array<{
  key: DataMarket;
  label: string;
  min: number;
  step: number;
}> = [
  { key: "CN", label: "A股默认数量（股）", min: 1, step: 1 },
  { key: "US", label: "美股默认数量（股）", min: 1, step: 1 },
  { key: "FX", label: "外汇默认手数（手）", min: 0.01, step: 0.01 },
  { key: "GOLD", label: "黄金默认手数（手）", min: 0.01, step: 0.01 },
];

export type AppSettings = {
  shortcuts: ShortcutSettings;
  mt4Enabled: boolean;
  mt4ChartMotion: Mt4ChartMotionSettings;
  defaultInstrumentId: string;
  defaultTimeframe: string;
  defaultOrderQty: number;
  defaultOrderQtyByMarket: MarketOrderQtySettings;
  economicFilter: EconomicFilter;
  chartTimeZones: ChartTimeZoneSettings;
  orderType: OrderType;
  openingGapMode: OpeningGapMode;
  openingGapUnit: OpeningGapUnit;
  openingGapThreshold: number;
  positionSizeMode: PositionSizeMode;
  riskPercent: number;
  defaultSpeed: number;
  trainingAccount: TrainingAccountDefaults;
  liveAccount: LiveAccountDefaults;
  /** @deprecated Compatibility alias for older clients and stored preferences. */
  tradingMode: TradingMode;
  /** @deprecated Compatibility alias for older clients and stored preferences. */
  initialCapital: number;
  executionProfile: ExecutionCostProfile;
  executionProfileVersion: string;
  fxAccountConfig: FxAccountConfig;
  replayHistoryBars: number;
  replayTradingSession: ReplayTradingSession;
  randomInstrumentMode: "current" | "all" | "market";
  randomMarket: string;
  randomTimeframeMode: "current" | "all" | "fixed";
  randomTimeframe: string;
  randomDateMode: "all" | "range";
  randomStartDate: string;
  randomEndDate: string;
  randomLength: number;
  randomIncludeIndices: boolean;
  randomUsLiquidityFilter: boolean;
  randomUsMinAverageDailyDollarVolume: number;
  patternCooldownBars: number;
  patternScanAttempts: number;
  strictModeEnabled: boolean;
  riskRewardDiscipline: RiskRewardDiscipline;
  requirePretradePlan: boolean;
  requiredPretradeFields: PretradePlanField[];
  sopCheckEnabled: boolean;
  personalSopCheckEnabled: boolean;
  personalSopAutoCloseEnabled: boolean;
  activePersonalSopRule: PersonalSopRule | null;
};

const DEFAULT_ACCOUNT_CAPITAL = 100000;
export const DEFAULT_EXECUTION_PROFILE_VERSION = "2026.09-profile-v1";

const defaultTrainingAccount: TrainingAccountDefaults = {
  tradingMode: "return",
  initialCapital: DEFAULT_ACCOUNT_CAPITAL,
  riskCapital: DEFAULT_ACCOUNT_CAPITAL,
};

const defaultLiveAccount: LiveAccountDefaults = {
  tradingMode: "return",
  initialCapitalByMarket: { CN: DEFAULT_ACCOUNT_CAPITAL, US: DEFAULT_ACCOUNT_CAPITAL, FX: DEFAULT_ACCOUNT_CAPITAL, GOLD: DEFAULT_ACCOUNT_CAPITAL },
  riskCapitalByMarket: { CN: DEFAULT_ACCOUNT_CAPITAL, US: DEFAULT_ACCOUNT_CAPITAL, FX: DEFAULT_ACCOUNT_CAPITAL, GOLD: DEFAULT_ACCOUNT_CAPITAL },
};

export const defaultAppSettings: AppSettings = {
  shortcuts: normalizeShortcutSettings(defaultShortcutSettings),
  mt4Enabled: false,
  mt4ChartMotion: { ...DEFAULT_MT4_CHART_MOTION },
  defaultInstrumentId: "600519.SH",
  defaultTimeframe: "1d",
  defaultOrderQty: 100,
  defaultOrderQtyByMarket: { ...DEFAULT_MARKET_ORDER_QTYS },
  economicFilter: defaultEconomicFilter,
  chartTimeZones: { ...DEFAULT_CHART_TIME_ZONES },
  orderType: "market",
  openingGapMode: "off",
  openingGapUnit: "percent",
  openingGapThreshold: 3,
  positionSizeMode: "fixed",
  riskPercent: 1,
  defaultSpeed: 1,
  trainingAccount: { ...defaultTrainingAccount },
  liveAccount: {
    ...defaultLiveAccount,
    initialCapitalByMarket: { ...defaultLiveAccount.initialCapitalByMarket },
    riskCapitalByMarket: { ...defaultLiveAccount.riskCapitalByMarket },
  },
  tradingMode: "return",
  initialCapital: DEFAULT_ACCOUNT_CAPITAL,
  executionProfile: { ...DEFAULT_EXECUTION_COST_PROFILE, maxVolumeParticipationPct: 10 },
  executionProfileVersion: DEFAULT_EXECUTION_PROFILE_VERSION,
  fxAccountConfig: { ...DEFAULT_FX_ACCOUNT_CONFIG },
  replayHistoryBars: DEFAULT_REPLAY_HISTORY_BARS,
  replayTradingSession: { ...DEFAULT_REPLAY_TRADING_SESSION },
  randomInstrumentMode: "all",
  randomMarket: "A股",
  randomTimeframeMode: "all",
  randomTimeframe: "1d",
  randomDateMode: "all",
  randomStartDate: "",
  randomEndDate: "",
  randomLength: 40,
  randomIncludeIndices: false,
  randomUsLiquidityFilter: true,
  randomUsMinAverageDailyDollarVolume: 1000000,
  patternCooldownBars: 10,
  patternScanAttempts: 12,
  strictModeEnabled: false,
  riskRewardDiscipline: { enabled: false, ratio: 2 },
  requirePretradePlan: true,
  requiredPretradeFields: [...defaultRequiredPretradeFields],
  sopCheckEnabled: true,
  personalSopCheckEnabled: false,
  personalSopAutoCloseEnabled: false,
  activePersonalSopRule: null,
};

export function marketOrderQtyKey(market: string | undefined, instrumentId = ""): DataMarket | null {
  const normalized = (market ?? "").trim().toUpperCase();
  if (normalized === "CN" || normalized === "A股") return "CN";
  if (normalized === "US" || normalized === "美股") return "US";
  if (normalized === "FX" || normalized === "FOREX" || normalized === "外汇" || /\.FX$/i.test(instrumentId)) return "FX";
  if (normalized === "GOLD" || normalized === "METAL" || normalized === "黄金" || /\.GOLD$/i.test(instrumentId)) return "GOLD";
  return null;
}

export function chartDisplayTimeZone(
  settings: AppSettings,
  market: string | undefined,
  instrumentId: string,
  instrumentTimeZone: string,
): string {
  const key = marketOrderQtyKey(market, instrumentId);
  const selected = key ? settings.chartTimeZones[key] : "market";
  return selected === "market" ? instrumentTimeZone : selected;
}

export function chartTimeZoneLabel(timeZone: string): string {
  if (timeZone === "Asia/Shanghai") return "北京时间";
  if (timeZone === "America/New_York") return "纽约时间";
  if (timeZone === "Europe/London") return "伦敦时间";
  if (timeZone === "UTC") return "UTC 时间";
  return timeZone;
}

export function tradingModeForInstrument(
  requested: TradingMode,
  market: string | undefined,
  instrumentId: string,
): TradingMode {
  const key = marketOrderQtyKey(market, instrumentId);
  return key === "FX" || key === "GOLD" ? "capital" : requested === "capital" ? "capital" : "return";
}

export function trainingAccountRuntimeDefaults(
  settings: AppSettings,
  market: string | undefined,
  instrumentId: string,
) {
  const tradingMode = tradingModeForInstrument(settings.trainingAccount.tradingMode, market, instrumentId);
  return {
    tradingMode,
    initialCapital: tradingMode === "capital"
      ? settings.trainingAccount.initialCapital
      : settings.trainingAccount.riskCapital,
  };
}

export function liveAccountRuntimeDefaultsForMarket(
  settings: AppSettings,
  market: string | undefined,
) {
  const key: LiveAccountMarket = marketOrderQtyKey(market) ?? "CN";
  const tradingMode = tradingModeForInstrument(settings.liveAccount.tradingMode, key, "");
  return {
    market: key,
    tradingMode,
    initialCapital: tradingMode === "capital"
      ? settings.liveAccount.initialCapitalByMarket[key]
      : settings.liveAccount.riskCapitalByMarket[key],
  };
}

export function positiveOrderQty(value: unknown, fallback: number) {
  const quantity = Number(value);
  return Number.isFinite(quantity) && quantity > 0 ? quantity : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function normalizeTradingMode(value: unknown, fallback: TradingMode): TradingMode {
  return value === "capital" || value === "return" ? value : fallback;
}

function normalizeAccountCapital(value: unknown, fallback: number) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 1000 ? Math.round(parsed) : fallback;
}

function normalizeTrainingAccount(
  value: unknown,
  fallback: TrainingAccountDefaults,
): TrainingAccountDefaults {
  const candidate = isRecord(value) ? value : {};
  return {
    tradingMode: normalizeTradingMode(candidate.tradingMode, fallback.tradingMode),
    initialCapital: normalizeAccountCapital(candidate.initialCapital, fallback.initialCapital),
    riskCapital: normalizeAccountCapital(candidate.riskCapital, fallback.riskCapital),
  };
}

function normalizeLiveAccount(
  value: unknown,
  fallback: LiveAccountDefaults,
): LiveAccountDefaults {
  const candidate = isRecord(value) ? value : {};
  const initialCapitalByMarket = isRecord(candidate.initialCapitalByMarket)
    ? candidate.initialCapitalByMarket
    : {};
  const riskCapitalByMarket = isRecord(candidate.riskCapitalByMarket)
    ? candidate.riskCapitalByMarket
    : {};
  return {
    tradingMode: normalizeTradingMode(candidate.tradingMode, fallback.tradingMode),
    initialCapitalByMarket: {
      CN: normalizeAccountCapital(initialCapitalByMarket.CN, fallback.initialCapitalByMarket.CN),
      US: normalizeAccountCapital(initialCapitalByMarket.US, fallback.initialCapitalByMarket.US),
      FX: normalizeAccountCapital(initialCapitalByMarket.FX, fallback.initialCapitalByMarket.FX),
      GOLD: normalizeAccountCapital(initialCapitalByMarket.GOLD, fallback.initialCapitalByMarket.GOLD),
    },
    riskCapitalByMarket: {
      CN: normalizeAccountCapital(riskCapitalByMarket.CN, fallback.riskCapitalByMarket.CN),
      US: normalizeAccountCapital(riskCapitalByMarket.US, fallback.riskCapitalByMarket.US),
      FX: normalizeAccountCapital(riskCapitalByMarket.FX, fallback.riskCapitalByMarket.FX),
      GOLD: normalizeAccountCapital(riskCapitalByMarket.GOLD, fallback.riskCapitalByMarket.GOLD),
    },
  };
}

function normalizeRequiredPretradeFields(value: unknown): PretradePlanField[] {
  const allowed = new Set<PretradePlanField>(pretradePlanFieldOptions.map((option) => option.key));
  const source = Array.isArray(value) ? value : defaultRequiredPretradeFields;
  return source.filter((field): field is PretradePlanField => typeof field === "string" && allowed.has(field as PretradePlanField));
}

export function normalizeMarketOrderQtySettings(value: unknown, legacyValue?: unknown): MarketOrderQtySettings {
  const stored = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<Record<DataMarket, unknown>>
    : undefined;
  const legacyQuantity = Number(legacyValue);
  // A missing per-market map comes from the old single default. Keep an
  // explicitly changed legacy value, but do not migrate the old built-in 100
  // shares into FX and gold, where it was never the intended default.
  const legacyFallback = Number.isFinite(legacyQuantity)
    && legacyQuantity > 0
    && legacyQuantity !== defaultAppSettings.defaultOrderQty
    ? legacyQuantity
    : undefined;
  const fallback = (key: DataMarket) => legacyFallback ?? DEFAULT_MARKET_ORDER_QTYS[key];
  return {
    CN: positiveOrderQty(stored?.CN, fallback("CN")),
    US: positiveOrderQty(stored?.US, fallback("US")),
    FX: positiveOrderQty(stored?.FX, fallback("FX")),
    GOLD: positiveOrderQty(stored?.GOLD, fallback("GOLD")),
  };
}

export function normalizeSettings(value: Partial<AppSettings>): AppSettings {
  const merged = { ...defaultAppSettings, ...value };
  const legacyTradingMode = normalizeTradingMode(value.tradingMode, defaultTrainingAccount.tradingMode);
  const legacyCapital = normalizeAccountCapital(value.initialCapital, defaultTrainingAccount.initialCapital);
  const hasTrainingAccount = Object.prototype.hasOwnProperty.call(value, "trainingAccount");
  const hasLiveAccount = Object.prototype.hasOwnProperty.call(value, "liveAccount");
  const trainingAccount = normalizeTrainingAccount(
    value.trainingAccount,
    hasTrainingAccount
      ? defaultTrainingAccount
      : {
          tradingMode: legacyTradingMode,
          initialCapital: legacyCapital,
          riskCapital: legacyCapital,
        },
  );
  const liveAccount = normalizeLiveAccount(
    value.liveAccount,
    hasLiveAccount
      ? defaultLiveAccount
      : {
          tradingMode: legacyTradingMode,
          initialCapitalByMarket: { CN: legacyCapital, US: legacyCapital, FX: legacyCapital, GOLD: legacyCapital },
          riskCapitalByMarket: { CN: legacyCapital, US: legacyCapital, FX: legacyCapital, GOLD: legacyCapital },
        },
  );
  const defaultOrderQtyByMarket = normalizeMarketOrderQtySettings(
    value.defaultOrderQtyByMarket,
    value.defaultOrderQty,
  );
  const openingGap = normalizeOpeningGapFilter({
    mode: merged.openingGapMode,
    unit: merged.openingGapUnit,
    threshold: merged.openingGapThreshold,
  });
  return {
    ...merged,
    shortcuts: normalizeShortcutSettings(merged.shortcuts),
    mt4Enabled: merged.mt4Enabled === true,
    mt4ChartMotion: normalizeMt4ChartMotion(merged.mt4ChartMotion),
    defaultInstrumentId: typeof merged.defaultInstrumentId === "string" && merged.defaultInstrumentId
      ? merged.defaultInstrumentId
      : defaultAppSettings.defaultInstrumentId,
    defaultTimeframe: timeframes.includes(merged.defaultTimeframe)
      ? merged.defaultTimeframe
      : defaultAppSettings.defaultTimeframe,
    // Keep the old field as a compatibility alias for older preference data.
    // All new order-entry paths use the market-specific map below.
    defaultOrderQty: defaultOrderQtyByMarket.CN,
    defaultOrderQtyByMarket,
    economicFilter: normalizeEconomicFilter(merged.economicFilter),
    chartTimeZones: normalizeChartTimeZones(merged.chartTimeZones),
    orderType: ["market", "limit", "stop"].includes(merged.orderType)
      ? merged.orderType
      : defaultAppSettings.orderType,
    openingGapMode: openingGap.mode,
    openingGapUnit: openingGap.unit,
    openingGapThreshold: openingGap.threshold,
    positionSizeMode: merged.positionSizeMode === "risk-percent" ? "risk-percent" : "fixed",
    riskPercent: Math.max(0.1, Math.min(100, Number(merged.riskPercent) || defaultAppSettings.riskPercent)),
    trainingAccount,
    liveAccount,
    // Keep the old aliases in sync so older clients read the training default,
    // while all new account-entry paths use the scoped settings above.
    tradingMode: trainingAccount.tradingMode,
    initialCapital: trainingAccount.tradingMode === "capital"
      ? trainingAccount.initialCapital
      : trainingAccount.riskCapital,
    executionProfile: normalizeExecutionCostProfile({
      ...defaultAppSettings.executionProfile,
      ...merged.executionProfile,
    }),
    executionProfileVersion: typeof merged.executionProfileVersion === "string" && merged.executionProfileVersion.trim()
      ? merged.executionProfileVersion.trim()
      : defaultAppSettings.executionProfileVersion,
    fxAccountConfig: normalizeFxAccountConfig(merged.fxAccountConfig),
    replayHistoryBars: normalizeReplayHistoryBars(merged.replayHistoryBars),
    replayTradingSession: normalizeReplayTradingSession(merged.replayTradingSession),
    defaultSpeed: [0.5, 1, 2, 5].includes(Number(merged.defaultSpeed))
      ? Number(merged.defaultSpeed)
      : defaultAppSettings.defaultSpeed,
    randomInstrumentMode: ["current", "all", "market"].includes(merged.randomInstrumentMode)
      ? merged.randomInstrumentMode
      : defaultAppSettings.randomInstrumentMode,
    randomMarket: marketSelectionLabel(merged.randomMarket) || defaultAppSettings.randomMarket,
    randomTimeframeMode: ["current", "all", "fixed"].includes(merged.randomTimeframeMode)
      ? merged.randomTimeframeMode
      : defaultAppSettings.randomTimeframeMode,
    randomTimeframe: timeframes.includes(merged.randomTimeframe)
      ? merged.randomTimeframe
      : defaultAppSettings.randomTimeframe,
    randomDateMode: merged.randomDateMode === "range" ? "range" : "all",
    randomLength: Math.max(0, Math.round(Number(merged.randomLength) || 0)),
    randomIncludeIndices: merged.randomIncludeIndices === true,
    randomUsLiquidityFilter: merged.randomUsLiquidityFilter !== false,
    randomUsMinAverageDailyDollarVolume: Math.max(
      0,
      Math.round(Number(merged.randomUsMinAverageDailyDollarVolume) || defaultAppSettings.randomUsMinAverageDailyDollarVolume),
    ),
    patternCooldownBars: Math.max(0, Math.min(100, Math.round(Number(merged.patternCooldownBars) || 0))),
    patternScanAttempts: Math.max(1, Math.min(50, Math.round(Number(merged.patternScanAttempts) || defaultAppSettings.patternScanAttempts))),
    strictModeEnabled: merged.strictModeEnabled === true,
    riskRewardDiscipline: {
      enabled: merged.riskRewardDiscipline?.enabled === true,
      ratio: validRiskRewardRatio(merged.riskRewardDiscipline?.ratio)
        ? merged.riskRewardDiscipline.ratio : defaultAppSettings.riskRewardDiscipline.ratio,
    },
    requirePretradePlan: merged.requirePretradePlan !== false,
    requiredPretradeFields: normalizeRequiredPretradeFields(merged.requiredPretradeFields),
    sopCheckEnabled: merged.sopCheckEnabled !== false,
    personalSopCheckEnabled: merged.personalSopCheckEnabled === true,
    personalSopAutoCloseEnabled: merged.personalSopAutoCloseEnabled === true,
    activePersonalSopRule: normalizePersonalSopRule(merged.activePersonalSopRule),
  };
}

export function configuredDefaultOrderQuantity(
  settings: AppSettings,
  market: string | undefined,
  instrumentId: string,
  rules: MarketRuleProfile,
) {
  const key = marketOrderQtyKey(market, instrumentId);
  const requested = key ? settings.defaultOrderQtyByMarket[key] : settings.defaultOrderQty;
  return normalizeBuyQuantity(
    rules,
    positiveOrderQty(requested, rules.defaultOrderQuantity ?? settings.defaultOrderQty),
  );
}

export {
  MAX_REPLAY_HISTORY_BARS,
  MIN_REPLAY_HISTORY_BARS,
  normalizeReplayHistoryBars,
};
