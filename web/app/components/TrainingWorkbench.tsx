"use client";

import { EconomicProvider } from "./EconomicProvider";
import { priceBarRef, liveBarRef, historyBarRef, floatingBars } from "./floatingBars";
import { acknowledgeTrainingCheckpoint, saveTrainingCheckpoint } from "../lib/trainingCheckpoint";
import { prepareSessionState } from "../lib/sessionPreparation";

import {
  Activity,
  BarChart3,
  BookOpenCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleStop,
  Database,
  Eye,
  EyeOff,
  Ellipsis,
  FastForward,
  LineChart,
  List,
  ListFilter,
  ListChecks,
  MousePointer2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Save,
  Search,
  Settings2,
  SlidersHorizontal,
  Shuffle,
  Star,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import type { KLineData } from "klinecharts";
import { useSyncExternalStore } from 'react';
import { createChartInspection, inspectedIndex, quoteDirection } from '../lib/chartInspection';
import { loadObservationPage, useObservationHistory } from '../features/market-data/useObservationHistory';
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  KLineReplayChart,
  type CandleContextTarget,
  type DecisionMarker,
  type DrawingRequest,
  type PersistedDrawing,
  type PriceSelectionMode,
  type ProtectionLine,
  type ProtectionPriceKind,
  type TradeMarker,
} from "./KLineReplayChart";
import { dataMarkets, marketRuleCode, marketSelectionLabel, type DataMarket } from "../lib/dataMarkets";
import {
  accountProtectionEstimate,
  commonPositionStopLoss,
  deriveProtectionLines,
  draftStopLossLine,
  inheritedStopLossText,
  consumeOrderStopDraft,
  type ProtectionValuation,
} from "../lib/tradeProtection";
import {
  chartDisplayTimeZone,
  chartTimeZoneLabel,
  configuredDefaultOrderQuantity,
  defaultAppSettings,
  liveAccountRuntimeDefaultsForMarket,
  normalizeSettings,
  trainingAccountRuntimeDefaults,
  timeframes,
  tradingModeForInstrument,
  type AppSettings,
  type PositionSizeMode,
  type SettingsTab,
} from "../features/settings/settingsContracts";
import { persistSettingsSave } from "../features/settings/settingsController";
import {
  createPreferencesGateway,
  createSettingsStorageGateway,
  defaultReasonTags as reasonOptions,
  normalizeReasonTags,
} from "../features/settings/settingsGateway";
import { SettingsPanel } from "../features/settings/components/SettingsPanel";
import { useKeyboardShortcuts, usePointerRepeat } from "./useKeyboardShortcuts";
import type { ShortcutAction } from "../lib/keyboardShortcuts";
import { useDesktopLayout } from "./useDesktopLayout";
import { WatchlistPanel, type WatchlistSource } from "../features/watchlist/WatchlistPanel";
import type { WatchlistItem, WatchlistQuote } from "../features/watchlist/watchlistController";
import { allDrawingTools, createDrawingRequest, trainingPositionTool, defaultDrawingTools, type DrawingTool } from "./chartDrawingTools";
import { drawingRequiresContentBeforePlacement } from "../lib/drawingCatalog";
import { DrawingObjectPanel } from "./DrawingObjectPanel";
import { useDrawingTradePicker } from "./useDrawingTradePicker";
import { DrawingPropertyBar } from "./DrawingPropertyBar";
import { ChartDrawingTextEditor } from "./ChartDrawingTextEditor";
import { ChartDrawingRail } from "./ChartDrawingRail";
import { useChartPreference, useDecisionSidebar } from "./useDecisionSidebar";
import { DecisionPlanCard } from "./DecisionPlanCard";
import { DecisionDetails, DecisionHistory, DecisionTradePicker, DecisionTradeSummary } from "./DecisionReview";
import { ChartMarkerFilter } from "./ChartMarkerFilter";
import { drawingMarkerCategory, noHiddenChartMarkers, type ChartMarkerCategory } from "../lib/chartMarkerVisibility.mjs";
import { DECISION_TRADE_UNLINKED, decisionTradeLinksByPosition, decisionChartView, commitDecisionRecord, ensureProtectiveDecisionRecord, decisionProtectionMatches, decisionForEntry, hasDecisionPlanContent, draftAfterDecisionSaved, decisionProtectionFromDrawings, updateDecisionRecord, withoutDecisionPositions, removeDecisionRecord, validateDecisionPlan, normalizeDecisionTag, latestEntryDecisionRecord, renameDecisionReason, type DecisionRecord } from "../lib/decisionWorkflow";
import { normalizeTemplate, decisionPlanScore, updateDeletedDecisionReasonTags, type DecisionPlanValue, type DecisionReasonTagChanges } from "../lib/decisionPlan";
import { ChartIndicatorEditor } from "./ChartIndicatorEditor";
import { ChartIndicatorMenu } from "./ChartIndicatorMenu";
import { EmaOrderMenu, useEmaOrderDraft } from "./EmaOrderMenu";
import { emaDraftWithRunMode, emaOrderChoice, emaOrderOffsetSpec, emaOrderPrice, emaReentryDraftError, emaReentryReady, emaReentryWaitStatus, emaSettingsFromDraft, type EmaOrderSettings } from "../lib/emaOrders";
import { ChartTimeframePicker } from "./ChartTimeframePicker";
import { OrderEntryControls, OrderEntryActions, OrderProtectionPrice } from "./OrderEntryControls";
import type { PendingOrderCancellation } from "./ChartTradingMenu";
import { chartOrderLabel } from "../lib/chartTrading";
import { checkOrderRiskReward, entryProtectionError, pendingPriceError, resolveOrderTakeProfit } from "../lib/orderPriceValidation";
import { calculateOrderReservation, resizeRiskSizedPendingOrder } from "../lib/orderReservation";
import { modifyPendingOrderFromTradingCommand } from "../lib/tradingCommands";
import { Mt4Panel } from "../features/mt4/components/Mt4Panel";
import { useMt4WindowReturn } from "../features/mt4/useMt4ChartWindow";
import { buildLiveAccountLifecycleCommand, livePortfolioMatchesScope, sharedLiveAccountEquity, type LiveAccountLifecycleType } from "../features/live/liveAccountController";
import { PersonalSopRecommendations } from "../features/sop/components/PersonalSopRecommendations";
import { evaluateDisciplineGate } from "../features/sop/sopController";
import { DataSourceManager } from "../features/market-data/components/DataSourceManager";
import { createMarketDataGateway } from "../features/market-data/marketDataGateway";
import type { CorporateActionEvent, CorporateActionMarker } from "../lib/corporateActions";
import {
  CASH_DIVIDEND_INCOME_EVENT_TYPE,
  cashDividendIncomeFromEvents,
  corporateActionMarkersForBars,
  unhandledQuantityActionIds,
} from "../lib/corporateActions";
import { applyCorporateActionsBeforeBar, CORPORATE_ACTION_APPLIED_EVENT_TYPE } from "../lib/corporateActionExecution";
import {
  adjustmentLabel,
  defaultAdjustmentTypeForInstrument,
} from "../lib/marketAdjustments";
import {
  buildReviewSessionSummariesInBatches,
  compareReviewSessions,
  filterReviewSessions,
  hasMeaningfulTrainingActivity,
  nextReviewSessionVisibleCount,
  REVIEW_SESSION_PAGE_SIZE,
  REVIEW_SESSION_SUMMARY_BATCH_SIZE,
  reviewSessionTimestamp,
} from "../features/review/reviewController";
import {
  defaultReviewSessionFilters,
  defaultReviewSessionSort,
  REVIEW_OVERVIEW_BATCH_SIZE,
  type ReviewSessionDetail,
  type ReviewSessionFilters,
  type ReviewSessionHeader,
  type ReviewSessionSort,
} from "../features/review/reviewContracts";
import { createReviewGateway } from "../features/review/reviewGateway";
import { ReviewPanel } from "../features/review/components/ReviewPanel";
import { ReviewChartPreview } from "../features/review/components/ReviewChartPreview";
import { SessionHistoryPanel, type AuditEventItem, type SessionHistoryItem } from "../features/review/components/SessionHistoryPanel";
import {
  buildLiveScanRequest,
  calculateDailyChangePct,
  normalizeLiveScanError,
  normalizeLiveScanLimit,
  selectLiveNavigatorIndex,
} from "../features/live/liveScanController";
import { shouldRefreshLivePricesAfterAutoUpdate } from "../features/live/liveAutoRefresh";
import { useCnObservation } from '../features/live/useCnObservation';
import { createLiveGateway } from "../features/live/liveGateway";
import type { LiveScanMarket, LiveScanResponse, LiveScanResult, LiveScanSort } from "../features/live/liveScanContracts";
import { LiveScanPanel } from "../features/live/components/LiveScanPanel";
import { normalizeLiveScanLookbackDays } from "../lib/liveScanLookback.mjs";
import { ProviderSettingsPanel } from "../features/market-data/components/ProviderSettingsPanel";
import {
  bucketStartTimestamp,
  type FxTimeframe,
} from "../lib/fx/dukascopyAggregation";
import {
  canAggregateTimeframe,
  timeframeBucketKey,
  type SupportedTimeframe,
} from "../lib/timeframeAggregation";
import {
  availableTimeframesForInstrument,
  replaySourceTimeframe,
  resolveAvailableTimeframe,
} from "../lib/timeframeAvailability";
import { TIMEFRAME_IDS, timeframeLabel, timeframeLookbackMs, timeframeMinutes } from "../lib/timeframeCatalog";
import { readReplayChartPeriod, saveReplayChartPeriod } from "../lib/replayChartViewport";
import { aggregateReplayChartBars, findTimeframeViewCursor, rebaseReplayTaskToFinerBars, remapReplayDrawingEdits, remapReplayDrawingPoints, replayTimeframeEnd, visibleTimeframeViewBars } from "../lib/timeframeView";
import { randomReplayPairs } from "../lib/replayRange";
import {
  CN_A_MAINBOARD_RULES_V1,
  buyQuantityStep,
  createPriceBand,
  describeBuyQuantity,
  findNextTradingSessionIndex,
  minimumBuyQuantity,
  resolveMarketRules,
  tradingDate,
  validateCloseOrder,
  validateMarketFill,
  validateOpenOrder,
  type MarketRuleProfile,
  type PriceBand,
  type RuleValidation,
} from "../lib/marketRules";
import {
  createLegacyTrainingTask,
  defaultTrainingTaskDraft,
  finishTask,
  normalizeReplayHistoryBars,
  rebaseTrainingTaskToBars,
  resolveTrainingTask,
  taskVisibleStartCursor,
  taskProgress,
  trainingModeLabels,
  type RandomTrainingConfig,
  type TrainingMode,
  type TrainingTask,
  type TrainingTaskDraft,
} from "../lib/trainingTasks";
import {
  advanceReplayCursor,
  rewindReplayCursor,
  createReplayTradingSessionPredicate,
  isReplayOrderDueAtBar,
  replayTradingSessionForAdvance,
} from "../lib/replayTradingSession";
import {
  markTrainingAutosaveSaved,
  observeTrainingAutosave,
  resetTrainingAutosaveGate,
  type TrainingAutosaveGate,
} from "../lib/trainingAutosave";
import {
  analyzePerformanceHabits,
  summarizePerformance,
  type HabitTrade,
  type PerformanceBreakdown,
  type PerformanceRecord,
} from "../lib/performance";
import {
  deriveSopInstrumentContext,
  generatePersonalSopRecommendations,
  evaluatePersonalSopManagement,
  holdingBarsAtCursor,
  personalSopTemplateScopes,
  recommendationToPersonalSopRule,
  summarizePersonalSopScopes,
  type PersonalSopRecommendation,
} from "../lib/performanceSop";
import {
  createDefaultPatternCondition,
  defaultPatternPresets,
  findPatternMatches,
  isPatternPresetAvailable,
  normalizePatternPresets,
  patternConditionDefinitions,
  patternParameterDefinitions,
  visiblePatternPresets,
  type PatternCandle,
  type PatternCondition,
  type PatternConditionKind,
  type PatternMatch,
  type PatternPreset,
} from "../lib/patternFilters";
import {
  applyHiddenBuiltInPatternPresetIds,
  hiddenBuiltInPatternPresetIds,
  PATTERN_PRESET_RESTORE_ACTION,
} from "../lib/patternPresetPersistence";
import {
  defaultAtrSettings,
  defaultMacdSettings,
  defaultMovingAverageSettings,
  formatAtrLegend,
  normalizeAtrSettings,
  normalizeMacdSettings,
  normalizeMovingAverageSettings,
  type AtrSettings,
  type MacdSettings,
  type MovingAverageSettings,
  calculateLatestEma, updateEma,
} from "../lib/chartIndicators";
import {
  isUsMarket,
  randomEligibleStartIndices,
  trailingAverageDailyDollarVolume,
} from "../lib/randomLiquidity";
import { findStrongestTrainingWindowOverlap } from "../lib/randomTrainingOverlap";
import { createUuid } from "../lib/uuid";
import {
  accountEquity,
  accountMarketValue,
  availableCash as calculateAvailableCash,
  liveAccountCurrencyForMarket,
  liveAccountIdForMarket,
  liveAccountNameForMarket,
  liveAccountMarginTotals,
  isLiveAccountMarket,
  normalizeLiveMarketAccountSnapshot,
  portfolioReturnPct,
  positionReturnPct,
  type LiveMarketAccountSnapshot,
  type TradingMode,
} from "../lib/tradingAccount";
import {
  EXECUTION_ENGINE_VERSION,
  executeBarStep,
  hasPositionOpenedAt,
  normalizeExecutionCostProfile,
  type ExecutionCostProfile,
  type ExecutionReason,
  type OrderType,
} from "../lib/executionEngine";
import {
  executeLiveBars,
  stableLiveBarRevision,
  type LiveExecutionBar,
  type LiveExecutionFill,
  type LiveExecutionRejection,
} from "../lib/liveExecutionAdapter";
// The shared adapter is the live execution path; the legacy
// resolveLivePendingOrderPrice contract remains available in liveOrderExecution.ts
// for compatibility with older saved/test integrations.
import {
  applyLiveCorporateActionsBeforeBar,
  terminalLiveCorporateActionIds,
} from "../lib/liveCorporateActions";
import {
  accountNotional,
  isMarginEconomics,
  marginAccountSnapshot,
  markToMarketPnl,
  pipValueInAccount,
  sourceQuotePrice,
  type InstrumentEconomics,
} from "../lib/fxTrading";
import {
  calculateTrainingReviewMetrics,
  refreshReviewEvidence,
  type DeterministicReviewMetrics,
} from "../lib/reviewMetrics";
import { calculateRiskSizedQuantity, estimateStopLossRisk, inferRiskSizingSide } from "../lib/riskSizing";
import {
  cancelPendingOrderFromTradingCommand,
  createCloseOrderFromTradingCommand,
  createOpenOrderFromTradingCommand,
  modifyProtectionFromTradingCommand,
  normalizeTradingCommand,
} from "../lib/tradingCommands";
import {
  evaluateOpeningGap,
  MIN_OPENING_GAP_THRESHOLD,
  nextOpeningGapMode,
  OPENING_GAP_THRESHOLD_DECIMALS,
  openingGapThresholdFromPrice,
  roundOpeningGapThreshold,
  type OpeningGapMode,
  type OpeningGapUnit,
} from "../lib/openingGapFilter";

/*
 * Legacy compatibility contracts intentionally remain documented at the shell boundary while
 * their reads/writes live in feature gateways: kline-replay-lab:last-training,
 * MOVING_AVERAGE_SETTINGS_KEY, REASON_TAGS_KEY, CUSTOM_REASON_TAGS_KEY,
 * QUICK_RANDOM_PATTERN_KEY, RANDOM_TRAINING_PATTERN_PRESETS_KEY.
 * normalizeReasonTagText is implemented by the settings gateway. The gateway transport preserves
 * fetch("/api/live-state") and fetch("/api/candles?instruments=1", { cache: "no-store" }) contracts.
 */

type View = "replay" | "performance" | "database" | "review" | "mt4";

const WATCHLIST_COLLAPSED_STORAGE_KEY = "kline-training:watchlist-collapsed";
const WATCHLIST_RECENT_STORAGE_KEY = "kline-training:watchlist-recent";

type Instrument = {
  id: string;
  symbol: string;
  name: string;
  market: string;
  timezone: string;
  pricePrecision: number;
  assetType?: InstrumentAssetType;
  marketCap?: number;
};
type InstrumentAssetType = "stock" | "index" | "fund" | "convertible-bond" | "other";
type AvailableInstrument = {
  id: string;
  short: string;
  label: string;
  market: string;
  assetType: InstrumentAssetType;
  timeframes: string[];
};
type LiveWatchMarket = LiveScanMarket | "FX" | "GOLD";
type LiveMarketResult = Omit<LiveScanResult, "market"> & { market: LiveWatchMarket };

function inferInstrumentAssetType(
  instrumentId: string,
  market: string,
  declaredType?: string,
): InstrumentAssetType {
  if (["stock", "index", "fund", "convertible-bond", "other"].includes(declaredType ?? "")) {
    return declaredType as InstrumentAssetType;
  }
  const [code, exchange = ""] = instrumentId.toUpperCase().split(".");
  const normalizedMarket = market.toUpperCase();
  if (normalizedMarket === "CN" || market === "A股") {
    if ((exchange === "SZ" && code.startsWith("399")) || (exchange === "SH" && code.startsWith("000"))) return "index";
    if ((exchange === "SH" && /^(110|113)/.test(code)) || (exchange === "SZ" && /^(123|127|128)/.test(code))) return "convertible-bond";
    if ((exchange === "SH" && /^(5|51|56|58)/.test(code)) || (exchange === "SZ" && /^(15|16|18)/.test(code))) return "fund";
    if (
      (exchange === "SH" && /^(600|601|603|605|688|689)/.test(code))
      || (exchange === "SZ" && /^(000|001|002|003|300|301)/.test(code))
      || (exchange === "BJ" && /^[489]/.test(code))
    ) return "stock";
    return "other";
  }
  return "stock";
}

function randomScopeIncludesMarket(
  mode: AppSettings["randomInstrumentMode"],
  selectedMarket: string,
  currentMarket: string,
  targetMarket: "CN" | "US",
) {
  if (mode === "all") return true;
  const scopedMarket = mode === "market" ? selectedMarket : currentMarket;
  return marketRuleCode(scopedMarket).toUpperCase() === targetMarket;
}

function performanceMarketCode(market: string | undefined, instrumentId: string) {
  const fallback = /\.(SH|SZ|BJ)$/i.test(instrumentId) ? "CN" : "US";
  const code = marketRuleCode((market ?? fallback).trim()).toUpperCase();
  if (code === "FOREX") return "FX";
  if (code === "METAL") return "GOLD";
  return code;
}

function performanceMarketLabel(market: string) {
  if (market === "CN") return "A股";
  if (market === "US") return "美股";
  if (market === "FX") return "外汇";
  if (market === "GOLD") return "黄金";
  return market;
}

function instrumentAssetLabel(item: Pick<AvailableInstrument, "market" | "assetType">) {
  if (item.assetType === "index") return "指数";
  if (item.assetType === "fund") return "基金";
  if (item.assetType === "convertible-bond") return "可转债";
  if (item.assetType === "other") return "其他证券";
  return item.market;
}

function isRandomInstrumentAllowed(item: AvailableInstrument, includeIndices: boolean) {
  if (item.assetType === "index") return includeIndices;
  return resolveMarketRules(marketRuleCode(item.market), item.id).tradingEnabled;
}

function isLowLiquidityUsSecurityByName(item: AvailableInstrument) {
  if (!isUsMarket(item.market)) return false;
  return /\b(rights?|warrants?|units?)\b/i.test(item.label);
}
function InstrumentPicker({
  value,
  instruments,
  onChange,
  ariaLabel,
}: {
  value: string;
  instruments: AvailableInstrument[];
  onChange: (instrumentId: string) => void;
  ariaLabel: string;
}) {
  const selected = instruments.find((item) => item.id === value);
  const selectedText = selected ? `${selected.short} · ${selected.label}` : value;
  const [query, setQuery] = useState(selectedText);
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    const isDefaultQuery = !normalized || normalized === selectedText.toLowerCase();
    const filtered = isDefaultQuery
      ? instruments
      : instruments.filter((item) => [item.id, item.short, item.label].some((value) => value.toLowerCase().includes(normalized)));
    const result = filtered.slice(0, 40);
    if (selected && isDefaultQuery) {
      return [selected, ...result.filter((item) => item.id !== selected.id)].slice(0, 40);
    }
    return result;
  }, [instruments, query, selected, selectedText]);

  return (
    <div className="instrument-picker">
      <input
        value={open ? query : selectedText}
        aria-label={ariaLabel}
        autoComplete="off"
        onFocus={(event) => {
          setQuery(selectedText);
          setOpen(true);
          event.currentTarget.select();
        }}
        onBlur={() => window.setTimeout(() => setOpen(false), 120)}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && matches[0]) {
            event.preventDefault();
            onChange(matches[0].id);
            setOpen(false);
          }
          if (event.key === "Escape") setOpen(false);
        }}
      />
      {open && (
        <div className="instrument-picker-menu" role="listbox" aria-label={`${ariaLabel}搜索结果`}>
          {matches.length ? matches.map((item) => (
            <button
              type="button"
              role="option"
              aria-selected={item.id === value}
              key={item.id}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                onChange(item.id);
                setOpen(false);
              }}
            >
              <strong>{item.short}</strong><span>{item.label}</span><small>{instrumentAssetLabel(item)}</small>
            </button>
          )) : <span className="instrument-picker-empty">没有匹配的品种</span>}
          {instruments.length > matches.length && <i>输入代码或名称继续筛选 · 最多显示 40 条</i>}
        </div>
      )}
    </div>
  );
}
type Coverage = Instrument & {
  qualityHold?: { from: number; reasons: string[] };
  estimatedCount?: boolean;
  timeframe: string;
  barCount: number;
  firstTimestamp: number;
  lastTimestamp: number;
  adjustmentType: string;
  source: string;
};
type CoverageResponse = {
  coverage: Coverage[];
  total: number;
  summary: { barCount: number; timeframeCount: number; hasNonSampleData?: boolean };
};
function coverageKey(item: Coverage) {
  return `${item.id}\u0000${item.timeframe}\u0000${item.adjustmentType}\u0000${item.source}`;
}
type PositionSide = "long" | "short";
type OrderAction = "open" | "close";
type SopDisciplineMetadata = {
  kind: "personal-sop";
  ruleId: string;
  ruleVersion: string;
  violation: "entry-mismatch" | "holding-limit";
};
type PendingOrder = {
  id: string;
  action: OrderAction;
  side: "buy" | "sell";
  qty: number;
  createdAt: number;
  positionId: string;
  decisionSubmissionId?: string;
  ruleId?: string;
  ruleVersion?: string;
  priceBand?: PriceBand | null;
  reservedCash?: number;
  executeAtTimestamp?: number;
  orderType?: OrderType;
  triggerPrice?: number;
  stopLoss?: number;
  takeProfit?: number;
  engineVersion?: string;
  reason?: ExecutionReason;
  originalQty?: number;
  filledQty?: number;
  sizingMode?: PositionSizeMode;
  riskPercent?: number;
  riskBudget?: number;
  openingGapMode?: OpeningGapMode;
  openingGapUnit?: OpeningGapUnit;
  openingGapThreshold?: number;
  openingGapReferencePrice?: number;
  reservedMargin?: number;
  instrumentEconomics?: InstrumentEconomics;
  discipline?: SopDisciplineMetadata;
};
type TrainingEmaOrderRun = EmaOrderSettings & {
  scope: string;
  id: string;
  ema: number;
  entry: { template: PendingOrder; entryDraft: Decision };
  waitingSince?: number;
  paused?: boolean;
  status?: string;
};
type PositionLot = {
  id: string;
  side: PositionSide;
  qty: number;
  entryPrice: number;
  entryTimestamp: number;
  entryOrderId: string;
  decisionSubmissionId?: string;
  entryOrderType?: OrderType;
  entryIntrabar?: boolean;
  status: "open" | "closed";
  exitPrice?: number;
  exitTimestamp?: number;
  exitOrderId?: string;
  realizedPnl?: number;
  grossRealizedPnl?: number;
  entryFee?: number;
  exitFee?: number;
  totalFees?: number;
  stopLoss?: number;
  takeProfit?: number;
  initialRisk?: number;
  exitReason?: ExecutionReason;
  intrabarAmbiguous?: boolean;
  engineVersion?: string;
  sizingMode?: PositionSizeMode;
  riskPercent?: number;
  riskBudget?: number;
  marginUsed?: number;
  instrumentEconomics?: InstrumentEconomics;
  discipline?: SopDisciplineMetadata;
};

function tradingCommandMarketFor(market: string, instrumentId: string, fallbackMarket: string): "CN" | "US" | "FX" | "GOLD" {
  const normalized = market.toUpperCase();
  if (normalized === "CN" || normalized === "US" || normalized === "FX" || normalized === "GOLD") return normalized;
  const id = instrumentId.toUpperCase();
  if (id.endsWith(".GOLD")) return "GOLD";
  if (id.endsWith(".FX")) return "FX";
  return fallbackMarket.toUpperCase() === "US" ? "US" : "CN";
}

type Execution = {
  id: string;
  orderId: string;
  positionId: string;
  action: OrderAction;
  side: "buy" | "sell";
  qty: number;
  price: number;
  timestamp: number;
  decisionSubmissionId?: string;
  realizedPnl: number;
  grossRealizedPnl?: number;
  rawPrice?: number;
  quotePrice?: number;
  quoteSide?: "bid" | "ask" | "mid";
  fee?: number;
  priceImpactCost?: number;
  orderType?: OrderType;
  triggerPrice?: number;
  reason?: ExecutionReason;
  intrabarAmbiguous?: boolean;
  partial?: boolean;
  remainingQty?: number;
  notionalValue?: number;
  marginImpact?: number;
  accountCurrency?: string;
  engineVersion?: string;
  barEvidence?: LiveExecutionBar;
  dataRevisionStatus?: "current" | "later-revised";
  ruleId?: string;
  ruleVersion?: string;
  discipline?: SopDisciplineMetadata;
};
type OrderRejection = {
  id: string;
  orderId?: string;
  code: string;
  message: string;
  timestamp: number;
  ruleId: string;
  ruleVersion: string;
  barEvidence?: LiveExecutionBar;
  dataRevisionStatus?: "current" | "later-revised";
};
type Decision = DecisionPlanValue;
type DecisionSubmission = DecisionRecord & { cursor: number; recordedAtCursor?: number };
type TrainingEvent = {
  id: string;
  sequence: number;
  type: string;
  barTimestamp?: number;
  payload: Record<string, unknown>;
  occurredAt: string;
};
type SnapshotMeta = {
  id: string;
  contentHash: string;
  instrumentId: string;
  timeframe: string;
  adjustmentType: string;
  barCount: number;
  firstTimestamp: number;
  lastTimestamp: number;
  createdAt: string;
};
type LiveCorporateActionLedgerEntry = {
  eventId: string;
  instrumentId: string;
  eventType: "cash-dividend" | "quantity-adjustment";
  date: string;
  timestamp: number;
  status: "applied" | "not-eligible" | "pending" | "corrected";
  source?: string;
  priceBasis?: "raw" | "adjusted" | "unknown";
  currency?: "CNY" | "USD";
  amount?: number;
  quantityBefore?: number;
  quantityAfter?: number;
  reason?: string;
  revision?: string | null;
  eventFingerprint?: string;
  appliedAt: string;
};
type LivePortfolioRecord = {
  id: string;
  /** New shared-account records carry this link; null means legacy history. */
  accountId?: string;
  instrumentId: string;
  symbol: string;
  name: string;
  market: LiveWatchMarket;
  latestTimestamp: number;
  latestClose: number;
  scanTimestamp: number;
  presetIds: string[];
  presetNames: string[];
  positions: PositionLot[];
  pendingOrders: PendingOrder[];
  executions: Execution[];
  orderRejections: OrderRejection[];
  tradingMode: TradingMode;
  initialCapital: number;
  cashBalance: number;
  accountVersion?: number;
  payloadVersion?: number;
  lastProcessedTimestamp?: number;
  lastProcessedRevision?: string;
  dataRevisionStatus?: "current" | "later-revised" | "unknown";
  corporateActionEvents?: LiveCorporateActionLedgerEntry[];
  /** The decision card belongs to the live ledger when the user is observing a symbol. */
  decision?: Decision;
  decisionSubmissions?: DecisionSubmission[];
  updatedAt: string;
};
type LiveAccountRecord = LiveMarketAccountSnapshot;
type LiveWatchRecord = {
  id: string;
  instrumentId: string;
  symbol: string;
  name: string;
  market: LiveWatchMarket;
  latestTimestamp: number;
  latestClose: number;
  /** Baseline price captured when the symbol was added (stored in the legacy observation_close field). */
  observationTimestamp?: number;
  observationClose?: number;
  /** Legacy simulated-fill fields retained only for old database records. */
  entryTimestamp?: number;
  entryPrice?: number;
  scanTimestamp: number;
  presetIds: string[];
  presetNames: string[];
  updatedAt: string;
};

type LiveNavigatorSource = "scan" | "portfolio" | "watch" | "list";

// Older live rows stored conditional-order fields inside priceBand. Keep the
// reader below for those rows; new writes use the versioned complete payload
// in the live ledger and leave priceBand reserved for actual price bands.
const LIVE_ORDER_METADATA_KEY = "__klineOrderMetadata";
type LiveOrderMetadata = Pick<PendingOrder, "orderType" | "triggerPrice" | "stopLoss" | "takeProfit">;

function normalizeLiveOrderMetadata(value: unknown): LiveOrderMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const candidate = value as Partial<LiveOrderMetadata>;
  const metadata: LiveOrderMetadata = {};
  if (candidate.orderType === "market" || candidate.orderType === "limit" || candidate.orderType === "stop") {
    metadata.orderType = candidate.orderType;
  }
  for (const key of ["triggerPrice", "stopLoss", "takeProfit"] as const) {
    const numberValue = Number(candidate[key]);
    if (Number.isFinite(numberValue) && numberValue > 0) metadata[key] = numberValue;
  }
  return Object.keys(metadata).length ? metadata : null;
}

function restoreLivePendingOrder(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  const order = value as PendingOrder;
  if (!order.priceBand || typeof order.priceBand !== "object") return order;
  const storedBand = order.priceBand as PriceBand & Record<string, unknown>;
  const metadata = normalizeLiveOrderMetadata(storedBand[LIVE_ORDER_METADATA_KEY]);
  if (!metadata) return order;
  const band = { ...storedBand };
  delete band[LIVE_ORDER_METADATA_KEY];
  const hasPriceBand = ["referenceClose", "lower", "upper", "ratio"]
    .every((key) => Number.isFinite(Number(band[key])));
  return {
    ...order,
    ...metadata,
    priceBand: hasPriceBand ? band as PriceBand : null,
  };
}

function serializeLivePendingOrder(order: PendingOrder): PendingOrder {
  return order;
}

function serializeLivePortfolio(record: LivePortfolioRecord): LivePortfolioRecord {
  return {
    ...record,
    pendingOrders: record.pendingOrders.map(serializeLivePendingOrder),
  };
}

function livePortfolioResult(portfolio: LivePortfolioRecord): LiveMarketResult {
  return {
    instrumentId: portfolio.instrumentId,
    symbol: portfolio.symbol,
    name: portfolio.name,
    market: portfolio.market,
    timestamp: portfolio.latestTimestamp,
    close: portfolio.latestClose,
    changePct: 0,
    volume: 0,
    turnover: 0,
    averageVolume: 0,
    averageTurnover: 0,
    presetIds: portfolio.presetIds,
    presetNames: portfolio.presetNames,
  };
}

function liveWatchResult(watch: LiveWatchRecord): LiveMarketResult {
  return {
    instrumentId: watch.instrumentId,
    symbol: watch.symbol,
    name: watch.name,
    market: watch.market,
    timestamp: watch.latestTimestamp,
    close: watch.latestClose,
    changePct: 0,
    volume: 0,
    turnover: 0,
    averageVolume: 0,
    averageTurnover: 0,
    presetIds: watch.presetIds,
    presetNames: watch.presetNames,
  };
}

function watchlistItemResult(item: WatchlistItem, quote?: WatchlistQuote): LiveMarketResult {
  return { ...item, market: item.market as LiveWatchMarket, timestamp: quote?.timestamp ?? 0, close: quote?.close ?? 0, changePct: quote?.changePct ?? Number.NaN, volume: 0, turnover: 0, averageVolume: 0, averageTurnover: 0, presetIds: [], presetNames: [] };
}

function liveWatchObservationPrice(watch: LiveWatchRecord) {
  return typeof watch.observationClose === "number"
    && Number.isFinite(watch.observationClose)
    && watch.observationClose > 0
    ? watch.observationClose
    : watch.latestClose;
}

function liveWatchObservationTimestamp(watch: LiveWatchRecord) {
  // `scanTimestamp` is the signal/observation day.  Older records may have
  // had `observationTimestamp` backfilled from the latest price, so prefer the
  // original scan day whenever it is available.
  if (typeof watch.scanTimestamp === "number" && Number.isFinite(watch.scanTimestamp) && watch.scanTimestamp > 0) {
    return watch.scanTimestamp;
  }
  return typeof watch.observationTimestamp === "number"
    && Number.isFinite(watch.observationTimestamp)
    ? watch.observationTimestamp
    : watch.latestTimestamp;
}

function liveWatchHasLaterPrice(watch: LiveWatchRecord) {
  const observationTimestamp = liveWatchObservationTimestamp(watch);
  return Number.isFinite(watch.latestTimestamp)
    && Number.isFinite(observationTimestamp)
    && watch.latestTimestamp > observationTimestamp;
}

type SnapshotTradeContext = {
  averageDailyVolume?: number;
  averageDailyTurnover?: number;
  marketCap?: number;
};
type SnapshotTradeContextMap = Record<string, Record<string, SnapshotTradeContext>>;
type TrainingState = {
  version: 10;
  cursor: number;
  cursorTimestamp?: number;
  dataIndexOffset?: number;
  dataSignature?: string;
  dataSnapshotId?: string;
  snapshotHash?: string;
  randomSeed: string;
  positions: PositionLot[];
  pendingOrders: PendingOrder[];
  executions: Execution[];
  orderRejections: OrderRejection[];
  decision: Decision;
  decisionSubmissions: DecisionSubmission[];
  orderQty?: number;
  orderType?: OrderType;
  orderTriggerPrice?: string;
  orderStopLoss?: string;
  orderTakeProfit?: string;
  positionSizeMode: PositionSizeMode;
  riskPercent: number;
  drawings: PersistedDrawing[];
  events: TrainingEvent[];
  marketRules?: MarketRuleProfile;
  trainingTask?: TrainingTask;
  tradingMode: TradingMode;
  initialCapital: number;
  cashBalance: number;
  executionProfile: ExecutionCostProfile;
  executionEngineVersion: string;
  reviewMetrics?: DeterministicReviewMetrics;
  pnlSnapshot?: {
    realized: number;
    floating: number;
    total: number;
    openPositions: number;
    closedPositions: number;
    returnPct?: number;
    equity?: number;
    cashBalance?: number;
  };
};
type TrainingSession = ReviewSessionDetail;

type ReviewChartSnapshot = {
  sessionId: string;
  snapshotId: string;
  instrument: Instrument;
  candles: KLineData[];
  dataIndexOffset: number;
  adjustmentType?: string;
};

type ReviewChartLoadState = {
  requestKey: string;
  snapshot: ReviewChartSnapshot | null;
  error: string;
  corporateActions?: CorporateActionEvent[];
  corporateActionsError?: string;
};

function compareTrainingSessionsByCreatedAt(left: ReviewSessionHeader, right: ReviewSessionHeader) {
  return compareReviewSessions(left, right);
}

function compareTrainingSessionSummariesByCreatedAt(
  left: { session: ReviewSessionHeader },
  right: { session: ReviewSessionHeader },
) {
  return compareTrainingSessionsByCreatedAt(left.session, right.session);
}

function formatReviewSessionTimestamp(timestamp: number | null) {
  return timestamp === null ? "—" : new Date(timestamp).toLocaleString("zh-CN");
}

type DuplicateMarketWarning = {
  session: TrainingSession;
  state: TrainingState;
  overlapBars: number;
  currentBarCount: number;
  overlapRatio: number;
};
type RestorePreviewKind = "trash" | "duplicate";
type DuplicateTrainingPreview = {
  session: TrainingSession;
  state: TrainingState;
  returnSession: TrainingSession;
};
type RestoreRequest = {
  id: string;
  instrumentId: string;
  timeframe: string;
  state: TrainingState;
  updatedAt?: string;
  preview?: boolean;
  previewKind?: RestorePreviewKind;
  evidenceTimestamp?: number;
};
type NewTaskRequest = {
  instrumentId: string;
  timeframe: string;
  draft: TrainingTaskDraft;
  snapshotId?: string;
  selectionTimeframe?: string;
};
type MistakeSource = {
  session: TrainingSession;
  state: TrainingState;
  count: number;
  targetCursor: number;
  label: string;
};
type TaskSetupKind = "configured" | "random";
type PerformanceFilters = {
  instrumentId: string;
  market: string;
  timeframe: string;
  accountingMode: "all" | TradingMode;
  modeLabel: string;
  patternPresetId: string;
  status: "all" | "active" | "completed";
  outcome: "all" | "profit" | "loss" | "flat";
  dateFrom: string;
  dateTo: string;
};
type LivePerformanceFilters = {
  accountScope: string;
  buyDateFrom: string;
  buyDateTo: string;
  market: "all" | LiveWatchMarket;
  holdingStatus: "all" | "holding" | "pending" | "closed";
  outcome: "all" | "profit" | "loss" | "flat";
};
type SyncedPreferences = {
  version: 1;
  appSettings: AppSettings;
  patternPresets: PatternPreset[];
  patternPresetAction?: "restore-defaults";
  movingAverageSettings: MovingAverageSettings;
  macdSettings?: MacdSettings;
  atrSettings?: AtrSettings;
  reasonTags?: string[];
  deletedReasonTags?: string[];
  reasonTagChanges?: DecisionReasonTagChanges;
  customReasonTags: string[];
  drawingPreferences: {
    magnetMode: "normal" | "weak_magnet" | "strong_magnet";
    color: string;
    lineWidth: number;
    groupTools: Record<string, string>;
  };
  liveScanSettings?: {
    market: LiveWatchMarket;
    presetIds: string[];
    minPrice: string;
    maxPrice: string;
    minVolume: string;
    minChangePct: string;
    maxChangePct: string;
    excludeLimitUp?: boolean;
    lookbackDays?: number;
    sort: LiveScanSort;
    limit: number;
  };
  liveScanData?: LiveScanResponse | null;
  liveNavigatorResume?: {
    source: "scan" | "portfolio" | "watch";
    index: number;
    instrumentId?: string;
  };
  liveScanResume?: {
    index: number;
    instrumentId?: string;
  };
};

/**
 * The live ledger is shared by all screens, so a symbol switch must never
 * make one symbol's orders appear in another symbol.  Older builds could
 * persist the same position/order ids into several portfolios.  Remove
 * those ambiguous records instead of attributing them to an arbitrary
 * symbol; a pending order with no duplicate id is still retained.
 */
function sanitizeLivePortfolios(value: unknown): LivePortfolioRecord[] {
  if (!Array.isArray(value)) return [];
  const candidates = value.filter((item): item is LivePortfolioRecord => (
    Boolean(item)
    && typeof item === "object"
    && typeof (item as LivePortfolioRecord).instrumentId === "string"
    && Boolean((item as LivePortfolioRecord).instrumentId)
  ));
  const countIds = (items: Array<{ id?: unknown }>) => {
    const counts = new Map<string, number>();
    for (const item of items) {
      if (typeof item.id !== "string" || !item.id) continue;
      counts.set(item.id, (counts.get(item.id) ?? 0) + 1);
    }
    return counts;
  };
  const positionCounts = countIds(candidates.flatMap((portfolio) => Array.isArray(portfolio.positions) ? portfolio.positions : []));
  const pendingCounts = countIds(candidates.flatMap((portfolio) => Array.isArray(portfolio.pendingOrders) ? portfolio.pendingOrders : []));
  const executionCounts = countIds(candidates.flatMap((portfolio) => Array.isArray(portfolio.executions) ? portfolio.executions : []));
  const seenPortfolios = new Set<string>();

  return candidates.flatMap((raw) => {
    const instrumentId = raw.instrumentId;
    if (seenPortfolios.has(instrumentId)) return [];
    seenPortfolios.add(instrumentId);
    const positions = (Array.isArray(raw.positions) ? raw.positions : []).filter((item): item is PositionLot => {
      const position = item as Partial<PositionLot>;
      return typeof position.id === "string"
        && position.id.length > 0
        && positionCounts.get(position.id) === 1
        && (position.side === "long" || position.side === "short")
        && (position.status === "open" || position.status === "closed")
        && Number.isFinite(position.qty) && Number(position.qty) > 0
        && Number.isFinite(position.entryPrice) && Number(position.entryPrice) > 0
        && Number.isFinite(position.entryTimestamp)
        && typeof position.entryOrderId === "string" && position.entryOrderId.length > 0
        && (position.status !== "closed" || (Number.isFinite(position.exitPrice) && Number.isFinite(position.exitTimestamp)));
    });
    const positionIds = new Set(positions.map((position) => position.id));
    const pendingOrders = (Array.isArray(raw.pendingOrders) ? raw.pendingOrders : [])
      .map(restoreLivePendingOrder)
      .filter((item): item is PendingOrder => {
      const order = item as Partial<PendingOrder>;
      return typeof order.id === "string"
        && order.id.length > 0
        && pendingCounts.get(order.id) === 1
        && (order.action === "open" || order.action === "close")
        && (order.side === "buy" || order.side === "sell")
        && Number.isFinite(order.qty) && Number(order.qty) > 0
        && Number.isFinite(order.createdAt)
        && typeof order.positionId === "string" && order.positionId.length > 0
        // A close order without its open lot is an orphan from the old bug.
        && (order.action === "open" || positionIds.has(order.positionId));
      });
    const executions = (Array.isArray(raw.executions) ? raw.executions : []).filter((item): item is Execution => {
      const execution = item as Partial<Execution>;
      return typeof execution.id === "string"
        && execution.id.length > 0
        && executionCounts.get(execution.id) === 1
        && typeof execution.orderId === "string" && execution.orderId.length > 0
        && typeof execution.positionId === "string" && positionIds.has(execution.positionId)
        && (execution.action === "open" || execution.action === "close")
        && (execution.side === "buy" || execution.side === "sell")
        && Number.isFinite(execution.qty) && Number(execution.qty) > 0
        && Number.isFinite(execution.price) && Number.isFinite(execution.timestamp)
        && Number.isFinite(execution.realizedPnl);
    });
    const decision = normalizePersistedDecision(raw.decision);
    const decisionSubmissions = cloneDecisionSubmissions(raw.decisionSubmissions);
    const hasPendingOrder = pendingOrders.length > 0;
    // Drop empty ledgers so an old zero-result row cannot reappear.  A
    // legitimate break-even closed trade is still a real trade and must be
    // kept when its ids are unique; only the duplicate/orphan records above
    // are removed by this migration.
    if (!positions.length && !hasPendingOrder && !hasDecisionContent(decision, decisionSubmissions)) return [];
    return [{
      ...raw,
      id: instrumentId,
      instrumentId,
      positions,
      pendingOrders,
      executions,
      orderRejections: Array.isArray(raw.orderRejections) ? raw.orderRejections : [],
      ...(decision ? { decision } : {}),
      ...(decisionSubmissions.length ? { decisionSubmissions } : {}),
    }];
  }).slice(0, 500);
}

function sanitizeLiveAccounts(value: unknown): LiveAccountRecord[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  return value.flatMap((item) => {
    const account = normalizeLiveMarketAccountSnapshot(item);
    if (!account || seenIds.has(account.id)) return [];
    seenIds.add(account.id);
    return [account];
  }).slice(0, 100);
}

function sanitizeLiveWatchlist(value: unknown): LiveWatchRecord[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const watch = item as LiveWatchRecord;
    if (!watch.instrumentId || typeof watch.instrumentId !== "string" || seen.has(watch.instrumentId)) return [];
    if (watch.market !== "CN" && watch.market !== "US" && watch.market !== "FX" && watch.market !== "GOLD") return [];
    seen.add(watch.instrumentId);
    return [{ ...watch, id: `watch:${watch.instrumentId}` }];
  }).slice(0, 500);
}

function sanitizeRecentLiveResults(value: unknown): LiveMarketResult[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const candidate = item as Partial<LiveMarketResult>;
    if (typeof candidate.instrumentId !== "string" || !candidate.instrumentId || seen.has(candidate.instrumentId)) return [];
    const market = typeof candidate.market === "string" ? candidate.market : "";
    if (!["CN", "US", "FX", "GOLD"].includes(market)) return [];
    seen.add(candidate.instrumentId);
    return [{
      instrumentId: candidate.instrumentId,
      symbol: typeof candidate.symbol === "string" && candidate.symbol ? candidate.symbol : candidate.instrumentId,
      name: typeof candidate.name === "string" && candidate.name ? candidate.name : candidate.instrumentId,
      // FX/GOLD entries are read-only latest-history views. The recent list
      // shares the live result shape so it can render without a second list
      // component; the click handler routes those markets back to history.
      market: market as LiveWatchMarket,
      timestamp: Number.isFinite(candidate.timestamp) ? Number(candidate.timestamp) : 0,
      close: Number.isFinite(candidate.close) ? Number(candidate.close) : 0,
      changePct: Number.isFinite(candidate.changePct) ? Number(candidate.changePct) : 0,
      volume: Number.isFinite(candidate.volume) ? Number(candidate.volume) : 0,
      turnover: Number.isFinite(candidate.turnover) ? Number(candidate.turnover) : 0,
      averageVolume: Number.isFinite(candidate.averageVolume) ? Number(candidate.averageVolume) : 0,
      averageTurnover: Number.isFinite(candidate.averageTurnover) ? Number(candidate.averageTurnover) : 0,
      presetIds: Array.isArray(candidate.presetIds) ? candidate.presetIds.filter((id): id is string => typeof id === "string") : [],
      presetNames: Array.isArray(candidate.presetNames) ? candidate.presetNames.filter((name): name is string => typeof name === "string") : [],
    } satisfies LiveMarketResult];
  }).slice(0, 50);
}

const defaultPerformanceFilters: PerformanceFilters = {
  instrumentId: "all",
  market: "all",
  timeframe: "all",
  accountingMode: "all",
  modeLabel: "all",
  patternPresetId: "all",
  status: "all",
  outcome: "all",
  dateFrom: "",
  dateTo: "",
};
const defaultLivePerformanceFilters: LivePerformanceFilters = {
  accountScope: "current",
  buyDateFrom: "",
  buyDateTo: "",
  market: "all",
  holdingStatus: "all",
  outcome: "all",
};
const defaultDecision: Decision = {
  marketState: "",
  location: "",
  reasons: [],
  stop: "",
  target: "",
  note: "",
};

function normalizePersistedDecision(value: unknown): Decision | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const raw = value as Partial<Decision>;
  return {
    ...normalizeTemplate(raw),
    marketState: typeof raw.marketState === "string" ? raw.marketState : "",
    location: typeof raw.location === "string" ? raw.location : "",
    reasons: Array.isArray(raw.reasons) ? raw.reasons.filter((reason): reason is string => typeof reason === "string") : [],
    stop: typeof raw.stop === "string" ? raw.stop : "",
    target: typeof raw.target === "string" ? raw.target : "",
    note: typeof raw.note === "string" ? raw.note : "",
  };
}

function hasDecisionContent(value: unknown, submissions?: unknown): boolean {
  if (Array.isArray(submissions) && submissions.length > 0) return true;
  const decision = normalizePersistedDecision(value);
  return Boolean(decision && hasDecisionPlanContent(decision));
}

function cloneDecisionSubmissions(value: unknown): DecisionSubmission[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is DecisionSubmission => (
    Boolean(item)
    && typeof item === "object"
    && typeof (item as DecisionSubmission).id === "string"
    && typeof (item as DecisionSubmission).barTimestamp === "number"
    && typeof (item as DecisionSubmission).cursor === "number"
    && typeof (item as DecisionSubmission).referencePrice === "number"
    && Boolean(normalizePersistedDecision((item as DecisionSubmission).decision))
  )).map((item) => {
    const normalized = normalizePersistedDecision(item.decision) ?? { ...defaultDecision };
    return {
      ...item,
      decision: { ...normalized, reasons: [...normalized.reasons] },
    };
  });
}

function latestEntryDecisionId(submissions: DecisionSubmission[], timestamp: number) { return latestEntryDecisionRecord(submissions, timestamp)?.id; }

function backfillCandidatePositions(
  positions: PositionLot[],
  submissions: DecisionSubmission[],
  targetTimestamp: number,
  currentTimestamp: number,
) {
  const nextDecisionTimestamp = submissions
    .filter((submission) => !submission.autoGenerated && submission.barTimestamp > targetTimestamp)
    .sort((left, right) => left.barTimestamp - right.barTimestamp)
    .at(0)?.barTimestamp;
  return positions
    .filter((position) => (
      position.entryTimestamp >= targetTimestamp
      && position.entryTimestamp <= currentTimestamp
      && (nextDecisionTimestamp == null || position.entryTimestamp < nextDecisionTimestamp)
      && position.decisionSubmissionId == null
    ))
    .sort((left, right) => left.entryTimestamp - right.entryTimestamp || left.id.localeCompare(right.id));
}

const defaultInstruments = [
  { id: "600519.SH", short: "600519", label: "贵州茅台", market: "A股", assetType: "stock" as const, timeframes: ["1d", "1w"] },
  { id: "AAPL.US", short: "AAPL", label: "Apple", market: "美股", assetType: "stock" as const, timeframes: ["1d"] },
];

function normalizeAvailableInstrument(item: Instrument & { timeframes?: string[] }): AvailableInstrument | null {
  const availableTimeframes = (item.timeframes ?? []).filter((value) => TIMEFRAME_IDS.includes(value as typeof TIMEFRAME_IDS[number]));
  if (!availableTimeframes.length) return null;
  return {
    id: item.id,
    short: item.symbol,
    label: item.name,
    market: marketSelectionLabel(item.market) || item.market,
    assetType: inferInstrumentAssetType(item.id, item.market, item.assetType),
    timeframes: availableTimeframes,
  };
}

const coveragePageSize = 100;
function drawingsEqual(left: PersistedDrawing[], right: PersistedDrawing[]) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

function money(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}`;
}

function percent(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(2)}%`;
}

function priceDelta(value: number) {
  return `${value >= 0 ? "+" : ""}${value.toFixed(4)}`;
}

function profitFactorLabel(value: number | null, infinite = false) {
  if (infinite) return "∞";
  if (value === null) return "—";
  if (!Number.isFinite(value)) return "∞";
  return value.toFixed(2);
}

function orderTypeLabel(value: OrderType | undefined) {
  if (value === "limit") return "限价单（Limit Order）";
  if (value === "stop") return "突破单（Stop Order）";
  return "市价";
}

function exitReasonLabel(value: ExecutionReason | undefined) {
  if (value === "stop_loss") return "止损";
  if (value === "take_profit") return "止盈";
  if (value === "training_end") return "训练结束";
  if (value === "session_end") return "交易时段结束";
  if (value === "liquidation") return "保证金强平";
  return "手动平仓";
}

function DecisionLinkedTradeSummary({ positions, tradingMode, marginInstrument, dateLabel, priceLabel, onEvidence, compact = false, action, onUnlink }: {
  positions: PositionLot[]; tradingMode: TradingMode; marginInstrument: boolean;
  dateLabel: (timestamp: number) => string; priceLabel: (price: number | undefined) => string;
  onEvidence: (timestamp: number, label: string) => void; compact?: boolean; action?: React.ReactNode; onUnlink?: (id: string) => void;
}) {
  return <DecisionTradeSummary compact={compact} action={action} onUnlink={onUnlink} trades={positions.map(position => ({
    id: position.id, label: '交易 #' + position.id.slice(0, 8), side: position.side,
    quantity: marginInstrument ? position.qty.toFixed(2) + ' 手' : '数量 ' + position.qty,
    result: position.status === 'closed' ? tradingMode === 'capital' ? money(position.realizedPnl ?? 0) : percent(positionReturnPct(position, position.exitPrice ?? position.entryPrice)) : '持仓中',
    tone: position.status === 'closed' ? (position.realizedPnl ?? 0) >= 0 ? 'up' : 'down' : undefined,
    entryTime: dateLabel(position.entryTimestamp), entryPrice: priceLabel(position.entryPrice),
    exitTime: position.exitTimestamp ? dateLabel(position.exitTimestamp) : undefined, exitPrice: priceLabel(position.exitPrice),
    note: position.status === 'closed' ? exitReasonLabel(position.exitReason) + (position.intrabarAmbiguous ? ' · 同根冲突' : '') : undefined,
  }))} onEvidence={(id, event) => { const position = positions.find(item => item.id === id); if (position) onEvidence(event === 'entry' ? position.entryTimestamp : position.exitTimestamp ?? position.entryTimestamp, event === 'entry' ? '入场' : '出场'); }} />;
}

type TrainingPnlStats = {
  closedSessionPositions: PositionLot[];
  closedTradePnls: number[];
  closedTradeReturns: number[];
  winningTrades: number;
  losingTrades: number;
  flatTrades: number;
  pnl: NonNullable<TrainingState["pnlSnapshot"]>;
  returnPct: number;
  realizedReturnPct: number;
  floatingReturnPct: number;
};

type TrainingSessionHabitTrade = {
  pnl: number;
  returnPct: number;
  holdingBars: number;
  entryTimestamp: number;
  exitTimestamp?: number;
  entryPrice: number;
  market: string;
  patterns: string[];
  decision?: HabitTrade["decision"];
};

type TrainingSessionSummary = {
  session: TrainingSession;
  state: TrainingState;
  hasMeaningfulActivity: boolean;
  task?: TrainingTask;
  pnl: TrainingPnlStats["pnl"];
  returnPct: number;
  progressSummary: { revealed: number; total: number; percent: number };
  modeLabel: string;
  rangeLabel: string;
  closedTradePnls: number[];
  closedTradeReturns: number[];
  winningTrades: number;
  losingTrades: number;
  flatTrades: number;
  realizedReturnPct: number;
  floatingReturnPct: number;
  planScores: number[];
  habitTrades: TrainingSessionHabitTrade[];
};

function trainingPnlStats(state: TrainingState): TrainingPnlStats {
  const closedSessionPositions = state.positions.filter((position) => position.status === "closed");
  const openSessionPositions = state.positions.filter((position) => position.status === "open");
  const closedTradePnls = closedSessionPositions.map((position) => position.realizedPnl ?? 0);
  const closedTradeReturns = closedSessionPositions.map((position) => (
    positionReturnPct(position, position.exitPrice ?? position.entryPrice)
  ));
  const winningTrades = closedTradePnls.filter((value) => value > 0).length;
  const losingTrades = closedTradePnls.filter((value) => value < 0).length;
  const flatTrades = closedTradePnls.length - winningTrades - losingTrades;
  const pnl = state.pnlSnapshot ?? {
    realized: closedTradePnls.reduce((sum, value) => sum + value, 0),
    floating: 0,
    total: closedTradePnls.reduce((sum, value) => sum + value, 0),
    openPositions: openSessionPositions.length,
    closedPositions: closedSessionPositions.length,
  };
  const returnPct = pnl.returnPct ?? portfolioReturnPct(closedSessionPositions, 0);
  const realizedReturnPct = portfolioReturnPct(closedSessionPositions, 0);
  const entryNotional = (position: PositionLot) => accountNotional(
    position.entryPrice,
    position.qty,
    position.instrumentEconomics ?? state.marketRules?.instrumentEconomics,
  ) ?? position.entryPrice * position.qty;
  const openEntryNotional = openSessionPositions.reduce(
    (sum, position) => sum + entryNotional(position),
    0,
  );
  const floatingReturnPct = openEntryNotional > 0 ? pnl.floating / openEntryNotional * 100 : 0;
  return {
    closedSessionPositions,
    closedTradePnls,
    closedTradeReturns,
    winningTrades,
    losingTrades,
    flatTrades,
    pnl,
    returnPct,
    realizedReturnPct,
    floatingReturnPct,
  };
}

function estimatedHoldingBars(timeframe: string, entryTimestamp: number, exitTimestamp?: number) {
  if (!exitTimestamp || exitTimestamp <= entryTimestamp) return 1;
  const intervalMs = timeframeLookbackMs(timeframe) ?? timeframeLookbackMs("1d")!;
  return Math.max(1, Math.round((exitTimestamp - entryTimestamp) / intervalMs));
}

function PerformanceInsightCard({
  title,
  description,
  items,
  formatResult,
  wide = false,
  emptyText = "当前筛选范围还没有可用于此项分析的数据。",
}: {
  title: string;
  description: string;
  items: PerformanceBreakdown[];
  formatResult: (value: number) => string;
  wide?: boolean;
  emptyText?: string;
}) {
  const best = items.find((item) => item.eligible);
  return (
    <article className={`performance-analysis-card${wide ? " wide" : ""}`}>
      <header>
        <div><span>{best ? "当前最优" : "样本积累中"}</span><h3>{title}</h3></div>
        <small>{description}</small>
      </header>
      {items.length ? (
        <div className="performance-analysis-list">
          {items.map((item) => (
            <div className={item === best ? "best" : ""} key={item.key}>
              <strong title={item.label}>{item.label}</strong>
              <span className={item.averageResult >= 0 ? "up" : "down"}>{formatResult(item.averageResult)} / 笔</span>
              <small>{item.samples} 笔 · 胜率 {item.winRate}% · PF {profitFactorLabel(item.profitFactor)}{item.eligible ? "" : " · 样本不足"}</small>
            </div>
          ))}
        </div>
      ) : <div className="performance-analysis-empty">{emptyText}</div>}
    </article>
  );
}

function randomUint32() {
  const values = new Uint32Array(1);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(values);
    return values[0];
  }
  return Math.floor(Math.random() * 0x1_0000_0000);
}

function randomItem<T>(items: T[]) {
  if (!items.length) return undefined;
  return items[randomUint32() % items.length];
}

function formatDate(timestamp: number, timeframe: string, timeZone?: string) {
  const date = new Date(timestamp);
  return (timeframeMinutes(timeframe) ?? 24 * 60) < 24 * 60
    ? date.toLocaleString("zh-CN", { timeZone, month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString("zh-CN", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
}

function createTrainingEvent(
  sequence: number,
  type: string,
  barTimestamp?: number,
  payload: Record<string, unknown> = {},
): TrainingEvent {
  return {
    id: createUuid(),
    sequence,
    type,
    barTimestamp,
    payload,
    occurredAt: new Date().toISOString(),
  };
}

function decisionScore(decision: Decision) {
  return decisionPlanScore(decision);
}

function eventLabel(type: string) {
  const labels: Record<string, string> = {
    session_created: "开始训练",
    session_restored: "恢复训练",
    session_manually_saved: "手动保存",
    decision_submitted: "提交事前决策",
    decision_updated: "编辑事前决策",
    decision_trade_linked: "关联计划交易",
    decision_trade_unlinked: "取消计划交易关联",
    decision_deleted: "删除事前决策",
    reason_tag_updated: "编辑交易理由标签",
    reason_tag_deleted: "删除交易理由标签",
    decision_changed: "编辑决策草稿",
    replay_advanced: "推进K线",
    replay_rewound: "回看上一根",
    order_queued: "提交委托",
    order_queued_for_next_session: "预约次日开盘平仓",
    order_cancelled: "撤销委托",
    orders_filled: "订单成交",
    [CASH_DIVIDEND_INCOME_EVENT_TYPE]: "分红收入计入模拟账户",
    drawings_changed: "更新图表标记",
    playback_toggled: "切换自动播放",
    playback_speed_changed: "调整播放速度",
    order_quantity_changed: "调整下单数量",
    order_rejected: "市场规则拒单",
    orders_rejected: "成交阶段拒单",
    sop_entry_blocked: "个人 SOP 拦截开仓",
    sop_holding_limit_warning: "个人 SOP 持仓超限提示",
    sop_auto_close_queued: "个人 SOP 自动预约平仓",
    positions_settled_at_training_end: "训练结束自动平仓",
    positions_settled_at_replay_session_end: "交易时段结束自动平仓",
    training_completed: "训练自动结束",
    training_revealed: "解除盲测并继续观察",
  };
  return labels[type] ?? type;
}

const nonMutatingTrainingEventTypes = new Set([
  "replay_advanced",
  "replay_rewound",
  "playback_toggled",
  "playback_speed_changed",
]);

function priceLimitReference(
  bars: KLineData[],
  cursor: number,
  timezone: string,
) {
  const current = bars[cursor];
  const next = bars[cursor + 1];
  if (!current) return 0;
  if (!next || tradingDate(current.timestamp, timezone) !== tradingDate(next.timestamp, timezone)) {
    return current.close;
  }
  const session = tradingDate(current.timestamp, timezone);
  for (let index = cursor - 1; index >= 0; index -= 1) {
    if (tradingDate(bars[index].timestamp, timezone) !== session) return bars[index].close;
  }
  return current.close;
}

function replayPriceBand(
  rules: MarketRuleProfile,
  bars: KLineData[],
  cursor: number,
  timezone: string,
  timeframe: string,
) {
  // A weekly bar spans several sessions, so a daily price-limit band cannot be
  // inferred from its previous weekly close. Daily data is ordered from listing
  // onward in the complete local A-share library, which lets us honor IPO days.
  if (rules.priceLimitRatio == null || timeframe === "1w" || timeframe === "1mo") return null;
  const listedTradingDay = timeframe === "1d" ? cursor + 2 : undefined;
  return createPriceBand(
    rules,
    priceLimitReference(bars, cursor, timezone),
    listedTradingDay,
  );
}

function createOrderRejection(
  validation: RuleValidation,
  rules: MarketRuleProfile,
  timestamp: number,
  orderId?: string,
): OrderRejection {
  return {
    id: createUuid(),
    orderId,
    code: validation.code ?? "market_rule_rejected",
    message: validation.message ?? "委托不符合当前市场规则",
    timestamp,
    ruleId: rules.id,
    ruleVersion: rules.version,
  };
}

const ignoreProtectionPriceSelect = () => undefined;
const rejectProtectionLineMove = () => false;
const ignoreCandleContextMenu = () => undefined;
const ignoreDrawingsChange = () => undefined;
const ignoreDrawingSelect = () => undefined;

function clonePatternPresetValue(preset: PatternPreset): PatternPreset {
  return {
    ...preset,
    parameters: { ...preset.parameters },
    ...(preset.conditions
      ? { conditions: preset.conditions.map((condition) => ({ ...condition, parameters: { ...condition.parameters } })) }
      : {}),
  };
}

function ChartOhlc({ bars, precision, inspection }: { bars: KLineData[]; precision: number; inspection: ReturnType<typeof createChartInspection> }) {
  const hovered = useSyncExternalStore(inspection.subscribe, inspection.read, () => null);
  const index = inspectedIndex(bars, hovered);
  const currentBar = bars[index];
  if (!currentBar) return null;
  const previousClose = bars[index - 1]?.close;
  return (['open', 'high', 'low', 'close'] as const).map(field => (
    <span key={field} className={quoteDirection(currentBar[field], previousClose, precision)}>
      {field[0].toUpperCase()} {currentBar[field].toFixed(precision)}
    </span>
  ));
}

export function TrainingWorkbench() {
  const settingsGateway = useMemo(
    () => createSettingsStorageGateway(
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
  const preferencesGateway = useMemo(
    () => createPreferencesGateway((input, init) => fetch(input, init)),
    [],
  );
  const reviewGateway = useMemo(
    () => createReviewGateway((input, init) => fetch(input, init)),
    [],
  );
  const liveGateway = useMemo(
    () => createLiveGateway((input, init) => fetch(input, init)),
    [],
  );
  const marketDataGateway = useMemo(
    () => createMarketDataGateway((input, init) => fetch(input, init)),
    [],
  );
  const [requestedView, setView] = useState<View>("replay");
  const desktopLayout = useDesktopLayout();
  const view = requestedView === "mt4" && !desktopLayout ? "replay" : requestedView;
  const [watchlistCollapsed, setWatchlistCollapsed] = useState(true);
  const [watchlistSource, setWatchlistSource] = useState<WatchlistSource>("watchlist");
  const [recentLiveResults, setRecentLiveResults] = useState<LiveMarketResult[]>([]);
  const [watchlistPreferencesReady, setWatchlistPreferencesReady] = useState(false);
  const [availableInstruments, setAvailableInstruments] = useState<AvailableInstrument[]>(defaultInstruments);
  const [instrumentId, setInstrumentId] = useState("600519.SH");
  const [timeframe, setTimeframe] = useState("1d");
  const [instrument, setInstrument] = useState<Instrument>({
    id: "600519.SH",
    symbol: "600519.SH",
    name: "贵州茅台",
    market: "CN",
    timezone: "Asia/Shanghai",
    pricePrecision: 2,
  });
  const [bars, setBars] = useState<KLineData[]>([]);
  const [corporateActions, setCorporateActions] = useState<CorporateActionEvent[]>([]);
  const [corporateActionsForInstrumentId, setCorporateActionsForInstrumentId] = useState("");
  const [trainingPriceBasis, setTrainingPriceBasis] = useState<"raw" | "adjusted" | "unknown">("unknown");
  const [corporateActionsError, setCorporateActionsError] = useState("");
  const [selectedCorporateActionId, setSelectedCorporateActionId] = useState("");
  const [chartTimeframe, setChartTimeframe] = useState("1d");
  const [chartBars, setChartBars] = useState<KLineData[]>([]);
  const [observationFetchedAt, setObservationFetchedAt] = useState(0);
  const [chartViewLoading, setChartViewLoading] = useState(false);
  const [chartViewError, setChartViewError] = useState("");
  const [snapshotDataIndexOffset, setSnapshotDataIndexOffset] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [replayEvidenceFocus, setReplayEvidenceFocus] = useState<{ timestamp: number; sessionId: string; cursor: number; nonce: number; tradeId?: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [positions, setPositions] = useState<PositionLot[]>([]);
  const [pendingOrders, setPendingOrders] = useState<PendingOrder[]>([]);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [orderRejections, setOrderRejections] = useState<OrderRejection[]>([]);
  const [decisionSubmissions, setDecisionSubmissions] = useState<DecisionSubmission[]>([]);
  const [fixedOrderQuantity, setFixedOrderQuantity] = useState<{ quantity?: number; input?: string }>({});
  const [positionSizeMode, setPositionSizeMode] = useState<PositionSizeMode>(defaultAppSettings.positionSizeMode);
  const [riskPercent, setRiskPercent] = useState(defaultAppSettings.riskPercent);
  const [orderType, setOrderType] = useState<OrderType>(defaultAppSettings.orderType);
  const [openingGapMode, setOpeningGapMode] = useState<OpeningGapMode>(defaultAppSettings.openingGapMode);
  const [openingGapUnit, setOpeningGapUnit] = useState<OpeningGapUnit>(defaultAppSettings.openingGapUnit);
  const [openingGapThreshold, setOpeningGapThreshold] = useState(defaultAppSettings.openingGapThreshold);
  const [openingGapThresholdInput, setOpeningGapThresholdInput] = useState(defaultAppSettings.openingGapThreshold.toFixed(OPENING_GAP_THRESHOLD_DECIMALS));
  const [orderTriggerPrice, setOrderTriggerPrice] = useState("");
  const [orderStopLoss, setOrderStopLoss] = useState("");
  const [orderTakeProfit, setOrderTakeProfit] = useState("");
  const [protectionPriceSelection, setProtectionPriceSelection] = useState<PriceSelectionMode | null>(null);
  const [protectionCommandRunning, setProtectionCommandRunning] = useState(false);
  const protectionCommandLock = useRef(false);
  const activeOrderInstrumentRef = useRef(instrument.id);
  useEffect(() => { activeOrderInstrumentRef.current = instrument.id; }, [instrument.id]);
  const [orderPanelTab, setOrderPanelTab] = useState<"positions" | "pending" | "history">("positions");
  const [hoveredClosedPositionId, setHoveredClosedPositionId] = useState<string | null>(null);
  const [mobileOrdersExpanded, setMobileOrdersExpanded] = useState(false);
  const nextBarButtonRef = useRef<HTMLButtonElement>(null);
  const [desktopHeight, saveDesktopHeight] = useChartPreference("height", 0, 120, Number.MAX_SAFE_INTEGER);
  const [mobileHeight, setMobileHeight] = useState(0);
  const chartHeight = desktopLayout ? desktopHeight : mobileHeight;
  const [desktopDockCollapsed, saveDockCollapsed] = useChartPreference("dock-hidden", 0);
  const dockCollapsed = desktopLayout && Boolean(desktopDockCollapsed);
  const toggleDock = () => saveDockCollapsed(Number(!dockCollapsed));
  const [quickOrderHost, setQuickOrderHost] = useState<HTMLDivElement | null>(null);
  const [docked, saveReplayDocked] = useChartPreference("replay-docked", 0);
  const replayDocked = Boolean(docked);
  const [replayLocked, saveReplayLocked] = useChartPreference("replay-locked", 0);
  const replayResize = useRef<{ x: number; width: number } | null>(null);
  const toggleReplayLock = useCallback(() => {
    replayResize.current = null;
    saveReplayLocked(Number(!replayLocked));
  }, [replayLocked, saveReplayLocked]);
  const replayBarRef = useCallback((bar: HTMLDivElement | null) =>
    floatingBars["replay-controls"](bar, toggleReplayLock), [toggleReplayLock]);
  const floatingReplay = desktopLayout && !replayDocked;
  const lockHint = replayLocked ? "已固定，长按解锁回放条" : "拖动移动，长按固定回放条";
  const toggleReplayDock = () => saveReplayDocked(Number(!replayDocked));
  const [replayWidth, setReplayWidth] = useChartPreference("replay-width", 720, 480, 960);
  const chartHeightMinimum = desktopLayout ? 120 : 240;
  const [actualChartHeight, setActualChartHeight] = useState(520);
  const chartAreaRef = useRef<HTMLDivElement>(null);
  const chartResizeStart = useRef<{ y: number; height: number } | null>(null);
  const resizeChart = (height: number) => {
    const next = Math.max(chartHeightMinimum, Math.round(height));
    if (desktopLayout) {
      if (dockCollapsed) saveDockCollapsed(0);
      saveDesktopHeight(next);
    } else setMobileHeight(Math.min(next, Math.max(380, window.innerHeight - 160)));
  };
  useEffect(() => {
    if (view !== "replay" || !chartAreaRef.current) return;
    const chartArea = chartAreaRef.current;
    const observer = new ResizeObserver(() => setActualChartHeight(Math.round(chartArea.getBoundingClientRect().height)));
    observer.observe(chartArea);
    return () => observer.disconnect();
  }, [view]);
  const [mobileToolbarOpen, setMobileToolbarOpen] = useState(false);
  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);
  const [movingAverageSettings, setMovingAverageSettings] = useState<MovingAverageSettings>(defaultMovingAverageSettings);
  const [emaOrderOpen, setEmaOrderOpen] = useState(false);
  const [mobileEmaOrderOpen, setMobileEmaOrderOpen] = useState(false);
  const [emaOrderRun, setEmaOrderRun] = useState<TrainingEmaOrderRun | null>(null);
  const [emaOrderStatus, setEmaOrderStatus] = useState("");
  const [macdSettings, setMacdSettings] = useState<MacdSettings>(defaultMacdSettings);
  const [atrSettings, setAtrSettings] = useState<AtrSettings>(defaultAtrSettings);
  const [movingAverageSettingsReady, setMovingAverageSettingsReady] = useState(false);
  const [quickRandomMode, setQuickRandomMode] = useState<"free" | "blind">("free");
  const [quickRandomPatternPresetId, setQuickRandomPatternPresetId] = useState("");
  const [randomTrainingPatternPresetIds, setRandomTrainingPatternPresetIds] = useState<string[]>([]);
  const [quickRandomError, setQuickRandomError] = useState("");
  const [decision, setDecision] = useState<Decision>(defaultDecision);
  const [reasonTags, setReasonTags] = useState<string[]>([]);
  const pendingReasonTagsRef = useRef<string[] | null>(null);
  const pendingReasonTagChangesRef = useRef<DecisionReasonTagChanges | null>(null);
  const deletedReasonTagsRef = useRef<string[]>([]);
  const [deletedReasonTags, setDeletedReasonTags] = useState<string[]>([]);
  const [reasonTagSaveError, setReasonTagSaveError] = useState(false);
  const [reasonTagSaveRetryNonce, setReasonTagSaveRetryNonce] = useState(0);
  const [customReasonTags, setCustomReasonTags] = useState<string[]>([]);
  const [customReasonInput, setCustomReasonInput] = useState("");
  const [editingReasonTag, setEditingReasonTag] = useState("");
  const [editingReasonInput, setEditingReasonInput] = useState("");
  const [reasonTagActionMode, setReasonTagActionMode] = useState<"edit" | "delete" | "">("");
  const [reasonTagsReady, setReasonTagsReady] = useState(false);
  const [customReasonTagsReady, setCustomReasonTagsReady] = useState(false);
  const [drawingRequest, setDrawingRequest] = useState<DrawingRequest>(null);
  const [clearNonce, setClearNonce] = useState(0);
  const [drawingsRestoreNonce, setDrawingsRestoreNonce] = useState(0);
  const [drawings, setDrawings] = useState<PersistedDrawing[]>([]);
  const [drawingUndoStack, setDrawingUndoStack] = useState<PersistedDrawing[][]>([]);
  const [drawingRedoStack, setDrawingRedoStack] = useState<PersistedDrawing[][]>([]);
  const [drawingGroupOpen, setDrawingGroupOpen] = useState("");
  const [groupDrawingTools, setGroupDrawingTools] = useState<Record<string, string>>(defaultDrawingTools);
  const [drawingMagnetMode, setDrawingMagnetMode] = useState<"normal" | "weak_magnet" | "strong_magnet">("normal");
  const [drawingColor, setDrawingColor] = useState("#2962ff");
  const [drawingLineWidth, setDrawingLineWidth] = useState(2);
  const [keepDrawing, setKeepDrawing] = useState(true);
  const [selectedDrawingId, setSelectedDrawingId] = useState("");
  const [drawingObjectsOpen, setDrawingObjectsOpen] = useState(false);
  const [drawingTextTool, setDrawingTextTool] = useState<DrawingTool | null>(null);
  const [drawingText, setDrawingText] = useState("");
  const [saveState, setSaveState] = useState("未保存");
  const [trainingSaveRetryNonce, setTrainingSaveRetryNonce] = useState(0);
  // Keep the server render deterministic. Session identity and random training
  // seeds are client-owned values and are filled after hydration.
  const [sessionId, setSessionId] = useState("");
  const [randomSeed, setRandomSeed] = useState("");
  const [dataSnapshotId, setDataSnapshotId] = useState("");
  const [snapshotHash, setSnapshotHash] = useState("");
  const [marketRules, setMarketRules] = useState<MarketRuleProfile>(CN_A_MAINBOARD_RULES_V1);
  const [tradingMode, setTradingMode] = useState<TradingMode>("return");
  const [initialCapital, setInitialCapital] = useState(defaultAppSettings.initialCapital);
  const [cashBalance, setCashBalance] = useState(defaultAppSettings.initialCapital);
  const [executionProfile, setExecutionProfile] = useState<ExecutionCostProfile>(defaultAppSettings.executionProfile);
  const [trainingTask, setTrainingTask] = useState<TrainingTask | null>(null);
  const [showTaskSetup, setShowTaskSetup] = useState(false);
  const [showLiveScan, setShowLiveScan] = useState(false);
  const [liveScanMarket, setLiveScanMarket] = useState<LiveScanMarket>("CN");
  const [liveScanPresetIds, setLiveScanPresetIds] = useState<string[]>([]);
  const [liveScanMinPrice, setLiveScanMinPrice] = useState("");
  const [liveScanMaxPrice, setLiveScanMaxPrice] = useState("");
  const [liveScanMinVolume, setLiveScanMinVolume] = useState("");
  const [liveScanMinChangePct, setLiveScanMinChangePct] = useState("");
  const [liveScanMaxChangePct, setLiveScanMaxChangePct] = useState("");
  const [liveScanExcludeLimitUp, setLiveScanExcludeLimitUp] = useState(false);
  const [liveScanLookbackDays, setLiveScanLookbackDays] = useState(1);
  const [liveScanSort, setLiveScanSort] = useState<LiveScanSort>("turnover");
  const [liveScanLimit, setLiveScanLimit] = useState(100);
  const [liveScanStatus, setLiveScanStatus] = useState("");
  const [liveScanError, setLiveScanError] = useState("");
  const [liveScanRunning, setLiveScanRunning] = useState(false);
  const [livePriceRefreshRunning, setLivePriceRefreshRunning] = useState(false);
  const [livePriceRefreshStatus, setLivePriceRefreshStatus] = useState("");
  const [livePriceRefreshError, setLivePriceRefreshError] = useState(false);
  const [livePriceRefreshedAt, setLivePriceRefreshedAt] = useState(0);
  const [liveScanData, setLiveScanData] = useState<LiveScanResponse | null>(null);
  const [liveMode, setLiveMode] = useState(false);
  const [liveContext, setLiveContext] = useState<LiveMarketResult | null>(null);
  const [liveEntryFromCoverage, setLiveEntryFromCoverage] = useState(false);
  const [liveAccounts, setLiveAccounts] = useState<LiveAccountRecord[]>([]);
  const [livePortfolios, setLivePortfolios] = useState<LivePortfolioRecord[]>([]);
  const [liveWatchlist, setLiveWatchlist] = useState<LiveWatchRecord[]>([]);
  const [liveScanIndex, setLiveScanIndex] = useState(0);
  const [watchlistNavigation, setWatchlistNavigation] = useState<LiveMarketResult[]>([]);
  const watchlistNavigationRef = useRef<LiveMarketResult[]>([]);
  const [liveNavigatorSource, setLiveNavigatorSource] = useState<LiveNavigatorSource>("scan");
  const [liveNavigatorResume, setLiveNavigatorResume] = useState<NonNullable<SyncedPreferences["liveNavigatorResume"]>>({ source: "scan", index: 0 });
  const [liveScanResume, setLiveScanResume] = useState<NonNullable<SyncedPreferences["liveScanResume"]>>({ index: 0 });
  const [trainingNavigatorSessions, setTrainingNavigatorSessions] = useState<ReviewSessionHeader[]>([]);
  const [trainingNavigatorIndex, setTrainingNavigatorIndex] = useState(0);
  const [trainingNavigatorActive, setTrainingNavigatorActive] = useState(false);
  const [performanceSection, setPerformanceSection] = useState<"training" | "sop" | "live" | "watch">("training");
  const performanceHeading = {
    training: { label: "PERFORMANCE", title: "训练表现", help: "默认分析全部已保存训练；需要比较特定习惯时，可筛选训练集" },
    sop: { label: "PERSONAL SOP", title: "个人交易 SOP", help: "从训练表现中查看个人 SOP 推荐，并在交易纪律设置中管理采用的规则" },
    live: { label: "PERFORMANCE", title: "实时表现", help: "按所选账户和交易筛选查看实时模拟表现" },
    watch: { label: "LIVE WATCH", title: "实时观望", help: "观望记录不会进入实时模拟表现或训练表现；以加入观望当日开盘价为基准，持续计算到最新价" },
  }[performanceSection];
  const [taskSetupKind, setTaskSetupKind] = useState<TaskSetupKind>("configured");
  const [showRandomComplete, setShowRandomComplete] = useState(false);
  const [trashPreview, setTrashPreview] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showPatternFilters, setShowPatternFilters] = useState(false);
  const [patternConditionPickerOpen, setPatternConditionPickerOpen] = useState(false);
  const [patternConditionSearch, setPatternConditionSearch] = useState("");
  const [patternConditionGroup, setPatternConditionGroup] = useState("全部");
  const [patternEditorError, setPatternEditorError] = useState("");
  const [patternDiscardPromptOpen, setPatternDiscardPromptOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>("basic");
  const [appSettings, setAppSettings] = useState<AppSettings>(defaultAppSettings);
  const defaultQuantity = configuredDefaultOrderQuantity(appSettings, instrument.market, instrument.id, marketRules);
  const [lastQuantity, rememberQuantity] = useChartPreference(
    `quantity.${instrument.market}.${instrument.id}.${defaultQuantity}`, defaultQuantity, minimumBuyQuantity(marketRules), Number.MAX_SAFE_INTEGER,
  );
  const orderQty = fixedOrderQuantity.quantity ?? (desktopLayout && !liveMode ? lastQuantity : defaultQuantity);
  const minimumOrderQty = minimumBuyQuantity(marketRules);
  const enteredOrderQty = Number(fixedOrderQuantity.input ?? orderQty);
  const invalidFixedOrderQty = positionSizeMode === "fixed" && (!Number.isFinite(enteredOrderQty) || enteredOrderQty < minimumOrderQty);
  const [settingsDraft, setSettingsDraft] = useState<AppSettings>(defaultAppSettings);
  const activeChartTimeZone = chartDisplayTimeZone(appSettings, instrument.market, instrument.id, instrument.timezone);
  const [settingsError, setSettingsError] = useState("");
  const [patternPresets, setPatternPresets] = useState<PatternPreset[]>(defaultPatternPresets);
  const [patternPresetsReady, setPatternPresetsReady] = useState(false);
  const [patternPresetDrafts, setPatternPresetDrafts] = useState<PatternPreset[]>(defaultPatternPresets);
  const [selectedPatternPresetId, setSelectedPatternPresetId] = useState(defaultPatternPresets[0].id);
  const [patternScanStatus, setPatternScanStatus] = useState("");
  const [startingTraining, setStartingTraining] = useState(false);
  const trainingLaunchRef = useRef<{ busy: boolean; id: number }>({ busy: false, id: 0 });
  useEffect(() => () => {
    trainingLaunchRef.current = { busy: false, id: trainingLaunchRef.current.id + 1 };
  }, []);
  const [taskDraft, setTaskDraft] = useState<TrainingTaskDraft>(defaultTrainingTaskDraft);
  const [setupInstrumentId, setSetupInstrumentId] = useState("600519.SH");
  const [setupError, setSetupError] = useState("");
  const [ruleNotice, setRuleNotice] = useState("");
  const [events, setEvents] = useState<TrainingEvent[]>([]);
  const [selectedDecisionId, setSelectedDecisionId] = useState("");
  const [selectedTradeId, setSelectedTradeId] = useState("");
  const [hiddenChartMarkers, setHiddenChartMarkers] = useState<readonly ChartMarkerCategory[]>(noHiddenChartMarkers);
  const [reviewDecisionFocus, setReviewDecisionFocus] = useState<{id: string; nonce: number; timestamp?: number; tradeId?: string; session?: string}>({ id: '', nonce: 0 });
  const [tradeLinkTarget, setTradeLinkTarget] = useState("");
  const [decisionTarget, setDecisionTarget] = useState<CandleContextTarget | null>(null);
  const [backfillAssociation, setBackfillAssociation] = useState<"associate" | "none">("associate");
  const [editingDecisionId, setEditingDecisionId] = useState("");
  const [reviewedSession, setReviewedSession] = useState<{ session: TrainingSession; state: TrainingState } | null>(null);
  const [reviewChartLoadState, setReviewChartLoadState] = useState<ReviewChartLoadState | null>(null);
  const [duplicateMarketWarning, setDuplicateMarketWarning] = useState<DuplicateMarketWarning | null>(null);
  const [duplicateTrainingPreview, setDuplicateTrainingPreview] = useState<DuplicateTrainingPreview | null>(null);
  const [coveragePage, setCoveragePage] = useState(1);
  const [coverageSearch, setCoverageSearch] = useState("");
  const [coverageQuery, setCoverageQuery] = useState("");
  const [selectedCoverageKeys, setSelectedCoverageKeys] = useState<string[]>([]);
  const [dataMarket, setDataMarket] = useState<DataMarket>("CN");
  const [coverageResult, setCoverageResult] = useState<(CoverageResponse & { scope: string; page: number }) | null>(null);
  const [coverageError, setCoverageError] = useState("");
  const [coverageDeleting, setCoverageDeleting] = useState(false);
  const coverageScope = JSON.stringify([dataMarket, coverageQuery]);
  const coverageForScope = coverageResult?.scope === coverageScope ? coverageResult : null;
  const coverage = coverageForScope?.page === coveragePage ? coverageForScope.coverage : [];
  const coverageTotal = coverageForScope?.total;
  const activeCoverageRef = useRef({ market: dataMarket, scope: coverageScope, page: coveragePage, query: coverageQuery });
  const coverageLoadRef = useRef<AbortController | null>(null);
  useEffect(() => {
    activeCoverageRef.current = { market: dataMarket, scope: coverageScope, page: coveragePage, query: coverageQuery };
  }, [coveragePage, coverageQuery, coverageScope, dataMarket]);
  const [sessionSummaries, setSessionSummaries] = useState<TrainingSessionSummary[]>([]);
  const [reviewHistoryHeaders, setReviewHistoryHeaders] = useState<ReviewSessionHeader[]>([]);
  const [reviewHistorySummaries, setReviewHistorySummaries] = useState<ReadonlyMap<string, TrainingSessionSummary>>(new Map());
  const [reviewHistoryStatus, setReviewHistoryStatus] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [reviewDetailStatus, setReviewDetailStatus] = useState<{ id: string; error?: string } | null>(null);
  const [reviewHistoryRevision, setReviewHistoryRevision] = useState(0);
  const [trashSessions, setTrashSessions] = useState<TrainingSession[]>([]);
  const [showTrash, setShowTrash] = useState(false);
  const [trashLoading, setTrashLoading] = useState(false);
  const [trashActionId, setTrashActionId] = useState("");
  const [trashError, setTrashError] = useState("");
  const [emptySessionCleanupRunning, setEmptySessionCleanupRunning] = useState(false);
  const sessionCleanupRunningRef = useRef(false);
  const [sessionCleanupStatus, setSessionCleanupStatus] = useState("");
  const [snapshotTradeContexts, setSnapshotTradeContexts] = useState<SnapshotTradeContextMap>({});
  const [performanceFilters, setPerformanceFilters] = useState<PerformanceFilters>(defaultPerformanceFilters);
  const [performanceHeroDisplayMode, setPerformanceHeroDisplayMode] = useState<"return" | "amount">("return");
  const [livePerformanceFilters, setLivePerformanceFilters] = useState<LivePerformanceFilters>(defaultLivePerformanceFilters);
  const [livePerformanceAdvancedOpen, setLivePerformanceAdvancedOpen] = useState(false);
  const [reviewSessionFilters, setReviewSessionFilters] = useState<ReviewSessionFilters>(defaultReviewSessionFilters);
  const [reviewSessionSort, setReviewSessionSort] = useState<ReviewSessionSort>(defaultReviewSessionSort);
  const [selectedPerformanceSessionId, setSelectedPerformanceSessionId] = useState("");
  const [performancePage, setPerformancePage] = useState({ scope: "", count: REVIEW_SESSION_PAGE_SIZE });
  const [importStatus, setImportStatus] = useState("");
  const [chartLoadError, setChartLoadError] = useState("");
  const [observationLoad, setObservationLoad] = useState(false);
  const [startupReady, setStartupReady] = useState(false);
  const [settingsReady, setSettingsReady] = useState(false);
  const [syncedPreferencesReady, setSyncedPreferencesReady] = useState(false);
  const [syncedPreferencesLoadError, setSyncedPreferencesLoadError] = useState(false);
  const [syncedPreferencesRetryNonce, setSyncedPreferencesRetryNonce] = useState(0);
  const [liveStateReady, setLiveStateReady] = useState(false);
  const [liveStateLoadError, setLiveStateLoadError] = useState(false);
  const [liveStateLoadNonce, setLiveStateLoadNonce] = useState(0);
  const [liveStateSaveRetryNonce, setLiveStateSaveRetryNonce] = useState(0);
  const [liveAccountCommandRunning, setLiveAccountCommandRunning] = useState(false);
  const [liveAccountCommandNotice, setLiveAccountCommandNotice] = useState<{ message: string; error: boolean } | null>(null);
  const [instrumentCatalogReady, setInstrumentCatalogReady] = useState(false);
  const [trainingReady, setTrainingReady] = useState(false);
  const [loadNonce, setLoadNonce] = useState(0);
  const restoreRequestRef = useRef<RestoreRequest | null>(null);
  const newTaskRequestRef = useRef<NewTaskRequest | null>(null);
  const saveCompletedTrainingRef = useRef(false);
  const appSettingsRef = useRef<AppSettings>(defaultAppSettings);
  const eventSequenceRef = useRef(0);
  const { collapsed: decisionCollapsed, remember: rememberDecisionCollapsed, reveal: revealDecision } = useDecisionSidebar("training");
  const decisionPanelRef = useRef<HTMLElement | null>(null);
  const [decisionDraftBeforeBackfill, setDecisionDraftBeforeBackfill] = useState<Decision | null>(null);
  const marketLoadRef = useRef<{ id: number; controller: AbortController | null }>({ id: 0, controller: null });
  const timeframeViewLoadRef = useRef<{ id: number; controller: AbortController | null }>({ id: 0, controller: null });
  const sessionSummaryLoadRef = useRef<{ id: number; controller: AbortController | null }>({ id: 0, controller: null });
  const sessionSummariesReadyRef = useRef<false | "recent" | "all">(false);
  const reviewHistoryLoadRef = useRef<AbortController | null>(null);
  const reviewHistorySummariesRef = useRef<ReadonlyMap<string, TrainingSessionSummary>>(new Map());
  const reviewDetailLoadRef = useRef<AbortController | null>(null);
  const liveRequestRef = useRef<LiveMarketResult | null>(null);
  const liveRequestTimeframeRef = useRef<string | null>(null);
  const liveAccountsRef = useRef<LiveAccountRecord[]>([]);
  const livePortfoliosRef = useRef<LivePortfolioRecord[]>([]);
  const liveWatchlistRef = useRef<LiveWatchRecord[]>([]);
  const recentLiveResultsRef = useRef<LiveMarketResult[]>([]);
  const livePriceRefreshRunningRef = useRef(false);
  const liveAccountCommandRunningRef = useRef(false);
  const liveStateSavePromiseRef = useRef<ReturnType<typeof liveGateway.saveState> | null>(null);
  const livePriceRefreshRef = useRef<((options?: { ensureMarketData?: boolean; includePortfolios?: boolean }) => Promise<void>) | null>(null);
  const liveAutoUpdateFinishedAtRef = useRef<string | null | undefined>(undefined);
  const livePersistSignatureRef = useRef("");
  const startupRandomStartedRef = useRef(false);
  const startupRandomCancelledRef = useRef(false);
  const syncedPreferencesLoadStartedRef = useRef(false);
  const syncedPreferencesHydratedRef = useRef(false);
  const syncedPreferencesRetryCountRef = useRef(0);
  const patternPresetSaveRevisionRef = useRef(0);
  const patternPresetsDirtyRef = useRef(false);
  const patternPresetRestoreRequestedRef = useRef(false);
  const patternFilterEditingRef = useRef(false);
  const patternFilterModalRef = useRef<HTMLElement | null>(null);
  const patternPresetListRef = useRef<HTMLElement | null>(null);
  const patternConditionPickerRef = useRef<HTMLDivElement | null>(null);
  const liveStateHydratedRef = useRef(false);
  const liveStateRetryCountRef = useRef(0);
  const liveStatePersistedRef = useRef({
    accounts: [] as LiveAccountRecord[],
    portfolios: [] as LivePortfolioRecord[],
    watchlist: [] as LiveWatchRecord[],
  });
  const trainingAutosaveGateRef = useRef<TrainingAutosaveGate>(resetTrainingAutosaveGate());
  const pendingTradeLinkSaveRef = useRef("");
  const trainingAutosaveTimerRef = useRef<number | null>(null);
  const trainingAutosavePendingSinceRef = useRef<number | null>(null);
  const trainingSaveRetryTimerRef = useRef<number | null>(null);
  const trainingSaveRequestRef = useRef(0);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSessionId = createUuid();
      const nextRandomSeed = createUuid();
      setSessionId((current) => current || nextSessionId);
      setRandomSeed((current) => current || nextRandomSeed);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const preemptStartupRandom = useCallback(() => {
    trainingLaunchRef.current = { busy: false, id: trainingLaunchRef.current.id + 1 };
    setStartingTraining(false);
    startupRandomStartedRef.current = true;
    startupRandomCancelledRef.current = true;
    setStartupReady(true);
  }, []);
  const openMt4 = () => { preemptStartupRandom(); setView("mt4"); };
  useMt4WindowReturn(desktopLayout && settingsReady && appSettings.mt4Enabled && view !== "mt4", appSettings.mt4ChartMotion, () => {
    setPlaying(false);
    openMt4();
  });

  const rememberOrderEntryPreference = (update: Partial<Pick<AppSettings, "defaultSpeed" | "orderType" | "positionSizeMode" | "riskPercent" | "openingGapMode" | "openingGapUnit" | "openingGapThreshold">>) => {
    const nextSettings = normalizeSettings({ ...appSettingsRef.current, ...update });
    appSettingsRef.current = nextSettings;
    setAppSettings(nextSettings);
    if (!nextSettings.mt4Enabled) setView(current => current === "mt4" ? "replay" : current);
    setSettingsDraft((draft) => normalizeSettings({ ...draft, ...update }));
    settingsGateway.saveAppSettings(nextSettings);
  };

  useEffect(() => {
    liveAccountsRef.current = liveAccounts;
  }, [liveAccounts]);

  useEffect(() => {
    livePortfoliosRef.current = livePortfolios;
  }, [livePortfolios]);

  useEffect(() => {
    liveWatchlistRef.current = liveWatchlist;
  }, [liveWatchlist]);

  useEffect(() => {
    recentLiveResultsRef.current = recentLiveResults;
  }, [recentLiveResults]);

  useEffect(() => {
    let active = true;
    try {
      const storedCollapsed = window.localStorage.getItem(WATCHLIST_COLLAPSED_STORAGE_KEY);
      const storedRecent = window.localStorage.getItem(WATCHLIST_RECENT_STORAGE_KEY);
      const restoredRecent = storedRecent ? sanitizeRecentLiveResults(JSON.parse(storedRecent)) : [];
      window.setTimeout(() => {
        if (!active) return;
        if (storedCollapsed === "expanded") setWatchlistCollapsed(false);
        if (storedCollapsed === "collapsed") setWatchlistCollapsed(true);
        if (restoredRecent.length) setRecentLiveResults(restoredRecent);
        setWatchlistPreferencesReady(true);
      }, 0);
    } catch {
      // Local preferences are optional; keep the default collapsed list.
      window.setTimeout(() => {
        if (active) setWatchlistPreferencesReady(true);
      }, 0);
    } finally {
      // State restoration is deferred by one tick to avoid a synchronous
      // effect update during hydration.
    }
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!watchlistPreferencesReady) return;
    try {
      window.localStorage.setItem(
        WATCHLIST_COLLAPSED_STORAGE_KEY,
        watchlistCollapsed ? "collapsed" : "expanded",
      );
    } catch {
      // A private or restricted browser context may reject local storage.
    }
  }, [watchlistCollapsed, watchlistPreferencesReady]);

  useEffect(() => {
    if (!watchlistPreferencesReady) return;
    try {
      window.localStorage.setItem(WATCHLIST_RECENT_STORAGE_KEY, JSON.stringify(recentLiveResults));
    } catch {
      // Recent browsing is a convenience and does not block the chart.
    }
  }, [recentLiveResults, watchlistPreferencesReady]);

  const visibleBarStartIndex = trainingTask ? taskVisibleStartCursor(trainingTask) : 0;
  const chartDataIndexOffset = snapshotDataIndexOffset + visibleBarStartIndex;
  const visibleBars = useMemo(
    () => bars.slice(visibleBarStartIndex, cursor + 1),
    [bars, cursor, visibleBarStartIndex],
  );
  const selectedCatalogInstrument = availableInstruments.find((item) => item.id === instrumentId);
  const currentAvailableTimeframes = useMemo(
    () => availableTimeframesForInstrument(availableInstruments, instrumentId, timeframes),
    [availableInstruments, instrumentId],
  );
  const setupTimeframe = replaySourceTimeframe(availableInstruments, setupInstrumentId, timeframe);
  const currentAssetType = inferInstrumentAssetType(
    instrument.id,
    instrument.market,
    instrument.assetType ?? selectedCatalogInstrument?.assetType,
  );
  const currentAssetLabel = selectedCatalogInstrument
    ? instrumentAssetLabel(selectedCatalogInstrument)
    : currentAssetType === "index" ? "指数"
      : currentAssetType === "fund" ? "基金"
        : currentAssetType === "convertible-bond" ? "可转债"
          : instrument.market === "CN" ? "A股" : instrument.market;
  const tradingDisabledReason = currentAssetType === "index"
    ? "指数仅供看盘训练，不能直接模拟买卖"
    : `${marketRules.name}暂未开放模拟交易`;
  const dataMarketInstrumentCount = useMemo(() => availableInstruments.filter((item) => {
    const market = item.market.toUpperCase();
    if (dataMarket === "CN") return market === "CN" || market === "A股";
    if (dataMarket === "US") return market === "US" || market === "美股";
    if (dataMarket === "FX") return market === "FX" || market === "FOREX";
    if (dataMarket === "GOLD") return market === "GOLD" || market === "METAL";
    return false;
  }).length, [availableInstruments, dataMarket]);
  const currentBar = bars[cursor];
  const showingCanonicalChart = chartTimeframe === timeframe;
  const chartStepBucketKey = useMemo(() => {
    if (!canAggregateTimeframe(timeframe, chartTimeframe)) return undefined;
    const isFxInstrument = instrument.market.toUpperCase() === "FX" || /\.FX$/i.test(instrument.id);
    return (timestamp: number) => isFxInstrument
      ? String(bucketStartTimestamp(timestamp, chartTimeframe as FxTimeframe, {
          timeZone: instrument.timezone,
          sessionStartHour: 17,
          sessionStartMinute: 0,
          weekStartsOn: 0,
        }))
      : timeframeBucketKey(timestamp, chartTimeframe as SupportedTimeframe, instrument.timezone);
  }, [chartTimeframe, timeframe, instrument.id, instrument.market, instrument.timezone]);
  const chartTrainingInteractive = showingCanonicalChart || Boolean(chartStepBucketKey);
  const chartDrawingInteractive = liveMode || chartTrainingInteractive;
  const alternateChartBarsAt = useCallback((cursor: number) => {
    const currentBar = bars[cursor];
    if (!currentBar) return [];
    const canBuildPartialBar = Boolean(chartStepBucketKey);
    const viewStartTimestamp = chartBars[0]?.timestamp ?? Number.NEGATIVE_INFINITY;
    const visible = visibleTimeframeViewBars(
      chartBars,
      currentBar.timestamp,
      canBuildPartialBar,
    ).filter((bar) => bar.timestamp >= viewStartTimestamp);
    if (!chartStepBucketKey) return visible;

    const currentTargetBucket = chartStepBucketKey(currentBar.timestamp);
    let bucketStartCursor = cursor;
    while (bucketStartCursor > 0 && chartStepBucketKey(bars[bucketStartCursor - 1].timestamp) === currentTargetBucket) bucketStartCursor -= 1;
    const partialCandles = aggregateReplayChartBars(bars.slice(bucketStartCursor, cursor + 1), chartTimeframe as SupportedTimeframe, instrument);
    if (!partialCandles.length) return visible;
    // Timeframe bars are ordered, so only the trailing bars can belong to the current bucket.
    let completedCount = visible.length;
    while (completedCount > 0 && chartStepBucketKey(visible[completedCount - 1].timestamp) === currentTargetBucket) completedCount -= 1;
    return [...visible.slice(0, completedCount), ...partialCandles];
  }, [
    bars,
    chartBars,
    chartTimeframe,
    chartStepBucketKey,
    instrument,
  ]);
  const renderedChartBars = useMemo(() => showingCanonicalChart ? visibleBars : alternateChartBarsAt(cursor),
    [alternateChartBarsAt, cursor, showingCanonicalChart, visibleBars]);
  const closedAlternateChartBarsAt = useCallback((barIndex: number) => {
    const revealed = alternateChartBarsAt(barIndex);
    const last = revealed.at(-1);
    const base = bars[barIndex];
    if (!last || !base) return revealed;
    const fx = instrument.market.toUpperCase() === "FX" || /\.FX$/i.test(instrument.id);
    return replayTimeframeEnd(last.timestamp, chartTimeframe, instrument.timezone, fx)
      <= replayTimeframeEnd(base.timestamp, timeframe, instrument.timezone, fx)
      ? revealed : revealed.slice(0, -1);
  }, [alternateChartBarsAt, bars, chartTimeframe, instrument.id, instrument.market, instrument.timezone, timeframe]);
  const observationHistory = useObservationHistory(
    !loading && (liveMode), instrumentId, chartTimeframe, chartBars,
  );
  const cnObservationId = liveMode && !loading && instrument.market === 'CN' ? instrument.id : '';
  const cnObservation = useCnObservation(cnObservationId, chartTimeframe, observationHistory.bars);
  const drawingBars = liveMode ? cnObservation.bars : chartBars;
  const displayedBars = liveMode ? cnObservation.bars : renderedChartBars;
  const inspection = useMemo(() => createChartInspection({ instrumentId, chartTimeframe, liveMode }), [instrumentId, chartTimeframe, liveMode]);
  const drawingOffset = liveMode ? 0 : snapshotDataIndexOffset;
  const projectDrawings = liveMode || !showingCanonicalChart;
  const chartDrawings = useMemo(() => projectDrawings
    ? drawings.map(drawing => remapReplayDrawingPoints(drawing, bars, drawingBars, drawingOffset))
    : drawings, [bars, drawingBars, drawingOffset, drawings, projectDrawings]);
  const selectedPatternPresetDraft = patternPresetDrafts.find((preset) => (
    preset.id === selectedPatternPresetId && isPatternPresetAvailable(preset)
  )) ?? patternPresetDrafts.find(isPatternPresetAvailable);
  const patternPresetDraftsDirty = useMemo(
    () => JSON.stringify(patternPresetDrafts) !== JSON.stringify(patternPresets),
    [patternPresetDrafts, patternPresets],
  );
  const availablePatternPresets = useMemo(
    () => visiblePatternPresets(patternPresets),
    [patternPresets],
  );
  const availablePatternPresetDrafts = useMemo(
    () => visiblePatternPresets(patternPresetDrafts),
    [patternPresetDrafts],
  );
  const filteredPatternConditionDefinitions = useMemo(() => {
    const search = patternConditionSearch.trim().toLowerCase();
    return patternConditionDefinitions.filter((definition) => (
      (patternConditionGroup === "全部" || definition.group === patternConditionGroup)
      && (!search || `${definition.label}${definition.description}`.toLowerCase().includes(search))
    ));
  }, [patternConditionGroup, patternConditionSearch]);

  useEffect(() => {
    if (!showPatternFilters) return;
    patternPresetListRef.current?.scrollTo({ left: 0, behavior: "auto" });
  }, [showPatternFilters]);

  useEffect(() => {
    if (!showPatternFilters || !selectedPatternPresetId) return undefined;
    const frame = window.requestAnimationFrame(() => {
      const list = patternPresetListRef.current;
      const selected = list?.querySelector<HTMLElement>(
        `[data-pattern-preset-id="${CSS.escape(selectedPatternPresetId)}"]`,
      );
      if (!list || !selected) return;
      const listRect = list.getBoundingClientRect();
      const selectedRect = selected.getBoundingClientRect();
      if (selectedRect.left < listRect.left || selectedRect.right > listRect.right) {
        selected.scrollIntoView({ behavior: "smooth", block: "nearest", inline: "center" });
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedPatternPresetId, showPatternFilters]);

  useEffect(() => {
    if (!patternConditionPickerOpen) return undefined;
    const frame = window.requestAnimationFrame(() => {
      patternConditionPickerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [patternConditionPickerOpen]);
  const hideTaskInstrument = trainingTask?.status === "active" && trainingTask.hideInstrument;
  const hideTaskDate = trainingTask?.status === "active" && trainingTask.hideDate;
  const hideTaskPrice = trainingTask?.status === "active" && trainingTask.hidePrice;
  const atrLegend = useMemo(() => {
    if (!atrSettings.enabled || hideTaskPrice || loading || chartViewLoading) return undefined;
    const atrBars = liveMode ? cnObservation.bars : renderedChartBars;
    const last = atrBars.at(-1);
    let end = atrBars.length;
    if (last && (liveMode || !showingCanonicalChart)) {
      const isFx = instrument.market.toUpperCase() === "FX" || /\.FX$/i.test(instrument.id);
      const cutoff = liveMode ? observationFetchedAt : currentBar
        ? replayTimeframeEnd(currentBar.timestamp, timeframe, instrument.timezone, isFx)
        : 0;
      if (replayTimeframeEnd(last.timestamp, chartTimeframe, instrument.timezone, isFx) > cutoff) end -= 1;
    }
    return formatAtrLegend(atrSettings, atrBars, instrument.pricePrecision, end);
  }, [atrSettings, chartTimeframe, chartViewLoading, currentBar, hideTaskPrice, instrument, liveMode, loading,
    observationFetchedAt, cnObservation.bars, renderedChartBars, showingCanonicalChart, timeframe]);
  const effectiveOpeningGapUnit: OpeningGapUnit = hideTaskPrice ? "percent" : openingGapUnit;
  const corporateActionMarkers = useMemo<CorporateActionMarker[]>(() => corporateActionMarkersForBars(
    corporateActionsForInstrumentId === instrument.id ? corporateActions : [],
    renderedChartBars,
    chartTimeframe,
    instrument.timezone,
    currentBar?.timestamp ?? null,
    Boolean(hideTaskInstrument || hideTaskDate || hideTaskPrice),
  ), [
    corporateActions,
    corporateActionsForInstrumentId,
    currentBar?.timestamp,
    chartTimeframe,
    hideTaskDate,
    hideTaskInstrument,
    hideTaskPrice,
    instrument.id,
    instrument.timezone,
    renderedChartBars,
  ]);
  const selectedCorporateAction = corporateActionMarkers.find((action) => action.id === selectedCorporateActionId) ?? null;
  const trainingDateLabel = (timestamp: number) => {
    if (!hideTaskDate) return formatDate(timestamp, timeframe, activeChartTimeZone);
    const index = bars.findIndex((bar) => bar.timestamp === timestamp);
    return index >= 0 ? `K线 #${index + 1}` : "日期已隐藏";
  };
  const trainingPriceLabel = (price: number | undefined) => (
    hideTaskPrice ? "•••" : price?.toFixed(instrument.pricePrecision) ?? "--"
  );
  const openPositions = useMemo(() => positions.filter((position) => position.status === "open"), [positions]);
  const closedPositions = useMemo(() => positions.filter((position) => position.status === "closed"), [positions]);
  const openPositionsAtCursor = useMemo(() => !liveMode && currentBar
    ? openPositions.filter((position) => hasPositionOpenedAt(position, currentBar.timestamp))
    : openPositions, [currentBar, liveMode, openPositions]);
  const canQueueCloseAll = openPositionsAtCursor.some((position) =>
    !pendingOrders.some((order) => order.action === "close" && order.positionId === position.id));
  const closablePositions = useMemo(() => currentBar
    ? openPositions.filter((position) => validateCloseOrder(
      marketRules,
      position,
      currentBar.timestamp,
      instrument.timezone,
    ).ok)
    : [], [currentBar, instrument.timezone, marketRules, openPositions]);
  const instrumentEconomics = marketRules.instrumentEconomics;
  const marginInstrument = isMarginEconomics(instrumentEconomics);
  const goldInstrument = marketRuleCode(instrument.market) === "GOLD" || /\.GOLD$/i.test(instrument.id);
  const marginContractUnit = goldInstrument ? "盎司" : instrumentEconomics?.baseCurrency ?? "基础币";
  const marginPipLabel = goldInstrument ? "每点" : "每 Pip";
  const currentLivePortfolio = liveMode
    ? livePortfolios.find((portfolio) => portfolio.instrumentId === instrument.id)
    : undefined;
  const currentLiveExecutionAccount = liveMode
    ? currentLivePortfolio
      ? currentLivePortfolio.accountId
        ? liveAccounts.find((account) => account.id === currentLivePortfolio.accountId)
        : undefined
      : liveAccounts.find((account) => account.market === tradingCommandMarketFor(instrument.market, instrument.id, instrument.market) && account.status !== "archived")
    : undefined;
  const reservedMarginTotal = pendingOrders.reduce(
    (sum, order) => sum + Math.max(0, Number(order.reservedMargin ?? 0)),
    0,
  );
  const currentMarginAccount = currentBar && marginInstrument
    ? marginAccountSnapshot({
      balance: currentLiveExecutionAccount?.cashBalance ?? cashBalance,
      externalMargin: currentLiveExecutionAccount ? liveAccountMarginTotals(currentLiveExecutionAccount.id, livePortfolios.filter(item => item.instrumentId !== instrument.id), executionProfile.spreadBps) : undefined,
      positions: openPositions,
      sourcePrice: currentBar.close,
      spreadBps: executionProfile.spreadBps,
      reservedMargin: reservedMarginTotal,
      economics: instrumentEconomics!,
    })
    : null;
  const oneLotPipValue = currentBar && marginInstrument
    ? pipValueInAccount(currentBar.close, 1, instrumentEconomics)
    : null;
  const liveAccountRealizedPnl = currentLiveExecutionAccount
    ? livePortfolios
      .filter((portfolio) => portfolio.accountId === currentLiveExecutionAccount.id)
      .flatMap((portfolio) => portfolio.positions)
      .filter((position) => position.status === "closed")
      .reduce((sum, position) => sum + (position.realizedPnl ?? 0), 0)
    : 0;
  const openPnl = currentBar
    ? openPositions.reduce((sum, position) => (
      sum + (marginInstrument
        ? markToMarketPnl(position, currentBar.close, executionProfile.spreadBps)
        : (currentBar.close - position.entryPrice) * position.qty * (position.side === "long" ? 1 : -1))
      - (position.entryFee ?? 0)
    ), 0)
    : 0;
  const realizedPnl = closedPositions.reduce((sum, position) => sum + (position.realizedPnl ?? 0), 0);
  const dividendIncome = cashDividendIncomeFromEvents(events);
  const totalPnl = realizedPnl + openPnl + dividendIncome;
  const currentPrice = currentBar?.close ?? 0;
  const entryNotional = (position: PositionLot) => accountNotional(
    position.entryPrice,
    position.qty,
    position.instrumentEconomics ?? instrumentEconomics,
  ) ?? position.entryPrice * position.qty;
  const openEntryNotional = openPositions.reduce((sum, position) => sum + entryNotional(position), 0);
  const totalEntryNotional = positions.reduce((sum, position) => sum + entryNotional(position), 0);
  const floatingReturnPct = openEntryNotional > 0 ? openPnl / openEntryNotional * 100 : 0;
  const closedEntryNotional = closedPositions.reduce((sum, position) => sum + entryNotional(position), 0);
  const realizedReturnPct = closedEntryNotional > 0 ? realizedPnl / closedEntryNotional * 100 : 0;
  const totalReturnPct = totalEntryNotional > 0 ? totalPnl / totalEntryNotional * 100 : 0;
  const availableBuyingPower = currentMarginAccount?.availableMargin
    ?? (liveMode && currentLiveExecutionAccount
      ? currentLiveExecutionAccount.availableCash
      : calculateAvailableCash(cashBalance, pendingOrders));
  const marketValue = marginInstrument
    ? openPositions.reduce((sum, position) => sum + (accountNotional(
      currentPrice,
      position.qty,
      position.instrumentEconomics ?? instrumentEconomics,
    ) ?? 0), 0)
    : accountMarketValue(positions, currentPrice);
  const equity = currentMarginAccount?.equity ?? (liveMode && currentLiveExecutionAccount?.tradingMode === "capital"
    ? sharedLiveAccountEquity(currentLiveExecutionAccount, livePortfolios, { instrumentId: instrument.id, price: currentPrice, positions })
    : accountEquity(cashBalance, positions, currentPrice));
  // Risk sizing is intentionally based on account balance, not floating
  // equity.  An open trade must not increase the next order's risk budget.
  // Return mode has no cash ledger, so its starting capital plus realized P/L
  // is the closest equivalent balance.
  const riskBalance = liveMode && currentLiveExecutionAccount
    ? currentLiveExecutionAccount.tradingMode === "capital"
      ? Math.max(0, currentLiveExecutionAccount.cashBalance)
      : Math.max(0, currentLiveExecutionAccount.riskCapital + liveAccountRealizedPnl)
    : tradingMode === "capital"
      ? Math.max(0, cashBalance)
      : Math.max(0, initialCapital + realizedPnl);
  const currentEntryDecision = decisionTarget ? decisionDraftBeforeBackfill ?? defaultDecision : decision;
  const emaTrainingScope = view === "replay" && !liveMode && !trashPreview ? JSON.stringify([sessionId, instrument.id, chartTimeframe]) : "";
  const emaPriceTick = Math.max(marketRules.priceTick, 10 ** -instrument.pricePrecision);
  const emaOffsetSpec = emaOrderOffsetSpec(instrumentEconomics?.pipSize, emaPriceTick, instrument.pricePrecision);
  const emaOffsetUnit = emaOffsetSpec?.unit ?? "price";
  const emaDraft = useEmaOrderDraft(["training", instrument.id], emaOffsetUnit);
  const trackedEmaOrder = emaOrderRun && pendingOrders.find(item => item.id === emaOrderRun.id);
  const activeEmaOrder = emaOrderRun?.scope === emaTrainingScope && movingAverageSettings.ema.enabled
    && movingAverageSettings.ema.periods.includes(emaOrderRun.period) && !loading
    && (trackedEmaOrder || emaOrderRun.waitingSince != null) ? emaOrderRun : null;
  if (emaOrderRun && !activeEmaOrder) {
    setEmaOrderRun(null);
    setEmaOrderStatus(trackedEmaOrder ? "已停止跟踪。原挂单可在「待成交」管理。" : "挂单已结束，跟踪已停止。");
  }
  const emaSettings = emaSettingsFromDraft(emaDraft.draft, movingAverageSettings.ema, emaOffsetSpec);
  const emaPreviewOpen = emaOrderOpen || mobileEmaOrderOpen && mobileToolbarOpen;
  const previewEma = !activeEmaOrder && emaPreviewOpen && emaSettings && !hideTaskPrice
    ? calculateLatestEma(showingCanonicalChart ? visibleBars : closedAlternateChartBarsAt(cursor), emaSettings.period) : null;
  const emaBandSettings = activeEmaOrder ?? (emaPreviewOpen ? emaSettings : null);
  const emaOrderBand = emaBandSettings && emaOffsetSpec && !hideTaskPrice
    ? { period: emaBandSettings.period, priceOffset: emaBandSettings.priceOffset, tick: emaOffsetSpec.tick, precision: emaOffsetSpec.precision } : undefined;
  const effectiveOrderStop = (() => {
    const entered = Number(orderStopLoss);
    if (Number.isFinite(entered) && entered > 0) return entered;
    const planned = Number(currentEntryDecision.stop);
    return Number.isFinite(planned) && planned > 0 ? planned : undefined;
  })();
  const expectedOrderEntry = orderType === "market" ? currentBar?.close ?? 0 : Number(orderTriggerPrice);
  const inheritedStopFor = (side: "buy" | "sell", entry = expectedOrderEntry, type = orderType) => {
    if (positionSizeMode !== "risk-percent" || effectiveOrderStop || (side === "sell" && !marketRules.allowShort)) return;
    const reference = type === "market"
      ? sourceQuotePrice(side === "buy" ? "sell" : "buy", entry, executionProfile.spreadBps, instrumentEconomics)
      : entry;
    return commonPositionStopLoss(openPositionsAtCursor, side, reference);
  };
  const inheritedBuyStop = inheritedStopFor("buy");
  const inheritedSellStop = inheritedStopFor("sell");
  const inheritedStopLabel = inheritedStopLossText(inheritedBuyStop, inheritedSellStop, trainingPriceLabel);
  const automaticTakeProfit = (side: "buy" | "sell", entryPrice: number, type: OrderType) => {
    const price = resolveOrderTakeProfit(appSettings.riskRewardDiscipline, {
      side, entryPrice, stopLoss: effectiveOrderStop ?? inheritedStopFor(side, entryPrice, type), tick: marketRules.priceTick,
    });
    return price == null ? undefined : trainingPriceLabel(price);
  };
  const effectiveOrderTarget = (() => {
    const entered = Number(orderTakeProfit);
    if (Number.isFinite(entered) && entered > 0) return entered;
    const planned = Number(currentEntryDecision.target);
    return Number.isFinite(planned) && planned > 0 ? planned : undefined;
  })();
  const calculateOpeningRiskSize = useCallback((side: "buy" | "sell", entryPrice: number, stopLoss: number,
    type: OrderType, equity: number, percent: number, buyingPower: number, profile: Partial<ExecutionCostProfile>) => (
    calculateRiskSizedQuantity({
      side, equity, riskPercent: percent, entryRawPrice: entryPrice,
      entryPriceBasis: type === "market" ? "source" : "quote", stopLoss,
      minimumQuantity: minimumBuyQuantity(marketRules), quantityStep: buyQuantityStep(marketRules),
      availableCash: tradingMode === "capital" && side === "buy" && !marginInstrument ? buyingPower : undefined,
      availableMargin: tradingMode === "capital" && marginInstrument ? buyingPower : undefined,
      profile, instrumentEconomics,
    })
  ), [instrumentEconomics, marginInstrument, marketRules, tradingMode]);
  const riskSizingFor = (side: "buy" | "sell", entryPrice: number, stopLoss: number, type = orderType) =>
    calculateOpeningRiskSize(side, entryPrice, stopLoss, type, riskBalance, riskPercent, availableBuyingPower,
      liveMode && currentLiveExecutionAccount ? currentLiveExecutionAccount.executionProfile : executionProfile);
  const riskSizingPreview = (() => {
    if (positionSizeMode !== "risk-percent" || !currentBar) return null;
    const expectedEntry = expectedOrderEntry || currentBar.close;
    const stop = effectiveOrderStop ?? inheritedBuyStop ?? inheritedSellStop;
    const side = stop && inferRiskSizingSide(expectedEntry, stop);
    return side && stop ? riskSizingFor(side, expectedEntry, stop) : null;
  })();
  const tradeMarkers = useMemo<TradeMarker[]>(() => positions
    .filter((position) => !currentBar || position.entryTimestamp <= currentBar.timestamp)
    .map((position) => {
      const exitIsVisible = position.exitTimestamp != null && (!currentBar || position.exitTimestamp <= currentBar.timestamp);
      const originalEntryPrice = executions.find(fill => fill.action === "open" && fill.orderId === position.entryOrderId && fill.timestamp === position.entryTimestamp)?.price ?? position.entryPrice;
      return {
        id: position.id,
        side: position.side,
        qty: position.qty,
        entryQty: originalEntryPrice > 0 ? Number((position.qty * position.entryPrice / originalEntryPrice).toFixed(8)) : position.qty,
        entryPrice: originalEntryPrice,
        entryTimestamp: position.entryTimestamp,
        exitPrice: exitIsVisible ? position.exitPrice : undefined,
        exitTimestamp: exitIsVisible ? position.exitTimestamp : undefined,
        realizedPnl: exitIsVisible ? position.realizedPnl : undefined,
      };
    }), [currentBar, executions, positions]);
  const tradeDecisionLinks = useMemo(() => decisionTradeLinksByPosition([
    ...positions, ...pendingOrders.filter(order => !positions.some(position => position.id === order.positionId))
      .map(order => ({ id: order.positionId, decisionSubmissionId: order.decisionSubmissionId })),
  ], events, decisionSubmissions), [positions, pendingOrders, events, decisionSubmissions]);
  const selectedPlanIds = useMemo(() => selectedDecisionId ? [selectedDecisionId]
    : selectedTradeId ? tradeDecisionLinks.get(selectedTradeId) ?? [] : [], [selectedDecisionId, selectedTradeId, tradeDecisionLinks]);
  const visiblePlanRecords = decisionSubmissions.filter(record => selectedPlanIds.includes(record.id) && record.barTimestamp <= (currentBar?.timestamp ?? 0));
  const decisionChart = useMemo(() => decisionChartView(decisionSubmissions, renderedChartBars, {
    selectedIds: hideTaskPrice ? [] : selectedPlanIds,
    currentTimestamp: currentBar?.timestamp ?? 0, periodMs: timeframeLookbackMs(chartTimeframe) ?? undefined,
  }), [decisionSubmissions, renderedChartBars, hideTaskPrice, selectedPlanIds, currentBar, chartTimeframe]);
  const chartAccountCurrency = String(currentLiveExecutionAccount?.currency
    ?? liveAccountCurrencyForMarket(tradingCommandMarketFor(instrument.market, instrument.id, instrument.market)));
  const protectionValuation = useMemo<ProtectionValuation | undefined>(() => hideTaskInstrument || hideTaskPrice ? undefined : ({
    digits: instrument.pricePrecision, mode: tradingMode, currency: chartAccountCurrency, instrumentEconomics,
  }), [hideTaskInstrument, hideTaskPrice, instrument.pricePrecision, tradingMode, chartAccountCurrency, instrumentEconomics]);
  const draftStopPreview = (() => {
    if (!chartTrainingInteractive || trashPreview || loading || !currentBar || !effectiveOrderStop || !protectionValuation
      || !marketRules.tradingEnabled || (!liveMode && trainingTask?.status === "completed")) return;
    const entry = orderType === "market" ? currentBar.close : Number(orderTriggerPrice);
    const side = inferRiskSizingSide(entry, effectiveOrderStop);
    const amount = side && (side === "buy" || marketRules.allowShort)
      ? positionSizeMode === "risk-percent"
        ? riskSizingFor(side, entry, effectiveOrderStop)?.estimatedRisk
        : estimateStopLossRisk({
          side, entryRawPrice: entry, entryPriceBasis: orderType === "market" ? "source" : "quote",
          stopLoss: effectiveOrderStop, instrumentEconomics,
          profile: liveMode && currentLiveExecutionAccount ? currentLiveExecutionAccount.executionProfile : executionProfile,
        }, invalidFixedOrderQty ? 0 : orderQty)
      : undefined;
    return draftStopLossLine({
      price: effectiveOrderStop, timestamp: currentBar.timestamp, digits: instrument.pricePrecision,
      movable: !protectionCommandRunning,
      loss: side && amount != null ? { side, amount, currency: instrumentEconomics?.accountCurrency || chartAccountCurrency } : undefined,
    });
  })();
  const protectionLines = useMemo<ProtectionLine[]>(() => {
    if (!currentBar) return [];
    return [...deriveProtectionLines({
      currentTimestamp: currentBar.timestamp,
      openingGapPreviousClose: currentBar.close,
      openingGapMode,
      openingGapUnit: effectiveOpeningGapUnit,
      openingGapThreshold,
      positions,
      hoveredClosedPositionId,
      movable: liveMode || trainingTask?.status !== "completed",
      valuation: protectionValuation,
    }), ...decisionChart.protectionLines];
  }, [currentBar, decisionChart.protectionLines, effectiveOpeningGapUnit, hoveredClosedPositionId, liveMode, openingGapMode, openingGapThreshold, positions, protectionValuation, trainingTask?.status]);
  const chartTaskBars = useMemo(() => trainingTask && chartStepBucketKey
    ? chartBars.filter(bar => bar.timestamp > trainingTask.startTimestamp && bar.timestamp <= trainingTask.endTimestamp)
    : null, [chartBars, chartStepBucketKey, trainingTask]);
  const currentTaskProgress = trainingTask
    ? chartTaskBars && chartTaskBars.length
      ? { ...taskProgress(trainingTask, cursor), total: chartTaskBars.length,
          revealed: chartTaskBars.filter(bar => bar.timestamp <= (currentBar?.timestamp ?? 0)).length }
      : taskProgress(trainingTask, cursor)
    : { revealed: 0, total: 0, percent: 0 };
  const progress = trainingTask
    ? currentTaskProgress.percent
    : bars.length > 1 ? (cursor / (bars.length - 1)) * 100 : 0;
  const trainingComplete = trainingTask?.status === "completed";
  const playbackDisabled = loading || chartViewLoading || trainingComplete;
  const rewindLockReason = trainingTask?.randomRun ? "随机训练" : appSettings.strictModeEnabled && !trashPreview ? "严格模式下" : "";
  const rewindLocked = Boolean(rewindLockReason);
  const chartEvidenceFocus = replayEvidenceFocus?.sessionId === sessionId && replayEvidenceFocus.cursor === cursor
    ? replayEvidenceFocus : null;
  const reviewLocked = Boolean(
    hideTaskInstrument || hideTaskDate || hideTaskPrice,
  );
  const decisionMarkers = decisionChart.markers;
  const selectedDecision = decisionSubmissions.find((submission) => submission.id === selectedDecisionId);
  const activeDecisionSubmission = editingDecisionId
    ? decisionSubmissions.find((submission) => submission.id === editingDecisionId)
    : selectedDecision;
  const linkedDecisionPositions = useMemo(() => (
    activeDecisionSubmission
      ? positions
        .filter((position) => tradeDecisionLinks.get(position.id)?.includes(activeDecisionSubmission.id))
        .sort((left, right) => left.entryTimestamp - right.entryTimestamp)
      : []
  ), [activeDecisionSubmission, positions, tradeDecisionLinks]);
  const canLinkDecisionTrade = view === "replay" && !liveMode && !trashPreview && !loading && !!activeDecisionSubmission;
  const tradeLinkScope = canLinkDecisionTrade && !chartViewLoading && !chartLoadError
    ? `${sessionId}:${chartTimeframe}:${activeDecisionSubmission?.id}` : "";
  const pickingDecisionTrade = !!tradeLinkTarget && tradeLinkTarget === tradeLinkScope;
  if (tradeLinkTarget && !pickingDecisionTrade) setTradeLinkTarget("");
  useEffect(() => {
    if (!pickingDecisionTrade) return;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTradeLinkTarget("");
    };
    window.addEventListener("keydown", cancel);
    return () => window.removeEventListener("keydown", cancel);
  }, [pickingDecisionTrade]);
  const backfillCandidates = useMemo(() => (
    decisionTarget && !editingDecisionId && currentBar
      ? backfillCandidatePositions(
        positions,
        decisionSubmissions,
        decisionTarget.timestamp,
        currentBar.timestamp,
      )
      : []
  ), [currentBar, decisionSubmissions, decisionTarget, editingDecisionId, positions]);
  const dataSignature = useMemo(() => bars.length
    ? `${bars.length}:${bars[0].timestamp}:${bars[bars.length - 1].timestamp}`
    : "", [bars]);
  const showCurrentReview = view === "review" && !reviewedSession;
  const currentReviewInput = useMemo(() => ({
    bars,
    cursor,
    positions,
    initialCapital,
    executionProfile,
    events,
  }), [bars, cursor, events, executionProfile, initialCapital, positions]);
  const [currentReviewResult, setCurrentReviewResult] = useState<{
    input: typeof currentReviewInput;
    metrics: DeterministicReviewMetrics;
  } | null>(null);
  const currentReviewMetrics = currentReviewResult?.input === currentReviewInput
    ? currentReviewResult.metrics : undefined;
  useEffect(() => {
    if (!showCurrentReview || currentReviewMetrics) return;
    const { bars, ...state } = currentReviewInput;
    let worker: Worker | undefined;
    let fallbackTimer: number | undefined;
    const finish = (metrics: DeterministicReviewMetrics) => {
      setCurrentReviewResult({ input: currentReviewInput, metrics });
    };
    const fallback = () => {
      worker?.terminate();
      fallbackTimer ??= window.setTimeout(() => finish(calculateTrainingReviewMetrics(state, bars)), 0);
    };
    try {
      worker = new Worker(new URL("../features/review/reviewMetrics.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = (event: MessageEvent<DeterministicReviewMetrics>) => finish(event.data);
      worker.onerror = (event) => {
        event.preventDefault();
        fallback();
      };
      worker.onmessageerror = fallback;
      worker.postMessage({
        state: { ...state, events: state.events.filter(event => event.type === CORPORATE_ACTION_APPLIED_EVENT_TYPE) },
        bars: bars.slice(0, state.cursor + 1),
      });
    } catch {
      fallback();
    }
    return () => {
      worker?.terminate();
      window.clearTimeout(fallbackTimer);
    };
  }, [currentReviewInput, currentReviewMetrics, showCurrentReview]);
  /* The persisted snapshot intentionally retains the exact state objects frozen by this render. */
  /* eslint-disable react-hooks/preserve-manual-memoization */
  const trainingState = useMemo<TrainingState>(() => ({
    version: 10,
    cursor,
    cursorTimestamp: currentBar?.timestamp,
    dataIndexOffset: snapshotDataIndexOffset,
    dataSignature,
    dataSnapshotId,
    snapshotHash,
    randomSeed,
    positions,
    pendingOrders,
    executions,
    orderRejections,
    decision: currentEntryDecision,
    decisionSubmissions,
    orderQty,
    orderType,
    orderTriggerPrice: orderTriggerPrice || undefined,
    orderStopLoss: orderStopLoss || undefined,
    orderTakeProfit: orderTakeProfit || undefined,
    positionSizeMode,
    riskPercent,
    drawings,
    events,
    marketRules,
    trainingTask: trainingTask ?? undefined,
    tradingMode,
    initialCapital,
    cashBalance,
    executionProfile,
    executionEngineVersion: EXECUTION_ENGINE_VERSION,
    pnlSnapshot: {
      realized: realizedPnl,
      floating: openPnl,
      total: totalPnl,
      openPositions: openPositions.length,
      closedPositions: closedPositions.length,
      returnPct: totalReturnPct,
      equity,
      cashBalance,
    },
  }), [cashBalance, closedPositions.length, cursor, currentBar?.timestamp, dataSignature, dataSnapshotId, currentEntryDecision, decisionSubmissions, drawings, equity, events, executionProfile, executions, initialCapital, marketRules, openPnl, openPositions.length, orderQty, orderStopLoss, orderTakeProfit, orderTriggerPrice, orderType, orderRejections, pendingOrders, positionSizeMode, positions, randomSeed, realizedPnl, riskPercent, snapshotDataIndexOffset, snapshotHash, totalPnl, totalReturnPct, tradingMode, trainingTask]);
  /* eslint-enable react-hooks/preserve-manual-memoization */

  // Cursor movement, playback, speed and derived review metrics are intentionally
  // excluded. They are navigation state, not a user's training edit.
  // Secondary links can change in the audit history without changing the primary
  // decision stored on a position or its executions.
  const lastTradeLinkChangeId = useMemo(() => events.findLast(event =>
    event.type === "decision_trade_linked" || event.type === "decision_trade_unlinked")?.id, [events]);
  const trainingMutationSignature = useMemo(() => JSON.stringify({
    positions,
    pendingOrders,
    executions,
    orderRejections,
    decision: currentEntryDecision,
    decisionSubmissions,
    lastTradeLinkChangeId,
    orderQty: fixedOrderQuantity.quantity,
    orderType,
    orderTriggerPrice,
    orderStopLoss,
    orderTakeProfit,
    positionSizeMode,
    riskPercent,
    drawings,
    marketRules,
    trainingTask,
    tradingMode,
    initialCapital,
    cashBalance,
    dividendIncome,
    executionProfile,
  }), [cashBalance, currentEntryDecision, decisionSubmissions, dividendIncome, drawings, executionProfile, executions, fixedOrderQuantity.quantity, initialCapital, lastTradeLinkChangeId, marketRules, orderStopLoss, orderTakeProfit, orderTriggerPrice, orderType, orderRejections, pendingOrders, positionSizeMode, positions, riskPercent, tradingMode, trainingTask]);

  useEffect(() => {
    if (!liveStateHydratedRef.current || liveAccountCommandRunningRef.current) return;
    // During a live-symbol switch React may briefly render the previous
    // instrument's bar together with the new live context.  Never persist
    // that mixed state under the new symbol; the live ledger is restored only
    // after the requested instrument has finished loading.
    if (!liveMode || !liveContext || !currentBar || loading || !trainingReady || instrument.id !== liveContext.instrumentId) return;
    const previousPortfolio = livePortfoliosRef.current.find((portfolio) => portfolio.instrumentId === liveContext.instrumentId);
    const portfolioAccount = previousPortfolio?.accountId
      ? liveAccountsRef.current.find(account => account.id === previousPortfolio.accountId)
      : undefined;
    // Viewing historical ledgers must never re-save them under current defaults.
    if (previousPortfolio && (!portfolioAccount || portfolioAccount.status === "archived")) return;
    // Opening a result only starts an observation.  Keep the live performance
    // list focused on symbols where the user actually attempted a trade.
    const hasLiveActivity = positions.length > 0
      || pendingOrders.length > 0
      || executions.length > 0
      || hasDecisionContent(currentEntryDecision, decisionSubmissions);
    if (!hasLiveActivity) {
      livePersistSignatureRef.current = "";
      const cleanupTimer = window.setTimeout(() => {
        setLivePortfolios((items) => items.some((item) => item.id === liveContext.instrumentId)
          ? items.filter((item) => item.id !== liveContext.instrumentId)
          : items);
      }, 0);
      return () => window.clearTimeout(cleanupTimer);
    }
    const existingAccount = liveAccountsRef.current.find((account) => (
      account.market === liveContext.market && account.status !== "archived"
    ));
    const accountId = previousPortfolio
      ? previousPortfolio.accountId
      : existingAccount?.id ?? liveAccountIdForMarket(liveContext.market);
    if (!previousPortfolio && !existingAccount) {
      const defaults = liveAccountRuntimeDefaultsForMarket(appSettingsRef.current, liveContext.market);
      const now = new Date().toISOString();
      const startingCapital = Math.max(0, defaults.initialCapital);
      const account: LiveAccountRecord = {
        id: accountId as string,
        market: liveContext.market,
        currency: liveContext.market === "FX" || liveContext.market === "GOLD" ? appSettingsRef.current.fxAccountConfig.accountCurrency : liveAccountCurrencyForMarket(liveContext.market),
        ...(liveContext.market === "FX" || liveContext.market === "GOLD" ? { fxAccountConfig: { ...appSettingsRef.current.fxAccountConfig } } : {}),
        displayName: liveAccountNameForMarket(liveContext.market),
        status: "active",
        tradingMode: defaults.tradingMode,
        initialCapital: defaults.tradingMode === "capital" ? startingCapital : 0,
        riskCapital: defaults.tradingMode === "return" ? startingCapital : 0,
        cashBalance: defaults.tradingMode === "capital" ? startingCapital : 0,
        reservedCash: 0,
        reservedMargin: 0,
        equity: startingCapital,
        availableCash: defaults.tradingMode === "capital" ? startingCapital : 0,
        version: 1,
        payloadVersion: 1,
        executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        executionProfile: { ...appSettingsRef.current.executionProfile },
        executionEngineVersion: EXECUTION_ENGINE_VERSION,
        executionSwitchState: "current",
        switchedAt: now,
        previousAccountVersion: null,
        marketRuleVersion: null,
        dataContractVersion: "live-ohlcv-v1",
        legacyPendingOrderCount: 0,
        carriedPositionCount: 0,
        needsUserAction: false,
        lastProcessedTimestamp: null,
        lastProcessedRevision: null,
        createdAt: now,
        updatedAt: now,
        portfolioInstrumentIds: [liveContext.instrumentId],
      };
      liveAccountsRef.current = [...liveAccountsRef.current, account];
      setLiveAccounts(liveAccountsRef.current);
    } else if (!previousPortfolio && existingAccount && !existingAccount.portfolioInstrumentIds.includes(liveContext.instrumentId)) {
      const nextAccounts = liveAccountsRef.current.map((item) => item.id === existingAccount.id
        ? { ...item, portfolioInstrumentIds: [...item.portfolioInstrumentIds, liveContext.instrumentId] }
        : item);
      liveAccountsRef.current = nextAccounts;
      setLiveAccounts(nextAccounts);
    }
    const nextRecord: LivePortfolioRecord = {
      id: liveContext.instrumentId,
      instrumentId: liveContext.instrumentId,
      ...(accountId ? { accountId } : {}),
      ...(accountId ? { accountVersion: liveAccountsRef.current.find((account) => account.id === accountId)?.version ?? previousPortfolio?.accountVersion } : {}),
      payloadVersion: previousPortfolio?.payloadVersion ?? 1,
      symbol: liveContext.symbol,
      name: liveContext.name,
      market: liveContext.market,
      latestTimestamp: currentBar.timestamp,
      latestClose: currentBar.close,
      scanTimestamp: liveContext.timestamp,
      presetIds: liveContext.presetIds,
      presetNames: liveContext.presetNames,
      positions,
      pendingOrders,
      executions,
      orderRejections,
      tradingMode: portfolioAccount?.tradingMode ?? tradingMode,
      initialCapital: portfolioAccount ? portfolioAccount.tradingMode === "capital" ? portfolioAccount.initialCapital : portfolioAccount.riskCapital : initialCapital,
      cashBalance: portfolioAccount?.cashBalance ?? cashBalance,
      ...(previousPortfolio?.lastProcessedTimestamp == null
        ? {}
        : { lastProcessedTimestamp: previousPortfolio.lastProcessedTimestamp }),
      ...(previousPortfolio?.lastProcessedRevision == null
        ? {}
        : { lastProcessedRevision: previousPortfolio.lastProcessedRevision }),
      ...(previousPortfolio?.dataRevisionStatus
        ? { dataRevisionStatus: previousPortfolio.dataRevisionStatus }
        : {}),
      ...(previousPortfolio?.corporateActionEvents?.length
        ? { corporateActionEvents: previousPortfolio.corporateActionEvents }
        : {}),
      ...(hasDecisionContent(currentEntryDecision, decisionSubmissions)
        ? {
          decision: { ...currentEntryDecision, reasons: [...currentEntryDecision.reasons] },
          decisionSubmissions: decisionSubmissions.map((submission) => ({
            ...submission,
            decision: { ...submission.decision, reasons: [...submission.decision.reasons] },
          })),
        }
        : {}),
      updatedAt: new Date().toISOString(),
    };
    const signature = JSON.stringify(nextRecord);
    if (signature === livePersistSignatureRef.current) return;
    livePersistSignatureRef.current = signature;
    setLivePortfolios((items) => {
      const previousIndex = items.findIndex((item) => item.id === nextRecord.id);
      const previous = previousIndex >= 0 ? items[previousIndex] : undefined;
      if (previous && JSON.stringify(previous) === signature) return items;
      // Opening a portfolio restores its ledger and reaches this effect even
      // when the user has not traded.  Replace it in place so merely viewing
      // a symbol does not reorder the navigator and make it look like index 0.
      if (previousIndex < 0) return [nextRecord, ...items].slice(0, 500);
      const next = [...items];
      next[previousIndex] = nextRecord;
      return next;
    });
  }, [cashBalance, currentBar, currentEntryDecision, decisionSubmissions, executions, initialCapital, instrument.id, liveContext, liveMode, loading, orderRejections, pendingOrders, positions, tradingMode, trainingReady]);

  const reviewState = reviewedSession?.state ?? trainingState;
  const reviewTradeDecisionLinks = useMemo(() => decisionTradeLinksByPosition(reviewState.positions, reviewState.events, reviewState.decisionSubmissions),
    [reviewState.positions, reviewState.events, reviewState.decisionSubmissions]);
  const reviewClosedPositions = reviewState.positions.filter((position) => position.status === "closed");
  const reviewRealizedPnl = reviewClosedPositions.reduce((sum, position) => sum + (position.realizedPnl ?? 0), 0);
  const reviewDividendIncome = cashDividendIncomeFromEvents(reviewState.events);
  const reviewRealizedReturnPct = portfolioReturnPct(reviewClosedPositions, 0);
  const reviewWinningTrades = reviewClosedPositions.filter((position) => (position.realizedPnl ?? 0) > 0).length;
  const reviewLosingTrades = reviewClosedPositions.filter((position) => (position.realizedPnl ?? 0) < 0).length;
  const reviewFlatTrades = reviewClosedPositions.length - reviewWinningTrades - reviewLosingTrades;
  const reviewDecisiveTrades = reviewWinningTrades + reviewLosingTrades;
  const reviewTradeWinRate = reviewDecisiveTrades
    ? Math.round(reviewWinningTrades / reviewDecisiveTrades * 100)
    : 0;
  const reviewTotalResult = reviewState.tradingMode === "capital"
    ? reviewState.pnlSnapshot?.total ?? reviewRealizedPnl
    : reviewState.pnlSnapshot?.returnPct ?? reviewRealizedReturnPct;
  const reviewPlanScore = decisionScore(reviewState.decisionSubmissions.at(-1)?.decision ?? reviewState.decision);
  const reviewTitle = reviewedSession
    ? `${reviewedSession.session.instrumentId} · ${timeframeLabel(reviewedSession.session.timeframe)}`
    : `${instrumentId} · ${timeframeLabel(timeframe)} · 当前训练`;
  const reviewDecisionById = useMemo(
    () => new Map(reviewState.decisionSubmissions.map((submission) => [submission.id, submission])),
    [reviewState.decisionSubmissions],
  );
  const reviewChartSnapshotId = reviewedSession?.state.dataSnapshotId ?? reviewedSession?.session.dataSnapshotId ?? "";
  const reviewChartRequestKey = reviewedSession ? `${reviewedSession.session.id}:${reviewChartSnapshotId}` : "";
  const reviewChartStateForSession = reviewChartLoadState?.requestKey === reviewChartRequestKey
    ? reviewChartLoadState
    : null;
  const reviewPreviewSnapshot = reviewedSession
    && reviewChartStateForSession?.snapshot?.sessionId === reviewedSession.session.id
    ? reviewChartStateForSession.snapshot
    : null;
  const reviewChartLoading = Boolean(reviewedSession && reviewChartSnapshotId && !reviewChartStateForSession);
  const reviewChartError = reviewedSession && !reviewChartSnapshotId
    ? "这条旧训练没有绑定行情快照，暂时无法预览 K 线。"
    : reviewChartStateForSession?.error ?? "";
  const reviewPreviewBars = useMemo(() => {
    const sourceBars = reviewedSession ? reviewPreviewSnapshot?.candles ?? [] : visibleBars;
    if (!reviewedSession || !sourceBars.length) return sourceBars;

    let cursorIndex = reviewedSession.state.cursorTimestamp == null
      ? -1
      : sourceBars.findIndex((bar) => bar.timestamp === reviewedSession.state.cursorTimestamp);
    if (cursorIndex < 0 && reviewPreviewSnapshot) {
      const absoluteCursor = reviewedSession.state.cursor + (reviewedSession.state.dataIndexOffset ?? 0);
      cursorIndex = absoluteCursor - reviewPreviewSnapshot.dataIndexOffset;
    }
    return cursorIndex >= 0 ? sourceBars.slice(0, Math.min(sourceBars.length, cursorIndex + 1)) : [];
  }, [reviewPreviewSnapshot, reviewedSession, visibleBars]);
  const reviewMetrics = useMemo(() => {
    if (!reviewedSession) return currentReviewMetrics;
    return refreshReviewEvidence(reviewedSession.state.reviewMetrics, reviewedSession.state, reviewPreviewBars);
  }, [currentReviewMetrics, reviewedSession, reviewPreviewBars]);
  const reviewFocusKey = reviewedSession?.session.id ?? sessionId;
  const reviewPreviewInstrument = reviewedSession
    ? reviewPreviewSnapshot?.instrument ?? {
        ...instrument,
        id: reviewedSession.session.instrumentId,
        symbol: reviewedSession.session.instrumentId,
        name: reviewedSession.session.instrumentId,
      }
    : instrument;
  const reviewChartTimeZone = chartDisplayTimeZone(
    appSettings,
    reviewPreviewInstrument.market,
    reviewedSession?.session.instrumentId ?? instrument.id,
    reviewPreviewInstrument.timezone,
  );
  const reviewPreviewTimeframe = reviewedSession?.session.timeframe ?? timeframe;
  const reviewPreviewDataIndexOffset = reviewedSession
    ? reviewPreviewSnapshot?.dataIndexOffset ?? 0
    : chartDataIndexOffset;
  const reviewPreviewCorporateActionMarkers = useMemo(() => corporateActionMarkersForBars(
    reviewedSession ? reviewChartStateForSession?.corporateActions ?? [] : corporateActionsForInstrumentId === instrument.id ? corporateActions : [],
    reviewPreviewBars,
    reviewPreviewTimeframe,
    reviewPreviewInstrument.timezone,
    reviewPreviewBars.at(-1)?.timestamp ?? null,
  ), [reviewedSession, reviewChartStateForSession, corporateActionsForInstrumentId, corporateActions, instrument.id, reviewPreviewBars, reviewPreviewTimeframe, reviewPreviewInstrument.timezone]);
  const reviewQuantityWarning = reviewPreviewSnapshot?.adjustmentType === "none" && reviewChartStateForSession?.corporateActionsError
    ? "权息信息暂时无法读取，收益结果尚未完成核验；请检查数据服务后重新打开复盘。"
    : reviewPreviewSnapshot?.adjustmentType === "none" && unhandledQuantityActionIds(
    reviewChartStateForSession?.corporateActions ?? [], reviewState.positions, reviewState.events,
    reviewPreviewBars.at(-1)?.timestamp ?? 0,
  ).length > 0
    ? "这份训练有未处理的送转或配股事件，收益和成交结果需要重新核验；请从除权日前重新训练。"
    : "";
  const reviewPreviewTradeMarkers = useMemo<TradeMarker[]>(() => {
    const previewLastBar = reviewPreviewBars.at(-1);
    return reviewState.positions
      .filter((position) => !previewLastBar || position.entryTimestamp <= previewLastBar.timestamp)
      .map((position) => {
        const exitIsVisible = position.exitTimestamp != null
          && (!previewLastBar || position.exitTimestamp <= previewLastBar.timestamp);
        const originalEntryPrice = reviewState.executions.find(fill => fill.action === "open" && fill.orderId === position.entryOrderId && fill.timestamp === position.entryTimestamp)?.price ?? position.entryPrice;
        return {
          id: position.id,
          side: position.side,
          qty: position.qty,
          entryQty: originalEntryPrice > 0 ? Number((position.qty * position.entryPrice / originalEntryPrice).toFixed(8)) : position.qty,
          entryPrice: originalEntryPrice,
          entryTimestamp: position.entryTimestamp,
          exitPrice: exitIsVisible ? position.exitPrice : undefined,
          exitTimestamp: exitIsVisible ? position.exitTimestamp : undefined,
          realizedPnl: exitIsVisible && !reviewQuantityWarning ? position.realizedPnl : undefined,
        };
      });
  }, [reviewPreviewBars, reviewState.positions, reviewState.executions, reviewQuantityWarning]);
  const reviewPreviewDecisionMarkers = useMemo<DecisionMarker[]>(() => {
    const previewLastBar = reviewPreviewBars.at(-1);
    if (!previewLastBar) return [];
    return decisionChartView(reviewState.decisionSubmissions, reviewPreviewBars, { currentTimestamp: previewLastBar.timestamp }).markers;
  }, [reviewPreviewBars, reviewState.decisionSubmissions]);

  const parseTrainingState = useCallback((value: unknown): TrainingState | null => {
    if (!value || typeof value !== "object") return null;
    const state = value as Partial<TrainingState>;
    if (!Number.isFinite(state.cursor) || !Array.isArray(state.positions) || !Array.isArray(state.pendingOrders)) return null;
    const events = Array.isArray(state.events) ? state.events : [];
    // Older builds could replace the saved field during a preference refresh.
    const manualQuantity = events.findLast((event) => {
      const quantity = event?.payload?.quantity;
      return event?.type === "order_quantity_changed" && typeof quantity === "number" && Number.isFinite(quantity) && quantity > 0;
    })?.payload.quantity;
    const savedQuantity = typeof manualQuantity === "number" ? manualQuantity : state.orderQty;
    return {
      version: 10,
      cursor: Number(state.cursor),
      cursorTimestamp: typeof state.cursorTimestamp === "number" ? state.cursorTimestamp : undefined,
      dataIndexOffset: typeof state.dataIndexOffset === "number" && state.dataIndexOffset >= 0
        ? Math.floor(state.dataIndexOffset)
        : undefined,
      dataSignature: typeof state.dataSignature === "string" ? state.dataSignature : undefined,
      dataSnapshotId: typeof state.dataSnapshotId === "string" ? state.dataSnapshotId : undefined,
      snapshotHash: typeof state.snapshotHash === "string" ? state.snapshotHash : undefined,
      randomSeed: typeof state.randomSeed === "string" ? state.randomSeed : createUuid(),
      positions: state.positions,
      pendingOrders: state.pendingOrders,
      executions: Array.isArray(state.executions) ? state.executions : [],
      orderRejections: Array.isArray(state.orderRejections) ? state.orderRejections : [],
      decision: state.decision && typeof state.decision === "object" ? { ...defaultDecision, ...state.decision } : defaultDecision,
      decisionSubmissions: Array.isArray(state.decisionSubmissions) ? state.decisionSubmissions : [],
      orderQty: typeof savedQuantity === "number" && Number.isFinite(savedQuantity) && savedQuantity > 0 ? savedQuantity : undefined,
      orderType: state.orderType === "market" || state.orderType === "limit" || state.orderType === "stop"
        ? state.orderType
        : undefined,
      orderTriggerPrice: typeof state.orderTriggerPrice === "string" ? state.orderTriggerPrice : undefined,
      orderStopLoss: typeof state.orderStopLoss === "string" ? state.orderStopLoss : undefined,
      orderTakeProfit: typeof state.orderTakeProfit === "string" ? state.orderTakeProfit : undefined,
      positionSizeMode: state.positionSizeMode === "risk-percent" ? "risk-percent" : "fixed",
      riskPercent: typeof state.riskPercent === "number" && state.riskPercent > 0
        ? Math.min(100, state.riskPercent)
        : defaultAppSettings.riskPercent,
      drawings: Array.isArray(state.drawings) ? state.drawings : [],
      events,
      marketRules: state.marketRules && typeof state.marketRules === "object" ? state.marketRules : undefined,
      trainingTask: state.trainingTask && typeof state.trainingTask === "object" ? state.trainingTask : undefined,
      tradingMode: state.tradingMode === "capital" ? "capital" : "return",
      initialCapital: typeof state.initialCapital === "number" && state.initialCapital > 0
        ? state.initialCapital
        : defaultAppSettings.initialCapital,
      cashBalance: typeof state.cashBalance === "number" && Number.isFinite(state.cashBalance)
        ? state.cashBalance
        : defaultAppSettings.initialCapital,
      executionProfile: normalizeExecutionCostProfile(state.executionProfile),
      executionEngineVersion: typeof state.executionEngineVersion === "string"
        ? state.executionEngineVersion
        : "legacy-next-open-v0",
      reviewMetrics: state.reviewMetrics
        && typeof state.reviewMetrics === "object"
        && typeof state.reviewMetrics.version === "string"
        && Array.isArray(state.reviewMetrics.trades)
        && typeof state.reviewMetrics.expectancy === "number"
        ? {
            ...state.reviewMetrics,
            profitFactorInfinite: state.reviewMetrics.profitFactorInfinite === true
              || (state.reviewMetrics.profitFactor == null
                && state.reviewMetrics.closedTrades > 0
                && state.reviewMetrics.averageWin > 0
                && state.reviewMetrics.averageLoss === 0),
          }
        : undefined,
      pnlSnapshot: state.pnlSnapshot && typeof state.pnlSnapshot === "object"
        ? state.pnlSnapshot
        : {
          realized: state.positions
            .filter((position) => position.status === "closed")
            .reduce((sum, position) => sum + (position.realizedPnl ?? 0), 0),
          floating: 0,
          total: state.positions
            .filter((position) => position.status === "closed")
            .reduce((sum, position) => sum + (position.realizedPnl ?? 0), 0),
          openPositions: state.positions.filter((position) => position.status === "open").length,
          closedPositions: state.positions.filter((position) => position.status === "closed").length,
        },
    };
  }, []);

  const buildSyncedPreferences = useCallback((
    nextSettings: AppSettings,
    patternPresetOverride?: PatternPreset[],
    options?: { allowPatternPresetRestore?: boolean },
  ): SyncedPreferences => {
    const candidatePresets = patternPresetOverride ?? patternPresets;
    const hiddenPresetIds = options?.allowPatternPresetRestore
      ? []
      : settingsGateway.loadHiddenPatternPresetIds();
    const persistedPatternPresets = applyHiddenBuiltInPatternPresetIds(candidatePresets, hiddenPresetIds);
    return {
      version: 1,
      appSettings: nextSettings,
      patternPresets: persistedPatternPresets,
      ...(options?.allowPatternPresetRestore ? { patternPresetAction: PATTERN_PRESET_RESTORE_ACTION } : {}),
      movingAverageSettings,
      macdSettings,
      atrSettings,
      reasonTags: pendingReasonTagsRef.current ?? reasonTags,
      deletedReasonTags: deletedReasonTagsRef.current,
      ...(pendingReasonTagChangesRef.current ? { reasonTagChanges: pendingReasonTagChangesRef.current } : {}),
      customReasonTags: pendingReasonTagsRef.current
        ? pendingReasonTagsRef.current.filter((tag) => !reasonOptions.includes(tag))
        : customReasonTags,
      drawingPreferences: {
        magnetMode: drawingMagnetMode,
        color: drawingColor,
        lineWidth: drawingLineWidth,
        groupTools: groupDrawingTools,
      },
      liveScanSettings: {
        market: liveScanMarket,
        presetIds: liveScanPresetIds,
        minPrice: liveScanMinPrice,
        maxPrice: liveScanMaxPrice,
        minVolume: liveScanMinVolume,
        minChangePct: liveScanMinChangePct,
        maxChangePct: liveScanMaxChangePct,
        excludeLimitUp: liveScanExcludeLimitUp,
        lookbackDays: liveScanLookbackDays,
        sort: liveScanSort,
        limit: liveScanLimit,
      },
      liveScanData,
      liveNavigatorResume,
      liveScanResume,
    };
  }, [
    customReasonTags,
    drawingColor,
    drawingLineWidth,
    drawingMagnetMode,
    groupDrawingTools,
    liveNavigatorResume,
    liveScanData,
    liveScanLimit,
    liveScanMarket,
    liveScanMaxPrice,
    liveScanMinPrice,
    liveScanMinVolume,
    liveScanMinChangePct,
    liveScanMaxChangePct,
    liveScanExcludeLimitUp,
    liveScanLookbackDays,
    liveScanPresetIds,
    liveScanResume,
    liveScanSort,
    movingAverageSettings,
    macdSettings,
    atrSettings,
    patternPresets,
    reasonTags,
    settingsGateway,
  ]);

  const applySyncedPreferences = useCallback((value: unknown) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const stored = value as Partial<SyncedPreferences>;
    const preserveLocalPatternPresets = patternPresetsDirtyRef.current;
    const localHiddenPatternPresetIds = settingsGateway.loadHiddenPatternPresetIds();
    const candidatePatternPresets = preserveLocalPatternPresets
      ? patternPresets
      : Array.isArray(stored.patternPresets)
      ? normalizePatternPresets(stored.patternPresets)
      : patternPresets;
    const syncedPatternPresets = applyHiddenBuiltInPatternPresetIds(candidatePatternPresets, localHiddenPatternPresetIds);
    const syncedHiddenPatternPresetIds = hiddenBuiltInPatternPresetIds(syncedPatternPresets);
    if (syncedHiddenPatternPresetIds.length) {
      settingsGateway.saveHiddenPatternPresetIds(syncedHiddenPatternPresetIds);
    }
    const syncedAvailablePatternPresets = visiblePatternPresets(syncedPatternPresets);
    const localRandomPreferences = settingsGateway.loadPatternPreferences();
    if (stored.appSettings && typeof stored.appSettings === "object") {
      const nextSettings = normalizeSettings(stored.appSettings);
      appSettingsRef.current = nextSettings;
      setAppSettings(nextSettings);
      if (!nextSettings.mt4Enabled) setView(current => current === "mt4" ? "replay" : current);
      setSettingsDraft(nextSettings);
      setSpeed(nextSettings.defaultSpeed);
      setOrderType(nextSettings.orderType);
      setOpeningGapMode(nextSettings.openingGapMode);
      setOpeningGapUnit(nextSettings.openingGapUnit);
      setOpeningGapThreshold(nextSettings.openingGapThreshold);
      setOpeningGapThresholdInput(nextSettings.openingGapThreshold.toFixed(OPENING_GAP_THRESHOLD_DECIMALS));
      settingsGateway.saveAppSettings(nextSettings);
    }
    if (preserveLocalPatternPresets || Array.isArray(stored.patternPresets)) {
      const nextPresets = syncedPatternPresets;
      const availablePatternPresets = syncedAvailablePatternPresets;
      setPatternPresets(nextPresets);
      // Focus refreshes may update saved preferences, but the open editor owns
      // its drafts until the user saves or discards them.
      if (!patternFilterEditingRef.current) {
        setPatternPresetDrafts(nextPresets.map(clonePatternPresetValue));
        setSelectedPatternPresetId((selected) => (
          availablePatternPresets.some((preset) => preset.id === selected) ? selected : availablePatternPresets[0]?.id ?? ""
        ));
      }
      const quickPattern = localRandomPreferences.quickRandomPatternPresetId
        && availablePatternPresets.some((preset) => preset.id === localRandomPreferences.quickRandomPatternPresetId)
        ? localRandomPreferences.quickRandomPatternPresetId
        : "";
      setQuickRandomPatternPresetId(quickPattern);
      const randomPatternIds = localRandomPreferences.randomTrainingPatternPresetIds.filter((id) => (
        availablePatternPresets.some((preset) => preset.id === id)
      ));
      setRandomTrainingPatternPresetIds(randomPatternIds);
    }
    if (stored.movingAverageSettings && typeof stored.movingAverageSettings === "object") {
      const nextIndicators = normalizeMovingAverageSettings(stored.movingAverageSettings);
      setMovingAverageSettings(nextIndicators);
      settingsGateway.saveMovingAverageSettings(nextIndicators);
    }
    if (stored.macdSettings && typeof stored.macdSettings === "object") {
      const nextMacd = normalizeMacdSettings(stored.macdSettings);
      setMacdSettings(nextMacd);
      settingsGateway.saveMacdSettings(nextMacd);
    }
    if (stored.atrSettings && typeof stored.atrSettings === "object") {
      const nextAtr = normalizeAtrSettings(stored.atrSettings);
      setAtrSettings(nextAtr);
      settingsGateway.saveAtrSettings(nextAtr);
    }
    setQuickRandomMode(localRandomPreferences.quickRandomMode);
    // A confirm dialog can trigger a focus refresh before the debounced save.
    // Keep local edits until the matching write has been acknowledged.
    const syncedReasonTags = pendingReasonTagsRef.current ?? (Array.isArray(stored.reasonTags)
      ? normalizeReasonTags(stored.reasonTags)
      : normalizeReasonTags([
        ...reasonOptions,
        ...(Array.isArray(stored.customReasonTags) ? stored.customReasonTags : []),
      ]));
    if (!pendingReasonTagsRef.current) {
      deletedReasonTagsRef.current = Array.isArray(stored.deletedReasonTags)
        ? [...new Set(stored.deletedReasonTags.filter((tag): tag is string => typeof tag === "string"))]
        : [];
      setDeletedReasonTags(deletedReasonTagsRef.current);
    }
    const availableReasonTags = syncedReasonTags.filter(tag => !deletedReasonTagsRef.current.includes(tag));
    setReasonTags(availableReasonTags);
    const syncedCustomReasonTags = availableReasonTags.filter((tag) => !reasonOptions.includes(tag));
    setCustomReasonTags(syncedCustomReasonTags);
    const drawingPreferences = stored.drawingPreferences;
    if (drawingPreferences && typeof drawingPreferences === "object") {
      if (["normal", "weak_magnet", "strong_magnet"].includes(drawingPreferences.magnetMode)) {
        setDrawingMagnetMode(drawingPreferences.magnetMode);
      }
      if (typeof drawingPreferences.color === "string" && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(drawingPreferences.color)) {
        setDrawingColor(drawingPreferences.color);
      }
      if (Number.isFinite(drawingPreferences.lineWidth)) {
        setDrawingLineWidth(Math.min(5, Math.max(1, Math.round(drawingPreferences.lineWidth))));
      }
      if (drawingPreferences.groupTools && typeof drawingPreferences.groupTools === "object") {
        setGroupDrawingTools({ ...defaultDrawingTools, ...drawingPreferences.groupTools });
      }
    }
    if (stored.liveScanSettings && typeof stored.liveScanSettings === "object") {
      const settings = stored.liveScanSettings;
      if (settings.market === "CN" || settings.market === "US") setLiveScanMarket(settings.market);
      if (Array.isArray(settings.presetIds)) setLiveScanPresetIds(settings.presetIds.filter((id): id is string => (
        typeof id === "string" && syncedAvailablePatternPresets.some((preset) => preset.id === id)
      )));
      if (typeof settings.minPrice === "string") setLiveScanMinPrice(settings.minPrice);
      if (typeof settings.maxPrice === "string") setLiveScanMaxPrice(settings.maxPrice);
      if (typeof settings.minVolume === "string") setLiveScanMinVolume(settings.minVolume);
      if (typeof settings.minChangePct === "string") setLiveScanMinChangePct(settings.minChangePct);
      if (typeof settings.maxChangePct === "string") setLiveScanMaxChangePct(settings.maxChangePct);
      if (typeof settings.excludeLimitUp === "boolean") setLiveScanExcludeLimitUp(settings.excludeLimitUp);
      setLiveScanLookbackDays(normalizeLiveScanLookbackDays(settings.lookbackDays));
      if (settings.sort === "turnover" || settings.sort === "volume" || settings.sort === "change") setLiveScanSort(settings.sort);
      if (Number.isFinite(settings.limit)) setLiveScanLimit(normalizeLiveScanLimit(settings.limit));
    }
    if (stored.liveScanData && typeof stored.liveScanData === "object") setLiveScanData(stored.liveScanData);
    if (stored.liveNavigatorResume && typeof stored.liveNavigatorResume === "object") {
      const resume = stored.liveNavigatorResume;
      const source = resume.source === "scan" || resume.source === "portfolio" || resume.source === "watch"
        ? resume.source
        : "scan";
      const index = Number.isFinite(resume.index) ? Math.max(0, Math.round(resume.index)) : 0;
      const nextResume = {
        source,
        index,
        ...(typeof resume.instrumentId === "string" && resume.instrumentId ? { instrumentId: resume.instrumentId } : {}),
      } as NonNullable<SyncedPreferences["liveNavigatorResume"]>;
      setLiveNavigatorResume(nextResume);
      setLiveNavigatorSource(source);
      setLiveScanIndex(index);
    }
    if (stored.liveScanResume && typeof stored.liveScanResume === "object") {
      const resume = stored.liveScanResume;
      const index = Number.isFinite(resume.index) ? Math.max(0, Math.round(resume.index)) : 0;
      setLiveScanResume({
        index,
        ...(typeof resume.instrumentId === "string" && resume.instrumentId ? { instrumentId: resume.instrumentId } : {}),
      });
    } else if (stored.liveNavigatorResume?.source === "scan" && typeof stored.liveNavigatorResume.index === "number") {
      setLiveScanResume({
        index: Math.max(0, Math.round(stored.liveNavigatorResume.index)),
        ...(typeof stored.liveNavigatorResume.instrumentId === "string" && stored.liveNavigatorResume.instrumentId
          ? { instrumentId: stored.liveNavigatorResume.instrumentId }
          : {}),
      });
    }
  }, [patternPresets, settingsGateway]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const nextSettings = settingsGateway.loadAppSettings().settings;
      appSettingsRef.current = nextSettings;
      setAppSettings(nextSettings);
      if (!nextSettings.mt4Enabled) setView(current => current === "mt4" ? "replay" : current);
      setSettingsDraft(nextSettings);
      setSpeed(nextSettings.defaultSpeed);
      setOrderType(nextSettings.orderType);
      setOpeningGapMode(nextSettings.openingGapMode);
      setOpeningGapUnit(nextSettings.openingGapUnit);
      setOpeningGapThreshold(nextSettings.openingGapThreshold);
      setOpeningGapThresholdInput(nextSettings.openingGapThreshold.toFixed(OPENING_GAP_THRESHOLD_DECIMALS));
      setSettingsReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [settingsGateway]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const stored = settingsGateway.loadPatternPreferences();
      const defaults = applyHiddenBuiltInPatternPresetIds(
        normalizePatternPresets(defaultPatternPresets),
        settingsGateway.loadHiddenPatternPresetIds(),
      );
      setPatternPresets(defaults);
      setPatternPresetDrafts(defaults.map(clonePatternPresetValue));
      setSelectedPatternPresetId(visiblePatternPresets(defaults)[0]?.id ?? "");
      setQuickRandomPatternPresetId(stored.quickRandomPatternPresetId);
      setRandomTrainingPatternPresetIds(stored.randomTrainingPatternPresetIds);
      setQuickRandomMode(stored.quickRandomMode);
      setPatternPresetsReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [settingsGateway]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      // State defaults are initialized by useState. Re-running this effect
      // during Fast Refresh must not replace hydrated tags with those defaults.
      setReasonTagsReady(true);
      setCustomReasonTagsReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setMovingAverageSettings(settingsGateway.loadMovingAverageSettings());
      setMacdSettings(settingsGateway.loadMacdSettings());
      setAtrSettings(settingsGateway.loadAtrSettings());
      setMovingAverageSettingsReady(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [settingsGateway]);

  useEffect(() => {
    if (!movingAverageSettingsReady) return;
    settingsGateway.saveMovingAverageSettings(movingAverageSettings);
  }, [movingAverageSettings, movingAverageSettingsReady, settingsGateway]);

  useEffect(() => {
    if (!movingAverageSettingsReady) return;
    settingsGateway.saveMacdSettings(macdSettings);
  }, [macdSettings, movingAverageSettingsReady, settingsGateway]);

  useEffect(() => {
    if (!movingAverageSettingsReady) return;
    settingsGateway.saveAtrSettings(atrSettings);
  }, [atrSettings, movingAverageSettingsReady, settingsGateway]);

  useEffect(() => {
    if (!patternPresetsReady) return;
    settingsGateway.saveQuickRandomMode(quickRandomMode);
  }, [patternPresetsReady, quickRandomMode, settingsGateway]);

  useEffect(() => {
    if (!patternPresetsReady) return;
    settingsGateway.saveRandomTrainingPatternPresets(randomTrainingPatternPresetIds);
  }, [patternPresetsReady, randomTrainingPatternPresetIds, settingsGateway]);

  useEffect(() => {
    if (
      !settingsReady
      || !patternPresetsReady
      || !reasonTagsReady
      || !customReasonTagsReady
      || !movingAverageSettingsReady
      || syncedPreferencesLoadStartedRef.current
    ) return;
    syncedPreferencesLoadStartedRef.current = true;
    syncedPreferencesHydratedRef.current = false;
    let cancelled = false;
    let retryTimer: number | null = null;
    void preferencesGateway.load()
      .then((preferences) => {
        if (cancelled) return;
        const stored = preferences && typeof preferences === "object" && !Array.isArray(preferences)
          ? { ...(preferences as Record<string, unknown>) }
          : {};
        // Older builds kept these two preference groups in browser
        // localStorage. Read them once when the local D1 record has no value,
        // then the normal synced preference save writes the migrated result to
        // the local database. Random-training controls are intentionally kept
        // browser-local and are restored by the local settings effect.
        const legacyPatterns = !Array.isArray(stored.patternPresets)
          ? settingsGateway.loadPatternPreferences()
          : null;
        if (legacyPatterns) {
          if (!Array.isArray(stored.patternPresets)) stored.patternPresets = legacyPatterns.patternPresets;
        }
        if (!Array.isArray(stored.reasonTags) && !Array.isArray(stored.customReasonTags)) {
          const legacyReasons = settingsGateway.loadReasonTagPreferences();
          stored.reasonTags = legacyReasons.reasonTags;
          stored.customReasonTags = legacyReasons.customReasonTags;
        }
        applySyncedPreferences(stored);
        syncedPreferencesRetryCountRef.current = 0;
        syncedPreferencesHydratedRef.current = true;
        setSyncedPreferencesReady(true);
        setSyncedPreferencesLoadError(false);
      })
      .catch(() => {
        if (cancelled) return;
        // Initial state is empty. Never enable persistence when the read failed,
        // otherwise an empty render can overwrite the stored preferences.
        syncedPreferencesLoadStartedRef.current = false;
        syncedPreferencesHydratedRef.current = false;
        setSyncedPreferencesReady(false);
        setSyncedPreferencesLoadError(true);
        const retryDelay = Math.min(
          30_000,
          1_000 * (2 ** Math.min(syncedPreferencesRetryCountRef.current, 5)),
        );
        syncedPreferencesRetryCountRef.current += 1;
        retryTimer = window.setTimeout(() => {
          if (!cancelled) setSyncedPreferencesRetryNonce((nonce) => nonce + 1);
        }, retryDelay);
      });
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (!syncedPreferencesHydratedRef.current) syncedPreferencesLoadStartedRef.current = false;
    };
  }, [applySyncedPreferences, customReasonTagsReady, movingAverageSettingsReady, patternPresetsReady, preferencesGateway, reasonTagsReady, settingsGateway, settingsReady, syncedPreferencesRetryNonce]);

  useEffect(() => {
    if (!syncedPreferencesReady || !syncedPreferencesHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      const saveRevision = patternPresetSaveRevisionRef.current;
      const trackingPatternSave = patternPresetsDirtyRef.current;
      const pendingReasonTags = pendingReasonTagsRef.current;
      const allowPatternPresetRestore = trackingPatternSave && patternPresetRestoreRequestedRef.current;
      const preferences = buildSyncedPreferences(
        appSettingsRef.current,
        undefined,
        { allowPatternPresetRestore },
      );
      void preferencesGateway.save(preferences)
        .then(() => {
          if (pendingReasonTagsRef.current === pendingReasonTags) {
            pendingReasonTagsRef.current = null;
            pendingReasonTagChangesRef.current = null;
            setReasonTagSaveError(false);
          }
          if (trackingPatternSave && patternPresetSaveRevisionRef.current === saveRevision) {
            patternPresetsDirtyRef.current = false;
            settingsGateway.saveHiddenPatternPresetIds(hiddenBuiltInPatternPresetIds(preferences.patternPresets), {
              allowRestore: allowPatternPresetRestore,
            });
            if (allowPatternPresetRestore) patternPresetRestoreRequestedRef.current = false;
          }
          settingsGateway.removeLegacyCustomPatternPresets();
          settingsGateway.removeLegacyReasonTagPreferences();
        })
        .catch(() => {
          if (pendingReasonTags && pendingReasonTagsRef.current === pendingReasonTags) setReasonTagSaveError(true);
        });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [
    appSettings,
    buildSyncedPreferences,
    preferencesGateway,
    settingsGateway,
    syncedPreferencesReady,
    reasonTagSaveRetryNonce,
  ]);

  useEffect(() => {
    if (!syncedPreferencesReady) return;
    let refreshing = false;
    const refresh = () => {
      if (refreshing || document.visibilityState === "hidden") return;
      refreshing = true;
      void preferencesGateway.load()
        .then((preferences) => {
          if (preferences) applySyncedPreferences(preferences);
        })
        .catch(() => undefined)
        .finally(() => { refreshing = false; });
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [applySyncedPreferences, preferencesGateway, syncedPreferencesReady]);

  useEffect(() => {
    let cancelled = false;
    let retryTimer: number | null = null;
    liveStateHydratedRef.current = false;
    void liveGateway.loadState()
      .then((payload) => {
        if (!Array.isArray(payload.portfolios) || !Array.isArray(payload.watchlist)) {
          throw new Error("实时模拟数据响应不完整");
        }
        if (cancelled) return;
        const accounts = sanitizeLiveAccounts(payload.accounts);
        const portfolios = sanitizeLivePortfolios(payload.portfolios);
        const watchlist = sanitizeLiveWatchlist(payload.watchlist);
        liveAccountsRef.current = accounts;
        livePortfoliosRef.current = portfolios;
        liveWatchlistRef.current = watchlist;
        liveStatePersistedRef.current = { accounts, portfolios, watchlist };
        setLiveAccounts(accounts);
        setLivePortfolios(portfolios);
        setLiveWatchlist(watchlist);
        liveStateRetryCountRef.current = 0;
        liveStateHydratedRef.current = true;
        setLiveStateLoadError(false);
        setLiveStateReady(true);
      })
      .catch(() => {
        if (cancelled) return;
        setLiveStateLoadError(true);
        setLiveStateReady(false);
        const retryDelay = Math.min(
          30_000,
          1_000 * (2 ** Math.min(liveStateRetryCountRef.current, 5)),
        );
        liveStateRetryCountRef.current += 1;
        retryTimer = window.setTimeout(() => {
          if (!cancelled) setLiveStateLoadNonce((nonce) => nonce + 1);
        }, retryDelay);
      });
    return () => {
      cancelled = true;
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [liveGateway, liveStateLoadNonce]);

  useEffect(() => {
    if (!liveStateReady || !liveStateHydratedRef.current) return;
    const previous = liveStatePersistedRef.current;
    const currentPortfolios = livePortfolios.map((record) => ({ ...record }));
    const currentWatchlist = liveWatchlist.map((record) => ({ ...record }));
    const currentAccounts = liveAccounts.map((account) => ({
      ...account,
      portfolioInstrumentIds: currentPortfolios
        .filter((portfolio) => portfolio.accountId === account.id)
        .map((portfolio) => portfolio.instrumentId),
    }));
    const previousAccountMap = new Map(previous.accounts.map((record) => [record.id, record]));
    const previousPortfolioMap = new Map(previous.portfolios.map((record, index) => [record.instrumentId, { record, index }]));
    const previousWatchMap = new Map(previous.watchlist.map((record, index) => [record.instrumentId, { record, index }]));
    const currentPortfolioIds = new Set(currentPortfolios.map((record) => record.instrumentId));
    const currentWatchIds = new Set(currentWatchlist.map((record) => record.instrumentId));
    const accountUpserts = currentAccounts.flatMap((account) => {
      const previousAccount = previousAccountMap.get(account.id);
      return previousAccount && JSON.stringify(previousAccount) === JSON.stringify(account) ? [] : [account];
    });
    const portfolioUpserts = currentPortfolios.flatMap((record, index) => {
      const previousRecord = previousPortfolioMap.get(record.instrumentId);
      if (previousRecord
        && previousRecord.index === index
        && JSON.stringify(previousRecord.record) === JSON.stringify(record)) return [];
      return [{ ...serializeLivePortfolio(record), sortOrder: index }];
    });
    const watchlistUpserts = currentWatchlist.flatMap((record, index) => {
      const previousRecord = previousWatchMap.get(record.instrumentId);
      if (previousRecord
        && previousRecord.index === index
        && JSON.stringify(previousRecord.record) === JSON.stringify(record)) return [];
      return [{ ...record, sortOrder: index }];
    });
    const portfolioDeletes = previous.portfolios
      .filter((record) => !currentPortfolioIds.has(record.instrumentId))
      .map((record) => ({ instrumentId: record.instrumentId, updatedAt: record.updatedAt }));
    const watchlistDeletes = previous.watchlist
      .filter((record) => !currentWatchIds.has(record.instrumentId))
      .map((record) => ({ instrumentId: record.instrumentId, updatedAt: record.updatedAt }));
    if (!accountUpserts.length && !portfolioUpserts.length && !watchlistUpserts.length && !portfolioDeletes.length && !watchlistDeletes.length) return;

    let cancelled = false;
    let retryTimer: number | null = null;
    const timer = window.setTimeout(() => {
      if (liveAccountCommandRunningRef.current) return;
      const save = liveGateway.saveState({ accountUpserts, portfolioUpserts, portfolioDeletes, watchlistUpserts, watchlistDeletes });
      liveStateSavePromiseRef.current = save;
      void save
        .then((result) => {
          if (cancelled) return;
          if ((result.accountSkipped ?? 0) > 0 || (result.portfolioSkipped ?? 0) > 0 || (result.watchSkipped ?? 0) > 0) {
            liveStateHydratedRef.current = false;
            setLiveStateReady(false);
            setLiveStateLoadNonce((nonce) => nonce + 1);
            return;
          }
          liveAccountsRef.current = currentAccounts;
          if (JSON.stringify(liveAccounts) !== JSON.stringify(currentAccounts)) setLiveAccounts(currentAccounts);
          liveStatePersistedRef.current = {
            accounts: currentAccounts,
            portfolios: currentPortfolios,
            watchlist: currentWatchlist,
          };
        })
        .catch(() => {
          if (cancelled) return;
          const retryDelay = Math.min(
            30_000,
            1_000 * (2 ** Math.min(liveStateRetryCountRef.current, 5)),
          );
          liveStateRetryCountRef.current += 1;
          retryTimer = window.setTimeout(() => {
            if (!cancelled) setLiveStateSaveRetryNonce((nonce) => nonce + 1);
          }, retryDelay);
        })
        .finally(() => {
          if (liveStateSavePromiseRef.current === save) liveStateSavePromiseRef.current = null;
        });
    }, 350);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
    };
  }, [liveAccounts, liveGateway, livePortfolios, liveStateReady, liveStateSaveRetryNonce, liveWatchlist]);

  useEffect(() => () => marketLoadRef.current.controller?.abort(), []);

  useEffect(() => {
    if (!liveMode || instrument.market.toUpperCase() !== "CN" || !/^\d{6}\.(SH|SZ|BJ)$/.test(instrument.id)) return;
    const controller = new AbortController();
    void marketDataGateway.loadCorporateActions<{
      corporateActions?: { enabled?: boolean } | null;
      events?: CorporateActionEvent[];
    }>(instrument.id, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      setCorporateActionsForInstrumentId(instrument.id);
      setSelectedCorporateActionId("");
      if (data.corporateActions?.enabled !== true) {
        setCorporateActions([]);
        return;
      }
      setCorporateActions(Array.isArray(data.events) ? data.events : []);
    }).catch(() => {
      if (!controller.signal.aborted) {
        setCorporateActionsForInstrumentId(instrument.id);
        setCorporateActions([]);
      }
    });
    return () => controller.abort();
  }, [instrument.id, instrument.market, liveMode, marketDataGateway]);

  useEffect(() => {
    if (!reviewedSession) return;

    const snapshotId = reviewedSession.state.dataSnapshotId ?? reviewedSession.session.dataSnapshotId;
    if (!snapshotId) return;

    const controller = new AbortController();
    const requestKey = `${reviewedSession.session.id}:${snapshotId}`;
    const task = reviewedSession.state.trainingTask;
    const hasTaskRange = Boolean(
      task
      && Number.isFinite(task.startTimestamp)
      && Number.isFinite(task.endTimestamp),
    );
    const options = hasTaskRange
      ? {
          startTimestamp: task!.startTimestamp,
          endTimestamp: task!.endTimestamp,
          lookbackBars: normalizeReplayHistoryBars(task!.historyBars),
        }
      : reviewedSession.state.cursorTimestamp != null
        ? {
            startTimestamp: reviewedSession.state.cursorTimestamp,
            endTimestamp: reviewedSession.state.cursorTimestamp,
            lookbackBars: 240,
          }
        : {};
    const actionRequest = /^\d{6}\.(SH|SZ|BJ)$/.test(reviewedSession.session.instrumentId)
      ? marketDataGateway.loadCorporateActions<{ corporateActions?: { enabled?: boolean }; events?: CorporateActionEvent[]; error?: string }>(reviewedSession.session.instrumentId, controller.signal)
        .then(result => ({ events: result.corporateActions?.enabled ? result.events ?? [] : [], error: result.error ?? (result.corporateActions?.enabled ? "" : "权息信息尚未建立；可在数据管理中建立后重新打开复盘。") }))
        .catch(() => ({ events: [] as CorporateActionEvent[], error: "权息信息暂时无法读取；请检查数据服务后重新打开复盘。" }))
      : Promise.resolve({ events: [] as CorporateActionEvent[], error: "" });
    void reviewGateway.loadSnapshot<{
      instrument: Instrument;
      candles: KLineData[];
      snapshot?: SnapshotMeta;
      window?: { startIndex: number };
    }>(snapshotId, options, controller.signal)
      .then(async (data) => {
        const actions = await actionRequest;
        if (controller.signal.aborted) return;
        setReviewChartLoadState({
          requestKey,
          snapshot: {
            sessionId: reviewedSession.session.id,
            snapshotId,
            instrument: data.instrument,
            candles: data.candles,
            dataIndexOffset: data.window?.startIndex ?? 0,
            adjustmentType: data.snapshot?.adjustmentType,
          },
          error: "",
          corporateActions: actions.events,
          corporateActionsError: actions.error,
        });
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        setReviewChartLoadState({
          requestKey,
          snapshot: null,
          error: error instanceof Error ? error.message : "训练行情预览加载失败",
        });
      });

    return () => controller.abort();
  }, [marketDataGateway, reviewGateway, reviewedSession]);

  const appendEvent = useCallback((
    type: string,
    payload: Record<string, unknown> = {},
    barTimestamp = currentBar?.timestamp,
  ) => {
    const sequence = eventSequenceRef.current + 1;
    eventSequenceRef.current = sequence;
    const event = createTrainingEvent(sequence, type, barTimestamp, payload);
    setEvents((items) => [...items, event]);
    if (!nonMutatingTrainingEventTypes.has(type)) setSaveState("有未保存更改");
    return event;
  }, [currentBar?.timestamp]);

  const queueRestore = useCallback((request: RestoreRequest) => {
    preemptStartupRandom();
    liveRequestRef.current = null;
    liveRequestTimeframeRef.current = null;
    setLiveMode(false);
    setLiveContext(null);
    setLiveEntryFromCoverage(false);
    livePersistSignatureRef.current = "";
    setPositions([]);
    setPendingOrders([]);
    setExecutions([]);
    setOrderRejections([]);
    setOrderType(appSettingsRef.current.orderType);
    setOrderTriggerPrice("");
    setOrderStopLoss("");
    setOrderTakeProfit("");
    setDrawings([]);
    setDrawingUndoStack([]);
    setDrawingRedoStack([]);
    setClearNonce(Date.now());
    const trainingDefaults = trainingAccountRuntimeDefaults(appSettingsRef.current, undefined, request.instrumentId);
    setTradingMode(trainingDefaults.tradingMode);
    setInitialCapital(trainingDefaults.initialCapital);
    setCashBalance(trainingDefaults.initialCapital);
    setExecutionProfile(appSettingsRef.current.executionProfile);
    setPositionSizeMode(appSettingsRef.current.positionSizeMode);
    setRiskPercent(appSettingsRef.current.riskPercent);
    setProtectionPriceSelection(null);
    setTrashPreview(Boolean(request.preview));
    eventSequenceRef.current = 0;
    setEvents([]);
    restoreRequestRef.current = request;
    newTaskRequestRef.current = null;
    setInstrumentId(request.instrumentId);
    setTimeframe(request.timeframe);
    setView("replay");
    setLoadNonce((value) => value + 1);
  }, [preemptStartupRandom]);

  const loadBars = useCallback(async () => {
    if (!startupReady) return;
    trainingSaveRequestRef.current += 1;
    trainingAutosavePendingSinceRef.current = null;
    if (trainingSaveRetryTimerRef.current !== null) {
      window.clearTimeout(trainingSaveRetryTimerRef.current);
      trainingSaveRetryTimerRef.current = null;
    }
    if (trainingAutosaveTimerRef.current !== null) {
      window.clearTimeout(trainingAutosaveTimerRef.current);
      trainingAutosaveTimerRef.current = null;
    }
    trainingAutosaveGateRef.current = resetTrainingAutosaveGate();
    marketLoadRef.current.controller?.abort();
    timeframeViewLoadRef.current.controller?.abort();
    timeframeViewLoadRef.current = {
      id: timeframeViewLoadRef.current.id + 1,
      controller: null,
    };
    setChartViewLoading(false);
    const requestId = marketLoadRef.current.id + 1;
    const controller = new AbortController();
    marketLoadRef.current = { id: requestId, controller };
    const restoreRequest = restoreRequestRef.current;
    restoreRequestRef.current = null;
    const newTaskRequest = newTaskRequestRef.current;
    newTaskRequestRef.current = null;
    const liveRequest = liveRequestRef.current;
    liveRequestRef.current = null;
    setObservationLoad(Boolean(liveRequest));
    // Keep the restore/new-task precedence explicit so a newer random round
    // still invalidates an older load, while live observation can override it.
    let requestInstrumentId = restoreRequest?.instrumentId
      ?? newTaskRequest?.instrumentId
      ?? instrumentId;
    if (liveRequest) requestInstrumentId = liveRequest.instrumentId;
    const requestTimeframe = liveRequest
      ? liveRequestTimeframeRef.current ?? "1d"
      : restoreRequest?.timeframe ?? newTaskRequest?.timeframe ?? timeframe;
    setLoading(true);
    setChartLoadError("");
    setTrainingReady(false);
    setPlaying(false);
    setShowRandomComplete(false);
    setDuplicateMarketWarning(null);
    setDecisionTarget(null);
    setEditingDecisionId("");
    setDecisionDraftBeforeBackfill(null);
    saveCompletedTrainingRef.current = false;
    try {
      const requestedSnapshotId = restoreRequest?.state.dataSnapshotId
        ?? newTaskRequest?.snapshotId;
      let data: {
        instrument: Instrument;
        candles: KLineData[];
        snapshot?: SnapshotMeta;
        adjustmentType?: string;
        window?: { startIndex: number; endIndex: number; barCount: number; snapshotBarCount: number; isPartial: boolean };
        selection?: { startCursor: number; endCursor: number; sourceStartIndex: number; sourceEndIndex: number; sourceBarCount: number; truncated?: boolean };
      };
      if (liveRequest) {
        data = await loadObservationPage<typeof data>(requestInstrumentId, requestTimeframe, controller.signal);
        if (!data.instrument || !data.candles.length) throw new Error('没有可查看的 K 线，请在管理行情中准备数据后重试。');
      } else if (requestedSnapshotId) {
        const persistedTask = restoreRequest?.state.trainingTask;
        data = await reviewGateway.loadSnapshot<typeof data>(
          requestedSnapshotId,
          persistedTask?.historyBars != null
            && Number.isFinite(persistedTask.startTimestamp)
            && Number.isFinite(persistedTask.endTimestamp)
            ? {
                startTimestamp: persistedTask.startTimestamp,
                endTimestamp: persistedTask.endTimestamp,
                lookbackBars: normalizeReplayHistoryBars(persistedTask.historyBars),
              }
            : {},
          controller.signal,
        );
      } else {
        // Read the requested date span without substituting a fixed candle count.
        data = await marketDataGateway.createSnapshot<typeof data>({
            instrumentId: requestInstrumentId,
            timeframe: newTaskRequest?.selectionTimeframe ?? requestTimeframe,
            adjustmentType: defaultAdjustmentTypeForInstrument(requestInstrumentId),
            replayWindow: newTaskRequest ? {
              mode: newTaskRequest.draft.mode,
              startMode: newTaskRequest.draft.startMode,
              startDate: newTaskRequest.draft.startDate,
              startBar: newTaskRequest.draft.startBar,
              endDate: newTaskRequest.draft.endDate,
              length: newTaskRequest.draft.length,
              historyBars: appSettingsRef.current.replayHistoryBars,
            } : undefined,
          }, controller.signal);
      }
      if (marketLoadRef.current.id !== requestId) return;
      let initialChartTimeframe = liveRequest ? requestTimeframe : newTaskRequest?.selectionTimeframe ?? requestTimeframe;
      let initialChartBars = data.candles;
      if (restoreRequest && !restoreRequest.preview && restoreRequest.evidenceTimestamp == null && requestedSnapshotId) {
        const savedPeriod = readReplayChartPeriod(restoreRequest.id, data.instrument.id);
        if (savedPeriod && savedPeriod !== requestTimeframe && TIMEFRAME_IDS.includes(savedPeriod as typeof TIMEFRAME_IDS[number])) {
          const restoredView = await marketDataGateway.createSnapshot<{ candles: KLineData[] }>({
            instrumentId: data.instrument.id,
            timeframe: savedPeriod,
            adjustmentType: defaultAdjustmentTypeForInstrument(data.instrument.id, data.instrument.market),
            timeframeView: { sourceSnapshotId: requestedSnapshotId, sourceTimeframe: requestTimeframe },
          }, controller.signal).catch(() => null);
          if (marketLoadRef.current.id !== requestId) return;
          if (restoredView?.candles.length) {
            initialChartTimeframe = savedPeriod;
            initialChartBars = restoredView.candles;
          }
        }
      }
      let preparedTask: TrainingTask | undefined;
      if (newTaskRequest?.draft.randomRun && initialChartTimeframe !== requestTimeframe && !restoreRequest && !liveRequest) {
        if (!data.snapshot) throw new Error('训练快照未能读取，请重新载入。');
        const selectedTask = resolveTrainingTask({
          ...newTaskRequest.draft,
          ...(data.selection ? { startMode: "bar" as const, startBar: data.selection.startCursor + 1 } : {}),
          historyBars: appSettingsRef.current.replayHistoryBars,
        }, data.candles, data.instrument.timezone, createUuid());
        const finerData = await marketDataGateway.createSnapshot<typeof data>({
          instrumentId: requestInstrumentId,
          timeframe: requestTimeframe,
          timeframeView: { sourceSnapshotId: data.snapshot.id, sourceTimeframe: initialChartTimeframe },
        }, controller.signal);
        if (marketLoadRef.current.id !== requestId) return;
        preparedTask = rebaseReplayTaskToFinerBars(selectedTask, finerData.candles,
          initialChartTimeframe, data.instrument.timezone,
          data.instrument.market.toUpperCase() === "FX" || /\.FX$/i.test(requestInstrumentId));
        data = { ...finerData, instrument: data.instrument };
      }
      const stockNeedsActions = data.instrument.market === "CN" && /^\d{6}\.(SH|SZ|BJ)$/.test(data.instrument.id);
      const loadedActions = stockNeedsActions
        ? await marketDataGateway.loadCorporateActions<{ corporateActions?: { enabled?: boolean }; events?: CorporateActionEvent[]; error?: string }>(data.instrument.id, controller.signal)
          .catch(() => ({ corporateActions: undefined, events: [], error: "权息信息暂时无法读取；请检查数据服务后重新载入训练。" }))
        : null;
      if (marketLoadRef.current.id !== requestId) return;
      setCorporateActionsForInstrumentId(data.instrument.id);
      setCorporateActions(loadedActions?.corporateActions?.enabled ? loadedActions.events ?? [] : []);
      setCorporateActionsError(stockNeedsActions ? loadedActions?.error ?? (loadedActions?.corporateActions?.enabled ? "" : "权息信息尚未建立；请在数据管理中建立后重新载入训练。") : "");
      const adjustmentType = data.snapshot?.adjustmentType ?? data.adjustmentType ?? '';
      setTrainingPriceBasis(adjustmentType === "none" ? "raw" : ["qfq", "hfq", "all"].includes(adjustmentType) ? "adjusted" : "unknown");
      const loadedDataIndexOffset = data.window?.startIndex ?? 0;
      setInstrument(data.instrument);
      setBars(data.candles);
      setChartTimeframe(initialChartTimeframe);
      setChartBars(initialChartBars);
      if (liveRequest) setObservationFetchedAt(Date.now());
      setChartViewError("");
      setSnapshotDataIndexOffset(loadedDataIndexOffset);
      setDataSnapshotId(data.snapshot?.id ?? '');
      setSnapshotHash(data.snapshot?.contentHash ?? '');
      const restoredMarketRules = restoreRequest?.state.marketRules;
      const loadedLivePortfolio = liveRequest ? livePortfoliosRef.current.find(item => item.instrumentId === liveRequest.instrumentId) : undefined;
      const loadedLiveAccount = liveRequest ? liveAccountsRef.current.find(item => loadedLivePortfolio?.accountId
        ? item.id === loadedLivePortfolio.accountId : item.market === liveRequest.market && item.status !== "archived") : undefined;
      const loadedFxConfig = loadedLiveAccount?.fxAccountConfig ?? appSettingsRef.current.fxAccountConfig;
      const loadedMarketRules = restoredMarketRules?.id === "generic-cash"
        && (
          data.instrument.market === "FX"
          || data.instrument.market === "GOLD"
          || data.instrument.id.endsWith(".FX")
          || data.instrument.id.endsWith(".GOLD")
        )
        ? resolveMarketRules(data.instrument.market, data.instrument.id, loadedFxConfig)
        : restoredMarketRules ?? resolveMarketRules(
          data.instrument.market,
          data.instrument.id,
          loadedFxConfig,
        );
      setMarketRules(loadedMarketRules);
      setRuleNotice("");
      if (liveRequest) {
        setTrashPreview(false);
        const savedPortfolio = livePortfoliosRef.current.find((portfolio) => portfolio.instrumentId === liveRequest.instrumentId);
        const liveCursor = data.candles.length - 1;
        setLiveMode(true);
        setLiveContext({ ...liveRequest, timestamp: data.candles[liveCursor]?.timestamp ?? liveRequest.timestamp, close: data.candles[liveCursor]?.close ?? liveRequest.close });
        setCursor(Math.max(0, liveCursor));
        setTrainingTask(null);
        setPositions(savedPortfolio?.positions ?? []);
        setPendingOrders(savedPortfolio?.pendingOrders ?? []);
        setExecutions(savedPortfolio?.executions ?? []);
        setOrderRejections(savedPortfolio?.orderRejections ?? []);
        setDecision(savedPortfolio?.decision
          ? { ...defaultDecision, ...savedPortfolio.decision, reasons: [...savedPortfolio.decision.reasons] }
          : defaultDecision);
        setDecisionSubmissions(savedPortfolio?.decisionSubmissions?.map((submission) => ({
          ...submission,
          decision: { ...submission.decision, reasons: [...submission.decision.reasons] },
        })) ?? []);
        setSelectedDecisionId("");
        setDecisionTarget(null);
        setEditingDecisionId("");
        setFixedOrderQuantity({});
        setOrderType(appSettingsRef.current.orderType);
        setOrderTriggerPrice("");
        setOrderStopLoss("");
        setOrderTakeProfit("");
        const liveDefaults = liveAccountRuntimeDefaultsForMarket(appSettingsRef.current, data.instrument.market);
        const liveAccount = savedPortfolio?.accountId
          ? liveAccountsRef.current.find((account) => account.id === savedPortfolio.accountId)
          : liveAccountsRef.current.find((account) => account.market === data.instrument.market && account.status !== "archived");
        const effectiveLiveMode = liveAccount?.tradingMode
          ?? savedPortfolio?.tradingMode
          ?? liveDefaults.tradingMode;
        const effectiveLiveCapital = liveAccount
          ? (effectiveLiveMode === "capital" ? liveAccount.initialCapital : liveAccount.riskCapital)
          : savedPortfolio?.initialCapital ?? liveDefaults.initialCapital;
        setTradingMode(effectiveLiveMode);
        setInitialCapital(effectiveLiveCapital);
        setCashBalance(liveAccount?.cashBalance ?? savedPortfolio?.cashBalance ?? savedPortfolio?.initialCapital ?? liveDefaults.initialCapital);
        setExecutionProfile(liveAccount?.executionProfile
          ? normalizeExecutionCostProfile(liveAccount.executionProfile)
          : appSettingsRef.current.executionProfile);
        setPositionSizeMode("fixed");
        setRiskPercent(appSettingsRef.current.riskPercent);
        setProtectionPriceSelection(null);
        setDrawings([]);
        setDrawingUndoStack([]);
        setDrawingRedoStack([]);
        setClearNonce(Date.now());
        setSessionId(createUuid());
        setRandomSeed(createUuid());
        eventSequenceRef.current = 0;
        setEvents([]);
        setSaveState("Live observation · not saved as training");
      } else if (restoreRequest) {
        if (!data.snapshot) throw new Error('训练快照未能读取，请重新载入。');
        const isTrashPreview = Boolean(restoreRequest.preview);
        const previewSaveLabel = restoreRequest.previewKind === "duplicate"
          ? "重复训练预览 · 未恢复"
          : "回收站查看 · 未恢复";
        setTrashPreview(isTrashPreview);
        setLiveMode(false);
        setLiveContext(null);
        const evidenceCursor = restoreRequest.evidenceTimestamp == null
          ? -1
          : data.candles.findIndex((bar) => bar.timestamp === restoreRequest.evidenceTimestamp);
        const timestampCursor = restoreRequest.evidenceTimestamp != null
          ? evidenceCursor
          : restoreRequest.state.cursorTimestamp == null
            ? -1
            : data.candles.findIndex((bar) => bar.timestamp === restoreRequest.state.cursorTimestamp);
        const evidenceMissing = restoreRequest.evidenceTimestamp != null && evidenceCursor < 0;
        const previousDataIndexOffset = restoreRequest.state.dataIndexOffset ?? 0;
        const restoredCursor = timestampCursor >= 0
          ? timestampCursor
          : restoreRequest.state.cursor + previousDataIndexOffset - loadedDataIndexOffset;
        const safeRestoredCursor = Math.max(0, Math.min(data.candles.length - 1, restoredCursor));
        setCursor(safeRestoredCursor);
        setPositions(restoreRequest.state.positions);
        setPendingOrders(restoreRequest.state.pendingOrders);
        setExecutions(restoreRequest.state.executions);
        setOrderRejections(restoreRequest.state.orderRejections);
        setDecision(restoreRequest.state.decision);
        setDecisionSubmissions(restoreRequest.state.decisionSubmissions.map((submission) => {
          const timestampIndex = data.candles.findIndex((bar) => bar.timestamp === submission.barTimestamp);
          const rebasedCursor = timestampIndex >= 0
            ? timestampIndex
            : submission.cursor + previousDataIndexOffset - loadedDataIndexOffset;
          return {
            ...submission,
            cursor: Math.max(0, Math.min(data.candles.length - 1, rebasedCursor)),
            recordedAtCursor: submission.recordedAtCursor == null
              ? undefined
              : Math.max(0, submission.recordedAtCursor + previousDataIndexOffset - loadedDataIndexOffset),
          };
        }));
        setSelectedDecisionId("");
        setDecisionTarget(null);
        setEditingDecisionId("");
        setFixedOrderQuantity({ quantity: restoreRequest.state.orderQty });
        setOrderType(restoreRequest.state.orderType ?? appSettingsRef.current.orderType);
        setOpeningGapMode(appSettingsRef.current.openingGapMode);
        setOpeningGapUnit(appSettingsRef.current.openingGapUnit);
        setOpeningGapThreshold(appSettingsRef.current.openingGapThreshold);
        setOpeningGapThresholdInput(appSettingsRef.current.openingGapThreshold.toFixed(OPENING_GAP_THRESHOLD_DECIMALS));
        setOrderTriggerPrice("");
        setOrderStopLoss(restoreRequest.state.orderStopLoss ?? "");
        setOrderTakeProfit(restoreRequest.state.orderTakeProfit ?? "");
        setPositionSizeMode(restoreRequest.state.positionSizeMode);
        setRiskPercent(restoreRequest.state.riskPercent);
        setTradingMode(tradingModeForInstrument(
          restoreRequest.state.tradingMode,
          data.instrument.market,
          data.instrument.id,
        ));
        setInitialCapital(restoreRequest.state.initialCapital);
        setCashBalance(restoreRequest.state.cashBalance);
        setExecutionProfile(restoreRequest.state.executionProfile);
        setProtectionPriceSelection(null);
        setDrawings(restoreRequest.state.drawings);
        setDrawingUndoStack([]);
        setDrawingRedoStack([]);
        setDrawingsRestoreNonce(Date.now());
        setSessionId(restoreRequest.id);
        setRandomSeed(restoreRequest.state.randomSeed);
        const restoredTask = restoreRequest.state.trainingTask
          ? rebaseTrainingTaskToBars(restoreRequest.state.trainingTask, data.candles)
          : createLegacyTrainingTask(data.candles, safeRestoredCursor);
        setTrainingTask(isTrashPreview ? restoredTask : finishTask(restoredTask, safeRestoredCursor));
        const lastSequence = restoreRequest.state.events.reduce((maximum, event) => Math.max(maximum, event.sequence), 0);
        eventSequenceRef.current = lastSequence + 1;
        setEvents(isTrashPreview
          ? restoreRequest.state.events
          : [
            ...restoreRequest.state.events,
            createTrainingEvent(lastSequence + 1, "session_restored", data.candles[safeRestoredCursor]?.timestamp, {
              snapshotId: data.snapshot.id,
              snapshotHash: data.snapshot.contentHash,
              marketRuleId: loadedMarketRules.id,
              marketRuleVersion: loadedMarketRules.version,
            }),
          ]);
        setSaveState(isTrashPreview
          ? previewSaveLabel
          : evidenceMissing
            ? "证据 K 线不在原始快照中，已保留训练当前位置"
            : restoreRequest.evidenceTimestamp != null ? "已跳到证据 K 线" : "已恢复保存点");
      } else {
        if (!data.snapshot) throw new Error('训练快照未能读取，请重新载入。');
        setTrashPreview(false);
        setLiveMode(false);
        setLiveContext(null);
        setLiveEntryFromCoverage(false);
        const nextSessionId = createUuid();
        const nextSeed = createUuid();
        const boundedDraft = newTaskRequest?.draft && data.selection && newTaskRequest.draft.mode !== "range"
          ? {
              ...newTaskRequest.draft,
              startMode: "bar" as const,
              startBar: data.selection.startCursor + 1,
            }
          : newTaskRequest?.draft;
        const nextTask = preparedTask ?? resolveTrainingTask(
          {
            ...(boundedDraft ?? defaultTrainingTaskDraft),
            historyBars: appSettingsRef.current.replayHistoryBars,
          },
          data.candles,
          data.instrument.timezone,
          nextSeed,
        );
        setCursor(nextTask.startCursor);
        setTrainingTask(nextTask);
        if (nextTask.randomRun) {
          const currentWindowTimestamps = data.candles
            .slice(nextTask.startCursor, nextTask.endCursor + 1)
            .map((bar) => bar.timestamp);
          void reviewGateway.loadSessions<TrainingSession>(true, controller.signal, {
            instrumentId: requestInstrumentId, timeframe: requestTimeframe,
          })
            .then((sessions) => {
              const candidates = sessions.flatMap((savedSession) => {
                if (savedSession.id === nextSessionId
                  || savedSession.instrumentId !== requestInstrumentId
                  || savedSession.timeframe !== requestTimeframe) return [];
                try {
                  const savedState = parseTrainingState(JSON.parse(savedSession.stateJson));
                  const savedTask = savedState?.trainingTask;
                  if (!savedState || !savedTask) return [];
                  return [{
                    value: { session: savedSession, state: savedState },
                    startTimestamp: savedTask.startTimestamp,
                    endTimestamp: savedTask.endTimestamp,
                  }];
                } catch {
                  return [];
                }
              });
              return findStrongestTrainingWindowOverlap(currentWindowTimestamps, candidates);
            })
            .then((match) => {
              if (marketLoadRef.current.id !== requestId) return;
              setDuplicateMarketWarning(match ? { ...match.value, ...match } : null);
            })
            .catch(() => undefined);
        }
        saveCompletedTrainingRef.current = nextTask.status === "completed";
        setPositions([]);
        setPendingOrders([]);
        setExecutions([]);
        setOrderRejections([]);
        setOrderType(appSettingsRef.current.orderType);
        setOrderTriggerPrice("");
        setOrderStopLoss("");
        setOrderTakeProfit("");
        setDecision(defaultDecision);
        setDecisionSubmissions([]);
        setSelectedDecisionId("");
        setDecisionTarget(null);
        setEditingDecisionId("");
        setFixedOrderQuantity({});
        setPositionSizeMode(appSettingsRef.current.positionSizeMode);
        setRiskPercent(appSettingsRef.current.riskPercent);
        const nextTradingDefaults = trainingAccountRuntimeDefaults(
          appSettingsRef.current,
          data.instrument.market,
          data.instrument.id,
        );
        setTradingMode(nextTradingDefaults.tradingMode);
        setInitialCapital(nextTradingDefaults.initialCapital);
        setCashBalance(nextTradingDefaults.initialCapital);
        setExecutionProfile(appSettingsRef.current.executionProfile);
        setProtectionPriceSelection(null);
        setSpeed(appSettingsRef.current.defaultSpeed);
        setDrawings([]);
        setDrawingUndoStack([]);
        setDrawingRedoStack([]);
        setClearNonce(Date.now());
        setSessionId(nextSessionId);
        setRandomSeed(nextSeed);
        eventSequenceRef.current = 1;
        setEvents([createTrainingEvent(1, "session_created", data.candles[nextTask.startCursor]?.timestamp, {
          instrumentId: requestInstrumentId,
          timeframe: requestTimeframe,
          snapshotId: data.snapshot.id,
          snapshotHash: data.snapshot.contentHash,
          randomSeed: nextSeed,
          startCursor: nextTask.startCursor,
          endCursor: nextTask.endCursor,
          trainingMode: nextTask.mode,
          patternFilter: nextTask.patternFilter,
          hiddenFields: {
            instrument: nextTask.hideInstrument,
            date: nextTask.hideDate,
            price: nextTask.hidePrice,
          },
          sourceSessionId: nextTask.sourceSessionId,
          marketRuleId: loadedMarketRules.id,
          marketRuleVersion: loadedMarketRules.version,
          tradingMode: nextTradingDefaults.tradingMode,
          initialCapital: nextTradingDefaults.initialCapital,
        })]);
        setSaveState("新训练 · 尚未保存");
      }
      setOrderPanelTab("positions");
      setTrainingReady(true);
    } catch (error) {
      if (marketLoadRef.current.id !== requestId || controller.signal.aborted) return;
      if (liveRequest) {
        liveRequestRef.current = liveRequest;
      }
      const message = error instanceof Error ? error.message : "行情加载失败";
      setChartLoadError(message);
      setImportStatus(message);
      setTrainingReady(false);
    } finally {
      if (marketLoadRef.current.id === requestId) {
        marketLoadRef.current.controller = null;
        setLoading(false);
      }
    }
  }, [instrumentId, marketDataGateway, parseTrainingState, reviewGateway, startupReady, timeframe]);

  useEffect(() => {
    const timer = window.setTimeout(loadBars, 0);
    return () => window.clearTimeout(timer);
  }, [loadBars, loadNonce]);

  useEffect(() => () => {
    timeframeViewLoadRef.current.controller?.abort();
  }, []);

  const loadTimeframeView = useCallback(async (nextTimeframe: string) => {
    if (nextTimeframe === chartTimeframe) return;
    setPlaying(false);
    timeframeViewLoadRef.current.controller?.abort();
    if (liveMode) {
      const requestId = timeframeViewLoadRef.current.id + 1;
      const controller = new AbortController();
      timeframeViewLoadRef.current = { id: requestId, controller };
      setChartViewLoading(true);
      setChartViewError('');
      try {
        const page = await loadObservationPage<{ candles: KLineData[] }>(instrumentId, nextTimeframe, controller.signal);
        if (controller.signal.aborted || timeframeViewLoadRef.current.id !== requestId) return;
        if (!page.candles.length) throw new Error('这个周期没有 K 线，请选择其他周期或准备行情数据。');
        setChartBars(page.candles);
        setObservationFetchedAt(Date.now());
        setChartTimeframe(nextTimeframe);
      } catch (error) {
        if (!controller.signal.aborted) setChartViewError(error instanceof Error ? error.message : '行情未能读取，请重新选择周期重试。');
      } finally {
        if (timeframeViewLoadRef.current.id === requestId) { timeframeViewLoadRef.current.controller = null; setChartViewLoading(false); }
      }
      return;
    }
    if (nextTimeframe === timeframe) {
      timeframeViewLoadRef.current = {
        id: timeframeViewLoadRef.current.id + 1,
        controller: null,
      };
      setChartTimeframe(timeframe);
      if (sessionId && !trashPreview) saveReplayChartPeriod(sessionId, instrument.id, timeframe);
      setChartBars(bars);
      setChartViewError("");
      setChartViewLoading(false);
      return;
    }
    if (!dataSnapshotId) {
      setChartViewError("当前训练数据尚未就绪，请重新载入后切换周期。");
      return;
    }

    setProtectionPriceSelection(null);
    setDrawingRequest(null);
    setDrawingGroupOpen("");
    setDrawingTextTool(null);
    setDrawingObjectsOpen(false);
    setSelectedDrawingId("");
    const requestId = timeframeViewLoadRef.current.id + 1;
    const controller = new AbortController();
    timeframeViewLoadRef.current = { id: requestId, controller };
    setChartViewLoading(true);
    setChartViewError("");
    try {
      const data = await marketDataGateway.createSnapshot<{
        candles: KLineData[];
        snapshot: SnapshotMeta;
      }>({
        instrumentId,
        timeframe: nextTimeframe,
        adjustmentType: defaultAdjustmentTypeForInstrument(instrumentId, instrument.market),
        timeframeView: {
          sourceSnapshotId: dataSnapshotId,
          sourceTimeframe: timeframe,
        },
      }, controller.signal);
      if (timeframeViewLoadRef.current.id !== requestId) return;
      setChartBars(data.candles);
      setChartTimeframe(nextTimeframe);
      if (sessionId && !trashPreview) saveReplayChartPeriod(sessionId, instrument.id, nextTimeframe);
      setChartViewError("");
    } catch (error) {
      if (controller.signal.aborted || timeframeViewLoadRef.current.id !== requestId) return;
      setChartViewError(error instanceof Error ? error.message : "图表周期加载失败，请重新选择周期重试");
    } finally {
      if (timeframeViewLoadRef.current.id === requestId) {
        timeframeViewLoadRef.current.controller = null;
        setChartViewLoading(false);
      }
    }
  }, [
    bars,
    chartTimeframe,
    liveMode,
    dataSnapshotId,
    instrument.id,
    instrument.market,
    instrumentId,
    marketDataGateway,
    sessionId,
    timeframe,
    trashPreview,
  ]);

  // Cursor-only replay and untouched random rounds do not trigger history saves.
  useEffect(() => {
    if (!trainingReady || loading || liveMode || trashPreview || !sessionId || !randomSeed || instrument.id !== instrumentId) return;
    const capture = () => {
      try {
        settingsGateway.saveLastDraft({ id: sessionId, instrumentId, timeframe, state: trainingState, baseVersion: reviewGateway.savedVersion(sessionId), updatedAt: new Date().toISOString() });
      } catch {
        // Large sessions use the existing chunked save. Keep the selected id if storage is tight.
        try { settingsGateway.saveLastDraft({ id: sessionId }); } catch { /* Browser storage disabled. */ }
      }
    };
    window.addEventListener("pagehide", capture);
    return () => window.removeEventListener("pagehide", capture);
  }, [trainingReady, loading, liveMode, trashPreview, sessionId, randomSeed, instrument.id, instrumentId, timeframe, trainingState, settingsGateway, reviewGateway]);

  const persistTrainingState = useCallback(async (
    state: TrainingState,
    successMessage: string,
  ) => {
    const requestId = ++trainingSaveRequestRef.current;
    if (trainingSaveRetryTimerRef.current !== null) {
      window.clearTimeout(trainingSaveRetryTimerRef.current);
      trainingSaveRetryTimerRef.current = null;
    }
    const savedAt = new Date().toISOString();
    const preparation = prepareSessionState(state, bars);
    const checkpoint = saveTrainingCheckpoint({
      id: sessionId,
      instrumentId,
      timeframe,
      state,
      updatedAt: savedAt,
      dataSnapshotId,
    }, preparation);
    // The local list only patches transport fields above; its derived PnL and
    // habit-trade summary must be rebuilt before the next history view.
    sessionSummaryLoadRef.current.controller?.abort();
    sessionSummaryLoadRef.current = {
      id: sessionSummaryLoadRef.current.id + 1,
      controller: null,
    };
    sessionSummariesReadyRef.current = false;
    // The floating training navigator keeps its own session list. Keep that
    // list in sync immediately, otherwise switching away and back can restore
    // the stale state captured when the navigator was opened.
    void preparation.then(({ stateJson }) => {
      if (requestId !== trainingSaveRequestRef.current) return;
      const cachedSessionFields = {
        instrumentId, timeframe, dataSnapshotId: dataSnapshotId || undefined, stateJson, updatedAt: savedAt,
      };
      setTrainingNavigatorSessions((items) => {
        let changed = false;
        const next = items.map((item) => {
          if (item.id !== sessionId) return item;
          changed = true;
          return { ...item, ...cachedSessionFields };
        });
        return changed ? next : items;
      });
      setSessionSummaries((items) => {
        let changed = false;
        const next = items.map((summary) => {
          if (summary.session.id !== sessionId) return summary;
          changed = true;
          return { ...summary, session: { ...summary.session, ...cachedSessionFields } };
        });
        return changed ? next : items;
      });
    }).catch(() => {});
    const [localResult, savedResult] = await Promise.allSettled([
      checkpoint,
      reviewGateway.saveSession({ id: sessionId, instrumentId, timeframe, dataSnapshotId, state }, undefined, preparation),
    ]);
    if (localResult.status === "fulfilled") {
      // Remove the size-limited browser copy only after its replacement commits.
      try { settingsGateway.removeLastDraft(); } catch { /* The checkpoint is already durable. */ }
      if (savedResult.status === "fulfilled") {
        await acknowledgeTrainingCheckpoint(sessionId, savedAt).catch(() => {});
      }
    }
    if (requestId !== trainingSaveRequestRef.current) return false;
    if (localResult.status === "fulfilled" || savedResult.status === "fulfilled") {
      sessionSummariesReadyRef.current = false;
    }
    if (!sessionCleanupRunningRef.current) setReviewHistoryRevision((revision) => revision + 1);
    if (savedResult.status === "fulfilled") {
      setSaveState(successMessage);
      return true;
    }
    const conflict = (savedResult.reason as { retryable?: boolean })?.retryable === false;
    setSaveState(conflict ? "训练已在其他页面更新，请重新打开训练"
      : localResult.status === "fulfilled" ? "已保留浏览器保存点，正在重试保存"
        : "保存未完成，请保持页面打开并重试");
    if (!conflict) trainingSaveRetryTimerRef.current = window.setTimeout(() => {
      trainingSaveRetryTimerRef.current = null;
      if (requestId === trainingSaveRequestRef.current) setTrainingSaveRetryNonce(value => value + 1);
    }, 5_000);
    return false;
  }, [bars, dataSnapshotId, instrumentId, reviewGateway, sessionId, settingsGateway, timeframe]);

  useEffect(() => {
    if (trashPreview || !sessionId || !randomSeed || !trainingReady || !trainingComplete || !saveCompletedTrainingRef.current) return;
    saveCompletedTrainingRef.current = false;
    setSaveState("训练完成 · 正在保存…");
    void persistTrainingState(trainingState, "训练完成 · 已保存").then(saved => {
      if (saved) trainingAutosaveGateRef.current = markTrainingAutosaveSaved(trainingAutosaveGateRef.current, trainingMutationSignature);
    });
  }, [persistTrainingState, randomSeed, sessionId, trainingComplete, trainingMutationSignature, trainingReady, trainingState, trashPreview]);

  useEffect(() => {
    if (trashPreview || liveMode || !sessionId || !randomSeed || !trainingReady) {
      pendingTradeLinkSaveRef.current = "";
      trainingAutosavePendingSinceRef.current = null;
      if (trainingSaveRetryTimerRef.current !== null) {
        window.clearTimeout(trainingSaveRetryTimerRef.current);
        trainingSaveRetryTimerRef.current = null;
      }
      if (trainingAutosaveTimerRef.current !== null) {
        window.clearTimeout(trainingAutosaveTimerRef.current);
        trainingAutosaveTimerRef.current = null;
      }
      trainingAutosaveGateRef.current = resetTrainingAutosaveGate();
      return;
    }
    const observation = observeTrainingAutosave(
      trainingAutosaveGateRef.current,
      trainingMutationSignature,
    );
    trainingAutosaveGateRef.current = observation.gate;
    if (!observation.shouldSave) return;
    if (trainingAutosaveTimerRef.current !== null) window.clearTimeout(trainingAutosaveTimerRef.current);
    const signatureToSave = trainingMutationSignature;
    const stateToSave = trainingState;
    trainingAutosavePendingSinceRef.current ??= Date.now();
    const saveTradeLink = !!lastTradeLinkChangeId && pendingTradeLinkSaveRef.current === lastTradeLinkChangeId;
    const delay = saveTradeLink ? 0 : Math.min(650, Math.max(0, 3_000 - (Date.now() - trainingAutosavePendingSinceRef.current)));
    const timer = window.setTimeout(() => {
      trainingAutosaveTimerRef.current = null;
      trainingAutosavePendingSinceRef.current = null;
      if (saveTradeLink) pendingTradeLinkSaveRef.current = "";
      setSaveState("自动保存中…");
      void persistTrainingState(stateToSave, "已自动保存").then((saved) => {
        if (saved) {
          trainingAutosaveGateRef.current = markTrainingAutosaveSaved(
            trainingAutosaveGateRef.current,
            signatureToSave,
          );
        }
      });
    }, delay);
    trainingAutosaveTimerRef.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (trainingAutosaveTimerRef.current === timer) trainingAutosaveTimerRef.current = null;
    };
  }, [lastTradeLinkChangeId, liveMode, persistTrainingState, randomSeed, sessionId, trainingMutationSignature, trainingReady, trainingSaveRetryNonce, trainingState, trashPreview]);

  useEffect(() => () => {
    trainingSaveRequestRef.current += 1;
    if (trainingSaveRetryTimerRef.current !== null) window.clearTimeout(trainingSaveRetryTimerRef.current);
  }, []);

  const executeOrders = useCallback((
    orders: PendingOrder[],
    bar: KLineData,
    barIndex: number,
    basePositions = positions,
    baseCashBalance = cashBalance,
    adjustedReferenceClose?: number,
  ) => {
    const priceBand = liveMode
      ? null
      : adjustedReferenceClose != null && timeframe === "1d"
        ? createPriceBand(marketRules, adjustedReferenceClose, barIndex + 1)
        : replayPriceBand(
        marketRules,
        bars,
        Math.max(0, barIndex - 1),
        instrument.timezone,
        timeframe,
      );
    const validateEnginePrice = (side: "buy" | "sell", rawPrice: number, allowSessionCloseGap = false) => {
      if (liveMode) return { ok: true as const };
      if (allowSessionCloseGap) return { ok: true as const };
      const validation = validateMarketFill(marketRules, side, rawPrice, priceBand);
      return validation.ok
        ? { ok: true as const }
        : {
          ok: false as const,
          code: validation.code ?? "market_rule_rejected",
          message: validation.message ?? "委托不符合当前市场规则",
        };
    };
    const validateOpeningGap = (order: PendingOrder) => {
      const mode = order.openingGapMode ?? openingGapMode;
      const unit = order.openingGapUnit ?? effectiveOpeningGapUnit;
      const threshold = order.openingGapThreshold ?? openingGapThreshold;
      if (mode === "off" || order.action !== "open" || order.side !== "buy") {
        return { ok: true as const };
      }
      const previousClose = adjustedReferenceClose ?? order.openingGapReferencePrice ?? bars[barIndex - 1]?.close;
      if (previousClose == null || !Number.isFinite(previousClose) || previousClose <= 0) {
        return {
          ok: false as const,
          code: "opening_gap_evidence_unavailable",
          message: "缺少前一根已收盘 K 线，无法校验跳空条件",
        };
      }
      const gap = evaluateOpeningGap(previousClose, bar.open, {
        mode,
        unit,
        threshold,
      });
      if (!gap.blocked) return { ok: true as const };
      const boundary = mode === "high"
        ? previousClose + gap.thresholdPrice
        : previousClose - gap.thresholdPrice;
      const allowedRange = mode === "high"
        ? `${previousClose.toFixed(instrument.pricePrecision)}（含）至 ${boundary.toFixed(instrument.pricePrecision)}（不含）`
        : `${boundary.toFixed(instrument.pricePrecision)}（不含）至 ${previousClose.toFixed(instrument.pricePrecision)}（含）`;
      return {
        ok: false as const,
        code: "opening_gap_blocked",
        message: `开盘价 ${bar.open.toFixed(instrument.pricePrecision)} 不在允许买入区间 ${allowedRange}，已跳过买入开仓`,
      };
    };
    const result = executeBarStep({
      orders,
      positions: basePositions,
      bar,
      profile: executionProfile,
      cashBalance: baseCashBalance,
      capitalMode: tradingMode === "capital",
      instrumentEconomics: liveMode ? undefined : marketRules.instrumentEconomics,
      skipProtectiveExits: orders.length > 0 && orders.every((order) => order.reason === "session_end"),
      validateFill: (order, rawPrice) => {
        const openingGapValidation = validateOpeningGap(order);
        return openingGapValidation.ok
          ? validateEnginePrice(order.side, rawPrice, order.reason === "session_end")
          : openingGapValidation;
      },
      validateProtectiveFill: (position, side, rawPrice) => {
        if (liveMode) return { ok: true };
        const closeValidation = validateCloseOrder(marketRules, position, bar.timestamp, instrument.timezone);
        if (!closeValidation.ok) return {
          ok: false,
          code: closeValidation.code ?? "market_rule_rejected",
          message: closeValidation.message ?? "保护单暂不符合当前市场规则",
        };
        return validateEnginePrice(side, rawPrice);
      },
    });
    const orderById = new Map(orders.map((order) => [order.id, order]));
    const basePositionById = new Map(basePositions.map((position) => [position.id, position]));
    const nextPositions: PositionLot[] = result.positions.map((position) => {
      const entryOrder = orderById.get(position.entryOrderId);
      const exitOrder = position.exitOrderId ? orderById.get(position.exitOrderId) : undefined;
      return {
        ...position,
        decisionSubmissionId: position.decisionSubmissionId ?? entryOrder?.decisionSubmissionId,
        discipline: position.discipline ?? exitOrder?.discipline,
      };
    });
    const nextPositionById = new Map(nextPositions.map((position) => [position.id, position]));
    const fills: Execution[] = result.fills.map((fill) => {
      const order = orderById.get(fill.orderId);
      const relatedPosition = nextPositionById.get(fill.positionId) ?? basePositionById.get(fill.positionId);
      return {
        ...fill,
        decisionSubmissionId: relatedPosition?.decisionSubmissionId ?? order?.decisionSubmissionId,
        ruleId: order?.ruleId ?? marketRules.id,
        ruleVersion: order?.ruleVersion ?? marketRules.version,
        discipline: order?.discipline ?? relatedPosition?.discipline,
      };
    });
    const rejections: OrderRejection[] = result.rejections.map((rejection) => ({
      id: createUuid(),
      orderId: rejection.orderId,
      code: rejection.code,
      message: rejection.message,
      timestamp: bar.timestamp,
      ruleId: marketRules.id,
      ruleVersion: marketRules.version,
    }));

    setPositions(nextPositions);
    if (tradingMode === "capital") setCashBalance(result.cashBalance);
    if (fills.length) {
      setExecutions((items) => [...items, ...fills]);
      appendEvent("orders_filled", {
        fills,
        engineVersion: EXECUTION_ENGINE_VERSION,
        executionProfile,
        marketRuleId: marketRules.id,
        marketRuleVersion: marketRules.version,
        tradingMode,
        cashBalance: result.cashBalance,
      }, bar.timestamp);
    }
    if (rejections.length) {
      setOrderRejections((items) => [...items, ...rejections]);
      setRuleNotice(rejections.map((rejection) => rejection.message).join("；"));
      appendEvent("orders_rejected", { rejections }, bar.timestamp);
    }
    if (result.liquidation) {
      const before = result.liquidation.marginBefore;
      setRuleNotice(
        `保证金水平 ${before.marginLevelPct?.toFixed(1) ?? "--"}% 已触及强平线 ${before.stopOutLevelPct.toFixed(1)}%，全部持仓已强制平仓`,
      );
      appendEvent("margin_liquidation", {
        checkPrice: result.liquidation.checkPrice,
        marginBefore: result.liquidation.marginBefore,
        marginAfter: result.liquidation.marginAfter,
        cancelledOrderIds: result.liquidation.cancelledOrderIds,
        liquidationFillIds: fills.filter((fill) => fill.reason === "liquidation").map((fill) => fill.id),
        engineVersion: EXECUTION_ENGINE_VERSION,
      }, bar.timestamp);
    }
    return { ...result, positions: nextPositions, fills, rejections };
  }, [appendEvent, bars, cashBalance, effectiveOpeningGapUnit, executionProfile, instrument.pricePrecision, instrument.timezone, liveMode, marketRules, openingGapMode, openingGapThreshold, positions, timeframe, tradingMode]);

  const settleTrainingAtBar = useCallback((
    basePositions: PositionLot[],
    baseCashBalance: number,
    bar: KLineData,
    cancelledOrders: PendingOrder[],
  ) => {
    const positionsToClose = basePositions.filter((position) => position.status === "open");
    const settlementOrders: PendingOrder[] = positionsToClose.map((position) => ({
      id: createUuid(),
      action: "close",
      side: position.side === "long" ? "sell" : "buy",
      qty: position.qty,
      createdAt: bar.timestamp,
      positionId: position.id,
      decisionSubmissionId: position.decisionSubmissionId,
      orderType: "market",
      reason: "training_end",
      engineVersion: EXECUTION_ENGINE_VERSION,
      ruleId: marketRules.id,
      ruleVersion: marketRules.version,
    }));
    const settlement = executeBarStep({
      orders: settlementOrders,
      positions: basePositions,
      bar: { timestamp: bar.timestamp, open: bar.close, high: bar.close, low: bar.close, close: bar.close },
      profile: executionProfile,
      cashBalance: baseCashBalance,
      capitalMode: tradingMode === "capital",
      instrumentEconomics: marketRules.instrumentEconomics,
    });
    const settledPositions = settlement.positions;
    const settlementFills: Execution[] = settlement.fills.map((fill) => ({
      ...fill,
      ruleId: marketRules.id,
      ruleVersion: marketRules.version,
    }));
    const settledCashBalance = settlement.cashBalance;

    setPositions(settledPositions);
    setPendingOrders([]);
    if (settlementFills.length) setExecutions((items) => [...items, ...settlementFills]);
    if (tradingMode === "capital") setCashBalance(settledCashBalance);
    appendEvent("positions_settled_at_training_end", {
      price: bar.close,
      timestamp: bar.timestamp,
      closedPositionIds: positionsToClose.map((position) => position.id),
      executionIds: settlementFills.map((fill) => fill.id),
      engineVersion: EXECUTION_ENGINE_VERSION,
      executionProfile,
      cancelledOrderIds: cancelledOrders.map((order) => order.id),
      tradingMode,
      cashBalance: settledCashBalance,
    }, bar.timestamp);
  }, [appendEvent, executionProfile, marketRules.id, marketRules.instrumentEconomics, marketRules.version, tradingMode]);

  const patternFilter = trainingTask?.patternFilter;
  const matchedPatternNames = useMemo(() => (
    patternFilter?.matchedPresetIds?.map((id) => {
      const index = patternFilter.presetIds.indexOf(id);
      return patternFilter.presetNames[index] ?? id;
    }) ?? []
  ), [patternFilter]);

  const evaluateEntryDiscipline = useCallback((side: "buy" | "sell", expectedEntry: number, stopLoss: number | undefined, takeProfit: number | undefined, entryDraft: Decision, barIndex: number) => {
    const settings = appSettingsRef.current;
    if (!settings.strictModeEnabled && !settings.riskRewardDiscipline.enabled) return { allowed: true, checks: [] };
    const plannedRisk = stopLoss == null ? 0 : Math.abs(expectedEntry - stopLoss);
    const plannedReward = takeProfit == null ? 0 : Math.abs(takeProfit - expectedEntry);
    const rule = settings.personalSopCheckEnabled ? settings.activePersonalSopRule : null;
    const instrumentAtEntry = {
      market: instrument.market,
      entryPrice: expectedEntry,
      marketCap: instrument.marketCap != null && Number.isFinite(instrument.marketCap) && instrument.marketCap > 0
        ? instrument.marketCap : undefined,
    };
    const sopInstrument = rule?.conditions.volumeRange || rule?.conditions.turnoverRange
      ? deriveSopInstrumentContext(bars, barIndex, instrument.timezone, timeframe, instrumentAtEntry)
      : instrumentAtEntry;
    const plannedDecision = decisionForEntry(entryDraft, decisionSubmissions, bars[barIndex].timestamp);
    const entryDecision = settings.riskRewardDiscipline.enabled && takeProfit != null
      ? { ...plannedDecision, target: String(takeProfit) } : plannedDecision;
    return evaluateDisciplineGate({
      strictModeEnabled: settings.strictModeEnabled,
      requirePretradePlan: settings.requirePretradePlan,
      requiredPretradeFields: settings.requiredPretradeFields,
      sopCheckEnabled: settings.sopCheckEnabled,
      personalSopCheckEnabled: settings.personalSopCheckEnabled,
      activePersonalSopRule: rule,
      riskRewardDiscipline: settings.riskRewardDiscipline,
      orderPrices: { side, entryPrice: expectedEntry, stopLoss, takeProfit, tick: marketRules.priceTick },
      hideTargetPrice: hideTaskPrice,
      scope: {
        market: performanceMarketCode(instrument.market, instrument.id),
        timeframe,
        instrumentId: instrument.id,
      },
      decision: {
        ...entryDecision,
        score: decisionScore(entryDecision),
      },
      patterns: matchedPatternNames.length ? matchedPatternNames : patternFilter?.presetNames ?? [],
      instrument: sopInstrument,
      riskReward: plannedRisk > 0 && plannedReward > 0 ? plannedReward / plannedRisk : undefined,
    });
  }, [bars, decisionSubmissions, hideTaskPrice, instrument.id, instrument.market, instrument.marketCap, instrument.timezone, marketRules.priceTick, timeframe, matchedPatternNames, patternFilter]);

  const reserveEditedOrder = useCallback((order: PendingOrder, buyingPower: number, balance: number) =>
    resizeRiskSizedPendingOrder(order, {
      minimumQuantity: minimumBuyQuantity(marketRules), quantityStep: buyQuantityStep(marketRules),
      buyingPower, balance, capitalMode: tradingMode === "capital", profile: executionProfile,
      economics: order.instrumentEconomics ?? instrumentEconomics, resizeRisk: !liveMode,
    }), [executionProfile, instrumentEconomics, liveMode, marketRules, tradingMode]);

  const preparePendingOrderPriceChange = useCallback((orders: PendingOrder[], order: PendingOrder, price: number, expectedPrice: number, barIndex: number, buyingPower: number, balance: number) => {
    if (order.orderType !== "limit" && order.orderType !== "stop") throw new Error("请选择待成交的限价单或突破单");
    const bar = bars[barIndex];
    const portfolio = livePortfoliosRef.current.find(item => item.instrumentId === instrument.id);
    const account = liveAccountsRef.current.find(item => item.id === portfolio?.accountId);
    const rule = appSettingsRef.current.riskRewardDiscipline;
    const takeProfit = resolveOrderTakeProfit(rule, { side: order.side, entryPrice: price, stopLoss: order.stopLoss, takeProfit: order.takeProfit, tick: marketRules.priceTick });
    const command = normalizeTradingCommand({ commandId: createUuid(), type: "modify-order", environment: liveMode ? "live" : "training",
      accountId: liveMode ? account?.id ?? "" : `training:${sessionId}`, market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market), instrumentId: instrument.id,
      timestamp: bar.timestamp, observedAccountVersion: account?.version ?? eventSequenceRef.current, orderId: order.id, triggerPrice: price, expectedTriggerPrice: expectedPrice,
      ...(rule.enabled && takeProfit != null ? { takeProfit } : {}) });
    const changed = modifyPendingOrderFromTradingCommand(orders, command, sourceQuotePrice(order.side, bar.close, executionProfile.spreadBps, instrumentEconomics), marketRules.priceTick);
    const draft = decisionSubmissions.find(item => item.id === order.decisionSubmissionId)?.decision ?? currentEntryDecision;
    const gate = evaluateEntryDiscipline(order.side, price, order.stopLoss, takeProfit, draft, barIndex);
    if (!gate.allowed) throw new Error(gate.checks.filter(item => item.status === "blocked").map(item => item.message).join("；") || "改单未通过交易纪律检查");
    const updatedOrder = reserveEditedOrder(changed.find(item => item.id === order.id)!, buyingPower, balance);
    return { command, portfolio, account, updatedOrder, orders: changed.map(item => item.id === order.id ? updatedOrder : item) };
  }, [bars, currentEntryDecision, decisionSubmissions, evaluateEntryDiscipline, executionProfile, instrument.id, instrument.market, instrumentEconomics,
    liveMode, marketRules.market, marketRules.priceTick, reserveEditedOrder, sessionId]);

  const rejectOrderAttempt = useCallback((validation: RuleValidation, details: Record<string, unknown> = {}, timestamp = currentBar?.timestamp) => {
    if (timestamp == null || validation.ok) return;
    const rejection = createOrderRejection(validation, marketRules, timestamp);
    setOrderRejections((items) => [...items, rejection]);
    setRuleNotice(rejection.message);
    appendEvent("order_rejected", {
      rejection,
      ...details,
    }, timestamp);
    if (!desktopLayout) setSaveState("市场规则已拒绝委托");
  }, [appendEvent, currentBar?.timestamp, desktopLayout, marketRules]);

  const checkOpeningOrder = useCallback(({
    side, qty, selectedOrderType, triggerPrice, stopLoss, takeProfit: requestedTakeProfit, entryDraft, barIndex,
    positionSizeMode, riskPercent, availableBuyingPower, balanceForRisk, riskProfile,
  }: {
    side: "buy" | "sell"; qty: number; selectedOrderType: OrderType; triggerPrice?: number;
    stopLoss?: number; takeProfit?: number; entryDraft: Decision; barIndex: number; positionSizeMode: PositionSizeMode;
    riskPercent: number; availableBuyingPower: number; balanceForRisk: number; riskProfile: Partial<ExecutionCostProfile>;
  }) => {
    const bar = bars[barIndex];
    const rejectAtBar = (validation: RuleValidation, details: Record<string, unknown>) =>
      rejectOrderAttempt(validation, details, bar.timestamp);
    const expectedEntry = triggerPrice ?? bar.close;
    const takeProfit = resolveOrderTakeProfit(appSettingsRef.current.riskRewardDiscipline, {
      side, entryPrice: expectedEntry, stopLoss, takeProfit: requestedTakeProfit, tick: marketRules.priceTick,
    });
    const protectiveError = entryProtectionError(side, expectedEntry, stopLoss, takeProfit);
    const conditionalError = selectedOrderType === "market" ? "" : pendingPriceError(side, selectedOrderType, expectedEntry, sourceQuotePrice(side, bar.close, executionProfile.spreadBps, instrumentEconomics));
    if (protectiveError || conditionalError) {
      rejectAtBar({
        ok: false,
        code: "invalid_protective_level",
        message: protectiveError || conditionalError,
      }, { action: "open", side, qty, stopLoss, takeProfit, expectedEntry });
      return;
    }
    const riskSizing = positionSizeMode === "risk-percent"
      ? stopLoss == null ? null : calculateOpeningRiskSize(side, expectedEntry, stopLoss, selectedOrderType, balanceForRisk, riskPercent, availableBuyingPower, riskProfile)
      : null;
    if (positionSizeMode === "risk-percent") {
      if (stopLoss == null) {
        rejectAtBar({
          ok: false,
          code: "risk_sizing_requires_stop",
          message: side === "buy" ? "请为本次买入选择止损价" : "请为本次卖出选择止损价",
        }, { action: "open", side, riskPercent });
        return;
      }
      if (!riskSizing || riskSizing.quantity <= 0) {
        rejectAtBar({
          ok: false,
          code: "risk_budget_too_small",
          message: "当前风险预算不足以满足最小下单数量，或止损方向无效",
        }, { action: "open", side, riskPercent, stopLoss, expectedEntry });
        return;
      }
      qty = riskSizing.quantity;
    }
    const disciplineGate = evaluateEntryDiscipline(side, expectedEntry, stopLoss, takeProfit, entryDraft, barIndex);
    if (!disciplineGate.allowed) {
      const blockedMessage = disciplineGate.checks
        .filter((check) => check.status === "blocked")
        .map((check) => check.message)
        .join("；");
      setRuleNotice(blockedMessage || "当前开仓未通过交易纪律检查");
      setSaveState("交易纪律已拦截开仓");
      appendEvent("sop_entry_blocked", {
        checks: disciplineGate.checks,
        scope: { market: instrument.market, instrumentId: instrument.id, timeframe },
        side,
        expectedEntry,
      }, bar.timestamp);
      return;
    }
    const disciplineWarning = disciplineGate.checks
      .filter((check) => check.status === "warning")
      .map((check) => check.message)
      .join("；");
    const validation = validateOpenOrder(marketRules, side, qty);
    if (!validation.ok) {
      rejectAtBar(validation, { action: "open", side, qty });
      return;
    }
    const activeExecutionProfile = executionProfile;
    const orderEconomics = marketRules.instrumentEconomics;
    const marginMode = isMarginEconomics(orderEconomics);
    const { entryFee, requiredOrderMargin, reservedMargin, reservedCash } = calculateOrderReservation(side, selectedOrderType, expectedEntry, qty, activeExecutionProfile, orderEconomics);
    if (marginMode && (requiredOrderMargin == null || !Number.isFinite(entryFee))) {
      rejectAtBar({
        ok: false,
        code: "currency_conversion_unavailable",
        message: "账户币种与交易品种无法自动换算，请在设置中填写报价币到账户币的换算率",
      }, { action: "open", side, qty, accountCurrency: orderEconomics?.accountCurrency });
      return;
    }
    const requiredBuyingPower = marginMode ? reservedMargin : reservedCash;
    if (tradingMode === "capital" && requiredBuyingPower > availableBuyingPower + 0.000001) {
      rejectAtBar({
        ok: false,
        code: marginMode ? "insufficient_margin" : "insufficient_cash",
        message: marginMode
          ? `预计需要保证金及费用 ${requiredBuyingPower.toFixed(2)}，当前可用保证金仅 ${availableBuyingPower.toFixed(2)}`
          : `预计需要 ${requiredBuyingPower.toFixed(2)}，当前可用资金仅 ${availableBuyingPower.toFixed(2)}`,
      }, { action: "open", side, qty, availableBuyingPower });
      return;
    }
    return { qty, expectedEntry, takeProfit, riskSizing, disciplineWarning, activeExecutionProfile, orderEconomics, reservedCash, reservedMargin };
  }, [appendEvent, bars, calculateOpeningRiskSize, evaluateEntryDiscipline, executionProfile, instrument.id, instrument.market, instrumentEconomics, marketRules, rejectOrderAttempt, timeframe, tradingMode]);

  const renewTrainingEmaOrder = useCallback((template: PendingOrder, entryDraft: Decision, price: number, type: "limit" | "stop",
    barIndex: number, cash: number, orders: PendingOrder[], positions: PositionLot[]) => {
    const bar = bars[barIndex];
    const buyingPower = marginInstrument && instrumentEconomics ? marginAccountSnapshot({
      balance: cash, positions: positions.filter(item => item.status === "open"), sourcePrice: bar.close,
      spreadBps: executionProfile.spreadBps, reservedMargin: orders.reduce((sum, item) => sum + (item.reservedMargin ?? 0), 0), economics: instrumentEconomics,
    }).availableMargin : calculateAvailableCash(cash, orders);
    const balanceForRisk = tradingMode === "capital" ? cash
      : initialCapital + positions.reduce((sum, position) => sum + (position.status === "closed" ? position.realizedPnl ?? 0 : 0), 0);
    const sizingMode = template.sizingMode ?? "fixed";
    const checked = checkOpeningOrder({
      side: template.side, qty: template.qty, selectedOrderType: type, triggerPrice: price, stopLoss: template.stopLoss,
      takeProfit: template.takeProfit, entryDraft, barIndex, positionSizeMode: sizingMode, riskPercent: template.riskPercent ?? 0,
      availableBuyingPower: buyingPower, balanceForRisk: Math.max(0, balanceForRisk), riskProfile: executionProfile,
    });
    if (!checked) return;
    const orderId = createUuid();
    const command = normalizeTradingCommand({
      commandId: orderId, type: "submit-order", environment: "training", accountId: `training:${sessionId}`,
      market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market), instrumentId: instrument.id,
      timestamp: bar.timestamp, observedAccountVersion: eventSequenceRef.current, orderId, positionId: createUuid(),
      side: template.side, qty: checked.qty, orderType: type, triggerPrice: price,
      stopLoss: template.stopLoss ?? null, takeProfit: checked.takeProfit ?? null, sizingMode,
      riskPercent: checked.riskSizing ? template.riskPercent ?? null : null, riskBudget: checked.riskSizing?.riskBudget ?? null,
      openingGapMode: template.openingGapMode, openingGapUnit: template.openingGapUnit,
      openingGapThreshold: template.openingGapThreshold, openingGapReferencePrice: bar.close,
      decisionSubmissionId: template.decisionSubmissionId ?? null, marketRuleId: marketRules.id, marketRuleVersion: marketRules.version,
    });
    const order: PendingOrder = { ...createOpenOrderFromTradingCommand(command),
      priceBand: replayPriceBand(marketRules, bars, barIndex, instrument.timezone, timeframe),
      reservedCash: checked.reservedCash, reservedMargin: checked.reservedMargin || undefined,
      instrumentEconomics: checked.orderEconomics, engineVersion: EXECUTION_ENGINE_VERSION,
    };
    appendEvent("order_queued", { order, marketRuleId: marketRules.id, marketRuleVersion: marketRules.version,
      tradingMode, initialCapital, engineVersion: EXECUTION_ENGINE_VERSION, executionProfile }, bar.timestamp);
    setRuleNotice(checked.disciplineWarning);
    return order;
  }, [appendEvent, bars, checkOpeningOrder, executionProfile, initialCapital, instrument.id, instrument.market, instrument.timezone,
    instrumentEconomics, marginInstrument, marketRules, sessionId, timeframe, tradingMode]);

  const replaySession = appSettings.replayTradingSession;
  const replayEndCursor = Math.min(trainingTask?.endCursor ?? bars.length - 1, bars.length - 1);
  const randomRun = trainingTask?.randomRun;
  const replaySessionReminderPredicate = useMemo(() => {
    if (!replaySession.enabled || !replaySession.remindOutsideHours || view !== "replay" || trashPreview || trainingComplete) return undefined;
    return createReplayTradingSessionPredicate({
      session: replaySession,
      timeframe,
      timezone: instrument.timezone,
      sessionTimeZone: chartDisplayTimeZone(appSettings, instrument.market, instrument.id, instrument.timezone),
      randomRun,
      liveMode,
    });
  }, [replaySession, view, trashPreview, trainingComplete, timeframe, instrument.timezone, instrument.market, instrument.id, appSettings, randomRun, liveMode]);
  const lastInSessionCursor = useMemo(() => {
    if (!replaySessionReminderPredicate) return -1;
    for (let index = replayEndCursor; index >= 0; index -= 1) {
      if (replaySessionReminderPredicate(bars[index].timestamp)) return index;
    }
    return -1;
  }, [bars, replayEndCursor, replaySessionReminderPredicate]);
  const showReplaySessionReminder = !loading && currentBar && replaySessionReminderPredicate && !replaySessionReminderPredicate(currentBar.timestamp);
  const canSkipReplaySession = lastInSessionCursor > cursor;
  const skipConsequences = showReplaySessionReminder && canSkipReplaySession && !replaySessionReminderPredicate(bars[cursor + 1].timestamp)
    ? [pendingOrders.length > 0 && "撤销待成交委托", openPositions.length > 0 && "尝试平仓",
        activeEmaOrder?.waitingSince != null && "停止持续下单"].filter(Boolean).join("、")
    : "";

  const revealMany = useCallback((count: number, manualSessionSkip = false) => {
    if (loading || chartViewLoading) return;
    const endCursor = trainingTask?.endCursor ?? bars.length - 1;
    if (cursor >= endCursor || trainingTask?.status === "completed") {
      setPlaying(false);
      return;
    }
    const replayTradingSession = appSettingsRef.current.replayTradingSession;
    const sessionTimeZone = chartDisplayTimeZone(
      appSettingsRef.current,
      instrument.market,
      instrument.id,
      instrument.timezone,
    );
    const nextCursor = advanceReplayCursor({
      bars,
      cursor,
      requestedCount: count,
      stepBucketKey: chartStepBucketKey,
      endCursor,
      session: replayTradingSession,
      timeframe,
      timezone: instrument.timezone,
      sessionTimeZone,
      randomRun: trainingTask?.randomRun,
      liveMode,
      manualSessionSkip,
      scheduledOrderTimestamps: pendingOrders
        .filter((order) => order.executeAtTimestamp != null)
        .map((order) => Number(order.executeAtTimestamp)),
    });
    if (manualSessionSkip) {
      if (nextCursor === cursor) return;
      setPlaying(false);
    }
    const skipSession = replayTradingSessionForAdvance(replayTradingSession, manualSessionSkip);
    const sessionOptions = {
      session: skipSession,
      timeframe,
      timezone: instrument.timezone,
      sessionTimeZone,
      randomRun: trainingTask?.randomRun,
      liveMode,
    };
    const isWithinReplaySession = createReplayTradingSessionPredicate(sessionOptions);
    let settledSkippedSession = false;
    let simulatedPositions = positions;
    let simulatedCashBalance = cashBalance;
    let remainingOrders = pendingOrders;
    let emaRun = activeEmaOrder;
    const consumedOrderIds: string[] = [];
    const creditedDividendEventIds = new Set<string>();
    const processedActionIds = new Set<string>();
    events.forEach((event) => {
      if (event.type === CORPORATE_ACTION_APPLIED_EVENT_TYPE && typeof event.payload.eventId === "string") processedActionIds.add(event.payload.eventId);
      if (event.type !== CASH_DIVIDEND_INCOME_EVENT_TYPE) return;
      const eventId = event.payload.eventId;
      if (typeof eventId === "string" && eventId) creditedDividendEventIds.add(eventId);
    });
    let processedCursor = cursor;
    for (let barIndex = cursor + 1; barIndex <= nextCursor; barIndex += 1) {
      const executionBar = bars[barIndex];
      let emaFilled = false;
      let emaLiquidated = false;
      const isSkippedBar = isWithinReplaySession != null && !isWithinReplaySession(executionBar.timestamp);
      const isWeekendSkippedBar = isSkippedBar && !skipSession?.enabled;
      const hasOpenPositions = simulatedPositions.some(position => position.status === "open");
      const hasExposure = hasOpenPositions || (!isSkippedBar && remainingOrders.length > 0);
      if (!liveMode && instrument.market === "CN" && trainingPriceBasis === "unknown" && hasExposure) {
        setPlaying(false);
        setRuleNotice("行情复权口径未确认，请重新载入有明确复权口径的训练数据。");
        break;
      }
      if (!liveMode && instrument.market === "CN" && trainingPriceBasis !== "adjusted" && hasExposure && (corporateActionsError || corporateActionsForInstrumentId !== instrument.id)) {
        setPlaying(false);
        setRuleNotice(corporateActionsError || "权息信息正在准备，请稍后继续回放。");
        break;
      }
      const actionResult = applyCorporateActionsBeforeBar({
        events: !liveMode && !isWeekendSkippedBar && corporateActionsForInstrumentId === instrument.id ? corporateActions : [],
        positions: simulatedPositions, pendingOrders: isSkippedBar ? [] : remainingOrders,
        barTimestamp: executionBar.timestamp, previousTimestamp: bars[barIndex - 1]?.timestamp, previousClose: bars[barIndex - 1]?.close,
        priceBasis: trainingPriceBasis, processedEventIds: processedActionIds, creditedDividendEventIds,
        aggregatedBarEndTimestamp: timeframe === "1w" || timeframe === "1mo"
          ? (bars[barIndex + 1]?.timestamp ?? executionBar.timestamp + (timeframe === "1w" ? 7 : 31) * 86400000) - 1
          : undefined,
      });
      if (actionResult.blockedReason) {
        setPlaying(false);
        setRuleNotice(actionResult.blockedReason);
        break;
      }
      const cancelledOrders = isSkippedBar ? remainingOrders : [];
      if (cancelledOrders.length) {
        for (const order of cancelledOrders) {
          appendEvent("order_cancelled", { orderId: order.id, order, reason: "replay_session_skip" }, executionBar.timestamp);
        }
        setRuleNotice(`已跳过训练时段，撤销 ${cancelledOrders.length} 笔待成交委托。`);
      }
      if (isSkippedBar && emaRun) {
        setEmaOrderStatus(emaRun.waitingSince != null ? "已跳过训练时段，持续下单已停止。" : "已跳过训练时段，EMA 挂单已撤销。");
        emaRun = null;
      }
      simulatedPositions = actionResult.positions;
      remainingOrders = actionResult.pendingOrders;
      for (const applied of actionResult.appliedEvents) {
        processedActionIds.add(applied.event.id);
        appendEvent(CORPORATE_ACTION_APPLIED_EVENT_TYPE, {
          eventId: applied.event.id, instrumentId: instrument.id, exDate: applied.event.date,
          bonusSharesPer10: applied.event.bonusSharesPer10, cashPer10: applied.event.cashPer10, quantityBefore: applied.quantityBefore,
          quantityAfter: applied.quantityAfter, positionIds: applied.positionIds, cancelledOrderIds: applied.cancelledOrderIds,
        }, executionBar.timestamp);
      }
      for (const credit of actionResult.dividendCredits) {
        creditedDividendEventIds.add(credit.eventId);
        if (tradingMode === "capital") simulatedCashBalance += credit.amount;
        appendEvent(CASH_DIVIDEND_INCOME_EVENT_TYPE, {
          eventId: credit.eventId, instrumentId: credit.instrumentId, exDate: credit.date,
          cashPer10: credit.cashPer10, eligibleQuantity: credit.quantity, amount: credit.amount, cashBalance: simulatedCashBalance,
        }, executionBar.timestamp);
      }
      if (actionResult.cancelledOrderIds.length) setRuleNotice("已处理除权除息；除权日前的开仓委托已取消，请按当前价格重新下单。");
      if (isSkippedBar && !isWeekendSkippedBar && !settledSkippedSession) {
        settledSkippedSession = true;
        const positionsToClose = simulatedPositions.filter((position) =>
          position.status === "open" && hasPositionOpenedAt(position, executionBar.timestamp));
        if (positionsToClose.length) {
          const sessionCloseOrders: PendingOrder[] = positionsToClose.map((position) => ({
            id: `session-close:${position.id}:${executionBar.timestamp}`,
            action: "close",
            side: position.side === "long" ? "sell" : "buy",
            qty: position.qty,
            createdAt: executionBar.timestamp,
            positionId: position.id,
            decisionSubmissionId: position.decisionSubmissionId,
            orderType: "market",
            reason: "session_end",
            engineVersion: EXECUTION_ENGINE_VERSION,
            ruleId: marketRules.id,
            ruleVersion: marketRules.version,
            instrumentEconomics: position.instrumentEconomics,
          }));
          const sessionCloseResult = executeOrders(
            sessionCloseOrders,
            {
              timestamp: executionBar.timestamp,
              open: executionBar.open,
              high: executionBar.open,
              low: executionBar.open,
              close: executionBar.open,
            },
            barIndex,
            simulatedPositions,
            simulatedCashBalance,
          );
          simulatedPositions = sessionCloseResult.positions;
          simulatedCashBalance = sessionCloseResult.cashBalance;
          consumedOrderIds.push(...sessionCloseResult.consumedOrderIds);
          const closedPositionIds = new Set(
            sessionCloseResult.fills
              .filter((fill) => fill.action === "close" && fill.reason === "session_end")
              .map((fill) => fill.positionId),
          );
          if (closedPositionIds.size) {
            const cancelledCloseOrderIds = cancelledOrders
              .filter((order) => order.action === "close" && closedPositionIds.has(order.positionId))
              .map((order) => order.id);
            const cancelledNotice = cancelledOrders.length ? `已撤销 ${cancelledOrders.length} 笔待成交委托。` : "";
            setRuleNotice(`交易时段结束，已按 ${executionBar.open} 自动平仓 ${closedPositionIds.size} 笔持仓。${cancelledNotice}`);
            appendEvent("positions_settled_at_replay_session_end", {
              timestamp: executionBar.timestamp,
              closedPositionIds: [...closedPositionIds],
              executionIds: sessionCloseResult.fills.map((fill) => fill.id),
              cancelledOrderIds: cancelledCloseOrderIds,
              engineVersion: EXECUTION_ENGINE_VERSION,
              executionProfile,
              tradingMode,
              cashBalance: simulatedCashBalance,
            }, executionBar.timestamp);
          }
        }
      }
      const dueOrders = remainingOrders.filter((order) => isReplayOrderDueAtBar(order, executionBar.timestamp));
      // Skipped weekend bars still appear on the chart. A daily session can
      // leave positions open if market rules blocked its settlement above.
      if (!isWeekendSkippedBar && (dueOrders.length > 0 || (hasOpenPositions && simulatedPositions.some(position => position.status === "open")))) {
        const futureOrders = remainingOrders.filter((order) => !isReplayOrderDueAtBar(order, executionBar.timestamp));
        const executionResult = executeOrders(
          dueOrders,
          executionBar,
          barIndex,
          simulatedPositions,
          simulatedCashBalance,
          actionResult.referenceClose !== bars[barIndex - 1]?.close ? actionResult.referenceClose : undefined,
        );
        simulatedPositions = executionResult.positions;
        simulatedCashBalance = executionResult.cashBalance;
        remainingOrders = [...futureOrders, ...executionResult.remainingOrders];
        consumedOrderIds.push(...executionResult.consumedOrderIds);
        emaFilled = !!emaRun && executionResult.fills.some(fill => fill.orderId === emaRun!.id);
        emaLiquidated = Boolean(executionResult.liquidation);
      }
      processedCursor = barIndex;

      // Fill at the price known before this candle. Its close can only move the order for subsequent candles.
      if (emaRun) {
        const trackedId = emaRun.id;
        const order = remainingOrders.find(item => item.id === trackedId);
        if (!order) {
          const renewal = emaRun.entry;
          const waitingSince = emaRun.waitingSince ?? (emaFilled ? executionBar.timestamp : undefined);
          if (waitingSince != null && emaRun.mode === "continuous" && !emaLiquidated && barIndex < endCursor) {
            const nextCandle = showingCanonicalChart ? executionBar.timestamp > waitingSince
              : chartStepBucketKey?.(executionBar.timestamp) !== chartStepBucketKey?.(waitingSince);
            const readyToRenew = emaReentryReady(emaRun.reentry, executionBar.timestamp - waitingSince, nextCandle);
            const ema = showingCanonicalChart ? updateEma(emaRun.ema, executionBar.close, emaRun.period)
              : readyToRenew ? calculateLatestEma(closedAlternateChartBarsAt(barIndex), emaRun.period) : null;
            if (!readyToRenew) {
              emaRun = { ...emaRun, ema: ema ?? emaRun.ema, waitingSince, status: emaReentryWaitStatus(emaRun.reentry) };
            } else {
              const price = emaOrderPrice(ema, emaRun.priceOffset, emaPriceTick, instrument.pricePrecision);
              const choice = emaOrderChoice(emaRun, price,
                sourceQuotePrice("buy", executionBar.close, executionProfile.spreadBps, instrumentEconomics),
                sourceQuotePrice("sell", executionBar.close, executionProfile.spreadBps, instrumentEconomics));
              const nextOrder = ema != null && price != null && choice
                ? renewTrainingEmaOrder(renewal.template, renewal.entryDraft, price, choice.orderType, barIndex, simulatedCashBalance, remainingOrders, simulatedPositions)
                : undefined;
              if (nextOrder && ema != null) {
                remainingOrders = [...remainingOrders, nextOrder];
                emaRun = { ...emaRun, id: nextOrder.id, ema, paused: false, waitingSince: undefined, status: "原挂单已成交，已补挂下一笔。" };
              } else {
                emaRun = { ...emaRun, ema: ema ?? emaRun.ema, waitingSince, paused: true,
                  status: "补单条件未满足，下一根 K 线继续检查。" };
              }
            }
          } else {
            setEmaOrderStatus(emaFilled ? "动态挂单已成交，跟踪结束。" : "挂单已结束，跟踪已停止。");
            emaRun = null;
          }
        } else if (!emaRun.paused && barIndex < endCursor) {
          const ema = showingCanonicalChart ? updateEma(emaRun.ema, executionBar.close, emaRun.period)
            : calculateLatestEma(closedAlternateChartBarsAt(barIndex), emaRun.period);
          const target = emaOrderPrice(ema, emaRun.priceOffset, emaPriceTick, instrument.pricePrecision);
          if (ema != null) emaRun = { ...emaRun, ema };
          if (target == null || pendingPriceError(order.side, order.orderType as "limit" | "stop", target, sourceQuotePrice(order.side, executionBar.close, executionProfile.spreadBps, instrumentEconomics))) {
            emaRun = { ...emaRun, status: "等待有效挂单价。当前挂单仍有效。" };
          } else if (target === order.triggerPrice) {
            emaRun = { ...emaRun, status: undefined };
          } else {
            try {
              const buyingPower = marginInstrument && instrumentEconomics ? marginAccountSnapshot({
                balance: simulatedCashBalance, positions: simulatedPositions.filter(item => item.status === "open"), sourcePrice: executionBar.close,
                spreadBps: executionProfile.spreadBps, reservedMargin: remainingOrders.reduce((sum, item) => sum + (item.reservedMargin ?? 0), 0), economics: instrumentEconomics,
              }).availableMargin : calculateAvailableCash(simulatedCashBalance, remainingOrders);
              const balance = tradingMode === "capital" ? simulatedCashBalance : initialCapital
                + simulatedPositions.reduce((sum, position) => sum + (position.status === "closed" ? position.realizedPnl ?? 0 : 0), 0);
              const change = preparePendingOrderPriceChange(remainingOrders, order, target, order.triggerPrice!, barIndex, buyingPower, balance);
              remainingOrders = change.orders;
              appendEvent("order_modified", { orderId: order.id, previousPrice: order.triggerPrice, nextPrice: target, previousQty: order.qty, nextQty: change.updatedOrder.qty, command: change.command }, executionBar.timestamp);
              emaRun = { ...emaRun, status: undefined };
            } catch (error) {
              const message = error instanceof Error ? error.message : "挂单价格暂时无法更新";
              emaRun = { ...emaRun, paused: true, status: `${message}。已暂停跟踪，当前挂单仍有效。` };
            }
          }
        }
      }

      const activePersonalSopRule = appSettingsRef.current.personalSopCheckEnabled
        ? appSettingsRef.current.activePersonalSopRule
        : null;
      if (
        activePersonalSopRule
        && !isSkippedBar
        && barIndex < endCursor
      ) {
        simulatedPositions
          .filter((position) => position.status === "open")
          .forEach((position) => {
            const holdingBars = holdingBarsAtCursor(bars, barIndex, position.entryTimestamp);
            const management = evaluatePersonalSopManagement(activePersonalSopRule, holdingBars);
            if (!management.overMax) return;
            if (remainingOrders.some((order) => order.action === "close" && order.positionId === position.id)) return;

            const discipline = {
              kind: "personal-sop" as const,
              ruleId: activePersonalSopRule.id,
              ruleVersion: activePersonalSopRule.version,
              violation: "holding-limit" as const,
            };
            const shouldAutoClose = appSettingsRef.current.strictModeEnabled
              && appSettingsRef.current.personalSopAutoCloseEnabled;
            if (!shouldAutoClose) {
              setRuleNotice(`持仓 ${holdingBars} 根 K 线，已超过个人 SOP 上限 ${activePersonalSopRule.management.holdingBarsMax} 根`);
              appendEvent("sop_holding_limit_warning", {
                positionId: position.id,
                holdingBars,
                maxHoldingBars: activePersonalSopRule.management.holdingBarsMax,
                ruleId: activePersonalSopRule.id,
                ruleVersion: activePersonalSopRule.version,
                autoCloseEnabled: false,
              }, executionBar.timestamp);
              return;
            }

            const closeValidation = validateCloseOrder(marketRules, position, executionBar.timestamp, instrument.timezone);
            let executeAtTimestamp: number | undefined;
            if (!closeValidation.ok) {
              if (closeValidation.code !== "t_plus_one_locked") {
                setRuleNotice(closeValidation.message ?? "个人 SOP 自动平仓未通过当前市场规则");
                appendEvent("sop_holding_limit_warning", {
                  positionId: position.id,
                  holdingBars,
                  maxHoldingBars: activePersonalSopRule.management.holdingBarsMax,
                  ruleId: activePersonalSopRule.id,
                  ruleVersion: activePersonalSopRule.version,
                  autoCloseEnabled: true,
                  blockedBy: closeValidation.code ?? "market_rule_rejected",
                }, executionBar.timestamp);
                return;
              }
              const targetIndex = findNextTradingSessionIndex(bars, barIndex, instrument.timezone);
              const taskEndCursor = trainingTask?.endCursor ?? bars.length - 1;
              if (targetIndex < 0 || targetIndex > taskEndCursor) {
                setRuleNotice("个人 SOP 已超出持仓上限，但训练结束前没有可用的下一交易日平仓 K 线");
                appendEvent("sop_holding_limit_warning", {
                  positionId: position.id,
                  holdingBars,
                  maxHoldingBars: activePersonalSopRule.management.holdingBarsMax,
                  ruleId: activePersonalSopRule.id,
                  ruleVersion: activePersonalSopRule.version,
                  autoCloseEnabled: true,
                  blockedBy: "no_next_trading_session",
                }, executionBar.timestamp);
                return;
              }
              executeAtTimestamp = bars[targetIndex].timestamp;
            }
            const order: PendingOrder = {
              id: createUuid(),
              action: "close",
              side: position.side === "long" ? "sell" : "buy",
              qty: position.qty,
              createdAt: executionBar.timestamp,
              positionId: position.id,
              decisionSubmissionId: position.decisionSubmissionId,
              ruleId: marketRules.id,
              ruleVersion: marketRules.version,
              priceBand: replayPriceBand(marketRules, bars, barIndex, instrument.timezone, timeframe),
              ...(executeAtTimestamp == null ? {} : { executeAtTimestamp }),
              orderType: "market",
              engineVersion: EXECUTION_ENGINE_VERSION,
              discipline,
            };
            remainingOrders = [...remainingOrders, order];
            setRuleNotice(executeAtTimestamp == null
              ? `个人 SOP 已超出持仓上限，已预约下一根 K 线平仓`
              : `个人 SOP 已超出持仓上限，已预约下一交易日平仓`);
            appendEvent("sop_auto_close_queued", {
              order,
              positionId: position.id,
              holdingBars,
              maxHoldingBars: activePersonalSopRule.management.holdingBarsMax,
              ruleId: activePersonalSopRule.id,
              ruleVersion: activePersonalSopRule.version,
              ...(executeAtTimestamp == null ? {} : { executeAtTimestamp }),
            }, executionBar.timestamp);
          });
      }
    }
    if (tradingMode === "capital") setCashBalance(simulatedCashBalance);
    setPositions(simulatedPositions);
    setPendingOrders(remainingOrders);
    if (processedCursor >= endCursor && emaRun) {
      if (trainingTask) {
        emaRun = null;
        setEmaOrderStatus("训练已结束，动态跟踪已停止。");
      } else {
        emaRun = { ...emaRun, paused: true, status: "已到最后一根 K 线，当前挂单仍有效。" };
      }
    }
    if (emaRun !== activeEmaOrder) setEmaOrderRun(emaRun);
    setReplayEvidenceFocus(null);
    setCursor(processedCursor);
    appendEvent("replay_advanced", {
      fromCursor: cursor,
      toCursor: processedCursor,
      requestedCount: count,
      executedOrderIds: consumedOrderIds,
      remainingOrderIds: remainingOrders.map((order) => order.id),
      engineVersion: EXECUTION_ENGINE_VERSION,
    }, bars[processedCursor]?.timestamp);
    if (trainingTask && processedCursor >= trainingTask.endCursor) {
      settleTrainingAtBar(
        simulatedPositions,
        simulatedCashBalance,
        bars[processedCursor],
        remainingOrders,
      );
      const completedTask = finishTask(trainingTask, nextCursor);
      setTrainingTask(completedTask);
      // The completion banner is now the source of truth. Clear transient
      // order notices such as a prior T+1 reservation so they cannot remain
      // visible beside an empty pending-order list after settlement.
      setRuleNotice("");
      setPlaying(false);
      if (completedTask.randomRun) setShowRandomComplete(true);
      saveCompletedTrainingRef.current = true;
      appendEvent("training_completed", {
        trainingMode: completedTask.mode,
        startCursor: completedTask.startCursor,
        endCursor: completedTask.endCursor,
      }, bars[processedCursor]?.timestamp);
    }
  }, [activeEmaOrder, appendEvent, bars, cashBalance, chartStepBucketKey, chartViewLoading, closedAlternateChartBarsAt, corporateActions, corporateActionsError, corporateActionsForInstrumentId, trainingPriceBasis, cursor, emaPriceTick, events, executeOrders, executionProfile, initialCapital, instrument.id, instrument.market, instrument.pricePrecision, instrument.timezone, instrumentEconomics, liveMode, loading, marginInstrument, marketRules, pendingOrders, positions, preparePendingOrderPriceChange, renewTrainingEmaOrder, settleTrainingAtBar, showingCanonicalChart, timeframe, tradingMode, trainingTask]);

  const revealNext = useCallback(() => revealMany(1), [revealMany]);
  const revealPrevious = () => {
    if (rewindLocked || playbackDisabled) return;
    const nextCursor = rewindReplayCursor({ bars, cursor, startCursor: trainingTask?.startCursor ?? 0, stepBucketKey: chartStepBucketKey });
    if (nextCursor === cursor) return;
    if (activeEmaOrder) {
      setEmaOrderRun(null);
      setEmaOrderStatus("回退后已停止跟踪。原挂单可在「待成交」管理。");
    }
    if (decisionTarget && decisionTarget.dataIndex > nextCursor) {
      if (decisionDraftBeforeBackfill) setDecision(decisionDraftBeforeBackfill);
      setDecisionDraftBeforeBackfill(null);
      setDecisionTarget(null);
      setBackfillAssociation("associate");
      setEditingDecisionId("");
    }
    setCursor(nextCursor);
    appendEvent("replay_rewound", { fromCursor: cursor, toCursor: nextCursor }, bars[nextCursor]?.timestamp);
  };

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(revealNext, Math.max(120, 950 / speed));
    return () => window.clearInterval(timer);
  }, [playing, revealNext, speed]);

  const protectionPriceText = (price: number) => {
    const tick = Math.max(Number(marketRules.priceTick) || 0, 10 ** -instrument.pricePrecision);
    const rounded = Math.round(price / tick) * tick;
    return rounded.toFixed(instrument.pricePrecision);
  };

  const ensureProtectiveDecisionCard = (stopLoss?: number, takeProfit?: number, reason = "protective_levels_attached_to_order", draft = decision, preserveBackfill = false): string | undefined => {
    if (!currentBar || (stopLoss == null && takeProfit == null)) return undefined;
    if (reason === "protective_levels_attached_to_order" && !hasDecisionPlanContent(draft)) {
      const existing = decisionSubmissions.find(item => !item.backfilled && item.barTimestamp === currentBar.timestamp
        && decisionProtectionMatches(item.decision, stopLoss == null ? "" : protectionPriceText(stopLoss), takeProfit == null ? "" : protectionPriceText(takeProfit)));
      if (existing) return existing.id;
    }
    const base = reason === "protective_levels_attached_to_order" ? decisionForEntry(draft, decisionSubmissions, currentBar.timestamp) : draft;
    const linkedDecision: Decision = { ...base, stop: stopLoss == null ? base.stop : protectionPriceText(stopLoss), target: takeProfit == null ? base.target : protectionPriceText(takeProfit), reasons: [...base.reasons] };
    if (reason !== "protective_levels_attached_to_order") {
      if (preserveBackfill && decisionTarget) setDecisionDraftBeforeBackfill(linkedDecision);
      else setDecision(linkedDecision);
    }
    const incoming: DecisionSubmission = { id: createUuid(), barTimestamp: currentBar.timestamp, cursor, referencePrice: currentBar.close, decision: linkedDecision, submittedAt: new Date().toISOString(), autoGenerated: true };
    const result = ensureProtectiveDecisionRecord(decisionSubmissions, incoming);
    if (!result.changed) return result.saved.id;
    setDecisionSubmissions(items => ensureProtectiveDecisionRecord(items, incoming).records);
    appendEvent("decision_auto_submitted", { submissionId: result.saved.id, cursor, referencePrice: currentBar.close, decision: linkedDecision, reason, updated: decisionSubmissions.some(item => item.id === result.saved.id) }, currentBar.timestamp);
    return result.saved.id;
  };

  const applyDraftProtectionPrice = (kind: PriceSelectionMode, rawPrice: number, draft = decision, preserveBackfill = false) => {
    if (!Number.isFinite(rawPrice) || rawPrice <= 0) return false;
    const value = protectionPriceText(rawPrice);
    if (decisionTarget && !preserveBackfill && kind !== "entry-trigger") {
      setDecision(current => ({ ...current, [kind === "stop-loss" ? "stop" : "target"]: value }));
      setProtectionPriceSelection(null);
      setSaveState("计划保护价已更新 · 保存后生效");
      return true;
    }
    if (kind === "stop-loss") {
      setOrderStopLoss(value);
      if (!preserveBackfill || !decisionTarget) setDecision((current) => ({ ...current, stop: value }));
    } else if (kind === "take-profit") {
      setOrderTakeProfit(value);
      if (!preserveBackfill || !decisionTarget) setDecision((current) => ({ ...current, target: value }));
    } else {
      setOrderTriggerPrice(value);
    }
    setProtectionPriceSelection(null);
    setRuleNotice("");
    if (kind === "stop-loss" || kind === "take-profit") {
      ensureProtectiveDecisionCard(
        kind === "stop-loss" ? Number(value) : undefined,
        kind === "take-profit" ? Number(value) : undefined,
        "protective_level_selected_on_chart",
        draft,
        preserveBackfill,
      );
      appendEvent("protective_level_selected", { kind, price: Number(value), source: "chart" });
    } else {
      appendEvent("entry_trigger_selected", { price: Number(value), source: "chart" });
    }
    return true;
  };

  const clearDraftProtectionPrice = (kind: ProtectionPriceKind) => {
    if (kind === "stop-loss") {
      setOrderStopLoss("");
      setDecision((current) => ({ ...current, stop: "" }));
    } else {
      setOrderTakeProfit("");
      setDecision((current) => ({ ...current, target: "" }));
    }
    if (protectionPriceSelection === kind) setProtectionPriceSelection(null);
    appendEvent("protective_level_cleared", { kind });
  };

  const moveProtectionLine = (line: ProtectionLine, rawPrice: number | null) => {
    if (line.kind === "opening-gap-threshold") {
      if (rawPrice == null) return false;
      if (!currentBar || openingGapMode === "off" || (!liveMode && trainingComplete)) return false;
      const threshold = openingGapThresholdFromPrice(currentBar.close, rawPrice, {
        mode: openingGapMode,
        unit: effectiveOpeningGapUnit,
      });
      if (threshold == null) {
        setRuleNotice(openingGapMode === "high"
          ? "高开不买阈值线必须高于当前最后价"
          : "低开不买阈值线必须低于当前最后价");
        return false;
      }
      setOpeningGapThreshold(threshold);
      setOpeningGapThresholdInput(threshold.toFixed(OPENING_GAP_THRESHOLD_DECIMALS));
      rememberOrderEntryPreference({ openingGapThreshold: threshold });
      setRuleNotice("");
      appendEvent("opening_gap_threshold_moved", { mode: openingGapMode, unit: effectiveOpeningGapUnit, threshold });
      return true;
    }
    if (line.source === "draft") {
      if (rawPrice == null || !line.movable || line.price !== effectiveOrderStop || protectionCommandRunning || protectionPriceSelection) return false;
      const price = Number(protectionPriceText(rawPrice));
      if (!(price > 0) || price === line.price) return false;
      return applyDraftProtectionPrice(line.kind, price, currentEntryDecision, true);
    }
    if (!currentBar || (!line.positionId && !line.orderId) || protectionCommandLock.current || (!liveMode && trainingComplete)) return false;
    const position = line.orderId ? pendingOrders.find(item => item.id === line.orderId && item.action === "open") : openPositions.find((item) => item.id === line.positionId);
    if (!position) return false;
    const value = rawPrice == null ? null : Number(protectionPriceText(rawPrice));
    const previous = line.kind === "stop-loss" ? position.stopLoss : position.takeProfit;
    const stopLoss = line.kind === "stop-loss" ? value : position.stopLoss;
    let takeProfit = line.kind === "take-profit" ? value : position.takeProfit;
    if (line.orderId && (position.side === "buy" || position.side === "sell")) {
      const reference = position.orderType === "market" || position.orderType == null ? currentBar.close : Number(position.triggerPrice);
      const rule = appSettingsRef.current.riskRewardDiscipline;
      if (line.kind === "stop-loss") takeProfit = resolveOrderTakeProfit(rule, { side: position.side, entryPrice: reference, stopLoss, takeProfit, tick: marketRules.priceTick });
      const error = (value == null || !("triggerPrice" in position) ? "" : entryProtectionError(position.side, reference, stopLoss, takeProfit))
        || checkOrderRiskReward(rule, { side: position.side, entryPrice: reference, stopLoss, takeProfit, tick: marketRules.priceTick }, hideTaskPrice)?.message;
      if (error) { setRuleNotice(error); return false; }
    }
    if (value != null && !line.orderId && line.kind === "stop-loss") {
      const onRiskSide = position.side === "long" ? value < currentBar.close : value > currentBar.close;
      if (!onRiskSide) {
        setRuleNotice(position.side === "long"
          ? "多头止损必须低于当前价"
          : "空头止损必须高于当前价");
        return false;
      }
    } else if (value != null && !line.orderId) {
      const onProfitSide = position.side === "long" ? value > currentBar.close : value < currentBar.close;
      if (!onProfitSide) {
        setRuleNotice(position.side === "long" ? "多头止盈必须高于当前价" : "空头止盈必须低于当前价");
        return false;
      }
    }
    if (liveMode) {
      const currentLivePortfolio = livePortfoliosRef.current.find((item) => item.instrumentId === instrument.id);
      const currentLiveAccount = currentLivePortfolio?.accountId
        ? liveAccountsRef.current.find((item) => item.id === currentLivePortfolio.accountId)
        : undefined;
      if (currentLivePortfolio && currentLiveAccount) {
        const protectionCommand = normalizeTradingCommand({
          commandId: createUuid(),
          type: "modify-protection",
          environment: "live",
          accountId: currentLiveAccount.id,
          market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
          instrumentId: instrument.id,
          timestamp: currentBar.timestamp,
          observedAccountVersion: currentLiveAccount.version,
          ...(line.orderId ? { orderId: position.id } : { positionId: position.id }),
          stopLoss: stopLoss ?? null,
          takeProfit: takeProfit ?? null,
          marketRuleId: marketRules.id,
          marketRuleVersion: marketRules.version,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        });
        setSaveState("正在提交保护价修改命令…");
        protectionCommandLock.current = true; setProtectionCommandRunning(true);
        void liveGateway.postCommand({
          ...protectionCommand,
          observedMarketRevision: currentLivePortfolio.lastProcessedRevision ?? null,
        }).then((payload) => {
          const result = payload as { account?: LiveAccountRecord; portfolios?: unknown[] };
          const updatedRaw = result.portfolios?.find((item) => (
            item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId === instrument.id
          ));
          if (!updatedRaw || !result.account) throw new Error("保护价命令返回的账户快照不完整");
          const updatedPortfolio = updatedRaw as LivePortfolioRecord;
          const nextPortfolios = livePortfoliosRef.current.map((item) => item.instrumentId === instrument.id
            ? { ...item, ...updatedPortfolio, id: instrument.id, instrumentId: instrument.id }
            : item);
          const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id ? result.account! : item);
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = { accounts: nextAccounts, portfolios: nextPortfolios, watchlist: liveWatchlistRef.current };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          setPositions(updatedPortfolio.positions ?? []);
          setPendingOrders(updatedPortfolio.pendingOrders ?? []);
          setExecutions(updatedPortfolio.executions ?? []);
          setOrderRejections(updatedPortfolio.orderRejections ?? []);
          setRuleNotice("");
          setSaveState("保护价已更新");
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "保护价修改失败，请刷新账户后重试");
          setSaveState("保护价未更新");
        }).finally(() => { protectionCommandLock.current = false; setProtectionCommandRunning(false); });
        return true;
      }
      if (currentLivePortfolio?.accountId) {
        setRuleNotice("实时模拟账户正在恢复，请刷新账户后重试");
        return false;
      }
      setRuleNotice("当前标的尚未关联可交易的实时模拟账户，无法修改保护价");
      setSaveState("保护价未更新");
      return false;
    }
    const protectionCommand = normalizeTradingCommand({
      commandId: createUuid(),
      type: "modify-protection",
      environment: "training",
      accountId: `training:${sessionId}`,
      market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
      instrumentId: instrument.id,
      timestamp: currentBar.timestamp,
      observedAccountVersion: eventSequenceRef.current,
      ...(line.orderId ? { orderId: position.id } : { positionId: position.id }),
      stopLoss: stopLoss ?? null,
      takeProfit: takeProfit ?? null,
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
    });
    let nextQty: number | undefined;
    if (line.orderId) {
      try {
        const updated = modifyProtectionFromTradingCommand(pendingOrders, protectionCommand, "order").map(order => {
          if (order.id !== line.orderId || line.kind !== "stop-loss" || order.sizingMode !== "risk-percent") return order;
          const resized = reserveEditedOrder(order, availableBuyingPower, riskBalance);
          nextQty = resized.qty;
          return resized;
        });
        setPendingOrders(updated);
        if (line.kind === "stop-loss" && activeEmaOrder?.id === line.orderId) {
          setEmaOrderRun(run => run && run.id === line.orderId
            ? { ...run, entry: { ...run.entry, template: { ...run.entry.template, stopLoss: value ?? undefined,
              ...(appSettingsRef.current.riskRewardDiscipline.enabled ? { takeProfit: takeProfit ?? undefined } : {}) } } }
            : run);
        }
      } catch (error) {
        setRuleNotice(error instanceof Error ? error.message : "挂单止损未更新");
        return false;
      }
    } else setPositions(modifyProtectionFromTradingCommand(positions, protectionCommand));
    setRuleNotice("");
    appendEvent(line.kind === "stop-loss" ? "trailing_stop_moved" : "take_profit_moved", {
      positionId: position.id,
      previousPrice: previous,
      nextPrice: value,
      side: position.side,
      initialRisk: "initialRisk" in position ? position.initialRisk : undefined,
      ...(nextQty == null ? {} : { previousQty: position.qty, nextQty }),
      command: protectionCommand,
    }, currentBar.timestamp);
    setSaveState(value == null ? "保护价已移除 · 将自动保存" : line.kind === "stop-loss" ? "移动止损已更新 · 将自动保存" : "止盈已更新 · 将自动保存");
    return true;
  };

  const removeProtectionPrice = (id: string, target: "position" | "order", kind: ProtectionPriceKind) => moveProtectionLine({
    id: `${id}:${kind}`, kind, price: 0, timestamp: currentBar?.timestamp ?? 0, label: "保护价", movable: true, source: "position",
    ...(target === "order" ? { orderId: id } : { positionId: id }),
  }, null);

  const applyLiveOrderResult = (payload: unknown) => {
    const result = payload as { account?: LiveAccountRecord; portfolios?: LivePortfolioRecord[] };
    const updated = result.portfolios?.find(item => item.instrumentId === instrument.id);
    if (!updated || !result.account) throw new Error("交易命令返回的账户快照不完整");
    const portfolios = livePortfoliosRef.current.map(item => item.instrumentId === instrument.id ? { ...item, ...updated, id: instrument.id, instrumentId: instrument.id } : item);
    const accounts = liveAccountsRef.current.map(item => item.id === result.account!.id ? result.account! : item);
    livePortfoliosRef.current = portfolios; liveAccountsRef.current = accounts;
    liveStatePersistedRef.current = { accounts, portfolios, watchlist: liveWatchlistRef.current };
    setLivePortfolios(portfolios); setLiveAccounts(accounts);
    if (activeOrderInstrumentRef.current === instrument.id) {
      setPositions(updated.positions ?? []); setPendingOrders(updated.pendingOrders ?? []);
      setExecutions(updated.executions ?? []); setOrderRejections(updated.orderRejections ?? []);
    }
  };

  const movePendingOrderPrice = (line: ProtectionLine, rawPrice: number) => {
    if (!currentBar || protectionCommandLock.current || loading || (!liveMode && trainingComplete)) return false;
    const order = pendingOrders.find(item => item.id === line.orderId && item.action === "open");
    if (!order || (order.orderType !== "limit" && order.orderType !== "stop")) { setRuleNotice("挂单已成交或撤销，请重新选择"); return false; }
    try {
      const price = Number(protectionPriceText(rawPrice));
      const { command, portfolio, account, orders, updatedOrder } = preparePendingOrderPriceChange(pendingOrders, order, price, line.price, cursor, availableBuyingPower, riskBalance);
      if (liveMode) {
        if (!portfolio || !account) throw new Error("账户正在恢复，请重新读取后修改");
        protectionCommandLock.current = true; setProtectionCommandRunning(true); setSaveState("正在修改挂单价格…");
        void liveGateway.postCommand({ ...command, observedMarketRevision: portfolio.lastProcessedRevision ?? null }).then(payload => {
          applyLiveOrderResult(payload); setRuleNotice(""); setSaveState("挂单价格已更新");
        }).catch(error => setRuleNotice(error instanceof Error ? error.message : "挂单价格未修改，请重新读取后重试"))
          .finally(() => { protectionCommandLock.current = false; setProtectionCommandRunning(false); });
      } else {
        setPendingOrders(orders);
        if (activeEmaOrder?.id === order.id) {
          setEmaOrderRun(null);
          setEmaOrderStatus("已手动改价，EMA 跟踪已停止。");
        }
        appendEvent("order_modified", { orderId: order.id, previousPrice: order.triggerPrice, nextPrice: price, previousQty: order.qty, nextQty: updatedOrder.qty, command });
        setRuleNotice(""); setSaveState("挂单价格已更新 · 将自动保存");
      }
      return true;
    } catch (error) {
      rejectOrderAttempt({ ok: false, code: "invalid_pending_modification", message: error instanceof Error ? error.message : "挂单价格未修改，请重新选择" }, { orderId: order.id, action: "modify" });
      return false;
    }
  };

  const queueOpenOrder = (side: "buy" | "sell", chartOrder?: { orderType: "limit" | "stop"; triggerPrice: number; onQueued?: (order: PendingOrder) => void }) => {
    const entryDraft = currentEntryDecision;
    let qty = orderQty;
    if (invalidFixedOrderQty) {
      setRuleNotice("请输入有效的下单数量。");
      return false;
    }
    if (!currentBar || (positionSizeMode !== "risk-percent" && qty <= 0)
      || (!liveMode && (cursor >= (trainingTask?.endCursor ?? bars.length - 1) || trainingComplete))) return;
    const selectedOrderType: OrderType = chartOrder?.orderType ?? orderType;
    const triggerPrice = selectedOrderType === "market" ? undefined : chartOrder?.triggerPrice ?? Number(orderTriggerPrice);
    if (selectedOrderType !== "market" && (!Number.isFinite(triggerPrice) || Number(triggerPrice) <= 0)) {
      rejectOrderAttempt({
        ok: false,
        code: "invalid_trigger_price",
        message: `${orderTypeLabel(selectedOrderType)}触发价必须大于 0`,
      }, { action: "open", side, qty, orderType: selectedOrderType });
      return;
    }
    const decisionTargetPrice = Number(entryDraft.target);
    const enteredTarget = Number(orderTakeProfit);
    const stopLoss = effectiveOrderStop ?? inheritedStopFor(side, triggerPrice ?? currentBar.close, selectedOrderType);
    const requestedTakeProfit = Number.isFinite(enteredTarget) && enteredTarget > 0
      ? enteredTarget
      : Number.isFinite(decisionTargetPrice) && decisionTargetPrice > 0 ? decisionTargetPrice : undefined;
    const checked = checkOpeningOrder({
      side, qty, selectedOrderType, triggerPrice, stopLoss, takeProfit: requestedTakeProfit, entryDraft, barIndex: cursor,
      positionSizeMode, riskPercent, availableBuyingPower, balanceForRisk: riskBalance,
      riskProfile: liveMode && currentLiveExecutionAccount ? currentLiveExecutionAccount.executionProfile : executionProfile,
    });
    if (!checked) return;
    qty = checked.qty;
    const { expectedEntry, takeProfit, riskSizing, disciplineWarning, activeExecutionProfile, orderEconomics, reservedCash, reservedMargin } = checked;
    const protectiveDecisionId = !liveMode
      ? ensureProtectiveDecisionCard(stopLoss, takeProfit, "protective_levels_attached_to_order", entryDraft)
      : undefined;
    const decisionSubmissionId = protectiveDecisionId
      ?? latestEntryDecisionId(decisionSubmissions, currentBar.timestamp);
    const tradingCommandMarket = tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market);
    const liveCommandMarket = tradingCommandMarketFor(instrument.market, instrument.id, instrument.market);
    const currentLivePortfolio = liveMode
      ? livePortfoliosRef.current.find((item) => item.instrumentId === instrument.id)
      : undefined;
    const currentLiveAccount = liveMode
      ? currentLivePortfolio?.accountId
        ? liveAccountsRef.current.find((item) => item.id === currentLivePortfolio.accountId)
        : currentLivePortfolio
          ? undefined
          : liveAccountsRef.current.find((item) => item.market === liveCommandMarket && item.status !== "archived")
      : undefined;
    const defaultLiveAccountId = liveMode ? liveAccountIdForMarket(liveCommandMarket) : undefined;
    const commandAccountId = !liveMode
      ? `training:${sessionId}`
      : currentLiveAccount?.id
        ?? (liveAccountsRef.current.some((item) => item.id === defaultLiveAccountId)
          ? `${defaultLiveAccountId}:${createUuid()}`
          : defaultLiveAccountId!);
    const orderId = createUuid();
    const positionId = createUuid();
    const orderCommand = normalizeTradingCommand({
      commandId: orderId,
      type: "submit-order",
      environment: liveMode ? "live" : "training",
      accountId: commandAccountId,
      market: tradingCommandMarket,
      instrumentId: instrument.id,
      timestamp: currentBar.timestamp,
      observedAccountVersion: currentLiveAccount?.version ?? eventSequenceRef.current,
      orderId,
      positionId,
      side,
      qty,
      orderType: selectedOrderType,
      triggerPrice: triggerPrice ?? null,
      stopLoss: stopLoss ?? null,
      takeProfit: takeProfit ?? null,
      sizingMode: positionSizeMode,
      riskPercent: riskSizing?.riskBudget ? riskPercent : null,
      riskBudget: riskSizing?.riskBudget ?? null,
      openingGapMode,
      openingGapUnit: effectiveOpeningGapUnit,
      openingGapThreshold,
      openingGapReferencePrice: currentBar.close,
      decisionSubmissionId: decisionSubmissionId ?? null,
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
    });
    const priceBand = replayPriceBand(marketRules, bars, cursor, instrument.timezone, timeframe);
    const order: PendingOrder = {
      ...createOpenOrderFromTradingCommand(orderCommand),
      priceBand,
      reservedCash,
      reservedMargin: reservedMargin || undefined,
      instrumentEconomics: orderEconomics,
      engineVersion: EXECUTION_ENGINE_VERSION,
    };
    const consumeAcceptedStop = (accepted: PendingOrder | undefined) => {
      if (!accepted?.stopLoss || activeOrderInstrumentRef.current !== instrument.id) return;
      setOrderStopLoss(current => current === orderStopLoss ? consumeOrderStopDraft(current, accepted.stopLoss) : current);
      const clearPlanStop = (current: Decision | null) =>
        current && current === entryDraft && consumeOrderStopDraft(current.stop, accepted.stopLoss) !== current.stop
          ? { ...current, stop: "" } : current;
      setDecision(current => clearPlanStop(current) ?? current);
      setDecisionDraftBeforeBackfill(clearPlanStop);
    };
    if (liveMode) {
      setRuleNotice(disciplineWarning);
      if (currentLivePortfolio?.accountId && currentLiveAccount) {
        setSaveState("正在提交实时交易命令…");
        void liveGateway.postCommand({
          ...orderCommand,
          type: "submit-order",
          environment: "live",
          accountId: currentLiveAccount.id,
          market: liveCommandMarket,
          instrumentId: instrument.id,
          timestamp: currentBar.timestamp,
          observedAccountVersion: currentLiveAccount.version,
          observedMarketRevision: currentLivePortfolio.lastProcessedRevision ?? null,
          orderId: order.id,
          positionId: order.positionId,
          side: order.side,
          qty: order.qty,
          orderType: order.orderType,
          triggerPrice: order.triggerPrice ?? null,
          stopLoss: order.stopLoss ?? null,
          takeProfit: order.takeProfit ?? null,
          sizingMode: order.sizingMode,
          riskPercent: order.riskPercent ?? null,
          riskBudget: order.riskBudget ?? null,
          openingGapMode: order.openingGapMode,
          openingGapUnit: order.openingGapUnit,
          openingGapThreshold: order.openingGapThreshold ?? null,
          decisionSubmissionId: order.decisionSubmissionId ?? null,
          marketRuleId: order.ruleId ?? marketRules.id,
          marketRuleVersion: order.ruleVersion ?? marketRules.version,
          executionProfile: activeExecutionProfile,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        }).then((payload) => {
          const result = payload as {
            account?: LiveAccountRecord;
            portfolios?: unknown[];
          };
          const updatedRaw = result.portfolios?.find((item) => (
            item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId === instrument.id
          ));
          if (!updatedRaw || !result.account) throw new Error("交易命令返回的账户快照不完整");
          const updatedPortfolio = updatedRaw as LivePortfolioRecord;
          const nextPortfolios = livePortfoliosRef.current.map((item) => item.instrumentId === instrument.id
            ? { ...item, ...updatedPortfolio, id: instrument.id, instrumentId: instrument.id }
            : item);
          const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id
            ? result.account!
            : item);
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = {
            accounts: nextAccounts,
            portfolios: nextPortfolios,
            watchlist: liveWatchlistRef.current,
          };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          setPositions(updatedPortfolio.positions ?? []);
          setPendingOrders(updatedPortfolio.pendingOrders ?? []);
          setExecutions(updatedPortfolio.executions ?? []);
          setOrderRejections(updatedPortfolio.orderRejections ?? []);
          consumeAcceptedStop(updatedPortfolio.pendingOrders?.find(item => item.id === order.id));
          appendEvent("order_queued", {
            order: updatedPortfolio.pendingOrders?.find((item) => item.id === order.id) ?? order,
            marketRuleId: marketRules.id,
            marketRuleVersion: marketRules.version,
            tradingMode,
            initialCapital,
            engineVersion: EXECUTION_ENGINE_VERSION,
            executionProfile: activeExecutionProfile,
            liveFillRule: "next_session_open",
            commandId: order.id,
          }, currentBar.timestamp);
          setOrderPanelTab("pending");
          setSaveState(selectedOrderType === "market"
            ? "实时模拟市价委托已挂出，下一交易日开盘成交"
            : `实时模拟${orderTypeLabel(selectedOrderType)}已挂出，下一交易日开盘价满足条件时成交`);
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "交易命令提交失败，请刷新账户后重试");
          setSaveState("交易命令未提交");
        });
      } else if (!currentLivePortfolio) {
        const defaults = liveAccountRuntimeDefaultsForMarket(appSettingsRef.current, liveCommandMarket);
        const commandType = currentLiveAccount ? "attach-portfolio" : "create-account";
        const accountId = commandAccountId;
        setSaveState("正在准备实时模拟账户并提交首笔委托…");
        void liveGateway.postCommand({
          ...orderCommand,
          type: commandType,
          environment: "live",
          accountId,
          market: liveCommandMarket,
          instrumentId: instrument.id,
          symbol: instrument.symbol,
          name: instrument.name,
          referencePrice: expectedEntry,
          scanTimestamp: liveContext?.timestamp ?? currentBar.timestamp,
          presetIds: liveContext?.presetIds ?? [],
          presetNames: liveContext?.presetNames ?? [],
          timestamp: currentBar.timestamp,
          observedAccountVersion: currentLiveAccount?.version ?? 0,
          positionId: order.positionId,
          orderId: order.id,
          side: order.side,
          qty: order.qty,
          orderType: order.orderType,
          triggerPrice: order.triggerPrice ?? null,
          stopLoss: order.stopLoss ?? null,
          takeProfit: order.takeProfit ?? null,
          sizingMode: order.sizingMode,
          riskPercent: order.riskPercent ?? null,
          riskBudget: order.riskBudget ?? null,
          openingGapMode: order.openingGapMode,
          openingGapUnit: order.openingGapUnit,
          openingGapThreshold: order.openingGapThreshold ?? null,
          decisionSubmissionId: order.decisionSubmissionId ?? null,
          marketRuleId: order.ruleId ?? marketRules.id,
          marketRuleVersion: order.ruleVersion ?? marketRules.version,
          tradingMode: defaults.tradingMode,
          initialCapital: defaults.tradingMode === "capital" ? defaults.initialCapital : null,
          riskCapital: defaults.tradingMode === "return" ? defaults.initialCapital : null,
          displayName: liveAccountNameForMarket(liveCommandMarket),
          fxAccountConfig: appSettingsRef.current.fxAccountConfig,
          executionProfile: activeExecutionProfile,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        }).then((payload) => {
          const result = payload as { account?: LiveAccountRecord; portfolios?: unknown[] };
          const updatedRaw = result.portfolios?.find((item) => (
            item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId === instrument.id
          ));
          if (!updatedRaw || !result.account) throw new Error("首笔委托返回的账户快照不完整");
          const updatedPortfolio = updatedRaw as LivePortfolioRecord;
          const nextPortfolios = [
            ...livePortfoliosRef.current.filter((item) => item.instrumentId !== instrument.id),
            { ...updatedPortfolio, id: instrument.id, instrumentId: instrument.id },
          ];
          const nextAccounts = [
            ...liveAccountsRef.current.filter((item) => item.id !== result.account!.id),
            result.account,
          ];
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = { accounts: nextAccounts, portfolios: nextPortfolios, watchlist: liveWatchlistRef.current };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          setPositions(updatedPortfolio.positions ?? []);
          setPendingOrders(updatedPortfolio.pendingOrders ?? []);
          setExecutions(updatedPortfolio.executions ?? []);
          setOrderRejections(updatedPortfolio.orderRejections ?? []);
          consumeAcceptedStop(updatedPortfolio.pendingOrders?.find(item => item.id === order.id));
          appendEvent("order_queued", {
            order: updatedPortfolio.pendingOrders?.find((item) => item.id === order.id) ?? order,
            marketRuleId: marketRules.id,
            marketRuleVersion: marketRules.version,
            tradingMode: defaults.tradingMode,
            initialCapital: defaults.initialCapital,
            engineVersion: EXECUTION_ENGINE_VERSION,
            executionProfile: activeExecutionProfile,
            liveFillRule: "next_session_open",
            commandId: order.id,
          }, currentBar.timestamp);
          setOrderPanelTab("pending");
          setSaveState(selectedOrderType === "market"
            ? "实时模拟市价委托已挂出，下一交易日开盘成交"
            : `实时模拟${orderTypeLabel(selectedOrderType)}已挂出，下一交易日开盘价满足条件时成交`);
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "首笔委托提交失败，请刷新账户后重试");
          setSaveState("首笔委托未提交");
        });
      } else if (currentLivePortfolio.accountId) {
        setRuleNotice("实时模拟账户正在恢复，请刷新账户后重试");
        setSaveState("交易命令未提交");
        return false;
      } else {
        setRuleNotice(currentLivePortfolio?.accountId
          ? "实时模拟账户正在恢复，请刷新账户后重试"
          : "当前标的尚未关联可交易的实时模拟账户，无法下单");
        setSaveState("交易命令未提交");
        return false;
      }
      return true;
    }
    setPendingOrders((items) => [...items, order]);
    chartOrder?.onQueued?.(order);
    if (protectiveDecisionId) {
      setDecision(current => current === entryDraft ? draftAfterDecisionSaved(current, entryDraft) : current);
      setDecisionDraftBeforeBackfill(current => current === entryDraft ? draftAfterDecisionSaved(current, entryDraft) : current);
    }
    consumeAcceptedStop(order);
    setRuleNotice(disciplineWarning);
    appendEvent("order_queued", {
      order,
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
      tradingMode,
      initialCapital,
      engineVersion: EXECUTION_ENGINE_VERSION,
      executionProfile: activeExecutionProfile,
    });
    setOrderPanelTab("pending");
    setSaveState("有未保存更改");
    return true;
  };

  const queueClosePosition = (positionId: string) => {
    if (!currentBar || (!liveMode && (cursor >= (trainingTask?.endCursor ?? bars.length - 1) || trainingComplete))) return;
    const position = openPositions.find((item) => item.id === positionId);
    if (!position || pendingOrders.some((order) => order.action === "close" && order.positionId === positionId)) return;
    const validation = validateCloseOrder(marketRules, position, currentBar.timestamp, instrument.timezone);
    if (!validation.ok) {
      rejectOrderAttempt(validation, { action: "close", positionId, position });
      return;
    }
    const liveMarket = tradingCommandMarketFor(instrument.market, instrument.id, instrument.market);
    const currentLivePortfolio = liveMode
      ? livePortfoliosRef.current.find((item) => item.instrumentId === instrument.id)
      : undefined;
    const currentLiveAccount = currentLivePortfolio?.accountId
      ? liveAccountsRef.current.find((item) => item.id === currentLivePortfolio.accountId)
      : undefined;
    const closeOrderId = createUuid();
    const closeCommand = normalizeTradingCommand({
      commandId: closeOrderId,
      type: "close-position",
      environment: liveMode ? "live" : "training",
      accountId: currentLiveAccount?.id ?? (liveMode ? liveAccountIdForMarket(liveMarket) : `training:${sessionId}`),
      market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
      instrumentId: instrument.id,
      timestamp: currentBar.timestamp,
      observedAccountVersion: currentLiveAccount?.version ?? eventSequenceRef.current,
      orderId: closeOrderId,
      positionId,
      qty: position.qty,
      orderType: "market",
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
    });
    const priceBand = replayPriceBand(marketRules, bars, cursor, instrument.timezone, timeframe);
    const order: PendingOrder = {
      ...createCloseOrderFromTradingCommand(closeCommand, position),
      priceBand,
      engineVersion: EXECUTION_ENGINE_VERSION,
    };
    if (liveMode) {
      setRuleNotice("");
      if (currentLivePortfolio && currentLiveAccount) {
        setSaveState("正在提交实时交易命令…");
        void liveGateway.postCommand({
          ...closeCommand,
          type: "close-position",
          environment: "live",
          accountId: currentLiveAccount.id,
          market: liveMarket,
          observedAccountVersion: currentLiveAccount.version,
          observedMarketRevision: currentLivePortfolio.lastProcessedRevision ?? null,
          orderId: order.id,
          positionId,
          qty: order.qty,
          orderType: order.orderType,
          marketRuleId: order.ruleId,
          marketRuleVersion: order.ruleVersion,
          executionProfile: executionProfile,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        }).then((payload) => {
          const result = payload as { account?: LiveAccountRecord; portfolios?: unknown[] };
          const updatedRaw = result.portfolios?.find((item) => (
            item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId === instrument.id
          ));
          if (!updatedRaw || !result.account) throw new Error("交易命令返回的账户快照不完整");
          const updatedPortfolio = updatedRaw as LivePortfolioRecord;
          const nextPortfolios = livePortfoliosRef.current.map((item) => item.instrumentId === instrument.id
            ? { ...item, ...updatedPortfolio, id: instrument.id, instrumentId: instrument.id }
            : item);
          const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id
            ? result.account!
            : item);
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = { accounts: nextAccounts, portfolios: nextPortfolios, watchlist: liveWatchlistRef.current };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          setPositions(updatedPortfolio.positions ?? []);
          setPendingOrders(updatedPortfolio.pendingOrders ?? []);
          setExecutions(updatedPortfolio.executions ?? []);
          setOrderRejections(updatedPortfolio.orderRejections ?? []);
          appendEvent("order_queued", {
            order: updatedPortfolio.pendingOrders?.find((item) => item.id === order.id) ?? order,
            position,
            marketRuleId: marketRules.id,
            marketRuleVersion: marketRules.version,
            liveFillRule: "next_session_open",
            commandId: order.id,
          }, currentBar.timestamp);
          setOrderPanelTab("pending");
          setSaveState("平仓委托已挂出，下一交易日开盘成交");
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "交易命令提交失败，请刷新账户后重试");
          setSaveState("交易命令未提交");
        });
      } else {
        setRuleNotice(currentLivePortfolio?.accountId
          ? "实时模拟账户正在恢复，请刷新账户后重试"
          : "当前标的尚未关联可交易的实时模拟账户，无法平仓");
        setSaveState("交易命令未提交");
      }
      return;
    }
    setPendingOrders((items) => [...items, order]);
    setRuleNotice("");
    appendEvent("order_queued", {
      order,
      position,
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
    });
    setSaveState("有未保存更改");
  };

  const queueCloseNextSession = (positionId: string) => {
    if (!currentBar || (!liveMode && trainingComplete)) return;
    if (liveMode) {
      const position = openPositions.find((item) => item.id === positionId);
      if (!position || pendingOrders.some((order) => order.action === "close" && order.positionId === positionId)) return;
      // A locked A-share lot cannot be sold on the current session, but it
      // can still be queued now for the next session's opening auction.
      setRuleNotice("");
      const currentLivePortfolio = livePortfoliosRef.current.find((item) => item.instrumentId === instrument.id);
      const currentLiveAccount = currentLivePortfolio?.accountId
        ? liveAccountsRef.current.find((item) => item.id === currentLivePortfolio.accountId)
        : undefined;
      const orderId = createUuid();
      const liveMarket = tradingCommandMarketFor(instrument.market, instrument.id, instrument.market);
      const closeCommand = normalizeTradingCommand({
        commandId: orderId,
        type: "close-position",
        environment: "live",
        accountId: currentLiveAccount?.id ?? liveAccountIdForMarket(liveMarket),
        market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
        instrumentId: instrument.id,
        timestamp: currentBar.timestamp,
        observedAccountVersion: currentLiveAccount?.version ?? eventSequenceRef.current,
        orderId,
        positionId,
        qty: position.qty,
        orderType: "market",
        marketRuleId: marketRules.id,
        marketRuleVersion: marketRules.version,
      });
      const order: PendingOrder = {
        ...createCloseOrderFromTradingCommand(closeCommand, position),
        priceBand: replayPriceBand(marketRules, bars, cursor, instrument.timezone, timeframe),
        engineVersion: EXECUTION_ENGINE_VERSION,
      };
      if (currentLivePortfolio && currentLiveAccount) {
        setSaveState("正在提交实时交易命令…");
        void liveGateway.postCommand({
          ...closeCommand,
          type: "close-position",
          environment: "live",
          accountId: currentLiveAccount.id,
          market: liveMarket,
          observedAccountVersion: currentLiveAccount.version,
          observedMarketRevision: currentLivePortfolio.lastProcessedRevision ?? null,
          orderId: order.id,
          positionId,
          qty: order.qty,
          orderType: order.orderType,
          marketRuleId: order.ruleId,
          marketRuleVersion: order.ruleVersion,
          executionProfile: executionProfile,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        }).then((payload) => {
          const result = payload as { account?: LiveAccountRecord; portfolios?: unknown[] };
          const updatedRaw = result.portfolios?.find((item) => (
            item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId === instrument.id
          ));
          if (!updatedRaw || !result.account) throw new Error("交易命令返回的账户快照不完整");
          const updatedPortfolio = updatedRaw as LivePortfolioRecord;
          const nextPortfolios = livePortfoliosRef.current.map((item) => item.instrumentId === instrument.id
            ? { ...item, ...updatedPortfolio, id: instrument.id, instrumentId: instrument.id }
            : item);
          const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id
            ? result.account!
            : item);
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = { accounts: nextAccounts, portfolios: nextPortfolios, watchlist: liveWatchlistRef.current };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          setPositions(updatedPortfolio.positions ?? []);
          setPendingOrders(updatedPortfolio.pendingOrders ?? []);
          setExecutions(updatedPortfolio.executions ?? []);
          setOrderRejections(updatedPortfolio.orderRejections ?? []);
          appendEvent("order_queued", {
            order: updatedPortfolio.pendingOrders?.find((item) => item.id === order.id) ?? order,
            position,
            marketRuleId: marketRules.id,
            marketRuleVersion: marketRules.version,
            liveFillRule: "next_session_open",
            deferredBecause: "t_plus_one_locked",
            commandId: order.id,
          }, currentBar.timestamp);
          setOrderPanelTab("pending");
          setSaveState("已挂出次日开盘平仓委托，可在成交前撤单");
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "交易命令提交失败，请刷新账户后重试");
          setSaveState("交易命令未提交");
        });
        return;
      }
      setRuleNotice(currentLivePortfolio?.accountId
        ? "实时模拟账户正在恢复，请刷新账户后重试"
        : "当前标的尚未关联可交易的实时模拟账户，无法预约平仓");
      setSaveState("交易命令未提交");
      return;
    }
    const position = openPositions.find((item) => item.id === positionId);
    if (!position || pendingOrders.some((order) => order.action === "close" && order.positionId === positionId)) return;
    const targetIndex = findNextTradingSessionIndex(bars, cursor, instrument.timezone);
    const taskEndCursor = trainingTask?.endCursor ?? bars.length - 1;
    if (targetIndex < 0 || targetIndex > taskEndCursor) {
      setRuleNotice("本次训练结束前没有可用的下一交易日开盘，无法预约平仓");
      return;
    }
    const targetBar = bars[targetIndex];
    const validation = validateCloseOrder(marketRules, position, targetBar.timestamp, instrument.timezone);
    if (!validation.ok) {
      rejectOrderAttempt(validation, { action: "close_next_session", positionId, position });
      return;
    }
    const orderId = createUuid();
    const closeCommand = normalizeTradingCommand({
      commandId: orderId,
      type: "close-position",
      environment: "training",
      accountId: `training:${sessionId}`,
      market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
      instrumentId: instrument.id,
      timestamp: currentBar.timestamp,
      observedAccountVersion: eventSequenceRef.current,
      orderId,
      positionId,
      qty: position.qty,
      executeAtTimestamp: targetBar.timestamp,
      orderType: "market",
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
    });
    const order: PendingOrder = {
      ...createCloseOrderFromTradingCommand(closeCommand, position),
      engineVersion: EXECUTION_ENGINE_VERSION,
    };
    setPendingOrders((items) => [...items, order]);
    setRuleNotice(`已预约 ${trainingDateLabel(targetBar.timestamp)} 开盘平仓`);
    appendEvent("order_queued_for_next_session", {
      order,
      position,
      targetTimestamp: targetBar.timestamp,
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
    });
    setOrderPanelTab("pending");
    setSaveState("有未保存更改");
  };

  const queueCloseAll = () => {
    if (liveMode && currentBar) {
      const currentLivePortfolio = livePortfoliosRef.current.find((item) => item.instrumentId === instrument.id);
      const currentLiveAccount = currentLivePortfolio?.accountId
        ? liveAccountsRef.current.find((item) => item.id === currentLivePortfolio.accountId)
        : undefined;
      if (!currentLivePortfolio?.accountId || !currentLiveAccount) {
        setRuleNotice(currentLivePortfolio?.accountId
          ? "实时模拟账户正在恢复，请刷新账户后重试"
          : "当前标的尚未关联可交易的实时模拟账户，无法提交全平命令");
        setSaveState("交易命令未提交");
        return;
      }
      const canCloseAllNow = openPositions.every((position) => validateCloseOrder(
        marketRules,
        position,
        currentBar.timestamp,
        instrument.timezone,
      ).ok);
      if (currentLivePortfolio && currentLiveAccount && canCloseAllNow) {
        setSaveState("正在提交当前市场全部平仓命令…");
        void liveGateway.postCommand({
          commandId: createUuid(),
          type: "close-all",
          environment: "live",
          accountId: currentLiveAccount.id,
          market: tradingCommandMarketFor(instrument.market, instrument.id, instrument.market),
          timestamp: currentBar.timestamp,
          observedAccountVersion: currentLiveAccount.version,
          observedMarketRevision: currentLivePortfolio.lastProcessedRevision ?? null,
          marketRuleId: marketRules.id,
          marketRuleVersion: marketRules.version,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        }).then((payload) => {
          const result = payload as { account?: LiveAccountRecord; portfolios?: unknown[] };
          if (!result.account) throw new Error("全部平仓命令返回的账户快照不完整");
          const returned = new Map((result.portfolios ?? [])
            .filter((item): item is LivePortfolioRecord => Boolean(item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId))
            .map((item) => [item.instrumentId, item]));
          const nextPortfolios = livePortfoliosRef.current.map((item) => returned.get(item.instrumentId)
            ? { ...item, ...returned.get(item.instrumentId), id: item.instrumentId, instrumentId: item.instrumentId }
            : item);
          const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id ? result.account! : item);
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = { accounts: nextAccounts, portfolios: nextPortfolios, watchlist: liveWatchlistRef.current };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          const currentUpdated = returned.get(instrument.id);
          if (currentUpdated) {
            setPositions(currentUpdated.positions ?? []);
            setPendingOrders(currentUpdated.pendingOrders ?? []);
            setExecutions(currentUpdated.executions ?? []);
            setOrderRejections(currentUpdated.orderRejections ?? []);
          }
          setOrderPanelTab("pending");
          setSaveState("当前市场持仓已挂出平仓委托");
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "全部平仓命令提交失败，请刷新账户后重试");
          setSaveState("全部平仓命令未提交");
        });
        return;
      }
    }
    openPositionsAtCursor.forEach((position) => {
      const validation: RuleValidation = currentBar
        ? validateCloseOrder(marketRules, position, currentBar.timestamp, instrument.timezone)
        : { ok: false };
      if (validation.ok) queueClosePosition(position.id);
      else if (validation.code === "t_plus_one_locked") queueCloseNextSession(position.id);
    });
    setOrderPanelTab("pending");
  };

  const cancelPendingOrder = (orderId: string, options?: { pauseEma?: boolean }) => {
    const order = pendingOrders.find((item) => item.id === orderId);
    if (!order || protectionCommandLock.current) return false;
    if (liveMode) {
      const currentLivePortfolio = livePortfoliosRef.current.find((item) => item.instrumentId === instrument.id);
      const currentLiveAccount = currentLivePortfolio?.accountId
        ? liveAccountsRef.current.find((item) => item.id === currentLivePortfolio.accountId)
        : undefined;
      if (currentLivePortfolio && currentLiveAccount && order) {
        const commandId = createUuid();
        const cancelCommand = normalizeTradingCommand({
          commandId,
          type: "cancel-order",
          environment: "live",
          accountId: currentLiveAccount.id,
          market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
          instrumentId: instrument.id,
          timestamp: currentBar?.timestamp ?? currentLivePortfolio.latestTimestamp,
          observedAccountVersion: currentLiveAccount.version,
          orderId,
          executionProfileVersion: appSettingsRef.current.executionProfileVersion,
        });
        setSaveState("正在提交撤单命令…");
        protectionCommandLock.current = true; setProtectionCommandRunning(true);
        return liveGateway.postCommand({
          ...cancelCommand,
          observedMarketRevision: currentLivePortfolio.lastProcessedRevision ?? null,
        }).then((payload) => {
          const result = payload as { account?: LiveAccountRecord; portfolios?: unknown[] };
          const updatedRaw = result.portfolios?.find((item) => (
            item && typeof item === "object" && (item as { instrumentId?: unknown }).instrumentId === instrument.id
          ));
          if (!updatedRaw || !result.account) throw new Error("撤单命令返回的账户快照不完整");
          const updatedPortfolio = updatedRaw as LivePortfolioRecord;
          const nextPortfolios = livePortfoliosRef.current.map((item) => item.instrumentId === instrument.id
            ? { ...item, ...updatedPortfolio, id: instrument.id, instrumentId: instrument.id }
            : item);
          const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id
            ? result.account!
            : item);
          livePortfoliosRef.current = nextPortfolios;
          liveAccountsRef.current = nextAccounts;
          liveStatePersistedRef.current = { accounts: nextAccounts, portfolios: nextPortfolios, watchlist: liveWatchlistRef.current };
          setLivePortfolios(nextPortfolios);
          setLiveAccounts(nextAccounts);
          setPositions(updatedPortfolio.positions ?? []);
          setPendingOrders(updatedPortfolio.pendingOrders ?? []);
          setExecutions(updatedPortfolio.executions ?? []);
          setOrderRejections(updatedPortfolio.orderRejections ?? []);
          appendEvent("order_cancelled", { orderId, order, commandId }, currentBar?.timestamp);
          setSaveState("委托已撤销");
          return true;
        }).catch((error) => {
          setRuleNotice(error instanceof Error ? error.message : "撤单命令提交失败，请刷新账户后重试");
          setSaveState("撤单命令未提交");
          return false;
        }).finally(() => { protectionCommandLock.current = false; setProtectionCommandRunning(false); });
      }
      setRuleNotice(currentLivePortfolio?.accountId
        ? "实时模拟账户正在恢复，请刷新账户后重试"
        : "当前标的尚未关联可交易的实时模拟账户，无法撤单");
      setSaveState("撤单命令未提交");
      return;
    }
    const cancelCommand = normalizeTradingCommand({
      commandId: createUuid(),
      type: "cancel-order",
      environment: "training",
      accountId: `training:${sessionId}`,
      market: tradingCommandMarketFor(marketRules.market, instrument.id, instrument.market),
      instrumentId: instrument.id,
      timestamp: currentBar?.timestamp ?? order?.createdAt ?? 1,
      observedAccountVersion: eventSequenceRef.current,
      orderId,
    });
    setPendingOrders(orders => cancelPendingOrderFromTradingCommand(orders, cancelCommand));
    if (activeEmaOrder?.id === orderId) {
      setEmaOrderRun(null);
      setEmaOrderStatus(options?.pauseEma ? "已暂停，当前挂单已撤销。" : "已停止跟踪并撤单。");
    }
    appendEvent("order_cancelled", { orderId, order, command: cancelCommand, ...(options?.pauseEma && { reason: "ema_paused" }) });
    setSaveState("有未保存更改");
    return true;
  };

  const runLiveAccountCommand = (
    account: LiveAccountRecord,
    type: LiveAccountLifecycleType,
  ) => {
    if (liveAccountCommandRunningRef.current || livePriceRefreshRunningRef.current) return;
    const linkedPortfolios = livePortfoliosRef.current.filter((portfolio) => portfolio.accountId === account.id);
    const hasActivity = linkedPortfolios.some((portfolio) => (
      portfolio.pendingOrders.length > 0 || portfolio.positions.some((position) => position.status === "open")
    ));
    if (type === "reset-account" && hasActivity) {
      setLiveAccountCommandNotice({ message: "当前账户仍有待成交委托或持仓，请先处理后再重置。", error: true });
      return;
    }
    liveAccountCommandRunningRef.current = true;
    setLiveAccountCommandRunning(true);
    setLiveAccountCommandNotice({ message: type === "reset-account" ? "正在创建新的实时模拟账户…" : "正在更新实时模拟账户状态…", error: false });
    void (async () => {
      // A pending save may advance the shared version before the command.
      await liveStateSavePromiseRef.current;
      const latestAccount = liveAccountsRef.current.find(item => item.id === account.id) ?? account;
      const command = buildLiveAccountLifecycleCommand(latestAccount, type, appSettingsRef.current,
        createUuid(), `${account.id}:${createUuid()}`, currentBar?.timestamp ?? Date.now());
      const payload = await liveGateway.postCommand(command);
      const result = payload as { account?: LiveAccountRecord };
      if (!result.account) throw new Error("账户命令返回的账户快照不完整");
      if (type === "reset-account") {
        setLivePerformanceFilters({
          ...defaultLivePerformanceFilters,
          accountScope: result.account.id,
          market: result.account.market,
        });
        liveStateHydratedRef.current = false;
        setLiveStateReady(false);
        setLiveStateLoadNonce((nonce) => nonce + 1);
      } else {
        const nextAccounts = liveAccountsRef.current.map((item) => item.id === result.account!.id
          ? result.account!
          : item);
        liveAccountsRef.current = nextAccounts;
        const nextPortfolios = livePortfoliosRef.current.map(item => item.accountId === result.account!.id
          ? { ...item, accountVersion: result.account!.version }
          : item);
        livePortfoliosRef.current = nextPortfolios;
        liveStatePersistedRef.current = {
          ...liveStatePersistedRef.current,
          accounts: liveStatePersistedRef.current.accounts.map(item => item.id === result.account!.id ? result.account! : item),
        };
        setLiveAccounts(nextAccounts);
        setLivePortfolios(nextPortfolios);
      }
      const message = type === "switch-account"
        ? result.account!.executionSwitchState === "pending" ? "仍有旧待成交委托，已暂停并等待处理" : "账户已切换到统一执行版本"
        : type === "end-account" && result.account!.status === "ending"
          ? "账户待结束；请恢复交易并处理持仓或挂单，再结束账户。"
          : type === "end-account" ? "账户已归档，历史记录仍可查看"
            : type === "reset-account" ? "旧账户已保留，新账户已按最新设置创建"
              : type === "pause-account" ? "交易已暂停，持仓和挂单保留"
                : "交易已恢复";
      setLiveAccountCommandNotice({ message, error: false });
    })().catch((error) => {
      setLiveAccountCommandNotice({ message: error instanceof Error ? error.message : "账户状态更新失败，请重新读取后重试", error: true });
    }).finally(() => {
      liveAccountCommandRunningRef.current = false;
      setLiveAccountCommandRunning(false);
      setLiveStateSaveRetryNonce(nonce => nonce + 1);
    });
  };

  const startFreshTraining = (
    nextInstrumentId: string,
    nextTimeframe: string,
  ) => {
    nextTimeframe = replaySourceTimeframe(availableInstruments, nextInstrumentId, nextTimeframe);
    preemptStartupRandom();
    const targetMarket = availableInstruments.find((item) => item.id === nextInstrumentId)?.market
      ?? (/\.FX$/i.test(nextInstrumentId) ? "FX" : /\.GOLD$/i.test(nextInstrumentId) ? "GOLD" : undefined);
    setDuplicateTrainingPreview(null);
    liveRequestRef.current = null;
    liveRequestTimeframeRef.current = null;
    setTrainingNavigatorActive(false);
    setLiveMode(false);
    setLiveContext(null);
    setLiveEntryFromCoverage(false);
    livePersistSignatureRef.current = "";
    setPositions([]);
    setPendingOrders([]);
    setExecutions([]);
    setOrderRejections([]);
    setOrderType(appSettingsRef.current.orderType);
    setOrderTriggerPrice("");
    setOrderStopLoss("");
    setOrderTakeProfit("");
    setDrawings([]);
    setDrawingUndoStack([]);
    setDrawingRedoStack([]);
    setClearNonce((nonce) => nonce + 1);
    const trainingDefaults = trainingAccountRuntimeDefaults(appSettingsRef.current, targetMarket, nextInstrumentId);
    setTradingMode(trainingDefaults.tradingMode);
    setInitialCapital(trainingDefaults.initialCapital);
    setCashBalance(trainingDefaults.initialCapital);
    setExecutionProfile(appSettingsRef.current.executionProfile);
    setPositionSizeMode(appSettingsRef.current.positionSizeMode);
    setRiskPercent(appSettingsRef.current.riskPercent);
    setProtectionPriceSelection(null);
    setTrashPreview(false);
    eventSequenceRef.current = 0;
    setEvents([]);
    restoreRequestRef.current = null;
    newTaskRequestRef.current = {
      instrumentId: nextInstrumentId,
      timeframe: nextTimeframe,
      draft: defaultTrainingTaskDraft,
    };
    setInstrumentId(nextInstrumentId);
    setTimeframe(nextTimeframe);
    setView("replay");
    setLoadNonce((value) => value + 1);
  };

  const handleTimeframeChange = (nextTimeframe: string) => {
    if (!currentAvailableTimeframes.includes(nextTimeframe)) return;
    if (dataSnapshotId || liveMode) {
      void loadTimeframeView(nextTimeframe);
      return;
    }
    startFreshTraining(instrumentId, nextTimeframe);
  };


  const runUsLiveUpdate = async (instrumentIds?: string[]) => {
    const payload = await marketDataGateway.startMarketSync<{
      run?: {
        id: string;
        status: string;
        completedSymbols: number;
        totalSymbols: number;
        completedBatches: number;
        totalBatches: number;
        insertedCount: number;
        failedSymbols: number;
        skippedSymbols: number;
      };
      error?: string;
    }>("US", "update", instrumentIds);
    if (!payload.run) throw new Error(payload.error ?? "美股最新日线批量同步失败");
    const runId = payload.run.id;
    let workerFailures = 0;
    type LiveSyncWorkerPayload = {
      run?: typeof payload.run;
      error?: string;
    };
    for (let attempt = 0; attempt < 2_000; attempt += 1) {
      let next: LiveSyncWorkerPayload | null = null;
      try {
        next = await marketDataGateway.marketSyncWorker<LiveSyncWorkerPayload>(runId);
      } catch (error) {
        workerFailures += 1;
        if (workerFailures >= 5) throw error;
        await new Promise((resolve) => window.setTimeout(resolve, 1_500));
        continue;
      }
      if (!next?.run) {
        workerFailures += 1;
        if (workerFailures >= 5) throw new Error(next?.error ?? "美股最新日线批次执行失败");
        await new Promise((resolve) => window.setTimeout(resolve, 1_500));
        continue;
      }
      workerFailures = 0;
      const failed = next.run.failedSymbols
        ? "，失败 " + next.run.failedSymbols.toLocaleString() + " 个"
        : "";
      setLiveScanStatus(
        "美股最新日线同步：" +
        next.run.completedSymbols.toLocaleString() + " / " +
        next.run.totalSymbols.toLocaleString() + " 个品种，写入 " +
        next.run.insertedCount.toLocaleString() + " 根" + failed,
      );
      if (["completed", "completed_with_errors", "cancelled", "paused"].includes(next.run.status)) return;
      await new Promise((resolve) => window.setTimeout(resolve, 250));
    }
    throw new Error("美股最新日线同步等待超时，请到数据页查看任务状态");
  };

  // Quote refreshes may finish after a period change. Read the current view
  // without re-entering loadBars, which starts a new observation session.
  const refreshObservationRef = useRef<((session: string, quote: LiveMarketResult) => Promise<void>) | null>(null);
  useEffect(() => {
    if (!liveMode || loading || !trainingReady || chartViewLoading) return;
    const controller = new AbortController();
    const { signal } = controller;
    refreshObservationRef.current = async (session, quote) => {
      if (session !== sessionId || quote.instrumentId !== instrumentId) return;
      const read = async (period: string) => {
        const page = await loadObservationPage<{ candles: KLineData[] }>(instrumentId, period, signal);
        if (!page.candles.length) throw new Error("行情暂时无法更新，请稍后重试。");
        return page.candles;
      };
      try {
        const base = read(timeframe);
        const [canonical, displayed] = await Promise.all([base, chartTimeframe === timeframe ? base : read(chartTimeframe)]);
        if (signal.aborted) return;
        setBars(canonical);
        setCursor(canonical.length - 1);
        setChartBars(displayed);
        setObservationFetchedAt(Date.now());
        setLiveContext(current => current && current.instrumentId === instrumentId
          ? { ...current, timestamp: quote.timestamp, close: quote.close, changePct: quote.changePct } : current);
        setChartViewError("");
      } catch {
        if (!signal.aborted) setChartViewError("行情更新失败，已保留当前图表。重新切回窗口可重试。");
      }
    };
    return () => { controller.abort(); refreshObservationRef.current = null; };
  }, [chartTimeframe, chartViewLoading, instrumentId, liveMode, loading, sessionId, timeframe, trainingReady]);

  const refreshLivePortfolioPrices = async (options: { ensureMarketData?: boolean; includePortfolios?: boolean } = {}) => {
    if (livePriceRefreshRunningRef.current) return;
    if (liveAccountCommandRunningRef.current) return;
    // Observation-only refreshes must retain other symbols in the shared ledger.
    const portfolios = livePortfoliosRef.current;
    const executionPortfolios = options.includePortfolios === false ? [] : portfolios;
    const watchlist = liveWatchlistRef.current;
    const recent = recentLiveResultsRef.current;
    const scanResults = (liveScanData?.results ?? []).filter((item) => item.market === "CN" || item.market === "US");
    const tracked = [...executionPortfolios, ...watchlist, ...recent, ...scanResults];
    if (!tracked.length) {
      setLivePriceRefreshError(false);
      setLivePriceRefreshStatus("暂无可更新的实时模拟标的");
      return;
    }
    livePriceRefreshRunningRef.current = true;
    setLivePriceRefreshRunning(true);
    setLivePriceRefreshError(false);
    setLivePriceRefreshStatus("正在读取最新价…");
    try {
      const pricesById = new Map<string, {
        timestamp: number;
        open: number;
        high?: number;
        low?: number;
        close: number;
        volume?: number | null;
        turnover?: number | null;
        source?: string;
        qualityFlags?: string[];
        previousClose?: number;
        realtime: boolean;
        dailyBarClosed: boolean;
        quoteTimestamp?: number;
        revision?: string | null;
        priceBasis?: "raw" | "adjusted" | "unknown";
        entryBars?: Array<{
          timestamp: number;
          open: number;
          high: number;
          low: number;
          close: number;
          volume?: number | null;
          turnover?: number | null;
          closed?: boolean;
          source?: string;
          qualityFlags?: string[];
          revision?: string | null;
          priceBasis?: "raw" | "adjusted" | "unknown";
        }>;
        hasMoreEntryBars?: boolean;
      }>();
      const errors: string[] = [];
      const usInstrumentIds = [...new Set(
        tracked.filter((item) => item.market === "US").map((item) => item.instrumentId),
      )];
      if (options.ensureMarketData !== false && usInstrumentIds.length) {
        setLivePriceRefreshStatus("正在同步美股最近已收盘日线…");
        try {
          await runUsLiveUpdate(usInstrumentIds);
        } catch (error) {
          errors.push(error instanceof Error ? error.message : "美股最新日线更新失败");
        }
      }
      const entryAfterByInstrument = new Map<string, number>();
      for (const portfolio of portfolios) {
        const cursor = Number(portfolio.lastProcessedTimestamp);
        if (Number.isFinite(cursor)) entryAfterByInstrument.set(portfolio.instrumentId, cursor);
        for (const order of portfolio.pendingOrders) {
          if (!Number.isFinite(Number(order.createdAt))) continue;
          const current = entryAfterByInstrument.get(portfolio.instrumentId);
          const createdAt = Number(order.createdAt);
          if (current === undefined || (!Number.isFinite(cursor) && createdAt < current)) {
            entryAfterByInstrument.set(portfolio.instrumentId, createdAt);
          }
        }
      }
      for (const market of ["CN", "US", "FX", "GOLD"] as LiveWatchMarket[]) {
        const instrumentIds = [...new Set(tracked.filter((item) => item.market === market).map((item) => item.instrumentId))];
        if (!instrumentIds.length) continue;
        try {
          let entryAfter: Record<string, number> = {};
          for (const instrumentId of instrumentIds) {
            const timestamp = entryAfterByInstrument.get(instrumentId);
            if (Number.isFinite(timestamp)) entryAfter[instrumentId] = Number(timestamp);
          }
          let evidenceVersion: string | undefined;
          let pageLimit = 32;
          let pendingIds = instrumentIds;
          for (let page = 0; page < pageLimit; page += 1) {
            const payload = await liveGateway.refreshPrices(market, pendingIds, entryAfter);
            // A published WAL snapshot may advance between two 64-bar pages.
            // Never execute orders against a mixture of two daily histories.
            if (market === 'CN') {
              if (page === 0) {
                evidenceVersion = payload.datasetVersion;
                if (evidenceVersion) pageLimit = 512;
              } else if (payload.datasetVersion !== evidenceVersion) throw new Error('A 股行情版本已变化，请重新同步成交记录');
              if (page > 0 && evidenceVersion) {
                const received = new Set(payload.prices?.map(price => price.instrumentId));
                if (pendingIds.some(id => !received.has(id))) throw new Error('A 股成交记录缺少后续分页');
              }
            }
            let hasMore = false;
            let progressed = false;
            const remaining: string[] = [];
            const nextEntryAfter = { ...entryAfter };
            for (const price of payload.prices ?? []) {
              if (!Number.isFinite(price.timestamp) || !Number.isFinite(price.open) || !Number.isFinite(price.close)) continue;
              const entryBars = Array.isArray(price.entryBars)
                ? price.entryBars
                  .filter((bar) => Number.isFinite(Number(bar.timestamp))
                    && Number.isFinite(Number(bar.open))
                    && Number.isFinite(Number(bar.high))
                    && Number.isFinite(Number(bar.low))
                    && Number.isFinite(Number(bar.close)))
                  .map((bar) => ({
                    timestamp: Number(bar.timestamp),
                    open: Number(bar.open),
                    high: Number(bar.high),
                    low: Number(bar.low),
                    close: Number(bar.close),
                    volume: bar.volume == null ? null : Number(bar.volume),
                    turnover: bar.turnover == null ? null : Number(bar.turnover),
                    ...(bar.closed === undefined ? {} : { closed: bar.closed }),
                    ...(bar.source ? { source: bar.source } : {}),
                    ...(bar.qualityFlags ? { qualityFlags: [...bar.qualityFlags] } : {}),
                    priceBasis: bar.priceBasis ?? "unknown",
                    revision: bar.revision ?? stableLiveBarRevision({
                      timestamp: Number(bar.timestamp),
                      open: Number(bar.open),
                      high: Number(bar.high),
                      low: Number(bar.low),
                      close: Number(bar.close),
                      volume: bar.volume == null ? null : Number(bar.volume),
                      turnover: bar.turnover == null ? null : Number(bar.turnover),
                      source: bar.source,
                      qualityFlags: bar.qualityFlags,
                      priceBasis: bar.priceBasis ?? "unknown",
                    }),
                  }))
                : [];
              const existing = pricesById.get(price.instrumentId);
              const barsByTimestamp = new Map((existing?.entryBars ?? []).map((bar) => [bar.timestamp, bar]));
              for (const bar of entryBars) barsByTimestamp.set(bar.timestamp, bar);
              const mergedEntryBars = [...barsByTimestamp.values()].sort((left, right) => left.timestamp - right.timestamp);
              pricesById.set(price.instrumentId, {
                timestamp: Number(price.timestamp),
                open: Number(price.open),
                ...(Number.isFinite(Number(price.high)) ? { high: Number(price.high) } : {}),
                ...(Number.isFinite(Number(price.low)) ? { low: Number(price.low) } : {}),
                close: Number(price.close),
                ...(price.volume == null ? { volume: null } : { volume: Number(price.volume) }),
                ...(price.turnover == null ? { turnover: null } : { turnover: Number(price.turnover) }),
                ...(Number.isFinite(Number(price.previousClose)) && Number(price.previousClose) > 0
                  ? { previousClose: Number(price.previousClose) }
                  : {}),
                realtime: price.realtime === true,
                dailyBarClosed: price.dailyBarClosed === true,
                ...(Number.isFinite(Number(price.quoteTimestamp))
                  ? { quoteTimestamp: Number(price.quoteTimestamp) }
                  : {}),
                priceBasis: price.priceBasis ?? "unknown",
                revision: price.revision ?? stableLiveBarRevision({
                  timestamp: Number(price.timestamp),
                  open: Number(price.open),
                  high: Number(price.high ?? price.open),
                  low: Number(price.low ?? price.close),
                  close: Number(price.close),
                  volume: price.volume == null ? null : Number(price.volume),
                  turnover: price.turnover == null ? null : Number(price.turnover),
                  source: price.source,
                  qualityFlags: price.qualityFlags,
                  priceBasis: price.priceBasis ?? "unknown",
                }),
                ...(mergedEntryBars.length ? { entryBars: mergedEntryBars } : {}),
                ...(price.hasMoreEntryBars ? { hasMoreEntryBars: true } : {}),
              });
              if (evidenceVersion && price.hasMoreEntryBars && !entryBars.length) throw new Error('A 股成交记录返回空分页');
              if (price.hasMoreEntryBars && entryBars.length) {
                hasMore = true;
                const lastTimestamp = Math.max(...entryBars.map((bar) => bar.timestamp));
                const previousTimestamp = nextEntryAfter[price.instrumentId];
                if (!Number.isFinite(previousTimestamp) || lastTimestamp > previousTimestamp) {
                  nextEntryAfter[price.instrumentId] = lastTimestamp;
                  progressed = true;
                  remaining.push(price.instrumentId);
                } else if (evidenceVersion) throw new Error('A 股成交记录分页未推进');
              }
            }
            if (evidenceVersion) pendingIds = remaining;
            if (market === 'CN' && evidenceVersion && hasMore && (!progressed || page + 1 === pageLimit)) {
              throw new Error('A 股成交记录分页未完成，未处理本次行情');
            }
            if (!hasMore || !progressed) break;
            entryAfter = nextEntryAfter;
          }
        } catch (error) {
          if (market === 'CN') for (const id of instrumentIds) pricesById.delete(id);
          errors.push(error instanceof Error
            ? error.message
            : `${performanceMarketLabel(market)}最新价同步失败`);
        }
      }
      if (!pricesById.size) {
        setLivePriceRefreshError(errors.length > 0);
        setLivePriceRefreshStatus(errors.length ? `行情更新失败：${errors.join("；")}` : "暂无可用的更新行情");
        return;
      }
      const nextDailyChangePcts = new Map<string, number>();
      for (const [instrumentId, price] of pricesById) {
        const changePct = calculateDailyChangePct(price.close, price.previousClose);
        if (changePct !== null) nextDailyChangePcts.set(instrumentId, changePct);
      }
      if (nextDailyChangePcts.size) {
        setLiveScanData((current) => {
          if (!current) return current;
          let changed = false;
          const results = current.results.map((result) => {
            const changePct = nextDailyChangePcts.get(result.instrumentId);
            if (changePct === undefined || result.changePct === changePct) return result;
            changed = true;
            return { ...result, changePct };
          });
          return changed ? { ...current, results } : current;
        });
      }
      const corporateActionsByInstrument = new Map<string, CorporateActionEvent[]>();
      const corporateActionPortfolios = portfolios.filter((portfolio) => (
        portfolio.accountId && portfolio.market === "CN"
      ));
      await Promise.all(corporateActionPortfolios.map(async (portfolio) => {
        try {
          const payload = await marketDataGateway.loadCorporateActions<{
            corporateActions?: { enabled?: boolean } | null;
            events?: CorporateActionEvent[];
          }>(portfolio.instrumentId);
          if (payload.corporateActions?.enabled === true && Array.isArray(payload.events)) {
            corporateActionsByInstrument.set(portfolio.instrumentId, payload.events);
          }
        } catch {
          // Missing company-action data must not block ordinary price refresh.
        }
      }));
      const syncedInstrumentIds = new Set<string>();
      const accountById = new Map(liveAccountsRef.current.map((account) => [account.id, account]));
      const accountCorrections = new Set<string>();
      const accountCashById = new Map<string, number>();
      for (const account of liveAccountsRef.current) accountCashById.set(account.id, account.cashBalance);
      const accountReservedById = new Map<string, number>();
      for (const portfolio of portfolios) {
        if (!portfolio.accountId || !accountById.has(portfolio.accountId)) continue;
        const reserved = portfolio.pendingOrders.reduce((sum, order) => (
          order.action === "open" && order.side === "buy"
            ? sum + Math.max(0, Number(order.reservedCash ?? 0))
            : sum
        ), 0);
        accountReservedById.set(portfolio.accountId, (accountReservedById.get(portfolio.accountId) ?? 0) + reserved);
      }
      let executionLedger = portfolios;
      const nextPortfoliosBeforeAccountSync = portfolios.map((portfolio) => {
        if (options.includePortfolios === false) return portfolio;
        const price = pricesById.get(portfolio.instrumentId);
        if (!price) return portfolio;
        syncedInstrumentIds.add(portfolio.instrumentId);
        const account = portfolio.accountId ? accountById.get(portfolio.accountId) : undefined;
        const marketRules = resolveMarketRules(portfolio.market, portfolio.instrumentId, account?.fxAccountConfig);
        const portfolioTimezone = portfolio.market === "CN" ? "Asia/Shanghai" : portfolio.market === "US" ? "America/New_York" : "UTC";
        const effectiveTradingMode = account?.tradingMode ?? portfolio.tradingMode;
        const processedTimestamp = Number(portfolio.lastProcessedTimestamp);
        const latestRevision = price.revision ?? stableLiveBarRevision({
          timestamp: Number(price.timestamp),
          open: Number(price.open),
          high: Number(price.high ?? price.open),
          low: Number(price.low ?? price.close),
          close: Number(price.close),
          volume: price.volume == null ? null : Number(price.volume),
          turnover: price.turnover == null ? null : Number(price.turnover),
          source: price.source,
          qualityFlags: price.qualityFlags,
          priceBasis: price.priceBasis ?? "unknown",
        });
        const laterRevisionDetected = Number.isFinite(processedTimestamp)
          && price.timestamp === processedTimestamp
          && Boolean(portfolio.lastProcessedRevision)
          && latestRevision !== portfolio.lastProcessedRevision;
        const completeEntryBars = price.entryBars?.length
          ? price.entryBars.filter((bar) => !Number.isFinite(processedTimestamp) || bar.timestamp > processedTimestamp)
          : (!price.realtime || price.dailyBarClosed) && (
            !Number.isFinite(processedTimestamp) || price.timestamp > processedTimestamp
          )
            ? [{
              timestamp: price.timestamp,
              open: price.open,
              high: price.high ?? Math.max(price.open, price.close),
              low: price.low ?? Math.min(price.open, price.close),
              close: price.close,
              volume: price.volume ?? null,
              turnover: price.turnover ?? null,
              closed: true,
              revision: price.revision,
              priceBasis: price.priceBasis,
              source: price.source,
              qualityFlags: price.qualityFlags,
            }]
            : [];
        let nextPositions = portfolio.positions;
        let nextPendingOrders = portfolio.pendingOrders;
        let nextExecutions = portfolio.executions;
        let nextRejections = portfolio.orderRejections;
        let nextCorporateActionEvents = portfolio.corporateActionEvents ?? [];
        let nextCashBalance = account
          ? accountCashById.get(account.id) ?? account.cashBalance
          : portfolio.cashBalance;
        let nextReservedCash = account ? accountReservedById.get(account.id) ?? 0 : 0;
        const processedEntryBars: LiveExecutionBar[] = [];
        if (completeEntryBars.length && account?.status === "active") {
          const activeLiveExecutionProfile = account
            ? normalizeExecutionCostProfile(account.executionProfile as Partial<ExecutionCostProfile>)
            : executionProfile;
          const orderById = new Map(portfolio.pendingOrders.map((order) => [order.id, order]));
          const basePositionById = new Map(portfolio.positions.map((position) => [position.id, position]));
          let livePositions = portfolio.positions;
          let livePendingOrders = portfolio.pendingOrders;
          let liveCashBalance = nextCashBalance;
          let previousLiveClose = portfolio.latestClose;
          let previousLiveTimestamp = portfolio.lastProcessedTimestamp;
          let liveFills: LiveExecutionFill[] = [];
          let liveRejections: LiveExecutionRejection[] = [];
          const actionEvents = account ? corporateActionsByInstrument.get(portfolio.instrumentId) ?? [] : [];
          const terminalActionIds = terminalLiveCorporateActionIds(nextCorporateActionEvents);
          const actionEntriesById = new Map(nextCorporateActionEvents.map((entry) => [entry.eventId, entry]));
          for (const bar of completeEntryBars as LiveExecutionBar[]) {
            let corporateActionReferenceClose: number | undefined;
            if (actionEvents.length) {
              const actionResult = applyLiveCorporateActionsBeforeBar({
                events: actionEvents,
                positions: livePositions,
                pendingOrders: livePendingOrders,
                barTimestamp: bar.timestamp,
                priceBasis: bar.priceBasis ?? "unknown",
                currency: account?.currency === "USD" ? "USD" : "CNY",
                capitalMode: effectiveTradingMode === "capital",
                processedEventIds: terminalActionIds,
                existingEntries: actionEntriesById,
                revision: bar.revision ?? null,
                previousTimestamp: previousLiveTimestamp,
                previousClose: previousLiveClose,
              });
              livePositions = actionResult.positions;
              livePendingOrders = actionResult.pendingOrders;
              liveCashBalance += actionResult.cashDelta;
              if (actionResult.referenceClose !== previousLiveClose) corporateActionReferenceClose = actionResult.referenceClose;
              for (const entry of actionResult.ledgerEntries) {
                actionEntriesById.set(entry.eventId, entry);
                if (entry.status === "applied" || entry.status === "not-eligible" || entry.status === "corrected") terminalActionIds.add(entry.eventId);
              }
              if (actionResult.requiresUserAction) {
                if (account) accountCorrections.add(account.id);
                break;
              }
            }
            const liveResult = executeLiveBars<PendingOrder, PositionLot>({
              bars: [bar],
              orders: livePendingOrders,
              positions: livePositions,
              profile: activeLiveExecutionProfile,
              cashBalance: liveCashBalance,
              capitalMode: effectiveTradingMode === "capital",
              instrumentEconomics: marketRules.instrumentEconomics,
              externalMargin: account && isMarginEconomics(marketRules.instrumentEconomics) ? liveAccountMarginTotals(account.id, executionLedger.filter(item => item.instrumentId !== portfolio.instrumentId), activeLiveExecutionProfile.spreadBps) : undefined,
              validateFill: (order, rawPrice, fillBar) => {
                if (order.action === "open" && order.side === "buy" && order.openingGapMode && order.openingGapMode !== "off") {
                  const openingGapReferencePrice = corporateActionReferenceClose ?? order.openingGapReferencePrice ?? previousLiveClose;
                  if (!Number.isFinite(openingGapReferencePrice) || openingGapReferencePrice <= 0) {
                    return {
                      ok: false,
                      code: "opening_gap_evidence_unavailable",
                      message: "缺少前一根已收盘 K 线，无法校验跳空条件",
                    };
                  }
                  const filter = {
                    mode: order.openingGapMode,
                    unit: order.openingGapUnit ?? "percent",
                    threshold: order.openingGapThreshold ?? openingGapThreshold,
                  };
                  const gap = evaluateOpeningGap(openingGapReferencePrice, fillBar.open, filter);
                  if (gap.blocked) {
                    const boundary = filter.mode === "high"
                      ? openingGapReferencePrice + gap.thresholdPrice
                      : openingGapReferencePrice - gap.thresholdPrice;
                    const allowedRange = filter.mode === "high"
                      ? `${openingGapReferencePrice.toFixed(instrument.pricePrecision)}（含）至 ${boundary.toFixed(instrument.pricePrecision)}（不含）`
                      : `${boundary.toFixed(instrument.pricePrecision)}（不含）至 ${openingGapReferencePrice.toFixed(instrument.pricePrecision)}（含）`;
                    return {
                      ok: false,
                      code: "opening_gap_blocked",
                      message: `开盘价 ${fillBar.open.toFixed(instrument.pricePrecision)} 不在允许买入区间 ${allowedRange}，已跳过买入开仓`,
                    };
                  }
                }
                if (order.action === "close") {
                  const position = livePositions.find((item) => item.id === order.positionId && item.status === "open");
                  if (position) {
                    const closeValidation = validateCloseOrder(marketRules, position, fillBar.timestamp, portfolioTimezone);
                    if (!closeValidation.ok) return {
                      ok: false,
                      code: closeValidation.code ?? "market_rule_rejected",
                      message: closeValidation.message ?? "平仓委托暂不符合当前市场规则",
                    };
                  }
                }
                const fillCursor = bars.findIndex((item) => item.timestamp === fillBar.timestamp);
                const priceBand = corporateActionReferenceClose != null && timeframe === "1d"
                  ? createPriceBand(marketRules, corporateActionReferenceClose)
                  : fillCursor >= 0
                  ? replayPriceBand(marketRules, bars, fillCursor, portfolioTimezone, timeframe)
                  : null;
                const priceValidation = validateMarketFill(marketRules, order.side, rawPrice, priceBand);
                return priceValidation.ok ? { ok: true } : {
                  ok: false,
                  code: priceValidation.code ?? "market_rule_rejected",
                  message: priceValidation.message ?? "委托暂不符合当前市场价格限制",
                };
              },
              validateProtectiveFill: (position, _side, rawPrice, _reason, fillBar) => {
                const closeValidation = validateCloseOrder(marketRules, position, fillBar.timestamp, portfolioTimezone);
                if (!closeValidation.ok) return {
                  ok: false,
                  code: closeValidation.code ?? "market_rule_rejected",
                  message: closeValidation.message ?? "保护单暂不符合当前市场规则",
                };
                const fillCursor = bars.findIndex((item) => item.timestamp === fillBar.timestamp);
                const priceBand = corporateActionReferenceClose != null && timeframe === "1d"
                  ? createPriceBand(marketRules, corporateActionReferenceClose)
                  : fillCursor >= 0
                  ? replayPriceBand(marketRules, bars, fillCursor, portfolioTimezone, timeframe)
                  : null;
                const priceValidation = validateMarketFill(marketRules, position.side === "long" ? "sell" : "buy", rawPrice, priceBand);
                return priceValidation.ok ? { ok: true } : {
                  ok: false,
                  code: priceValidation.code ?? "market_rule_rejected",
                  message: priceValidation.message ?? "保护单暂不符合当前市场价格限制",
                };
              },
            });
            livePositions = liveResult.positions;
            livePendingOrders = liveResult.remainingOrders;
            liveCashBalance = liveResult.cashBalance;
            liveFills = [...liveFills, ...liveResult.fills];
            liveRejections = [...liveRejections, ...liveResult.rejections];
            previousLiveClose = bar.close;
            previousLiveTimestamp = bar.timestamp;
            processedEntryBars.push(bar);
          }
          nextCorporateActionEvents = [...actionEntriesById.values()]
            .sort((left, right) => left.timestamp - right.timestamp || left.eventId.localeCompare(right.eventId));
          const nextPositionById = new Map(livePositions.map((position) => [position.id, position]));
          nextPositions = livePositions.map((position) => {
            const entryOrder = orderById.get(position.entryOrderId);
            const exitOrder = position.exitOrderId ? orderById.get(position.exitOrderId) : undefined;
            return {
              ...position,
              decisionSubmissionId: position.decisionSubmissionId
                ?? entryOrder?.decisionSubmissionId
                ?? basePositionById.get(position.id)?.decisionSubmissionId,
              discipline: position.discipline ?? exitOrder?.discipline ?? basePositionById.get(position.id)?.discipline,
            };
          });
          nextPendingOrders = livePendingOrders;
          nextCashBalance = liveCashBalance;
          const existingExecutionIds = new Set(portfolio.executions.map((execution) => execution.id));
          const fills: Execution[] = liveFills
            .filter((fill) => !existingExecutionIds.has(fill.id))
            .map((fill) => {
              const order = orderById.get(fill.orderId);
              const relatedPosition = nextPositionById.get(fill.positionId) ?? basePositionById.get(fill.positionId);
              return {
                ...fill,
                decisionSubmissionId: order?.decisionSubmissionId ?? relatedPosition?.decisionSubmissionId,
                ruleId: order?.ruleId ?? marketRules.id,
                ruleVersion: order?.ruleVersion ?? marketRules.version,
                discipline: order?.discipline ?? relatedPosition?.discipline,
              };
            });
          const existingRejectionIds = new Set(portfolio.orderRejections.map((rejection) => rejection.id));
          // Keep the historical insufficient_cash_at_fill rejection code visible
          // while the same validation is now emitted by the shared execution engine.
          const rejections: OrderRejection[] = liveRejections
            .map((rejection) => {
              const id = `reject:${rejection.orderId ?? portfolio.id}:${rejection.timestamp}:${rejection.code}`;
              return {
                id,
                orderId: rejection.orderId,
                code: rejection.code,
                message: rejection.message,
                timestamp: rejection.timestamp,
                ruleId: marketRules.id,
                ruleVersion: marketRules.version,
                barEvidence: rejection.barEvidence,
              };
            })
            .filter((rejection) => !existingRejectionIds.has(rejection.id));
          nextExecutions = fills.length ? [...portfolio.executions, ...fills] : portfolio.executions;
          nextRejections = rejections.length ? [...portfolio.orderRejections, ...rejections] : portfolio.orderRejections;

          if (account) {
            const reservation = (orders: PendingOrder[]) => orders.reduce((sum, order) => (
              order.action === "open" && order.side === "buy"
                ? sum + Math.max(0, Number(order.reservedCash ?? 0))
                : sum
            ), 0);
            const previousPortfolioReserved = reservation(portfolio.pendingOrders);
            const nextPortfolioReserved = reservation(nextPendingOrders);
            nextReservedCash = Math.max(
              0,
              (accountReservedById.get(account.id) ?? 0) - previousPortfolioReserved + nextPortfolioReserved,
            );
          }
        }
        if (laterRevisionDetected) {
          nextExecutions = nextExecutions.map((execution) => (
            execution.barEvidence?.timestamp === price.timestamp
              ? { ...execution, dataRevisionStatus: "later-revised" as const }
              : execution
          ));
          nextRejections = nextRejections.map((rejection) => (
            rejection.barEvidence?.timestamp === price.timestamp
              ? { ...rejection, dataRevisionStatus: "later-revised" as const }
              : rejection
          ));
        }
        const nextTimestamp = price.realtime && !price.dailyBarClosed
          ? portfolio.latestTimestamp
          : Math.max(portfolio.latestTimestamp, price.timestamp);
        const processedBars = processedEntryBars;
        const nextProcessedTimestamp = processedBars.length
          ? Math.max(...processedBars.map((bar) => Number(bar.timestamp)))
          : portfolio.lastProcessedTimestamp;
        const nextProcessedRevision = laterRevisionDetected
          ? latestRevision
          : processedBars.at(-1)?.revision ?? portfolio.lastProcessedRevision;
        const priceChanged = nextTimestamp !== portfolio.latestTimestamp || price.close !== portfolio.latestClose;
        const cursorChanged = nextProcessedTimestamp !== portfolio.lastProcessedTimestamp
          || nextProcessedRevision !== portfolio.lastProcessedRevision;
        const tradeStateChanged = JSON.stringify(nextPositions) !== JSON.stringify(portfolio.positions)
          || JSON.stringify(nextPendingOrders) !== JSON.stringify(portfolio.pendingOrders)
          || JSON.stringify(nextExecutions) !== JSON.stringify(portfolio.executions)
          || JSON.stringify(nextRejections) !== JSON.stringify(portfolio.orderRejections)
          || nextCashBalance !== portfolio.cashBalance;
        const corporateActionChanged = JSON.stringify(nextCorporateActionEvents) !== JSON.stringify(portfolio.corporateActionEvents ?? []);
        if (!priceChanged && !tradeStateChanged && !cursorChanged && !corporateActionChanged) return portfolio;
        const nextPortfolio = {
          ...portfolio,
          ...(account ? { tradingMode: account.tradingMode } : {}),
          latestTimestamp: nextTimestamp,
          latestClose: price.close,
          positions: nextPositions,
          pendingOrders: nextPendingOrders,
          executions: nextExecutions,
          orderRejections: nextRejections,
          cashBalance: nextCashBalance,
          ...(Number.isFinite(Number(nextProcessedTimestamp))
            ? { lastProcessedTimestamp: Number(nextProcessedTimestamp) }
            : {}),
          ...(nextProcessedRevision ? { lastProcessedRevision: nextProcessedRevision } : {}),
          dataRevisionStatus: laterRevisionDetected
            ? "later-revised"
            : processedBars.length
              ? "current"
              : portfolio.dataRevisionStatus,
          ...(nextCorporateActionEvents.length ? { corporateActionEvents: nextCorporateActionEvents } : {}),
          updatedAt: new Date().toISOString(),
        };
        if (account) {
          accountCashById.set(account.id, nextCashBalance);
          accountReservedById.set(account.id, nextReservedCash);
        }
        executionLedger = executionLedger.map(item => item.instrumentId === nextPortfolio.instrumentId ? nextPortfolio : item);
        return nextPortfolio;
      });
      const nextPortfolios = nextPortfoliosBeforeAccountSync.map((portfolio) => {
        const account = portfolio.accountId ? accountById.get(portfolio.accountId) : undefined;
        if (!account) return portfolio;
        const nextCashBalance = accountCashById.get(account.id) ?? account.cashBalance;
        const initialCapital = account.tradingMode === "capital" ? account.initialCapital : account.riskCapital;
        const nextPortfolio = {
          ...portfolio,
          tradingMode: account.tradingMode,
          initialCapital,
          cashBalance: nextCashBalance,
        };
        return nextPortfolio.cashBalance === portfolio.cashBalance
          && nextPortfolio.tradingMode === portfolio.tradingMode
          && nextPortfolio.initialCapital === portfolio.initialCapital
          ? portfolio
          : nextPortfolio;
      });
      const nextAccounts = liveAccountsRef.current.map((account) => {
        const nextCashBalance = accountCashById.get(account.id) ?? account.cashBalance;
        const nextReservedCash = accountReservedById.get(account.id) ?? account.reservedCash;
        const linkedPortfolios = nextPortfolios.filter((portfolio) => portfolio.accountId === account.id);
        const portfolioInstrumentIds = linkedPortfolios.map((portfolio) => portfolio.instrumentId);
        const markedValue = linkedPortfolios.reduce((sum, portfolio) => {
          const price = pricesById.get(portfolio.instrumentId)?.close ?? portfolio.latestClose;
          return sum + accountMarketValue(portfolio.positions, price);
        }, 0);
        const marginTotals = account.market === "FX" || account.market === "GOLD"
          ? liveAccountMarginTotals(account.id, nextPortfolios, Number(account.executionProfile.spreadBps ?? 0)) : null;
        const nextEquity = marginTotals ? nextCashBalance + marginTotals.floatingPnl : account.tradingMode === "capital"
          ? nextCashBalance + markedValue
          : account.equity;
        const nextAvailableCash = marginTotals
          ? nextEquity - marginTotals.usedMargin - marginTotals.reservedMargin
          : account.tradingMode === "capital" ? nextCashBalance - nextReservedCash : 0;
        const corrected = accountCorrections.has(account.id);
        const changed = nextCashBalance !== account.cashBalance
          || nextReservedCash !== account.reservedCash
          || (marginTotals && marginTotals.reservedMargin !== account.reservedMargin)
          || nextEquity !== account.equity
          || nextAvailableCash !== account.availableCash
          || JSON.stringify(portfolioInstrumentIds) !== JSON.stringify(account.portfolioInstrumentIds)
          || corrected;
        if (!changed) return account;
        return {
          ...account,
          cashBalance: nextCashBalance,
          reservedCash: nextReservedCash,
          ...(marginTotals ? { reservedMargin: marginTotals.reservedMargin } : {}),
          availableCash: nextAvailableCash,
          equity: nextEquity,
          portfolioInstrumentIds,
          ...(corrected ? { status: "paused" as const, needsUserAction: true } : {}),
          version: account.version + 1,
          updatedAt: new Date().toISOString(),
        };
      });
      const nextPortfoliosWithAccountVersion = nextPortfolios.map((portfolio) => {
        if (!portfolio.accountId) return portfolio;
        const account = nextAccounts.find((item) => item.id === portfolio.accountId);
        if (!account || portfolio.accountVersion === account.version) return portfolio;
        return { ...portfolio, accountVersion: account.version };
      });
      if (nextAccounts.some((account, index) => account !== liveAccountsRef.current[index])) {
        liveAccountsRef.current = nextAccounts;
        setLiveAccounts(nextAccounts);
      }
      if (nextPortfoliosWithAccountVersion.some((portfolio, index) => portfolio !== portfolios[index])) {
        livePortfoliosRef.current = nextPortfoliosWithAccountVersion;
        setLivePortfolios(nextPortfoliosWithAccountVersion);
        // The shell and the ledger must move to the same execution snapshot in
        // this render. Otherwise the autosave effect can restore stale orders
        // or positions before the refreshed chart has finished loading.
        const active = liveMode && liveContext
          ? nextPortfoliosWithAccountVersion.find(item => item.instrumentId === liveContext.instrumentId)
          : undefined;
        if (active) {
          setPositions(active.positions);
          setPendingOrders(active.pendingOrders);
          setExecutions(active.executions);
          setOrderRejections(active.orderRejections);
          setCashBalance(active.cashBalance);
        }
      }
      const nextWatchlist = watchlist.map((watch) => {
        // Keep the observation baseline fixed at the original observation day.
        // Watchlist performance is not a simulated next-session trade.
        const observationClose = liveWatchObservationPrice(watch);
        const observationTimestamp = liveWatchObservationTimestamp(watch);
        const price = pricesById.get(watch.instrumentId);
        const migratedWatch = {
          ...watch,
          observationTimestamp,
          observationClose,
        };
        const observationChanged = observationTimestamp !== watch.observationTimestamp
          || observationClose !== watch.observationClose;
        if (!price) return observationChanged ? { ...migratedWatch, updatedAt: new Date().toISOString() } : watch;
        syncedInstrumentIds.add(watch.instrumentId);
        const nextTimestamp = price.realtime && !price.dailyBarClosed ? watch.latestTimestamp : price.timestamp;
        const priceChanged = nextTimestamp !== watch.latestTimestamp || price.close !== watch.latestClose;
        if (!observationChanged && !priceChanged) return watch;
        return {
          ...migratedWatch,
          latestTimestamp: nextTimestamp,
          latestClose: price.close,
          updatedAt: new Date().toISOString(),
        };
      });
      if (nextWatchlist.some((watch, index) => watch !== watchlist[index])) {
        liveWatchlistRef.current = nextWatchlist;
        setLiveWatchlist(nextWatchlist);
      }
      const currentRecent = recentLiveResultsRef.current;
      const nextRecent = currentRecent.map((result) => {
        const price = pricesById.get(result.instrumentId);
        if (!price) return result;
        syncedInstrumentIds.add(result.instrumentId);
        const nextTimestamp = price.realtime && !price.dailyBarClosed ? result.timestamp : price.timestamp;
        const dailyChangePct = calculateDailyChangePct(price.close, price.previousClose);
        const nextChangePct = dailyChangePct ?? result.changePct;
        if (nextTimestamp === result.timestamp && price.close === result.close && nextChangePct === result.changePct) {
          return result;
        }
        return {
          ...result,
          timestamp: nextTimestamp,
          close: price.close,
          changePct: nextChangePct,
        };
      });
      if (nextRecent.some((result, index) => result !== currentRecent[index])) {
        recentLiveResultsRef.current = nextRecent;
        setRecentLiveResults(nextRecent);
      }
      if (liveMode && liveContext) {
        const price = pricesById.get(liveContext.instrumentId);
        const nextTimestamp = price?.realtime && !price.dailyBarClosed ? liveContext.timestamp : price?.timestamp;
        const dailyChangePct = price ? calculateDailyChangePct(price.close, price.previousClose) : null;
        if (price && (nextTimestamp !== liveContext.timestamp || price.close !== liveContext.close || (dailyChangePct !== null && dailyChangePct !== liveContext.changePct))) {
          const updated = {
            ...liveContext,
            timestamp: nextTimestamp ?? liveContext.timestamp,
            close: price.close,
            ...(dailyChangePct === null ? {} : { changePct: dailyChangePct }),
          };
          await refreshObservationRef.current?.(sessionId, updated);
        }
      }
      setLivePriceRefreshedAt(Date.now());
      setLivePriceRefreshError(errors.length > 0);
      setLivePriceRefreshStatus(`已更新 ${syncedInstrumentIds.size} 个标的${errors.length ? `；部分行情未更新：${errors.join("；")}` : ""}`);
    } catch (error) {
      setLivePriceRefreshError(true);
      setLivePriceRefreshStatus(error instanceof Error ? `行情更新失败：${error.message}` : "行情更新失败，请重试");
    } finally {
      livePriceRefreshRunningRef.current = false;
      setLivePriceRefreshRunning(false);
    }
  };

  useEffect(() => {
    livePriceRefreshRef.current = refreshLivePortfolioPrices;
  });

  useEffect(() => {
    const liveMarketDataVisible = view === "replay"
      || (view === "performance" && (performanceSection === "live" || performanceSection === "watch"));
    if (!liveMarketDataVisible || !liveStateReady || !liveStateHydratedRef.current) return;

    let cancelled = false;
    let checking = false;
    const refreshFromStoredMarketData = () => {
      if (cancelled || document.visibilityState === "hidden") return;
      void livePriceRefreshRef.current?.({
        ensureMarketData: false,
        includePortfolios: view !== "replay",
      });
    };
    const checkAutoUpdate = async () => {
      if (cancelled || checking || document.visibilityState === "hidden") return;
      checking = true;
      try {
        const payload = await marketDataGateway.loadAutoUpdateStatus<{
          settings?: { lastFinishedAt?: unknown; lastStatus?: unknown };
        }>();
        if (cancelled) return;
        const settings = payload.settings;
        const previousFinishedAt = liveAutoUpdateFinishedAtRef.current;
        const nextFinishedAt = typeof settings?.lastFinishedAt === "string" && settings.lastFinishedAt
          ? settings.lastFinishedAt
          : null;
        if (shouldRefreshLivePricesAfterAutoUpdate(previousFinishedAt, settings)) {
          refreshFromStoredMarketData();
        }
        liveAutoUpdateFinishedAtRef.current = nextFinishedAt;
      } catch {
        // The next focus or interval check can recover when the web service is ready.
      } finally {
        checking = false;
      }
    };

    // Hydration only restores the persisted ledger. Read the latest already
    // synchronized candles immediately when the live performance page opens.
    refreshFromStoredMarketData();
    void checkAutoUpdate();
    const timer = window.setInterval(() => void checkAutoUpdate(), 30_000);
    const onFocus = () => {
      refreshFromStoredMarketData();
      void checkAutoUpdate();
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") onFocus();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [liveStateReady, marketDataGateway, performanceSection, view]);

  const startLiveScan = async (skipUpdate = false) => {
    setLiveScanRunning(true);
    setLiveScanError("");
    setLiveScanData(null);
    try {
      if (!skipUpdate && liveScanMarket === 'US') {
        setLiveScanStatus('正在同步美股最近已收盘日线……');
        await runUsLiveUpdate();
      }
      setLiveScanStatus(!skipUpdate && liveScanMarket === 'CN' ? '正在核对交易日并分批读取沪深北快照…' : `正在筛选最近 ${liveScanLookbackDays} 个交易日……`);
      const request = buildLiveScanRequest({
        market: liveScanMarket,
        presetIds: liveScanPresetIds,
        presets: visiblePatternPresets(patternPresets),
        minPrice: liveScanMinPrice,
        maxPrice: liveScanMaxPrice,
        minVolume: liveScanMinVolume,
        minChangePct: liveScanMinChangePct,
        maxChangePct: liveScanMaxChangePct,
        excludeLimitUp: liveScanExcludeLimitUp,
        lookbackDays: liveScanLookbackDays,
        sort: liveScanSort,
        limit: liveScanLimit,
      });
      const result = await liveGateway.scan(liveScanMarket === 'CN' && !skipUpdate ? { ...request, exchangeView: true } : request);
      setLiveScanData(result);
      if (liveScanMarket === 'CN') {
        setLiveScanStatus(`${result.coverage ?? '本地日线'} · 实算 ${result.scannedCount} / 目录 ${result.universeCount ?? result.scannedCount} · 命中 ${result.matchedCount}`);
        return;
      }
      await refreshLivePortfolioPrices();
      setLivePortfolios((items) => items.map((portfolio) => {
        const updated = result.results.find((item) => item.instrumentId === portfolio.instrumentId);
        return updated
          ? { ...portfolio, latestTimestamp: updated.timestamp, latestClose: updated.close, presetIds: updated.presetIds, presetNames: updated.presetNames, updatedAt: new Date().toISOString() }
          : portfolio;
      }));
      if (liveMode && liveContext) {
        const updated = result.results.find((item) => item.instrumentId === liveContext.instrumentId);
        if (updated) {
          setLiveContext((current) => current
            ? { ...current, presetIds: updated.presetIds, presetNames: updated.presetNames }
            : current);
        }
      }
      setLiveScanStatus(`已扫描 ${result.scannedCount.toLocaleString()} 个品种，命中 ${result.matchedCount.toLocaleString()} 个。`);
    } catch (error) {
      setLiveScanError(normalizeLiveScanError(error));
      setLiveScanStatus("");
    } finally {
      setLiveScanRunning(false);
    }
  };

  const rememberRecentLiveResult = (result: LiveMarketResult) => {
    setRecentLiveResults((items) => [
      result,
      ...items.filter((item) => item.instrumentId !== result.instrumentId),
    ].slice(0, 50));
  };

  const openLiveScanResult = (
    result: LiveMarketResult,
    index?: number,
    source: LiveNavigatorSource = "scan",
    targetTimeframe = "1d",
    fromCoverage = false,
  ) => {
    preemptStartupRandom();
    rememberRecentLiveResult(result);
    liveRequestTimeframeRef.current = targetTimeframe;
    setLiveEntryFromCoverage(fromCoverage);
    const switchingInstrument = !liveMode || liveContext?.instrumentId !== result.instrumentId;
    if (switchingInstrument) {
      // Do not let the previous replay/live symbol remain visible while its
      // snapshot is loading. The live portfolio for the target symbol is
      // restored by loadBars from the symbol-keyed ledger.
      setPositions([]);
      setPendingOrders([]);
      setExecutions([]);
      setOrderRejections([]);
      setOrderType("market");
      setOrderTriggerPrice("");
      setOrderStopLoss("");
      setOrderTakeProfit("");
      setDrawings([]);
      setDrawingUndoStack([]);
      setDrawingRedoStack([]);
      setClearNonce((nonce) => nonce + 1);
      const liveDefaults = liveAccountRuntimeDefaultsForMarket(appSettingsRef.current, result.market);
      setTradingMode(liveDefaults.tradingMode);
      setInitialCapital(liveDefaults.initialCapital);
      setCashBalance(liveDefaults.initialCapital);
      setExecutionProfile(appSettingsRef.current.executionProfile);
      setPositionSizeMode("fixed");
      setRiskPercent(appSettingsRef.current.riskPercent);
      setProtectionPriceSelection(null);
      eventSequenceRef.current = 0;
      setEvents([]);
      setDecision(defaultDecision);
      setDecisionSubmissions([]);
      setSelectedDecisionId("");
      setDecisionTarget(null);
      setEditingDecisionId("");
      setOrderPanelTab("positions");
    }
    setTrainingNavigatorActive(false);
    livePersistSignatureRef.current = "";
    setShowLiveScan(false);
    const sourceResults = getLiveNavigatorResults(source);
    // Instrument identity is authoritative.  A numeric index can come from
    // another view whose ordering has changed since the row was rendered.
    const identityIndex = sourceResults.findIndex((item) => item.instrumentId === result.instrumentId);
    const resolvedIndex = identityIndex >= 0 ? identityIndex : (index ?? -1);
    const nextIndex = sourceResults.length
      ? Math.min(sourceResults.length - 1, Math.max(0, resolvedIndex >= 0 ? resolvedIndex : 0))
      : Math.max(0, resolvedIndex >= 0 ? resolvedIndex : 0);
    setLiveNavigatorSource(source);
    setLiveScanIndex(nextIndex);
    setLiveNavigatorResume({ source: source === "list" ? "scan" : source, index: nextIndex, instrumentId: result.instrumentId });
    if (source === "scan") setLiveScanResume({ index: nextIndex, instrumentId: result.instrumentId });
    restoreRequestRef.current = null;
    newTaskRequestRef.current = null;
    liveRequestRef.current = result;
    setInstrumentId(result.instrumentId);
    setTimeframe(targetTimeframe);
    setLiveMode(true);
    setLiveContext(result);
    setView("replay");
    setLoadNonce((value) => value + 1);
  };

  const liveWatchExists = Boolean(liveContext && liveWatchlist.some((item) => item.instrumentId === liveContext.instrumentId));
  const addLiveWatch = () => {
    if (!liveMode || !liveContext || !currentBar) return;
    const observationPrice = Number.isFinite(currentBar.open) && currentBar.open > 0
      ? currentBar.open
      : currentBar.close;
    const nextRecord: LiveWatchRecord = {
      id: `watch:${liveContext.instrumentId}`,
      instrumentId: liveContext.instrumentId,
      symbol: liveContext.symbol,
      name: liveContext.name,
      market: liveContext.market,
      latestTimestamp: currentBar.timestamp,
      latestClose: currentBar.close,
      observationTimestamp: currentBar.timestamp,
      observationClose: observationPrice,
      scanTimestamp: liveContext.timestamp,
      presetIds: liveContext.presetIds,
      presetNames: liveContext.presetNames,
      updatedAt: new Date().toISOString(),
    };
    setLiveWatchlist((items) => [nextRecord, ...items.filter((item) => item.instrumentId !== nextRecord.instrumentId)].slice(0, 500));
    setRuleNotice("已加入实时观望，不会计入训练或实时模拟交易表现");
    setSaveState("实时观望已记录");
  };

  const addWatchlistFavorite = (item: WatchlistItem) => {
    if (!liveStateReady || liveWatchlist.some(watch => watch.instrumentId === item.instrumentId)) return;
    if (liveWatchlist.length >= 500) return "自选最多 500 个品种，请先移除不需要的品种。";
    const latest = liveScanData?.results.find(result => result.instrumentId === item.instrumentId);
    const next: LiveWatchRecord = {
      ...item, market: item.market as LiveWatchMarket, id: `watch:${item.instrumentId}`,
      latestTimestamp: latest?.timestamp ?? 0, latestClose: latest?.close ?? 0,
      scanTimestamp: latest?.timestamp ?? 0, presetIds: latest?.presetIds ?? [], presetNames: latest?.presetNames ?? [], updatedAt: new Date().toISOString(),
    };
    setLiveWatchlist(items => [next, ...items.filter(watch => watch.instrumentId !== item.instrumentId)].slice(0, 500));
  };

  const removeLiveWatch = (instrumentId: string) => {
    setLiveWatchlist((items) => items.filter((item) => item.instrumentId !== instrumentId));
  };

  const toggleLiveWatchFromNavigator = () => {
    if (!liveMode || !liveContext || !currentBar) return;
    if (liveWatchExists) {
      removeLiveWatch(liveContext.instrumentId);
    setRuleNotice("已从自选移除，不会计入训练或实时模拟交易表现");
      setSaveState("自选已更新");
      return;
    }
    addLiveWatch();
  };

  const toggleLiveWatchFromCoverage = (item: Coverage) => {
    const marketCode = performanceMarketCode(item.market, item.id);
    if (marketCode !== "CN" && marketCode !== "US" && marketCode !== "FX" && marketCode !== "GOLD") {
      setImportStatus("当前市场暂不支持加入自选");
      return;
    }
    const market = marketCode as LiveWatchMarket;
    const existing = liveWatchlist.find((watch) => watch.instrumentId === item.id);
    if (existing) {
      removeLiveWatch(item.id);
      setImportStatus(`已将 ${item.symbol} 移出自选`);
      return;
    }
    const latest = liveScanData?.results.find((result) => result.instrumentId === item.id);
    const currentPrice = item.id === instrument.id && currentBar ? currentBar.close : undefined;
    const latestClose = latest?.close ?? currentPrice ?? 0;
    const latestTimestamp = latest?.timestamp ?? item.lastTimestamp;
    const nextRecord: LiveWatchRecord = {
      id: `watch:${item.id}`,
      instrumentId: item.id,
      symbol: item.symbol,
      name: item.name,
      market,
      latestTimestamp,
      latestClose,
      ...(latestClose > 0 ? { observationTimestamp: latestTimestamp, observationClose: latestClose } : {}),
      scanTimestamp: latestTimestamp,
      presetIds: latest?.presetIds ?? [],
      presetNames: latest?.presetNames ?? [],
      updatedAt: new Date().toISOString(),
    };
    setLiveWatchlist((items) => [nextRecord, ...items.filter((watch) => watch.instrumentId !== item.id)].slice(0, 500));
    setImportStatus(`已将 ${item.symbol} 加入自选`);
  };

  const openCoverageWatch = (item: Coverage) => {
    const marketCode = performanceMarketCode(item.market, item.id);
    const targetTimeframe = TIMEFRAME_IDS.includes(item.timeframe as typeof TIMEFRAME_IDS[number])
      ? item.timeframe
      : "1d";
    const latest = liveScanData?.results.find((result) => result.instrumentId === item.id);
    const latestIndex = liveScanData?.results.findIndex((result) => result.instrumentId === item.id) ?? -1;
    openLiveScanResult({
      instrumentId: item.id,
      symbol: item.symbol,
      name: item.name,
      market: marketCode as LiveWatchMarket,
      timestamp: latest?.timestamp ?? item.lastTimestamp,
      close: latest?.close ?? 0,
      changePct: latest?.changePct ?? 0,
      volume: latest?.volume ?? 0,
      turnover: latest?.turnover ?? 0,
      averageVolume: latest?.averageVolume ?? 0,
      averageTurnover: latest?.averageTurnover ?? 0,
      presetIds: latest?.presetIds ?? [],
      presetNames: latest?.presetNames ?? [],
    }, latestIndex >= 0 ? latestIndex : 0, "scan", targetTimeframe, true);
  };

  const openInstrumentWatch = (nextInstrumentId: string) => {
    const selected = availableInstruments.find((item) => item.id === nextInstrumentId);
    if (!selected) return;
    const nextAvailableTimeframes = availableTimeframesForInstrument(
      availableInstruments,
      nextInstrumentId,
      timeframes,
    );
    const targetTimeframe = resolveAvailableTimeframe(nextAvailableTimeframes, "1d");
    const marketCode = performanceMarketCode(selected.market, selected.id);
    const latest = liveScanData?.results.find((result) => result.instrumentId === nextInstrumentId);
    const latestIndex = liveScanData?.results.findIndex((result) => result.instrumentId === nextInstrumentId) ?? -1;
    openLiveScanResult({
      instrumentId: selected.id,
      symbol: selected.short,
      name: selected.label,
      market: marketCode as LiveWatchMarket,
      timestamp: latest?.timestamp ?? 0,
      close: latest?.close ?? 0,
      changePct: latest?.changePct ?? 0,
      volume: latest?.volume ?? 0,
      turnover: latest?.turnover ?? 0,
      averageVolume: latest?.averageVolume ?? 0,
      averageTurnover: latest?.averageTurnover ?? 0,
      presetIds: latest?.presetIds ?? [],
      presetNames: latest?.presetNames ?? [],
    }, latestIndex >= 0 ? latestIndex : 0, "scan", targetTimeframe, true);
  };

  const moveLiveScanResult = (direction: -1 | 1) => {
    const results = getLiveNavigatorResults(liveNavigatorSource);
    if (!results.length) return;
    const activeInstrumentId = liveContext?.instrumentId
      ?? (liveNavigatorResume.source === liveNavigatorSource ? liveNavigatorResume.instrumentId : undefined);
    const savedIndex = activeInstrumentId
      ? results.findIndex((result) => result.instrumentId === activeInstrumentId)
      : -1;
    const currentIndex = savedIndex >= 0
      ? savedIndex
      : Math.min(results.length - 1, Math.max(0, liveScanIndex));
    const nextIndex = (currentIndex + direction + results.length) % results.length;
    openLiveScanResult(results[nextIndex], nextIndex, liveNavigatorSource);
  };

  const restoreLiveScan = () => {
    const results = liveScanData?.results ?? [];
    if (!results.length) {
      setLiveScanStatus("暂无可恢复的筛选结果，请先运行一次筛选");
      return;
    }
    const nextIndex = selectLiveNavigatorIndex(results, liveScanResume.instrumentId, liveScanResume.index);
    openLiveScanResult(results[nextIndex], nextIndex, "scan");
  };

  const startReplacementTraining = () => {
    if (trainingTask?.randomRun) return;
    saveCompletedTrainingRef.current = false;
    setShowRandomComplete(false);
    setTrainingNavigatorActive(false);
    const nextRandomSeed = createUuid();
    const nextSessionId = createUuid();
    const baseTask = trainingTask ?? createLegacyTrainingTask(bars, Math.max(0, Math.floor(bars.length * 0.68)));
    const nextTask: TrainingTask = {
      ...baseTask,
      status: baseTask.startCursor >= baseTask.endCursor ? "completed" : "active",
      completedAt: undefined,
    };
    const nextCursor = nextTask.startCursor;
    setCursor(nextCursor);
    setTrainingTask(nextTask);
    setPlaying(false);
    setPositions([]);
    setPendingOrders([]);
    setExecutions([]);
    setOrderRejections([]);
    setOrderType(appSettingsRef.current.orderType);
    setOrderTriggerPrice("");
    setOrderStopLoss("");
    setOrderTakeProfit("");
    setRuleNotice("");
    setDecision(defaultDecision);
    setDecisionSubmissions([]);
    setSelectedDecisionId("");
    setDecisionTarget(null);
    setEditingDecisionId("");
    setDecisionDraftBeforeBackfill(null);
    setFixedOrderQuantity({});
    setPositionSizeMode(appSettingsRef.current.positionSizeMode);
    setRiskPercent(appSettingsRef.current.riskPercent);
    setCashBalance(initialCapital);
    setExecutionProfile(appSettingsRef.current.executionProfile);
    setProtectionPriceSelection(null);
    setDrawings([]);
    setDrawingUndoStack([]);
    setDrawingRedoStack([]);
    setClearNonce(Date.now());
    setOrderPanelTab("positions");
    setSessionId(nextSessionId);
    setRandomSeed(nextRandomSeed);
    eventSequenceRef.current = 1;
    setEvents([createTrainingEvent(1, "session_created", bars[nextCursor]?.timestamp, {
      instrumentId,
      timeframe,
      snapshotId: dataSnapshotId,
      snapshotHash,
      randomSeed: nextRandomSeed,
      startCursor: nextCursor,
      endCursor: nextTask.endCursor,
      trainingMode: nextTask.mode,
      restarted: true,
      marketRuleId: marketRules.id,
      marketRuleVersion: marketRules.version,
      tradingMode,
      initialCapital,
    })]);
    setSaveState("新训练 · 尚未保存");
  };

  const resetTraining = () => {
    if (!rewindLocked) startReplacementTraining();
  };

  const saveSession = async () => {
    if (trashPreview) {
      setSaveState(duplicateTrainingPreview ? "重复训练预览不会保存训练" : "回收站查看模式不会保存训练");
      return;
    }
    if (liveMode) {
      const hasContent = hasDecisionContent(currentEntryDecision, decisionSubmissions);
      if (liveContext && currentBar && hasContent) {
        const savedAt = new Date().toISOString();
        const existingPortfolio = livePortfoliosRef.current.find((item) => item.instrumentId === liveContext.instrumentId);
        const nextRecord: LivePortfolioRecord = {
          id: liveContext.instrumentId,
          instrumentId: liveContext.instrumentId,
          ...(existingPortfolio?.accountId ? { accountId: existingPortfolio.accountId } : {}),
          symbol: liveContext.symbol,
          name: liveContext.name,
          market: liveContext.market,
          latestTimestamp: currentBar.timestamp,
          latestClose: currentBar.close,
          scanTimestamp: liveContext.timestamp,
          presetIds: liveContext.presetIds,
          presetNames: liveContext.presetNames,
          positions,
          pendingOrders,
          executions,
          orderRejections,
          tradingMode,
          initialCapital,
          cashBalance,
          decision: { ...currentEntryDecision, reasons: [...currentEntryDecision.reasons] },
          decisionSubmissions: decisionSubmissions.map((submission) => ({
            ...submission,
            decision: { ...submission.decision, reasons: [...submission.decision.reasons] },
          })),
          ...(existingPortfolio?.lastProcessedTimestamp == null
            ? {}
            : { lastProcessedTimestamp: existingPortfolio.lastProcessedTimestamp }),
          ...(existingPortfolio?.lastProcessedRevision == null
            ? {}
            : { lastProcessedRevision: existingPortfolio.lastProcessedRevision }),
          ...(existingPortfolio?.corporateActionEvents?.length
            ? { corporateActionEvents: existingPortfolio.corporateActionEvents }
            : {}),
          updatedAt: savedAt,
        };
        livePersistSignatureRef.current = JSON.stringify(nextRecord);
        setLivePortfolios((items) => [
          nextRecord,
          ...items.filter((item) => item.instrumentId !== nextRecord.instrumentId),
        ].slice(0, 500));
      }
      setSaveState(hasContent ? "实时模拟决策已保存" : "实时模拟观察已保存");
      return;
    }
    setSaveState("保存中…");
    const savedEvent = appendEvent("session_manually_saved");
    const saved = await persistTrainingState({
      ...trainingState,
      events: [...trainingState.events, savedEvent],
    }, "已手动保存");
    if (saved) trainingAutosaveGateRef.current = markTrainingAutosaveSaved(trainingAutosaveGateRef.current, trainingMutationSignature);
  };

  const resumeSession = (
    session: TrainingSession,
    preview = false,
    navigatorSessions?: ReviewSessionHeader[],
    previewKind?: RestorePreviewKind,
  ) => {
    try {
      const state = parseTrainingState(JSON.parse(session.stateJson));
      if (!state) throw new Error("invalid session");
      const resolvedPreviewKind = preview ? previewKind ?? "trash" : undefined;
      if (resolvedPreviewKind !== "duplicate") setDuplicateTrainingPreview(null);
      if (preview || !navigatorSessions?.length) {
        setTrainingNavigatorActive(false);
      } else {
        const sessions = navigatorSessions.some((item) => item.id === session.id)
          ? navigatorSessions.map((item) => item.id === session.id ? session : item)
          : [session, ...navigatorSessions];
        setTrainingNavigatorSessions(sessions);
        setTrainingNavigatorIndex(Math.max(0, sessions.findIndex((item) => item.id === session.id)));
        setTrainingNavigatorActive(sessions.length > 1);
      }
      setReviewedSession(null);
      queueRestore({ ...session, state, preview, previewKind: resolvedPreviewKind });
      return true;
    } catch {
      setImportStatus(preview ? "这条训练记录不完整，无法查看训练。" : "这条训练记录不完整，暂时无法恢复。");
      return false;
    }
  };

  const returnFromDuplicateTrainingPreview = () => {
    const returnSession = duplicateTrainingPreview?.returnSession;
    setDuplicateTrainingPreview(null);
    setReviewedSession(null);
    if (!returnSession) return;
    resumeSession(returnSession, false);
  };

  const moveTrainingSession = (direction: -1 | 1) => {
    if (!trainingNavigatorSessions.length) return;
    const nextIndex = (trainingNavigatorIndex + direction + trainingNavigatorSessions.length) % trainingNavigatorSessions.length;
    const nextSession = trainingNavigatorSessions[nextIndex];
    if (!nextSession) return;
    void openReviewHistoryRecord(nextSession, "resume", trainingNavigatorSessions);
  };

  const viewCompletedTraining = () => {
    preemptStartupRandom();
    setShowRandomComplete(false);
    setQuickRandomError("");
  };

  const deleteTrainingSessions = async (summaries: { session: ReviewSessionHeader; hasMeaningfulActivity?: boolean }[], emptyOnly = false) => {
    if (sessionCleanupRunningRef.current) return;
    const candidates = summaries.filter((summary) => !emptyOnly || summary.hasMeaningfulActivity === false);
    if (!candidates.length) return;
    const scope = emptyOnly ? "当前筛选中没有操作和决策的" : "选中的";
    const activeWarning = candidates.some((summary) => summary.session.id === sessionId)
      ? "当前训练也在其中，移入后将开始一场新的空白训练。" : "";
    if (!window.confirm(`确定将${scope} ${candidates.length} 场训练移入回收站吗？${activeWarning}移入后仍可在回收站恢复。`)) return;
    sessionCleanupRunningRef.current = true;
    const candidateIds = new Set(candidates.map((summary) => summary.session.id));
    const removedSummaries = sessionSummaries.filter((summary) => candidateIds.has(summary.session.id));
    if (reviewDetailStatus && candidateIds.has(reviewDetailStatus.id)) {
      reviewDetailLoadRef.current?.abort();
      setReviewDetailStatus(null);
    }
    setReviewHistoryHeaders((items) => items.filter((header) => !candidateIds.has(header.id)));
    setEmptySessionCleanupRunning(true);
    setSessionSummaries((items) => items.filter((summary) => !candidateIds.has(summary.session.id)));
    const deletedIds = new Set<string>();
    const failedSummaries: ReviewSessionHeader[] = [];
    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];
      setSessionCleanupStatus(`正在清理训练（${index + 1}/${candidates.length}）…`);
      try {
        await reviewGateway.deleteSession(candidate.session.id);
        deletedIds.add(candidate.session.id);
      } catch {
        failedSummaries.push(candidate.session);
      }
    }

    if (failedSummaries.length) {
      setSessionSummaries((items) => (
        [...items, ...removedSummaries.filter((summary) => !deletedIds.has(summary.session.id))]
          .sort(compareTrainingSessionSummariesByCreatedAt)
      ));
      setReviewHistoryHeaders((items) => [...items, ...failedSummaries].sort(compareTrainingSessionsByCreatedAt));
      setSessionCleanupStatus(`已清理 ${deletedIds.size} 场，另有 ${failedSummaries.length} 场未能移入回收站，请稍后重试。`);
    } else {
      setSessionCleanupStatus(`已将 ${deletedIds.size} 场训练移入回收站。`);
    }

    setTrainingNavigatorSessions((items) => items.filter((item) => !deletedIds.has(item.id)));
    if (reviewedSession && deletedIds.has(reviewedSession.session.id)) setReviewedSession(null);
    const localDraft = settingsGateway.loadLastDraft<{ id?: string }>();
    if (localDraft?.id && deletedIds.has(localDraft.id)) settingsGateway.removeLastDraft();
    if (deletedIds.has(sessionId)) {
      startReplacementTraining();
      setSessionCleanupStatus(failedSummaries.length
        ? `原训练已移入回收站；已清理 ${deletedIds.size} 场，另有 ${failedSummaries.length} 场失败。`
        : "原训练已移入回收站，已开始一场新的空白训练");
    }
    sessionCleanupRunningRef.current = false;
    setEmptySessionCleanupRunning(false);
    setReviewHistoryRevision((revision) => revision + 1);
  };

  const updateDecision = (field: keyof Decision, value: string | string[]) => {
    setDecision(previous => ({ ...previous, [field]: value }));
    setSaveState("决策草稿已更新");
  };

  const commitReasonTags = (value: string[]) => {
    const nextTags = normalizeReasonTags(value);
    const previousTags = pendingReasonTagsRef.current ?? reasonTags;
    const added = nextTags.filter(tag => !previousTags.includes(tag));
    const removed = previousTags.filter(tag => !nextTags.includes(tag));
    const pending = pendingReasonTagChangesRef.current;
    pendingReasonTagChangesRef.current = {
      added: [...new Set([...(pending?.added ?? []), ...added])].filter(tag => !removed.includes(tag)),
      removed: [...new Set([...(pending?.removed ?? []), ...removed])].filter(tag => !added.includes(tag)),
    };
    deletedReasonTagsRef.current = updateDeletedDecisionReasonTags(previousTags, nextTags, deletedReasonTagsRef.current);
    setDeletedReasonTags(deletedReasonTagsRef.current);
    pendingReasonTagsRef.current = nextTags;
    setReasonTags(nextTags);
    setCustomReasonTags(nextTags.filter((tag) => !reasonOptions.includes(tag)));
  };

  const addCustomReasonTag = () => {
    if (!customReasonInput.trim()) return;
    const nextTag = normalizeDecisionTag(customReasonInput);
    if (!nextTag) return;
    if (!reasonTags.includes(nextTag)) commitReasonTags([...reasonTags, nextTag].slice(-30));
    if (!decision.reasons.includes(nextTag)) updateDecision("reasons", [...decision.reasons, nextTag]);
    setCustomReasonInput("");
  };

  const startEditReasonTag = (tag: string) => {
    setEditingReasonTag(tag);
    setEditingReasonInput(tag);
  };

  const cancelEditReasonTag = () => {
    setEditingReasonTag("");
    setEditingReasonInput("");
  };

  const saveReasonTagEdit = () => {
    const previousTag = editingReasonTag;
    const nextTag = editingReasonInput.trim() ? normalizeDecisionTag(editingReasonInput) : "";
    if (!previousTag || !nextTag) return;
    if (reasonTags.some((tag) => tag !== previousTag && tag === nextTag)) {
      setSaveState("标签不能为空，也不能与已有标签重名");
      return;
    }
    if (nextTag === previousTag) {
      cancelEditReasonTag();
      return;
    }
    commitReasonTags(reasonTags.map((tag) => tag === previousTag ? nextTag : tag));
    setDecision(current => renameDecisionReason(current, previousTag, nextTag));
    if (decisionDraftBeforeBackfill) {
      setDecisionDraftBeforeBackfill({
        ...decisionDraftBeforeBackfill,
        reasons: decisionDraftBeforeBackfill.reasons.map((reason) => reason === previousTag ? nextTag : reason),
      });
    }
    const affectedSubmissionCount = decisionSubmissions.filter((submission) => submission.decision.reasons.includes(previousTag)).length;
    setDecisionSubmissions((items) => items.map((submission) => submission.decision.reasons.includes(previousTag)
      ? {
        ...submission,
        decision: renameDecisionReason(submission.decision, previousTag, nextTag),
      }
      : submission));
    appendEvent("reason_tag_updated", {
      previousTag,
      nextTag,
      affectedSubmissionCount,
    });
    cancelEditReasonTag();
    setSaveState(`交易理由标签已改为“${nextTag}” · 已同步 ${affectedSubmissionCount} 份历史决策`);
  };

  const deleteReasonTag = (tag: string) => {
    if (!window.confirm(`确定删除交易理由标签“${tag}”吗？历史决策会保留原文字，不会被篡改。`)) return;
    commitReasonTags(reasonTags.filter((item) => item !== tag));
    setDecision((current) => ({
      ...current,
      reasons: current.reasons.filter((reason) => reason !== tag),
    }));
    if (decisionDraftBeforeBackfill) {
      setDecisionDraftBeforeBackfill({
        ...decisionDraftBeforeBackfill,
        reasons: decisionDraftBeforeBackfill.reasons.filter((reason) => reason !== tag),
      });
    }
    if (editingReasonTag === tag) cancelEditReasonTag();
    appendEvent("reason_tag_deleted", { tag });
    setSaveState(`交易理由标签“${tag}”已删除 · 历史决策保留原记录`);
  };

  const openDecisionForCandle = useCallback((target: CandleContextTarget, options?: { preserveChartViewport?: boolean }) => {
    const targetCursor = showingCanonicalChart
      ? bars.findIndex((bar) => bar.timestamp === target.timestamp)
      : findTimeframeViewCursor(bars, Math.min(bars[cursor]?.timestamp ?? 0,
          replayTimeframeEnd(target.timestamp, chartTimeframe, instrument.timezone,
            instrument.market.toUpperCase() === "FX" || /\.FX$/i.test(instrument.id)) - 1));
    if (targetCursor < 0 || targetCursor > cursor) return;
    const targetBar = bars[targetCursor];
    if (!decisionTarget) {
      setDecisionDraftBeforeBackfill({
        ...decision,
        reasons: [...decision.reasons],
      });
      if (options?.preserveChartViewport) {
        if (!orderStopLoss && Number(decision.stop) > 0) setOrderStopLoss(decision.stop);
        if (!orderTakeProfit && Number(decision.target) > 0) setOrderTakeProfit(decision.target);
      }
    }
    if (!decisionTarget || editingDecisionId) setDecision(defaultDecision);
    setEditingDecisionId("");
    setBackfillAssociation("associate");
    setDecisionTarget({
      dataIndex: targetCursor,
      timestamp: targetBar.timestamp,
      referencePrice: targetBar.close,
    });
    setSelectedDecisionId("");
    setPlaying(false);
    setSaveState("正在补写历史 K 线决策");
    revealDecision();
    if (!options?.preserveChartViewport) requestAnimationFrame(() => decisionPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }, [bars, chartTimeframe, cursor, decision, revealDecision, decisionTarget, editingDecisionId, instrument.id, instrument.market, instrument.timezone, orderStopLoss, orderTakeProfit, showingCanonicalChart]);

  const cancelDecisionBackfill = () => {
    if (decisionDraftBeforeBackfill) setDecision(decisionDraftBeforeBackfill);
    setDecisionDraftBeforeBackfill(null);
    setDecisionTarget(null);
    setBackfillAssociation("associate");
    setEditingDecisionId("");
    setSelectedDecisionId("");
    setProtectionPriceSelection(null);
    setDrawingRequest(null);
    setSaveState("已取消补写，原决策草稿已恢复");
  };

  const editDecision = useCallback((submission: DecisionSubmission, options?: { preserveChartViewport?: boolean }) => {
    const targetCursor = bars.findIndex(bar => bar.timestamp === submission.barTimestamp);
    const targetBar = bars[targetCursor];
    if (!targetBar || targetCursor < 0 || targetCursor > cursor) {
      setSaveState("这份决策对应的 K 线当前不可见，暂时无法编辑");
      return;
    }
    if (!decisionDraftBeforeBackfill) setDecisionDraftBeforeBackfill({
      ...decision,
      reasons: [...decision.reasons],
    });
    setSelectedTradeId('');
    setEditingDecisionId(submission.id);
    setDecision({ ...submission.decision, reasons: [...submission.decision.reasons] });
    setDecisionTarget({
      dataIndex: targetCursor,
      timestamp: targetBar.timestamp,
      referencePrice: targetBar.close,
    });
    setSelectedDecisionId(submission.id);
    setProtectionPriceSelection(null);
    setDrawingRequest(null);
    setPlaying(false);
    setSaveState("正在编辑事前决策");
    revealDecision();
    if (!options?.preserveChartViewport) requestAnimationFrame(() => decisionPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }));
  }, [bars, cursor, decision, decisionDraftBeforeBackfill, revealDecision]);

  const deleteDecision = (submission: DecisionSubmission) => {
    if (!window.confirm("确定删除这份决策吗？关联的多空仓位绘图将一并删除。决策会从盘面标记和复盘记录中移除，但删除事件仍会保留在训练审计日志中。")) return;
    const prune = (items: PersistedDrawing[]) => withoutDecisionPositions(items, decisionSubmissions, submission.id);
    const remaining = prune(drawings);
    setDrawingUndoStack(history => history.map(prune));
    setDrawingRedoStack(history => history.map(prune));
    if (remaining.length !== drawings.length) {
      setDrawings(remaining);
      setDrawingsRestoreNonce(n => n + 1);
      if (!remaining.some(item => item.id === selectedDrawingId)) setSelectedDrawingId("");
      appendEvent("drawings_changed", { action: "change", drawings: remaining });
    }
    setDecisionSubmissions((items) => removeDecisionRecord(items, submission.id));
    if (!liveMode && !trashPreview) {
      const primaryLinks = new Map<string, string>();
      for (const position of positions) {
        if (position.decisionSubmissionId !== submission.id) continue;
        const next = tradeDecisionLinks.get(position.id)?.find(id => id !== submission.id);
        primaryLinks.set(position.id, next ?? DECISION_TRADE_UNLINKED);
      }
      if (primaryLinks.size) updateDecisionTradePrimaryLinks(primaryLinks);
    }
    if (editingDecisionId === submission.id) {
      cancelDecisionBackfill();
    }
    setSelectedDecisionId("");
    appendEvent("decision_deleted", {
      submissionId: submission.id,
      cursor: submission.cursor,
      decision: submission.decision,
      submittedAt: submission.submittedAt,
      backfilled: Boolean(submission.backfilled),
    }, submission.barTimestamp);
    setSaveState("决策已删除 · 将自动保存");
  };

  const selectDecisionForEditing = (id: string) => {
    setSelectedTradeId("");
    const submission = decisionSubmissions.find(item => item.id === id);
    if (submission) editDecision(submission, { preserveChartViewport: true });
  };
  const locateDecision = (record: DecisionRecord) => { openReviewEvidence(record.barTimestamp, "计划"); selectDecisionForEditing(record.id); };

  const selectChartTrade = (id: string, event: "entry" | "exit" = "entry", rewind = false) => {
    const pending = pendingOrders.find(order => order.positionId === id);
    const position = positions.find(position => position.id === id) ?? (pending ? { entryTimestamp: pending.createdAt, exitTimestamp: undefined } : undefined);
    if (!position) return;
    if (editingDecisionId) cancelDecisionBackfill();
    const timestamp = event === "exit" ? position.exitTimestamp ?? position.entryTimestamp : position.entryTimestamp;
    setSelectedDecisionId("");
    setSelectedTradeId(id);
    setPlaying(false);
    if (rewind) openReviewEvidence(timestamp, event === "exit" ? "平仓" : "开仓");
    else setReplayEvidenceFocus(previous => ({ timestamp, sessionId, cursor, tradeId: id, nonce: (previous?.nonce ?? 0) + 1 }));
  };

  const exitTradeInspection = () => {
    if (editingDecisionId) cancelDecisionBackfill();
    setSelectedTradeId('');
    setSelectedDecisionId('');
    setReplayEvidenceFocus(null);
  };

  const linkDecisionPositions = (submissionId: string, positionIds: string[]) => {
    const ids = new Set(positionIds);
    setPositions(items => items.map(position => ids.has(position.id) && !position.decisionSubmissionId
      ? { ...position, decisionSubmissionId: submissionId }
      : position));
    setExecutions(items => items.map(execution => ids.has(execution.positionId) && !execution.decisionSubmissionId
      ? { ...execution, decisionSubmissionId: submissionId }
      : execution));
  };

  const updateDecisionTradePrimaryLinks = (primaryLinks: ReadonlyMap<string, string>) => {
    setPositions(items => items.map(position => {
      const decisionSubmissionId = primaryLinks.get(position.id);
      return decisionSubmissionId === undefined ? position : { ...position, decisionSubmissionId };
    }));
    setExecutions(items => items.map(execution => {
      const decisionSubmissionId = primaryLinks.get(execution.positionId);
      return decisionSubmissionId === undefined ? execution : { ...execution, decisionSubmissionId };
    }));
  };

  const changeDecisionTradeLink = (positionId: string, link: boolean) => {
    if (!canLinkDecisionTrade || !activeDecisionSubmission) return;
    const previous = tradeDecisionLinks.get(positionId);
    if (!previous) return;
    const submissionId = activeDecisionSubmission.id;
    if (previous.includes(submissionId) === link) {
      if (link) setSaveState("这笔交易已关联当前计划");
      return;
    }
    const decisionSubmissionIds = link ? [...previous, submissionId] : previous.filter(id => id !== submissionId);
    if (decisionSubmissionIds[0] !== previous[0]) {
      updateDecisionTradePrimaryLinks(new Map([[positionId, decisionSubmissionIds[0] ?? DECISION_TRADE_UNLINKED]]));
    }
    const event = appendEvent(link ? "decision_trade_linked" : "decision_trade_unlinked", { submissionId, positionId, decisionSubmissionIds });
    if (link) { setSelectedDecisionId(""); setSelectedTradeId(""); setReplayEvidenceFocus(null); }
    pendingTradeLinkSaveRef.current = event.id;
    setSaveState("正在保存交易关联…");
  };

  const prepareTradeSelection = () => {
    setPlaying(false);
    setDrawingRequest(null);
    setDrawingTextTool(null);
    setProtectionPriceSelection(null);
    chartAreaRef.current?.scrollIntoView({ block: "nearest" });
  };

  const beginDecisionTradeSelection = () => {
    prepareTradeSelection();
    setTradeLinkTarget(tradeLinkScope);
  };

  const submitDecision = () => {
    const editingSubmission = editingDecisionId
      ? decisionSubmissions.find((submission) => submission.id === editingDecisionId)
      : undefined;
    const backfillTarget = !editingSubmission && decisionTarget && decisionTarget.dataIndex <= cursor ? decisionTarget : null;
    const targetCursor = backfillTarget?.dataIndex ?? cursor;
    const targetBar = bars[targetCursor] ?? currentBar;
    if (!targetBar) return;
    try { validateDecisionPlan(decision); } catch (error) { setSaveState(error instanceof Error ? error.message : "决策未保存，请检查内容"); return; }
    if (editingSubmission) {
      const nextDecision: Decision = {
        ...decision,
        reasons: [...decision.reasons],
      };
      setDecisionSubmissions((items) => updateDecisionRecord(items, editingSubmission.id, nextDecision));
      setSelectedDecisionId("");
      appendEvent("decision_updated", {
        submissionId: editingSubmission.id,
        cursor: editingSubmission.cursor,
        previousDecision: editingSubmission.decision,
        decision: nextDecision,
        backfilled: Boolean(editingSubmission.backfilled),
      }, editingSubmission.barTimestamp);
      setDecision(current => draftAfterDecisionSaved(current, nextDecision));
      setDecisionDraftBeforeBackfill(null);
      setDecisionTarget(null);
      setBackfillAssociation("associate");
      setEditingDecisionId("");
      setSaveState("决策已更新 · 将自动保存");
      return;
    }
    const autoSubmission = !backfillTarget
      ? decisionSubmissions.find((item) => item.autoGenerated && item.barTimestamp === targetBar.timestamp)
      : undefined;
    const submission: DecisionSubmission = {
      id: autoSubmission?.id ?? createUuid(),
      barTimestamp: targetBar.timestamp,
      cursor: targetCursor,
      referencePrice: targetBar.close,
      decision: {
        ...decision,
        reasons: [...decision.reasons],
      },
      submittedAt: new Date().toISOString(),
      backfilled: Boolean(backfillTarget),
      recordedAtCursor: backfillTarget ? cursor : undefined,
    };
    const associatedBackfillPositionIds = backfillTarget && backfillAssociation === "associate"
      ? backfillCandidates.map((position) => position.id)
      : [];
    setDecisionSubmissions((items) => commitDecisionRecord(items, submission).records);
    if (associatedBackfillPositionIds.length) linkDecisionPositions(submission.id, associatedBackfillPositionIds);
    setSelectedDecisionId("");
    appendEvent("decision_submitted", {
      submissionId: submission.id,
      cursor: targetCursor,
      referencePrice: targetBar.close,
      decision: submission.decision,
      backfilled: Boolean(backfillTarget),
      recordedAtCursor: backfillTarget ? cursor : undefined,
      replacedAutoGenerated: Boolean(autoSubmission),
      associatedPositionIds: associatedBackfillPositionIds,
    }, targetBar.timestamp);
    if (backfillTarget) {
      setDecision(current => draftAfterDecisionSaved(current, submission.decision));
      setDecisionDraftBeforeBackfill(null);
      setDecisionTarget(null);
      setBackfillAssociation("associate");
      setSaveState(trainingComplete ? "补写决策已加入 · 将自动保存" : "补写决策已保存 · 回放位置未改变");
      return;
    }
    setDecision(current => draftAfterDecisionSaved(current, submission.decision));
    setSaveState("决策已保存");
  };

  const inspectSession = (session: TrainingSession, openReview = false) => {
    try {
      const state = parseTrainingState(JSON.parse(session.stateJson));
      if (!state) throw new Error("invalid session");
      setReviewedSession({ session, state });
      if (openReview) setView("review");
      return true;
    } catch {
      setImportStatus("这条训练记录不完整，无法查看复盘。");
      return false;
    }
  };

  const openReviewHistoryRecord = async (
    header: ReviewSessionHeader,
    action: "review" | "resume",
    navigatorSessions?: ReviewSessionHeader[],
  ) => {
    reviewDetailLoadRef.current?.abort();
    const controller = new AbortController();
    reviewDetailLoadRef.current = controller;
    setReviewDetailStatus({ id: header.id });
    try {
      const session = "stateJson" in header && typeof header.stateJson === "string"
        ? { ...header, stateJson: header.stateJson }
        : await reviewGateway.loadSessionDetail(header.id, controller.signal);
      if (controller.signal.aborted) return;
      const opened = action === "review" ? inspectSession(session, view === "performance") : resumeSession(session, false, navigatorSessions);
      if (!opened) throw new Error("这条训练记录不完整。");
      setReviewDetailStatus(null);
    } catch {
      if (!controller.signal.aborted) {
        setReviewDetailStatus({
          id: header.id,
          error: action === "review" ? "复盘记录读取失败，请重新选择这场训练。" : "训练记录读取失败，请再次点击继续训练。",
        });
      }
    } finally {
      if (reviewDetailLoadRef.current === controller) {
        reviewDetailLoadRef.current = null;
        if (controller.signal.aborted) setReviewDetailStatus(null);
      }
    }
  };

  const openDuplicateTrainingPreview = (duplicateMarketWarning: DuplicateMarketWarning) => {
    const now = new Date().toISOString();
    const returnSession: TrainingSession = {
      id: sessionId,
      instrumentId,
      timeframe,
      dataSnapshotId: dataSnapshotId || undefined,
      stateJson: JSON.stringify(trainingState),
      createdAt: now,
      updatedAt: now,
    };
    setDuplicateTrainingPreview({
      session: duplicateMarketWarning.session,
      state: duplicateMarketWarning.state,
      returnSession,
    });
    setReviewSessionFilters(defaultReviewSessionFilters);
    resumeSession(duplicateMarketWarning.session, true, undefined, "duplicate");
  };

  const openReviewEvidence = (timestamp: number, label: string) => {
    if (!Number.isFinite(timestamp)) return;
    if (reviewedSession) {
      const session = reviewedSession.session;
      setReviewedSession(null);
      queueRestore({
        ...session,
        state: { ...reviewedSession.state, cursorTimestamp: timestamp },
        preview: true,
        previewKind: duplicateTrainingPreview ? "duplicate" : "trash",
        evidenceTimestamp: timestamp,
      });
      return;
    }
    const targetCursor = bars.findIndex((bar) => bar.timestamp === timestamp);
    if (targetCursor < 0) {
      setSaveState("这条证据不在当前行情窗口中");
      return;
    }
    setPlaying(false);
    setSelectedDecisionId("");
    if (!liveMode && rewindLocked && targetCursor < cursor) {
      setReplayEvidenceFocus((previous) => ({ timestamp, sessionId, cursor, nonce: (previous?.nonce ?? 0) + 1 }));
    } else {
      setCursor(targetCursor);
    }
    setView("replay");
    setSaveState(`已定位${label} K 线`);
  };


  const syncDrawingProtection = (nextDrawings: PersistedDrawing[]) => {
    const protection = decisionProtectionFromDrawings(drawings, nextDrawings);
    if (!protection) return nextDrawings;
    const linkDrawing = (decisionSubmissionId?: string) => {
      const position = nextDrawings.findLast(item => item.name === 'trainingPosition' && item.points.length >= 3);
      return decisionSubmissionId && position ? nextDrawings.map(item => item === position
        ? { ...item, extendData: { ...item.extendData as object, decisionSubmissionId } } : item) : nextDrawings;
    };
    const stop = protection.stop?.toFixed(instrument.pricePrecision) ?? '', target = protection.target?.toFixed(instrument.pricePrecision) ?? '';
    if (decisionTarget) { setDecision(current => ({ ...current, stop, target })); setSaveState('计划保护价已更新 · 保存后生效'); return linkDrawing(editingDecisionId); }
    setOrderStopLoss(stop); setOrderTakeProfit(target);
    setDecision(current => ({ ...current, stop, target }));
    const linkedId = protection.stop != null || protection.target != null ? ensureProtectiveDecisionCard(protection.stop, protection.target, 'protective_levels_drawn_on_chart') : undefined;
    setSaveState(protection.stop != null || protection.target != null ? '图表仓位目标与止损已同步' : '图表仓位已删除，目标与止损已清空');
    return linkDrawing(linkedId);
  };

  const handleDrawingsChange = (nextDrawings: PersistedDrawing[]) => {
    if (drawingsEqual(drawings, nextDrawings)) return;
    nextDrawings = syncDrawingProtection(nextDrawings);
    setDrawingUndoStack((history) => [...history, drawings].slice(-60));
    setDrawingRedoStack([]);
    setDrawings(nextDrawings);
    if (selectedDrawingId && !nextDrawings.some((drawing) => drawing.id === selectedDrawingId)) {
      setSelectedDrawingId("");
    }
    appendEvent("drawings_changed", { action: "change", drawings: nextDrawings });
  };

  const handleChartDrawingsChange = (nextDrawings: PersistedDrawing[]) => {
    if (!projectDrawings) { handleDrawingsChange(nextDrawings); return; }
    handleDrawingsChange(remapReplayDrawingEdits(nextDrawings, drawings, chartDrawings, drawingBars, bars, drawingOffset));
  };

  const beginDrawing = (tool: DrawingTool) => {
    drawingPicker.selection?.cancel();
    setProtectionPriceSelection(null);
    setDrawingGroupOpen("");
    setSelectedDrawingId("");
    if (drawingRequiresContentBeforePlacement(tool.name)) {
      setDrawingText("");
      setDrawingRequest(null);
      setDrawingTextTool(tool);
      return;
    }
    setDrawingTextTool(null);
    setDrawingRequest(request => createDrawingRequest(tool, (request?.nonce ?? 0) + 1, drawingMagnetMode, drawingColor, drawingLineWidth));
  };

  const beginTextDrawing = () => {
    const text = drawingText.trim();
    if (!text || !drawingTextTool) return;
    setDrawingTextTool(null);
    setSelectedDrawingId("");
    setDrawingRequest(request => createDrawingRequest(drawingTextTool, (request?.nonce ?? 0) + 1, drawingMagnetMode, drawingColor, drawingLineWidth, text));
  };

  const updateDrawing = (drawingId: string, updates: Partial<PersistedDrawing>) => {
    const nextDrawings = drawings.map((drawing) => drawing.id === drawingId ? { ...drawing, ...updates } : drawing);
    handleDrawingsChange(nextDrawings);
    setDrawingsRestoreNonce((nonce) => nonce + 1);
  };

  const removeDrawing = (drawingId: string) => {
    handleDrawingsChange(drawings.filter((drawing) => drawing.id !== drawingId));
    setSelectedDrawingId("");
    setDrawingsRestoreNonce((nonce) => nonce + 1);
  };

  const undoDrawing = () => {
    const previous = drawingUndoStack.at(-1);
    if (!previous) return;
    setDrawingUndoStack((history) => history.slice(0, -1));
    setDrawingRedoStack((history) => [...history, drawings].slice(-60));
    syncDrawingProtection(previous);
    setDrawings(previous);
    setDrawingsRestoreNonce((nonce) => nonce + 1);
    appendEvent("drawings_changed", { action: "undo", drawings: previous });
  };

  const redoDrawing = () => {
    const next = drawingRedoStack.at(-1);
    if (!next) return;
    setDrawingRedoStack((history) => history.slice(0, -1));
    setDrawingUndoStack((history) => [...history, drawings].slice(-60));
    syncDrawingProtection(next);
    setDrawings(next);
    setDrawingsRestoreNonce((nonce) => nonce + 1);
    appendEvent("drawings_changed", { action: "redo", drawings: next });
  };

  const selectedDrawing = drawings.find((drawing) => drawing.id === selectedDrawingId) ?? null;
  const drawingScope = view === "replay" && chartTrainingInteractive && !liveMode && !trashPreview && !loading && !pickingDecisionTrade
    ? JSON.stringify([sessionId, instrument.id, chartTimeframe]) : "";
  const drawingPicker = useDrawingTradePicker(drawingScope, drawings, (id, extendData) => {
    updateDrawing(id, { extendData });
    setSelectedDrawingId("");
    setSelectedTradeId("");
    setReplayEvidenceFocus(null);
    return true;
  });

  const loadCoverage = useCallback(async () => {
    const request = activeCoverageRef.current;
    coverageLoadRef.current?.abort();
    const controller = new AbortController();
    coverageLoadRef.current = controller;
    setCoverageError("");
    try {
      const data = await marketDataGateway.loadCoverage<CoverageResponse>(
        request.page, coveragePageSize, request.query, request.market, controller.signal,
      );
      if (controller.signal.aborted || activeCoverageRef.current !== request) return;
      setCoverageResult({ ...data, scope: request.scope, page: request.page });
      const keys = new Set(data.coverage.map(coverageKey));
      setSelectedCoverageKeys(current => current.filter(key => keys.has(key)));
    } catch {
      if (!controller.signal.aborted && activeCoverageRef.current === request) setCoverageError(request.scope);
    }
  }, [marketDataGateway]);

  const removableCoverage = coverage.filter(item => item.source !== 'cn-unified-raw');
  const deleteSelectedCoverage = async () => {
    if (coverageDeleting) return;
    const selected = removableCoverage.filter((item) => selectedCoverageKeys.includes(coverageKey(item)));
    if (!selected.length) return;
    const localCount = new Set(
      selected.filter((item) => item.source.startsWith("baostock") || item.source.startsWith("tdx-official") || item.source.startsWith("local-zip")).map((item) => item.id),
    ).size;
    const explanation = localCount
      ? `\n\n其中包含 ${localCount} 个本机 A 股品种。本机周线/月线由日线生成，删除任一周期会同时删除该品种的日线和聚合周期。`
      : "";
    if (!window.confirm(`确定删除选中的 ${selected.length} 条数据记录？训练快照会保留，但当前行情库数据将被删除。${explanation}`)) return;
    setCoverageDeleting(true);
    try {
      const result = await marketDataGateway.deleteCoverage<{
        deletedRows?: number;
        deletedLocalInstruments?: number;
        error?: string;
      }>(selected.map((item) => ({
        id: item.id,
        timeframe: item.timeframe,
        adjustmentType: item.adjustmentType,
        source: item.source,
      })));
      setImportStatus(`删除完成：数据库 K 线 ${Number(result.deletedRows ?? 0).toLocaleString()} 根，本机 A 股品种 ${Number(result.deletedLocalInstruments ?? 0).toLocaleString()} 个。训练快照未受影响。`);
      setSelectedCoverageKeys([]);
      await Promise.all([loadCoverage(), loadInstrumentCatalog()]);
    } catch (error) {
      setImportStatus(error instanceof Error ? error.message : "删除失败");
    } finally {
      setCoverageDeleting(false);
    }
  };

  const instrumentCatalogLoadRef = useRef(0);
  const loadInstrumentCatalog = useCallback(async () => {
    const requestId = ++instrumentCatalogLoadRef.current;
    // The local data service can answer before its full catalog has finished
    // indexing.  Do not replace the seed catalog with that transient subset;
    // retry until A-share data is visible, then only keep a seed market when a
    // complete response still does not contain that market.
    const retryDelays = [0, 500, 1000, 2000, 4000];
    let catalog: AvailableInstrument[] = [];
    let clearedMarkets = new Set<string>();
    try {
      const readCatalogTaskStatus = async () => {
        try {
          const data = await marketDataGateway.loadCatalogTask<{ catalogTask?: { status?: string } }>();
          return data.catalogTask?.status ?? null;
        } catch {
          return null;
        }
      };
      for (let attempt = 0; attempt < retryDelays.length; attempt += 1) {
        if (retryDelays[attempt] > 0) {
          await new Promise<void>((resolve) => window.setTimeout(resolve, retryDelays[attempt]));
        }
        try {
          const data = await marketDataGateway.loadInstrumentCatalog<{ instruments?: Array<Instrument & { timeframes?: string[] }>; clearedMarkets?: string[] }>();
          const instruments = (data.instruments ?? [])
            .map(normalizeAvailableInstrument)
            .filter((item): item is AvailableInstrument => item !== null);
          catalog = instruments;
          clearedMarkets = new Set(data.clearedMarkets ?? []);
          const catalogTaskStatus = await readCatalogTaskStatus();
          const catalogIndexing = catalogTaskStatus != null
            && !["completed", "failed", "cancelled"].includes(catalogTaskStatus);
          if ((catalog.some((item) => marketRuleCode(item.market) === "CN") || clearedMarkets.size > 0) && !catalogIndexing) break;
        } catch {
          // The next attempt covers a data service that is still starting.
        }
      }

      const loadedMarkets = new Set(catalog.map((item) => marketRuleCode(item.market)));
      const fallbackMarkets = defaultInstruments.filter((item) => !loadedMarkets.has(marketRuleCode(item.market)) && !clearedMarkets.has(marketRuleCode(item.market)));
      const merged = [...fallbackMarkets, ...catalog];
      if (requestId === instrumentCatalogLoadRef.current) setAvailableInstruments(merged);
    } finally {
      if (requestId === instrumentCatalogLoadRef.current) setInstrumentCatalogReady(true);
    }
  }, [marketDataGateway]);

  const loadTrashSessions = useCallback(async () => {
    setTrashLoading(true);
    setTrashError("");
    try {
      const sessions = await reviewGateway.loadTrashSessions<TrainingSession>();
      setTrashSessions(sessions.sort(compareTrainingSessionsByCreatedAt));
    } catch (error) {
      setTrashError(error instanceof Error ? error.message : "读取回收站失败");
    } finally {
      setTrashLoading(false);
    }
  }, [reviewGateway]);

  const inspectTrashedSession = (session: TrainingSession) => {
    setShowTrash(false);
    setShowSettings(false);
    resumeSession(session, true);
  };

  const restoreTrashedSession = async (session: TrainingSession) => {
    if (trashActionId) return;
    if (!window.confirm(`恢复 ${session.instrumentId} · ${timeframeLabel(session.timeframe)} 这次训练吗？`)) return;
    setTrashActionId(session.id);
    setTrashError("");
    try {
      await reviewGateway.restoreSession(session.id);
      setTrashSessions((items) => items.filter((item) => item.id !== session.id));
      void loadSessions(true, true);
      setShowTrash(false);
      setShowSettings(false);
      resumeSession(session);
    } catch (error) {
      setTrashError(error instanceof Error ? error.message : "恢复训练失败");
    } finally {
      setTrashActionId("");
    }
  };

  const permanentlyDeleteTrashedSession = async (session: TrainingSession) => {
    if (trashActionId) return;
    if (!window.confirm(`确定彻底删除 ${session.instrumentId} · ${timeframeLabel(session.timeframe)} 吗？删除后无法恢复。`)) return;
    setTrashActionId(session.id);
    setTrashError("");
    try {
      await reviewGateway.deleteSession(session.id, true);
      setTrashSessions((items) => items.filter((item) => item.id !== session.id));
    } catch (error) {
      setTrashError(error instanceof Error ? error.message : "彻底删除失败");
    } finally {
      setTrashActionId("");
    }
  };

  const buildSessionSummary = useCallback((session: TrainingSession, hasRecordedActivity = false): TrainingSessionSummary | null => {
    try {
      const state = parseTrainingState(JSON.parse(session.stateJson));
      if (!state) return null;
      const task = state.trainingTask;
      const {
        closedSessionPositions,
        closedTradePnls,
        closedTradeReturns,
        winningTrades,
        losingTrades,
        flatTrades,
        pnl,
        returnPct,
        realizedReturnPct,
        floatingReturnPct,
      } = trainingPnlStats(state);
      const progressSummary = task
        ? taskProgress(task, state.cursor)
        : { revealed: 0, total: 0, percent: 0 };
      const patternFilter = task?.patternFilter;
      const patternLabels = new Map(
        (patternFilter?.presetIds ?? []).map((id, index) => [id, patternFilter?.presetNames[index] ?? id]),
      );
      const attributedPatternIds = patternFilter?.matchedPresetIds.length
        ? patternFilter.matchedPresetIds
        : patternFilter?.presetIds ?? [];
      const attributedPatternNames = attributedPatternIds.map((id) => patternLabels.get(id) ?? id);
      const decisionsById = new Map(state.decisionSubmissions.map((submission) => [submission.id, submission]));
      const sortedDecisions = [...state.decisionSubmissions]
        .sort((left, right) => left.barTimestamp - right.barTimestamp);
      const habitTrades: TrainingSessionHabitTrade[] = closedSessionPositions.map((position) => {
        const decisionsBeforeEntry = sortedDecisions
          .filter((submission) => submission.barTimestamp <= position.entryTimestamp);
        const explicitlyLinkedDecision = position.decisionSubmissionId
          ? decisionsById.get(position.decisionSubmissionId)
          : undefined;
        const attributedDecision = position.decisionSubmissionId === DECISION_TRADE_UNLINKED ? undefined : explicitlyLinkedDecision
          ?? decisionsBeforeEntry
            .filter((submission) => !submission.backfilled)
            .at(-1)
          ?? decisionsBeforeEntry.at(-1)
          ?? sortedDecisions.find((submission) => (
            submission.backfilled
            && submission.barTimestamp > position.entryTimestamp
            && (!position.exitTimestamp || submission.barTimestamp <= position.exitTimestamp)
          ));
        const plannedStop = Number(attributedDecision?.decision.stop);
        const plannedTarget = Number(attributedDecision?.decision.target);
        const plannedRisk = Math.abs((attributedDecision?.referencePrice ?? 0) - plannedStop);
        const plannedReward = Math.abs(plannedTarget - (attributedDecision?.referencePrice ?? 0));
        const riskReward = attributedDecision?.decision.stop.trim()
          && attributedDecision.decision.target.trim()
          && Number.isFinite(plannedRisk) && Number.isFinite(plannedReward) && plannedRisk > 0
          ? plannedReward / plannedRisk
          : undefined;
          return {
            pnl: position.realizedPnl ?? 0,
            returnPct: positionReturnPct(position, position.exitPrice ?? position.entryPrice),
            holdingBars: estimatedHoldingBars(session.timeframe, position.entryTimestamp, position.exitTimestamp),
            entryTimestamp: position.entryTimestamp,
            exitTimestamp: position.exitTimestamp,
            entryPrice: position.entryPrice,
          market: performanceMarketLabel(
            /\.FX$/i.test(session.instrumentId)
              ? "FX"
              : /\.(SH|SZ|BJ)$/i.test(session.instrumentId) ? "CN" : "US",
          ),
          patterns: attributedPatternNames,
          decision: attributedDecision ? {
            marketState: attributedDecision.decision.marketState,
            location: attributedDecision.decision.location,
            reasons: attributedDecision.decision.reasons,
            score: decisionScore(attributedDecision.decision),
            hasStop: Boolean(attributedDecision.decision.stop.trim()),
            hasTarget: Boolean(attributedDecision.decision.target.trim()),
            hasNote: Boolean(attributedDecision.decision.note.trim()),
            riskReward,
            source: attributedDecision.backfilled ? "backfilled" : "pretrade",
          } : undefined,
        };
      });
      const summary: TrainingSessionSummary = {
        session,
        state,
        hasMeaningfulActivity: hasRecordedActivity || hasMeaningfulTrainingActivity({
          positions: state.positions,
          pendingOrders: state.pendingOrders,
          executions: state.executions,
          orderRejections: state.orderRejections,
          drawings: state.drawings,
          events: state.events,
          hasDecisionContent: hasDecisionContent(state.decision, state.decisionSubmissions),
        }),
        task,
        pnl,
        returnPct,
        progressSummary,
        modeLabel: task
          ? task.randomRun
            ? task.mode === "blind" ? "随机盲测" : "随机训练"
            : trainingModeLabels[task.mode]
          : "自由训练",
        rangeLabel: task
          ? `${formatDate(task.startTimestamp, session.timeframe)} → ${formatDate(task.endTimestamp, session.timeframe)}`
          : `保存于 K线 ${state.cursor + 1}`,
        closedTradePnls,
        closedTradeReturns,
        winningTrades,
        losingTrades,
        flatTrades,
        realizedReturnPct,
        floatingReturnPct,
        planScores: state.decisionSubmissions.map((submission) => decisionScore(submission.decision)),
        habitTrades,
      };
      return summary;
    } catch {
      return null;
    }
  }, [parseTrainingState]);

  const loadSessions = useCallback(async (includeAll = false, force = false) => {
    const loadedScope = sessionSummariesReadyRef.current;
    if (!force && (loadedScope === "all" || (loadedScope === "recent" && !includeAll))) return;
    sessionSummaryLoadRef.current.controller?.abort();
    const requestId = sessionSummaryLoadRef.current.id + 1;
    const controller = new AbortController();
    sessionSummaryLoadRef.current = { id: requestId, controller };
    const isCurrent = () => !controller.signal.aborted && sessionSummaryLoadRef.current.id === requestId;
    try {
      const sessions = await reviewGateway.loadSessions<TrainingSession>(includeAll, controller.signal);
      const result = await buildReviewSessionSummariesInBatches(
        [...sessions].sort(compareTrainingSessionsByCreatedAt),
        buildSessionSummary,
        { batchSize: REVIEW_SESSION_SUMMARY_BATCH_SIZE, shouldCancel: () => !isCurrent() },
      );
      if (!isCurrent() || result.status !== "completed") return;
      setSessionSummaries(result.summaries);
      sessionSummariesReadyRef.current = includeAll ? "all" : "recent";
    } catch {
      // Performance and training setup retain their cached records on transient failures.
    } finally {
      if (sessionSummaryLoadRef.current.id === requestId) {
        sessionSummaryLoadRef.current.controller = null;
      }
    }
  }, [buildSessionSummary, reviewGateway]);

  const loadReviewHistory = useCallback(async () => {
    if (sessionCleanupRunningRef.current) return;
    reviewHistoryLoadRef.current?.abort();
    const controller = new AbortController();
    reviewHistoryLoadRef.current = controller;
    const { signal } = controller;
    setReviewHistoryStatus("loading");
    try {
      let headers = await reviewGateway.loadHistoryHeaders(signal);
      if (signal.aborted || sessionCleanupRunningRef.current) return;
      setReviewHistoryHeaders(headers);
      const checkpoint = await reviewGateway.loadHistoryCheckpoint(headers, signal).catch(() => null);
      if (signal.aborted) return;
      const cached = reviewHistorySummariesRef.current;
      const summaries = new Map<string, TrainingSessionSummary>();
      for (const header of headers) {
        const summary = cached.get(header.id);
        if (summary?.session.updatedAt === header.updatedAt) summaries.set(header.id, summary);
      }
      if (checkpoint && !sessionCleanupRunningRef.current) {
        const { header, overview } = checkpoint;
        const summary = buildSessionSummary({ ...header, stateJson: overview.stateJson }, overview.hasRecordedActivity);
        if (summary) {
          headers = [...headers.filter(item => item.id !== header.id), header].sort(compareTrainingSessionsByCreatedAt);
          summaries.set(header.id, summary);
          setReviewHistoryHeaders(headers);
        }
      }
      const publishSummaries = () => {
        const snapshot = new Map(summaries);
        reviewHistorySummariesRef.current = snapshot;
        setReviewHistorySummaries(snapshot);
      };
      publishSummaries();
      const pending = headers.filter(header => !summaries.has(header.id));
      let incomplete = false;
      for (let offset = 0; offset < pending.length;) {
        const batch = pending.slice(offset, offset + (offset === 0 ? 1 : REVIEW_OVERVIEW_BATCH_SIZE));
        offset += batch.length;
        const overviews = await reviewGateway.loadHistoryOverviews(batch.map(header => header.id), signal).catch(() => null);
        if (signal.aborted) return;
        if (!overviews) {
          incomplete = true;
          break;
        }
        const byId = new Map(batch.map(header => [header.id, header]));
        for (const overview of overviews) {
          const header = byId.get(overview.id);
          if (!header || header.updatedAt !== overview.updatedAt) continue;
          const summary = buildSessionSummary({ ...header, stateJson: overview.stateJson }, overview.hasRecordedActivity);
          if (summary) summaries.set(header.id, summary);
        }
        incomplete ||= batch.some(header => !summaries.has(header.id));
        publishSummaries();
      }
      setReviewHistoryStatus(incomplete ? "error" : "ready");
    } catch {
      if (!signal.aborted) setReviewHistoryStatus("error");
    }
  }, [buildSessionSummary, reviewGateway]);

  const trainingHistoryRows = useMemo(() => reviewHistoryHeaders.map((session) => {
    const cached = reviewHistorySummaries.get(session.id);
    return { session, summary: cached?.session.updatedAt === session.updatedAt ? cached : undefined };
  }), [reviewHistoryHeaders, reviewHistorySummaries]);
  const showTrainingPerformance = view === "performance" && (performanceSection === "training" || performanceSection === "sop");
  const performanceSessionSummaries = useMemo(
    () => showTrainingPerformance && reviewHistoryStatus === "ready"
      ? trainingHistoryRows.flatMap(({ summary }) => summary ? [summary] : [])
      : [],
    [reviewHistoryStatus, showTrainingPerformance, trainingHistoryRows],
  );
  useEffect(() => {
    if (!performanceSessionSummaries.length) return;
    const groupedEntries = new Map<string, number[]>();
    performanceSessionSummaries.forEach((summary) => {
      const snapshotId = summary.state.dataSnapshotId ?? summary.session.dataSnapshotId;
      if (!snapshotId || !summary.habitTrades.length) return;
      groupedEntries.set(snapshotId, [
        ...(groupedEntries.get(snapshotId) ?? []),
        ...summary.habitTrades.map((trade) => trade.entryTimestamp),
      ]);
    });
    const requestItems = [...groupedEntries.entries()].map(([snapshotId, entryTimestamps]) => ({
      snapshotId,
      entryTimestamps: [...new Set(entryTimestamps)],
    }));
    if (!requestItems.length) return;
    const controller = new AbortController();
    void reviewGateway.loadSnapshotAnalysis<{ contexts?: SnapshotTradeContextMap }>(requestItems, controller.signal)
      .then((data) => {
        if (data?.contexts) setSnapshotTradeContexts(data.contexts);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [performanceSessionSummaries, reviewGateway]);

  const performanceModeOptions = useMemo(
    () => [...new Set(trainingHistoryRows.flatMap(({ summary }) => summary ? [summary.modeLabel] : []))],
    [trainingHistoryRows],
  );

  const performanceMarketByInstrument = useMemo(
    () => new Map(availableInstruments.map((item) => [
      item.id,
      performanceMarketCode(item.market, item.id),
    ])),
    [availableInstruments],
  );

  const performanceMarketOptions = useMemo(() => {
    const markets = new Set<string>();
    trainingHistoryRows.forEach(({ session }) => {
      markets.add(
        performanceMarketByInstrument.get(session.instrumentId)
          ?? performanceMarketCode(undefined, session.instrumentId),
      );
    });
    return [...markets].sort((left, right) => performanceMarketLabel(left).localeCompare(performanceMarketLabel(right), "zh-CN"));
  }, [performanceMarketByInstrument, trainingHistoryRows]);

  const performancePatternOptions = useMemo(() => {
    const labels = new Map<string, string>();
    trainingHistoryRows.forEach(({ summary }) => {
      const filter = summary?.task?.patternFilter;
      filter?.presetIds.forEach((id, index) => labels.set(id, filter.presetNames[index] ?? id));
    });
    return [...labels.entries()].map(([id, name]) => ({ id, name }));
  }, [trainingHistoryRows]);

  const filteredPerformanceRows = useMemo(() => {
    if (!showTrainingPerformance) return [];
    const dateFrom = performanceFilters.dateFrom
      ? Date.parse(`${performanceFilters.dateFrom}T00:00:00`)
      : Number.NEGATIVE_INFINITY;
    const dateTo = performanceFilters.dateTo
      ? Date.parse(`${performanceFilters.dateTo}T23:59:59.999`)
      : Number.POSITIVE_INFINITY;
    return trainingHistoryRows.filter(({ session, summary }) => {
      const updatedAt = Date.parse(session.updatedAt);
      const market = performanceMarketByInstrument.get(session.instrumentId)
        ?? performanceMarketCode(undefined, session.instrumentId);
      if ((performanceFilters.instrumentId !== "all" && session.instrumentId !== performanceFilters.instrumentId)
        || (performanceFilters.market !== "all" && market !== performanceFilters.market)
        || (performanceFilters.timeframe !== "all" && session.timeframe !== performanceFilters.timeframe)
        || !(updatedAt >= dateFrom && updatedAt <= dateTo)) return false;
      if (!summary) return performanceFilters.accountingMode === "all"
        && performanceFilters.modeLabel === "all" && performanceFilters.patternPresetId === "all"
        && performanceFilters.status === "all" && performanceFilters.outcome === "all";
      const totalResult = summary.state.tradingMode === "capital" ? summary.pnl.total : summary.returnPct;
      const outcomeMatches = performanceFilters.outcome === "all"
        || (performanceFilters.outcome === "profit" && totalResult > 0.000001)
        || (performanceFilters.outcome === "loss" && totalResult < -0.000001)
        || (performanceFilters.outcome === "flat" && Math.abs(totalResult) <= 0.000001);
      return (
        (performanceFilters.accountingMode === "all" || summary.state.tradingMode === performanceFilters.accountingMode)
        && (performanceFilters.modeLabel === "all" || summary.modeLabel === performanceFilters.modeLabel)
        && (
          performanceFilters.patternPresetId === "all"
          || (performanceFilters.patternPresetId === "none"
            ? !summary.task?.patternFilter?.presetIds.length
            : summary.task?.patternFilter?.presetIds.includes(performanceFilters.patternPresetId))
        )
        && (
          performanceFilters.status === "all"
          || (performanceFilters.status === "completed" ? summary.task?.status === "completed" : summary.task?.status !== "completed")
        )
        && outcomeMatches
      );
    }).sort(compareTrainingSessionSummariesByCreatedAt);
  }, [performanceFilters, performanceMarketByInstrument, showTrainingPerformance, trainingHistoryRows]);
  const filteredSessionSummaries = useMemo(
    () => reviewHistoryStatus === "ready"
      ? filteredPerformanceRows.flatMap(({ summary }) => summary ? [summary] : [])
      : [],
    [filteredPerformanceRows, reviewHistoryStatus],
  );

  const performanceUsesCapital = performanceFilters.accountingMode === "capital";

  const performanceRecord = useCallback((summary: typeof sessionSummaries[number]): PerformanceRecord => {
    return {
      totalPnl: performanceUsesCapital ? summary.pnl.total : summary.returnPct,
      realizedPnl: performanceUsesCapital ? summary.pnl.realized : summary.realizedReturnPct,
      floatingPnl: performanceUsesCapital ? summary.pnl.floating : summary.floatingReturnPct,
      status: summary.task?.status === "completed" ? "completed" : "active",
      closedTradePnls: performanceUsesCapital ? summary.closedTradePnls : summary.closedTradeReturns,
      planScores: summary.planScores,
      updatedAt: summary.session.updatedAt,
    };
  }, [performanceUsesCapital]);

  const filteredPerformance = useMemo(
    () => summarizePerformance(filteredSessionSummaries.map(performanceRecord)),
    [filteredSessionSummaries, performanceRecord],
  );
  const filteredPerformanceTotals = useMemo(() => filteredSessionSummaries.reduce((totals, summary) => ({
    totalPnl: totals.totalPnl + summary.pnl.total,
    realizedPnl: totals.realizedPnl + summary.pnl.realized,
    floatingPnl: totals.floatingPnl + summary.pnl.floating,
    totalReturnPct: totals.totalReturnPct + summary.returnPct,
    realizedReturnPct: totals.realizedReturnPct + summary.realizedReturnPct,
    floatingReturnPct: totals.floatingReturnPct + summary.floatingReturnPct,
  }), {
    totalPnl: 0,
    realizedPnl: 0,
    floatingPnl: 0,
    totalReturnPct: 0,
    realizedReturnPct: 0,
    floatingReturnPct: 0,
  }), [filteredSessionSummaries]);

  const livePerformanceRows = useMemo(() => livePortfolios
    .filter((portfolio) => {
      const account = portfolio.accountId
        ? liveAccounts.find((item) => item.id === portfolio.accountId)
        : undefined;
      const belongsToActiveAccount = Boolean(portfolio.accountId && account && account.status !== "archived");
      // Keep every portfolio from the pre-account ledger visible in the same
      // list, including a symbol whose only stored state is its ledger shell.
      if (!belongsToActiveAccount) return true;
      return portfolio.positions.length > 0
        || portfolio.pendingOrders.length > 0
        || portfolio.executions.length > 0
        || portfolio.orderRejections.length > 0;
    })
    .map((portfolio) => {
    const account = portfolio.accountId
      ? liveAccounts.find((item) => item.id === portfolio.accountId)
      : undefined;
    const accountPortfolio = account
      ? {
        ...portfolio,
        tradingMode: account.tradingMode,
        initialCapital: account.tradingMode === "capital" ? account.initialCapital : account.riskCapital,
        cashBalance: account.cashBalance,
      }
      : portfolio;
    const open = accountPortfolio.positions.filter((position) => position.status === "open");
    const closed = accountPortfolio.positions.filter((position) => position.status === "closed");
    const pending = accountPortfolio.pendingOrders;
    const realized = closed.reduce((sum, position) => sum + (position.realizedPnl ?? 0), 0)
      + (accountPortfolio.tradingMode === "capital"
        ? (accountPortfolio.corporateActionEvents ?? []).filter(event => event.status === "applied")
          .reduce((sum, event) => sum + (event.amount ?? 0), 0)
        : 0);
    const floating = open.reduce((sum, position) => sum + (isMarginEconomics(position.instrumentEconomics)
      ? markToMarketPnl(position, accountPortfolio.latestClose, Number(account?.executionProfile.spreadBps ?? 0))
      : (accountPortfolio.latestClose - position.entryPrice) * position.qty * (position.side === "long" ? 1 : -1)) - (position.entryFee ?? 0), 0);
    const total = realized + floating;
     const closedReturns = closed.map((position) => positionReturnPct(position, position.exitPrice ?? position.entryPrice));
     const values = accountPortfolio.tradingMode === "capital" ? [realized, floating, total] : [
       portfolioReturnPct(closed, accountPortfolio.latestClose),
       open.length ? floating / open.reduce((sum, position) => sum + position.entryPrice * position.qty, 0) * 100 : 0,
       portfolioReturnPct(accountPortfolio.positions, accountPortfolio.latestClose),
     ];
     const winning = (accountPortfolio.tradingMode === "capital" ? closed.map((position) => position.realizedPnl ?? 0) : closedReturns).filter((value) => value > 0).length;
     const losing = (accountPortfolio.tradingMode === "capital" ? closed.map((position) => position.realizedPnl ?? 0) : closedReturns).filter((value) => value < 0).length;
     const flats = closed.length - winning - losing;
     const buyTimestamps = [
       ...accountPortfolio.positions.map((position) => position.entryTimestamp),
       ...accountPortfolio.pendingOrders
         .filter((order) => order.action === "open")
         .map((order) => order.executeAtTimestamp ?? order.createdAt),
     ].filter((timestamp): timestamp is number => Number.isFinite(timestamp));
     return {
       portfolio: accountPortfolio,
       open,
       closed,
       pending,
       buyTimestamps,
       realized: values[0],
      floating: values[1],
      total: values[2],
      winning,
      losing,
      flats,
     };
     }), [liveAccounts, livePortfolios]);
  const livePerformanceAccounts = useMemo(
    () => liveAccounts.filter((account) => livePortfolioMatchesScope({ accountId: account.id }, livePerformanceFilters.accountScope, liveAccounts))
      .filter((account) => livePerformanceFilters.market === "all" || account.market === livePerformanceFilters.market),
    [liveAccounts, livePerformanceFilters.accountScope, livePerformanceFilters.market],
  );
  const livePerformanceScopeRows = useMemo(() => {
    const dateFrom = livePerformanceFilters.buyDateFrom
      ? Date.parse(`${livePerformanceFilters.buyDateFrom}T00:00:00`)
      : Number.NEGATIVE_INFINITY;
    const dateTo = livePerformanceFilters.buyDateTo
      ? Date.parse(`${livePerformanceFilters.buyDateTo}T23:59:59.999`)
      : Number.POSITIVE_INFINITY;
    return livePerformanceRows.filter((row) => {
      if (!livePortfolioMatchesScope(row.portfolio, livePerformanceFilters.accountScope, liveAccounts)) return false;
      const buyDateMatches = row.buyTimestamps.some((timestamp) => timestamp >= dateFrom && timestamp <= dateTo);
      const outcomeMatches = livePerformanceFilters.outcome === "all"
        || (livePerformanceFilters.outcome === "profit" && row.total > 0.000001)
        || (livePerformanceFilters.outcome === "loss" && row.total < -0.000001)
        || (livePerformanceFilters.outcome === "flat" && Math.abs(row.total) <= 0.000001);
      return (
        (livePerformanceFilters.buyDateFrom || livePerformanceFilters.buyDateTo ? buyDateMatches : true)
        && (livePerformanceFilters.market === "all" || row.portfolio.market === livePerformanceFilters.market)
        && outcomeMatches
      );
    });
  }, [liveAccounts, livePerformanceFilters, livePerformanceRows]);
  const filteredLivePerformanceRows = useMemo(() => livePerformanceScopeRows.filter(row => (
    livePerformanceFilters.holdingStatus === "all"
    || (livePerformanceFilters.holdingStatus === "holding" && row.open.length > 0)
    || (livePerformanceFilters.holdingStatus === "pending" && row.pending.length > 0)
    || (livePerformanceFilters.holdingStatus === "closed" && row.open.length === 0 && row.pending.length === 0 && row.closed.length > 0)
  )), [livePerformanceScopeRows, livePerformanceFilters.holdingStatus]);
  const livePerformanceSummary = useMemo(() => {
    const closedTrades = filteredLivePerformanceRows.reduce((sum, row) => sum + row.closed.length, 0);
    const winning = filteredLivePerformanceRows.reduce((sum, row) => sum + row.winning, 0);
    const losing = filteredLivePerformanceRows.reduce((sum, row) => sum + row.losing, 0);
    const flats = closedTrades - winning - losing;
    const decisive = winning + losing;
    const capitalRows = filteredLivePerformanceRows.filter((row) => row.portfolio.tradingMode === "capital");
    const returnRows = filteredLivePerformanceRows.filter((row) => row.portfolio.tradingMode !== "capital");
    const capitalLedgerKeys = new Set(capitalRows.map((row) => (
      row.portfolio.accountId ? `account:${row.portfolio.accountId}` : `portfolio:${row.portfolio.id}`
    )));
    const capitalCurrencies = new Set(capitalRows.map((row) => (
      liveAccounts.find((account) => account.id === row.portfolio.accountId)?.currency
        ?? (row.portfolio.market === "CN" ? "CNY" : "USD")
    )));
    if (!capitalRows.length) {
      livePerformanceAccounts
        .filter((account) => account.tradingMode === "capital")
        .forEach((account) => capitalCurrencies.add(account.currency));
    }
    const accountTotal = capitalRows.length
      ? returnRows.length === 0 && capitalLedgerKeys.size === 1 && capitalCurrencies.size === 1
        ? capitalRows.reduce((sum, row) => sum + row.total, 0)
        : null
      : livePerformanceAccounts.filter((account) => account.tradingMode === "capital").length === 1 && !returnRows.length
        ? 0
        : livePerformanceAccounts.some((account) => account.tradingMode === "capital") ? null : 0;
    return {
      instruments: filteredLivePerformanceRows.length,
      openPositions: filteredLivePerformanceRows.reduce((sum, row) => sum + row.open.length, 0),
      pendingOrders: filteredLivePerformanceRows.reduce((sum, row) => sum + row.pending.length, 0),
      closedTrades,
      winning,
      losing,
      flats,
      winRate: decisive ? Math.round(winning / decisive * 100) : 0,
      total: filteredLivePerformanceRows.reduce((sum, row) => sum + row.total, 0),
      realized: filteredLivePerformanceRows.reduce((sum, row) => sum + row.realized, 0),
      floating: filteredLivePerformanceRows.reduce((sum, row) => sum + row.floating, 0),
      accountTotal,
      accountCurrencies: [...capitalCurrencies],
    };
  }, [liveAccounts, livePerformanceAccounts, filteredLivePerformanceRows]);
  const livePerformanceCapitalMode = livePerformanceAccounts.some((account) => account.tradingMode === "capital")
    || filteredLivePerformanceRows.some((row) => row.portfolio.tradingMode === "capital");
  const livePerformanceCurrency = livePerformanceSummary.accountCurrencies.length === 1
    ? livePerformanceSummary.accountCurrencies[0]
    : null;
  const livePerformanceAdvancedCount = Number(Boolean(livePerformanceFilters.buyDateFrom))
    + Number(Boolean(livePerformanceFilters.buyDateTo))
    + Number(livePerformanceFilters.outcome !== "all");
  const clearLivePerformanceFilters = () => setLivePerformanceFilters(filters => ({
    ...defaultLivePerformanceFilters,
    accountScope: filters.accountScope,
    market: filters.market,
  }));
  const getLiveNavigatorResults = (source: LiveNavigatorSource): LiveMarketResult[] => {
    // Portfolio navigation follows the visible performance rows; scanner and
    // watch navigation retain their own lists.
    if (source === "list") return watchlistNavigationRef.current;
    if (source === "portfolio") return filteredLivePerformanceRows.map(row => livePortfolioResult(row.portfolio));
    if (source === "watch") return liveWatchlist
      .filter((watch) => isLiveAccountMarket(watch.market))
      .map(liveWatchResult);
    const results = liveScanData?.results ?? [];
    if (liveMode && liveContext && !results.some((result) => result.instrumentId === liveContext.instrumentId)) {
      return [liveContext];
    }
    return results;
  };
  const openLivePortfolio = (portfolio: LivePortfolioRecord) => {
    const index = filteredLivePerformanceRows.findIndex((row) => row.portfolio.id === portfolio.id);
    openLiveScanResult(livePortfolioResult(portfolio), index >= 0 ? index : undefined, "portfolio");
  };
  const reviewLivePortfolios = () => {
    const portfolioIds = new Set(filteredLivePerformanceRows.map(row => row.portfolio.id));
    const portfolios = livePortfolios.filter(portfolio => portfolioIds.has(portfolio.id));
    if (!portfolios.length) return;
    const currentIndex = liveContext
      ? portfolios.findIndex(portfolio => portfolio.instrumentId === liveContext.instrumentId)
      : -1;
    openLivePortfolio(portfolios[currentIndex >= 0 ? currentIndex : 0]);
  };
  const liveWatchPerformanceRows = useMemo(() => liveWatchlist.map((watch) => {
    const observationPrice = liveWatchObservationPrice(watch);
    const pending = !liveWatchHasLaterPrice(watch);
    const change = !pending && Number.isFinite(watch.latestClose) && observationPrice > 0
      ? watch.latestClose - observationPrice
      : null;
    const returnPct = change === null ? null : change / observationPrice * 100;
    return {
      watch,
      observationPrice,
      observationTimestamp: liveWatchObservationTimestamp(watch),
      pending,
      change,
      returnPct,
    };
  }), [liveWatchlist]);
  const liveWatchPerformanceSummary = useMemo(() => {
    const pricedRows = liveWatchPerformanceRows.filter((row) => !row.pending && row.returnPct !== null);
    const pendingRows = liveWatchPerformanceRows.filter((row) => row.pending);
    const winning = pricedRows.filter((row) => row.returnPct !== null && row.returnPct > 0.000001).length;
    const losing = pricedRows.filter((row) => row.returnPct !== null && row.returnPct < -0.000001).length;
    const flats = pricedRows.length - winning - losing;
    const decisive = winning + losing;
    const total = pricedRows.length
      ? pricedRows.reduce((sum, row) => sum + (row.returnPct ?? 0), 0) / pricedRows.length
      : null;
    const totalObservationValue = pricedRows.reduce((sum, row) => sum + row.observationPrice, 0);
    const totalLatestValue = pricedRows.reduce((sum, row) => sum + row.watch.latestClose, 0);
    const totalReturn = totalObservationValue > 0
      ? (totalLatestValue - totalObservationValue) / totalObservationValue * 100
      : null;
    return {
      instruments: liveWatchPerformanceRows.length,
      priced: pricedRows.length,
      pending: pendingRows.length,
      winning,
      losing,
      flats,
      winRate: decisive ? Math.round(winning / decisive * 100) : null,
      total,
      totalReturn,
      realized: 0,
      floating: total,
    };
  }, [liveWatchPerformanceRows]);

  const liveNavigatorResults = useMemo(() => {
    if (liveNavigatorSource === "list") return watchlistNavigation.length ? watchlistNavigation : liveContext ? [liveContext] : [];
    if (liveNavigatorSource === "portfolio") return filteredLivePerformanceRows.map(row => livePortfolioResult(row.portfolio));
    if (liveNavigatorSource === "watch") return liveWatchlist
      .filter((watch) => isLiveAccountMarket(watch.market))
      .map(liveWatchResult);
    const results = liveScanData?.results ?? [];
    // A symbol opened from the data coverage table may not belong to the
    // latest scanner result. Keep a one-item navigator so the user can still
    // see and exit the current watch view without inheriting another scan.
    if (liveMode && liveContext && !results.some((result) => result.instrumentId === liveContext.instrumentId)) {
      return [liveContext];
    }
    return results;
  }, [filteredLivePerformanceRows, liveContext, liveMode, liveNavigatorSource, liveScanData, liveWatchlist, watchlistNavigation]);

  // Result ordering can change after a refresh.  Prefer the saved instrument
  // identity over the old numeric index so the floating navigator resumes on
  // the same symbol whenever it is still present in the list.  This is derived
  // during render, so restoring a result never causes an effect-driven render
  // cascade.
  const liveNavigatorDisplayIndex = useMemo(() => {
    const activeInstrumentId = liveContext?.instrumentId
      ?? (liveNavigatorResume.source === liveNavigatorSource ? liveNavigatorResume.instrumentId : undefined);
    return selectLiveNavigatorIndex(liveNavigatorResults, activeInstrumentId, liveScanIndex);
  }, [liveContext, liveNavigatorResults, liveNavigatorResume, liveNavigatorSource, liveScanIndex]);

  const reviewModeOptions = performanceModeOptions;
  const filteredReviewSessionSummaries = useMemo(() => {
    if (view !== "review") return [];
    return filterReviewSessions(
      trainingHistoryRows.flatMap(({ session, summary }) => {
        if (!summary && reviewSessionFilters.status !== "all") return [];
        return [{
          session, summary,
          hasMeaningfulActivity: summary?.hasMeaningfulActivity,
          instrumentId: session.instrumentId,
          timeframe: session.timeframe,
          completed: summary?.task?.status === "completed",
          modeLabel: summary?.modeLabel ?? "",
          patternNames: summary?.task?.patternFilter?.presetNames ?? [],
        }];
      }),
      reviewSessionFilters,
    ).sort((left, right) => compareReviewSessions(left.session, right.session, reviewSessionSort));
  }, [reviewSessionFilters, reviewSessionSort, trainingHistoryRows, view]);
  const emptyReviewSessionSummaries = useMemo(
    () => filteredReviewSessionSummaries.filter((summary) => summary.hasMeaningfulActivity === false),
    [filteredReviewSessionSummaries],
  );
  const performanceHabitTrades = useMemo<HabitTrade[]>(() => filteredSessionSummaries.flatMap((summary) => (
    summary.habitTrades.map((trade) => {
      const snapshotId = summary.state.dataSnapshotId ?? summary.session.dataSnapshotId ?? "";
      const context = snapshotTradeContexts[snapshotId]?.[String(trade.entryTimestamp)];
      return {
        result: performanceUsesCapital ? trade.pnl : trade.returnPct,
        holdingBars: trade.holdingBars,
        closedTimestamp: trade.exitTimestamp ?? trade.entryTimestamp,
        scope: {
          market: performanceMarketCode(trade.market, summary.session.instrumentId),
          timeframe: summary.session.timeframe,
          instrumentId: summary.session.instrumentId,
        },
        decision: trade.decision
          ? {
              ...trade.decision,
              source: trade.decision.source === "backfilled" ? "backfilled" : "pretrade",
            }
          : undefined,
        patterns: trade.patterns,
        instrument: {
          market: trade.market,
          entryPrice: trade.entryPrice,
          ...context,
        },
      };
    })
  )), [filteredSessionSummaries, performanceUsesCapital, snapshotTradeContexts]);
  const performanceHabitAnalysis = useMemo(
    () => analyzePerformanceHabits(performanceHabitTrades),
    [performanceHabitTrades],
  );
  const personalSopTrades = useMemo<HabitTrade[]>(() => {
    if (view !== "performance" || performanceSection !== "sop") return [];
    return performanceSessionSummaries.flatMap((summary) => (
      summary.habitTrades.map((trade) => {
        const snapshotId = summary.state.dataSnapshotId ?? summary.session.dataSnapshotId ?? "";
        const context = snapshotTradeContexts[snapshotId]?.[String(trade.entryTimestamp)];
        return {
          result: trade.returnPct,
          holdingBars: trade.holdingBars,
          closedTimestamp: trade.exitTimestamp ?? trade.entryTimestamp,
          scope: {
            market: performanceMarketCode(trade.market, summary.session.instrumentId),
            timeframe: summary.session.timeframe,
            instrumentId: summary.session.instrumentId,
          },
          decision: trade.decision
            ? {
                ...trade.decision,
                source: trade.decision.source === "backfilled" ? "backfilled" : "pretrade",
              }
            : undefined,
          patterns: trade.patterns,
          instrument: {
            market: trade.market,
            entryPrice: trade.entryPrice,
            ...context,
          },
        };
      })
    ));
  }, [performanceSection, performanceSessionSummaries, snapshotTradeContexts, view]);
  const personalSopRecommendations = useMemo<PersonalSopRecommendation[]>(() => (
    personalSopTemplateScopes.flatMap((scope) => generatePersonalSopRecommendations(personalSopTrades, { scope, limit: 3 }))
  ), [personalSopTrades]);
  const personalSopScopeSummaries = useMemo(
    () => summarizePersonalSopScopes(personalSopTrades, personalSopTemplateScopes),
    [personalSopTrades],
  );

  const applyPersonalSopRule = (recommendation: PersonalSopRecommendation) => {
    const nextSettings = normalizeSettings({
      ...appSettingsRef.current,
      activePersonalSopRule: recommendationToPersonalSopRule(recommendation),
    });
    appSettingsRef.current = nextSettings;
    setAppSettings(nextSettings);
    if (!nextSettings.mt4Enabled) setView(current => current === "mt4" ? "replay" : current);
    setSettingsDraft(nextSettings);
    settingsGateway.saveAppSettings(nextSettings);
    setRuleNotice(`已采用个人 SOP：${recommendation.title} · ${recommendation.stats.samples} 笔样本`);
  };
  const performancePageScope = JSON.stringify(performanceFilters);
  const performanceVisibleCount = performancePage.scope === performancePageScope ? performancePage.count : REVIEW_SESSION_PAGE_SIZE;
  const visiblePerformanceRows = filteredPerformanceRows.slice(0, performanceVisibleCount);
  const formatPerformanceValue = (value: number) => performanceUsesCapital ? money(value) : percent(value);
  const performanceHeroUsesAmount = performanceHeroDisplayMode === "amount";
  const performanceHeroValue = performanceHeroUsesAmount
    ? filteredPerformanceTotals.totalPnl
    : filteredPerformanceTotals.totalReturnPct;
  const reviewHeroTone: "up" | "down" = reviewRealizedPnl >= 0 ? "up" : "down";
  const reviewResultTone: "up" | "down" = reviewTotalResult >= 0 ? "up" : "down";
  const reviewHistoryItems = useMemo<SessionHistoryItem[]>(() => filteredReviewSessionSummaries.map(({ session, summary }) => ({
    id: session.id,
    instrumentId: session.instrumentId,
    timeframe: session.timeframe,
    details: summary ? {
      completed: summary.task?.status === "completed",
      modeLabel: summary.modeLabel,
      rangeLabel: summary.rangeLabel,
      patternLabel: summary.task?.patternFilter
        ? summary.task.patternFilter.presetNames.join("、") || summary.task.patternFilter.presetIds.join("、")
        : undefined,
      progressLabel: summary.task ? `${summary.progressSummary.revealed}/${summary.progressSummary.total}` : undefined,
      tradingMode: summary.state.tradingMode,
      totalValue: summary.state.tradingMode === "capital" ? money(summary.pnl.total) : percent(summary.returnPct),
      realizedValue: summary.state.tradingMode === "capital" ? money(summary.pnl.realized) : percent(summary.realizedReturnPct),
      floatingValue: summary.state.tradingMode === "capital" ? money(summary.pnl.floating) : percent(summary.floatingReturnPct),
      totalTone: (summary.state.tradingMode === "capital" ? summary.pnl.total : summary.returnPct) >= 0 ? "up" : "down",
      openPositions: summary.pnl.openPositions,
      closedPositions: summary.pnl.closedPositions,
      winningTrades: summary.winningTrades,
      losingTrades: summary.losingTrades,
      flatTrades: summary.flatTrades,
    } : undefined,
    createdAtLabel: formatReviewSessionTimestamp(reviewSessionTimestamp(session, "createdAt")),
    lastOperationAtLabel: formatReviewSessionTimestamp(reviewSessionTimestamp(session, "updatedAt")),
    selected: reviewedSession?.session.id === session.id,
  })), [filteredReviewSessionSummaries, reviewedSession]);
  const reviewAuditEvents = useMemo<AuditEventItem[]>(() => reviewState.events.slice(-80)
    .reverse()
    .map((event) => ({
      id: event.id,
      sequence: event.sequence,
      label: eventLabel(event.type),
      occurredAtLabel: `${new Date(event.occurredAt).toLocaleString("zh-CN")}${event.barTimestamp ? ` · K线 ${formatDate(event.barTimestamp, reviewedSession?.session.timeframe ?? timeframe, reviewChartTimeZone)}` : ""}`,
  })), [reviewState.events, reviewedSession, timeframe, reviewChartTimeZone]);
  const reviewPanelSummary = {
    heroLabel: reviewState.tradingMode === "capital" ? "本次已实现盈亏" : "本次已实现收益率",
    heroValue: reviewState.tradingMode === "capital" ? money(reviewRealizedPnl) : percent(reviewRealizedReturnPct),
    heroTone: reviewHeroTone,
    heroMeta: `${reviewClosedPositions.length} 笔已平仓 · ${reviewState.executions.length} 笔成交 · 分红收入 ${money(reviewDividendIncome)} · 最近计划完整度 ${reviewPlanScore}%`,
    tradeWinRate: reviewTradeWinRate,
    tradeMeta: `${reviewWinningTrades} 胜 / ${reviewLosingTrades} 负 / ${reviewFlatTrades} 平 · 平局不计入胜率分母`,
    submittedPlans: reviewState.decisionSubmissions.length,
    resultValue: reviewState.tradingMode === "capital" ? money(reviewTotalResult) : percent(reviewTotalResult),
    resultTone: reviewResultTone,
    resultMeta: `${reviewTotalResult > 0 ? "本场计为训练胜" : reviewTotalResult < 0 ? "本场计为训练负" : "本场计为训练平"} · ${reviewState.executions.length} 笔成交`,
  };

  const mistakeSources = useMemo<MistakeSource[]>(() => {
    if (!showTaskSetup || (taskDraft.mode as string) !== "mistake") return [];
    return sessionSummaries.flatMap(({ session, state }) => {
    try {
      const weakPlans = state.decisionSubmissions.filter((submission) => decisionScore(submission.decision) < 80);
      const count = weakPlans.length + state.orderRejections.length;
      if (!count) return [];
      const targetCursor = weakPlans.at(-1)?.cursor ?? state.cursor;
      return [{
        session,
        state,
        count,
        targetCursor,
        label: `${session.instrumentId} · ${timeframeLabel(session.timeframe)} · ${count} 个错题点 · ${new Date(session.updatedAt).toLocaleDateString("zh-CN")}`,
      }];
    } catch {
      return [];
    }
    });
  }, [sessionSummaries, showTaskSetup, taskDraft.mode]);

  const openSettingsPanel = (tab: SettingsTab = "basic") => {
    setSettingsDraft(appSettings);
    setSettingsTab(tab);
    setSettingsError("");
    setShowSettings(true);
  };

  const openTrash = () => {
    setTrashError("");
    setShowTrash(true);
    void loadTrashSessions();
  };

  const saveSettings = async () => {
    const previousSettings = appSettingsRef.current;
    setSettingsError("");
    const result = await persistSettingsSave(settingsDraft, {
      write: (nextSettings) => {
        appSettingsRef.current = nextSettings;
        return preferencesGateway.save(buildSyncedPreferences(nextSettings));
      },
    });
    if (!result.ok) {
      appSettingsRef.current = previousSettings;
      setSettingsError(result.error);
      return;
    }
    const nextSettings = result.settings;
    settingsGateway.saveAppSettings(nextSettings);
    settingsGateway.removeLegacyCustomPatternPresets();
    settingsGateway.removeLegacyReasonTagPreferences();
    appSettingsRef.current = nextSettings;
    setAppSettings(nextSettings);
    if (!nextSettings.mt4Enabled) setView(current => current === "mt4" ? "replay" : current);
    setSettingsDraft(nextSettings);
    setSpeed(nextSettings.defaultSpeed);
    setShowSettings(false);
  };

  const openPatternFiltersPanel = () => {
    patternFilterEditingRef.current = true;
    const drafts = patternPresets.map(clonePatternPresetValue);
    const available = visiblePatternPresets(drafts);
    setPatternPresetDrafts(drafts);
    setSelectedPatternPresetId((selected) => available.some((preset) => preset.id === selected) ? selected : available[0]?.id ?? "");
    setPatternConditionPickerOpen(false);
    setPatternConditionSearch("");
    setPatternConditionGroup("全部");
    setPatternEditorError("");
    setPatternDiscardPromptOpen(false);
    setShowPatternFilters(true);
  };

  const finishClosePatternFilters = useCallback(() => {
    patternFilterEditingRef.current = false;
    setShowPatternFilters(false);
    setPatternConditionPickerOpen(false);
    setPatternConditionSearch("");
    setPatternConditionGroup("全部");
    setPatternEditorError("");
    setPatternDiscardPromptOpen(false);
  }, []);

  const requestClosePatternFilters = useCallback(() => {
    if (patternPresetDraftsDirty) {
      setPatternDiscardPromptOpen(true);
      window.requestAnimationFrame(() => patternFilterModalRef.current?.scrollTo({ top: 0, behavior: "smooth" }));
      return;
    }
    finishClosePatternFilters();
  }, [finishClosePatternFilters, patternPresetDraftsDirty]);

  const discardPatternFilterDrafts = useCallback(() => {
    patternPresetRestoreRequestedRef.current = false;
    setPatternPresetDrafts(patternPresets.map(clonePatternPresetValue));
    finishClosePatternFilters();
  }, [finishClosePatternFilters, patternPresets]);

  const selectPatternPreset = (presetId: string) => {
    setSelectedPatternPresetId(presetId);
    setPatternConditionPickerOpen(false);
    setPatternConditionSearch("");
    setPatternEditorError("");
  };

  useEffect(() => {
    if (!showPatternFilters) return undefined;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (patternConditionPickerOpen) {
        setPatternConditionPickerOpen(false);
        return;
      }
      requestClosePatternFilters();
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [patternConditionPickerOpen, patternPresetDraftsDirty, requestClosePatternFilters, showPatternFilters]);

  const savePatternFilters = () => {
    const invalidPreset = patternPresetDrafts.find((preset) => (
      isPatternPresetAvailable(preset) && preset.kind === "custom" && !(preset.conditions?.length)
    ));
    if (invalidPreset) {
      setSelectedPatternPresetId(invalidPreset.id);
      setPatternEditorError("自定义形态至少需要添加一条筛选条件。请先添加条件，或删除这个空预设。");
      return;
    }
    const nextPresets = normalizePatternPresets(patternPresetDrafts);
    const available = visiblePatternPresets(nextPresets);
    const restorePatternPresetDefaults = patternPresetRestoreRequestedRef.current;
    const nextHiddenPatternPresetIds = hiddenBuiltInPatternPresetIds(nextPresets);
    const saveRevision = patternPresetSaveRevisionRef.current + 1;
    patternPresetSaveRevisionRef.current = saveRevision;
    patternPresetsDirtyRef.current = true;
    if (nextHiddenPatternPresetIds.length) {
      settingsGateway.saveHiddenPatternPresetIds(nextHiddenPatternPresetIds);
    }
    setPatternPresets(nextPresets);
    setPatternPresetDrafts(nextPresets.map(clonePatternPresetValue));
    setSelectedPatternPresetId((selected) => available.some((preset) => preset.id === selected) ? selected : available[0]?.id ?? "");
    if (quickRandomPatternPresetId && !available.some((preset) => preset.id === quickRandomPatternPresetId)) {
      settingsGateway.saveQuickRandomPattern("");
      setQuickRandomPatternPresetId("");
    }
    setRandomTrainingPatternPresetIds((selectedIds) => (
      selectedIds.filter((id) => available.some((preset) => preset.id === id))
    ));
    setLiveScanPresetIds((selectedIds) => selectedIds.filter((id) => available.some((preset) => preset.id === id)));
    setPatternEditorError("");
    setPatternDiscardPromptOpen(false);
    patternFilterEditingRef.current = false;
    setShowPatternFilters(false);
    if (syncedPreferencesReady && syncedPreferencesHydratedRef.current) {
      const preferences = buildSyncedPreferences(
        appSettingsRef.current,
        nextPresets,
        { allowPatternPresetRestore: restorePatternPresetDefaults },
      );
      void preferencesGateway.save(preferences)
        .then(() => {
          if (patternPresetSaveRevisionRef.current === saveRevision) {
            patternPresetsDirtyRef.current = false;
            settingsGateway.saveHiddenPatternPresetIds(hiddenBuiltInPatternPresetIds(preferences.patternPresets), {
              allowRestore: restorePatternPresetDefaults,
            });
            if (restorePatternPresetDefaults) patternPresetRestoreRequestedRef.current = false;
          }
          settingsGateway.removeLegacyCustomPatternPresets();
          settingsGateway.removeLegacyReasonTagPreferences();
        })
        .catch(() => {
          setSaveState("形态预设已更新，但同步保存失败，将自动重试");
        });
    }
  };

  const updatePatternPresetDraft = (id: string, update: (preset: PatternPreset) => PatternPreset) => {
    setPatternPresetDrafts((presets) => presets.map((preset) => preset.id === id ? update(preset) : preset));
    setPatternEditorError("");
  };

  const createCustomPatternPreset = () => {
    const copy: PatternPreset = {
      id: `custom-${createUuid()}`,
      kind: "custom",
      name: "自定义形态",
      description: "用多条简短条件组合而成的形态。",
      builtIn: false,
      parameters: {},
      conditions: [],
    };
    setPatternPresetDrafts((presets) => [...presets, copy]);
    setSelectedPatternPresetId(copy.id);
    setPatternConditionPickerOpen(false);
    setPatternEditorError("");
  };

  const addPatternCondition = (kind: PatternConditionKind) => {
    const source = patternPresetDrafts.find((preset) => preset.id === selectedPatternPresetId);
    if (!source || source.kind !== "custom") return;
    const condition = createDefaultPatternCondition(kind, `condition-${createUuid()}`);
    updatePatternPresetDraft(source.id, (preset) => ({
      ...preset,
      conditions: [...(preset.conditions ?? []), condition],
    }));
    setPatternConditionPickerOpen(false);
    setPatternConditionSearch("");
  };

  const updatePatternCondition = (
    presetId: string,
    conditionId: string,
    update: (condition: PatternCondition) => PatternCondition,
  ) => {
    updatePatternPresetDraft(presetId, (preset) => ({
      ...preset,
      conditions: (preset.conditions ?? []).map((condition) => condition.id === conditionId ? update(condition) : condition),
    }));
  };

  const removePatternCondition = (presetId: string, conditionId: string) => {
    updatePatternPresetDraft(presetId, (preset) => ({
      ...preset,
      conditions: (preset.conditions ?? []).filter((condition) => condition.id !== conditionId),
    }));
  };

  const clonePatternPreset = () => {
    const source = patternPresetDrafts.find((preset) => preset.id === selectedPatternPresetId);
    if (!source) return;
    const copy: PatternPreset = {
      ...clonePatternPresetValue(source),
      id: `custom-${createUuid()}`,
      name: `${source.name}（自定义）`,
      builtIn: false,
      enabled: true,
    };
    setPatternPresetDrafts((presets) => [...presets, copy]);
    setSelectedPatternPresetId(copy.id);
    setPatternEditorError("");
  };

  const removeSelectedPatternPreset = () => {
    const source = patternPresetDrafts.find((preset) => preset.id === selectedPatternPresetId);
    if (!source) return;
    const nextDrafts = source.builtIn
      ? patternPresetDrafts.map((preset) => preset.id === source.id ? { ...preset, enabled: false } : preset)
      : patternPresetDrafts.filter((preset) => preset.id !== source.id);
    const nextAvailable = visiblePatternPresets(nextDrafts);
    setPatternPresetDrafts(nextDrafts);
    setSelectedPatternPresetId(nextAvailable[0]?.id ?? "");
    setPatternConditionPickerOpen(false);
    setPatternEditorError("");
  };

  const resetPatternPresets = () => {
    const nextPresets = normalizePatternPresets(defaultPatternPresets);
    patternPresetRestoreRequestedRef.current = true;
    setPatternPresetDrafts(nextPresets.map(clonePatternPresetValue));
    setSelectedPatternPresetId(nextPresets[0]?.id ?? "");
    setPatternConditionPickerOpen(false);
    setPatternConditionSearch("");
    setPatternConditionGroup("全部");
    setPatternEditorError("");
  };

  const openTaskSetup = () => {
    preemptStartupRandom();
    setTaskSetupKind("configured");
    const nextInstrumentId = availableInstruments.some((item) => item.id === appSettings.defaultInstrumentId)
      ? appSettings.defaultInstrumentId
      : availableInstruments[0]?.id ?? appSettings.defaultInstrumentId;
    setSetupInstrumentId(nextInstrumentId);
    setTaskDraft({
      ...defaultTrainingTaskDraft,
      mode: "range",
      startMode: "date",
      randomRun: false,
      startDate: currentBar ? tradingDate(currentBar.timestamp, instrument.timezone) : "",
      startBar: cursor + 1,
      endDate: bars.at(-1) ? tradingDate(bars.at(-1)!.timestamp, instrument.timezone) : "",
    });
    setSetupError("");
    setShowTaskSetup(true);
    void loadSessions();
  };

  const openRandomTraining = () => {
    preemptStartupRandom();
    setTaskSetupKind("random");
    setTaskDraft({
      ...defaultTrainingTaskDraft,
      mode: "free",
      startMode: "random",
      length: appSettings.randomLength,
      randomRun: true,
      patternPresetIds: randomTrainingPatternPresetIds,
    });
    setSetupError("");
    setShowTaskSetup(true);
  };

  const currentRandomConfig = useCallback((): RandomTrainingConfig => ({
    instrumentMode: appSettings.randomInstrumentMode,
    anchorInstrumentId: instrumentId,
    market: appSettings.randomMarket,
    timeframeMode: appSettings.randomTimeframeMode,
    anchorTimeframe: chartTimeframe,
    fixedTimeframe: appSettings.randomTimeframe,
    dateMode: appSettings.randomDateMode,
    startDate: appSettings.randomDateMode === "range" ? appSettings.randomStartDate : undefined,
    endDate: appSettings.randomDateMode === "range" ? appSettings.randomEndDate : undefined,
    length: appSettings.randomLength,
    includeIndices: appSettings.randomIncludeIndices,
    usLiquidityFilter: appSettings.randomUsLiquidityFilter,
    usMinAverageDailyDollarVolume: appSettings.randomUsMinAverageDailyDollarVolume,
  }), [appSettings, instrumentId, chartTimeframe]);

  const randomCandidatePairs = useCallback((config: RandomTrainingConfig = currentRandomConfig()) => {
    const allowedInstruments = availableInstruments.filter((item) =>
      isRandomInstrumentAllowed(item, config.includeIndices)
      && !(config.usLiquidityFilter !== false && isLowLiquidityUsSecurityByName(item)));
    const instrumentCandidates = config.instrumentMode === "current"
      ? allowedInstruments.filter((item) => item.id === config.anchorInstrumentId)
      : config.instrumentMode === "market"
        ? allowedInstruments.filter((item) => marketRuleCode(item.market) === marketRuleCode(config.market))
        : allowedInstruments;
    const createPairs = (instruments: AvailableInstrument[]) => randomReplayPairs(instruments,
      config.timeframeMode, config.anchorTimeframe, config.fixedTimeframe);
    const candidates = createPairs(instrumentCandidates);
    const fallbackPairs = candidates.length || config.instrumentMode === "market"
      ? candidates
      : createPairs(allowedInstruments);
    return [...fallbackPairs].sort(() => randomUint32() / 0x1_0000_0000 - 0.5);
  }, [availableInstruments, currentRandomConfig]);

  const loadPatternCandles = useCallback(async (requestInstrumentId: string, requestTimeframe: string) => {
    if (!liveMode && requestInstrumentId === instrumentId && requestTimeframe === timeframe && bars.length) {
      return { candles: bars as PatternCandle[], timezone: instrument.timezone };
    }
    const data = await marketDataGateway.loadCandles<{ instrument?: Instrument; candles?: KLineData[] }>(requestInstrumentId, requestTimeframe);
    return {
      candles: (data.candles ?? []) as PatternCandle[],
      timezone: data.instrument?.timezone ?? "Asia/Shanghai",
    };
  }, [bars, instrument.timezone, instrumentId, marketDataGateway, timeframe, liveMode]);

  const createRandomWindowSnapshot = useCallback(async (
    requestInstrumentId: string,
    requestTimeframe: string,
    draft: TrainingTaskDraft,
    randomConfig: RandomTrainingConfig,
    selectedPresets: PatternPreset[] = [],
    requestMarket?: string,
  ) => {
    const data = await marketDataGateway.createSnapshot<{
      snapshot?: SnapshotMeta;
      selection?: { startCursor?: number; endCursor?: number };
      patternMatch?: {
        timestamp?: number;
        presetIds?: string[];
        presetNames?: string[];
        attempts?: number;
      };
    }>({
        instrumentId: requestInstrumentId,
        timeframe: requestTimeframe,
        adjustmentType: defaultAdjustmentTypeForInstrument(requestInstrumentId, requestMarket),
        randomWindow: {
          length: Math.max(0, draft.length),
          historyBars: appSettingsRef.current.replayHistoryBars,
          startDate: randomConfig.dateMode === "range" ? randomConfig.startDate : undefined,
          endDate: randomConfig.dateMode === "range" ? randomConfig.endDate : undefined,
          patternPresets: selectedPresets.length ? selectedPresets : undefined,
          patternAttempts: selectedPresets.length ? appSettingsRef.current.patternScanAttempts : undefined,
        },
      });
    const startCursor = Number(data.selection?.startCursor);
    if (!data.snapshot?.id || !Number.isInteger(startCursor) || startCursor < 0) return null;
    return { snapshotId: data.snapshot.id, startCursor, patternMatch: data.patternMatch };
  }, [marketDataGateway]);

  const findCandidatePatternMatch = useCallback(async (
    requestInstrumentId: string,
    requestTimeframe: string,
    requestMarket: string,
    draft: TrainingTaskDraft,
    applyRandomDateRange: boolean,
    randomConfig: RandomTrainingConfig = currentRandomConfig(),
  ): Promise<PatternMatch | null> => {
    const selectedPresets = visiblePatternPresets(patternPresets).filter((preset) => draft.patternPresetIds?.includes(preset.id));
    if (!selectedPresets.length) return null;
    const loaded = await loadPatternCandles(requestInstrumentId, requestTimeframe);
    const requestedLength = Math.max(0, draft.length);
    const maximumIndex = Math.max(0, loaded.candles.length - 1 - Math.max(1, requestedLength));
    const matches = findPatternMatches(loaded.candles, selectedPresets, {
      cooldownBars: appSettings.patternCooldownBars,
      maximumIndex,
    }).filter((match) => {
      if (match.index < 40) return false;
      if (applyRandomDateRange && randomConfig.dateMode === "range") {
        const date = tradingDate(match.timestamp, loaded.timezone);
        if ((randomConfig.startDate && date < randomConfig.startDate)
          || (randomConfig.endDate && date > randomConfig.endDate)) return false;
      }
      if (applyRandomDateRange && isUsMarket(requestMarket) && randomConfig.usLiquidityFilter !== false) {
        return trailingAverageDailyDollarVolume(
          loaded.candles,
          match.index,
          loaded.timezone,
          requestTimeframe,
        ) >= (randomConfig.usMinAverageDailyDollarVolume ?? 1000000);
      }
      return true;
    });
    return randomItem(matches) ?? null;
  }, [appSettings.patternCooldownBars, currentRandomConfig, loadPatternCandles, patternPresets]);

  const selectTrainingMode = (mode: TrainingMode) => {
    setTaskDraft((draft) => ({
      ...draft,
      mode,
      startMode: mode === "range" ? "date" : mode === "mistake" ? "bar" : draft.startMode,
      length: mode === "mistake" && !draft.length ? 40 : draft.length,
      hideInstrument: mode === "blind",
      hideDate: mode === "blind",
      hidePrice: mode === "blind",
      sourceSessionId: mode === "mistake" ? draft.sourceSessionId : undefined,
      sourceLabel: mode === "mistake" ? draft.sourceLabel : undefined,
    }));
    setSetupError("");
  };

  const launchTraining = (
    requestInstrumentId: string,
    requestTimeframe: string,
    draft: TrainingTaskDraft,
    snapshotId?: string,
  ) => {
    if (draft.randomRun && draft.randomConfig) draft = { ...draft, randomConfig: { ...draft.randomConfig, length: draft.length } };
    const executionTimeframe = draft.randomRun
      ? replaySourceTimeframe(availableInstruments, requestInstrumentId, requestTimeframe)
      : requestTimeframe;
    setLoading(true);
    setChartLoadError("");
    setTrainingReady(false);
    setPlaying(false);
    newTaskRequestRef.current = {
      instrumentId: requestInstrumentId,
      timeframe: executionTimeframe,
      selectionTimeframe: draft.randomRun ? requestTimeframe : undefined,
      draft,
      snapshotId,
    };
    restoreRequestRef.current = null;
    setInstrumentId(requestInstrumentId);
    setTimeframe(executionTimeframe);
    setReviewedSession(null);
    setShowRandomComplete(false);
    setView("replay");
    setShowTaskSetup(false);
    setLoadNonce((value) => value + 1);
  };

  const resolveRandomRequest = useCallback(async (
    draft: TrainingTaskDraft,
    randomConfig: RandomTrainingConfig = currentRandomConfig(),
  ) => {
    const pairs = randomCandidatePairs(randomConfig);
    const requestedLength = Math.max(0, draft.length);
    const attemptLimit = Math.min(pairs.length, Math.max(24, appSettings.patternScanAttempts));
    for (let index = 0; index < attemptLimit; index += 1) {
      const pair = pairs[index];
      try {
        const requiresClientLiquidityScan = isUsMarket(pair.instrument.market)
          && randomConfig.usLiquidityFilter !== false;
        if (!requiresClientLiquidityScan) {
          const windowSnapshot = await createRandomWindowSnapshot(
            pair.instrument.id,
            pair.timeframe,
            draft,
            randomConfig,
            [],
            pair.instrument.market,
          );
          if (!windowSnapshot) continue;
          return {
            instrumentId: pair.instrument.id,
            timeframe: pair.timeframe,
            snapshotId: windowSnapshot.snapshotId,
            draft: {
              ...draft,
              startMode: "bar" as const,
              startBar: windowSnapshot.startCursor + 1,
              length: requestedLength,
              randomRun: true,
              randomConfig,
            },
          };
        }
        const loaded = await loadPatternCandles(pair.instrument.id, pair.timeframe);
        const eligibleStarts = randomEligibleStartIndices(
          loaded.candles,
          loaded.timezone,
          pair.timeframe,
          requestedLength,
          randomConfig,
          pair.instrument.market,
        );
        const selectedStart = randomItem(eligibleStarts);
        if (selectedStart == null) continue;
        return {
          instrumentId: pair.instrument.id,
          timeframe: pair.timeframe,
          draft: {
            ...draft,
            startMode: "bar" as const,
            startBar: selectedStart + 1,
            length: requestedLength,
            randomRun: true,
            randomConfig,
          },
        };
      } catch {
        // Skip unavailable or incomplete local partitions and keep looking.
      }
    }
    return null;
  }, [appSettings.patternScanAttempts, createRandomWindowSnapshot, currentRandomConfig, loadPatternCandles, randomCandidatePairs]);

  const resolvePatternRandomRequest = useCallback(async (
    draft: TrainingTaskDraft,
    randomConfig: RandomTrainingConfig = currentRandomConfig(),
  ) => {
    const pairs = randomCandidatePairs(randomConfig);
    const attemptLimit = Math.min(pairs.length, appSettings.patternScanAttempts);
    const selectedPresets = visiblePatternPresets(patternPresets).filter((preset) => draft.patternPresetIds?.includes(preset.id));
    for (let index = 0; index < attemptLimit; index += 1) {
      const pair = pairs[index];
      setPatternScanStatus(`正在检查候选 ${index + 1}/${attemptLimit}：${pair.instrument.short} · ${timeframeLabel(pair.timeframe)}`);
      try {
        const requiresClientLiquidityScan = isUsMarket(pair.instrument.market)
          && randomConfig.usLiquidityFilter !== false;
        if (!requiresClientLiquidityScan) {
          const windowSnapshot = await createRandomWindowSnapshot(
            pair.instrument.id,
            pair.timeframe,
            draft,
            randomConfig,
            selectedPresets,
            pair.instrument.market,
          );
          const match = windowSnapshot?.patternMatch;
          if (!windowSnapshot || !Number.isFinite(match?.timestamp) || !match?.presetIds?.length) continue;
          return {
            instrumentId: pair.instrument.id,
            timeframe: pair.timeframe,
            snapshotId: windowSnapshot.snapshotId,
            draft: {
              ...draft,
              startMode: "bar" as const,
              startBar: windowSnapshot.startCursor + 1,
              length: Math.max(0, draft.length),
              randomRun: true,
              randomConfig,
              patternPresetNames: selectedPresets.map((preset) => preset.name),
              patternMatchedPresetIds: match.presetIds,
              patternMatchTimestamp: match.timestamp,
            },
          };
        }
        const match = await findCandidatePatternMatch(pair.instrument.id, pair.timeframe, pair.instrument.market, draft, true, randomConfig);
        if (!match) continue;
        return {
          instrumentId: pair.instrument.id,
          timeframe: pair.timeframe,
          draft: {
            ...draft,
            startMode: "bar" as const,
            startBar: match.index + 1,
            length: Math.max(0, draft.length),
            randomRun: true,
            randomConfig,
            patternPresetNames: selectedPresets.map((preset) => preset.name),
            patternMatchedPresetIds: match.presetIds,
            patternMatchTimestamp: match.timestamp,
          },
        };
      } catch {
        // A single unavailable partition should not cancel the whole random search.
      }
    }
    return null;
  }, [appSettings.patternScanAttempts, createRandomWindowSnapshot, currentRandomConfig, findCandidatePatternMatch, patternPresets, randomCandidatePairs]);

  const startConfiguredTraining = async () => {
    if (trainingLaunchRef.current.busy) return;
    let requestInstrumentId = setupInstrumentId;
    let requestTimeframe = setupTimeframe;
    let requestSnapshotId: string | undefined;
    let draft = { ...taskDraft };

    if (draft.mode === "range") {
      if (!draft.startDate || !draft.endDate) {
        setSetupError("测试区间需要填写开始和结束日期。");
        return;
      }
      if (draft.endDate < draft.startDate) {
        setSetupError("结束日期不能早于开始日期。");
        return;
      }
    } else if (draft.mode === "mistake") {
      const sourceId = draft.sourceSessionId ?? mistakeSources[0]?.session.id;
      const source = mistakeSources.find((item) => item.session.id === sourceId);
      if (!source) {
        setSetupError("还没有可重练的错题。先完成一份低于 80% 的计划或产生一条规则拒单。");
        return;
      }
      requestInstrumentId = source.session.instrumentId;
      requestTimeframe = source.session.timeframe;
      requestSnapshotId = source.state.dataSnapshotId ?? source.session.dataSnapshotId;
      draft = {
        ...draft,
        startMode: "bar",
        startBar: Math.max(1, source.targetCursor - 19),
        length: draft.length > 0 ? draft.length : 40,
        sourceSessionId: source.session.id,
        sourceLabel: source.label,
      };
    } else if (draft.startMode === "date" && !draft.startDate && !draft.patternPresetIds?.length) {
      setSetupError("请填写训练开始日期。");
      return;
    }

    const selectedPatternIds = draft.mode === "range" || draft.mode === "mistake"
      ? []
      : (draft.patternPresetIds ?? []).filter((id) => visiblePatternPresets(patternPresets).some((preset) => preset.id === id));
    draft = { ...draft, patternPresetIds: selectedPatternIds };
    const randomConfig = taskSetupKind === "random" ? currentRandomConfig() : undefined;
    preemptStartupRandom();
    trainingLaunchRef.current.busy = true;
    const requestId = trainingLaunchRef.current.id;
    setStartingTraining(true);
    setPatternScanStatus("");
    setSetupError("");
    try {
      if (selectedPatternIds.length && taskSetupKind === "random") {
        const request = await resolvePatternRandomRequest(draft, randomConfig);
        if (!request) {
          setSetupError("服务端已完成有界候选窗口扫描，但没有找到符合条件的历史位置，并非仍在加载。5m 等短周期可降低趋势升幅阈值、减少同时启用的形态，或先取消形态筛选。");
          return;
        }
        requestInstrumentId = request.instrumentId;
        requestTimeframe = request.timeframe;
        requestSnapshotId = request.snapshotId;
        draft = request.draft;
      } else if (selectedPatternIds.length) {
        setPatternScanStatus(`正在扫描 ${requestInstrumentId} · ${requestTimeframe} 的历史形态…`);
        const requestMarket = availableInstruments.find((item) => item.id === requestInstrumentId)?.market ?? instrument.market;
        const match = await findCandidatePatternMatch(requestInstrumentId, requestTimeframe, requestMarket, draft, false);
        if (!match) {
          setSetupError("当前品种和周期没有找到符合所选形态的可训练历史位置。请调整形态或参数。");
          return;
        }
        const selectedPresets = visiblePatternPresets(patternPresets).filter((preset) => selectedPatternIds.includes(preset.id));
        draft = {
          ...draft,
          startMode: "bar",
          startBar: match.index + 1,
          patternPresetNames: selectedPresets.map((preset) => preset.name),
          patternMatchedPresetIds: match.presetIds,
          patternMatchTimestamp: match.timestamp,
        };
      } else if (draft.startMode === "random" && draft.mode !== "range" && draft.mode !== "mistake") {
        const request = await resolveRandomRequest(draft, randomConfig);
        if (!request) {
          setSetupError("没有找到满足历史范围和流动性门槛的训练片段，请降低美股成交额门槛或扩大随机范围。");
          return;
        }
        requestInstrumentId = request.instrumentId;
        requestTimeframe = request.timeframe;
        requestSnapshotId = request.snapshotId;
        draft = request.draft;
      }
      if (trainingLaunchRef.current.id !== requestId) return;
      launchTraining(requestInstrumentId, requestTimeframe, draft, requestSnapshotId);
    } catch {
      if (trainingLaunchRef.current.id === requestId) setSetupError("训练准备失败，请检查训练范围后重试。");
    } finally {
      if (trainingLaunchRef.current.id === requestId) {
        trainingLaunchRef.current.busy = false;
        setStartingTraining(false);
        setPatternScanStatus("");
      }
    }
  };

  const updateQuickRandomPattern = (presetId: string) => {
    const nextPresetId = availablePatternPresets.some((preset) => preset.id === presetId) ? presetId : "";
    setQuickRandomPatternPresetId(nextPresetId);
    setQuickRandomError("");
    settingsGateway.saveQuickRandomPattern(nextPresetId);
  };

  const toggleTaskPatternPreset = (presetId: string, selected: boolean) => {
    setTaskDraft((draft) => {
      const nextIds = selected
        ? (draft.patternPresetIds ?? []).filter((id) => id !== presetId)
        : [...(draft.patternPresetIds ?? []), presetId];
      if (taskSetupKind === "random") setRandomTrainingPatternPresetIds(nextIds);
      return { ...draft, patternPresetIds: nextIds };
    });
  };

  const startRandomTraining = async (draft: TrainingTaskDraft, randomConfig: RandomTrainingConfig) => {
    if (trainingLaunchRef.current.busy || loading) return;
    preemptStartupRandom();
    const requestId = trainingLaunchRef.current.id;
    trainingLaunchRef.current.busy = true;
    setStartingTraining(true);
    setQuickRandomError("");
    setPatternScanStatus("");
    try {
      const request = draft.patternPresetIds?.length
        ? await resolvePatternRandomRequest(draft, randomConfig)
        : await resolveRandomRequest(draft, randomConfig);
      if (trainingLaunchRef.current.id !== requestId) return;
      if (!request) {
        setQuickRandomError(draft.patternPresetIds?.length
          ? `没有找到“${patternPresets.find(preset => preset.id === draft.patternPresetIds?.[0])?.name ?? "所选形态"}”的训练片段，请调整随机范围或形态条件后重试。`
          : "没有找到符合条件的训练片段，请调整随机范围后重试。");
        if (!showRandomComplete) setMobileToolbarOpen(true);
        return;
      }
      setMobileToolbarOpen(false);
      launchTraining(request.instrumentId, request.timeframe, request.draft,
        "snapshotId" in request ? request.snapshotId : undefined);
    } catch {
      if (trainingLaunchRef.current.id !== requestId) return;
      setQuickRandomError("下一局准备失败，当前训练已保留，请重试或调整随机设置。");
      if (!showRandomComplete) setMobileToolbarOpen(true);
    } finally {
      if (trainingLaunchRef.current.id === requestId) {
        trainingLaunchRef.current.busy = false;
        setStartingTraining(false);
        setPatternScanStatus("");
      }
    }
  };

  const startQuickRandomTraining = async () => {
    const blind = quickRandomMode === "blind";
    const randomConfig = currentRandomConfig();
    const selectedPatternIds = availablePatternPresets.some((preset) => preset.id === quickRandomPatternPresetId)
      ? [quickRandomPatternPresetId]
      : [];
    const draft: TrainingTaskDraft = {
      ...defaultTrainingTaskDraft,
      mode: quickRandomMode,
      startMode: "random",
      length: appSettings.randomLength,
      hideInstrument: blind,
      hideDate: blind,
      hidePrice: blind,
      randomRun: true,
      patternPresetIds: selectedPatternIds,
    };
    await startRandomTraining(draft, randomConfig);
  };

  const continueRandomTraining = async () => {
    const completedTask = trainingTask;
    if (!completedTask?.randomRun) return;
    const randomConfig = completedTask.randomConfig ?? currentRandomConfig();
    const draft: TrainingTaskDraft = {
      ...defaultTrainingTaskDraft,
      mode: completedTask.mode,
      startMode: "random",
      length: randomConfig.length,
      hideInstrument: completedTask.hideInstrument,
      hideDate: completedTask.hideDate,
      hidePrice: completedTask.hidePrice,
      randomRun: true,
      patternPresetIds: completedTask.patternFilter?.presetIds,
      randomConfig,
    };
    await startRandomTraining(draft, randomConfig);
  };

  useEffect(() => {
    if (view !== "database") return;
    const timer = window.setTimeout(() => void loadCoverage(), 0);
    return () => {
      window.clearTimeout(timer);
      coverageLoadRef.current?.abort();
    };
  }, [coveragePage, coverageScope, loadCoverage, view]);

  const showTrainingHistory = view === "review" || showTrainingPerformance;
  useEffect(() => {
    if (!showTrainingHistory) return;
    const timer = window.setTimeout(() => void loadReviewHistory(), 0);
    return () => {
      window.clearTimeout(timer);
      reviewHistoryLoadRef.current?.abort();
    };
  }, [loadReviewHistory, reviewHistoryRevision, showTrainingHistory]);

  useEffect(() => () => reviewDetailLoadRef.current?.abort(), [view]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadInstrumentCatalog();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadInstrumentCatalog]);

  useEffect(() => {
    if (
      !settingsReady
      || !instrumentCatalogReady
      || startupRandomStartedRef.current
      || startupRandomCancelledRef.current
    ) return;
    startupRandomStartedRef.current = true;
    let cancelled = false;
    const controller = new AbortController();
    let settled = false;
    const start = async () => {
      try {
        const previous = await reviewGateway.loadLastTraining(settingsGateway.loadLastDraft(), controller.signal);
        if (cancelled || startupRandomCancelledRef.current) return;
        if (previous) {
          const state = parseTrainingState(JSON.parse(previous.stateJson));
          if (state) {
            queueRestore({ ...previous, state });
            return;
          }
        }
      } catch {
        if (cancelled || startupRandomCancelledRef.current) return;
        setImportStatus("上次训练暂时无法恢复，可在训练记录中重试。");
      }
      return resolveRandomRequest({
        ...defaultTrainingTaskDraft,
        mode: "free",
        startMode: "random",
        length: appSettingsRef.current.randomLength,
        randomRun: true,
      });
    };
    void start()
      .then((request) => {
        if (cancelled || startupRandomCancelledRef.current) return;
        settled = true;
        if (!request) {
          setChartLoadError("没有找到满足随机规则的训练片段，请在设置中调整市场范围或美股流动性门槛。");
          setStartupReady(true);
          return;
        }
        newTaskRequestRef.current = {
          instrumentId: request.instrumentId,
          timeframe: request.timeframe,
          draft: request.draft,
          snapshotId: request.snapshotId,
        };
        restoreRequestRef.current = null;
        setInstrumentId(request.instrumentId);
        setTimeframe(request.timeframe);
        setLoading(true);
        setChartLoadError("");
        setStartupReady(true);
        setLoadNonce((value) => value + 1);
      })
      .catch(() => {
        if (cancelled || startupRandomCancelledRef.current) return;
        settled = true;
        setChartLoadError("训练行情准备失败，请重试随机训练。");
        setStartupReady(true);
      });
    return () => {
      cancelled = true;
      controller.abort();
      if (!settled && !startupRandomCancelledRef.current) startupRandomStartedRef.current = false;
    };
  }, [instrumentCatalogReady, resolveRandomRequest, settingsReady, reviewGateway, settingsGateway, parseTrainingState, queueRestore]);

  const currentSettingsMarket = selectedCatalogInstrument?.market ?? instrument.market;
  const settingsRandomIncludesCn = randomScopeIncludesMarket(
    settingsDraft.randomInstrumentMode,
    settingsDraft.randomMarket,
    currentSettingsMarket,
    "CN",
  );
  const settingsRandomIncludesUs = randomScopeIncludesMarket(
    settingsDraft.randomInstrumentMode,
    settingsDraft.randomMarket,
    currentSettingsMarket,
    "US",
  );
  const activeRandomIncludesCn = randomScopeIncludesMarket(
    appSettings.randomInstrumentMode,
    appSettings.randomMarket,
    currentSettingsMarket,
    "CN",
  );
  const activeRandomIncludesUs = randomScopeIncludesMarket(
    appSettings.randomInstrumentMode,
    appSettings.randomMarket,
    currentSettingsMarket,
    "US",
  );

  const shortcutsEnabled = settingsReady && !showSettings && !showTaskSetup && !showLiveScan && !showPatternFilters && !showTrash && !showRandomComplete;
  const shortcutReplayAvailable = view === "replay" && !liveMode && !trashPreview && !loading && !chartViewLoading;
  const replayNextAvailable = shortcutReplayAvailable && !playbackDisabled && cursor < (trainingTask?.endCursor ?? bars.length - 1);
  const shortcutTradeAvailable = view === "replay" && !loading && !trashPreview && Boolean(currentBar) && (liveMode || !trainingComplete);
  const chartTradingScope = `${sessionId}:${instrument.id}:${chartTimeframe}:${liveMode ? currentLiveExecutionAccount?.id ?? "live" : "training"}`;
  const emaPreviewPrice = emaSettings ? emaOrderPrice(previewEma, emaSettings.priceOffset, emaPriceTick, instrument.pricePrecision) : null;
  const emaChoice = emaSettings && currentBar ? emaOrderChoice(emaSettings, emaPreviewPrice,
    sourceQuotePrice("buy", currentBar.close, executionProfile.spreadBps, instrumentEconomics),
    sourceQuotePrice("sell", currentBar.close, executionProfile.spreadBps, instrumentEconomics)) : undefined;
  const emaStartBlocked = loading || chartViewLoading ? "正在准备图表行情…"
    : hideTaskPrice ? "隐藏价格的训练中暂不可使用。"
      : !chartTrainingInteractive ? "请切换到可回放的图表周期。"
        : !marketRules.tradingEnabled ? tradingDisabledReason
          : !emaOffsetSpec ? "当前品种的报价精度尚未就绪。"
            : emaDraft.draft.side === "sell" && !marketRules.allowShort ? `${marketRules.name}禁止卖出开仓。`
              : !movingAverageSettings.ema.enabled ? "先开启 EMA，再选择要跟踪的均线。"
                : trainingComplete || cursor >= (trainingTask?.endCursor ?? bars.length - 1) ? "当前训练没有后续 K 线。"
                  : !emaSettings ? emaReentryDraftError(emaDraft.draft) || "请输入有效的偏移。" : "";
  const emaMenu = {
    draft: activeEmaOrder ? emaDraftWithRunMode(emaDraft.draft, activeEmaOrder) : emaDraft.draft, onDraft: emaDraft.change, draftError: emaDraft.error, offsetUnit: emaOffsetUnit, indicator: movingAverageSettings.ema,
    active: Boolean(activeEmaOrder), stopDisabled: protectionCommandRunning,
    preview: activeEmaOrder && trackedEmaOrder ? `${chartOrderLabel({ side: trackedEmaOrder.side, orderType: trackedEmaOrder.orderType as "limit" | "stop" })} · ${trackedEmaOrder.triggerPrice?.toFixed(instrument.pricePrecision)}`
      : emaPreviewPrice != null && !hideTaskPrice ? `${marketRules.tradingEnabled && emaChoice ? chartOrderLabel(emaChoice) : "目标价"} · ${emaPreviewPrice.toFixed(instrument.pricePrecision)}` : undefined,
    status: activeEmaOrder ? activeEmaOrder.status ?? `跟踪 EMA ${activeEmaOrder.period} · ${timeframeLabel(chartTimeframe)}` : emaOrderStatus,
    blocked: activeEmaOrder ? "" : emaStartBlocked || (previewEma == null
      ? `当前周期需要至少 ${emaSettings?.period} 根已揭示 K 线。`
      : !emaChoice ? "当前目标价无法挂单，请调整偏移。" : ""),
    consequence: emaDraft.draft.mode === "continuous"
      ? "挂单全部成交后自动补一笔。已有持仓会继续保留。"
      : "启动后提交一笔挂单。离开训练时，已有挂单保留最后的价格。",
    onEnable: () => setMovingAverageSettings(previous => ({ ...previous, ema: { ...previous.ema, enabled: true } })),
    onStart: () => {
      if (!emaTrainingScope || activeEmaOrder || emaStartBlocked || !emaSettings || !currentBar || protectionCommandLock.current) return false;
      const ema = previewEma ?? calculateLatestEma(showingCanonicalChart ? visibleBars : closedAlternateChartBarsAt(cursor), emaSettings.period);
      const price = emaOrderPrice(ema, emaSettings.priceOffset, emaPriceTick, instrument.pricePrecision);
      const choice = emaChoice ?? emaOrderChoice(emaSettings, price,
        sourceQuotePrice("buy", currentBar.close, executionProfile.spreadBps, instrumentEconomics),
        sourceQuotePrice("sell", currentBar.close, executionProfile.spreadBps, instrumentEconomics));
      if (ema == null || price == null || !choice) return false;
      const accepted = queueOpenOrder(choice.side, { orderType: choice.orderType, triggerPrice: price,
        onQueued: order => setEmaOrderRun({ ...emaSettings, scope: emaTrainingScope, id: order.id, ema,
          entry: { template: order, entryDraft: currentEntryDecision } }) });
      setEmaOrderStatus(accepted ? "" : "挂单未提交，请核对下单设置后重试。");
      return accepted === true;
    },
    onStop: () => {
      if (trackedEmaOrder) void cancelPendingOrder(trackedEmaOrder.id, { pauseEma: true });
      else if (activeEmaOrder?.waitingSince != null) {
        setEmaOrderRun(null);
        setEmaOrderStatus("已暂停，补单已停止。");
      }
    },
  };
  const chartPendingCancellation: PendingOrderCancellation = {
    scope: chartTradingScope, drawLines: true, disabled: loading || Boolean(trashPreview) || protectionCommandRunning,
    error: ruleNotice, onCancel: cancelPendingOrder,
    orders: pendingOrders.flatMap(order => order.action === "open" && (order.triggerPrice || order.stopLoss) ? [{
      id: order.id, price: order.triggerPrice ?? 0, stopLoss: order.stopLoss, takeProfit: order.takeProfit, label: order.orderType === "limit" || order.orderType === "stop"
        ? `#${order.id.slice(0, 6)} ${chartOrderLabel({ side: order.side, orderType: order.orderType })} ${order.qty}${marginInstrument ? "手" : "股"} · ${trainingPriceLabel(order.triggerPrice)}`
        : `#${order.id.slice(0, 6)} 市价${order.side === "buy" ? "买入" : "卖出"}`,
      estimate: liveMode || order.createdAt <= (currentBar?.timestamp ?? 0) ? accountProtectionEstimate({
        entryPrice: order.triggerPrice, qty: order.qty, side: order.side === "buy" ? "long" : "short", instrumentEconomics: order.instrumentEconomics,
      }, protectionValuation) : undefined,
    }] : []),
  };
  const changeShortcutTimeframe = (direction: number) => {
    const index = Math.max(0, currentAvailableTimeframes.indexOf(chartTimeframe));
    handleTimeframeChange(currentAvailableTimeframes[(index + direction + currentAvailableTimeframes.length) % currentAvailableTimeframes.length]);
  };
  const shortcutHandlers: Partial<Record<ShortcutAction, { enabled: boolean; run: () => void }>> = {
    openSettings: { enabled: true, run: () => openSettingsPanel("shortcuts") },
    saveTraining: { enabled: view === "replay" && !loading && !trashPreview, run: () => { void saveSession(); } },
    randomTraining: { enabled: view === "replay" && !startingTraining && !loading, run: () => { void startQuickRandomTraining(); } },
    replayNext: { enabled: replayNextAvailable, run: () => { setPlaying(false); revealNext(); } },
    replayForwardFive: { enabled: shortcutReplayAvailable && !playbackDisabled && cursor < (trainingTask?.endCursor ?? bars.length - 1), run: () => { setPlaying(false); revealMany(5); } },
    replayPrevious: { enabled: shortcutReplayAvailable && !rewindLocked && !playbackDisabled && cursor > (trainingTask?.startCursor ?? 0), run: () => { setPlaying(false); revealPrevious(); } },
    replayPlay: { enabled: shortcutReplayAvailable && !playbackDisabled, run: () => { setPlaying(!playing); appendEvent("playback_toggled", { playing: !playing, speed }); } },
    tradeBuy: { enabled: shortcutTradeAvailable && marketRules.tradingEnabled, run: () => queueOpenOrder("buy") },
    tradeSell: { enabled: shortcutTradeAvailable && marketRules.tradingEnabled && marketRules.allowShort, run: () => queueOpenOrder("sell") },
    tradeCloseAll: { enabled: shortcutTradeAvailable && canQueueCloseAll, run: queueCloseAll },
    tradeStopLoss: { enabled: shortcutTradeAvailable, run: () => setProtectionPriceSelection(current => current === "stop-loss" ? null : "stop-loss") },
    tradeTakeProfit: { enabled: shortcutTradeAvailable, run: () => setProtectionPriceSelection(current => current === "take-profit" ? null : "take-profit") },
    timeframePrevious: { enabled: view === "replay" && !loading && !chartViewLoading && currentAvailableTimeframes.length > 1, run: () => changeShortcutTimeframe(-1) },
    timeframeNext: { enabled: view === "replay" && !loading && !chartViewLoading && currentAvailableTimeframes.length > 1, run: () => changeShortcutTimeframe(1) },
    indicators: { enabled: view === "replay" && !loading, run: () => setIndicatorMenuOpen(open => !open) },
    drawingTrend: { enabled: view === "replay" && chartDrawingInteractive && !loading && !trashPreview, run: () => beginDrawing(allDrawingTools.find(tool => tool.name === "segment")!) },
    drawingPosition: { enabled: view === "replay" && chartDrawingInteractive && !loading && !trashPreview, run: () => beginDrawing(trainingPositionTool) },
    drawingCursor: { enabled: view === "replay", run: () => { setDrawingRequest(null); setDrawingTextTool(null); setSelectedDrawingId(""); setDrawingGroupOpen(""); setProtectionPriceSelection(null); } },
    drawingUndo: { enabled: view === "replay" && !trashPreview && drawingUndoStack.length > 0, run: undoDrawing },
    drawingRedo: { enabled: view === "replay" && !trashPreview && drawingRedoStack.length > 0, run: redoDrawing },
  };
  useKeyboardShortcuts({ settings: appSettings.shortcuts, enabled: shortcutsEnabled,
    contextKey: `${view}:${sessionId}:${instrumentId}:${timeframe}:${chartTimeframe}:${liveMode}:${desktopLayout}`,
    isAvailable: action => Boolean(shortcutHandlers[action]?.enabled),
    onAction: action => { const handler = shortcutHandlers[action]; if (!handler?.enabled) return false; handler.run(); return true; },
  });
  usePointerRepeat({ targetRef: nextBarButtonRef,
    enabled: shortcutsEnabled && replayNextAvailable,
    contextKey: `${view}:${sessionId}:${instrumentId}:${timeframe}:${chartTimeframe}:${liveMode}:${desktopLayout}`,
    repeatIntervalMs: appSettings.shortcuts.repeatIntervalMs,
    isAvailable: () => Boolean(shortcutHandlers.replayNext?.enabled),
    onAction: () => { const handler = shortcutHandlers.replayNext; if (!handler?.enabled) return false; handler.run(); return true; },
  });

  const reasonTagsState = syncedPreferencesReady ? "ready" : syncedPreferencesLoadError ? "error" : "loading";
  const retryReasonTags = () => { setSyncedPreferencesLoadError(false); setSyncedPreferencesRetryNonce(value => value + 1); };

  const replayControls = !liveMode && <div className="replay-controls" data-docked={desktopLayout && replayDocked || undefined}
    data-locked={floatingReplay && Boolean(replayLocked) || undefined}
    title={floatingReplay ? lockHint : undefined}
    ref={floatingReplay ? replayBarRef : undefined} style={desktopLayout ? { width: replayDocked ? "100%" : replayWidth } : undefined}>
    <div className="progress-meta" tabIndex={floatingReplay ? 0 : undefined}
      role={floatingReplay ? "button" : undefined} aria-pressed={floatingReplay ? Boolean(replayLocked) : undefined}
      aria-label={floatingReplay ? "固定回放条位置" : undefined}
      onKeyDown={event => {
        if (floatingReplay && !event.repeat && (event.key === "Enter" || event.key === " ")) {
          event.preventDefault();
          event.stopPropagation();
          toggleReplayLock();
        }
      }}>
      <span>{currentBar ? (hideTaskDate ? `训练第 ${currentTaskProgress.revealed} 根` : formatDate(currentBar.timestamp, timeframe, activeChartTimeZone)) : "--"}</span>
      <span title={`进度按当前 ${timeframeLabel(chartTimeframe)} 图表周期计数；切换周期不会改变训练结束时间`} aria-label={`训练范围进度，按当前 ${timeframeLabel(chartTimeframe)} 图表周期计数`}>{loading ? "正在加载…" : trainingTask ? `${currentTaskProgress.revealed} / ${currentTaskProgress.total} 根` : `${cursor + 1} / ${bars.length} 根`}</span>
    </div>
    <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
    <div className="transport">
      <button aria-label={rewindLocked ? `${rewindLockReason}不可重置` : "重置"} title={rewindLocked ? `${rewindLockReason}不可重置` : undefined} disabled={playbackDisabled || rewindLocked} onClick={resetTraining}><RotateCcw size={17} /></button>
      <button aria-label={rewindLocked ? `${rewindLockReason}不可回退` : "上一根"} title={rewindLocked ? `${rewindLockReason}不可回退` : `按当前 ${timeframeLabel(chartTimeframe)} 周期回看一根`} disabled={rewindLocked || playbackDisabled || cursor <= (trainingTask?.startCursor ?? 0)} onClick={revealPrevious}><ChevronLeft size={19} /></button>
      <button className="play-button" disabled={playbackDisabled} aria-label={playing ? "暂停" : "播放"} onClick={() => {
        const nextPlaying = !playing;
        setPlaying(nextPlaying);
        appendEvent("playback_toggled", { playing: nextPlaying, speed });
      }}>
        {playing ? <Pause size={20} /> : <Play size={20} fill="currentColor" />}
      </button>
      <button ref={nextBarButtonRef} className="replay-next-button" aria-label="下一根" title={`按当前 ${timeframeLabel(chartTimeframe)} 周期前进一根；长按连续前进，松手停止`} aria-describedby="replay-next-hold-help" disabled={playbackDisabled} onClick={revealNext}><ChevronRight size={19} /></button>
      <span id="replay-next-hold-help" className="live-sr-only">轻点前进一根，长按连续前进，松手或滑出按钮停止</span>
      <button aria-label="前进五根" title={`按当前 ${timeframeLabel(chartTimeframe)} 周期前进五根`} disabled={playbackDisabled} onClick={() => revealMany(5)}><FastForward size={18} /></button>
    </div>
    <div className="speed-control">
      {[0.5, 1, 2, 5].map((value) => <button key={value} className={speed === value ? "active" : ""} onClick={() => {
        setSpeed(value);
        if (desktopLayout) rememberOrderEntryPreference({ defaultSpeed: value });
        appendEvent("playback_speed_changed", { speed: value });
      }}>{value}x</button>)}
    </div>
    {desktopLayout && <span className="replay-length" role="slider" tabIndex={0} aria-label="回放条长度" title={replayDocked ? "双击恢复浮动" : lockHint + "，拖动调整长度，双击吸附到底部"}
      aria-valuetext={replayDocked ? "已吸附，按回车恢复浮动" : `${replayWidth} 像素，按回车吸附到底部`}
      onDoubleClick={toggleReplayDock}
      aria-valuemin={480} aria-valuemax={960} aria-valuenow={replayWidth}
      onPointerDown={event => {
        if (replayDocked || event.button !== 0 || !event.isPrimary) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        replayResize.current = { x: event.clientX, width: event.currentTarget.parentElement!.offsetWidth };
      }}
      onLostPointerCapture={() => { replayResize.current = null; }}
      onPointerMove={event => {
        const start = replayResize.current;
        if (start && Math.abs(event.clientX - start.x) >= 5) setReplayWidth(Math.max(480, Math.min(960, start.width + 2 * (event.clientX - start.x))));
      }}
      onKeyDown={event => {
        if (event.key === "Enter") { event.preventDefault(); toggleReplayDock(); return; }
        if (replayDocked || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) return;
        event.preventDefault();
        setReplayWidth(Math.max(480, Math.min(960, replayWidth + (event.key === "ArrowRight" ? 20 : -20))));
      }} />}
  </div>;

  return (
    <EconomicProvider filter={appSettings.economicFilter}>
    <div className="app-shell">
      <aside className="main-rail">
        <button className="brand-mark" aria-label="K线训练营">K</button>
        <nav aria-label="主导航">
          <button className={view === "replay" ? "active" : ""} onClick={() => { preemptStartupRandom(); setView("replay"); }}>
            <BarChart3 size={20} /><span>训练</span>
          </button>
          <button className={view === "performance" ? "active" : ""} onClick={() => { preemptStartupRandom(); setView("performance"); }}>
            <Activity size={20} /><span>表现</span>
          </button>
          <button className={view === "database" ? "active" : ""} onClick={() => { preemptStartupRandom(); setView("database"); }}>
            <Database size={20} /><span>数据</span>
          </button>
          <button
            className={view === "review" ? "active" : ""}
            disabled={reviewLocked}
            title={reviewLocked ? "盲测结束后才能查看复盘答案" : ""}
            onClick={() => { preemptStartupRandom(); setView("review"); }}
          >
            <BookOpenCheck size={20} /><span>复盘</span>
          </button>
          {desktopLayout && appSettings.mt4Enabled && (
          <button className={view === "mt4" ? "active" : ""} onClick={openMt4}>
            <TrendingUp size={20} /><span>MT4</span>
          </button>
          )}
        </nav>
        <button className={`rail-bottom pattern-entry ${showPatternFilters ? "active" : ""}`} aria-label="形态筛选" onClick={openPatternFiltersPanel}>
          <ListFilter size={20} /><span>形态</span>
        </button>
        <button className={`rail-bottom settings-entry ${showSettings ? "active" : ""}`} aria-label="设置" onClick={() => openSettingsPanel()}>
          <Settings2 size={20} /><span>设置</span>
        </button>
      </aside>

      <main className="workspace">
        {reasonTagSaveError && <div className="task-error" role="alert">
          <strong>交易理由标签尚未保存，当前页面保留本次修改。</strong>
          <button type="button" className="ghost-button" onClick={() => { setReasonTagSaveError(false); setReasonTagSaveRetryNonce(value => value + 1); }}>重试保存</button>
        </div>}
        {desktopLayout && appSettings.mt4Enabled && view === "mt4" && <Mt4Panel disciplineSettings={appSettings} reasonTagsState={reasonTagsState} onRetryReasonTags={retryReasonTags} sharedReasonTags={syncedPreferencesReady ? reasonTags : undefined} deletedReasonTags={deletedReasonTags} onReasonTagsChange={commitReasonTags} chartMotion={appSettings.mt4ChartMotion} keyboardShortcuts={appSettings.shortcuts} shortcutsEnabled={shortcutsEnabled} />}
        {view === "replay" && (
          <header className="topbar">
          <div className="instrument-selectors">
            {hideTaskInstrument ? (
              <span className="blind-pill">品种已隐藏</span>
            ) : (
              <>
                <InstrumentPicker
                  value={instrumentId}
                  instruments={availableInstruments}
                  ariaLabel="选择品种"
                  onChange={openInstrumentWatch}
                />
                <span className="market-pill">{currentAssetLabel}</span>
              </>
            )}
            {cnObservationId && <button type="button" title={cnObservation.diagnostic} className="rule-pill" onClick={cnObservation.refresh}><span key={cnObservation.price} className={cnObservation.direction}>{cnObservation.label}</span></button>}
            <span className="rule-pill">{liveMode ? "实时模拟" : trainingTask ? trainingModeLabels[trainingTask.mode] : "自由训练"}</span>
            <span className="rule-pill">{tradingMode === "capital" ? "资金账户" : "收益率"}</span>
            {trashPreview && <span className="rule-pill read-only">{duplicateTrainingPreview ? "重复训练预览 · 未恢复" : "回收站查看 · 未恢复"}</span>}
            {!marketRules.tradingEnabled && <span className="rule-pill read-only">只看盘</span>}
            {matchedPatternNames.length > 0 && (
              <span className="rule-pill">形态 · {matchedPatternNames.join(" / ")}</span>
            )}
            <ChartTimeframePicker value={chartTimeframe} available={currentAvailableTimeframes} disabled={chartViewLoading} onChange={handleTimeframeChange} />
            {chartViewLoading && <span className="chart-view-status">正在切换周期…</span>}
            {chartViewError && <span className="chart-view-status error" role="alert">{chartViewError}</span>}
            <ChartIndicatorMenu settings={movingAverageSettings} onChange={setMovingAverageSettings} macdSettings={macdSettings} onMacdChange={setMacdSettings} atrSettings={atrSettings} onAtrChange={setAtrSettings} open={indicatorMenuOpen} onOpenChange={setIndicatorMenuOpen} />
            {emaTrainingScope && <EmaOrderMenu {...emaMenu} open={emaOrderOpen} onOpen={setEmaOrderOpen} />}
          </div>
          <div className="top-actions">
            <span className={`save-state ${/重试|未完成|其他页面/.test(saveState) ? "error" : saveState.includes("已") ? "saved" : ""}`} role="status">{saveState}</span>
            <button className="ghost-button live-scan-button" onClick={() => {
              setLiveScanError("");
              setWatchlistSource("scan");
              setShowLiveScan(true);
            }}><Activity size={16} />实时筛选</button>
            <button className="ghost-button" onClick={openRandomTraining}><Shuffle size={16} />随机训练</button>
            <button className="ghost-button" onClick={openTaskSetup}><Play size={16} />新建 Replay 训练</button>
            <button className="primary-button" disabled={trashPreview} onClick={saveSession}><Save size={16} />保存训练</button>
          </div>
          <div className="mobile-quick-actions" aria-label="训练快捷操作">
            <button type="button" aria-label="实时筛选" title="实时筛选" onClick={() => {
              setLiveScanError("");
              setWatchlistSource("scan");
              setShowLiveScan(true);
            }}><Activity size={15} /></button>
            <button
              type="button"
              aria-label={startingTraining ? "正在筛选随机训练" : "立即开始随机训练"}
              title={startingTraining ? "正在筛选随机训练" : "立即开始随机训练"}
              disabled={startingTraining || loading}
              onClick={() => void startQuickRandomTraining()}
            >{startingTraining ? <Activity size={15} /> : <Shuffle size={15} />}</button>
            <button type="button" aria-label="新建 Replay 训练" title="新建 Replay 训练" onClick={openTaskSetup}><Play size={15} /></button>
            <button type="button" className="save" disabled={trashPreview} aria-label="保存训练" title="保存训练" onClick={saveSession}><Save size={15} /></button>
          </div>
          {view === "replay" && (
            <button
              type="button"
              className="mobile-watchlist-toggle"
              aria-label={watchlistCollapsed ? "展开自选列表" : "收起自选列表"}
              title={watchlistCollapsed ? "展开自选列表" : "收起自选列表"}
              aria-expanded={!watchlistCollapsed}
              onClick={() => setWatchlistCollapsed((collapsed) => !collapsed)}
            ><List size={15} /></button>
          )}
          <button
            className="mobile-toolbar-toggle"
            type="button"
            aria-label="周期与训练工具"
            aria-expanded={mobileToolbarOpen}
            aria-controls="mobile-training-toolbar"
            onClick={() => setMobileToolbarOpen((value) => !value)}
          >
            <span>{timeframeLabel(chartTimeframe)}</span><ChevronDown size={15} />
          </button>
          {mobileToolbarOpen && (
            <div className="mobile-toolbar-popover" id="mobile-training-toolbar">
              <div className="mobile-toolbar-meta">
                <span>{trainingTask ? trainingModeLabels[trainingTask.mode] : "自由训练"}</span>
                <span>{tradingMode === "capital" ? "资金账户" : "收益率"}</span>
              </div>
              <ChartTimeframePicker className="mobile-timeframes" value={chartTimeframe} available={currentAvailableTimeframes} disabled={chartViewLoading} onChange={item => { setMobileToolbarOpen(false); handleTimeframeChange(item); }} />
              <ChartMarkerFilter hidden={hiddenChartMarkers} onChange={setHiddenChartMarkers} />
              {chartViewLoading && <div className="mobile-random-status"><Activity size={12} />正在切换周期…</div>}
              {chartViewError && <div className="mobile-random-error" role="alert">{chartViewError}</div>}
              <div className="mobile-indicator-settings">
                <strong><LineChart size={13} />图表指标</strong>
                <ChartIndicatorEditor compact settings={movingAverageSettings} onChange={setMovingAverageSettings} macdSettings={macdSettings} onMacdChange={setMacdSettings} atrSettings={atrSettings} onAtrChange={setAtrSettings} />
                {emaTrainingScope && <EmaOrderMenu {...emaMenu} compact open={mobileEmaOrderOpen} onOpen={setMobileEmaOrderOpen} />}
              </div>
              <div className="mobile-random-mode" aria-label="随机训练方式">
                <span>随机方式</span>
                <button className={quickRandomMode === "free" ? "active" : ""} onClick={() => { preemptStartupRandom(); setQuickRandomMode("free"); }}>普通</button>
                <button className={quickRandomMode === "blind" ? "active" : ""} onClick={() => { preemptStartupRandom(); setQuickRandomMode("blind"); }}>盲测</button>
                <button onClick={() => { setMobileToolbarOpen(false); openSettingsPanel("training"); }}>规则</button>
              </div>
              <label className="mobile-random-pattern">
                <span>随机形态</span>
                <select
                  value={quickRandomPatternPresetId}
                  aria-label="一键随机训练形态"
                  onChange={(event) => updateQuickRandomPattern(event.target.value)}
                >
                  <option value="">不限形态</option>
                  {availablePatternPresets.map((preset) => <option key={preset.id} value={preset.id}>{preset.name}</option>)}
                </select>
                <small>会记住本机选择，一键随机时自动寻找该形态。</small>
              </label>
              {startingTraining && patternScanStatus && <div className="mobile-random-status"><Activity size={12} />{patternScanStatus}</div>}
              {quickRandomError && <div className="mobile-random-error">{quickRandomError}</div>}
            </div>
          )}
          </header>
        )}

        {showReplaySessionReminder && (
          <div className="replay-session-reminder" ref={floatingBars["replay-session-reminder"]}>
            <div id="replay-session-reminder-status" role="status">
              <strong>当前在训练时段外</strong>
              {!canSkipReplaySession && <span>后续没有时段内的 K 线</span>}
              {skipConsequences && <span>跳过会{skipConsequences}。</span>}
            </div>
            <button type="button" className="ghost-button" disabled={!canSkipReplaySession || playbackDisabled}
              aria-describedby="replay-session-reminder-status" onClick={() => revealMany(1, true)}>
              跳到下一训练时段
            </button>
          </div>
        )}

        {showSettings && (
          <SettingsPanel
            mt4Available={desktopLayout}
            draft={settingsDraft}
            tab={settingsTab}
            availableInstruments={availableInstruments}
            settingsRandomIncludesCn={settingsRandomIncludesCn}
            settingsRandomIncludesUs={settingsRandomIncludesUs}
            renderDataPanel={(query) => <ProviderSettingsPanel searchQuery={query} />}
            error={settingsError}
            onDraftChange={(update) => setSettingsDraft(update)}
            onTabChange={setSettingsTab}
            onClose={() => setShowSettings(false)}
            onOpenTrash={openTrash}
            onSave={saveSettings}
          />
        )}
        {showTrash && (
          <div className="task-modal-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowTrash(false);
          }}>
            <section className="task-modal trash-modal" role="dialog" aria-modal="true" aria-labelledby="trash-modal-title">
              <div className="task-modal-head">
                <div>
                  <span>RECYCLE BIN</span>
                  <h2 id="trash-modal-title">训练回收站</h2>
                  <p>删除的训练记录会保留在这里，可直接查看训练；恢复后可继续训练。</p>
                </div>
                <button aria-label="关闭回收站" onClick={() => setShowTrash(false)}><X size={19} /></button>
              </div>

              {trashLoading ? (
                <div className="empty-state">正在读取回收站…</div>
              ) : trashSessions.length ? (
                <div className="trash-session-list">
                  {trashSessions.map((session) => {
                    let state: TrainingState | null = null;
                    try {
                      state = parseTrainingState(JSON.parse(session.stateJson));
                    } catch {
                      state = null;
                    }
                    const task = state?.trainingTask;
                    const stats = state ? trainingPnlStats(state) : null;
                    const progressSummary = state && task ? taskProgress(task, state.cursor) : null;
                    const modeLabel = task
                      ? task.randomRun ? task.mode === "blind" ? "随机盲测" : "随机训练" : trainingModeLabels[task.mode]
                      : "自由训练";
                    const totalResult = stats && state?.tradingMode === "capital" ? stats.pnl.total : stats?.returnPct ?? 0;
                    const realizedResult = stats && state?.tradingMode === "capital" ? stats.pnl.realized : stats?.realizedReturnPct ?? 0;
                    const floatingResult = stats && state?.tradingMode === "capital" ? stats.pnl.floating : stats?.floatingReturnPct ?? 0;
                    return (
                      <div className="trash-session-row" key={session.id}>
                        <div className="trash-session-main">
                          <div className="session-title">
                            <strong>{session.instrumentId} · {timeframeLabel(session.timeframe)}</strong>
                            <span className={task?.status === "completed" ? "session-status completed" : "session-status"}>
                              {task?.status === "completed" ? "已完成" : "可继续"}
                            </span>
                          </div>
                          <span>{modeLabel}{progressSummary ? ` · 进度 ${progressSummary.revealed}/${progressSummary.total}` : ""}</span>
                          {stats && state && (
                            <div className="trash-session-metrics">
                              <span className={totalResult >= 0 ? "up" : "down"}>
                                <small>{state.tradingMode === "capital" ? "总盈亏" : "总收益率"}</small>
                                <strong>{state.tradingMode === "capital" ? money(totalResult) : percent(totalResult)}</strong>
                              </span>
                              <span className={realizedResult >= 0 ? "up" : "down"}>
                                <small>{state.tradingMode === "capital" ? "已实现" : "已实现收益率"}</small>
                                <strong>{state.tradingMode === "capital" ? money(realizedResult) : percent(realizedResult)}</strong>
                              </span>
                              <span className={floatingResult >= 0 ? "up" : "down"}>
                                <small>{state.tradingMode === "capital" ? "浮动" : "浮动收益率"}</small>
                                <strong>{state.tradingMode === "capital" ? money(floatingResult) : percent(floatingResult)}</strong>
                              </span>
                              <span>
                                <small>平仓笔数</small>
                                <strong>{stats.closedSessionPositions.length}</strong>
                              </span>
                              <span>
                                <small>胜 / 负 / 平</small>
                                <strong>{stats.winningTrades} / {stats.losingTrades} / {stats.flatTrades}</strong>
                              </span>
                            </div>
                          )}
                          <small>移入时间 {new Date(session.deletedAt ?? session.updatedAt).toLocaleString("zh-CN")}</small>
                        </div>
                        <div className="trash-session-actions">
                          <button className="review-session" disabled={Boolean(trashActionId)} onClick={() => inspectTrashedSession(session)}>
                            <BookOpenCheck size={14} />查看训练
                          </button>
                          <button className="resume-session" disabled={Boolean(trashActionId)} onClick={() => void restoreTrashedSession(session)}>
                            <RotateCcw size={14} />恢复训练
                          </button>
                          <button className="delete-session" disabled={Boolean(trashActionId)} onClick={() => void permanentlyDeleteTrashedSession(session)}>
                            <Trash2 size={14} />彻底删除
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="empty-state">回收站还是空的。训练列表中的删除操作会把记录移到这里。</div>
              )}
              {trashError && <div className="task-error">{trashError}</div>}
              <div className="task-modal-actions">
                <button className="ghost-button" onClick={() => setShowTrash(false)}>关闭</button>
              </div>
            </section>
          </div>
        )}

        {showPatternFilters && (
          <div className="task-modal-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) requestClosePatternFilters();
          }}>
            <section className="task-modal pattern-filter-modal" role="dialog" aria-modal="true" aria-labelledby="pattern-filter-title" ref={patternFilterModalRef}>
              <div className="task-modal-head">
                <div>
                  <span>PATTERN FILTERS</span>
                  <h2 id="pattern-filter-title">形态筛选</h2>
                  <p>管理历史 K 线的布尔筛选预设；预设内部条件全部满足才算命中。</p>
                </div>
                <button aria-label="关闭形态筛选" onClick={requestClosePatternFilters}><X size={19} /></button>
              </div>

              {patternDiscardPromptOpen && (
                <div className="pattern-discard-banner" role="alert">
                  <div>
                    <strong>有未保存修改</strong>
                    <span>关闭后这些形态编辑不会保留。</span>
                  </div>
                  <div>
                    <button type="button" className="ghost-button" onClick={() => setPatternDiscardPromptOpen(false)}>继续编辑</button>
                    <button type="button" className="danger-button" onClick={discardPatternFilterDrafts}>放弃更改</button>
                  </div>
                </div>
              )}

              <div className="pattern-filter-layout">
                <aside className="pattern-preset-list" aria-label="形态预设" ref={patternPresetListRef}>
                  <div className="pattern-preset-list-head">
                    <span>形态预设</span>
                    <button type="button" onClick={createCustomPatternPreset}><Plus size={13} />新建</button>
                  </div>
                  {availablePatternPresetDrafts.map((preset) => (
                    <button
                      type="button"
                      key={preset.id}
                      className={`pattern-preset-card${selectedPatternPresetDraft?.id === preset.id ? " active" : ""}`}
                      data-pattern-preset-id={preset.id}
                      onClick={() => selectPatternPreset(preset.id)}
                    >
                      <strong>{preset.name}</strong>
                      <span>{preset.builtIn ? "内置" : "自定义"}</span>
                    </button>
                  ))}
                  {!availablePatternPresetDrafts.length && <div className="pattern-preset-empty">暂无可用形态，请新建一个自定义形态。</div>}
                  {patternPresetDrafts.some((preset) => preset.builtIn && !isPatternPresetAvailable(preset)) && (
                    <small className="pattern-preset-hidden-note">已隐藏的内置形态可通过底部“恢复内置默认值”找回。</small>
                  )}
                </aside>

                {selectedPatternPresetDraft && (
                  <div className="pattern-preset-editor">
                    <div className="pattern-editor-head">
                      <div>
                        <small>{selectedPatternPresetDraft.builtIn ? "内置形态" : "自定义形态"}</small>
                        <strong>{selectedPatternPresetDraft.name}</strong>
                        {selectedPatternPresetDraft.builtIn && <span>{selectedPatternPresetDraft.description}</span>}
                      </div>
                      <div className="pattern-editor-head-actions">
                        <button className="ghost-button" onClick={clonePatternPreset}>复制为自定义</button>
                      </div>
                    </div>

                    {selectedPatternPresetDraft.kind === "custom" && <>
                      <label>预设名称
                        <input
                          value={selectedPatternPresetDraft.name}
                          onChange={(event) => updatePatternPresetDraft(selectedPatternPresetDraft.id, (preset) => ({ ...preset, name: event.target.value }))}
                        />
                      </label>
                      <label>说明
                        <textarea
                          value={selectedPatternPresetDraft.description}
                          onChange={(event) => updatePatternPresetDraft(selectedPatternPresetDraft.id, (preset) => ({ ...preset, description: event.target.value }))}
                        />
                      </label>
                    </>}

                    {selectedPatternPresetDraft.kind === "custom" ? (
                      <div className="pattern-condition-section">
                        <div className="pattern-condition-section-head">
                          <div>
                            <strong>筛选条件</strong>
                            <span>添加简短条件；同一形态内的条件全部满足才算命中。</span>
                          </div>
                          <button className="ghost-button" onClick={() => setPatternConditionPickerOpen(true)}><Plus size={14} />添加条件</button>
                        </div>
                        <div className="pattern-condition-list">
                          {(selectedPatternPresetDraft.conditions ?? []).map((condition) => {
                            const definition = patternConditionDefinitions.find((item) => item.kind === condition.kind);
                            if (!definition) return null;
                            return (
                              <div className="pattern-condition-row" key={condition.id}>
                                <div className="pattern-condition-row-head">
                                  <div>
                                    <strong title={definition.description}>{definition.label}</strong>
                                    {condition.kind !== "standard_deviation" && <span>{definition.description}</span>}
                                  </div>
                                  <button type="button" aria-label={`删除${definition.label}条件`} onClick={() => removePatternCondition(selectedPatternPresetDraft.id, condition.id)}><X size={15} /></button>
                                </div>
                                <div className="pattern-condition-fields">
                                  {definition.fields.map((field) => (
                                    <label key={field.key} title={field.help}>{field.label}
                                      {field.help && <span id={`condition-help-${encodeURIComponent(condition.id)}-${field.key}`} className="sr-only">{field.help}</span>}
                                      {field.type === "select" ? (
                                        <select
                                          aria-label={field.label}
                                          aria-describedby={field.help ? `condition-help-${encodeURIComponent(condition.id)}-${field.key}` : undefined}
                                          value={String(condition.parameters[field.key] ?? field.defaultValue)}
                                          onChange={(event) => updatePatternCondition(selectedPatternPresetDraft.id, condition.id, (current) => ({
                                            ...current,
                                            parameters: { ...current.parameters, [field.key]: event.target.value },
                                          }))}
                                        >
                                          {(field.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                                        </select>
                                      ) : (
                                        <span className="pattern-number-input">
                                          <input
                                            type="number"
                                            aria-label={field.label}
                                            aria-describedby={field.help ? `condition-help-${encodeURIComponent(condition.id)}-${field.key}` : undefined}
                                            min={field.min}
                                            max={field.max}
                                            step={field.step}
                                            value={Number(condition.parameters[field.key] ?? field.defaultValue)}
                                            onChange={(event) => updatePatternCondition(selectedPatternPresetDraft.id, condition.id, (current) => ({
                                              ...current,
                                              parameters: { ...current.parameters, [field.key]: Number(event.target.value) },
                                            }))}
                                          />
                                          {field.suffix && <small>{field.suffix}</small>}
                                        </span>
                                      )}
                                    </label>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                        {!(selectedPatternPresetDraft.conditions ?? []).length && (
                          <div className="pattern-condition-empty"><Plus size={16} />还没有条件，从“添加条件”开始。</div>
                        )}
                      </div>
                    ) : (
                      <div className="pattern-parameter-grid">
                        {patternParameterDefinitions[selectedPatternPresetDraft.kind].map((definition) => (
                          <label key={definition.key} title={definition.help}>{definition.label}
                            {definition.help && <span id={`pattern-parameter-help-${definition.key}`} className="sr-only">{definition.help}</span>}
                            <span className="pattern-number-input">
                              <input
                                type="number"
                                aria-label={definition.label}
                                aria-describedby={definition.help ? `pattern-parameter-help-${definition.key}` : undefined}
                                min={definition.min}
                                max={definition.max}
                                step={definition.step}
                                value={selectedPatternPresetDraft.parameters[definition.key]}
                                onChange={(event) => updatePatternPresetDraft(selectedPatternPresetDraft.id, (preset) => ({
                                  ...preset,
                                  parameters: { ...preset.parameters, [definition.key]: Number(event.target.value) },
                                }))}
                              />
                              {definition.suffix && <small>{definition.suffix}</small>}
                            </span>
                          </label>
                        ))}
                      </div>
                    )}

                    {patternConditionPickerOpen && selectedPatternPresetDraft.kind === "custom" && (
                      <div className="pattern-condition-picker" ref={patternConditionPickerRef}>
                        <div className="pattern-condition-picker-head">
                          <div>
                            <strong>选择条件</strong>
                            <span>把一个短条件加入当前自定义形态。</span>
                          </div>
                          <button type="button" aria-label="关闭条件选择器" onClick={() => setPatternConditionPickerOpen(false)}><X size={16} /></button>
                        </div>
                        <label className="pattern-condition-search">
                          <Search size={15} />
                          <input
                            value={patternConditionSearch}
                            placeholder="搜索指标"
                            onChange={(event) => setPatternConditionSearch(event.target.value)}
                          />
                        </label>
                        <div className="pattern-condition-groups" role="tablist" aria-label="条件分类">
                          {[
                            "全部",
                            ...Array.from(new Set(patternConditionDefinitions.map((definition) => definition.group))),
                          ].map((group) => (
                            <button
                              type="button"
                              key={group}
                              className={patternConditionGroup === group ? "active" : ""}
                              onClick={() => setPatternConditionGroup(group)}
                            >
                              {group}
                            </button>
                          ))}
                        </div>
                        <div className="pattern-condition-catalog">
                          {filteredPatternConditionDefinitions.map((definition) => (
                            <button type="button" key={definition.kind} title={definition.description} onClick={() => addPatternCondition(definition.kind)}>
                              <span>
                                <strong>{definition.label}</strong>
                                {definition.kind !== "standard_deviation" && <small>{definition.description}</small>}
                              </span>
                              <Plus size={16} />
                            </button>
                          ))}
                          {!filteredPatternConditionDefinitions.length && <div className="pattern-condition-empty">没有找到匹配条件。</div>}
                        </div>
                      </div>
                    )}

                    <div className="pattern-logic-note">
                      <ListChecks size={17} />
                      <span>{selectedPatternPresetDraft.kind === "custom" ? "本形态内的简短条件使用 AND；训练时勾选多个形态使用 OR。检测只读取命中 K 线及之前的数据，不读取未来。" : "本预设参数之间使用 AND；训练时勾选多个预设使用 OR。检测只读取命中 K 线及之前的数据，不读取未来。"}</span>
                    </div>

                    <button className="delete-pattern-preset" onClick={removeSelectedPatternPreset}>
                      {selectedPatternPresetDraft.builtIn ? <><EyeOff size={14} />隐藏这个内置形态</> : <><Trash2 size={14} />删除这个自定义预设</>}
                    </button>
                    {patternEditorError && <div className="pattern-editor-error" role="alert">{patternEditorError}</div>}
                  </div>
                )}
              </div>

              <div className="task-modal-actions pattern-modal-actions">
                <button className="ghost-button" onClick={resetPatternPresets}><RotateCcw size={15} />恢复内置默认值</button>
                <span />
                <button className="ghost-button" onClick={requestClosePatternFilters}>取消</button>
                <button className="primary-button" onClick={savePatternFilters}><Save size={16} />保存形态预设</button>
              </div>
            </section>
          </div>
        )}

        {showLiveScan && (
          <LiveScanPanel
            market={liveScanMarket}
            presets={availablePatternPresets}
            presetIds={liveScanPresetIds}
            minPrice={liveScanMinPrice}
            maxPrice={liveScanMaxPrice}
            minVolume={liveScanMinVolume}
            minChangePct={liveScanMinChangePct}
            maxChangePct={liveScanMaxChangePct}
            excludeLimitUp={liveScanExcludeLimitUp}
            lookbackDays={liveScanLookbackDays}
            sort={liveScanSort}
            limit={liveScanLimit}
            status={liveScanStatus}
            error={liveScanError}
            running={liveScanRunning}
            data={liveScanData}
            onClose={() => setShowLiveScan(false)}
            onMarketChange={(market) => {
              setLiveScanMarket(market);
              setLiveScanData(null);
              setLiveScanError("");
            }}
            onTogglePreset={(presetId) => setLiveScanPresetIds((ids) => ids.includes(presetId)
              ? ids.filter((id) => id !== presetId)
              : [...ids, presetId])}
            onClearPresets={() => setLiveScanPresetIds([])}
            onMinPriceChange={setLiveScanMinPrice}
            onMaxPriceChange={setLiveScanMaxPrice}
            onMinVolumeChange={setLiveScanMinVolume}
            onMinChangePctChange={setLiveScanMinChangePct}
            onMaxChangePctChange={setLiveScanMaxChangePct}
            onExcludeLimitUpChange={setLiveScanExcludeLimitUp}
            onLookbackDaysChange={(days) => setLiveScanLookbackDays(normalizeLiveScanLookbackDays(days))}
            onSortChange={setLiveScanSort}
            onLimitChange={(limit) => setLiveScanLimit(normalizeLiveScanLimit(limit))}
            onStart={(skipUpdate) => void startLiveScan(skipUpdate)}
            onRestore={restoreLiveScan}
            onSelectResult={(index) => {
              const result = liveScanData?.results[index];
              if (result) openLiveScanResult(result, index);
            }}
          />
        )}
        {showTaskSetup && (
          <div className="task-modal-backdrop" role="presentation" onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowTaskSetup(false);
          }}>
            <section className="task-modal" role="dialog" aria-modal="true" aria-labelledby="task-modal-title">
              <div className="task-modal-head">
                <div>
                  <span>{taskSetupKind === "random" ? "RANDOM REPLAY" : "TRAINING TASK"}</span>
                  <h2 id="task-modal-title" title="训练内容发生实际修改后会自动保存；也可以随时手动保存。单纯浏览 K 线不会触发保存。">{taskSetupKind === "random" ? "随机训练" : "新建 Replay 训练"}</h2>
                  <p>到达训练终点时，持仓按最后一根收盘价平仓并保存。</p>
                </div>
                <button aria-label={taskSetupKind === "random" ? "关闭随机训练设置" : "关闭新建训练"} onClick={() => setShowTaskSetup(false)}><X size={19} /></button>
              </div>

              <div
                className={`task-mode-grid ${taskSetupKind === "random" ? "random-mode-grid" : ""}`}
                role="group"
                aria-label="训练模式"
              >
                {(taskSetupKind === "random"
                  ? (["free", "blind"] as TrainingMode[])
                  : (Object.keys(trainingModeLabels) as TrainingMode[])
                ).map((mode) => (
                  <button
                    key={mode}
                    className={taskDraft.mode === mode ? "active" : ""}
                    onClick={() => selectTrainingMode(mode)}
                  >
                    <strong>{taskSetupKind === "random" && mode === "free" ? "普通随机" : mode === "blind" ? "盲测随机（隐藏答案）" : trainingModeLabels[mode]}</strong>
                    <span>{mode === "free" ? (taskSetupKind === "random" ? "显示品种、日期和价格" : "按自己的节奏练习") : mode === "blind" ? "只看结构做判断，结束后揭示" : mode === "range" ? "固定日期区间自动结束" : "重做低分计划与规则拒单"}</span>
                  </button>
                ))}
              </div>

              {taskDraft.mode === "blind" && (
                <div className="blind-explainer">
                  <EyeOff size={18} />
                  <div>
                    <strong>什么是盲测？</strong>
                    <p>系统隐藏品种名、日期和绝对价格，你只能根据 K 线结构制定计划，避免因为“记得这段行情”而提前知道答案。训练结束后再进入复盘查看真实信息。{taskSetupKind === "configured" ? "下面三个隐藏项仍可单独调整。" : ""}</p>
                  </div>
                </div>
              )}

              {taskSetupKind === "configured" && taskDraft.mode !== "mistake" && (
                <div className="task-form-row">
                  <label>品种
                    <InstrumentPicker
                      value={setupInstrumentId}
                      instruments={availableInstruments}
                      ariaLabel="训练品种"
                      onChange={(nextInstrumentId) => {
                        setSetupInstrumentId(nextInstrumentId);
                      }}
                    />
                  </label>
                </div>
              )}

              {taskSetupKind === "random" && (
                <div className="random-rule-summary">
                  <Shuffle size={18} />
                  <div>
                    <strong>使用训练设置中的随机规则</strong>
                    <span>
                      {appSettings.randomInstrumentMode === "current" ? "固定当前品种" : appSettings.randomInstrumentMode === "market" ? `${appSettings.randomMarket}中随机标的` : "全部品种随机"}
                      {" · "}
                      {appSettings.randomTimeframeMode === "current" ? `当前 ${timeframeLabel(chartTimeframe)}` : appSettings.randomTimeframeMode === "fixed" ? timeframeLabel(appSettings.randomTimeframe) : "全部周期随机"}
                      {" · "}
                      {appSettings.randomDateMode === "range" ? `${appSettings.randomStartDate || "未设置"} 至 ${appSettings.randomEndDate || "未设置"}` : "全部历史"}
                      {activeRandomIncludesCn && <> · {appSettings.randomIncludeIndices ? "纳入指数（只看盘）" : "仅可交易品种"}</>}
                      {activeRandomIncludesUs && <> · {appSettings.randomUsLiquidityFilter ? `过滤低流动性美股（≥ ${appSettings.randomUsMinAverageDailyDollarVolume.toLocaleString("zh-CN")} 美元）` : "不过滤美股流动性"}</>}
                    </span>
                  </div>
                  <button onClick={() => {
                    setShowTaskSetup(false);
                    openSettingsPanel("training");
                  }}>调整规则</button>
                </div>
              )}

              {taskDraft.mode !== "range" && taskDraft.mode !== "mistake" && (
                <fieldset className="task-pattern-filter">
                  <legend>形态筛选（可选）</legend>
                  <div className="task-pattern-head">
                    <span>{taskDraft.patternPresetIds?.length
                      ? `已选择 ${taskDraft.patternPresetIds.length} 个预设，任意一个命中即可`
                      : "不选择时沿用普通起点或完全随机抽样"}</span>
                    <button type="button" onClick={() => {
                      setShowTaskSetup(false);
                      openPatternFiltersPanel();
                    }}>管理预设</button>
                  </div>
                  <div className="task-pattern-options">
                    {availablePatternPresets.map((preset) => {
                      const selected = taskDraft.patternPresetIds?.includes(preset.id) ?? false;
                      return (
                        <button
                          type="button"
                          key={preset.id}
                          className={selected ? "active" : ""}
                          title={preset.description}
                          onClick={() => toggleTaskPatternPreset(preset.id, selected)}
                        >{selected ? "✓ " : "+ "}{preset.name}</button>
                      );
                    })}
                  </div>
                  {taskDraft.patternPresetIds?.length ? (
                    <small>{taskSetupKind === "random"
                      ? "开始时由服务端分段抽样检查候选窗口，不再把整段历史载入浏览器；命中后从该 K 线开始。"
                      : "开始时会扫描所选品种与周期，并从一个符合形态的历史 K 线开始。"}</small>
                  ) : null}
                </fieldset>
              )}

              {taskSetupKind === "configured" && (taskDraft.mode === "range" ? (
                <div className="task-form-row">
                  <label>区间开始
                    <input type="date" value={taskDraft.startDate} onChange={(event) => setTaskDraft((draft) => ({ ...draft, startDate: event.target.value }))} />
                  </label>
                  <label>区间结束
                    <input type="date" value={taskDraft.endDate} onChange={(event) => setTaskDraft((draft) => ({ ...draft, endDate: event.target.value }))} />
                  </label>
                </div>
              ) : taskDraft.mode === "mistake" ? (
                <label className="task-wide-field">错题来源
                  <select value={taskDraft.sourceSessionId ?? mistakeSources[0]?.session.id ?? ""} onChange={(event) => {
                    const source = mistakeSources.find((item) => item.session.id === event.target.value);
                    setTaskDraft((draft) => ({
                      ...draft,
                      sourceSessionId: event.target.value,
                      sourceLabel: source?.label,
                    }));
                  }}>
                    {!mistakeSources.length && <option value="">暂无错题训练</option>}
                    {mistakeSources.map((source) => <option key={source.session.id} value={source.session.id}>{source.label}</option>)}
                  </select>
                  <small>错题点当前定义为：计划完整度低于 80%，或被市场规则拒绝的委托。系统从错题前约 20 根开始。</small>
                </label>
              ) : (
                <div className="task-start-block">
                  <span>训练起点</span>
                  <div className="task-start-options">
                    {([
                      ["default", "默认位置"],
                      ["date", "指定日期"],
                      ["bar", "指定 K 线"],
                    ] as const).map(([value, label]) => (
                      <button key={value} className={taskDraft.startMode === value ? "active" : ""} onClick={() => setTaskDraft((draft) => ({
                        ...draft,
                        startMode: value,
                      }))}>{label}</button>
                    ))}
                  </div>
                  {taskDraft.startMode === "date" && (
                    <label>开始日期<input type="date" value={taskDraft.startDate} onChange={(event) => setTaskDraft((draft) => ({ ...draft, startDate: event.target.value }))} /></label>
                  )}
                  {taskDraft.startMode === "bar" && (
                    <label>第几根 K 线<input type="number" min="1" value={taskDraft.startBar} onChange={(event) => setTaskDraft((draft) => ({ ...draft, startBar: Math.max(1, Number(event.target.value)) }))} /></label>
                  )}
                </div>
              ))}

              {taskDraft.mode !== "range" && (
                <label className="task-wide-field" title="0 表示练到已有数据末尾，不设固定根数上限；也可选择测试区间，按开始和结束日期训练。随机训练的根数按所选随机周期计算。">训练范围（K 线数）
                  <input type="number" min="0" aria-describedby="task-range-help" value={taskDraft.length} onChange={(event) => setTaskDraft((draft) => ({ ...draft, length: Math.max(0, Number(event.target.value)) }))} />
                  <span id="task-range-help" className="live-sr-only">0 表示练到已有数据末尾，不设固定根数上限；测试区间按开始和结束日期训练。随机训练的根数按所选随机周期计算。</span>
                </label>
              )}

              {taskSetupKind === "configured" && (
                <fieldset className="task-privacy">
                  <legend>训练中隐藏</legend>
                  <label><input type="checkbox" checked={taskDraft.hideInstrument} onChange={(event) => setTaskDraft((draft) => ({ ...draft, hideInstrument: event.target.checked }))} />品种名称</label>
                  <label><input type="checkbox" checked={taskDraft.hideDate} onChange={(event) => setTaskDraft((draft) => ({ ...draft, hideDate: event.target.checked }))} />日期坐标</label>
                  <label><input type="checkbox" checked={taskDraft.hidePrice} onChange={(event) => setTaskDraft((draft) => ({ ...draft, hidePrice: event.target.checked }))} />绝对价格</label>
                </fieldset>
              )}

              {setupError && <div className="task-error">{setupError}</div>}
              {patternScanStatus && <div className="pattern-scan-status"><Activity size={14} />{patternScanStatus}</div>}
              <div className="task-modal-actions">
                <button className="ghost-button" onClick={() => setShowTaskSetup(false)}>取消</button>
                <button className="primary-button" disabled={startingTraining || (taskDraft.mode === "mistake" && !mistakeSources.length)} onClick={() => void startConfiguredTraining()}><Play size={16} />{startingTraining ? "正在筛选…" : taskSetupKind === "random" ? "开始随机训练" : "开始训练"}</button>
              </div>
            </section>
          </div>
        )}

        {showRandomComplete && trainingTask?.randomRun && (
          <div className="task-modal-backdrop">
            <section className="random-complete-modal" role="dialog" aria-modal="true" aria-labelledby="random-complete-title">
              <button className="random-complete-close" aria-label="退出随机训练" onClick={viewCompletedTraining}><X size={20} /></button>
              <span>RANDOM ROUND COMPLETE</span>
              <h2 id="random-complete-title">本局随机训练已结束</h2>
              <p>{trainingTask.mode === "blind" ? "盲测答案现在已经解锁。" : "已到达本局设定的 K 线边界。"} 所有持仓已按最后一根收盘价自动平仓并保存，可以查看本局或抽取下一局。</p>
              <div className="random-complete-stats">
                <div><span>{tradingMode === "capital" ? "账户总盈亏" : "总收益率"}</span><strong className={totalPnl >= 0 ? "up" : "down"}>{tradingMode === "capital" ? money(totalPnl) : percent(totalReturnPct)}</strong></div>
                <div><span>{tradingMode === "capital" ? "账户权益" : "已实现收益率"}</span><strong>{tradingMode === "capital" ? money(equity) : percent(realizedReturnPct)}</strong></div>
                <div><span>本局进度</span><strong>{currentTaskProgress.revealed}/{currentTaskProgress.total}</strong></div>
              </div>
              {quickRandomError && <div className="task-error" role="alert">{quickRandomError}</div>}
              <div className="random-complete-actions">
                <button className="resume-session" onClick={viewCompletedTraining}><RotateCcw size={16} />查看本局</button>
                <button className="primary-button" disabled={startingTraining || loading} onClick={continueRandomTraining}><Shuffle size={16} />{startingTraining ? "正在准备下一局…" : "继续随机"}</button>
              </div>
            </section>
          </div>
        )}

        {view === "replay" && (
          <div className={`replay-layout${watchlistCollapsed ? "" : " watchlist-open"}`}>
            {!watchlistCollapsed && (
              <WatchlistPanel
                source={watchlistSource}
                onSource={setWatchlistSource}
                favorites={liveWatchlist}
                recent={recentLiveResults}
                scan={liveScanData?.results ?? []}
                catalog={availableInstruments.map(item => ({ instrumentId: item.id, symbol: item.short, name: item.label, market: performanceMarketCode(item.market, item.id) })).filter(item => ["CN", "US", "FX", "GOLD"].includes(item.market))}
                ready={liveStateReady}
                selectedId={liveMode ? liveContext?.instrumentId ?? "" : ""}
                onClose={() => setWatchlistCollapsed(true)}
                onScan={() => { setWatchlistSource("scan"); setLiveScanError(""); setShowLiveScan(true); }}
                onData={() => setView("database")}
                onFavorite={addWatchlistFavorite}
                onRemoveFavorite={removeLiveWatch}
                onOpen={(item, quote, items) => {
                  const result = watchlistItemResult(item, quote);
                  watchlistNavigationRef.current = items.map(entry => watchlistItemResult(entry, entry.instrumentId === item.instrumentId ? quote : undefined));
                  setWatchlistNavigation(watchlistNavigationRef.current);
                  openLiveScanResult(result, undefined, "list");
                }}
              />
            )}
            <section className={`chart-stage${chartHeight ? " chart-height-adjusted" : ""}${dockCollapsed ? " dock-collapsed" : ""}`} style={{ "--chart-height": `${chartHeight || 520}px` } as CSSProperties}>
              <div className="chart-heading">
                <div>
                  <button
                    type="button"
                    className="watchlist-toggle"
                    aria-label={watchlistCollapsed ? "展开自选列表" : "收起自选列表"}
                    title={watchlistCollapsed ? "展开自选列表" : "收起自选列表"}
                    aria-expanded={!watchlistCollapsed}
                    onClick={() => setWatchlistCollapsed((collapsed) => !collapsed)}
                  ><List size={16} /></button>
                  <strong>{hideTaskInstrument ? "BLIND" : instrument.symbol}</strong>
                  <span>{hideTaskInstrument
                    ? `品种已隐藏 · ${timeframeLabel(chartTimeframe)}`
                    : liveMode
                      ? `${instrument.name} · ${timeframeLabel(chartTimeframe)} · 最新行情`
                      : `${instrument.name} · ${timeframeLabel(chartTimeframe)} · 历史训练`}</span>
                  {desktopLayout && <ChartMarkerFilter hidden={hiddenChartMarkers} onChange={setHiddenChartMarkers} />}
                </div>
                {displayedBars.length > 0 && (
                  <div className="ohlc-line">
                    {hideTaskPrice ? <span><EyeOff size={13} />绝对价格已隐藏</span> : (
                      <ChartOhlc bars={displayedBars} precision={instrument.pricePrecision} inspection={inspection} />
                    )}
                  </div>
                )}
              </div>

              {duplicateTrainingPreview && (
                <div className="duplicate-training-preview" role="status" aria-live="polite" ref={floatingBars["duplicate-training-preview"]}>
                  <BookOpenCheck size={17} />
                  <div>
                    <strong>重复训练预览</strong>
                    <span>{duplicateTrainingPreview.session.instrumentId} · {timeframeLabel(duplicateTrainingPreview.session.timeframe)} · 当前仅查看历史训练内容，不会覆盖或保存当前训练。</span>
                  </div>
                  <div className="duplicate-training-preview-actions">
                    <button type="button" className="duplicate-market-link" onClick={() => {
                      const preview = duplicateTrainingPreview;
                      if (!preview) return;
                      setReviewedSession({ session: preview.session, state: preview.state });
                      setReviewSessionFilters(defaultReviewSessionFilters);
                      setView("review");
                    }}>查看复盘</button>
                    <button type="button" className="duplicate-training-return" onClick={returnFromDuplicateTrainingPreview}>返回当前训练</button>
                  </div>
                </div>
              )}

              {duplicateMarketWarning && trainingTask?.randomRun && (
                <div className="duplicate-market-warning" role="status" aria-live="polite" ref={floatingBars["duplicate-market-warning"]}>
                  <BookOpenCheck size={17} />
                  <div>
                    <strong>可能是重复行情 · {Math.round(duplicateMarketWarning.overlapRatio * 100)}%</strong>
                    <span>{hideTaskInstrument || hideTaskDate
                      ? `与训练库中的一场历史训练高度重叠 · ${duplicateMarketWarning.overlapBars}/${duplicateMarketWarning.currentBarCount} 根`
                      : `与 ${duplicateMarketWarning.session.instrumentId} · ${timeframeLabel(duplicateMarketWarning.session.timeframe)} · ${formatDate(duplicateMarketWarning.state.trainingTask!.startTimestamp, duplicateMarketWarning.session.timeframe)} 的训练高度重叠`}</span>
                  </div>
                  <button type="button" className="duplicate-market-link" onClick={() => openDuplicateTrainingPreview(duplicateMarketWarning)}>查看对应训练</button>
                  <button type="button" className="duplicate-market-dismiss" aria-label="关闭重复行情提示" onClick={() => setDuplicateMarketWarning(null)}><X size={13} /></button>
                </div>
              )}

              <div className="chart-area" ref={chartAreaRef}>
                {desktopLayout && ruleNotice && !protectionPriceSelection && <div className="price-selection-hint chart-rule-notice" role="status" ref={floatingBars["rule-notice"]}>
                  <span>{ruleNotice}</span><button type="button" aria-label="关闭交易提示" onClick={() => setRuleNotice("")}>×</button>
                </div>}
                {dockCollapsed && <div className="quick-order-host" ref={setQuickOrderHost} />}
                {desktopLayout && replayControls}
                <ChartDrawingRail observing={!chartDrawingInteractive} cursorActive={!drawingRequest && !drawingTextTool && !protectionPriceSelection}
                  onCursor={() => { setDrawingRequest(null); setDrawingTextTool(null); setSelectedDrawingId(""); setDrawingGroupOpen(""); setProtectionPriceSelection(null); }}
                  activeTool={drawingRequest?.name} groupTools={groupDrawingTools} openGroup={drawingGroupOpen} onOpenGroup={setDrawingGroupOpen}
                  onSelectTool={beginDrawing} onGroupTool={(group, tool) => setGroupDrawingTools(current => ({ ...current, [group]: tool }))}
                  magnetMode={drawingMagnetMode} onMagnetMode={setDrawingMagnetMode} keepDrawing={keepDrawing} onKeepDrawing={setKeepDrawing} canUndo={!!drawingUndoStack.length} canRedo={!!drawingRedoStack.length}
                  onUndo={undoDrawing} onRedo={redoDrawing} objectsOpen={drawingObjectsOpen} onObjects={() => setDrawingObjectsOpen(open => !open)}
                  onClear={() => { handleDrawingsChange([]); setSelectedDrawingId(""); setClearNonce(Date.now()); }} />

                {drawingTextTool && <ChartDrawingTextEditor tool={drawingTextTool} value={drawingText} onChange={setDrawingText} onPlace={beginTextDrawing} onCancel={() => setDrawingTextTool(null)} />}

                {selectedDrawing && !hiddenChartMarkers.includes(drawingMarkerCategory(selectedDrawing.name)) && <DrawingPropertyBar key={selectedDrawing.id} drawing={selectedDrawing} defaultColor={drawingColor} defaultWidth={drawingLineWidth}
                  onLinkTrades={drawingScope ? () => {
                    prepareTradeSelection();
                    drawingPicker.start(selectedDrawing);
                    setSelectedDrawingId("");
                  } : undefined}
                  onUpdate={changes => updateDrawing(selectedDrawing.id, changes)}
                  onVisual={(styles, color, width) => {
                    setDrawingColor(color);
                    if (width > 0) setDrawingLineWidth(width);
                    setDrawingRequest(request => request?.name === selectedDrawing.name ? { ...request, styles } : request);
                  }}
                  onDelete={() => removeDrawing(selectedDrawing.id)} onClose={() => setSelectedDrawingId("")} />}
                {drawingObjectsOpen && <DrawingObjectPanel drawings={drawings} selectedId={selectedDrawingId} onSelect={setSelectedDrawingId}
                  onUpdate={updateDrawing} onDelete={removeDrawing} onClose={() => setDrawingObjectsOpen(false)} />}
                <div className="chart-wrap">
                  {loading ? <div className="chart-loading">正在准备历史 K 线…</div> : chartLoadError ? (
                    <div className="chart-loading" role="alert">
                      <strong>{observationLoad ? '行情暂时无法读取' : '这组行情无法开始训练'}</strong>
                      <span>{chartLoadError}</span>
                      {observationLoad ? <button type="button" className="ghost-button" onClick={() => setLoadNonce(value => value + 1)}>重试读取</button> : <button type="button" className="ghost-button" onClick={startQuickRandomTraining}>重新随机</button>}
                    </div>
                  ) : (
                    <KLineReplayChart
                      keyboardShortcuts={appSettings.shortcuts} shortcutsEnabled={shortcutsEnabled}
                      calendarClock={liveMode ? null : currentBar?.timestamp}
                      bars={displayedBars}
                      onInspectBar={inspection.set}
                      volumeSourceBars={!liveMode && canAggregateTimeframe(timeframe, chartTimeframe) ? visibleBars : undefined}
                      focusTimestamp={chartEvidenceFocus?.timestamp}
                      focusNonce={chartEvidenceFocus?.nonce}
                      focusTradeId={chartEvidenceFocus?.tradeId}
                      inspectedTradeId={selectedTradeId || undefined}
                      onTradeInspectionClose={exitTradeInspection}
                      tradeInspectionReturnLabel="回到训练"
                      onHistoryRange={observationHistory.onRange}
                      liveUpdates={liveMode}
                      followNewBars={!liveMode}
                      dataIndexOffset={!liveMode && showingCanonicalChart ? chartDataIndexOffset : 0}
                      symbol={hideTaskInstrument ? "BLIND" : instrument.symbol}
                      timezone={activeChartTimeZone}
                      timeframe={chartTimeframe}
                      pricePrecision={instrument.pricePrecision}
                      movingAverageSettings={movingAverageSettings}
                      emaOrderBand={emaTrainingScope ? emaOrderBand : undefined}
                      macdSettings={macdSettings}
                      atrLegend={atrLegend}
                      drawingRequest={chartDrawingInteractive ? drawingRequest : null} keepDrawing={keepDrawing}
                      replayViewportKey={sessionId && !liveMode && !trashPreview ? JSON.stringify([sessionId, instrument.id, chartTimeframe]) : undefined}
                      onDrawingCancel={() => setDrawingRequest(null)}
                      onDrawingPreparationCancel={chartDrawingInteractive && drawingTextTool ? () => setDrawingTextTool(null) : undefined}
                      clearNonce={clearNonce}
                      tradeMarkers={tradeMarkers}
                      drawingTradeSelection={drawingPicker.selection}
                      tradeSelectionMode={pickingDecisionTrade}
                      onTradeSelect={pickingDecisionTrade ? id => {
                        changeDecisionTradeLink(id, true);
                        setTradeLinkTarget("");
                      } : (id, event) => selectChartTrade(id, event)}
                      decisionMarkers={decisionMarkers}
                      decisionContext={{ records: decisionSubmissions, tradePlans: tradeDecisionLinks, selectedTradeKey: selectedTradeId, selectedIds: hideTaskPrice ? [] : selectedPlanIds }}
                      decisionCards={visiblePlanRecords.map(record => ({ id: record.id, content: <DecisionDetails record={record} planLabel={decisionMarkers.find(marker => marker.id === record.id)?.label}
                        dateLabel={timestamp => hideTaskDate ? 'K线 #' + (record.cursor + 1) : formatDate(timestamp, timeframe, activeChartTimeZone)}
                        priceLabel={value => value.toFixed(instrument.pricePrecision)} hidePrice={hideTaskPrice}
                        onClose={exitTradeInspection} onLocate={() => locateDecision(record)}
                        linkedTradeCount={positions.filter(position => tradeDecisionLinks.get(position.id)?.includes(record.id)).length}
                      /> }))}
                      corporateActionMarkers={corporateActionMarkers}
                      protectionLines={protectionLines}
                      hiddenChartMarkers={pickingDecisionTrade ? hiddenChartMarkers.filter(category => category !== "trades") : hiddenChartMarkers}
                      enableCandleContextMenu={chartTrainingInteractive && !pickingDecisionTrade}
                      priceSelectionMode={chartTrainingInteractive ? protectionPriceSelection : null}
                      drawings={chartDrawingInteractive ? chartDrawings : []}
                      selectedDrawingId={chartDrawingInteractive ? selectedDrawingId : ""}
                      drawingsRestoreNonce={chartDrawingInteractive ? drawingsRestoreNonce : 0}
                      hideDate={hideTaskDate}
                      hidePrice={hideTaskPrice}
                      onDecisionSelect={id => {
                        if (pickingDecisionTrade) return;
                        if (selectedTradeId) exitTradeInspection();
                        setSelectedTradeId('');
                        if (trashPreview) setSelectedDecisionId(id);
                        else selectDecisionForEditing(id);
                      }}
                      onCorporateActionSelect={setSelectedCorporateActionId}
                      onProtectionPriceSelect={chartTrainingInteractive ? applyDraftProtectionPrice : ignoreProtectionPriceSelect}
                      onProtectionLineMove={chartTrainingInteractive ? moveProtectionLine : rejectProtectionLineMove}
                      onCandleContextMenu={chartTrainingInteractive ? openDecisionForCandle : ignoreCandleContextMenu}
                      trading={chartTrainingInteractive && !trashPreview ? {
                        scope: chartTradingScope, cancellation: chartPendingCancellation,
                        draftStopLossLines: draftStopPreview ? [draftStopPreview] : undefined,
                        onMarkerAction: (line, price) => {
                          if (line.kind === "entry-trigger" && line.orderId && price != null) return movePendingOrderPrice(line, price);
                          if ((line.kind === "stop-loss" || line.kind === "take-profit") && (line.positionId || line.orderId)) return moveProtectionLine(line, price);
                          return false;
                        },
                        disabled: loading || !currentBar || !marketRules.tradingEnabled || (!liveMode && trainingComplete) || protectionCommandRunning,
                        disabledReason: loading ? "行情正在读取，请稍后重试" : !marketRules.tradingEnabled ? tradingDisabledReason : !liveMode && trainingComplete ? "训练已结束，请开始新的训练后下单" : "",
                        sellDisabled: !marketRules.allowShort, error: ruleNotice,
                        buyReference: sourceQuotePrice("buy", currentBar?.close ?? 0, executionProfile.spreadBps, instrumentEconomics),
                        sellReference: sourceQuotePrice("sell", currentBar?.close ?? 0, executionProfile.spreadBps, instrumentEconomics),
                        onOpen: () => setPlaying(false),
                        normalizePrice: price => Number(protectionPriceText(price)),
                        positions: openPositions.map((position, index) => ({ id: position.id, label: `#${index + 1} ${position.side === "long" ? "买入" : "卖出"} ${position.qty}${marginInstrument ? "手" : "股"}`, side: position.side, referencePrice: currentBar?.close ?? 0 })),
                        quantity: { value: orderQty, unit: marginInstrument ? "手" : "股" },
                        previewQuantity: positionSizeMode === "risk-percent" ? (choice, price) => {
                          const stop = effectiveOrderStop ?? inheritedStopFor(choice.side, price, choice.orderType);
                          return stop ? riskSizingFor(choice.side, price, stop, choice.orderType)?.quantity ?? "" : "";
                        } : undefined,
                        previewInheritedStop: (choice, price) => {
                          const stop = inheritedStopFor(choice.side, price, choice.orderType);
                          return stop == null ? undefined : trainingPriceLabel(stop);
                        },
                        previewAutomaticTarget: appSettings.riskRewardDiscipline.enabled ? (choice, price) => automaticTakeProfit(choice.side, Number(protectionPriceText(price)), choice.orderType) : undefined,
                        onOrder: (choice, rawPrice) => {
                          const price = Number(protectionPriceText(rawPrice));
                          return queueOpenOrder(choice.side, { orderType: choice.orderType, triggerPrice: price });
                        },
                        onProtection: (kind, price, positionId) => {
                          if (!positionId) {
                            const draft = currentEntryDecision;
                            if (decisionTarget) cancelDecisionBackfill();
                            return applyDraftProtectionPrice(kind, price, draft);
                          }
                          const position = openPositions.find(item => item.id === positionId);
                          if (!position) { setRuleNotice("持仓已变化，请重新选择后修改保护价"); return false; }
                          return moveProtectionLine({ id: `${position.id}:${kind}`, kind, price, timestamp: position.entryTimestamp, label: "持仓保护价", movable: true, source: "position", positionId, side: position.side }, price);
                        },
                      } : undefined}
                      onDrawingsChange={chartDrawingInteractive ? handleChartDrawingsChange : ignoreDrawingsChange}
                      onDrawingSelect={chartDrawingInteractive ? (id) => setSelectedDrawingId(id ?? "") : ignoreDrawingSelect}
                    />
                  )}
                  {(liveMode) && observationHistory.loading && <div className="price-selection-hint" role="status" ref={floatingBars["history-load"]}>正在读取历史 K 线…</div>}
                  {(liveMode) && observationHistory.error && <div className="price-selection-hint" role="alert" ref={floatingBars["history-load"]}>{observationHistory.error}<button type="button" onClick={() => void observationHistory.retry()}>重试读取</button></div>}
                  {!hiddenChartMarkers.includes("corporateActions") && selectedCorporateAction && (
                    <div className="corporate-action-card" role="status" ref={floatingBars["corporate-action-card"]}>
                      <div><span>权息事件 · {selectedCorporateAction.label}</span>{selectedCorporateAction.date && <strong>{selectedCorporateAction.date}</strong>}</div>
                      <p>{selectedCorporateAction.description}</p>
                    </div>
                  )}
                  {protectionPriceSelection && (
                    <div className="price-selection-hint" ref={priceBarRef}>
                      点击图表选择{protectionPriceSelection === "stop-loss" ? "止损" : "止盈"}价格
                      <button type="button" onClick={() => setProtectionPriceSelection(null)}>取消</button>
                    </div>
                  )}
                  {pickingDecisionTrade && (
                    <div className="price-selection-hint" role="status" ref={floatingBars["trade-link"]}>
                      点击买卖标记、平仓标记或交易连线
                      <button type="button" onClick={() => setTradeLinkTarget("")}>取消关联选择</button>
                    </div>
                  )}
                  <div className="replay-watermark">{liveMode ? "WATCH · 最新行情" : `REPLAY · ${trainingComplete ? "未来已揭示" : "未来已隐藏"}`} · {chartTimeZoneLabel(activeChartTimeZone)}</div>
                  <div className="chart-touch-hint" ref={floatingBars["chart-touch-hint"]}>长按 K 线补写决策</div>
                </div>
              </div>

              <div
                className="chart-resize-handle"
                role="separator"
                tabIndex={0}
                aria-label="调整看盘区域高度"
                aria-orientation="horizontal"
                aria-valuemin={chartHeightMinimum}
                aria-valuenow={actualChartHeight}
                title={desktopLayout ? "拖动调整看盘区域高度，双击收起或展开下单区" : "拖动调整看盘区域高度"}
                aria-valuetext={desktopLayout ? `${actualChartHeight} 像素，双击或按回车切换下单区` : undefined}
                onDoubleClick={desktopLayout ? toggleDock : undefined}
                onPointerDown={(event) => {
                  if (event.button !== 0) return;
                  const currentHeight = Math.round(chartAreaRef.current?.getBoundingClientRect().height ?? actualChartHeight);
                  chartResizeStart.current = { y: event.clientY, height: currentHeight };
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerMove={(event) => {
                  if (!chartResizeStart.current) return;
                  const { y, height } = chartResizeStart.current;
                  if (Math.abs(event.clientY - y) >= 2) resizeChart(height + event.clientY - y);
                }}
                onPointerUp={() => { chartResizeStart.current = null; }}
                onPointerCancel={() => { chartResizeStart.current = null; }}
                onLostPointerCapture={() => { chartResizeStart.current = null; }}
                onKeyDown={(event) => {
                  if (event.key === "ArrowUp" || event.key === "ArrowDown") {
                    event.preventDefault();
                    resizeChart(actualChartHeight + (event.key === "ArrowDown" ? 20 : -20));
                  } else if (desktopLayout && event.key === "Enter") {
                    event.preventDefault();
                    toggleDock();
                  }
                }}
              />

              {!desktopLayout && replayControls}
              {trainingComplete && !trainingTask?.randomRun && (
                <div className="training-complete-banner">
                  <div>
                    <span>TRAINING COMPLETE</span>
                    <strong>{trainingTask ? `${trainingModeLabels[trainingTask.mode]}已自动结束` : "训练已结束"}</strong>
                    <small>已到达设定边界，所有持仓已按最后一根收盘价自动平仓并保存。</small>
                  </div>
                  <button className="ghost-button" disabled={rewindLocked} title={rewindLocked ? `${rewindLockReason}不可重置` : undefined} onClick={resetTraining}><RotateCcw size={15} />按原条件重练</button>
                  <button className="primary-button" onClick={() => { preemptStartupRandom(); setView("review"); }}><BookOpenCheck size={15} />查看复盘</button>
                </div>
              )}

              <div className="trade-dock">
                <div className="trade-setup-panel">
                  <div className="trade-stats">
                  {tradingMode === "capital" && marginInstrument ? (
                    <>
                      <span>账户余额 <strong>{money(cashBalance)}</strong></span>
                      <span>账户权益 <strong className={equity >= initialCapital ? "up" : "down"}>{money(equity)}</strong></span>
                      <span>已用保证金 <strong>{money(currentMarginAccount?.usedMargin ?? 0)}</strong></span>
                      <span>可用保证金 <strong>{money(availableBuyingPower)}</strong></span>
                      <span>保证金水平 <strong className={(currentMarginAccount?.marginLevelPct ?? 9999) <= Number(instrumentEconomics?.stopOutLevelPct ?? 50) ? "down" : ""}>{currentMarginAccount?.marginLevelPct == null ? "--" : `${currentMarginAccount.marginLevelPct.toFixed(1)}%`}</strong></span>
                      <span>分红收入 <strong className={dividendIncome >= 0 ? "up" : "down"}>{money(dividendIncome)}</strong></span>
                      <span>总盈亏 <strong className={totalPnl >= 0 ? "up" : "down"}>{money(totalPnl)}</strong></span>
                    </>
                  ) : tradingMode === "capital" ? (
                    <>
                      <span>账户权益 <strong className={equity >= initialCapital ? "up" : "down"}>{money(equity)}</strong></span>
                      <span>可用资金 <strong>{money(availableBuyingPower)}</strong></span>
                      <span>持仓市值 <strong>{money(marketValue)}</strong></span>
                      <span>分红收入 <strong className={dividendIncome >= 0 ? "up" : "down"}>{money(dividendIncome)}</strong></span>
                      <span>总盈亏 <strong className={totalPnl >= 0 ? "up" : "down"}>{money(totalPnl)}</strong></span>
                    </>
                  ) : (
                    <>
                      <span>持仓笔数 <strong>{openPositions.length}</strong></span>
                      <span>分红收入 <strong className={dividendIncome >= 0 ? "up" : "down"}>{money(dividendIncome)}</strong></span>
                      <span>总收益率 <strong className={totalReturnPct >= 0 ? "up" : "down"}>{percent(totalReturnPct)}</strong></span>
                      <span>浮动收益率 <strong className={floatingReturnPct >= 0 ? "up" : "down"}>{percent(floatingReturnPct)}</strong></span>
                      <span>已实现收益率 <strong className={realizedReturnPct >= 0 ? "up" : "down"}>{percent(realizedReturnPct)}</strong></span>
                    </>
                  )}
                  {desktopLayout && <button type="button" className="dock-toggle" aria-expanded={!dockCollapsed} title={dockCollapsed ? "展开下单区" : "收起下单区"} onClick={toggleDock}>{dockCollapsed ? "展开" : "收起"}</button>}
                  </div>
                  <OrderEntryControls
                    sizing={{ market: desktopLayout ? marketRules.name.split("（")[0] : undefined, value: positionSizeMode, options: [{ value: "fixed", label: "固定数量" }, { value: "risk-percent", label: "按止损风险（余额%）" }], onChange: value => { const mode = value as PositionSizeMode; setPositionSizeMode(mode); rememberOrderEntryPreference({ positionSizeMode: mode }); } }}
                    order={{ value: orderType, options: [{ value: "market", label: "市价 · 下一根开盘" }, { value: "limit", label: "限价单（Limit Order）" }, { value: "stop", label: "突破单（Stop Order）" }], onChange: value => { const type = value as OrderType; setOrderType(type); setOrderTriggerPrice(""); rememberOrderEntryPreference({ orderType: type }); } }}
                    gap={{ mode: openingGapMode, title: "按顺序点击：高开不买、低开不买、取消此功能", onChange: () => { const nextMode = nextOpeningGapMode(openingGapMode); setOpeningGapMode(nextMode); rememberOrderEntryPreference({ openingGapMode: nextMode }); } }}
                    riskField={positionSizeMode === "risk-percent" && <label>单笔风险（余额%）
                    <input aria-label="单笔风险百分比" type="number" min="0.1" max="100" step="0.1" value={riskPercent} onChange={(event) => {
                      const value = Math.max(0.1, Math.min(100, Number(event.target.value) || 0.1));
                      setRiskPercent(value);
                      rememberOrderEntryPreference({ riskPercent: value });
                    }} />
                  </label>}
                    thresholdField={openingGapMode !== "off" && <label>不买阈值
                    <span className="opening-gap-threshold-control">
                      <input
                        aria-label="跳空不买阈值"
                        type="number"
                        inputMode="decimal"
                        min={MIN_OPENING_GAP_THRESHOLD}
                        step={MIN_OPENING_GAP_THRESHOLD}
                        value={openingGapThresholdInput}
                        onChange={(event) => {
                          const input = event.target.value;
                          setOpeningGapThresholdInput(input);
                          const value = roundOpeningGapThreshold(Number(input));
                          if (!Number.isFinite(value) || value < MIN_OPENING_GAP_THRESHOLD) return;
                          setOpeningGapThreshold(value);
                          rememberOrderEntryPreference({ openingGapThreshold: value });
                        }}
                        onBlur={() => {
                          const value = roundOpeningGapThreshold(Number(openingGapThresholdInput));
                          const normalized = Number.isFinite(value) && value >= MIN_OPENING_GAP_THRESHOLD
                            ? value
                            : openingGapThreshold;
                          setOpeningGapThreshold(normalized);
                          setOpeningGapThresholdInput(normalized.toFixed(OPENING_GAP_THRESHOLD_DECIMALS));
                          rememberOrderEntryPreference({ openingGapThreshold: normalized });
                        }}
                      />
                      <select
                        aria-label="跳空不买阈值单位"
                        value={effectiveOpeningGapUnit}
                        onChange={(event) => {
                          const value = event.target.value as OpeningGapUnit;
                          setOpeningGapUnit(value);
                          rememberOrderEntryPreference({ openingGapUnit: value });
                        }}
                      >
                        <option value="percent">百分比</option>
                        <option value="price" disabled={hideTaskPrice}>价格</option>
                      </select>
                    </span>
                  </label>}
                    entryField={orderType !== "market" && (
                    <label>触发价
                      <span className="entry-trigger-control">
                        <input aria-label="委托触发价" type={hideTaskPrice ? "password" : "number"} inputMode="decimal" min="0" step="any" value={orderTriggerPrice} onChange={(event) => setOrderTriggerPrice(event.target.value)} placeholder={hideTaskPrice ? "•••" : "请选择触发价"} />
                        <button
                          aria-label="在图表选择委托触发价"
                          aria-pressed={protectionPriceSelection === "entry-trigger"}
                          className={protectionPriceSelection === "entry-trigger" ? "active" : ""}
                          type="button"
                          title={chartTrainingInteractive ? "点击 K 线图选择委托触发价" : `请先切换到 ${timeframeLabel(timeframe)} 周期`}
                          onClick={() => {
                            if (!chartTrainingInteractive) {
                              setRuleNotice(`请先切换回基准周期 ${timeframeLabel(timeframe)}，再在图表选择委托触发价`);
                              return;
                            }
                            setProtectionPriceSelection((current) => current === "entry-trigger" ? null : "entry-trigger");
                            if (!desktopLayout) setRuleNotice("请在上方 K 线图点击选择委托触发价");
                          }}
                        ><MousePointer2 size={12} />图表</button>
                      </span>
                    </label>
                  )}
                    stop={{ label: "止损", value: effectiveOrderStop ? trainingPriceLabel(effectiveOrderStop) : "", inheritedValue: inheritedStopLabel, selected: protectionPriceSelection === "stop-loss", pickLabel: "在图表选择保护止损价", clearLabel: "清除保护止损价", title: chartTrainingInteractive ? inheritedStopLabel ? "同方向加仓沿用持仓止损，点击可另选止损价" : "点击 K 线图选择止损价格" : `请先切换到 ${timeframeLabel(timeframe)} 周期`, onPick: () => {
                      if (!chartTrainingInteractive) { setRuleNotice(`请先切换到 ${timeframeLabel(timeframe)} 周期，再在图表选择止损价格`); return; }
                      setProtectionPriceSelection(current => current === "stop-loss" ? null : "stop-loss"); if (!desktopLayout) setRuleNotice("请在上方 K 线图点击选择止损价格");
                    }, onClear: () => clearDraftProtectionPrice("stop-loss") }}
                    automaticTarget={appSettings.riskRewardDiscipline.enabled ? { buy: automaticTakeProfit("buy", expectedOrderEntry, orderType), sell: marketRules.allowShort ? automaticTakeProfit("sell", expectedOrderEntry, orderType) : undefined } : undefined}
                    target={{ label: "止盈", value: effectiveOrderTarget ? trainingPriceLabel(effectiveOrderTarget) : "", selected: protectionPriceSelection === "take-profit", pickLabel: "在图表选择保护止盈价", clearLabel: "清除保护止盈价", title: chartTrainingInteractive ? "点击 K 线图选择止盈价格" : `请先切换到 ${timeframeLabel(timeframe)} 周期`, onPick: () => {
                      if (!chartTrainingInteractive) { setRuleNotice(`请先切换到 ${timeframeLabel(timeframe)} 周期，再在图表选择止盈价格`); return; }
                      setProtectionPriceSelection(current => current === "take-profit" ? null : "take-profit"); if (!desktopLayout) setRuleNotice("请在上方 K 线图点击选择止盈价格");
                    }, onClear: () => clearDraftProtectionPrice("take-profit") }}
                    info={marketRules.name + " · " + describeBuyQuantity(marketRules) + (marketRules.tPlusOne ? " · T+1" : "") + (marketRules.priceLimitRatio ? " · 涨跌幅 " + (marketRules.priceLimitRatio * 100).toFixed(0) + "%" : "") + " · " + (liveMode
                    ? "实时模拟按下一交易日开盘价处理；市价单直接成交，限价单和突破单不满足触发条件时继续挂单，并按确定性成交引擎设置计算费用。"
                    : marginInstrument
                      ? `成交模型 ${EXECUTION_ENGINE_VERSION} · BID K线 · 买入/回补用 Ask，卖出/平多用 Bid · 1 手 ${Number(instrumentEconomics?.contractSize ?? 100000).toLocaleString()} ${marginContractUnit} · ${marginPipLabel} ${oneLotPipValue == null ? "待换算" : `${oneLotPipValue.toFixed(2)} ${instrumentEconomics?.accountCurrency ?? "USD"}`} · 杠杆 1:${instrumentEconomics?.leverage ?? 100} · 强平线 ${instrumentEconomics?.stopOutLevelPct ?? 50}%`
                      : `成交模型 ${EXECUTION_ENGINE_VERSION} · 佣金 ${executionProfile.commissionRateBps}bp · 滑点 ${executionProfile.slippageBps}bp · 价差 ${executionProfile.spreadBps}bp · 当根量参与 ${executionProfile.maxVolumeParticipationPct || "不限"}${executionProfile.maxVolumeParticipationPct ? "%" : ""}`) + (positionSizeMode === "risk-percent" && effectiveOrderStop ? `；按账户余额 ${money(riskBalance)} × ${riskPercent}% 风险计算；调整预设止损价后自动重算风险${marginInstrument ? "手数" : "数量"}。` : "")}
                    footer={<>{positionSizeMode === "risk-percent" && !effectiveOrderStop && !inheritedStopLabel && <small role="status">{orderType !== "market" && !expectedOrderEntry ? "请先填写委托触发价" : "请为新单选择止损"}</small>}
                  {protectionPriceSelection && <div className="mobile-protection-selection-hint" role="status">
                    请在上方 K 线图点击选择{protectionPriceSelection === "stop-loss" ? "止损" : protectionPriceSelection === "take-profit" ? "止盈" : "委托触发价"}{positionSizeMode === "risk-percent" && protectionPriceSelection === "stop-loss" ? "，风险手数/数量会自动更新" : ""}。
                  </div>}</>}
                  />
                </div>
                <div className="trade-fixed-dock">
                  <OrderEntryActions floatingHost={dockCollapsed ? quickOrderHost : null} quantity={<label title={dockCollapsed && orderType === "market" ? "市价 · 下一根开盘" : undefined}>
                    {dockCollapsed && (positionSizeMode === "risk-percent" || orderType !== "market") && <span className="quick-order-kind">{positionSizeMode === "risk-percent" && `风险 ${riskPercent}% · `}{orderType === "market" ? "市价" : orderType === "limit" ? "限价" : "突破"} {orderType !== "market" && (orderTriggerPrice ? hideTaskPrice ? "已设价" : orderTriggerPrice : "未设价")}</span>}<span className="quantity-label">{marginInstrument ? (positionSizeMode === "risk-percent" ? "风险手数" : "手数") : positionSizeMode === "risk-percent" ? "风险数量" : "数量"}</span><input
                    aria-label="下单数量"
                    type="number"
                    min={minimumOrderQty}
                    value={positionSizeMode === "risk-percent" ? riskSizingPreview?.quantity ?? "" : fixedOrderQuantity.input ?? orderQty}
                    aria-invalid={invalidFixedOrderQty || undefined}
                    readOnly={positionSizeMode === "risk-percent"}
                    placeholder={positionSizeMode === "risk-percent" ? "先选止损" : undefined}
                    title={positionSizeMode === "risk-percent" && riskSizingPreview
                      ? `风险预算 ${riskSizingPreview.riskBudget.toFixed(2)}，预计风险 ${riskSizingPreview.estimatedRisk.toFixed(2)}${riskSizingPreview.limitedByMargin ? "，已受可用保证金限制" : riskSizingPreview.limitedByCash ? "，已受可用资金限制" : ""}`
                      : undefined}
                    onChange={(event) => {
                      const input = event.target.value;
                      const quantity = event.target.valueAsNumber;
                      if (!Number.isFinite(quantity) || quantity < minimumOrderQty) {
                        setFixedOrderQuantity({ ...fixedOrderQuantity, input });
                        return;
                      }
                      setFixedOrderQuantity({ quantity, input });
                      if (desktopLayout && !liveMode && event.target.validity.valid) rememberQuantity(quantity);
                      if (quantity !== fixedOrderQuantity.quantity) appendEvent("order_quantity_changed", { quantity });
                    }}
                    step={buyQuantityStep(marketRules)}
                  /></label>}
                    sell={{ disabled: (!liveMode && trainingComplete) || !marketRules.tradingEnabled || !marketRules.allowShort, title: !marketRules.tradingEnabled ? tradingDisabledReason : !marketRules.allowShort ? `${marketRules.name}禁止卖出开仓` : "", label: dockCollapsed ? "SELL" : !marketRules.tradingEnabled ? currentAssetType === "index" ? "指数不可交易" : "暂不可交易" : marketRules.allowShort ? "卖出开仓" : "A股禁做空", mobileLabel: !marketRules.tradingEnabled ? "不可交易" : marketRules.allowShort ? "卖出" : "禁做空", onClick: () => queueOpenOrder("sell") }}
                    buy={{ disabled: (!liveMode && trainingComplete) || !marketRules.tradingEnabled, title: !marketRules.tradingEnabled ? tradingDisabledReason : "", label: dockCollapsed ? "BUY" : marketRules.tradingEnabled ? "买入开仓" : currentAssetType === "index" ? "指数不可交易" : "暂不可交易", mobileLabel: marketRules.tradingEnabled ? "买入" : "不可交易", onClick: () => queueOpenOrder("buy") }}>
                    <button className="flat-button" disabled={(!liveMode && trainingComplete) || !canQueueCloseAll} onClick={queueCloseAll}>
                    <CircleStop size={16} /><span className="desktop-order-label">{openPositionsAtCursor.length && !closablePositions.length ? "次日开盘全平" : "全部平仓"}</span><span className="mobile-order-label">{openPositionsAtCursor.length && !closablePositions.length ? "次日全平" : "全平"}</span>
                  </button>
                  {liveMode && (
                  <button className={`live-watch-button${liveWatchExists ? " active" : ""}`} disabled={liveWatchExists || !currentBar} onClick={addLiveWatch} title="加入实时观望，不计入实时模拟交易表现">
                      <Eye size={16} /><span className="desktop-order-label">{liveWatchExists ? "已观望" : "观望"}</span><span className="mobile-order-label">{liveWatchExists ? "已观望" : "观望"}</span>
                    </button>
                  )}
                  </OrderEntryActions>
                {!desktopLayout && ruleNotice ? <div className="pending-note rule-warning has-message">{ruleNotice}</div> : (!marketRules.tradingEnabled || pendingOrders.length > 0) && <div className={`pending-note has-message${marketRules.tradingEnabled ? "" : " rule-warning"}`}>
                  {!marketRules.tradingEnabled
                    ? tradingDisabledReason
                    : pendingOrders.length
                     ? `${pendingOrders.length} 笔委托等待成交；${liveMode ? "市价单下一交易日开盘成交，限价/突破单按开盘价触发" : "触价后按当根成交量参与率部分成交，余量继续挂单"}${tradingMode === "capital" ? marginInstrument ? ` · 已预留保证金/费用 ${reservedMarginTotal.toFixed(2)}` : ` · 已预留 ${(cashBalance - availableBuyingPower).toFixed(2)}` : ""}`
                    : null}
                </div>}

                <div className={`orders-board ${mobileOrdersExpanded ? "mobile-expanded" : ""}`}>
                  <div className="orders-board-head">
                    <div className="orders-board-title">
                      <strong>订单与持仓</strong>
                      <button className="orders-mobile-toggle" aria-expanded={mobileOrdersExpanded} onClick={() => setMobileOrdersExpanded((value) => !value)}>{mobileOrdersExpanded ? "收起" : "明细"}</button>
                    </div>
                    <div className="orders-tabs">
                      <button className={orderPanelTab === "positions" ? "active" : ""} onClick={() => { setHoveredClosedPositionId(null); setOrderPanelTab("positions"); setMobileOrdersExpanded(true); }}>当前持仓 <span>{openPositions.length}</span></button>
                      <button className={orderPanelTab === "pending" ? "active" : ""} onClick={() => { setHoveredClosedPositionId(null); setOrderPanelTab("pending"); setMobileOrdersExpanded(true); }}>待成交 <span>{pendingOrders.length}</span></button>
                      <button className={orderPanelTab === "history" ? "active" : ""} onClick={() => { setHoveredClosedPositionId(null); setOrderPanelTab("history"); setMobileOrdersExpanded(true); }}>已平仓 <span>{closedPositions.length}</span></button>
                    </div>
                  </div>

                  <div className="orders-table-wrap">
                    {orderPanelTab === "positions" && (
                      <table className="orders-table">
                        <thead><tr><th>仓位</th><th>方向</th><th>数量</th><th>开仓时间</th><th tabIndex={0} title="送转后按调整股数折算的单位成本；原始开仓价格见图表成交标记" aria-label="成本价，送转后按调整股数折算的单位成本；原始开仓价格见图表成交标记">成本价</th><th>保护价</th><th>现价</th><th>浮动盈亏</th><th>操作</th></tr></thead>
                        <tbody>{openPositions.length ? openPositions.map((position) => {
                          const pnl = currentBar
                            ? (marginInstrument
                              ? markToMarketPnl(position, currentBar.close, executionProfile.spreadBps)
                              : (currentBar.close - position.entryPrice) * position.qty * (position.side === "long" ? 1 : -1))
                              - (position.entryFee ?? 0)
                            : 0;
                          const notional = entryNotional(position);
                          const positionReturn = notional > 0
                            ? pnl / notional * 100
                            : 0;
                          const closeQueued = pendingOrders.some((order) => order.action === "close" && order.positionId === position.id);
                          const closeValidation = currentBar
                            ? validateCloseOrder(marketRules, position, currentBar.timestamp, instrument.timezone)
                            : { ok: false, message: "行情未就绪" };
                          const activeRule = appSettings.personalSopCheckEnabled ? appSettings.activePersonalSopRule : null;
                          const holdingAge = activeRule && currentBar
                            ? holdingBarsAtCursor(bars, cursor, position.entryTimestamp)
                            : 0;
                          const holdingStatus = activeRule && holdingAge
                            ? evaluatePersonalSopManagement(activeRule, holdingAge)
                            : null;
                          return (
                            <tr key={position.id} onClick={event => { if (!(event.target as HTMLElement).closest('button,input,a')) selectChartTrade(position.id); }}>
                              <td data-label="仓位"><button type="button" className="position-id evidence-link" title="定位交易并显示关联计划" onClick={() => selectChartTrade(position.id)}>#{position.id.slice(0, 6)}</button></td>
                              <td data-label="方向"><span className={position.side === "long" ? "side-long" : "side-short"}>{position.side === "long" ? "多 / 买" : "空 / 卖"}</span></td>
                              <td data-label="数量">{marginInstrument ? `${position.qty.toFixed(2)} 手` : position.qty}</td>
                              <td data-label="开仓时间"><button type="button" className="evidence-link" title="回溯到开仓 K 线" onClick={() => selectChartTrade(position.id, 'entry', true)}>{trainingDateLabel(position.entryTimestamp)}</button>{holdingStatus?.overMax && <small className="position-sop-warning">超出 SOP {holdingAge} / {activeRule?.management.holdingBarsMax} 根</small>}</td>
                              <td data-label="成本价">{trainingPriceLabel(position.entryPrice)}</td>
                              <td data-label="保护价"><OrderProtectionPrice prefix="损" label={`持仓 ${position.id.slice(0, 6)} 止损`} value={position.stopLoss ? trainingPriceLabel(position.stopLoss) : undefined} disabled={loading || protectionCommandRunning || (!liveMode && trainingComplete)} onClear={() => removeProtectionPrice(position.id, "position", "stop-loss")} /><OrderProtectionPrice prefix="盈" label={`持仓 ${position.id.slice(0, 6)} 止盈`} value={position.takeProfit ? trainingPriceLabel(position.takeProfit) : undefined} disabled={loading || protectionCommandRunning || (!liveMode && trainingComplete)} onClear={() => removeProtectionPrice(position.id, "position", "take-profit")} /></td>
                              <td data-label="现价">{trainingPriceLabel(currentBar?.close)}</td>
                              <td data-label="浮动盈亏"><strong className={pnl >= 0 ? "up" : "down"}>{tradingMode === "capital" ? money(pnl) : percent(positionReturn)}</strong></td>
                              <td data-label="操作"><button
                                className="row-action"
                                disabled={(!liveMode && trainingComplete) || closeQueued || (!closeValidation.ok && closeValidation.code !== "t_plus_one_locked")}
                                title={closeValidation.code === "t_plus_one_locked" ? "预约到下一交易日第一根K线开盘平仓" : closeValidation.message}
                                onClick={() => closeValidation.ok ? queueClosePosition(position.id) : queueCloseNextSession(position.id)}
                              >{closeQueued ? "已委托" : closeValidation.ok ? "平仓" : closeValidation.code === "t_plus_one_locked" ? "次日开盘平仓" : closeValidation.code === "position_not_open_at_bar" ? "尚未开仓" : "不可平仓"}</button></td>
                            </tr>
                          );
                        }) : <tr><td className="orders-empty" colSpan={9}>暂无持仓。市价单在下一根开盘成交，限价单（Limit Order）与突破单（Stop Order）会等待价格触发。</td></tr>}</tbody>
                      </table>
                    )}

                    {orderPanelTab === "pending" && (
                      <table className="orders-table">
                        <thead><tr><th>委托</th><th>动作</th><th>方向</th><th>数量</th><th>提交时间</th><th>关联仓位</th><th>成交规则</th><th>止损</th><th>止盈</th><th>操作</th></tr></thead>
                        <tbody>{pendingOrders.length ? pendingOrders.map((order) => (
                          <tr key={order.id} onClick={event => { if (!(event.target as HTMLElement).closest('button,input,a')) selectChartTrade(order.positionId); }}>
                            <td data-label="委托"><button type="button" className="position-id evidence-link" title="定位委托并显示关联计划" onClick={() => selectChartTrade(order.positionId)}>#{order.id.slice(0, 6)}</button></td>
                            <td data-label="动作">{order.action === "open" ? "开仓" : "平仓"}</td>
                            <td data-label="方向"><span className={order.side === "buy" ? "side-long" : "side-short"}>{order.side === "buy" ? "买入" : "卖出"}</span></td>
                            <td data-label="数量">{order.filledQty
                              ? `已成 ${order.filledQty} / ${order.originalQty ?? order.filledQty + order.qty} · 剩 ${order.qty}`
                              : marginInstrument ? `${order.qty.toFixed(2)} 手` : order.qty}</td>
                            <td data-label="提交时间">{trainingDateLabel(order.createdAt)}</td>
                            <td data-label="关联仓位">#{order.positionId.slice(0, 6)}</td>
                            <td data-label="成交规则">{order.executeAtTimestamp
                              ? `${trainingDateLabel(order.executeAtTimestamp)} 开盘`
                              : `${orderTypeLabel(order.orderType)}${order.triggerPrice ? ` @ ${trainingPriceLabel(order.triggerPrice)}` : ""}`} · {order.ruleVersion ?? "旧规则"}</td>
                            <td data-label="止损"><OrderProtectionPrice label={`委托 ${order.id.slice(0, 6)} 止损`} value={order.stopLoss ? trainingPriceLabel(order.stopLoss) : undefined} disabled={loading || protectionCommandRunning || (!liveMode && trainingComplete)} onClear={() => removeProtectionPrice(order.id, "order", "stop-loss")} /></td>
                            <td data-label="止盈"><OrderProtectionPrice label={`委托 ${order.id.slice(0, 6)} 止盈`} value={order.takeProfit ? trainingPriceLabel(order.takeProfit) : undefined} disabled={loading || protectionCommandRunning || (!liveMode && trainingComplete)} onClear={() => removeProtectionPrice(order.id, "order", "take-profit")} /></td>
                            <td data-label="操作"><button type="button" className="row-icon-action" title="撤销此笔待成交委托" aria-label={`撤销委托 ${order.id.slice(0, 6)}`} disabled={chartPendingCancellation.disabled} onClick={() => void cancelPendingOrder(order.id)}><X size={14} aria-hidden="true" /></button></td>
                          </tr>
                        )) : <tr><td className="orders-empty" colSpan={10}>暂无待成交委托。</td></tr>}</tbody>
                      </table>
                    )}

                    {orderPanelTab === "history" && (
                      <table className="orders-table" onMouseLeave={() => setHoveredClosedPositionId(null)}>
                        <thead><tr><th>仓位</th><th>方向</th><th>数量</th><th>开仓时间</th><th tabIndex={0} title="送转后按调整股数折算的单位成本；原始开仓价格见图表成交标记" aria-label="成本价，送转后按调整股数折算的单位成本；原始开仓价格见图表成交标记">成本价</th><th>平仓时间</th><th>平仓价</th><th>费用 / 原因</th><th>净盈亏</th></tr></thead>
                        <tbody>{closedPositions.length ? [...closedPositions].reverse().map((position) => (
                          <tr
                            key={position.id}
                            onMouseEnter={() => setHoveredClosedPositionId(position.id)}
                            onMouseLeave={() => setHoveredClosedPositionId((current) => current === position.id ? null : current)}
                            onClick={event => { if (!(event.target as HTMLElement).closest('button,input,a')) selectChartTrade(position.id); }}
                          >
                            <td data-label="仓位"><button type="button" className="position-id evidence-link" title="定位交易并显示关联计划" onClick={() => selectChartTrade(position.id)}>#{position.id.slice(0, 6)}</button></td>
                            <td data-label="方向"><span className={position.side === "long" ? "side-long" : "side-short"}>{position.side === "long" ? "多 / 买" : "空 / 卖"}</span></td>
                            <td data-label="数量">{marginInstrument ? `${position.qty.toFixed(2)} 手` : position.qty}</td>
                            <td data-label="开仓时间"><button type="button" className="evidence-link" title="回溯到开仓 K 线" onClick={() => selectChartTrade(position.id, 'entry', true)}>{trainingDateLabel(position.entryTimestamp)}</button></td>
                            <td data-label="成本价">{trainingPriceLabel(position.entryPrice)}</td>
                            <td data-label="平仓时间">{position.exitTimestamp ? <button type="button" className="evidence-link" title="回溯到平仓 K 线" onClick={() => selectChartTrade(position.id, 'exit', true)}>{trainingDateLabel(position.exitTimestamp)}</button> : "--"}</td>
                            <td data-label="平仓价">{trainingPriceLabel(position.exitPrice)}</td>
                            <td data-label="费用 / 原因">{(position.totalFees ?? 0).toFixed(2)} · {exitReasonLabel(position.exitReason)}{position.intrabarAmbiguous ? " · 同根冲突" : ""}</td>
                            <td data-label="净盈亏"><strong className={(position.realizedPnl ?? 0) >= 0 ? "up" : "down"}>{tradingMode === "capital" ? money(position.realizedPnl ?? 0) : percent(positionReturnPct(position, position.exitPrice ?? position.entryPrice))}</strong></td>
                          </tr>
                        )) : <tr><td className="orders-empty" colSpan={9}>平仓后，买卖点会以浅色虚线连接并保留在这里。</td></tr>}</tbody>
                      </table>
                    )}
                  </div>
                </div>
                </div>
              </div>
            </section>

            <DecisionPlanCard editing={Boolean(editingDecisionId)} collapsed={decisionCollapsed} onCollapsedChange={rememberDecisionCollapsed} reasonTagsState={reasonTagsState} onRetryReasonTags={retryReasonTags} panelRef={decisionPanelRef} value={decision} reasonTags={reasonTags}
              onChange={changes => { for (const key of Object.keys(changes) as (keyof Decision)[]) { const value = changes[key]; if (value != null) updateDecision(key, value); } }}
              title={editingDecisionId ? "编辑事前决策" : decisionTarget ? "补写事前决策" : "事前决策卡"}
              hint="保存后停留在当前 K 线" notice={editingDecisionId ? "修改后会替换原记录，并保留原 K 线绑定" : decisionTarget ? "仅补充记录，不回退行情，也不改变持仓" : undefined}
              reasonEditor={{ mode: reasonTagActionMode, onMode: setReasonTagActionMode, editingTag: editingReasonTag, editingValue: editingReasonInput,
                onStartEdit: startEditReasonTag, onEditValue: setEditingReasonInput, onSaveEdit: saveReasonTagEdit, onCancelEdit: cancelEditReasonTag,
                customValue: customReasonInput, onCustomValue: setCustomReasonInput, onAdd: addCustomReasonTag, onDelete: deleteReasonTag }}
              hidePrice={hideTaskPrice} selectedPrice={protectionPriceSelection}
              onPickPrice={kind => setProtectionPriceSelection(current => current === kind ? null : kind)} onDrawPosition={() => beginDrawing(trainingPositionTool)}
              hasPosition={drawings.some(drawing => drawing.name === "trainingPosition")}
              submitDisabled={trainingComplete && !decisionTarget} onSubmit={submitDecision}
              onDelete={editingDecisionId ? () => { const record = decisionSubmissions.find(item => item.id === editingDecisionId); if (record) deleteDecision(record); } : undefined}
              submitLabel={editingDecisionId ? "保存编辑" : decisionTarget ? backfillCandidates.length && backfillAssociation === "associate" ? "保存并关联" : "只保存计划" : trainingComplete ? "训练已结束" : "保存决策"}
              history={<DecisionHistory records={decisionSubmissions.filter(item => !currentBar || item.barTimestamp <= currentBar.timestamp)}
                dateLabel={timestamp => hideTaskDate ? '已保存 K 线' : formatDate(timestamp, timeframe, activeChartTimeZone)}
                priceLabel={value => value.toFixed(instrument.pricePrecision)} hidePrice={hideTaskPrice}
                onLocate={locateDecision} onEdit={record => { const original = decisionSubmissions.find(item => item.id === record.id); if (original) editDecision(original); }}
                onDelete={record => { const original = decisionSubmissions.find(item => item.id === record.id); if (original) deleteDecision(original); }}
              />}
              footer={<div className="submitted-plan-count" title="右键或长按历史 K 线可补写">已提交 <strong>{decisionSubmissions.length}</strong> 份计划</div>}
              context={<>
              {decisionTarget && (
                <div className="decision-backfill-target">
                  <div>
                    <span>{editingDecisionId ? "正在编辑" : "正在补写"}</span>
                    <strong>{hideTaskDate ? `K线 #${decisionTarget.dataIndex + 1}` : formatDate(decisionTarget.timestamp, timeframe, activeChartTimeZone)}</strong>
                    <small>{hideTaskPrice ? "参考价已隐藏" : `参考价 ${decisionTarget.referencePrice.toFixed(instrument.pricePrecision)}`}</small>
                  </div>
                  <button type="button" onClick={cancelDecisionBackfill}>取消</button>
                </div>
              )}
              {decisionTarget && !editingDecisionId && (
                <div className="decision-backfill-link">
                  {backfillCandidates.length ? (
                    <>
                      <div>
                        <strong>发现 {backfillCandidates.length} 笔过去交易</strong>
                        <small>默认把这根 K 线之后、下一张计划之前的交易关联到本卡。</small>
                      </div>
                      <label className="decision-backfill-toggle">
                        <input
                          type="checkbox"
                          checked={backfillAssociation === "associate"}
                          onChange={(event) => setBackfillAssociation(event.target.checked ? "associate" : "none")}
                        />
                        <span>{backfillAssociation === "associate" ? "保存并关联" : "只保存计划"}</span>
                      </label>
                    </>
                  ) : (
                    <small>这段没有找到尚未关联的过去交易，本次只保存计划。</small>
                  )}
                </div>
              )}
              {activeDecisionSubmission && (
                <DecisionLinkedTradeSummary
                  positions={linkedDecisionPositions}
                  tradingMode={tradingMode}
                  marginInstrument={marginInstrument}
                  dateLabel={trainingDateLabel}
                  priceLabel={trainingPriceLabel}
                  onEvidence={openReviewEvidence}
                  onUnlink={canLinkDecisionTrade ? id => changeDecisionTradeLink(id, false) : undefined}
                  action={canLinkDecisionTrade && <DecisionTradePicker picking={pickingDecisionTrade} hasTrades={!!tradeMarkers.length}
                    disabled={!tradeLinkScope || !tradeMarkers.length}
                    onClick={pickingDecisionTrade ? () => setTradeLinkTarget("") : beginDecisionTradeSelection} />}
                />
              )}
              </>}
            />
          </div>
        )}

        {view === "replay" && liveMode && liveNavigatorResults.length ? (
          <div
            className="live-scan-navigator"
            role="region"
            aria-label="实时筛选结果导航"
            ref={liveBarRef}
          >
            <button type="button" aria-label="上一个筛选结果" title="上一个" onPointerDown={(event) => event.stopPropagation()} onClick={() => moveLiveScanResult(-1)}><ChevronLeft size={16} /></button>
            <div className="live-scan-navigator-label">
              <span>{liveEntryFromCoverage ? "看盘" : liveNavigatorSource === "portfolio" ? "实时模拟" : liveNavigatorSource === "list" ? "自选看盘" : liveNavigatorSource === "watch" ? "实时观望" : "实时筛选"}</span>
              <strong>{liveContext?.symbol ?? "--"}</strong>
              <small>{liveNavigatorDisplayIndex + 1} / {liveNavigatorResults.length}</small>
            </div>
            <button type="button" aria-label="下一个筛选结果" title="下一个" onPointerDown={(event) => event.stopPropagation()} onClick={() => moveLiveScanResult(1)}><ChevronRight size={16} /></button>
            <button
              type="button"
              className={`live-scan-navigator-watch${liveWatchExists ? " active" : ""}`}
              aria-label={liveWatchExists ? "移除自选" : "加入自选"}
              title={liveWatchExists ? "移除自选" : "加入自选"}
              disabled={!liveContext || !currentBar}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={toggleLiveWatchFromNavigator}
            ><Star size={14} fill="currentColor" /></button>
            <button
              type="button"
              className="live-scan-navigator-exit"
              aria-label={liveEntryFromCoverage ? "退出看盘" : "退出实时模拟"}
              title={liveEntryFromCoverage ? "退出看盘" : "退出实时模拟"}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                liveRequestRef.current = null;
                liveRequestTimeframeRef.current = null;
                setLiveMode(false);
                setLiveContext(null);
                setLiveEntryFromCoverage(false);
                startFreshTraining(instrumentId, timeframe);
              }}
            ><X size={14} /></button>
          </div>
        ) : null}

        {view === "replay" && !liveMode && trainingNavigatorActive && trainingNavigatorSessions.length > 1 ? (
          <div
            className="live-scan-navigator training-session-navigator"
            role="region"
            aria-label="训练记录导航"
            ref={historyBarRef}
          >
            <button type="button" aria-label="上一场训练" title="上一场训练" onPointerDown={(event) => event.stopPropagation()} onClick={() => moveTrainingSession(-1)}><ChevronLeft size={16} /></button>
            <div className="live-scan-navigator-label">
              <span>训练切换</span>
              <strong>{trainingNavigatorSessions[trainingNavigatorIndex]?.instrumentId ?? "--"} · {timeframeLabel(trainingNavigatorSessions[trainingNavigatorIndex]?.timeframe ?? "--")}</strong>
              <small>{trainingNavigatorIndex + 1} / {trainingNavigatorSessions.length}</small>
              {reviewDetailStatus?.error && <small role="alert">读取失败，请再次切换</small>}
            </div>
            <button type="button" aria-label="下一场训练" title="下一场训练" onPointerDown={(event) => event.stopPropagation()} onClick={() => moveTrainingSession(1)}><ChevronRight size={16} /></button>
            <button
              type="button"
              className="live-scan-navigator-exit"
              aria-label="关闭训练导航"
              title="关闭训练导航"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={() => {
                reviewDetailLoadRef.current?.abort();
                setReviewDetailStatus(null);
                setTrainingNavigatorActive(false);
              }}
            ><X size={14} /></button>
          </div>
        ) : null}

        {view === "performance" && (
          <section className={`content-page performance-page${performanceSection === "live" ? " live-performance-page" : ""}`}>
            <div className="page-heading">
              <div>
                <span>{performanceHeading.label}</span>
                <h1><span className="live-performance-hint" tabIndex={0} data-help={performanceHeading.help} aria-label={`${performanceHeading.title}：${performanceHeading.help}`}>{performanceHeading.title}</span></h1>
              </div>
            </div>

            <div className="performance-page-toolbar">
              <div className="performance-view-tabs" role="tablist" aria-label="表现视图">
                <button type="button" role="tab" aria-selected={performanceSection === "training"} className={performanceSection === "training" ? "active" : ""} onClick={() => setPerformanceSection("training")}>训练表现</button>
                <button type="button" role="tab" aria-selected={performanceSection === "sop"} className={performanceSection === "sop" ? "active" : ""} onClick={() => setPerformanceSection("sop")}>个人 SOP</button>
                <button type="button" role="tab" aria-selected={performanceSection === "live"} className={performanceSection === "live" ? "active" : ""} onClick={() => setPerformanceSection("live")}>实时表现 <span>{liveStateReady ? filteredLivePerformanceRows.length : "—"}</span></button>
                <button type="button" role="tab" aria-selected={performanceSection === "watch"} className={performanceSection === "watch" ? "active" : ""} onClick={() => setPerformanceSection("watch")}>实时观望 <span>{liveStateReady ? liveWatchlist.length : "—"}</span></button>
              </div>
              {performanceSection === "sop" && <button type="button" className="ghost-button performance-discipline-button" onClick={() => openSettingsPanel("discipline")}><Settings2 size={14} aria-hidden="true" />交易纪律设置</button>}
              {showTrainingPerformance && reviewHistoryStatus === "error" && <button type="button" className="ghost-button" onClick={() => void loadReviewHistory()}>重试读取训练记录</button>}
            </div>

            {performanceSection === "sop" ? (
              <section className="performance-sop-panel">
                {reviewHistoryStatus === "ready" && <PersonalSopRecommendations
                  recommendations={personalSopRecommendations}
                  scopeSummaries={personalSopScopeSummaries}
                  activeRule={appSettings.activePersonalSopRule}
                  formatResult={(value) => percent(value)}
                  onApply={applyPersonalSopRule}
                />}
                <section className="sop-logic-card">
                  <div><span className="section-label">RULE LOGIC</span><h2>它会管理什么</h2></div>
                  <div className="sop-logic-grid">
                    <div><strong>入场</strong><span>市场/周期（品种不限）、形态、市场状态、位置和理由。</span></div>
                    <div><strong>资料</strong><span>价格、日均成交量、成交额和市值；当前资料缺失时提示但不伪造通过。</span></div>
                    <div><strong>持仓</strong><span>使用真实揭示 K 线索引管理持仓范围；超限后提示，开启严格自动平仓才会排队。</span></div>
                  </div>
                </section>
              </section>
            ) : performanceSection === "live" ? (
              <section className="live-performance-panel live-compact-panel" aria-label="实时表现总览">
                <section className="performance-filter-card live-compact-filter-card" aria-label="筛选实时表现">
                  <div className="performance-section-head"><div><span className="section-label">FILTER</span><h2>筛选实时表现</h2></div></div>
                <div className="live-compact-toolbar">
                  <div className="performance-filters live-compact-scope">
                    <label className="live-compact-picker">账户
                      <select aria-label="账户范围" value={livePerformanceFilters.accountScope} disabled={!liveStateReady} onChange={event => {
                        const accountScope = event.target.value;
                        const account = liveAccounts.find(item => item.id === accountScope);
                        setLivePerformanceFilters(filters => ({ ...filters, accountScope, market: account?.market ?? "all", holdingStatus: "all" }));
                      }}>
                        <option value="current">当前账户</option>
                        {liveAccounts.map(account => <option key={account.id} value={account.id}>{performanceMarketLabel(account.market)} · {account.tradingMode === "capital" ? "资金账户" : "收益率模式"} · {account.currency} · {account.status === "archived" ? "已归档" : account.status === "paused" ? "已暂停" : account.status === "ending" ? "待结束" : "活动"} · {new Date(account.createdAt).toLocaleString("zh-CN")}</option>)}
                        <option value="unlinked">未关联历史 · 只读</option>
                        <option value="all">全部记录</option>
                      </select>
                    </label>
                    <label className="live-compact-picker live-market-picker">市场
                      <select aria-label="实时表现市场" value={livePerformanceFilters.market} disabled={!liveStateReady || liveAccounts.some(account => account.id === livePerformanceFilters.accountScope)} onChange={event => setLivePerformanceFilters(filters => ({ ...filters, market: event.target.value as LivePerformanceFilters["market"] }))}>
                        <option value="all">全部市场</option><option value="CN">A 股</option><option value="US">美股</option><option value="FX">外汇</option><option value="GOLD">黄金</option>
                      </select>
                    </label>
                  </div>
                  <div className="live-compact-refresh">
                    <button type="button" className="ghost-button" disabled={!liveStateReady || liveAccountCommandRunning || livePriceRefreshRunning || (!livePortfolios.length && !liveWatchlist.length)} onClick={() => void refreshLivePortfolioPrices()}>
                      <RotateCcw size={14} />{livePriceRefreshRunning ? "更新中…" : "更新行情"}
                    </button>
                  </div>
                </div>
                {liveAccountCommandNotice && <div className={liveAccountCommandNotice.error ? "rule-notice live-compact-notice" : "live-compact-notice"} role={liveAccountCommandNotice.error ? "alert" : "status"}>
                  {liveAccountCommandNotice.message}
                  {liveAccountCommandNotice.error && <button type="button" className="ghost-button" disabled={liveAccountCommandRunning || livePriceRefreshRunning} onClick={() => {
                    setLiveAccountCommandNotice(null);
                    liveStateHydratedRef.current = false;
                    setLiveStateReady(false);
                    setLiveStateLoadNonce(nonce => nonce + 1);
                  }}>重新读取账户</button>}
                </div>}
                {!liveStateReady ? (
                  <div className="empty-state live-state-status" role="status">
                    {liveStateLoadError ? "实时模拟数据暂时无法读取，正在重试。" : "正在读取实时模拟数据…"}
                    {liveStateLoadError && <button type="button" className="ghost-button" onClick={() => {
                      setLiveStateLoadError(false);
                      setLiveStateLoadNonce(nonce => nonce + 1);
                    }}>重新读取</button>}
                  </div>
                ) : <>
                  <div className="live-compact-accounts">
                    {livePerformanceAccounts.map(account => {
                      const hasActivity = livePortfolios.some(portfolio => portfolio.accountId === account.id && (portfolio.pendingOrders.length > 0 || portfolio.positions.some(position => position.status === "open")));
                      const busy = liveAccountCommandRunning || livePriceRefreshRunning;
                      const marketLabel = performanceMarketLabel(account.market);
                      const marginAccount = account.market === "FX" || account.market === "GOLD";
                      const modeLabel = account.tradingMode === "capital" ? "资金账户" : "收益率模式";
                      const formatBalance = (value: number) => value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                      return <article className="live-account-band" data-mode={account.tradingMode} key={account.id} aria-label={`${marketLabel}${modeLabel}`}>
                        <div className="live-account-summary">
                          <div className="live-account-identity">
                            <div className="live-account-band-head"><strong>{marketLabel}实时模拟账户</strong><span className="live-account-status" data-state={account.status}>{account.status === "active" ? "活动" : account.status === "paused" ? "已暂停" : account.status === "ending" ? "待结束" : "已归档 · 只读"}</span></div>
                            <div className="live-account-tags"><span>{account.currency}</span><span>{modeLabel}</span></div>
                          </div>
                        <dl className="live-account-funds">
                          {account.tradingMode === "capital" ? <>
                            <div className="live-account-equity"><dt className="live-performance-hint" tabIndex={0} data-help={marginAccount ? "余额与全部关联持仓的浮动盈亏合计" : "现金与全部关联持仓的最新市值合计，不随下方交易筛选改变"} aria-label={marginAccount ? "总权益：余额与全部关联持仓的浮动盈亏合计" : "总权益：现金与全部关联持仓的最新市值合计，不随下方交易筛选改变"}>总权益 · {account.currency}</dt><dd>{formatBalance(sharedLiveAccountEquity(account, livePortfolios))}</dd></div>
                            <div><dt>初始资金</dt><dd>{formatBalance(account.initialCapital)}</dd></div>
                            <div><dt className="live-performance-hint" tabIndex={0} data-help={`当前现金 ${formatBalance(account.cashBalance)}；可用现金已扣除订单预留和占用资金`} aria-label={`可用现金：当前现金 ${formatBalance(account.cashBalance)}，可用现金已扣除订单预留和占用资金`}>{marginAccount ? "可用保证金" : "可用现金"}</dt><dd>{formatBalance(account.availableCash)}</dd></div>
                            <div><dt className="live-performance-hint" tabIndex={0} data-help={marginAccount ? "待成交买入和卖出订单预留的保证金及费用" : "待成交买入订单预留的资金"} aria-label={marginAccount ? "订单预留：双向委托预留的保证金及费用" : "订单预留：待成交买入订单预留的资金"}>订单预留</dt><dd>{formatBalance(marginAccount ? account.reservedMargin : account.reservedCash)}</dd></div>
                          </> : <div><dt className="live-performance-hint" tabIndex={0} data-help="按风险比例计算仓位的基准，不是资金账户余额" aria-label="风险计算基准：按风险比例计算仓位的基准，不是资金账户余额">风险计算基准</dt><dd>{formatBalance(account.riskCapital)}</dd></div>}
                        </dl>
                          <div className="live-account-band-tools">
                            <details className="live-account-menu" onKeyDown={event => { if (event.key === "Escape") event.currentTarget.open = false; }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
                              <summary aria-label={`${marketLabel}${account.status === "archived" ? "账户信息" : "账户管理"}`}><Ellipsis size={18} /></summary>
                              <div className="live-account-menu-content">
                                {account.status !== "archived" && <>
                                {account.status === "active" && <button type="button" className="ghost-button live-account-danger" disabled={busy} onClick={() => runLiveAccountCommand(account, "pause-account")}>暂停交易</button>}
                                {(account.status === "paused" || account.status === "ending") && <button type="button" className="ghost-button" disabled={busy} onClick={() => runLiveAccountCommand(account, "resume-account")}>恢复交易</button>}
                                {account.executionSwitchState !== "current" && <button type="button" className="ghost-button" disabled={busy} onClick={() => runLiveAccountCommand(account, "switch-account")}>切换执行版本</button>}
                                <button type="button" className="ghost-button live-account-danger" disabled={busy} onClick={() => {
                                  if (window.confirm(hasActivity ? `结束${marketLabel}账户？账户将进入待结束状态，持仓和挂单保留；处理完成后可归档。` : `结束${marketLabel}账户？账户将归档，历史交易保留为只读记录。`)) runLiveAccountCommand(account, "end-account");
                                }}>结束账户</button>
                                <button type="button" className="ghost-button live-account-danger" disabled={busy || hasActivity} onClick={() => {
                                  if (window.confirm(`重置并新建${marketLabel}账户？当前账户将保留为只读历史，新账户使用最新默认设置。`)) runLiveAccountCommand(account, "reset-account");
                                }}>按最新设置重置并新建</button>
                                {hasActivity && <p className="live-account-menu-note">有持仓或挂单，请先处理后再重置</p>}
                                {!hasActivity && <p className="live-account-menu-note">重置后，当前账户保留为只读历史</p>}
                                </>}
                                <time dateTime={account.updatedAt} title={new Date(account.updatedAt).toLocaleString("zh-CN")}>账户更新：{new Date(account.updatedAt).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" })}</time>
                              </div>
                            </details>
                          </div>
                        </div>
                        {account.executionSwitchState !== "current" && <p className="live-account-mode-notice">{account.executionSwitchState === "legacy" ? "当前执行版本待更新，可在账户管理中切换" : `执行切换待处理 · 待成交委托 ${account.legacyPendingOrderCount} 笔`}</p>}
                        {account.needsUserAction && <p className="live-account-action-needed" role="alert">请在账户管理中恢复交易，并处理持仓或挂单</p>}
                      </article>;
                    })}
                    {livePerformanceFilters.accountScope === "unlinked" && <div className="live-compact-history-status">未关联历史 · 只读</div>}
                  </div>
                </>}
                  <footer className="live-account-card-footer">
                    {liveStateReady && <div className={livePriceRefreshError ? "rule-notice live-compact-notice" : "live-compact-notice"} role={livePriceRefreshError ? "alert" : "status"}>
                      <span className="live-account-price-status">
                        {!livePriceRefreshRunning && !livePriceRefreshError && livePriceRefreshedAt > 0 && <time dateTime={new Date(livePriceRefreshedAt).toISOString()}>行情 {new Date(livePriceRefreshedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} · </time>}
                        {livePriceRefreshStatus || "行情尚未更新"}
                      </span>
                      {livePriceRefreshError && <button type="button" className="ghost-button" disabled={liveAccountCommandRunning || livePriceRefreshRunning} onClick={() => void refreshLivePortfolioPrices()}>重试更新</button>}
                    </div>}
                    {liveStateReady && livePerformanceAccounts.map(account => {
                      const defaults = liveAccountRuntimeDefaultsForMarket(appSettings, account.market);
                      return defaults.tradingMode !== account.tradingMode && account.status !== "archived" ? <span className="live-account-default-notice" key={account.id}>新{livePerformanceAccounts.length > 1 ? performanceMarketLabel(account.market) : ""}账户默认：{defaults.tradingMode === "capital" ? "资金账户" : "收益率模式"}</span> : null;
                    })}
                  </footer>
                </section>
                {liveStateReady && <>
                  <div className="performance-overview live-compact-overview">
                    <div className="performance-hero"><span className="live-performance-hint" tabIndex={0} data-help={livePerformanceCapitalMode ? "当前筛选交易的已实现与浮动盈亏合计；不同账户及币种分别查看" : "当前筛选标的的收益率相加，不代表资金账户的回报率"} aria-label={livePerformanceCapitalMode ? "总盈亏：当前筛选交易的已实现与浮动盈亏合计" : "标的收益率合计：各标的收益率相加，不代表资金账户回报率"}>{livePerformanceCapitalMode ? `总盈亏${livePerformanceCurrency ? ` · ${livePerformanceCurrency}` : ""}` : "标的收益率合计"}</span><strong className={livePerformanceCapitalMode ? livePerformanceSummary.accountTotal === null ? "" : livePerformanceSummary.accountTotal >= 0 ? "up" : "down" : livePerformanceSummary.total >= 0 ? "up" : "down"}>{livePerformanceCapitalMode ? livePerformanceSummary.accountTotal === null ? "分别查看" : money(livePerformanceSummary.accountTotal) : percent(livePerformanceSummary.total)}</strong></div>
                    <div className="performance-metric"><span className="live-performance-hint" tabIndex={0} data-help="已平仓净收益；资金账户包含已入账的现金分红" aria-label="已实现：已平仓净收益，资金账户包含已入账的现金分红">已实现{livePerformanceCapitalMode && livePerformanceCurrency ? ` · ${livePerformanceCurrency}` : ""}</span><strong className={livePerformanceSummary.realized >= 0 ? "up" : "down"}>{livePerformanceCapitalMode && livePerformanceSummary.accountTotal === null ? "—" : livePerformanceCapitalMode ? money(livePerformanceSummary.realized) : percent(livePerformanceSummary.realized)}</strong></div>
                    <div className="performance-metric"><span className="live-performance-hint" tabIndex={0} data-help="按最新价计算持仓净盈亏，扣除开仓费用" aria-label="浮动盈亏：按最新价计算持仓净盈亏，扣除开仓费用">浮动盈亏{livePerformanceCapitalMode && livePerformanceCurrency ? ` · ${livePerformanceCurrency}` : ""}</span><strong className={livePerformanceSummary.floating >= 0 ? "up" : "down"}>{livePerformanceCapitalMode && livePerformanceSummary.accountTotal === null ? "—" : livePerformanceCapitalMode ? money(livePerformanceSummary.floating) : percent(livePerformanceSummary.floating)}</strong></div>
                    <div className="performance-metric"><span className="live-performance-hint" tabIndex={0} data-help={`仅统计已平仓交易，持平不计入胜负；${livePerformanceSummary.winning} 胜 / ${livePerformanceSummary.losing} 负 / ${livePerformanceSummary.flats} 平`} aria-label={`成交胜率：仅统计已平仓交易，持平不计入胜负；${livePerformanceSummary.winning} 胜，${livePerformanceSummary.losing} 负，${livePerformanceSummary.flats} 平`}>成交胜率</span><strong>{livePerformanceSummary.winning + livePerformanceSummary.losing ? `${livePerformanceSummary.winRate}%` : "—"}</strong></div>
                  </div>
                  {livePerformanceCapitalMode && livePerformanceSummary.accountTotal === null && <p className="live-account-mode-notice">不同账户或计价模式请分别查看，列表保留各标的原计价单位</p>}
                  <section className="live-compact-trades" aria-label="实时模拟交易">
                    <div className="performance-section-head live-compact-trades-head"><div><span className="section-label">WATCHLIST</span><h2>交易标的 <span>{filteredLivePerformanceRows.length}</span></h2></div><button type="button" className="ghost-button live-compact-review" disabled={!filteredLivePerformanceRows.length} onClick={reviewLivePortfolios}><BookOpenCheck size={14} />审阅标的</button></div>
                    <div className="live-compact-filterbar">
                      <div className="live-holding-filters" role="group" aria-label="持有状态筛选">
                        {(["all", "holding", "pending", "closed"] as const).map(status => {
                          const count = livePerformanceScopeRows.filter(row => status === "all" || (status === "holding" && row.open.length > 0) || (status === "pending" && row.pending.length > 0) || (status === "closed" && row.open.length === 0 && row.pending.length === 0 && row.closed.length > 0)).length;
                          return <button type="button" key={status} aria-pressed={livePerformanceFilters.holdingStatus === status} onClick={() => setLivePerformanceFilters(filters => ({ ...filters, holdingStatus: status }))}>{({ all: "全部", holding: "持仓", pending: "待成交", closed: "已平仓" })[status]} <span>{count}</span></button>;
                        })}
                      </div>
                      <div className="live-compact-filter-actions">
                        {(livePerformanceAdvancedCount > 0 || livePerformanceFilters.holdingStatus !== "all") && <button type="button" className="ghost-button" onClick={clearLivePerformanceFilters}>清除筛选</button>}
                        <button type="button" className="ghost-button" aria-expanded={livePerformanceAdvancedOpen} aria-controls="live-performance-advanced-filters" onClick={() => setLivePerformanceAdvancedOpen(open => !open)}><SlidersHorizontal size={14} />更多筛选{livePerformanceAdvancedCount > 0 && <span>{livePerformanceAdvancedCount}</span>}</button>
                      </div>
                    </div>
                    <div className="performance-filters live-compact-advanced" id="live-performance-advanced-filters" hidden={!livePerformanceAdvancedOpen}>
                      <label><span className="live-performance-hint" tabIndex={0} data-help="按开仓时间或待成交买入订单时间筛选；盈亏统计随筛选更新" aria-label="买入日期从：按开仓时间或待成交买入订单时间筛选，盈亏统计随筛选更新">买入日期从</span><input type="date" value={livePerformanceFilters.buyDateFrom} onChange={event => setLivePerformanceFilters(filters => ({ ...filters, buyDateFrom: event.target.value }))} /></label>
                      <label>买入日期至<input type="date" value={livePerformanceFilters.buyDateTo} onChange={event => setLivePerformanceFilters(filters => ({ ...filters, buyDateTo: event.target.value }))} /></label>
                      <label>盈亏<select value={livePerformanceFilters.outcome} onChange={event => setLivePerformanceFilters(filters => ({ ...filters, outcome: event.target.value as LivePerformanceFilters["outcome"] }))}><option value="all">全部盈亏</option><option value="profit">盈利</option><option value="loss">亏损</option><option value="flat">持平</option></select></label>
                    </div>
                    {filteredLivePerformanceRows.length ? <div className="live-compact-table-wrap" tabIndex={0} role="region" aria-label="交易标的表格，可横向滚动">
                      <table className="live-compact-table"><thead><tr><th scope="col">标的</th><th scope="col">状态</th><th scope="col" className="live-number">持仓数量</th><th scope="col" className="live-number">已实现</th><th scope="col" className="live-number">浮动盈亏</th><th scope="col" className="live-number">{livePerformanceCapitalMode ? "总盈亏" : "收益率"}</th><th scope="col"><span className="live-sr-only">操作</span></th></tr></thead>
                        <tbody>{filteredLivePerformanceRows.map(row => {
                          const capital = row.portfolio.tradingMode === "capital";
                          const account = liveAccounts.find(item => item.id === row.portfolio.accountId);
                          const readOnly = !account || account.status === "archived";
                          const currency = account?.currency ?? (row.portfolio.market === "CN" ? "CNY" : "USD");
                          const value = (amount: number) => capital ? `${money(amount)} ${currency}` : percent(amount);
                          const buyTimestamp = row.buyTimestamps.length ? Math.min(...row.buyTimestamps) : null;
                          return <tr key={row.portfolio.id}>
                            <th scope="row"><strong>{row.portfolio.symbol}</strong><small title={row.portfolio.name}>{row.portfolio.name}</small></th>
                            <td title={`${row.open.length} 个持仓 · ${row.pending.length} 笔待成交 · ${row.closed.length} 笔已平仓${buyTimestamp === null ? "" : ` · 买入 ${new Date(buyTimestamp).toLocaleDateString("zh-CN")}`}`}><span>{row.open.length ? row.pending.length ? "持仓 · 待成交" : "持仓" : row.pending.length ? "待成交" : row.closed.length ? "已平仓" : "暂无交易"}</span><small>{performanceMarketLabel(row.portfolio.market)}{readOnly ? " · 只读" : ""}</small></td>
                            <td className="live-number">{row.open.length ? row.open.reduce((sum, position) => sum + position.qty, 0).toLocaleString("zh-CN", { maximumFractionDigits: 6 }) : "—"}</td>
                            <td className={`live-number ${row.realized >= 0 ? "up" : "down"}`}>{value(row.realized)}</td><td className={`live-number ${row.floating >= 0 ? "up" : "down"}`}>{value(row.floating)}</td><td className={`live-number live-total ${row.total >= 0 ? "up" : "down"}`}>{value(row.total)}</td>
                            <td className="live-number"><button type="button" className="ghost-button" aria-label={`${readOnly ? "查看" : "打开"} ${row.portfolio.symbol} ${readOnly ? "历史记录" : "实时模拟"}`} onClick={() => openLivePortfolio(row.portfolio)}>{readOnly ? "查看" : "打开"}</button></td>
                          </tr>;
                        })}</tbody>
                      </table>
                    </div> : <div className="empty-state live-compact-empty">
                      <span>{livePerformanceAdvancedCount > 0 || livePerformanceFilters.holdingStatus !== "all" ? "当前条件下没有匹配的交易标的" : livePerformanceFilters.accountScope === "unlinked" ? "暂无未关联历史记录" : "所选账户暂无实时模拟交易"}</span>
                      {livePerformanceAdvancedCount > 0 || livePerformanceFilters.holdingStatus !== "all" ? <button type="button" className="ghost-button" onClick={clearLivePerformanceFilters}>清除筛选</button> : (livePerformanceAccounts.some(account => account.status === "active") || (livePerformanceFilters.accountScope === "current" && !livePerformanceAccounts.length)) && <button type="button" className="ghost-button" onClick={() => {
                        const market = livePerformanceAccounts.length === 1 ? livePerformanceAccounts[0].market : livePerformanceFilters.market;
                        if (market === "FX" || market === "GOLD") {
                          setWatchlistSource("watchlist"); setWatchlistCollapsed(false); setView("replay"); return;
                        }
                        if (market !== "all" && market !== liveScanMarket) {
                          setLiveScanMarket(market === "US" ? "US" : "CN");
                          setLiveScanData(null);
                        }
                        setLiveScanError("");
                        setWatchlistSource("scan");
                        setView("replay");
                        setShowLiveScan(true);
                      }}>实时筛选</button>}
                    </div>}
                  </section>
                </>}
              </section>
            ) : performanceSection === "watch" ? (
              <section className="live-performance-panel">
                {!liveStateReady ? (
                  <div className="empty-state live-state-status" role="status">
                    {liveStateLoadError ? "实时观望数据暂时无法读取，正在重试。" : "正在读取实时观望数据…"}
                    {liveStateLoadError && <button type="button" className="ghost-button" onClick={() => {
                      setLiveStateLoadError(false);
                      setLiveStateLoadNonce((nonce) => nonce + 1);
                    }}>重新读取</button>}
                  </div>
                ) : <>
                <div className="performance-overview live-performance-overview live-watch-performance-overview">
                  <div className="performance-hero"><span>观望收益率</span><strong className={liveWatchPerformanceSummary.total === null || liveWatchPerformanceSummary.total >= 0 ? "up" : "down"}>{liveWatchPerformanceSummary.total === null ? "--" : percent(liveWatchPerformanceSummary.total)}</strong><small>{liveWatchPerformanceSummary.instruments} 个品种，{liveWatchPerformanceSummary.winning} 个上涨，{liveWatchPerformanceSummary.losing} 个下跌，{liveWatchPerformanceSummary.flats} 个持平，{liveWatchPerformanceSummary.pending} 个待计算</small></div>
                  <div className="performance-metric"><span>观望品种</span><strong>{liveWatchPerformanceSummary.instruments}</strong><small>按加入观望当日开盘价记录</small></div>
                  <div className="performance-metric"><span>价格胜率</span><strong>{liveWatchPerformanceSummary.winRate === null ? "--" : `${liveWatchPerformanceSummary.winRate}%`}</strong><small>{liveWatchPerformanceSummary.winning} 上涨 / {liveWatchPerformanceSummary.losing} 下跌 / {liveWatchPerformanceSummary.flats} 持平</small></div>
                  <div className="performance-metric"><span>浮动收益率</span><strong className={liveWatchPerformanceSummary.floating === null || liveWatchPerformanceSummary.floating >= 0 ? "up" : "down"}>{liveWatchPerformanceSummary.floating === null ? "--" : percent(liveWatchPerformanceSummary.floating)}</strong><small>按观望当日开盘价计算，等权平均</small></div>
                  <div className="performance-metric"><span>总收益率</span><strong className={liveWatchPerformanceSummary.totalReturn === null || liveWatchPerformanceSummary.totalReturn >= 0 ? "up" : "down"}>{liveWatchPerformanceSummary.totalReturn === null ? "--" : percent(liveWatchPerformanceSummary.totalReturn)}</strong><small>当前总价 ÷ 观望日开盘总价 − 1</small></div>
                  <div className="performance-metric"><span>已实现收益</span><strong>--</strong><small>观望不产生买卖成交</small></div>
                  <div className="performance-metric"><span>数据同步</span><strong>{liveWatchPerformanceSummary.instruments ? "已同步" : "--"}</strong><small>{liveWatchPerformanceSummary.priced}/{liveWatchPerformanceSummary.instruments} 个已完成观望收益计算</small></div>
                </div>
                <div className="performance-sessions live-performance-sessions">
                  <div className="performance-section-head"><div><span className="section-label">WATCHLIST</span><h2>观望列表</h2></div><button type="button" className="ghost-button" disabled={livePriceRefreshRunning || !liveWatchlist.length} onClick={() => void refreshLivePortfolioPrices()}><RotateCcw size={13} />同步最新价</button></div>
                  {liveWatchlist.length ? (
                    <div className="live-performance-list">
                      {liveWatchPerformanceRows.map((row) => {
                        const { watch, observationTimestamp, observationPrice, pending, change, returnPct } = row;
                        const result = liveWatchResult(watch);
                        const index = liveWatchlist.findIndex((item) => item.instrumentId === watch.instrumentId);
                        return (
                          <div className="live-performance-row live-watch-row" key={watch.id}>
                            <span className="live-performance-instrument"><strong>{watch.symbol}</strong><small>{watch.name}</small></span>
                            <span><strong>{performanceMarketLabel(watch.market)}</strong><small>{new Date(watch.latestTimestamp).toLocaleDateString("zh-CN")}</small></span>
                            <span><strong>{watch.latestClose.toFixed(4)}</strong><small>最新价 · 观望日开盘基准 {observationPrice.toFixed(4)} · {new Date(observationTimestamp).toLocaleDateString("zh-CN")}</small></span>
                            <span className="live-performance-result"><strong className={returnPct === null || returnPct >= 0 ? "up" : "down"}>{pending ? "待计算" : returnPct === null ? "--" : percent(returnPct)}</strong><small>{pending ? "观望日行情尚未产生后续价格" : change === null ? "观望基准价不可用" : `开盘基准 ${observationPrice.toFixed(4)} · 价格变动 ${priceDelta(change)} · ${watch.presetNames.length ? watch.presetNames.join(" · ") : "未设置形态"}`}</small></span>
                            <span className="live-watch-row-actions"><button
                              type="button"
                              className="ghost-button"
                              onClick={() => {
                                openLiveScanResult(result, index >= 0 ? index : undefined, "watch");
                              }}
                            ><BarChart3 size={14} />打开</button><button type="button" className="row-action danger" onClick={() => removeLiveWatch(watch.instrumentId)}>移除</button></span>
                          </div>
                        );
                      })}
                    </div>
                  ) : <div className="empty-state">还没有实时观望记录。在实时浏览中点击“观望”即可加入。</div>}
                </div>
                </>}
              </section>
            ) : (
              <>
            <article className="performance-filter-card">
              <div className="performance-section-head">
                <div>
                  <span className="section-label">TRAINING SET</span>
                  <h2>筛选训练集</h2>
                </div>
                <button className="ghost-button" onClick={() => {
                  setPerformanceFilters(defaultPerformanceFilters);
                  setSelectedPerformanceSessionId("");
                }}>清除筛选</button>
              </div>
              <div className="performance-filters">
                <label>品种
                  <select value={performanceFilters.instrumentId} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, instrumentId: event.target.value }))}>
                    <option value="all">全部品种</option>
                    {[...new Set(trainingHistoryRows.map(({ session }) => session.instrumentId))].map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label>市场
                  <select value={performanceFilters.market} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, market: event.target.value }))}>
                    <option value="all">全部市场</option>
                    {performanceMarketOptions.map((value) => <option key={value} value={value}>{performanceMarketLabel(value)}</option>)}
                  </select>
                </label>
                <label>周期
                  <select value={performanceFilters.timeframe} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, timeframe: event.target.value }))}>
                    <option value="all">全部周期</option>
                    {TIMEFRAME_IDS.map((value) => <option key={value} value={value}>{timeframeLabel(value)}</option>)}
                  </select>
                </label>
                <label>计价模式
                  <select
                    value={performanceFilters.accountingMode}
                    onChange={(event) => setPerformanceFilters((filters) => ({
                      ...filters,
                      accountingMode: event.target.value as PerformanceFilters["accountingMode"],
                    }))}
                  >
                    <option value="all">全部（按收益率汇总）</option>
                    <option value="return">收益率模式</option>
                    <option value="capital">资金账户</option>
                  </select>
                </label>
                <label>训练模式
                  <select value={performanceFilters.modeLabel} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, modeLabel: event.target.value }))}>
                    <option value="all">全部模式</option>
                    {performanceModeOptions.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </label>
                <label>形态筛选
                  <select value={performanceFilters.patternPresetId} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, patternPresetId: event.target.value }))}>
                    <option value="all">全部训练</option>
                    <option value="none">未使用形态筛选</option>
                    {performancePatternOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </label>
                <label>状态
                  <select value={performanceFilters.status} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, status: event.target.value as PerformanceFilters["status"] }))}>
                    <option value="all">全部状态</option>
                    <option value="completed">已完成</option>
                    <option value="active">可继续</option>
                  </select>
                </label>
                <label>盈亏
                  <select value={performanceFilters.outcome} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, outcome: event.target.value as PerformanceFilters["outcome"] }))}>
                    <option value="all">全部盈亏</option>
                    <option value="profit">盈利</option>
                    <option value="loss">亏损</option>
                    <option value="flat">持平</option>
                  </select>
                </label>
                <label>保存日期从
                  <input type="date" value={performanceFilters.dateFrom} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, dateFrom: event.target.value }))} />
                </label>
                <label>到
                  <input type="date" value={performanceFilters.dateTo} onChange={(event) => setPerformanceFilters((filters) => ({ ...filters, dateTo: event.target.value }))} />
                </label>
              </div>
            </article>

            {reviewHistoryStatus === "ready" && <>
            <div className="filtered-performance-head">
              <div>
                <span className="section-label">当前训练集</span>
                <h2>{filteredPerformance.sessions} 场训练的表现</h2>
              </div>
              <small>默认展示全部已保存训练；点击上方主卡可在累计收益率与累计总盈亏之间切换。</small>
            </div>
            <div className="performance-overview">
              <button
                type="button"
                className="performance-hero performance-hero-toggle"
                aria-pressed={performanceHeroUsesAmount}
                aria-label={`切换训练集主指标，当前显示${performanceHeroUsesAmount ? "累计总盈亏" : "训练收益率合计"}`}
                title="点击切换累计总盈亏与训练收益率合计"
                onClick={() => setPerformanceHeroDisplayMode((mode) => mode === "amount" ? "return" : "amount")}
              >
                <span>{performanceHeroUsesAmount ? "累计总盈亏" : "训练收益率合计"}</span>
                <strong className={performanceHeroValue >= 0 ? "up" : "down"}>{performanceHeroUsesAmount ? money(performanceHeroValue) : percent(performanceHeroValue)}</strong>
                <small>{performanceHeroUsesAmount
                  ? `训练收益率合计 ${percent(filteredPerformanceTotals.totalReturnPct)} · 已实现 ${money(filteredPerformanceTotals.realizedPnl)} · 浮动 ${money(filteredPerformanceTotals.floatingPnl)} · 点击切换收益率`
                  : `累计总盈亏 ${money(filteredPerformanceTotals.totalPnl)} · 已实现收益率合计 ${percent(filteredPerformanceTotals.realizedReturnPct)} · 浮动收益率合计 ${percent(filteredPerformanceTotals.floatingReturnPct)} · 点击切换金额`}</small>
              </button>
              <div className="performance-metric">
                <span>训练场次</span>
                <strong>{filteredPerformance.sessions}</strong>
                <small>{filteredPerformance.completedSessions} 场完成 · 完成率 {filteredPerformance.completionRate}%</small>
              </div>
              <div className="performance-metric">
                <span>按交易胜率</span>
                <strong>{filteredPerformance.winRate}%</strong>
                <small>{filteredPerformance.closedTrades} 笔：{filteredPerformance.winningTrades} 胜 / {filteredPerformance.losingTrades} 负 / {filteredPerformance.flatTrades} 平 · 平局不计入胜率</small>
              </div>
              <div className="performance-metric">
                <span>按训练胜率</span>
                <strong>{filteredPerformance.sessionWinRate}%</strong>
                <small>{filteredPerformance.winningSessions} 胜 / {filteredPerformance.losingSessions} 负 / {filteredPerformance.flatSessions} 平 · 平局不计入胜率</small>
              </div>
              <div className="performance-metric">
                <span>{performanceUsesCapital ? "平均每场盈亏" : "平均每场收益率"}</span>
                <strong className={filteredPerformance.averagePnl >= 0 ? "up" : "down"}>{formatPerformanceValue(filteredPerformance.averagePnl)}</strong>
                <small>最大回撤 {formatPerformanceValue(-filteredPerformance.maxDrawdown)}</small>
              </div>
              <div className="performance-metric">
                <span>Profit Factor</span>
                <strong>{profitFactorLabel(filteredPerformance.profitFactor)}</strong>
                <small>计划完整度 {filteredPerformance.averagePlanScore}% · {filteredPerformance.planCount} 份计划</small>
              </div>
            </div>

            <section className="performance-analysis">
              <div className="performance-section-head">
                <div><span className="section-label">习惯优势分析</span><h2>什么组合最适合你</h2></div>
                <small>按每笔已平仓交易的平均{performanceUsesCapital ? "盈亏" : "收益率"}排序；至少 2 笔才标为当前最优。严格事前计划优先，训练开始后补写的计划会单独标明。</small>
              </div>
              <div className="performance-analysis-grid">
                <PerformanceInsightCard title="最优持仓时长" description="按持有的约略 K 线根数分组" items={performanceHabitAnalysis.holdingPeriods} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优市场状态" description="来自事前决策卡的市场状态" items={performanceHabitAnalysis.marketStates} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优当前位置" description="来自事前决策卡的入场位置" items={performanceHabitAnalysis.locations} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优交易理由" description="每个理由标签独立统计" items={performanceHabitAnalysis.reasons} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优计划习惯" description="完整度及止损、目标、说明填写习惯" items={performanceHabitAnalysis.planTraits} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优交易形态" description="使用实际命中的训练形态" items={performanceHabitAnalysis.patterns} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优价格区间" description="按每笔交易的实际开仓价格分组，并区分 A 股与美股币种" items={performanceHabitAnalysis.priceRanges} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优平均成交量区间" description="按开仓前 20 个交易日的日均成交股数分组" items={performanceHabitAnalysis.volumeRanges} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard title="最优平均成交额区间" description="按开仓前 20 个交易日的日均成交额分组" items={performanceHabitAnalysis.turnoverRanges} formatResult={formatPerformanceValue} />
                <PerformanceInsightCard
                  title="最优市值区间"
                  description="按开仓时可获得的证券市值资料分组"
                  items={performanceHabitAnalysis.marketCapRanges}
                  formatResult={formatPerformanceValue}
                  emptyText="当前 K 线和证券目录没有提供流通股本或市值，接入基础资料后会自动参与统计。"
                />
                <PerformanceInsightCard title="最优习惯组合" description={`形态 + 市场状态 + 位置 + 理由；已归因 ${performanceHabitAnalysis.attributedTrades} 笔（严格事前 ${performanceHabitAnalysis.pretradeAttributedTrades}，补写兼容 ${performanceHabitAnalysis.backfilledAttributedTrades}）`} items={performanceHabitAnalysis.combinations} formatResult={formatPerformanceValue} wide />
              </div>
            </section>

            <div className="performance-distribution">
              <div className="performance-section-head">
                <div><span className="section-label">交易结果</span><h2>胜负分布</h2></div>
                <small>{filteredPerformance.closedTrades ? "已汇总所选训练内的每一笔已平仓交易；未平仓浮盈亏不计入交易胜率" : "筛选范围内还没有已平仓交易"}</small>
              </div>
              <div className="distribution-track" aria-label="已平仓交易胜负分布">
                <span className="wins" style={{ width: `${filteredPerformance.closedTrades ? filteredPerformance.winningTrades / filteredPerformance.closedTrades * 100 : 0}%` }} />
                <span className="flats" style={{ width: `${filteredPerformance.closedTrades ? filteredPerformance.flatTrades / filteredPerformance.closedTrades * 100 : 0}%` }} />
                <span className="losses" style={{ width: `${filteredPerformance.closedTrades ? filteredPerformance.losingTrades / filteredPerformance.closedTrades * 100 : 0}%` }} />
              </div>
              <div className="distribution-legend">
                <span><i className="wins" />盈利 {filteredPerformance.winningTrades}</span>
                <span><i className="flats" />持平 {filteredPerformance.flatTrades}</span>
                <span><i className="losses" />亏损 {filteredPerformance.losingTrades}</span>
              </div>
            </div>

            </>}
            <article className="performance-sessions">
              <div className="performance-section-head">
                <div><span className="section-label">训练明细</span><h2>选择具体训练</h2></div>
                <small>训练结果统一按上方主卡显示{performanceHeroUsesAmount ? "资金" : "收益率"}；选中一场后，可以查看完整复盘或继续训练。</small>
              </div>
              {visiblePerformanceRows.length ? (
                <div className="performance-session-list">
                  <div className="performance-session-header">
                    <span>训练</span><span>模式 / 区间</span><span>状态</span><span>结果（{performanceHeroUsesAmount ? "资金" : "收益率"}）</span><span>创建时间</span><span>操作</span>
                  </div>
                  {visiblePerformanceRows.map(({ session, summary }) => (
                    <div
                      className={`performance-session-row ${selectedPerformanceSessionId === session.id ? "selected" : ""}`}
                      key={session.id}
                      role="button"
                      tabIndex={0}
                      aria-label={`选择训练 ${session.instrumentId} ${timeframeLabel(session.timeframe)}`}
                      onClick={() => setSelectedPerformanceSessionId(session.id)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          setSelectedPerformanceSessionId(session.id);
                        }
                      }}
                    >
                      <span><strong>{session.instrumentId}</strong><small>{timeframeLabel(session.timeframe)}</small></span>
                      <span><strong>{summary?.modeLabel ?? "—"}</strong>{summary && <small>{summary.rangeLabel}{summary.task?.patternFilter ? ` · 形态：${summary.task.patternFilter.presetNames.join("、") || summary.task.patternFilter.presetIds.join("、")}` : ""}</small>}</span>
                      <span className={summary?.task?.status === "completed" ? "session-status completed" : "session-status"}>{summary ? (summary.task?.status === "completed" ? "已完成" : "可继续") : "—"}</span>
                      {summary ? <span className="performance-session-result">
                        <strong className={(performanceHeroUsesAmount ? summary.pnl.total : summary.returnPct) >= 0 ? "up" : "down"}>{performanceHeroUsesAmount ? money(summary.pnl.total) : percent(summary.returnPct)}</strong>
                        <small>{summary.closedTradePnls.length} 笔已平仓 · {summary.winningTrades}胜/{summary.losingTrades}负/{summary.flatTrades}平</small>
                      </span> : <span className="performance-session-result">—</span>}
                      <time>{formatReviewSessionTimestamp(reviewSessionTimestamp(session, "createdAt"))}</time>
                      <span className="performance-row-actions">
                        <button
                          className="review-session"
                          disabled={reviewDetailStatus?.id === session.id && !reviewDetailStatus.error}
                          onClick={(event) => {
                            event.stopPropagation();
                            void openReviewHistoryRecord(session, "review");
                          }}
                        ><BookOpenCheck size={14} />查看复盘</button>
                        <button
                          className="resume-session"
                          disabled={reviewDetailStatus?.id === session.id && !reviewDetailStatus.error}
                          onClick={(event) => {
                            event.stopPropagation();
                            void openReviewHistoryRecord(session, "resume", filteredPerformanceRows.map((item) => item.session));
                          }}
                        ><RotateCcw size={14} />{summary?.task?.status === "completed" ? "查看训练" : "继续训练"}</button>
                        {reviewDetailStatus?.id === session.id && reviewDetailStatus.error && <small role="alert">{reviewDetailStatus.error}</small>}
                      </span>
                    </div>
                  ))}
                  {performanceVisibleCount < filteredPerformanceRows.length && (
                    <button type="button" className="review-session-load-more" onClick={() => setPerformancePage({
                      scope: performancePageScope,
                      count: nextReviewSessionVisibleCount(performanceVisibleCount, filteredPerformanceRows.length),
                    })}>加载更多</button>
                  )}
                </div>
              ) : reviewHistoryStatus === "ready" ? (
                <div className="empty-state">没有符合当前筛选条件的训练，可以清除筛选后重新选择。</div>
              ) : null}

            </article>
              </>
            )}
          </section>
        )}

        {view === "database" && (
          <section className="content-page">
            <div className="page-heading"><div><span>DATA LIBRARY</span><h1>K 线数据库</h1><p>当前只管理历史 K 线及其覆盖、来源和质量。</p></div>
            </div>
            {importStatus && <div className="status-banner">{importStatus}</div>}
            <div className="data-market-tabs" role="tablist" aria-label="选择要管理的数据市场">
              {dataMarkets.map((market) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={dataMarket === market.id}
                  className={dataMarket === market.id ? "active" : ""}
                  key={market.id}
                  onClick={() => {
                    setDataMarket(market.id);
                    setCoveragePage(1);
                    setCoverageSearch("");
                    setCoverageQuery("");
                    setSelectedCoverageKeys([]);
                  }}
                >
                  <strong>{market.label}</strong><span>{market.description}</span>
                </button>
              ))}
            </div>
            <div className="database-summary">
              <div><strong>{dataMarketInstrumentCount.toLocaleString()}</strong><span>品种</span></div>
              <div><strong>{coverageForScope?.summary.barCount.toLocaleString() ?? "—"}</strong><span>K 线总数</span></div>
              <div><strong>{coverageForScope?.summary.timeframeCount ?? "—"}</strong><span>周期</span></div>
              <div><strong>0</strong><span>已知异常</span></div>
            </div>
            <DataSourceManager
              market={dataMarket}
              hasData={Boolean(coverageForScope?.summary.hasNonSampleData)}
              onOpenSettings={() => openSettingsPanel("data")}
              onDataChanged={async (changedMarket) => {
                if (changedMarket !== activeCoverageRef.current.market) return;
                await Promise.all([loadCoverage(), loadInstrumentCatalog()]);
                // Keep live-observation marks in sync when the database page
                // finishes an import, incremental update, or repair.
                void refreshLivePortfolioPrices();
              }}
            />
            <div className="coverage-toolbar">
              <form onSubmit={(event) => {
                event.preventDefault();
                setCoveragePage(1);
                setCoverageQuery(coverageSearch.trim());
              }}>
                <input
                  value={coverageSearch}
                  onChange={(event) => setCoverageSearch(event.target.value)}
                  placeholder="搜索代码、名称或来源"
                  aria-label="搜索行情覆盖"
                />
                <button type="submit">查询</button>
                {coverageQuery && <button type="button" onClick={() => {
                  setCoverageSearch("");
                  setCoverageQuery("");
                  setCoveragePage(1);
                }}>清除</button>}
              </form>
              {coverageTotal !== undefined && <span>共 {coverageTotal.toLocaleString()} 条</span>}
              {coverageError === coverageScope && <button type="button" className="ghost-button" onClick={() => void loadCoverage()}>重试读取数据</button>}
              <button
                type="button"
                className="coverage-delete-button"
                disabled={coverageDeleting || !removableCoverage.some(item => selectedCoverageKeys.includes(coverageKey(item)))}
                onClick={() => void deleteSelectedCoverage()}
              >
                <Trash2 size={13} />删除所选数据
                {selectedCoverageKeys.length > 0 && ` (${selectedCoverageKeys.length})`}
              </button>
              <div>
                <button disabled={coveragePage <= 1} onClick={() => setCoveragePage((value) => Math.max(1, value - 1))}><ChevronLeft size={14} />上一页</button>
                {coverageTotal !== undefined && <strong>{coveragePage} / {Math.max(1, Math.ceil(coverageTotal / coveragePageSize))}</strong>}
                <button disabled={coverageTotal === undefined || coveragePage >= Math.ceil(coverageTotal / coveragePageSize)} onClick={() => setCoveragePage((value) => value + 1)}>下一页<ChevronRight size={14} /></button>
              </div>
            </div>
            <div className="coverage-table-wrap">
              <table className="coverage-table">
                <thead><tr>
                  <th className="coverage-select-cell">
                    <input
                      type="checkbox"
                      aria-label="全选当前页数据"
                      disabled={!removableCoverage.length}
                      checked={removableCoverage.length > 0 && removableCoverage.every((item) => selectedCoverageKeys.includes(coverageKey(item)))}
                      onChange={() => {
                        const pageKeys = removableCoverage.map(coverageKey);
                        const pageKeySet = new Set(pageKeys);
                        const allSelected = pageKeys.every((key) => selectedCoverageKeys.includes(key));
                        setSelectedCoverageKeys((current) => allSelected
                          ? current.filter((key) => !pageKeySet.has(key))
                          : Array.from(new Set([...current, ...pageKeys])));
                      }}
                    />
                  </th>
                  <th>品种</th><th>市场</th><th>周期</th><th>数量</th><th>覆盖范围</th><th>复权</th><th>来源</th><th>状态</th><th className="coverage-watch-cell">自选</th>
                </tr></thead>
                <tbody>{coverage.map((item) => {
                  const key = coverageKey(item);
                  const selected = selectedCoverageKeys.includes(key);
                  const watched = liveWatchlist.some((watch) => watch.instrumentId === item.id);
                  return (
                  <tr
                    className={`coverage-clickable-row${selected ? " selected" : ""}`}
                    key={key}
                    onClick={() => openCoverageWatch(item)}
                    onKeyDown={(event) => {
                      if (event.target !== event.currentTarget) return;
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        openCoverageWatch(item);
                      }
                    }}
                    role="button"
                    tabIndex={0}
                  >
                    <td className="coverage-select-cell" data-label="选择">
                      <input
                        type="checkbox"
                        disabled={item.source === 'cn-unified-raw'}
                        title={item.source === 'cn-unified-raw' ? '统一日线按市场管理，不单独删除某个周期' : undefined}
                        aria-label={`选择 ${item.symbol} ${timeframeLabel(item.timeframe)} ${item.source}`}
                        checked={selected}
                        onClick={(event) => event.stopPropagation()}
                        onChange={() => setSelectedCoverageKeys((current) => current.includes(key)
                          ? current.filter((value) => value !== key)
                          : [...current, key])}
                      />
                    </td>
                    <td data-label="品种">
                      <button
                        type="button"
                        className="coverage-instrument-link"
                        title={`打开 ${item.symbol} 最新 K 线`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openCoverageWatch(item);
                        }}
                      >
                        <strong>{item.symbol}</strong><span>{item.name}</span>
                      </button>
                    </td>
                    <td data-label="市场">{item.market}</td><td data-label="周期"><span className="tf-badge">{timeframeLabel(item.timeframe)}</span></td>
                    <td data-label="数量">{item.estimatedCount ? '约 ' : ''}{Number(item.barCount).toLocaleString()}</td>
                    <td data-label="覆盖范围">{new Date(item.firstTimestamp).toLocaleDateString("zh-CN")} — {new Date(item.lastTimestamp).toLocaleDateString("zh-CN")}</td>
                    <td data-label="复权">{adjustmentLabel(item.adjustmentType)}</td>
                    <td data-label="来源">{item.source === 'cn-unified-raw' ? '通达信日线' : item.source}</td>
                    <td data-label="状态"><span className="coverage-status-actions">{item.qualityHold
                      ? <span title={`${new Date(item.qualityHold.from).toISOString().slice(0, 10)} 起的行情尚未确认`}>部分待核</span>
                      : <span><span className="healthy-dot" />完整</span>}</span></td>
                    <td className="coverage-watch-cell" data-label="自选">
                      <button
                        type="button"
                        className="coverage-watch-toggle"
                        aria-label={`${watched ? "移除" : "加入"} ${item.symbol} 自选`}
                        onClick={(event) => {
                          event.stopPropagation();
                          toggleLiveWatchFromCoverage(item);
                        }}
                      >
                        <Star size={13} fill={watched ? "currentColor" : "none"} />{watched ? "移除自选" : "加入自选"}
                      </button>
                    </td>
                  </tr>
                );})}</tbody>
              </table>
            </div>
          </section>
        )}

        {view === "review" && (
          <section className="content-page review-page">
            <ReviewPanel
              key={reviewFocusKey}
              title={reviewTitle}
              bars={reviewPreviewBars}
              positions={reviewState.positions}
              actions={reviewPreviewCorporateActionMarkers}
              events={reviewState.events}
              spreadBps={reviewState.executionProfile.spreadBps}
              chartError={reviewedSession ? reviewChartError : chartLoadError}
              onPreview={(tradeId, timestamp) => setReviewDecisionFocus(previous => ({ id: "", nonce: previous.nonce + 1, timestamp, tradeId, session: reviewFocusKey }))}
              summary={reviewPanelSummary}
              hasReviewedSession={Boolean(reviewedSession)}
              resultWarning={reviewQuantityWarning}
              reviewMetrics={reviewMetrics}
              metricsLoading={reviewChartLoading || (showCurrentReview && !currentReviewMetrics)}
              timeframe={reviewedSession?.session.timeframe ?? timeframe}
              onOpenPatternFilters={openPatternFiltersPanel}
              onOpenSettings={() => openSettingsPanel()}
              linkedDecisionLabel={positionId => reviewTradeDecisionLinks.get(positionId)?.map(id => {
                const linked = reviewDecisionById.get(id);
                return linked?.decision.marketState || linked?.decision.location || "已关联";
              }).join("、")}
              onBack={() => duplicateTrainingPreview ? returnFromDuplicateTrainingPreview() : setReviewedSession(null)}
              onEvidence={openReviewEvidence}
              formatDate={(timestamp, targetTimeframe) => formatDate(timestamp, targetTimeframe, reviewChartTimeZone)}
              money={money}
              percent={percent}
              profitFactorLabel={profitFactorLabel}
              exitReasonLabel={exitReasonLabel}
            />
            <div className="review-columns">
              <div className="review-module-stack">
              <ReviewChartPreview
                key={reviewedSession ? `${reviewedSession.session.id}:${reviewPreviewSnapshot?.snapshotId ?? "loading"}` : `${sessionId}:${instrument.id}:${timeframe}`}
                bars={reviewPreviewBars}
                instrument={reviewPreviewInstrument}
                displayTimezone={reviewChartTimeZone}
                displayTimezoneLabel={chartTimeZoneLabel(reviewChartTimeZone)}
                sourceTimeframe={reviewPreviewTimeframe}
                dataIndexOffset={reviewPreviewDataIndexOffset}
                movingAverageSettings={movingAverageSettings}
                macdSettings={macdSettings}
                atrSettings={atrSettings}
                initialDrawings={reviewState.drawings}
                tradeMarkers={reviewPreviewTradeMarkers}
                decisionMarkers={reviewPreviewDecisionMarkers}
                evidenceTradeId={reviewDecisionFocus.session === reviewFocusKey ? reviewDecisionFocus.tradeId : undefined}
                evidenceTime={reviewDecisionFocus.session === reviewFocusKey ? reviewDecisionFocus.timestamp : undefined}
                decisionRecords={reviewState.decisionSubmissions}
                selectedDecisionId={reviewDecisionFocus.session === reviewFocusKey ? reviewDecisionFocus.id : ""}
                focusNonce={reviewDecisionFocus.nonce}
                decisionTradeLinks={reviewTradeDecisionLinks}
                onTradeSelect={tradeId => setReviewDecisionFocus(previous => ({
                  id: "", tradeId, session: reviewFocusKey, nonce: previous.nonce + 1,
                }))}
                onDecisionSelect={id => setReviewDecisionFocus(previous => ({
                  id, session: reviewFocusKey, nonce: previous.nonce + 1,
                  tradeId: previous.session === reviewFocusKey ? previous.tradeId : undefined,
                }))}
                hiddenChartMarkers={hiddenChartMarkers} onChartMarkersChange={setHiddenChartMarkers}
                corporateActionMarkers={reviewPreviewCorporateActionMarkers}
                corporateActionsError={reviewedSession ? reviewChartStateForSession?.corporateActionsError : corporateActionsError}
                onCorporateActionSelect={setSelectedCorporateActionId}
                loading={reviewedSession ? reviewChartLoading : loading}
                error={reviewedSession ? reviewChartError : chartLoadError}
              />
              </div>
              <div className="review-module-stack">
              <SessionHistoryPanel
                items={reviewHistoryItems}
                totalCount={reviewHistoryHeaders.length}
                historyStatus={reviewHistoryStatus}
                detailStatus={reviewDetailStatus}
                onRetryHistory={() => void loadReviewHistory()}
                filters={reviewSessionFilters}
                sort={reviewSessionSort}
                timeframes={timeframes}
                modeOptions={reviewModeOptions}
                auditEvents={reviewAuditEvents}
                emptyText={reviewHistoryHeaders.length
                  ? "没有符合当前筛选条件的训练。"
                  : "这里还没有保存记录。点击“保存训练”，或完成一场有结束边界的训练后，才会出现在这里。"}
                onFilterChange={(update) => setReviewSessionFilters((filters) => ({ ...filters, ...update }))}
                onSortChange={setReviewSessionSort}
                onResetFilters={() => setReviewSessionFilters(defaultReviewSessionFilters)}
                emptyActivityCount={emptyReviewSessionSummaries.length}
                batchDeleteRunning={emptySessionCleanupRunning}
                cleanupStatus={sessionCleanupStatus}
                onDeleteEmpty={() => void deleteTrainingSessions(emptyReviewSessionSummaries, true)}
                onDeleteSelected={(ids) => void deleteTrainingSessions(filteredReviewSessionSummaries.filter((summary) => ids.includes(summary.session.id)))}
                onReview={(id) => {
                  const summary = filteredReviewSessionSummaries.find((item) => item.session.id === id);
                  if (summary) void openReviewHistoryRecord(summary.session, "review");
                }}
                onResume={(id) => {
                  const summary = filteredReviewSessionSummaries.find((item) => item.session.id === id);
                  if (summary) void openReviewHistoryRecord(summary.session, "resume", filteredReviewSessionSummaries.map((item) => item.session));
                }}
                onDelete={(id) => {
                  const summary = filteredReviewSessionSummaries.find((item) => item.session.id === id);
                  if (summary) void deleteTrainingSessions([summary]);
                }}
              />
              </div>
            </div>
          </section>
        )}
      </main>
    </div>
    </EconomicProvider>
  );
}
