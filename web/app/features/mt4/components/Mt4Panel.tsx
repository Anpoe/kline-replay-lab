"use client";
import { useDecisionSidebar } from "../../../components/useDecisionSidebar";
import type { ReasonTagsState } from "../../../components/DecisionPlanCard";

import { useCallback, useEffect, useEffectEvent, useId, useRef, useState, useSyncExternalStore } from "react";
import { ArrowUpToLine, CircleStop, Settings2, TriangleAlert, X } from "lucide-react";
import { OrderEntryControls, OrderEntryActions, OrderPriceInput, OrderProtectionPrice } from "../../../components/OrderEntryControls";
import { chartOrderLabel } from "../../../lib/chartTrading";
import type { PendingOrderCancellation } from "../../../components/ChartTradingMenu";
import { Mt4BatchOrders } from './Mt4BatchOrders';
import { hasConfirmedMt4OrderStop, previewMt4StopLoss, readMt4OrderSettings, saveMt4OrderSettings, serializeMt4OrderSettings, resizeMt4BatchRows, type Mt4BatchRow, type Mt4OrderSettings } from '../mt4OrderSettings';
import { commonPositionStopLoss, consumeOrderStopDraft, draftStopLossLine, inheritedStopLossText, type ProtectionLine, type StopLossPreview } from "../../../lib/tradeProtection";
import { useKeyboardShortcuts } from "../../../components/useKeyboardShortcuts";
import type { ShortcutAction, ShortcutSettings } from "../../../lib/keyboardShortcuts";
import { Mt4PersistentAnalysis } from "./Mt4PersistentAnalysis";
import { Mt4Toast } from "./Mt4Toast";
import { Mt4ArchiveHistory } from "./Mt4ArchiveHistory";
import { Mt4ConnectionSetup } from "./Mt4ConnectionSetup";
import type { ArchiveAccount, ArchiveTrade, HistoryFilterSelection, HistoryRecords, HistoryChartSelection, DecisionPlanSource } from '../mt4ArchiveContracts';
import { Mt4SymbolPicker } from "./Mt4SymbolPicker";
import { ChartTimeframePicker } from "../../../components/ChartTimeframePicker";
import { timeframeLabel } from "../../../lib/timeframeCatalog";
import { ChartIndicatorMenu } from "../../../components/ChartIndicatorMenu";
import { EmaOrderMenu, useEmaOrderDraft } from "../../../components/EmaOrderMenu";
import { calculateLatestEma, formatAtrLegend, defaultMovingAverageSettings, defaultMacdSettings, defaultAtrSettings, normalizeMovingAverageSettings, normalizeMacdSettings, normalizeAtrSettings, type AtrSettings, type MovingAverageSettings, type MacdSettings } from "../../../lib/chartIndicators";
import { emaDraftWithRunMode, emaOrderChoice, emaOrderOffsetSpec, emaOrderPrice, emaReentryDraftError, emaSettingsFromDraft } from "../../../lib/emaOrders";
import { createFxInstrumentEconomics, createGoldInstrumentEconomics, parseFxInstrumentCurrencies } from "../../../lib/fxTrading";
import { pendingPriceError, resolveOrderTakeProfit } from "../../../lib/orderPriceValidation";
import { latestEntryDecisionRecord, decisionProtectionMatches, decisionForEntry, hasDecisionPlanContent } from "../../../lib/decisionWorkflow";
import { decisionPlanScore } from "../../../lib/decisionPlan";
import { deriveSopInstrumentContext } from "../../../lib/performanceSop";
import { evaluateDisciplineGate, type DisciplineGateInput } from "../../sop/sopController";
import { decisionValue, decisionRecord, mt4Draft, type Mt4Analysis, type Mt4EntryReceipt } from "../mt4Analysis";
import { analysisKey } from "../mt4Analysis";
import { Mt4RequestError, requestMt4, requestMt4Archive } from "../mt4Gateway";
import { synchronizeMt4Clock, type Mt4ClockState } from "../../../lib/mt4Clock.mjs";
import { deriveMt4OrderProtectionLines, mt4OrderTypeLabels, pendingOrderIdentity, prepareMt4Protection, prepareMt4ProtectionDrag, type Mt4OrderProtectionLine, type Mt4ProtectionEdit, type Mt4ProtectionField } from "../mt4Protection.mjs";
import { mt4StatusClock, useMt4ChartWindow } from "../useMt4ChartWindow";
import { useMt4CandleHistory } from "../useMt4CandleHistory";
import { useMt4WindowSound } from "../useMt4WindowSound";
import { mt4FloatingOrderKey, type Mt4ChartMotionSettings } from "../../../lib/mt4ChartWindow.mjs";
import type { Mt4Command, Mt4CommandInput, Mt4Order, Mt4Status } from "../mt4Contracts";
import type { PriceSelectionMode } from "../../../components/KLineReplayChart";
import { buildMt4HistoryMarkers, mt4CandleAt, mt4PeriodEnd } from "../../../lib/mt4History.mjs";
import { noHiddenChartMarkers, type ChartMarkerCategory } from "../../../lib/chartMarkerVisibility.mjs";
import { riskSizedMt4Lots, checkMt4OpeningGap } from "../../../lib/mt4OrderRules.mjs";
import { captureCloseAllPlan, runCloseAll, type CloseAllPlan, type CloseAllProgress, type CloseAllResult } from "../mt4CloseAll";
import { captureOpenBatchPlan, runOpenBatch, type OpenBatchPlan, type OpenBatchProgress, type OpenBatchResult } from "../mt4OpenBatch";
import { mt4LotPreferenceKey, readMt4Lots, saveMt4Lots, validMt4Lots } from "../mt4LotPreferences";

import { mt4EmaOrderMatch, mt4EmaTrackingKey, parseMt4EmaTracking, type Mt4EmaTracking } from "../mt4EmaTracking";

const timeframeMinutes: Record<string, number> = { "1m": 1, "5m": 5, "15m": 15, "30m": 30, "1h": 60, "4h": 240, "1d": 1440, "1w": 10080, "1mo": 43200 };
const chartPeriods: Record<number, string> = { 1: "1m", 5: "5m", 15: "15m", 30: "30m", 60: "1h", 240: "4h", 1440: "1d", 10080: "1w", 43200: "1mo" };
const commandTypes = { open: "开仓", close: "平仓", cancel: "撤单", protect: "修改保护价" };
const connectionLabels = { unpaired: "未配置", waiting: "等待 MT4", connected: "已连接", offline: "已断开" };
function formatTime(value: number) { return value ? new Date(value).toLocaleTimeString("zh-CN", { hour12: false }) : "—"; }
const lotStorage = { getItem: (key: string) => localStorage.getItem(key), setItem: (key: string, value: string) => localStorage.setItem(key, value) };
const currencyCodes = new Set(Intl.supportedValuesOf("currency"));

const emaTrackingChanged = "kline:mt4-ema-tracking-changed";
const emptyEmaTracking = () => null;
const emaTrackingStorageError = "无法保存 EMA 跟踪状态，请检查浏览器存储后重试。";
const emaReceiptTimeout = 60000;

function subscribeToEmaTracking(onChange: () => void) {
  window.addEventListener(emaTrackingChanged, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(emaTrackingChanged, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function writeEmaTracking(key: string, run: Mt4EmaTracking | null) {
  if (run) localStorage.setItem(key, JSON.stringify(run));
  else localStorage.removeItem(key);
  window.dispatchEvent(new Event(emaTrackingChanged));
}

function mt4EmaPipSize(symbol: string) {
  if (/^(XAUUSD|GOLD)/i.test(symbol)) return createGoldInstrumentEconomics().pipSize;
  const pair = parseFxInstrumentCurrencies(symbol.slice(0, 6));
  return pair && currencyCodes.has(pair.baseCurrency) && currencyCodes.has(pair.quoteCurrency)
    ? createFxInstrumentEconomics(symbol.slice(0, 6)).pipSize : undefined;
}
function loadIndicators() {
  try {
    const stored = typeof window === "undefined" ? {} : JSON.parse(localStorage.getItem("kline.mt4.indicators.v1") ?? "{}");
    return { ma: normalizeMovingAverageSettings(stored.movingAverageSettings), macd: normalizeMacdSettings(stored.macdSettings), atr: normalizeAtrSettings(stored.atrSettings), error: "" };
  } catch { return { ma: defaultMovingAverageSettings, macd: defaultMacdSettings, atr: defaultAtrSettings, error: "指标设置未能读取，修改指标后可重新保存。" }; }
}

export function Mt4Panel({ chartMotion, disciplineSettings, sharedReasonTags, reasonTagsState, onRetryReasonTags, deletedReasonTags, onReasonTagsChange, keyboardShortcuts, shortcutsEnabled = true }: { chartMotion: Mt4ChartMotionSettings; disciplineSettings: Pick<DisciplineGateInput, "strictModeEnabled" | "requirePretradePlan" | "requiredPretradeFields" | "sopCheckEnabled" | "personalSopCheckEnabled" | "activePersonalSopRule" | "riskRewardDiscipline">; sharedReasonTags?: string[]; reasonTagsState?: ReasonTagsState; onRetryReasonTags?: () => void; deletedReasonTags?: readonly string[]; onReasonTagsChange: (tags: string[]) => void; keyboardShortcuts?: ShortcutSettings; shortcutsEnabled?: boolean }) {
  const [state, setState] = useState<Mt4Status | null>(null);
  const [candleClockState, setCandleClockState] = useState<Mt4ClockState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [readError, setReadError] = useState("");
  const [notice, setNotice] = useState<{ id: number; message: string } | null>(null);
  const noticeSequence = useRef(0);
  const notify = useCallback((message: string) => setNotice(message ? { id: ++noticeSequence.current, message } : null), []);
  const dismissNotice = useCallback(() => setNotice(null), []);
  const [busy, setBusy] = useState(false);
  const [ordersTab, setOrdersTab] = useState<"positions" | "pending">("positions");
  const [helpOpen, setHelpOpen] = useState<boolean | null>(null);
  const decisionSidebar = useDecisionSidebar("mt4");
  const decisionOpen = !decisionSidebar.collapsed;
  const [indicatorMenuOpen, setIndicatorMenuOpen] = useState(false);
  const [emaOrderOpen, setEmaOrderOpen] = useState(false);
  const [emaOrderStatus, setEmaOrderStatus] = useState("");
  const emaTrackingMounted = useRef(false);
  useEffect(() => {
    emaTrackingMounted.current = true;
    return () => { emaTrackingMounted.current = false; };
  }, []);
  const [initialIndicators] = useState(loadIndicators);
  const [movingAverageSettings, setMovingAverageSettings] = useState(initialIndicators.ma);
  const [macdSettings, setMacdSettings] = useState(initialIndicators.macd);
  const [atrSettings, setAtrSettings] = useState(initialIndicators.atr);
  const [indicatorError, setIndicatorError] = useState(initialIndicators.error);
  const saveIndicators = (ma: MovingAverageSettings, macd: MacdSettings, atr: AtrSettings) => {
    setMovingAverageSettings(ma); setMacdSettings(macd); setAtrSettings(atr);
    try { localStorage.setItem("kline.mt4.indicators.v1", JSON.stringify({ movingAverageSettings: ma, macdSettings: macd, atrSettings: atr })); setIndicatorError(""); }
    catch { setIndicatorError("指标设置未保存，请释放浏览器存储空间后重试；当前显示仍可使用。"); }
  };
  const [accountConfirmation, setAccountConfirmation] = useState("");
  const [acceptReal, setAcceptReal] = useState(false);
  const [orderCount, setOrderCount] = useState("1");
  const [batchRows, setBatchRows] = useState<Mt4BatchRow[]>([]);
  const [batchPriceSelection, setBatchPriceSelection] = useState<{ index: number; kind: PriceSelectionMode; scope: string } | null>(null);
  const [orderSettingsError, setOrderSettingsError] = useState('');
  const [orderSaveRetry, setOrderSaveRetry] = useState(0);
  const lastOrderSettings = useRef('');
  const [lots, setLots] = useState("0.01");
  const [lotsError, setLotsError] = useState("");
  const lotsScope = useRef("");
  const [sizingMode, setSizingMode] = useState<"fixed" | "risk-percent">("fixed");
  const [riskPercent, setRiskPercent] = useState("1");
  const [gapMode, setGapMode] = useState<"off" | "high" | "low">("off");
  const [gapUnit, setGapUnit] = useState<"percent" | "price">("percent");
  const [gapThreshold, setGapThreshold] = useState("3");
  const [orderPriceSelection, setOrderPriceSelection] = useState<PriceSelectionMode | null>(null);
  const [orderType, setOrderType] = useState<"market" | "limit" | "stop">("market");
  const [price, setPrice] = useState("");
  const [sl, setSlValue] = useState("");
  const stopEditSequence = useRef(0);
  const stopEditVersions = useRef(new Map<number | null, number>());
  const setSl = useCallback((value: string) => {
    stopEditVersions.current.set(null, ++stopEditSequence.current);
    setSlValue(value);
  }, []);
  const changeBatchRow = (index: number, field: keyof Mt4BatchRow, value: string) => {
    if (field === "sl") stopEditVersions.current.set(index, ++stopEditSequence.current);
    setBatchRows(rows => rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
  };
  const [tp, setTp] = useState("");
  const [slippage, setSlippage] = useState("20");
  const [protection, setProtection] = useState<Mt4ProtectionEdit | null>(null);
  const [protectionError, setProtectionError] = useState("");
  const protectionEditor = useRef<HTMLElement>(null);
  const protectionOpener = useRef<HTMLButtonElement | null>(null);
  const protectionIdentity = protection ? JSON.stringify([protection.accountKey, protection.order.ticket, protection.order.symbol, protection.field]) : "";
  useEffect(() => {
    if (protectionIdentity) {
      if (orderPriceSelection) return;
      const frame = requestAnimationFrame(() => protectionEditor.current?.focus({ preventScroll: true }));
      return () => cancelAnimationFrame(frame);
    }
    if (protectionOpener.current?.isConnected) protectionOpener.current.focus({ preventScroll: true });
  }, [protectionIdentity, orderPriceSelection]);
  const [pending, setPending] = useState<Mt4CommandInput | null>(null);
  const [review, setReview] = useState<{ trade: ArchiveTrade; account: ArchiveAccount; focus: number; returnFocus?: number; evidence?: ArchiveTrade['events'][number] } | null>(null);
  const [decisionSource, setDecisionSource] = useState<(DecisionPlanSource & { accountKey: string; symbol: string }) | null>(null);
  const [archiveRefresh, setArchiveRefresh] = useState(0);
  const [historyChart, setHistoryChart] = useState<(HistoryFilterSelection & { symbol: string; timeframe: number }) | null>(null);
  const [historyError, setHistoryError] = useState('');
  const [historyRecords, setHistoryRecords] = useState<HistoryRecords | null>(null);
  const [chartMarkerPreferences, setChartMarkerPreferences] = useState<{ accountKey: string; hidden: readonly ChartMarkerCategory[] } | null>(null);
  const [chartMarkerTarget, setChartMarkerTarget] = useState<HTMLDivElement | null>(null);
  const [liveJump, setLiveJump] = useState<HistoryChartSelection | null>(null);
  const [chartSelection, setChartSelection] = useState<HistoryChartSelection | null>(null);
  const historical = !!review || !!historyChart;
  const [chartFetch, setChartFetch] = useState(false);
  const reviewLoadSequence = useRef(0);
  const [closeAllProgress, setCloseAllProgress] = useState<CloseAllProgress | null>(null);
  const [closeAllResult, setCloseAllResult] = useState<CloseAllResult | null>(null);
  const [closeAllLogin, setCloseAllLogin] = useState("");
  const [closeAllRunning, setCloseAllRunning] = useState(false);
  const [closeAllStopping, setCloseAllStopping] = useState(false);
  const closeAllController = useRef<AbortController | null>(null);
  const closeAllStop = useRef(false);
  const [openBatchProgress, setOpenBatchProgress] = useState<OpenBatchProgress | null>(null);
  const [openBatchResult, setOpenBatchResult] = useState<OpenBatchResult | null>(null);
  const [openBatchRunning, setOpenBatchRunning] = useState(false);
  const [openBatchStopping, setOpenBatchStopping] = useState(false);
  const openBatchController = useRef<AbortController | null>(null);
  const openBatchStop = useRef(false);
  const disciplineRef = useRef(disciplineSettings);
  useEffect(() => { disciplineRef.current = disciplineSettings; }, [disciplineSettings]);
  const latestState = useRef<Mt4Status | null>(null);
  const lock = useRef(false);
  const activeAnalysis = useRef<{ key: string; value: Mt4Analysis } | null>(null);
  const [analysisReadyKey, setAnalysisReadyKey] = useState('');
  const onAnalysisChange = useCallback((key: string, value: Mt4Analysis | null) => {
    activeAnalysis.current = value ? { key, value } : null;
    setAnalysisReadyKey(value ? key : '');
  }, []);
  type SubmittedStop = { scope: string; slot: number | null; price: number; editVersion: number | undefined };
  type EntryIntent = Omit<Mt4EntryReceipt, 'ticket' | 'openTime'> & { submittedStop?: SubmittedStop };
  type EmaStart = Pick<Mt4EmaTracking, "settings" | "timeframe" | "lastCandle"> & { ema: number; discipline?: DisciplineGateInput };
  const entryIntents = useRef(new Map<string, EntryIntent>());
  const stopsAwaitingOrder = useRef(new Map<string, { receipt: Mt4Command; draft: SubmittedStop }>());
  const [executedEntries, setExecutedEntries] = useState<Array<EntryIntent & { ticket: number }>>([]);
  const trackedCommands = useRef(new Set<string>());
  const accountKeyRef = useRef("");
  const pendingRef = useRef<Mt4CommandInput | null>(null);
  const pollRef = useRef<AbortController | null>(null);

  const onHistoryFilters = useCallback((selection: HistoryFilterSelection) => {
    if (!selection.navigate) return;
    setLiveJump(null);
    setDecisionSource(null);
    const symbol = selection.filter.symbol || (selection.account.symbols.includes(latestState.current?.selection.symbol ?? '') ? latestState.current!.selection.symbol : selection.account.symbols[0]);
    reviewLoadSequence.current++; setReview(null); setHistoryError(''); setOrderPriceSelection(null); setProtection(null);
    setHistoryChart({ ...selection, symbol, timeframe: latestState.current?.selection.timeframe ?? 15 });
  }, [setLiveJump, setDecisionSource, setReview, setHistoryError, setProtection, setHistoryChart]);
  const onHistoryRecords = useCallback((records: HistoryRecords) => setHistoryRecords(records), []);
  const onChartMarkersChange = useCallback((accountKey: string, hidden: readonly ChartMarkerCategory[]) => {
    setChartMarkerPreferences({ accountKey, hidden });
  }, []);
  const onHistorySelect = useCallback((trade: ArchiveTrade, archivedAccount: ArchiveAccount, focus?: number, evidence?: ArchiveTrade['events'][number]) => {
    setDecisionSource(null);
    reviewLoadSequence.current++; setReview(previous => ({ trade, account: archivedAccount, focus: focus ?? trade.order.openTime * 1000, evidence, returnFocus: evidence ? previous?.focus : undefined }));
    setOrderPriceSelection(null); setProtection(null);
  }, [setDecisionSource, setReview, setProtection]);

  useEffect(() => () => { closeAllController.current?.abort(); openBatchController.current?.abort(); }, []);

  const apply = useCallback((next: Mt4Status) => {
    const lotSymbol = next.snapshot?.symbols.find(item => item.symbol === next.selection.symbol);
    const nextLotsScope = mt4LotPreferenceKey(next.accountKey, lotSymbol);
    if (nextLotsScope !== lotsScope.current) {
      const remembered = readMt4Lots(lotStorage, next.accountKey, lotSymbol);
      lotsScope.current = nextLotsScope;
      for (let row = 0; row < 10; row++) stopEditVersions.current.set(row, ++stopEditSequence.current);
      stopsAwaitingOrder.current.clear();
      setLots(remembered.value); setLotsError(remembered.error);
      const restored = readMt4OrderSettings(lotStorage, next.accountKey, lotSymbol?.symbol ?? '');
      const settings = restored.value;
      lastOrderSettings.current = serializeMt4OrderSettings(settings);
      setOrderCount(settings.count); setBatchRows(settings.rows.map(row => ({ ...row, price: "" }))); setSizingMode(settings.sizingMode); setRiskPercent(settings.riskPercent);
      setOrderType(settings.orderType); setPrice(""); setSl(settings.sl); setTp(settings.tp); setSlippage(settings.slippage);
      setGapMode(settings.gapMode); setGapUnit(settings.gapUnit); setGapThreshold(settings.gapThreshold); setOrderSettingsError(restored.error);
      setBatchPriceSelection(null); setOrderPriceSelection(null);
    }
    const now = Date.now(), monotonicNow = performance.now();
    setCandleClockState(previous => synchronizeMt4Clock(previous, { ...mt4StatusClock(next), now, monotonicNow }));
    if (next.accountKey !== accountKeyRef.current) {
      accountKeyRef.current = next.accountKey; setAccountConfirmation(""); setAcceptReal(false); setProtection(null); setOrderPriceSelection(null);
      reviewLoadSequence.current++;
      setReview(null); setHistoryChart(null); setDecisionSource(null); setLiveJump(null); setChartSelection(null); setHistoryRecords(null); setHistoryError("");
    }
    if (pendingRef.current && next.commands.some(c => c.id === pendingRef.current?.id)) { pendingRef.current = null; setPending(null); }
    for (const command of next.commands) {
      if (!trackedCommands.current.has(command.id)) continue;
      if (command.status === "succeeded") {
        const intent = entryIntents.current.get(command.id);
        if (intent && command.type === "open" && command.ticket > 0) {
          if (intent.submittedStop?.scope === nextLotsScope) {
            stopsAwaitingOrder.current.set(command.id, { receipt: command, draft: intent.submittedStop });
          }
          setExecutedEntries(items => [...items.filter(item => item.commandId !== intent.commandId), { ...intent, ticket: command.ticket }]);
          entryIntents.current.delete(command.id);
        }
        notify(`${commandTypes[command.type]}已执行 · ${command.symbol}${command.ticket ? ` · #${command.ticket}` : ""}`);
        if (command.type === "protect") setProtection(current => current?.commandId === command.id ? null : current);
      }
      else if (command.status === "failed" || command.status === "cancelled") {
        entryIntents.current.delete(command.id);
        setError(command.error || `${commandTypes[command.type]}未执行，请核对 MT4 后重试`);
      }
      else if (command.status === "resolved") entryIntents.current.delete(command.id);
      if (["succeeded", "failed", "cancelled", "resolved"].includes(command.status)) trackedCommands.current.delete(command.id);
    }
    for (const [commandId, { receipt, draft }] of stopsAwaitingOrder.current) {
      if (stopEditVersions.current.get(draft.slot) !== draft.editVersion) {
        stopsAwaitingOrder.current.delete(commandId);
        continue;
      }
      if (!hasConfirmedMt4OrderStop(next, receipt)) continue;
      stopsAwaitingOrder.current.delete(commandId);
      if (draft.slot == null) setSlValue(current => consumeOrderStopDraft(current, draft.price));
      else setBatchRows(rows => rows.map((row, index) => index === draft.slot
        ? { ...row, sl: consumeOrderStopDraft(row.sl, draft.price) } : row));
    }
    latestState.current = next; setState(next);
  }, [notify, setSl, setProtection, setReview, setHistoryChart, setDecisionSource, setLiveJump, setHistoryError]);
  const refresh = useCallback(async (waitFor?: string) => {
    if (lock.current) return;
    pollRef.current?.abort();
    const controller = new AbortController(); pollRef.current = controller;
    try {
      const next = await requestMt4(undefined, AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]), waitFor);
      if (!controller.signal.aborted) { apply(next); setReadError(""); return true; }
    } catch (e) { if (!controller.signal.aborted) setReadError(e instanceof Error ? e.message : "连接读取失败，请重试"); }
    finally { if (!controller.signal.aborted) setLoading(false); }
  }, [apply]);
  useEffect(() => {
    if (!state?.accountKey || !state.selection.symbol || lotsScope.current !== mt4LotPreferenceKey(state.accountKey, { symbol: state.selection.symbol, minLot: 0, maxLot: 0, lotStep: 0 })) return;
    const value: Mt4OrderSettings = { version: 1, count: orderCount, rows: batchRows, sizingMode, riskPercent, orderType, price, sl, tp, slippage, gapMode, gapUnit, gapThreshold };
    const serialized = serializeMt4OrderSettings(value);
    if (serialized === lastOrderSettings.current) return;
    const result = saveMt4OrderSettings(lotStorage, state.accountKey, state.selection.symbol, value);
    if (result.saved) lastOrderSettings.current = serialized;
    setOrderSettingsError(result.error);
  }, [state?.accountKey, state?.selection.symbol, orderCount, batchRows, sizingMode, riskPercent, orderType, price, sl, tp, slippage, gapMode, gapUnit, gapThreshold, orderSaveRetry]);
  const awaitingCommand = Boolean(pending || state?.unresolved);
  const receiptWaitId = state?.receiptWaitVersion === 1 ? state.commands.find(command => command.status === "queued" || command.status === "sent")?.id : undefined;
  useEffect(() => {
    let disposed = false; let generation = 0; let timer: ReturnType<typeof setTimeout>;
    const poll = async (current = generation) => {
      const waitFor = document.visibilityState === "hidden" ? undefined : receiptWaitId;
      const updated = await refresh(waitFor);
      if (disposed || current !== generation) return;
      const interval = document.visibilityState === "hidden" ? 3000 : waitFor && updated ? 10 : awaitingCommand || latestState.current?.connection === "connected" ? 200 : 1500;
      timer = setTimeout(() => void poll(current), interval);
    };
    const visibility = () => { generation++; clearTimeout(timer); pollRef.current?.abort(); void poll(); };
    document.addEventListener("visibilitychange", visibility);
    void poll();
    return () => { disposed = true; document.removeEventListener("visibilitychange", visibility); clearTimeout(timer); pollRef.current?.abort(); };
  }, [refresh, awaitingCommand, receiptWaitId]);

  const act = async (payload: Record<string, unknown>, success = "", onError: (message: string) => void = setError) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); pollRef.current?.abort(); setError(""); notify("");
    try {
      const next = await requestMt4(payload, AbortSignal.timeout(payload.action === "install" ? 40000 : 7000));
      apply(next); notify(success); setLoading(false);
      return next;
    }
    catch (e) { onError(e instanceof Error ? e.message : "操作未完成，请重试读取 MT4"); }
    finally { lock.current = false; setBusy(false); }
  };
  const submit = async (command: Mt4CommandInput, onRejected?: (message: string) => void, tracking?: EmaStart) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); pollRef.current?.abort(); setError(""); notify("");
    trackedCommands.current.add(command.id);
    pendingRef.current = command; setPending(command);
    if (command.type === "open" && command.orderType !== "market") setOrdersTab("pending");
    try {
      const next = await requestMt4(tracking ? { action: "ema-start", command, tracking } : { action: "command", command }, AbortSignal.timeout(7000)); apply(next);
      const receipt = next.commands.find(c => c.id === command.id);
      if (!receipt || receipt.status === "queued" || receipt.status === "sent") notify("指令已提交，等待 MT4 确认");
    } catch (e) {
      if (e instanceof Mt4RequestError && e.definite) {
        trackedCommands.current.delete(command.id); pendingRef.current = null; setPending(null);
        entryIntents.current.delete(command.id);
        onRejected?.(e.message);
      }
      setError(e instanceof Error ? e.message : "提交结果尚未确认，请核对提交结果");
    } finally { lock.current = false; setBusy(false); }
  };
  const snapshot = state?.snapshot;
  const account = snapshot?.account;
  const symbol = snapshot?.symbols.find(s => s.symbol === state?.selection.symbol);
  const connected = state?.connection === "connected" && !loading && !readError;
  const quoteFresh = symbol && symbol.bid > 0 && symbol.ask > 0 && symbol.quoteTime > 0 && snapshot && snapshot.capturedAt - symbol.quoteTime <= 30;
  const protectionBlocked = !connected || !account?.connected || !account?.tradeAllowed || !state?.enabled || !!state?.unresolved || busy || !!pending;
  const canTrade = Boolean(!historical && connected && state?.enabled && account?.tradeAllowed && quoteFresh && !state?.unresolved && !busy && !pending && analysisReadyKey === analysisKey(state.accountKey, state.selection.symbol, state.selection.timeframe));
  const entryDisabled = !canTrade || !symbol?.tradeAllowed || (Number(orderCount) <= 1
    && (sizingMode === "fixed" && Number(lots) <= 0 || orderType !== "market" && Number(price) <= 0));
  const chartReady = snapshot && snapshot.chart.symbol === state?.selection.symbol && snapshot.chart.timeframe === state?.selection.timeframe;
  const chartBars = chartReady ? snapshot.chart.bars : [];
  const latestBar = chartBars.at(-1);
  const displaySymbol = review?.trade.symbol ?? historyChart?.symbol ?? state?.selection.symbol ?? '';
  const displayTimeframe = review?.trade.timeframe ?? historyChart?.timeframe ?? state?.selection.timeframe ?? 5;
  const sourceBars = review?.evidence?.evidence.chart?.bars ?? review?.trade.bars ?? (historyChart ? [] : chartBars);
  const displayAccount = review?.trade.accountKey ?? historyChart?.account.accountKey ?? state?.accountKey ?? '';
  // Candle time follows terminal heartbeats; stale quotes and read errors still block trading.
  const clockReading = mt4StatusClock(state);
  const chartClock = { ...clockReading, anchor: candleClockState?.anchor, connected: !historical && !loading && clockReading.connected, timeframe: displayTimeframe };
  const chartView = useMt4ChartWindow(sourceBars, JSON.stringify([displayAccount, displaySymbol, displayTimeframe, historical ? 'history' : snapshot?.sessionId ?? '']), historical ? { ...chartMotion, enabled: false } : chartMotion, chartClock, { profit: account?.profit ?? 0, orders: snapshot?.orders ?? [] });
  const markerOrders = historyRecords?.accountKey === displayAccount && historyRecords.chartSymbol === displaySymbol ? historyRecords.orders : [];
  const jump = !historical && liveJump?.accountKey === displayAccount && liveJump?.order.symbol === displaySymbol ? liveJump : null;
  const returnToLive = () => {
    setLiveJump(null);
    setChartSelection(null);
    setDecisionSource(null);
  };
  const chartFocus = review?.focus ?? jump?.focus ?? (historyChart ? markerOrders.length ? (markerOrders[0].closeTime || markerOrders[0].openTime) * 1000 : historyChart.filter.from ? Date.parse(historyChart.filter.from + 'T00:00:00Z') : historyChart.filter.to ? Date.parse(historyChart.filter.to + 'T23:59:59Z') : 0 : 0);
  const candleHistory = useMt4CandleHistory({ accountKey: displayAccount, symbol: displaySymbol, timeframe: displayTimeframe, live: !historical }, chartView.bars, chartFocus, !!review?.evidence, state?.archive?.marketUpdate);
  const displayBars = candleHistory.bars;
  const jumpCandle = jump ? mt4CandleAt(displayBars, displayTimeframe, jump.focus) : null;
  const displayDigits = review?.trade.digits ?? candleHistory.digits ?? symbol?.digits ?? 5;
  useMt4WindowSound({ scope: JSON.stringify([displayAccount, displaySymbol, displayTimeframe, historical ? 'history' : snapshot?.sessionId ?? '']), window: chartView.window, settings: historical ? { ...chartMotion, enabled: false } : chartMotion }, notify);
  const displayedAccount = account ? { ...account, profit: chartView.floating.profit, equity: account.equity - account.profit + chartView.floating.profit, freeMargin: account.freeMargin - account.profit + chartView.floating.profit } : undefined;
  const displayedBar = displayBars.at(-1);
  const atrEnd = !historical && displayedBar
    && mt4PeriodEnd(displayedBar.timestamp, displayTimeframe) > (chartClock.serverTime ?? 0) * 1000
    ? displayBars.length - 1
    : displayBars.length;
  const atrLegend = atrSettings.enabled ? formatAtrLegend(atrSettings, displayBars, displayDigits, atrEnd) : undefined;
  const selectedBatchRow = batchPriceSelection && batchPriceSelection.scope === mt4LotPreferenceKey(state?.accountKey ?? '', symbol) ? batchRows[batchPriceSelection.index] : undefined;
  const selectedOrderPrices = selectedBatchRow ? { stopLoss: Number(selectedBatchRow.sl), takeProfit: Number(selectedBatchRow.tp), entry: orderType === 'market' ? 0 : Number(selectedBatchRow.price) } : { stopLoss: Number(sl), takeProfit: Number(tp), entry: orderType === 'market' ? 0 : Number(price) };
  const unresolvedCommands = state?.commands.filter(c => c.status === "unknown") ?? [];
  const chartOrders = jump && !markerOrders.some(order => order.ticket === jump.order.ticket)
    ? [...markerOrders, jump.order] : markerOrders;
  const tradeMarkers = buildMt4HistoryMarkers(chartOrders, displayBars, displayTimeframe, displayAccount);
  const onTradeSelect = (id: string, event: 'entry' | 'exit') => {
    const marker = tradeMarkers.find(marker => marker.id === id);
    const order = marker && chartOrders.find(order => order.ticket === marker.ticket && order.symbol === marker.symbol);
    if (order) setChartSelection({ accountKey: displayAccount, order: { ...order, timeframe: displayTimeframe }, focus: (event === 'exit' ? order.closeTime : order.openTime) * 1000, nonce: Date.now() });
  };
  const relatedOrders = [...new Map([...(displayAccount === state?.accountKey ? snapshot?.orders ?? [] : []), ...(displayAccount === state?.accountKey ? snapshot?.history ?? [] : []), ...chartOrders, ...(review ? [review.trade.order] : [])].filter(order => order.symbol === displaySymbol).map(order => [order.ticket, order])).values()];
  const receiptIntent = executedEntries.findLast(intent => intent.accountKey === displayAccount && intent.symbol === displaySymbol && intent.timeframe === displayTimeframe && relatedOrders.some(order => order.ticket === intent.ticket));
  const receiptOrder = receiptIntent && relatedOrders.find(order => order.ticket === receiptIntent.ticket);
  const entryReceipt = receiptIntent && receiptOrder ? { ...receiptIntent, openTime: receiptOrder.openTime } : undefined;
  const source = decisionSource?.accountKey === displayAccount && decisionSource.symbol === displaySymbol && !review?.evidence ? decisionSource : null;
  const displayScope = source?.scope ?? (review ? `trade:${review.trade.order.ticket}` : 'chart');
  const analysisTimeframe = source?.timeframe ?? displayTimeframe;
  const hiddenChartMarkers = chartMarkerPreferences?.accountKey === displayAccount ? chartMarkerPreferences.hidden : noHiddenChartMarkers;
  const displayKey = `${analysisKey(displayAccount, displaySymbol, analysisTimeframe)}:${displayScope}:${review?.evidence?.id ?? 0}`;
  const protectionCommand = pending?.type === 'protect' ? pending : state?.commands.find(command => command.id === protection?.commandId);
  const liveOrderLines = historical || source ? [] : deriveMt4OrderProtectionLines({ state, symbol: displaySymbol, timestamp: displayedBar?.timestamp ?? 0, digits: displayDigits, movable: !protectionBlocked, pending: protectionCommand });
  const reviewSeed = review?.evidence?.evidence.analysis?.data ?? review?.trade.events.find(event => event.source === 'observed' && event.evidence.chart?.timeframe === displayTimeframe && event.evidence.analysis?.data)?.evidence.analysis?.data ?? undefined;
  const readReview = async (timeframe = displayTimeframe) => {
    if (!review) return;
    const sequence = ++reviewLoadSequence.current;
    const next = await requestMt4Archive<ArchiveTrade>({ action: 'trade', accountKey: review.trade.accountKey, symbol: review.trade.symbol, ticket: review.trade.order.ticket, timeframe, focus: review.focus }, undefined, AbortSignal.timeout(15000));
    if (sequence !== reviewLoadSequence.current) return;
    setReview(previous => previous && previous.focus === review.focus && previous.trade.accountKey === next.accountKey && previous.trade.symbol === next.symbol && previous.trade.order.ticket === next.order.ticket ? { ...previous, trade: next } : previous);
  };
  const fetchReviewChart = async () => {
    if (!review || chartFetch) return;
    setChartFetch(true); setError('');
    try {
      await requestMt4Archive({}, { action: 'chart', accountKey: review.trade.accountKey, symbol: review.trade.symbol, ticket: review.trade.order.ticket, timeframe: displayTimeframe, anchor: review.focus / 1000 });
      notify('正在补取交易附近行情');
    } catch(e) { setError(e instanceof Error ? e.message : '历史行情未能补取，请重试'); }
    finally { setChartFetch(false); }
  };
  useEffect(() => {
    if (!review) return;
    let disposed = false;
    const timer = setInterval(() => {
      void requestMt4Archive<ArchiveTrade>({ action: 'trade', accountKey: review.trade.accountKey, symbol: review.trade.symbol, ticket: review.trade.order.ticket, timeframe: review.trade.timeframe, focus: review.focus }, undefined, AbortSignal.timeout(10000)).then(next => {
        if (!disposed) setReview(previous => previous && previous.focus === review.focus && previous.trade.accountKey === next.accountKey && previous.trade.symbol === next.symbol && previous.trade.order.ticket === next.order.ticket && previous.trade.timeframe === next.timeframe ? { ...previous, trade: next } : previous);
      }).catch(e => { if (!disposed) setHistoryError(e instanceof Error ? e.message : '交易更新失败，请刷新重试'); });
    }, 2000);
    return () => { disposed = true; clearInterval(timer); };
  }, [review]);
  const advancedReady = (snapshot?.executionVersion ?? 1) >= 2;
  const positionsForStop = snapshot && symbol && snapshot.orderCount === snapshot.orders.length
    ? snapshot.orders.filter(order => order.symbol === symbol.symbol && order.closeTime === 0 && (order.type === 0 || order.type === 1))
      .map(order => ({ side: order.type === 0 ? "long" as const : "short" as const, stopLoss: order.stopLoss }))
    : [];
  const inheritedStopFor = (side: "buy" | "sell", type: Mt4OrderSettings["orderType"], triggerPrice: number, enteredStop = sl) => {
    if (enteredStop.trim() || sizingMode !== "risk-percent" || !symbol || !quoteFresh || !connected) return;
    const reference = type === "market" ? side === "buy" ? symbol.bid : symbol.ask : triggerPrice;
    return commonPositionStopLoss(positionsForStop, side, reference, symbol.stopLevel * symbol.point);
  };
  const automaticTakeProfit = (side: "buy" | "sell", type: Mt4OrderSettings["orderType"], trigger: number, enteredStop: string) => {
    if (!symbol || (type === "market" && !quoteFresh)) return;
    const entryPrice = type === "market" ? side === "buy" ? symbol.ask : symbol.bid : trigger;
    const stopLoss = inheritedStopFor(side, type, trigger, enteredStop) ?? Number(enteredStop);
    return resolveOrderTakeProfit(disciplineSettings.riskRewardDiscipline, { side, entryPrice, stopLoss, tick: symbol.tickSize || symbol.point })?.toFixed(displayDigits);
  };
  const automaticTargetForRow = (row: Mt4BatchRow) => ({
    buy: automaticTakeProfit("buy", orderType, Number(row.price), row.sl),
    sell: automaticTakeProfit("sell", orderType, Number(row.price), row.sl),
  });
  const riskPreviewForRow = (row: Mt4BatchRow, count: number) => {
    const trigger = Number(row.price);
    const buyStop = inheritedStopFor("buy", orderType, trigger, row.sl);
    const sellStop = inheritedStopFor("sell", orderType, trigger, row.sl);
    const stopLabel = inheritedStopLossText(buyStop, sellStop, stop => stop.toFixed(displayDigits));
    const side = buyStop == null && sellStop != null ? "sell" : "buy";
    const stopLoss = buyStop ?? sellStop ?? Number(row.sl);
    if (sizingMode !== "risk-percent" || !symbol || !stopLoss) return { stopLabel, side, lots: "" };
    const entryPrice = orderType === "market" ? side === "buy" ? symbol.ask : symbol.bid : trigger;
    try {
      const preview = riskSizedMt4Lots({ balance: account?.balance ?? 0, riskPercent: Number(riskPercent) / count, entryPrice, stopLoss, symbol });
      return { stopLabel, side, lots: String(preview.lots) };
    } catch {
      return { stopLabel, side, lots: "" };
    }
  };
  const draftStopLossLines = (() => {
    const count = Number(orderCount);
    if (historical || source || !displayedBar || !symbol
      || !Number.isInteger(count) || count < 1 || count > 10) return;

    const rowDefaults = { lots, price, sl, tp };
    const rows = count === 1 ? [rowDefaults] : resizeMt4BatchRows(batchRows, count, rowDefaults).slice(0, count);
    const groups = new Map<number, { index: number; loss?: StopLossPreview }[]>();
    rows.forEach((row, index) => {
      const stop = Number(row.sl);
      if (!Number.isFinite(stop) || stop <= 0) return;
      const loss = connected && quoteFresh ? previewMt4StopLoss(row, {
        symbol, orderType, sizingMode, balance: account?.balance ?? 0,
        perOrderRisk: Number(riskPercent) / count, currency: account?.currency?.trim() ?? "",
      }) : undefined;
      const group = groups.get(stop);
      if (group) group.push({ index, loss });
      else groups.set(stop, [{ index, loss }]);
    });
    return [...groups].flatMap(([stop, group]) => {
      const firstLoss = group[0].loss;
      const loss = firstLoss && group.every(row => row.loss?.side === firstLoss.side)
        ? { ...firstLoss, amount: group.reduce((sum, row) => sum + (row.loss?.amount ?? 0), 0) }
        : undefined;
      const line = draftStopLossLine({
        price: stop, timestamp: displayedBar.timestamp, digits: displayDigits, loss, movable: !busy,
        orderLabel: count > 1 ? group.length > 1 ? ` ×${group.length}` : ` #${group[0].index + 1}` : "",
      });
      return line ? [{ ...line, id: `${line.id}:${group[0].index}` }] : [];
    });
  })();
  const moveBatchDraftStop = (line: ProtectionLine, nextPrice: number) => {
    if (busy || !draftStopLossLines?.some(current => current.id === line.id && current.price === line.price)) return false;
    const count = Number(orderCount);
    const rows = resizeMt4BatchRows(batchRows, count, { lots, price, sl, tp });
    const formatted = nextPrice.toFixed(displayDigits);
    setBatchRows(rows.map((row, index) => {
      if (index >= count || Number(row.sl) !== line.price) return row;
      stopEditVersions.current.set(index, ++stopEditSequence.current);
      return { ...row, sl: formatted };
    }));
    return true;
  };
  const singleRiskPreview = riskPreviewForRow({ lots, price, sl, tp }, 1);
  const stopDescriptionId = useId();
  const riskPreviewSideLabel = singleRiskPreview.side === "sell" ? "卖出" : "买入";
  const onPlanProtectionChange = useCallback((changes: { stopLoss?: string; takeProfit?: string }) => {
    if (historical || source) return;
    if (changes.stopLoss != null) setSl(changes.stopLoss);
    if (changes.takeProfit != null) setTp(changes.takeProfit);
  }, [historical, setSl, source]);
  const onOrderPriceSelect = (kind: PriceSelectionMode, value: number) => {
    if (orderPriceSelection !== kind) return false;
    const formatted = value.toFixed(symbol?.digits ?? 5);
    if (!protection && batchPriceSelection && batchPriceSelection.kind === kind) {
      if (batchPriceSelection.scope !== lotsScope.current || busy) { setOrderPriceSelection(null); setBatchPriceSelection(null); return false; }
      const field = kind === 'entry-trigger' ? 'price' : kind === 'stop-loss' ? 'sl' : 'tp';
      changeBatchRow(batchPriceSelection.index, field, formatted);
    } else if (protection && kind !== "entry-trigger") {
      const current = latestState.current;
      if (protectionBlocked || current?.accountKey !== protection.accountKey || current.selection.symbol !== protection.order.symbol || current.snapshot?.chart.symbol !== protection.order.symbol || current.snapshot.chart.timeframe !== current.selection.timeframe) {
        setProtectionError("订单或图表已变化，请重新打开订单选价。"); return false;
      }
      const field = kind === "stop-loss" ? "stopLoss" : "takeProfit";
      submitProtection({ ...protection, field }, field, Number(formatted));
      return false;
    } else if (kind === "entry-trigger") setPrice(formatted); else if (kind === "stop-loss") setSl(formatted); else setTp(formatted);
    setOrderPriceSelection(null);
    setBatchPriceSelection(null);
    return !protection && !batchPriceSelection;
  };
  const select = (nextSymbol: string, timeframe: number) => {
    setLiveJump(null); setDecisionSource(null);
    setOrderPriceSelection(null); setBatchPriceSelection(null); setProtection(null);
    void act({ action: "select", symbol: nextSymbol, timeframe });
  };
  const toggleOrderPriceSelection = (kind: PriceSelectionMode) => {
    setProtection(null);
    setBatchPriceSelection(null);
    setOrderPriceSelection(current => !protection && current === kind ? null : kind);
  };
  const changeOrderCount = (value: string) => {
    setOrderCount(value);
    setBatchRows(rows => resizeMt4BatchRows(rows, Number(value), { lots, price, sl, tp }));
    setBatchPriceSelection(null); setOrderPriceSelection(null);
  };
  const pickBatchPrice = (index: number, kind: PriceSelectionMode) => {
    setProtection(null);
    const cancel = batchPriceSelection?.index === index && batchPriceSelection.kind === kind && orderPriceSelection === kind;
    setBatchPriceSelection(cancel ? null : { index, kind, scope: lotsScope.current }); setOrderPriceSelection(cancel ? null : kind);
  };
  const rememberLots = (value: string, retry = false) => {
    setLots(value);
    const result = saveMt4Lots(lotStorage, state?.accountKey ?? "", symbol, value);
    setLotsError(result.error || (retry && !result.saved ? "请填写符合当前合约的手数后重试。" : ""));
  };
  const captureEntryIntent = (current: Mt4Status, command: Mt4CommandInput, onDiscipline?: (input: DisciplineGateInput) => void): EntryIntent => {
    const live = current.snapshot, targetSymbol = live?.symbols.find(item => item.symbol === command.symbol);
    if (!live || !targetSymbol || live.chart.symbol !== command.symbol || live.chart.timeframe !== current.selection.timeframe || !live.chart.bars.length) throw Error("当前图表与下单品种尚未同步，请等待读取完成。");
    const side = command.side;
    if (!side) throw Error("请选择下单方向。");
    const chartBars = live.chart.bars, latestBar = chartBars.at(-1)!;
    const entryPrice = command.orderType === "market" ? command.side === "buy" ? targetSymbol.ask : targetSymbol.bid : command.price ?? 0;
    if (command.gapMode && command.gapMode !== "off") {
      if (latestBar.timestamp !== command.gapBarTime) throw Error("K 线已变化，后续下单已停止，请重新检查跳空条件。");
      checkMt4OpeningGap({ previousClose: chartBars.at(-2)?.close ?? 0, openingPrice: latestBar.open, mode: command.gapMode, unit: command.gapUnit ?? "percent", threshold: command.gapThreshold ?? 0 });
    }
    const decisionContextKey = analysisKey(current.accountKey, command.symbol, current.selection.timeframe);
    if (activeAnalysis.current?.key !== decisionContextKey) throw Error("决策记录正在读取，请稍后再下单。");
    const capturedAnalysis = activeAnalysis.current.value;
    const sourceDraft = structuredClone(capturedAnalysis.editor?.originalDraft ?? capturedAnalysis.draft);
    const stop = command.stopLoss ? String(command.stopLoss) : "", target = command.takeProfit ? String(command.takeProfit) : "";
    const plannedDecision = { ...decisionForEntry(decisionValue(sourceDraft), capturedAnalysis.decisions.map(decisionRecord), latestBar.timestamp), stop, target };
    const market = /^(XAU|XAG|GOLD|SILVER)/i.test(command.symbol) ? "GOLD" : "FX";
    const risk = Number(stop) > 0 ? Math.abs(entryPrice - Number(stop)) : 0, reward = Number(target) > 0 ? Math.abs(Number(target) - entryPrice) : 0;
    const { strictModeEnabled, requirePretradePlan, requiredPretradeFields, sopCheckEnabled, personalSopCheckEnabled, activePersonalSopRule, riskRewardDiscipline } = disciplineRef.current;
    const discipline: DisciplineGateInput = {
      strictModeEnabled, requirePretradePlan, requiredPretradeFields, sopCheckEnabled, personalSopCheckEnabled, activePersonalSopRule,
      riskRewardDiscipline,
      orderPrices: { side, entryPrice, stopLoss: command.stopLoss, takeProfit: command.takeProfit, tick: targetSymbol.tickSize || targetSymbol.point },
      scope: { market, timeframe: chartPeriods[current.selection.timeframe], instrumentId: command.symbol },
      decision: { ...plannedDecision, score: decisionPlanScore(plannedDecision) }, patterns: [],
      instrument: deriveSopInstrumentContext(chartBars, chartBars.length - 1, "UTC", chartPeriods[current.selection.timeframe], { market, entryPrice }),
      riskReward: risk > 0 && reward > 0 ? reward / risk : undefined,
    };
    const gate = evaluateDisciplineGate(discipline);
    if (!gate.allowed) throw Error(gate.checks.filter(check => check.status === "blocked").map(check => check.message).join("；"));
    onDiscipline?.(discipline);
    const currentManual = capturedAnalysis.decisions.find(record => !record.backfilled && (!record.autoGenerated || !hasDecisionPlanContent(decisionValue(sourceDraft))) && record.candleTimestamp === latestBar.timestamp && decisionProtectionMatches(decisionValue(record.draft), stop, target));
    const latestManual = latestEntryDecisionRecord(capturedAnalysis.decisions.map(decisionRecord), latestBar.timestamp);
    return { commandId: command.id, accountKey: current.accountKey, symbol: command.symbol, timeframe: current.selection.timeframe, candleTimestamp: latestBar.timestamp, referencePrice: latestBar.close ?? entryPrice, draft: mt4Draft(plannedDecision), sourceDraft, decisionId: currentManual?.id ?? (!stop && !target ? latestManual?.id : undefined) };
  };
  const applyOpeningTarget = (current: Mt4Status, command: Mt4CommandInput) => {
    const rule = disciplineRef.current.riskRewardDiscipline;
    const spec = current.snapshot?.symbols.find(item => item.symbol === command.symbol);
    const side = command.side;
    if (!rule?.enabled || !side || !spec) return;
    const entryPrice = command.orderType === "market" ? side === "buy" ? spec.ask : spec.bid : command.price ?? 0;
    command.takeProfit = resolveOrderTakeProfit(rule, { side, entryPrice, stopLoss: command.stopLoss, tick: spec.tickSize || spec.point }) ?? 0;
  };
  const executeOpenBatch = async (plan: OpenBatchPlan, submittedStops: Map<string, SubmittedStop>) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); pollRef.current?.abort();
    const controller = new AbortController(); openBatchController.current = controller; openBatchStop.current = false;
    setOpenBatchRunning(true); setOpenBatchStopping(false); setOpenBatchResult(null); setError(""); notify("");
    try {
      const result = await runOpenBatch(plan, {
        request: requestMt4, signal: controller.signal, shouldStop: () => openBatchStop.current,
        onStatus: apply, onProgress: setOpenBatchProgress,
        beforeEach: (current, command) => {
          applyOpeningTarget(current, command);
          entryIntents.current.set(command.id, { ...captureEntryIntent(current, command), submittedStop: submittedStops.get(command.id) });
        },
        onPending: command => { pendingRef.current = command; setPending(command); if (command) trackedCommands.current.add(command.id); },
        isDefiniteRejection: e => e instanceof Mt4RequestError && e.definite,
      });
      if (controller.signal.aborted) return;
      pendingRef.current = result.pendingCommand ?? null; setPending(result.pendingCommand ?? null);
      setOpenBatchResult(result); setOpenBatchProgress(result); setError("");
      if (result.outcome === "complete") notify(`批量下单完成 · ${result.completed} 笔`);
    } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "批量下单已停止，请核对 MT4 执行回报。"); }
    finally { lock.current = false; openBatchController.current = null; if (!controller.signal.aborted) { setBusy(false); setOpenBatchRunning(false); setOpenBatchStopping(false); } }
  };
  const openOrder = (side: "buy" | "sell", chartOrder?: { orderType: "limit" | "stop"; price: number; tracking?: EmaStart; onSubmit?: (command: Mt4CommandInput) => void; onRejected?: (message: string) => void }) => {
    if (!state || !symbol || !canTrade || lock.current) return;
    try {
      const count = chartOrder ? 1 : Number(orderCount);
      const selectedOrderType = chartOrder?.orderType ?? orderType;
      if (!Number.isInteger(count) || count < 1 || count > 10) throw Error("订单数应为 1–10 的整数。");
      const perOrderRisk = Number(riskPercent) / count;
      if (sizingMode === "risk-percent" && perOrderRisk < 0.0001) throw Error("整批风险比例过小，请增加风险比例或减少订单数。");
      const gapActive = selectedOrderType === "market" && side === "buy" && gapMode !== "off";
      const rows = count === 1 ? [{ lots, price: chartOrder ? String(chartOrder.price) : price, sl, tp }] : resizeMt4BatchRows(batchRows, count, { lots, price, sl, tp }).slice(0, count);
      const commands = rows.map((row, index) => {
        try {
          const entryPrice = selectedOrderType === 'market' ? side === 'buy' ? symbol.ask : symbol.bid : Number(row.price);
          const stopLoss = inheritedStopFor(side, selectedOrderType, Number(row.price), row.sl) ?? Number(row.sl);
          if (sizingMode === "risk-percent" && stopLoss === 0) throw Error(side === "buy" ? "请为本次买入选择止损价" : "请为本次卖出选择止损价");
          const plannedLots = sizingMode === 'risk-percent' ? riskSizedMt4Lots({ balance: account?.balance ?? 0, riskPercent: perOrderRisk, entryPrice, stopLoss, symbol }).lots : Number(row.lots);
          if (!validMt4Lots(String(plannedLots), symbol)) throw Error('手数不符合当前品种的最小值、最大值或步长，请重新填写。');
          if (!(plannedLots > 0) || ![plannedLots, Number(row.price), Number(row.sl)].every(Number.isFinite) || (selectedOrderType !== 'market' && !(entryPrice > 0))) throw Error('请填写有效的手数与挂单价格。');
          const command: Mt4CommandInput = { id: crypto.randomUUID(), accountKey: state.accountKey, type: 'open', symbol: symbol.symbol, side, orderType: selectedOrderType,
        lots: plannedLots, price: selectedOrderType === 'market' ? 0 : Number(row.price), stopLoss, takeProfit: Number(row.tp), slippage: Number(slippage),
        ...(sizingMode === "risk-percent" ? { sizingMode, riskPercent: perOrderRisk } : {}),
        ...(gapActive ? { gapMode, gapUnit, gapThreshold: Number(gapThreshold), gapTimeframe: state.selection.timeframe, gapBarTime: latestBar?.timestamp ?? 0 } : {}) };
          applyOpeningTarget(state, command);
          if (!Number.isFinite(command.takeProfit)) throw Error("请填写有效的止盈价格。");
          captureEntryIntent(state, command);
          return command;
        } catch (error) { throw Error(`第 ${index + 1} 笔：${error instanceof Error ? error.message : '下单参数无效'}`); }
      });
      const submittedStops = new Map<string, SubmittedStop>();
      commands.forEach((command, index) => {
        if (Number(rows[index].sl) > 0 && command.stopLoss === Number(rows[index].sl)) {
          const slot = count === 1 ? null : index;
          submittedStops.set(command.id, { scope: lotsScope.current, slot, price: command.stopLoss, editVersion: stopEditVersions.current.get(slot) });
        }
      });
      if (count === 1) {
        const command = commands[0];
        let tracking = chartOrder?.tracking;
        const captureDiscipline = tracking && (disciplineRef.current.strictModeEnabled || disciplineRef.current.riskRewardDiscipline?.enabled)
          ? (discipline: DisciplineGateInput) => { if (tracking) tracking = { ...tracking, discipline }; } : undefined;
        const intent = captureEntryIntent(state, command, captureDiscipline);
        setOpenBatchResult(null);
        setOpenBatchProgress(null);
        entryIntents.current.set(command.id, { ...intent, submittedStop: submittedStops.get(command.id) });
        chartOrder?.onSubmit?.(command);
        void submit(command, chartOrder?.onRejected, tracking);
      }
      else void executeOpenBatch(captureOpenBatchPlan(state, commands[0], count, commands), submittedStops);
      return true;
    } catch (e) { const message = e instanceof Error ? e.message : "下单参数无效，请调整后重试。"; setError(message); chartOrder?.onRejected?.(message); }
  };
  const orderAction = (order: Mt4Order, type: "close" | "cancel", tracking?: { onSubmit: (command: Mt4CommandInput) => void; onRejected: (message: string) => void }) => {
    if (!state) return;
    const command = { id: crypto.randomUUID(), accountKey: state.accountKey, type, symbol: order.symbol, ticket: order.ticket,
      stopLoss: 0, takeProfit: 0, slippage: Number(slippage) };
    tracking?.onSubmit(command);
    return submit(command, tracking?.onRejected);
  };
  const openProtection = (order: Mt4Order, field: Mt4ProtectionField, opener: HTMLButtonElement) => {
    if (!state || protectionBlocked) return;
    protectionOpener.current = opener; setProtectionError(""); setError("");
    const editing = { accountKey: state.accountKey, order: { ...order }, field };
    void beginProtectionPricePick(editing, field);
  };
  const beginProtectionPricePick = async (editing: Mt4ProtectionEdit, field: Mt4ProtectionField) => {
    if (!state || protectionBlocked) return;
    setBatchPriceSelection(null); setDecisionSource(null); setProtectionError("");
    if (state.selection.symbol !== editing.order.symbol) {
      setOrderPriceSelection(null); setProtection(null);
      const next = await act({ action: "select", symbol: editing.order.symbol, timeframe: state.selection.timeframe });
      if (next?.accountKey !== editing.accountKey || next.selection.symbol !== editing.order.symbol) return;
    }
    setProtection(editing);
    const kind = field === "stopLoss" ? "stop-loss" : "take-profit";
    setOrderPriceSelection(current => current === kind && protection?.order.ticket === editing.order.ticket && protection.order.symbol === editing.order.symbol ? null : kind);
    requestAnimationFrame(() => document.getElementById("mt4-chart-workspace")?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };
  const submitProtection = (edit: Mt4ProtectionEdit, field: Mt4ProtectionField, price: number | null) => {
    if (protectionBlocked || lock.current || pendingRef.current) return;
    setOrderPriceSelection(null);
    setBatchPriceSelection(null);
    try {
      if (price !== null && (!Number.isFinite(price) || price <= 0)) throw Error("请选择大于 0 的有效价格。");
      const value = price === null ? "" : String(price);
      const command = prepareMt4Protection({ state: latestState.current, edit: { ...edit, field }, values: { stopLoss: value, takeProfit: value }, remove: price === null ? field : undefined, id: crypto.randomUUID(), riskRewardDiscipline: disciplineRef.current.riskRewardDiscipline });
      setProtectionError("");
      if (!command) { notify("保护价未改变"); setProtection(null); return; }
      setProtection({ ...edit, field, commandId: command.id });
      void submit(command);
    } catch(e) { setProtection({ ...edit, field }); setProtectionError(e instanceof Error ? e.message : "保护价未能提交，请重新读取订单后修改。"); }
  };
  const moveOrderProtectionLine = (line: Mt4OrderProtectionLine, price: number, tracking?: { onSubmit: (command: Mt4CommandInput) => void; onRejected: (message: string) => void }) => {
    if (historical || source || protectionBlocked || lock.current || pendingRef.current) return false;
    try {
      const current = latestState.current;
      const command = prepareMt4ProtectionDrag({ state: current, line, price, id: crypto.randomUUID(), riskRewardDiscipline: disciplineRef.current.riskRewardDiscipline });
      if (!command) return false;
      if (line.field === 'entry' && line.order.type >= 2) {
        const order = current!.snapshot!.orders.find(order => order.ticket === line.order.ticket && order.symbol === line.order.symbol)!;
        const currentCommand: Mt4CommandInput = { ...command, type: 'open', side: order.type % 2 === 0 ? 'buy' : 'sell', orderType: order.type <= 3 ? 'limit' : 'stop', lots: order.lots };
        captureEntryIntent(current!, currentCommand);
        setProtectionError(''); tracking?.onSubmit(command); void submit(command, tracking?.onRejected); return true;
      }
      const order = current!.snapshot!.orders.find(order => order.ticket === line.order.ticket && order.symbol === line.order.symbol)!;
      const field = line.field === 'entry' ? command.stopLoss !== order.stopLoss ? 'stopLoss' : 'takeProfit' : line.field;
      protectionOpener.current = null;
      setOrderPriceSelection(null); setBatchPriceSelection(null); setProtectionError('');
      setProtection({ accountKey: line.accountKey, order: { ...order }, field, commandId: command.id });
      void submit(command);
      // Entry stays at the acknowledged fill price; its drag creates a protection line.
      return line.field !== 'entry';
    } catch (error) { const message = error instanceof Error ? error.message : '保护价未能修改，请重新读取订单后重试。'; setError(message); tracking?.onRejected(message); return false; }
  };

  const emaKey = mt4EmaTrackingKey(state?.accountKey ?? "", state?.selection.symbol ?? "");
  const storedEmaTracking = useSyncExternalStore(subscribeToEmaTracking, () => {
    try { return emaKey ? localStorage.getItem(emaKey) : null; }
    catch { return ""; }
  }, emptyEmaTracking);
  const serverEmaRecord = state?.emaTracks?.find(run => run.symbol === state.selection.symbol);
  const backgroundEmaRuns = state?.emaTracks?.filter(run => !run.finished && !(run.pauseRequested && !run.ticket && !run.command));
  const serverEmaRun = backgroundEmaRuns?.find(run => run.symbol === state?.selection.symbol);
  const legacyPausedEma = !serverEmaRun && !serverEmaRecord?.finished ? serverEmaRecord : undefined;
  const backgroundEmaCount = backgroundEmaRuns?.length ?? 0;
  const localEmaRun = parseMt4EmaTracking(storedEmaTracking);
  const serverOwnsLocalEma = Boolean(serverEmaRecord?.ticket && serverEmaRecord.ticket === localEmaRun?.ticket && serverEmaRecord.identity === localEmaRun.identity);
  const activeEmaOrder = serverEmaRun ?? (serverOwnsLocalEma ? null : localEmaRun);
  const emaStorageBlocked = storedEmaTracking === "" || !globalThis.navigator?.locks;
  const emaOffsetSpec = symbol ? emaOrderOffsetSpec(mt4EmaPipSize(symbol.symbol), symbol.tickSize || symbol.point, symbol.digits) : null;
  const emaOffsetUnit = emaOffsetSpec?.unit ?? "price";
  const emaDraft = useEmaOrderDraft(["mt4", state?.accountKey ?? "", symbol?.symbol ?? ""], emaOffsetUnit);
  const emaSettings = emaSettingsFromDraft(emaDraft.draft, movingAverageSettings.ema, emaOffsetSpec);
  const trackingTimeframe = activeEmaOrder?.timeframe ?? state?.selection.timeframe;
  const trackingChartReady = Boolean(!historical && !source && chartReady && trackingTimeframe === state?.selection.timeframe);
  const emaPricingSettings = activeEmaOrder?.settings ?? (emaOrderOpen ? emaSettings : null);
  const emaClosedTimestamp = trackingChartReady ? displayBars[atrEnd - 1]?.timestamp ?? 0 : 0;
  const emaOrderBand = emaPricingSettings && emaOffsetSpec && emaClosedTimestamp > 0
    ? { period: emaPricingSettings.period, priceOffset: emaPricingSettings.priceOffset,
      tick: emaOffsetSpec.tick, precision: emaOffsetSpec.precision, endTimestamp: emaClosedTimestamp } : undefined;
  const emaValue = emaOrderBand ? calculateLatestEma(displayBars, emaOrderBand.period, atrEnd) : null;
  const emaPrice = emaOrderBand ? emaOrderPrice(emaValue, emaOrderBand.priceOffset, emaOrderBand.tick, emaOrderBand.precision) : null;
  const emaChoice = emaSettings && symbol ? emaOrderChoice(emaSettings, emaPrice, symbol.ask, symbol.bid) : undefined;
  const emaCapable = (snapshot?.executionVersion ?? 1) >= 3;
  const backgroundEmaSupported = emaCapable && snapshot?.emaTrackingVersion === 1 && Array.isArray(state?.emaTracks);
  const continuousEmaBlocked = emaDraft.draft.mode === "continuous"
    && ((state?.emaContinuousVersion ?? 0) < 1 || (emaDraft.draft.reentryKind && (state?.emaReentryVersion ?? 0) < 1));
  const emaStartBlocked = storedEmaTracking === "" ? emaTrackingStorageError
    : storedEmaTracking ? "EMA 跟踪记录无法读取，请先在 MT4 核对已有挂单。"
      : !connected ? "请连接 MT4 后重试。"
        : !backgroundEmaSupported ? "请更新训练营及 MT4 连接组件以使用后台跟踪。"
          : continuousEmaBlocked ? "请更新训练营以使用持续下单。"
            : !symbol || !emaOffsetSpec ? "当前品种的报价精度尚未就绪。"
              : !symbol.tradeAllowed ? "MT4 当前未开放该品种交易。"
                : !movingAverageSettings.ema.enabled ? "先开启 EMA，再选择要跟踪的均线。"
                  : !canTrade || source ? "请开启 MT4 交易并等待最新行情与计划就绪。"
                    : !emaSettings ? emaReentryDraftError(emaDraft.draft) || "请输入有效的偏移。" : "";
  const trackedEmaOrder = activeEmaOrder?.ticket ? snapshot?.orders.find(order => order.ticket === activeEmaOrder.ticket
    && order.symbol === state?.selection.symbol && mt4EmaOrderMatch(activeEmaOrder, order) === "pending") : undefined;
  const emaReceipt = state?.commands.find(item => item.id === activeEmaOrder?.command?.id
    && item.accountKey === state.accountKey && item.symbol === state.selection.symbol);
  const emaReceiptUnverified = Boolean(activeEmaOrder?.command && (emaReceipt?.status === "resolved"
    || ((!emaReceipt || emaReceipt.status === "succeeded") && (state?.lastSeen ?? 0) - activeEmaOrder.command.submittedAt >= emaReceiptTimeout)));
  const completeOrderSnapshot = !!snapshot && snapshot.orderCount === snapshot.orders.length;
  const canEndEmaTracking = !protectionBlocked && !!activeEmaOrder?.ticket && completeOrderSnapshot
    && !snapshot.orders.some(order => order.ticket === activeEmaOrder.ticket) && !activeEmaOrder.command;

  const withEmaTracking = (work: () => void) => {
    if (!emaKey || emaStorageBlocked) return;
    void navigator.locks.request(emaKey, () => {
      if (!emaTrackingMounted.current || latestState.current !== state || localStorage.getItem(emaKey) !== storedEmaTracking) return;
      work();
    }).catch(() => setEmaOrderStatus(emaTrackingStorageError));
  };
  const rejectEmaCommand = (id: string, message: string) => {
    void navigator.locks.request(emaKey, () => {
      const run = parseMt4EmaTracking(localStorage.getItem(emaKey));
      if (run?.command?.id !== id) return;
      writeEmaTracking(emaKey, run.ticket ? { ...run, command: undefined, status: message } : null);
      setEmaOrderStatus(message);
    }).catch(() => setEmaOrderStatus(emaTrackingStorageError));
  };

  const syncEmaOrder = useEffectEvent(() => {
    const run = activeEmaOrder;
    if (serverOwnsLocalEma) {
      withEmaTracking(() => writeEmaTracking(emaKey, null));
      return;
    }
    if (serverEmaRun || !run || !state || !snapshot || !connected || !snapshot.account.connected) return;
    withEmaTracking(() => {
      const ticket = run.ticket ?? (emaReceipt?.status === "succeeded" ? emaReceipt.ticket : undefined);
      const orderMatches = (order: Mt4Order) => order.ticket === ticket && order.symbol === state.selection.symbol;
      const liveOrder = ticket ? snapshot.orders.find(orderMatches) : undefined;
      const historyOrder = ticket ? snapshot.history.find(orderMatches) : undefined;
      if (mt4EmaOrderMatch(run, liveOrder) === "filled" || mt4EmaOrderMatch(run, historyOrder) === "filled") {
        writeEmaTracking(emaKey, null);
        setEmaOrderStatus("动态挂单已成交，跟踪已停止。");
        return;
      }

      if (run.command) {
        if (emaReceipt?.status === "succeeded" && run.command.type === "cancel") {
          if (!liveOrder && (completeOrderSnapshot || mt4EmaOrderMatch(run, historyOrder) === "cancelled")) {
            writeEmaTracking(emaKey, null);
            setEmaOrderStatus("已停止跟踪并撤单。");
          }
        } else if (emaReceipt?.status === "failed" || emaReceipt?.status === "cancelled") {
          const message = emaReceipt.error || "MT4 指令未完成，请核对回报。";
          writeEmaTracking(emaKey, run.ticket ? { ...run, command: undefined, status: message } : null);
          setEmaOrderStatus(message);
        } else if (emaReceipt?.status === "succeeded" && liveOrder && mt4EmaOrderMatch(run, liveOrder) === "pending") {
          // Wait for the position snapshot to catch up with the successful receipt.
          if (run.command.type === "open" || liveOrder.openPrice === emaReceipt.price || emaReceiptUnverified) {
            writeEmaTracking(emaKey, { ...run, ticket: liveOrder.ticket, identity: pendingOrderIdentity(liveOrder), price: liveOrder.openPrice, command: undefined });
          }
        } else if (emaReceiptUnverified && trackedEmaOrder && state.unresolved === 0) {
          writeEmaTracking(emaKey, { ...run, command: undefined, price: trackedEmaOrder.openPrice });
        }
        return;
      }

      if (run.stopRequested && !liveOrder && (completeOrderSnapshot || mt4EmaOrderMatch(run, historyOrder) === "cancelled")) {
        writeEmaTracking(emaKey, null);
        setEmaOrderStatus("已停止跟踪并撤单。");
        return;
      }
      if (run.stopRequested || !trackedEmaOrder || !trackingChartReady || !canTrade || !emaCapable || !symbol?.tradeAllowed
        || lock.current || pendingRef.current || emaClosedTimestamp <= run.lastCandle || emaPrice == null) return;
      if (pendingPriceError(run.settings.side, run.orderType, emaPrice, run.settings.side === "buy" ? symbol.ask : symbol.bid)) {
        const status = "等待有效挂单价。当前挂单仍有效。";
        if (run.status !== status) writeEmaTracking(emaKey, { ...run, status });
        return;
      }
      if (emaPrice === trackedEmaOrder.openPrice) {
        writeEmaTracking(emaKey, { ...run, price: trackedEmaOrder.openPrice, lastCandle: emaClosedTimestamp, status: undefined });
        return;
      }
      const line = liveOrderLines.find(item => item.field === "entry" && item.order.ticket === run.ticket);
      if (!line) return;
      let commandId: string | undefined;
      moveOrderProtectionLine(line, emaPrice, {
        onSubmit: command => {
          writeEmaTracking(emaKey, { ...run, lastCandle: emaClosedTimestamp, status: undefined,
            command: { id: command.id, type: "protect", submittedAt: Date.now() } });
          commandId = command.id;
        },
        onRejected: message => {
          if (commandId) rejectEmaCommand(commandId, message);
          else writeEmaTracking(emaKey, { ...run, lastCandle: emaClosedTimestamp, status: message });
        },
      });
    });
  });
  useEffect(() => {
    if (!storedEmaTracking) return;
    const timer = window.setTimeout(() => syncEmaOrder(), 0);
    return () => window.clearTimeout(timer);
  }, [canTrade, connected, emaCapable, emaClosedTimestamp, emaPrice, serverEmaRun, serverOwnsLocalEma, state, storedEmaTracking, trackingChartReady]);

  const startEmaOrder = () => {
    if (!state || activeEmaOrder || emaStartBlocked || !emaSettings || !emaOffsetSpec || !symbol || !trackingChartReady
      || emaClosedTimestamp <= 0 || lock.current || pendingRef.current) return false;
    const ema = emaValue ?? calculateLatestEma(displayBars, emaSettings.period, atrEnd);
    const price = emaOrderPrice(ema, emaSettings.priceOffset, emaOffsetSpec.tick, emaOffsetSpec.precision);
    const choice = emaChoice ?? emaOrderChoice(emaSettings, price, symbol.ask, symbol.bid);
    if (ema == null || price == null || !choice) return false;
    setEmaOrderStatus("");
    const start = () => openOrder(choice.side, { orderType: choice.orderType, price,
      tracking: { timeframe: state.selection.timeframe, settings: emaSettings, lastCandle: emaClosedTimestamp, ema },
      onRejected: setEmaOrderStatus,
    }) === true;
    if (!legacyPausedEma) return start();
    // Older versions kept a resumable record after confirming the cancellation.
    void act({ action: "ema-stop", id: legacyPausedEma.id, accountKey: legacyPausedEma.accountKey }, "", setEmaOrderStatus).then(next => {
      if (!next) return;
      if (next.accountKey !== state.accountKey || next.selection.symbol !== state.selection.symbol || next.selection.timeframe !== state.selection.timeframe
        || !next.emaTracks?.some(run => run.id === legacyPausedEma.id && run.finished)) {
        setEmaOrderStatus("原跟踪状态或图表已变化，请重新核对后启动。");
        return;
      }
      start();
    });
    return true;
  };
  const moveEmaToBackground = !serverEmaRun && activeEmaOrder?.ticket && !activeEmaOrder.command && !activeEmaOrder.stopRequested
    && backgroundEmaSupported && connected && !busy && trackedEmaOrder?.comment?.startsWith("KLC:") && state
    ? () => { void act({ action: "ema-adopt", accountKey: state.accountKey, symbol: state.selection.symbol, tracking: activeEmaOrder }); }
    : undefined;
  const emaStopState = serverEmaRun?.cancelRequested || activeEmaOrder?.command?.type === "cancel" ? "stopping" as const
    : (activeEmaOrder?.stopRequested || serverEmaRun?.pauseRequested) && !activeEmaOrder?.command ? "retry" as const : undefined;
  const stopEmaOrder = () => {
    if (serverEmaRun) {
      void act({ action: "ema-stop", id: serverEmaRun.id, accountKey: serverEmaRun.accountKey });
      return;
    }
    if (!activeEmaOrder || protectionBlocked || source) return;
    withEmaTracking(() => {
      if (lock.current || pendingRef.current) return;
      if (canEndEmaTracking) {
        writeEmaTracking(emaKey, null);
        setEmaOrderStatus("已停止 EMA 跟踪。");
      } else if (trackedEmaOrder && !activeEmaOrder.command) {
        let commandId = "";
        void orderAction(trackedEmaOrder, "cancel", {
          onSubmit: command => {
            writeEmaTracking(emaKey, { ...activeEmaOrder, stopRequested: true, command: { id: command.id, type: "cancel", submittedAt: Date.now() } });
            commandId = command.id;
          },
          onRejected: message => rejectEmaCommand(commandId, message),
        });
      }
    });
  };
  const openCloseAll = () => {
    if (lock.current || !state) return;
    try {
      const plan = captureCloseAllPlan(state);
      setError(""); void executeCloseAll(plan);
    } catch(e) { setError(e instanceof Error ? e.message : "请重新读取持仓后再确认全部平仓。"); }
  };
  const executeCloseAll = async (plan: CloseAllPlan) => {
    if (lock.current) return;
    lock.current = true; setBusy(true); pollRef.current?.abort();
    const controller = new AbortController(); closeAllController.current = controller; closeAllStop.current = false;
    setCloseAllRunning(true); setCloseAllStopping(false); setCloseAllResult(null); setCloseAllLogin(plan.login); setError(""); notify("");
    try {
      const result = await runCloseAll(plan, Number(slippage), {
        request: requestMt4, signal: controller.signal, shouldStop: () => closeAllStop.current,
        onStatus: apply, onProgress: setCloseAllProgress,
        onPending: command => { pendingRef.current = command; setPending(command); },
        isDefiniteRejection: e => e instanceof Mt4RequestError && e.definite,
      });
      if (controller.signal.aborted) return;
      const unacknowledged = result.pendingCommand && !latestState.current?.commands.some(c => c.id === result.pendingCommand?.id) ? result.pendingCommand : null;
      pendingRef.current = unacknowledged; setPending(unacknowledged);
      setCloseAllResult(result); setCloseAllProgress(result);
      if (result.outcome === "complete") notify(`已平仓 ${result.closed} 笔${result.absent ? ` · ${result.absent} 笔已不在持仓` : ""}`);
    } catch(e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : "全部平仓已停止，请核对 MT4 执行回报。"); }
    finally {
      lock.current = false; closeAllController.current = null;
      if (!controller.signal.aborted) { setBusy(false); setCloseAllRunning(false); setCloseAllStopping(false); }
    }
  };
  const renderOrders = (orders: Mt4Order[], history = false) => !orders.length
    ? <div className="mt4-table-empty" role="status">{history ? "MT4 当前返回的历史范围内没有成交" : "当前没有持仓或挂单"}</div>
    : (
    <div className="mt4-table-wrap" tabIndex={0} role="region" aria-label={history ? "最近成交表格" : "持仓与挂单表格"}>
      <table className="mt4-table" aria-label={history ? "最近成交" : "持仓与挂单"}>
        <colgroup>{[11, 13, 12, 8, 12, 11, 11, 10, 12].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
        <thead><tr><th scope="col">订单号</th><th scope="col">品种</th><th scope="col">方向</th><th scope="col" className="mt4-number">手数</th><th scope="col" className="mt4-number">开仓价</th><th scope="col" className="mt4-number">止损</th><th scope="col" className="mt4-number">止盈</th><th scope="col" className="mt4-number" title={`盈亏包含手续费与隔夜费用；单位 ${account?.currency ?? "账户币种"}`}>盈亏{account?.currency && <span className="mt4-table-currency"> {account.currency}</span>}</th><th scope="col" className="mt4-row-action">{history ? "成交时间" : "操作"}</th></tr></thead>
        <tbody>{orders.map(o => {
          const digits = snapshot?.symbols.find(s => s.symbol === o.symbol)?.digits;
          const priceText = (price: number) => digits == null ? String(price) : price.toFixed(digits);
          const profit = !history && o.type < 2 ? chartView.floating.orderProfits[mt4FloatingOrderKey(o)] ?? o.profit + o.swap + o.commission : o.profit + o.swap + o.commission;
          return <tr key={o.ticket}>
            <td className="mt4-ticket">{o.ticket}</td><td className="mt4-order-symbol" title={o.symbol}>{o.symbol}</td>
            <td><span className={`mt4-order-side ${o.type % 2 === 0 ? "buy" : "sell"}`}>{mt4OrderTypeLabels[o.type]}</span></td>
            <td className="mt4-number">{o.lots.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 8 })}</td>
            <td className="mt4-number">{priceText(o.openPrice)}</td>
            {(["stopLoss", "takeProfit"] as const).map(field => {
              const label = field === "stopLoss" ? "止损" : "止盈", value = o[field] ? priceText(o[field]) : "—";
              return <td key={field} className={`mt4-number${o[field] ? "" : " mt4-unset"}`}>{history ? value : <OrderProtectionPrice label={`订单 ${o.ticket} ${o.symbol} ${label} ${o[field] ? value : "未设置"}`} value={o[field] ? value : undefined} disabled={protectionBlocked} onEdit={button => openProtection(o, field, button)} onClear={() => submitProtection({ accountKey: state!.accountKey, order: { ...o }, field }, field, null)} />}</td>;
            })}
            <td className={`mt4-number mt4-order-profit ${profit < 0 ? "down" : profit > 0 ? "up" : ""}`}>{profit > 0 ? "+" : ""}{profit.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td>
            {history ? <td className="mt4-row-action mt4-trade-time" title={o.closeTime ? new Date(o.closeTime * 1000).toLocaleString("zh-CN", { hour12: false }) : undefined}>{formatTime(o.closeTime * 1000)}</td> : <td className="mt4-row-action"><div className="mt4-actions"><button type="button" className={o.type < 2 ? "ghost-button" : "row-icon-action"} aria-label={o.type < 2 ? "平仓" : `撤销委托 ${o.ticket}`} title={o.type < 2 ? "平仓" : "撤销此笔待成交委托"} disabled={!connected || !state?.enabled || !!state?.unresolved || busy || !!pending} onClick={() => void orderAction(o, o.type < 2 ? "close" : "cancel")}>{o.type < 2 ? "平仓" : <X size={14} aria-hidden="true" />}</button></div></td>}
          </tr>;
        })}</tbody>
      </table>
    </div>
  );

  const changeShortcutTimeframe = (next: string) => {
    setDecisionSource(null);
    if (review) void readReview(timeframeMinutes[next]).catch(e => setError(e instanceof Error ? e.message : "历史周期读取失败"));
    else if (historyChart) { setHistoryChart({ ...historyChart, timeframe: timeframeMinutes[next] }); }
    else select(state?.selection.symbol ?? "", timeframeMinutes[next]);
  };
  const cycleShortcutTimeframe = (direction: number) => {
    const periods = Object.keys(timeframeMinutes);
    const index = Math.max(0, periods.indexOf(chartPeriods[displayTimeframe]));
    changeShortcutTimeframe(periods[(index + direction + periods.length) % periods.length]);
  };
  const canOpenShortcutOrder = Boolean(canTrade && symbol?.tradeAllowed && Number(lots) > 0 && (orderType === "market" || Number(price) > 0));
  const chartTradingScope = `${displayAccount}:${displaySymbol}:${displayTimeframe}`;
  const chartPendingCancellation: PendingOrderCancellation = {
    scope: chartTradingScope, disabled: protectionBlocked, error,
    orders: (snapshot?.orders ?? []).filter(order => order.symbol === displaySymbol && order.closeTime === 0 && order.type >= 2 && order.type <= 5).map(order => ({
      id: pendingOrderIdentity(order), price: order.openPrice,
      label: `#${order.ticket} ${chartOrderLabel({ side: order.type % 2 === 0 ? "buy" : "sell", orderType: order.type <= 3 ? "limit" : "stop" })} ${order.lots}手 · ${order.openPrice.toFixed(displayDigits)}`,
    })),
    onCancel: id => {
      const latest = latestState.current;
      if (latest?.accountKey !== displayAccount || latest.selection.symbol !== displaySymbol || lock.current || pendingRef.current) return false;
      const order = latest.snapshot?.orders.find(order => pendingOrderIdentity(order) === id && order.symbol === displaySymbol && order.type >= 2 && order.type <= 5 && order.closeTime === 0);
      if (!order) { setError("挂单已成交或已撤销，请重新读取订单。"); return false; }
      return orderAction(order, "cancel");
    },
  };
  const shortcutHandlers: Partial<Record<ShortcutAction, { enabled: boolean; run: () => void }>> = {
    tradeBuy: { enabled: canOpenShortcutOrder, run: () => openOrder("buy") },
    tradeSell: { enabled: canOpenShortcutOrder, run: () => openOrder("sell") },
    tradeCloseAll: { enabled: Boolean(!historical && connected && account?.connected && account.tradeAllowed && state?.enabled && !busy && !state?.unresolved && !pending && snapshot && snapshot.orderCount <= snapshot.orders.length && snapshot.orders.some(order => order.type < 2)), run: openCloseAll },
    tradeStopLoss: { enabled: !historical && chartBars.length > 0, run: () => toggleOrderPriceSelection("stop-loss") },
    tradeTakeProfit: { enabled: !historical && chartBars.length > 0, run: () => toggleOrderPriceSelection("take-profit") },
    timeframePrevious: { enabled: !busy && !review?.evidence && (historical || connected), run: () => cycleShortcutTimeframe(-1) },
    timeframeNext: { enabled: !busy && !review?.evidence && (historical || connected), run: () => cycleShortcutTimeframe(1) },
    indicators: { enabled: displayBars.length > 0, run: () => setIndicatorMenuOpen(open => !open) },
  };
  useKeyboardShortcuts({ settings: keyboardShortcuts, enabled: shortcutsEnabled, contextKey: displayKey,
    isAvailable: action => Boolean(shortcutHandlers[action]?.enabled),
    onAction: action => { const handler = shortcutHandlers[action]; if (!handler?.enabled) return false; handler.run(); return true; },
  });
  const reconnecting = state?.reconnecting === true;
  const showConnectionSetup = helpOpen ?? (!loading && (!state?.paired || state.connection === "waiting" || (state.connection === "offline" && !reconnecting)));
  const openConnectionSetup = () => {
    setHelpOpen(true);
    requestAnimationFrame(() => document.getElementById("mt4-connection-setup")?.focus());
  };

  return <section className="content-page mt4-page">
    <header className="page-heading"><h1>MT4 交易</h1><div className="mt4-actions">
      <span className={connected ? "up" : ""} role="status">{loading ? "正在读取" : reconnecting ? "等待 MT4 重连" : state ? connectionLabels[state.connection] : "连接不可用"}</span>
      {state?.commands.some(c => c.status === "queued" || c.status === "sent") && <span role="status">交易处理中</span>}
      <button className="ghost-button" disabled={busy} onClick={() => void refresh()}>验证连接</button>
      <button className="ghost-button" disabled={!snapshot} aria-expanded={decisionOpen} aria-controls="mt4-decision-card" onClick={() => decisionSidebar.remember(decisionOpen)}>事前决策</button>
      {state?.eaUpdateAvailable && <button className="ghost-button mt4-ea-update-button" aria-controls="mt4-connection-setup" onClick={openConnectionSetup}><ArrowUpToLine size={14} aria-hidden="true" />EA 可更新</button>}
      <button className="ghost-button" aria-expanded={showConnectionSetup} aria-controls="mt4-connection-setup" onClick={() => setHelpOpen(!showConnectionSetup)}>连接设置</button>
    </div></header>
    {(error || readError) && <div className="mt4-error" role="alert">{error || readError}<button className="ghost-button" disabled={busy} onClick={() => { setError(""); void refresh(); }}>重新读取</button></div>}
    {pending && !busy && <div className="mt4-error" role="alert">提交结果尚未确认，请核对后继续。<button className="ghost-button" disabled={busy} onClick={() => void submit(pending)}>核对提交结果</button></div>}
    {unresolvedCommands.map(command => <div className="mt4-error" role="alert" key={command.id}>
      <span>{commandTypes[command.type]} · {command.symbol} · 账号 {command.login} 待核对{command.error ? `：${command.error}` : ""}</span>
      <button className="ghost-button" disabled={busy} onClick={() => {
        const login = window.prompt(`请在 MT4 核对账号 ${command.login} 的持仓、挂单和历史记录。确认后输入该账号；此操作只结束待核对状态，不会撤销或再次发送订单。`);
        if (login) void act({ action: "resolve", id: command.id, confirmation: login }, "待核对状态已结束");
      }}>已在 MT4 核对</button>
    </div>)}
    {state?.transportError && <div className="mt4-error" role="alert">{state.transportError}</div>}
    {notice && <Mt4Toast key={notice.id} message={notice.message} onDismiss={dismissNotice} />}
    <Mt4ConnectionSetup state={state} busy={busy} loading={loading} hidden={!showConnectionSetup}
      install={async (directory, edition, onError) => {
        setHelpOpen(true);
        return (await act({ action: "install", directory, edition }, "", onError))?.installation;
      }}
      pair={reset => void act({ action: reset ? "reset-pairing" : "pair" }, reset ? "已重新配对，请安装新配置并在 MT4 加载" : "连接配置已生成，请下载后在 MT4 加载")}
      verify={() => void refresh()} />
    {account && !historical && <section className="mt4-card mt4-account-band" aria-label="MT4 账户">
      <div className="mt4-account-identity">
        <div className="mt4-account-heading"><h2>{account.mode === "demo" ? "模拟账户" : account.mode === "real" ? "实盘账户" : "竞赛账户"} · {account.login}</h2><span className={`mt4-account-status${state?.enabled ? " active" : ""}`} role="status">{state?.enabled ? "交易已开启" : reconnecting ? "重连后自动恢复" : "交易已暂停"}</span></div>
        <div className="mt4-account-meta"><span title={account.server}>{account.server} · {account.currency}</span><span title="最近收到终端数据的本机时间；报价时间单独显示" aria-label={`最近收到终端数据的本机时间 ${formatTime(state?.lastSeen ?? 0)}`}>终端更新 {formatTime(state?.lastSeen ?? 0)}</span></div>
        {account.mode === "real" && <p className="mt4-account-risk"><TriangleAlert size={13} aria-hidden="true" /><span>本页交易会向真实账户发送订单。</span></p>}
      </div>
      <div className="mt4-account-controls">
      {state?.enabled || reconnecting ? <button className="ghost-button" disabled={busy} onClick={() => void act({ action: "pause" }, "交易已暂停；已发送指令仍需核对 MT4 回报")}>暂停交易</button> : <div className="mt4-enable">
        <label title="填写当前 MT4 账号以确认交易对象">核对账号<input value={accountConfirmation} onChange={e => setAccountConfirmation(e.target.value)} autoComplete="off" inputMode="numeric" aria-label="核对账号，填写当前 MT4 账号" /></label>
        {account.mode === "real" && <label className="mt4-check"><input type="checkbox" checked={acceptReal} onChange={e => setAcceptReal(e.target.checked)} />确认开启真实账户交易</label>}
        <button className="primary-button" disabled={!connected || busy || !!state?.unresolved || accountConfirmation !== account.login || !account.tradeAllowed || (account.mode === "real" && (!acceptReal || !account.allowReal)) || account.mode === "contest"} onClick={() => void act({ action: "enable", accountKey: state?.accountKey, confirmation: accountConfirmation, acceptReal }, "MT4 交易已开启")}>开启{account.mode === "real" ? "实盘" : "模拟"}交易</button>
      </div>}
      </div>
      {((connected && !account.tradeAllowed) || (account.mode === "real" && !account.allowReal) || account.mode === "contest") && <div className="mt4-account-notices" role="status">
        {connected && !account.tradeAllowed && <p>MT4 未允许交易，请检查自动交易开关与 EA 交易权限。</p>}
        {account.mode === "real" && !account.allowReal && <p>MT4 尚未授权实盘交易，请在 EA 输入参数中将 InpAllowReal 设为 true，再在本页确认开启。</p>}
        {account.mode === "contest" && <p>竞赛账户仅可查看数据，交易功能支持模拟和实盘账户。</p>}
      </div>}
    </section>}
    {(snapshot || historical) && <>
      <div className="mt4-trading-grid"><section id="mt4-chart-workspace" className="mt4-card mt4-chart-card" aria-label="MT4 行情图表">
        {review && <div className="mt4-archive-review" role="status"><strong>{review.evidence ? review.evidence.source === 'observed' ? '当时证据 · 只读' : '导入时证据 · 只读' : '交易回看'}</strong><span>{review.account.login} · {review.account.server} · {review.trade.symbol} · #{review.trade.order.ticket}</span><time>{new Date(review.focus).toLocaleString('zh-CN', { timeZone: 'UTC', hour12: false })} · MT4 时间</time><button className="ghost-button" disabled={chartFetch || !!review.evidence} onClick={() => void fetchReviewChart()}>补取行情</button>{review.evidence && <button className="ghost-button" onClick={() => setReview(current => current ? { ...current, focus: current.returnFocus ?? current.trade.order.openTime * 1000, evidence: undefined } : current)}>返回复盘</button>}<button className="ghost-button" onClick={() => { setReview(null); setHistoryChart(null); setOrderPriceSelection(null); }}>返回实时</button></div>}
        {historyChart && !review && <div className="mt4-archive-review" role="status"><strong>历史筛选</strong><span>{historyChart.account.login} · {historyChart.account.server} · {historyChart.symbol}</span><span>{historyChart.filter.from || '最早'} — {historyChart.filter.to || '最新'}</span><button className="ghost-button" onClick={() => { setHistoryChart(null); }}>返回实时</button></div>}
        {!historical && chartMotion.enabled && chartView.window === "clock" && <div className="mt4-error" role="alert">
          MT4 时钟尚未就绪，请验证连接；仍未恢复时，请更新并重新加载连接 EA。可先在 MT4 设置关闭波动窗口，恢复全天实时图表。
          <button className="ghost-button" onClick={() => setHelpOpen(true)}>检查连接</button>
        </div>}
        {historyError && <div className="mt4-error" role="alert">{historyError}<button className="ghost-button" onClick={() => setArchiveRefresh(n => n+1)}>重试读取</button></div>}
        {historyRecords?.limited && <div className="mt4-analysis-notice">图表最多显示 2000 笔交易标记，请缩小时间范围；列表保留全部结果。</div>}
        <div className="mt4-chart-controls"><Mt4SymbolPicker symbols={snapshot?.symbols ?? []} value={displaySymbol} disabled={historical || busy || !connected} onChange={next => select(next, state?.selection.timeframe ?? 5)} />
          <ChartTimeframePicker value={chartPeriods[displayTimeframe]} disabled={busy || !!review?.evidence || (!historical && !connected)} onChange={changeShortcutTimeframe} />
          <ChartIndicatorMenu settings={movingAverageSettings} onChange={next => saveIndicators(next, macdSettings, atrSettings)} macdSettings={macdSettings} onMacdChange={next => saveIndicators(movingAverageSettings, next, atrSettings)} atrSettings={atrSettings} onAtrChange={next => saveIndicators(movingAverageSettings, macdSettings, next)} open={indicatorMenuOpen} onOpenChange={setIndicatorMenuOpen} />
          {!historical && <EmaOrderMenu draft={activeEmaOrder ? emaDraftWithRunMode(emaDraft.draft, activeEmaOrder.settings) : emaDraft.draft} onDraft={emaDraft.change} draftError={emaDraft.error} offsetUnit={emaOffsetUnit} indicator={movingAverageSettings.ema} open={emaOrderOpen} onOpen={setEmaOrderOpen}
            active={Boolean(activeEmaOrder)} backgroundCount={backgroundEmaCount} onMoveToBackground={moveEmaToBackground}
            stopState={emaStopState}
            stopDisabled={serverEmaRun ? busy || Boolean(source)
              : emaStorageBlocked || Boolean(source) || protectionBlocked || (!canEndEmaTracking && (!trackedEmaOrder || !!activeEmaOrder?.command))}
            preview={activeEmaOrder ? (serverEmaRun?.waitingSince != null || serverEmaRun?.resumePending) && !serverEmaRun.command ? undefined : `${chartOrderLabel({ side: activeEmaOrder.settings.side, orderType: activeEmaOrder.orderType })} · ${(trackedEmaOrder?.openPrice ?? activeEmaOrder.price).toFixed(displayDigits)}`
              : emaChoice ? `${chartOrderLabel(emaChoice)} · ${emaPrice?.toFixed(displayDigits)}` : undefined}
            status={serverEmaRun ? !connected ? "等待 MT4 重连，原挂单仍由 MT4 管理。"
              : !backgroundEmaSupported ? "请更新连接组件后恢复后台跟踪。"
                : !state?.enabled ? "交易已暂停。开启交易后继续处理原挂单。"
                  : emaReceipt?.status === "unknown" || emaReceiptUnverified ? "指令结果待核对，请先查看 MT4 回报。"
                    : emaStopState === "stopping" ? "正在撤销当前挂单，等待 MT4 确认。"
                      : serverEmaRun.command ? "等待 MT4 确认与订单同步…"
                        : emaStopState === "retry" ? `撤单未完成，原挂单仍有效。${serverEmaRun.status ?? ""}`
                          : serverEmaRun.status ?? `后台跟踪 ${timeframeLabel(chartPeriods[serverEmaRun.timeframe])} EMA ${serverEmaRun.settings.period} · #${serverEmaRun.ticket}`
              : emaOrderStatus === emaTrackingStorageError ? emaOrderStatus : activeEmaOrder ? activeEmaOrder.command ? emaReceipt?.status === "unknown" || emaReceiptUnverified
              ? "指令结果待核对，请先查看 MT4 回报。" : emaReceipt?.status === "succeeded" ? "MT4 已确认，等待订单同步…" : "等待 MT4 确认…"
              : !connected ? "等待 MT4 重连。"
                : !trackedEmaOrder ? "暂未找到原挂单，请在 MT4 核对。"
                  : activeEmaOrder.stopRequested ? activeEmaOrder.status ?? "挂单尚未撤销，请重试停止并撤单。"
                    : trackingTimeframe !== state?.selection.timeframe ? `切回 ${timeframeLabel(chartPeriods[activeEmaOrder.timeframe])} 后继续跟踪。`
                    : !emaCapable ? "请更新连接组件以继续跟踪。"
                      : !canTrade || !trackingChartReady || emaPrice == null ? "等待交易权限与最新行情。当前挂单仍有效。"
                        : activeEmaOrder.status ?? `跟踪已收盘 EMA ${activeEmaOrder.settings.period} · #${activeEmaOrder.ticket}` : emaOrderStatus || serverEmaRecord?.status}
            blocked={activeEmaOrder ? "" : emaStartBlocked || (emaValue == null
              ? `当前周期需要至少 ${emaSettings?.period} 根已收盘 K 线。`
              : !emaChoice ? "当前目标价无法挂单，请调整偏移。" : "")}
            quickStart={account?.mode !== "real"}
            consequence={`${account?.mode === "real" ? "提交真实 MT4 挂单。" : ""}${emaDraft.draft.mode === "continuous"
              ? "挂单全部成交后自动补一笔。已有持仓会继续保留。"
              : "启动后提交一笔挂单。"}后台跟踪需要 MT4 与训练营连接服务保持运行。`}
            onEnable={() => saveIndicators({ ...movingAverageSettings, ema: { ...movingAverageSettings.ema, enabled: true } }, macdSettings, atrSettings)}
            onStart={startEmaOrder} onStop={stopEmaOrder} />}
          <div ref={setChartMarkerTarget} />
          {!historical && chartMotion.enabled && <span className="mt4-window-status" role="status" tabIndex={0} title={`开盘后 ${chartMotion.startSeconds} 秒、收盘前 ${chartMotion.endSeconds} 秒更新图表；其他时间冻结图表和浮动盈亏；报价、持仓变动与交易继续实时更新。`} aria-label={`图表波动窗口：${chartView.window === "live" ? "窗口内实时更新" : chartView.window === "clock" ? "等待 MT4 时钟" : chartView.window === "paused" ? "行情已暂停" : chartView.window === "waiting" ? "等待最新 K 线" : "图表冻结"}`}>{chartView.window === "live" ? "窗口内实时" : chartView.window === "clock" ? "等待时钟" : chartView.window === "paused" ? "行情已暂停" : chartView.window === "waiting" ? "等待新 K 线" : "图表冻结"}</span>}
          {!historical && displayedBar && <div className="mt4-ohlc" aria-label="最新 K 线价格">{[["开", displayedBar.open], ["高", displayedBar.high], ["低", displayedBar.low], ["收", displayedBar.close]].map(([label, value]) => <span key={label}>{label} <strong>{Number(value).toFixed(symbol?.digits ?? 5)}</strong></span>)}</div>}</div>
        {review && !review.evidence && review.trade.focusCovered === false && displayBars.length > 0 && <div className="mt4-error">交易发生时段的行情尚不完整，请连接对应账户后补取行情。</div>}
        {jump && !displayBars.length && <button type="button" className="ghost-button" onClick={returnToLive}>回到实时</button>}
        {jump && jumpCandle == null && !candleHistory.error && <div role="status" className={candleHistory.loading ? "mt4-empty" : "mt4-error"}>
          {candleHistory.loading ? "正在定位交易" : "缺少交易时段的行情"}
        </div>}
        {candleHistory.error && <div className="mt4-error" role="alert">{candleHistory.error}<button className="ghost-button" onClick={candleHistory.retry}>重试读取行情</button></div>}
        {indicatorError && <div className="mt4-error" role="alert">{indicatorError}</div>}
        {source && <div className="mt4-archive-review" role="status"><span>编辑计划 · {chartPeriods[source.timeframe]}</span><button className="ghost-button" onClick={() => setDecisionSource(null)}>返回当前计划</button></div>}
        <Mt4PersistentAnalysis onNotice={notify} key={displayKey} storageKey={analysisKey(displayAccount, displaySymbol, analysisTimeframe)} readOnly={!!review?.evidence} context={{ accountKey: displayAccount, symbol: displaySymbol, timeframe: analysisTimeframe, scope: displayScope }} seed={source ? undefined : reviewSeed}
          hiddenChartMarkers={hiddenChartMarkers} editingPlanId={source?.decisionId} onOpenPlanSource={next => { setOrderPriceSelection(null); setProtection(null); setDecisionSource({ ...next, accountKey: displayAccount, symbol: displaySymbol }); }} onClosePlanSource={source ? () => setDecisionSource(null) : undefined}
          liveOrderLines={liveOrderLines} onLiveOrderLineMove={moveOrderProtectionLine}
          trading={historical || source ? undefined : {
            scope: chartTradingScope, cancellation: chartPendingCancellation,
            draftStopLossLines,
            onBatchDraftStopMove: Number(orderCount) > 1 ? moveBatchDraftStop : undefined,
            onMarkerAction: (line, price) => {
              if (!("accountKey" in line) || !("order" in line)) return false;
              const bound = line as Mt4OrderProtectionLine;
              if (price != null) return moveOrderProtectionLine(bound, price);
              if (bound.field === "entry") return false;
              submitProtection({ accountKey: bound.accountKey, order: bound.order, field: bound.field }, bound.field, null);
              return true;
            },
            disabled: !canTrade || !symbol?.tradeAllowed,
            disabledReason: busy || pending || state?.unresolved ? "请先等待或核对上一笔指令结果" : !canTrade ? "请先连接 MT4、开启交易并等待最新报价与计划就绪" : !symbol?.tradeAllowed ? "当前品种暂不可交易" : "",
            error: error || protectionError,
            buyReference: symbol?.ask ?? 0, sellReference: symbol?.bid ?? 0,
            positions: liveOrderLines.filter(line => line.field === "entry" && line.order.type <= 1).map(line => ({ id: line.id, label: `#${line.order.ticket} ${line.side === "long" ? "买入" : "卖出"} ${line.order.lots}手`, side: line.side!, referencePrice: line.side === "long" ? symbol?.bid ?? 0 : symbol?.ask ?? 0 })),
            quantity: { value: lots, unit: "手" },
            previewQuantity: sizingMode === "risk-percent" ? (choice, price) => {
              if (!symbol) return "";
              const stopLoss = inheritedStopFor(choice.side, choice.orderType, price) ?? Number(sl);
              try { return riskSizedMt4Lots({ balance: account?.balance ?? 0, riskPercent: Number(riskPercent), entryPrice: price, stopLoss, symbol }).lots; } catch { return ""; }
            } : undefined,
            previewInheritedStop: (choice, price) => inheritedStopFor(choice.side, choice.orderType, price)?.toFixed(displayDigits),
            previewAutomaticTarget: disciplineSettings.riskRewardDiscipline?.enabled ? (choice, price) => automaticTakeProfit(choice.side, choice.orderType, Number(price.toFixed(displayDigits)), sl) : undefined,
            onOrder: (choice, value) => {
              return openOrder(choice.side, { orderType: choice.orderType, price: value });
            },
            onProtection: (kind, value, positionId) => {
              if (!positionId) {
                setProtection(null); setOrderPriceSelection(null); setBatchPriceSelection(null);
                if (kind === "stop-loss") setSl(value.toFixed(displayDigits)); else setTp(value.toFixed(displayDigits));
                return true;
              }
              const line = liveOrderLines.find(item => item.id === positionId && item.field === "entry" && item.order.type <= 1);
              if (!line) { setError("持仓已变化，请重新选择后修改保护价。"); return false; }
              return moveOrderProtectionLine({ ...line, field: kind === "stop-loss" ? "stopLoss" : "takeProfit", kind }, value);
            },
          }}
          onReturnToLive={jump ? returnToLive : undefined}
          selectedTradeNonce={jump?.nonce ?? chartSelection?.nonce} selectedTradeTicket={review?.trade.order.ticket ?? jump?.order.ticket ?? (chartSelection?.accountKey === displayAccount && chartSelection.order.symbol === displaySymbol ? chartSelection.order.ticket : undefined)} focusTimestamp={jump ? jumpCandle ?? undefined : chartFocus || undefined} onHistoryRange={candleHistory.onRange} tradeMarkers={tradeMarkers} onTradeSelect={review?.evidence ? undefined : onTradeSelect}
          bars={displayBars} symbol={displaySymbol} timeframe={chartPeriods[displayTimeframe]} digits={displayDigits} decisionOpen={decisionOpen} onDecisionCollapsedChange={decisionSidebar.remember} onOpenDecision={decisionSidebar.reveal}
          syncOrderPrices={!historical && !source && !selectedBatchRow} reasonTagsState={reasonTagsState} onRetryReasonTags={onRetryReasonTags} sharedReasonTags={sharedReasonTags} deletedReasonTags={deletedReasonTags} onReasonTagsChange={onReasonTagsChange} onAnalysisChange={historical || source ? undefined : onAnalysisChange} entryReceipt={historical || source ? undefined : entryReceipt}
          onReceiptHandled={id => setExecutedEntries(items => items.filter(item => item.commandId !== id))}
          relatedOrders={relatedOrders} onRelatedTradeSelect={(order, event) => setChartSelection({ accountKey: displayAccount, order: { ...order, timeframe: displayTimeframe, firstSeen: 0, lastSeen: 0 }, focus: (event === "exit" ? order.closeTime : order.openTime) * 1000, nonce: Date.now() })}
          keyboardShortcuts={keyboardShortcuts} shortcutsEnabled={shortcutsEnabled}
          movingAverageSettings={movingAverageSettings} macdSettings={macdSettings}
          atrLegend={atrLegend}
          emaOrderBand={historical ? undefined : emaOrderBand}
          calendarServerOffset={review?.evidence?.evidence.serverUtcOffset
            ?? review?.trade.events.find(event => event.evidence.serverUtcOffset != null)?.evidence.serverUtcOffset
            ?? (displayAccount === state?.accountKey ? snapshot?.serverUtcOffset : undefined)}
          candleClock={historical ? undefined : chartClock}
          orderPriceSelection={historical ? null : orderPriceSelection} orderPriceSelectionLabel={protection ? `订单 #${protection.order.ticket} · ${orderPriceSelection === "stop-loss" ? "止损" : "止盈"}（点选即提交 MT4）` : batchPriceSelection ? `第 ${batchPriceSelection.index + 1} 笔 · ${orderPriceSelection === "entry-trigger" ? "触发价" : orderPriceSelection === "stop-loss" ? "止损" : "止盈"}` : undefined} onOrderPriceSelect={onOrderPriceSelect} onPlanProtectionChange={onPlanProtectionChange} orderPrices={historical ? { stopLoss: 0, takeProfit: 0, entry: 0 } : selectedOrderPrices} onCancelOrderPriceSelection={() => { if (protection && orderPriceSelection) { setProtection(null); setProtectionError(""); } setOrderPriceSelection(null); setBatchPriceSelection(null); }}
          emptyMessage={historical ? '该时段行情尚未归档，请连接对应账户后补取行情' : chartReady ? "MT4 暂无该周期 K 线，请在 MT4 打开对应图表后重试" : "正在等待 MT4 返回所选图表"} />
      </section>{snapshot && !historical && <section className="mt4-card mt4-order-dock trade-dock" aria-label="MT4 下单">
        <div className="trade-stats" aria-label="MT4 账户指标">
          {[["账户余额", account?.balance], ["账户权益", displayedAccount?.equity], ["已用保证金", account?.margin], ["可用保证金", displayedAccount?.freeMargin]].map(([label,value]) => <span key={String(label)} title={`单位：${account?.currency ?? "账户币种"}`}>{label}<strong>{typeof value === "number" ? value.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : "—"}</strong></span>)}
          <span title="账户权益 ÷ 已用保证金；未占用保证金时不显示比例">保证金水平<strong>{displayedAccount && displayedAccount.margin > 0 ? `${(displayedAccount.equity / displayedAccount.margin * 100).toFixed(1)}%` : "—"}</strong></span>
          <span title={`MT4 账户当前浮动盈亏；单位 ${account?.currency ?? "账户币种"}`}>浮动盈亏<strong className={displayedAccount && displayedAccount.profit < 0 ? "down" : displayedAccount && displayedAccount.profit > 0 ? "up" : ""}>{displayedAccount ? `${displayedAccount.profit > 0 ? "+" : ""}${displayedAccount.profit.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : "—"}</strong></span>
        </div>
        <OrderEntryActions
          quantity={<><label title="每批 1–10 笔，逐笔设置价格、手数与保护价；按账户和品种自动保存"><span>订单数</span><input aria-label="批量订单数" type="number" min={1} max={10} step={1} value={orderCount} onChange={e => changeOrderCount(e.target.value)} disabled={busy} /></label>{Number(orderCount) <= 1 && <label title={sizingMode === "risk-percent" ? `预估${riskPreviewSideLabel}手数，MT4 会在执行前按对应报价重新计算` : `最小 ${symbol?.minLot ?? "—"} 手，步长 ${symbol?.lotStep ?? "—"}，最大 ${symbol?.maxLot ?? "—"} 手；按账户和品种记住最近有效手数`}><span>{sizingMode === "risk-percent" ? "风险手数" : "手数"}</span><input type="number" min={symbol?.minLot} max={symbol?.maxLot} step={symbol?.lotStep} readOnly={sizingMode === "risk-percent"} value={sizingMode === "risk-percent" ? singleRiskPreview.lots : lots} placeholder={sizingMode === "risk-percent" ? "—" : undefined} onChange={e => rememberLots(e.target.value)} aria-describedby="mt4-lots-help" disabled={!symbol || !state?.accountKey} aria-label={sizingMode === "risk-percent" ? `预估${riskPreviewSideLabel}手数` : `手数，最小 ${symbol?.minLot ?? "未知"}，步长 ${symbol?.lotStep ?? "未知"}`} /></label>}</>}
          sell={{ label: (Number(orderCount) > 1 ? "批量" : "") + (orderType === "limit" ? "卖出限价" : orderType === "stop" ? "卖出突破" : "卖出开仓"), mobileLabel: "卖出", disabled: entryDisabled, onClick: () => openOrder("sell") }}
          buy={{ label: (Number(orderCount) > 1 ? "批量" : "") + (orderType === "limit" ? "买入限价" : orderType === "stop" ? "买入突破" : "买入开仓"), mobileLabel: "买入", disabled: entryDisabled, onClick: () => openOrder("buy") }}>
          <button type="button" className="flat-button" disabled={!connected || !account?.connected || !account.tradeAllowed || !state?.enabled || busy || !!state?.unresolved || !!pending || snapshot.orderCount > snapshot.orders.length || !snapshot.orders.some(o => o.type < 2)} title="立即平掉当前账户全部品种持仓（含手动及其他 EA）；挂单保留" onClick={openCloseAll}><CircleStop size={16} /><span className="desktop-order-label">全部平仓</span><span className="mobile-order-label">全平</span></button>
        </OrderEntryActions>
        <span id="mt4-lots-help" className="live-sr-only">按账户和品种记住最近填写的有效固定手数；切换周期保留，风险计算的预估手数不覆盖此值。</span>
        {lotsError && <div className="mt4-preference-error" role="alert">{lotsError}<button type="button" className="ghost-button" onClick={() => rememberLots(lots, true)}>重试保存手数</button></div>}
        <OrderEntryControls
          sizing={{ value: sizingMode, options: [{ value: "fixed", label: "固定手数" }, { value: "risk-percent", label: "按止损风险（余额%）", disabled: !advancedReady }], onChange: next => setSizingMode(next as typeof sizingMode) }}
          order={{ value: orderType, options: [{ value: "market", label: "市价开仓" }, { value: "limit", label: "限价挂单" }, { value: "stop", label: "突破挂单" }], onChange: next => { setOrderType(next as typeof orderType); setPrice(""); setBatchRows(rows => rows.map(row => ({ ...row, price: "" }))); if (next !== "market") setGapMode("off"); } }}
          gap={{ mode: gapMode, disabled: !advancedReady || orderType !== "market", title: "仅检查市价买入所在 K 线的开盘跳空；点击切换高开不买、低开不买、关闭", onChange: () => setGapMode(m => m === "off" ? "high" : m === "high" ? "low" : "off") }}
          riskField={sizingMode === "risk-percent" && <label title="按余额与止损距离计算，手数向下取整；不含滑点与费用，执行时由 MT4 复核">{Number(orderCount) > 1 ? "整批风险（余额%）" : "单笔风险（余额%）"}<input aria-label={Number(orderCount) > 1 ? "整批风险百分比" : "单笔风险百分比"} type="number" min={0} max={100} step={0.1} value={riskPercent} onChange={e => setRiskPercent(e.target.value)} /></label>}
          thresholdField={gapMode !== "off" && <label>不买阈值<span className="opening-gap-threshold-control"><input aria-label="跳空不买阈值" type="number" min={0.0001} step={0.0001} value={gapThreshold} onChange={e => setGapThreshold(e.target.value)} /><select aria-label="跳空阈值单位" value={gapUnit} onChange={e => setGapUnit(e.target.value as typeof gapUnit)}><option value="percent">%</option><option value="price">价格</option></select></span></label>}
          entryField={Number(orderCount) <= 1 && orderType !== "market" && <OrderPriceInput label="触发价" inputLabel="委托价格，挂单时填写" value={price} step={symbol?.point} selected={orderPriceSelection === "entry-trigger"} pickDisabled={!chartBars.length} pickLabel="在图表选择委托触发价" onChange={setPrice} onPick={() => toggleOrderPriceSelection("entry-trigger")} />}
          stop={Number(orderCount) <= 1 ? { label: "止损", value: sl, inheritedValue: singleRiskPreview.stopLabel, selected: !protection && orderPriceSelection === "stop-loss", disabled: !chartBars.length, title: singleRiskPreview.stopLabel ? "同方向加仓沿用持仓止损，点击可另选止损价" : "点击 K 线图选择止损；下单设置中可手动填写", pickLabel: "在图表选择保护止损价", clearLabel: "清除保护止损价", onPick: () => toggleOrderPriceSelection("stop-loss"), onClear: () => setSl("") } : undefined}
          automaticTarget={Number(orderCount) <= 1 && disciplineSettings.riskRewardDiscipline?.enabled ? automaticTargetForRow({ lots, price, sl, tp }) : undefined}
          target={Number(orderCount) <= 1 ? { label: "止盈", value: tp, selected: !protection && orderPriceSelection === "take-profit", disabled: !chartBars.length, title: "点击 K 线图选择止盈；下单设置中可手动填写", pickLabel: "在图表选择保护止盈价", clearLabel: "清除保护止盈价", onPick: () => toggleOrderPriceSelection("take-profit"), onClear: () => setTp("") } : undefined}
          extra={<div className="mt4-order-settings-control"><span>参数</span><details className="mt4-order-settings" onKeyDown={e => { if (e.key === "Escape") { e.currentTarget.open = false; e.stopPropagation(); e.currentTarget.querySelector("summary")?.focus(); } }}><summary aria-label="下单设置" title="手动填写保护价和允许滑点"><Settings2 size={13} />设置</summary><div className="mt4-order-settings-fields" role="group" aria-label="下单设置参数">
            <label title="以报价点计，MT4 按券商执行方式处理">允许滑点<input type="number" min={0} max={1000} step={1} value={slippage} onChange={e => setSlippage(e.target.value)} aria-label="允许滑点，单位为报价点" /></label>
            {Number(orderCount) <= 1 && <label title={singleRiskPreview.stopLabel ?? "可填写新单止损价格"}>止损<input type="number" min={0} step={symbol?.point} value={sl} placeholder={singleRiskPreview.stopLabel} onChange={e => setSl(e.target.value)} aria-label="新单止损价格" aria-describedby={singleRiskPreview.stopLabel ? stopDescriptionId : undefined} />{singleRiskPreview.stopLabel && <span id={stopDescriptionId} className="live-sr-only">{singleRiskPreview.stopLabel}</span>}</label>}
            {Number(orderCount) <= 1 && !disciplineSettings.riskRewardDiscipline?.enabled && <label title="留空表示不设置止盈">止盈<input type="number" min={0} step={symbol?.point} value={tp} onChange={e => setTp(e.target.value)} aria-label="止盈价格，留空表示不设置" /></label>}
          </div></details></div>}
          footer={Number(orderCount) > 1 && <Mt4BatchOrders rows={resizeMt4BatchRows(batchRows, Number(orderCount), { lots, price, sl, tp })} count={Number(orderCount)} orderType={orderType} sizingMode={sizingMode} riskPreviewForRow={row => riskPreviewForRow(row, Number(orderCount))} automaticTargetForRow={disciplineSettings.riskRewardDiscipline?.enabled ? automaticTargetForRow : undefined} symbol={symbol} disabled={busy} chartReady={!!chartBars.length} selection={batchPriceSelection && orderPriceSelection ? batchPriceSelection : null} onChange={changeBatchRow} onPick={pickBatchPrice} />}
          info={`MT4 市价使用当前报价，挂单由券商触发；本批 ${orderCount} 笔，按逐笔设置执行；固定手数为每笔，风险百分比平分到每笔。账户币种 ${account?.currency ?? "—"}，${symbol?.symbol ?? "—"} 最小 ${symbol?.minLot ?? "—"} 手，步长 ${symbol?.lotStep ?? "—"}；允许滑点 ${slippage} 报价点。`} />
        {orderSettingsError && <div className="mt4-preference-error" role="alert">{orderSettingsError}<button type="button" className="ghost-button" onClick={() => { lastOrderSettings.current = ''; setOrderSaveRetry(value => value + 1); }}>保存当前设置</button></div>}
        <div className="mt4-order-quote" aria-label="当前报价"><span>卖出价 <strong>{symbol?.bid.toFixed(symbol.digits) ?? "—"}</strong></span><span>买入价 <strong>{symbol?.ask.toFixed(symbol.digits) ?? "—"}</strong></span><span title="点差以该品种的报价点计">点差 {symbol ? ((symbol.ask - symbol.bid) / symbol.point).toFixed(1) : "—"}</span><time>报价 {formatTime((symbol?.quoteTime ?? 0) * 1000)}</time></div>
        {openBatchProgress && (openBatchRunning || openBatchResult?.outcome === "stopped") && <div className="mt4-batch-progress mt4-dock-notice" role="status">
          <span>批量下单 · 已完成 {openBatchProgress.completed} / {openBatchProgress.total} · 剩余 {openBatchProgress.remaining}{openBatchRunning && openBatchProgress.currentIndex ? ` · 等待第 ${openBatchProgress.currentIndex} 笔回报` : ""}</span>
          {openBatchRunning && <button type="button" className="ghost-button" disabled={openBatchStopping} onClick={() => { openBatchStop.current = true; setOpenBatchStopping(true); }}>{openBatchStopping ? "正在停止" : "停止后续下单"}</button>}
          {openBatchResult?.outcome === "stopped" && <p className="down" role="alert">{openBatchResult.message} 已成功订单保留。</p>}
        </div>}
        {closeAllProgress && (closeAllRunning || closeAllResult?.outcome === "stopped" || !!closeAllResult?.currentPositions) && <div className="mt4-batch-progress mt4-dock-notice" role="status">
          <span>账号 {closeAllLogin} · 已平仓 {closeAllProgress.closed} / {closeAllProgress.total}{closeAllProgress.absent > 0 ? ` · 已不在持仓 ${closeAllProgress.absent}` : ""} · 剩余 {closeAllProgress.remaining}{closeAllRunning && closeAllProgress.currentTicket ? ` · 等待 #${closeAllProgress.currentTicket} 回报` : ""}</span>
          {closeAllRunning && <button type="button" className="ghost-button" disabled={closeAllStopping} title="停止后续订单，已发送指令仍会等待回报" onClick={() => { closeAllStop.current = true; setCloseAllStopping(true); }}>{closeAllStopping ? "正在停止" : "停止后续"}</button>}
          {closeAllResult && <p className={closeAllResult.outcome === "stopped" ? "down" : ""}>{closeAllResult.message}{closeAllResult.outcome === "complete" && closeAllResult.currentPositions > 0 ? `当前仍有 ${closeAllResult.currentPositions} 笔持仓，请重新确认范围。` : ""}</p>}
        </div>}
        {!quoteFresh && <div className="mt4-error mt4-dock-notice">报价未更新，暂不能下单；请检查 MT4 行情连接。</div>}
        {!advancedReady && <div className="mt4-analysis-notice mt4-dock-notice">更新连接 EA 或加载面板合并版后，可使用风险手数与跳空过滤。</div>}
      </section>}</div>
    </>}
      <section className="mt4-card mt4-orders-card" aria-label="MT4 持仓与成交">
        {snapshot && !historical && <>
        <header className="mt4-orders-heading"><h2>订单与持仓</h2><div className="orders-tabs" role="group" aria-label="订单分类"><button type="button" className={ordersTab === "positions" ? "active" : ""} aria-pressed={ordersTab === "positions"} onClick={() => setOrdersTab("positions")}>当前持仓 <span>{snapshot.orders.filter(o => o.type < 2).length}</span></button><button type="button" className={ordersTab === "pending" ? "active" : ""} aria-pressed={ordersTab === "pending"} onClick={() => setOrdersTab("pending")}>待成交 <span>{snapshot.orders.filter(o => o.type >= 2).length}</span></button></div></header>
        {snapshot.orderCount > snapshot.orders.length && <div className="mt4-error">当前显示 {snapshot.orders.length} / {snapshot.orderCount} 笔订单，其余订单请在 MT4 查看。</div>}
        {renderOrders(snapshot.orders.filter(order => ordersTab === "positions" ? order.type < 2 : order.type >= 2))}
        {protection && (!orderPriceSelection || protectionError) && <section className="mt4-protection" aria-label="订单保护价状态" tabIndex={-1} ref={protectionEditor}>
          <h3>#{protection.order.ticket} · {protection.order.symbol} · {protection.field === "stopLoss" ? "止损" : "止盈"}</h3>
          {(protectionError || error || readError) && <div className="mt4-error" role="alert">{protectionError || error || readError}<button type="button" className="ghost-button" onClick={() => { setProtection(null); setOrderPriceSelection(null); setProtectionError(""); }}>关闭</button></div>}
          {protection.commandId && (busy || !!pending || !!state?.unresolved) && <span role="status">正在等待 MT4 确认</span>}
        </section>}
        </>}
        <Mt4ArchiveHistory key={state?.accountKey || 'offline'} onNotice={notify} accountStatusReady={!loading} activeAccountKey={state?.accountKey ?? ''} refreshAt={Math.floor((state?.lastSeen ?? 0) / 2000) + archiveRefresh} archiveStatus={state?.archive} selected={review?.trade} chartSymbol={displaySymbol} onFiltersChange={onHistoryFilters} onRecords={onHistoryRecords} chartMarkerTarget={chartMarkerTarget} onChartMarkersChange={onChartMarkersChange} liveSelection={jump} chartSelection={chartSelection} onSelect={onHistorySelect}
          onNavigate={target => {
            if (!state || target.accountKey !== state.accountKey || !connected) return false;
            if (target.order.symbol !== state.selection.symbol) {
              if (!snapshot?.symbols.some(item => item.symbol === target.order.symbol)) return false;
              select(target.order.symbol, state.selection.timeframe);
            }
            reviewLoadSequence.current++;
            setHistoryChart(null); setReview(null); setHistoryError(""); setDecisionSource(null);
            setOrderPriceSelection(null); setProtection(null); setBatchPriceSelection(null);
            setLiveJump(target);
            return true;
          }}
          onUpdateEa={connected ? openConnectionSetup : undefined} />
      </section>
  </section>;
}
