"use client";

import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ChevronDown, LoaderCircle, MoveUpRight, Pause, Play, RotateCcw, X } from "lucide-react";
import { createPortal } from "react-dom";
import type { MovingAverageIndicator } from "../lib/chartIndicators";
import { MAX_EMA_REENTRY_MINUTES, type EmaOrderDraft, type EmaOrderMode, type EmaOrderOffsetUnit } from "../lib/emaOrders";
import { emaOrderDraftKey, parseEmaOrderDraft } from "../lib/emaOrderPreferences";

const emaDraftChanged = "kline:ema-order-draft-changed";
const emptyStoredDraft = () => null;

function subscribeToDraftChanges(onChange: () => void) {
  window.addEventListener(emaDraftChanged, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(emaDraftChanged, onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useEmaOrderDraft(scope: readonly string[], unit: EmaOrderOffsetUnit) {
  const key = emaOrderDraftKey(scope, unit);
  const [unsaved, setUnsaved] = useState<Record<string, EmaOrderDraft>>({});
  const raw = useSyncExternalStore(subscribeToDraftChanges, () => {
    try { return key ? window.localStorage.getItem(key) : null; }
    catch { return ""; }
  }, emptyStoredDraft);
  const restored = parseEmaOrderDraft(raw, unit);
  const change = (draft: EmaOrderDraft) => {
    if (!key) return;
    try { window.localStorage.setItem(key, JSON.stringify(draft)); }
    catch { setUnsaved(previous => ({ ...previous, [key]: draft })); return; }
    if (unsaved[key]) setUnsaved(previous => {
      const next = { ...previous };
      delete next[key];
      return next;
    });
    window.dispatchEvent(new Event(emaDraftChanged));
  };
  return {
    draft: unsaved[key] ?? restored.draft,
    error: unsaved[key] ? "动态下单设置未保存。请释放浏览器存储空间后重新修改。" : restored.error,
    change,
  };
}

export function EmaOrderMenu({ compact = false, draft, onDraft, offsetUnit, draftError, indicator, open, onOpen, preview, status, blocked, active, stopState, quickStart = true, backgroundCount = 0, onMoveToBackground, stopDisabled, consequence, onEnable, onStart, onStop }: {
  compact?: boolean;
  draft: EmaOrderDraft;
  onDraft: (draft: EmaOrderDraft) => void;
  offsetUnit: EmaOrderOffsetUnit;
  draftError?: string;
  indicator: MovingAverageIndicator;
  open: boolean;
  onOpen: (open: boolean) => void;
  preview?: string;
  status?: string;
  blocked?: string;
  active: boolean;
  stopState?: "stopping" | "retry";
  quickStart?: boolean;
  backgroundCount?: number;
  onMoveToBackground?: () => void;
  stopDisabled?: boolean;
  consequence: string;
  onEnable: () => void;
  onStart: () => boolean;
  onStop: () => void;
}) {
  const id = useId();
  const toolbar = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: 12, top: 80, width: 360 });
  useEffect(() => {
    if (!open || compact) return;
    const place = () => {
      const rect = toolbar.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(360, innerWidth - 24);
      setPosition({ width, left: Math.max(12, Math.min(rect.right - width, innerWidth - width - 12)), top: Math.min(rect.bottom + 8, innerHeight - 140) });
    };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") { onOpen(false); trigger.current?.focus(); } };
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !panel.current?.contains(event.target) && !toolbar.current?.contains(event.target)) onOpen(false);
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", outside);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("pointerdown", outside);
    };
  }, [compact, onOpen, open]);
  const period = indicator.periods.includes(draft.period) ? draft.period : indicator.periods[0];
  const offsetLabel = offsetUnit === "pips" ? "偏移 pips" : "偏移价格";
  const offsetHelp = offsetUnit === "pips" ? "支持小数，例如 0.5 pips。0 表示贴着 EMA 挂单。"
    : "按图表报价填写价差，1 表示价格相差 1.00。挂单价按最小跳动取整。";
  const modeHelp = "一单模式成交即停止。持续下单在挂单全部成交后，根据 EMA 和当前报价补一笔，直到手动停止。";
  const reentryHelp = "固定间隔从上一笔全部成交开始算。每根 K 线一单按启动时的图表周期，成交当根不补单。";
  const intervalHelp = `输入 1 至 ${MAX_EMA_REENTRY_MINUTES} 分钟的整数。`;
  const body = <div className={compact ? "ema-order-form" : "indicator-popover ema-order-form"} id={id} ref={panel}
    style={compact ? undefined : { position: "fixed", ...position, maxHeight: `calc(100dvh - ${position.top + 12}px)`, overflowY: "auto" }}
    role={compact ? "region" : "dialog"} aria-label="EMA 动态下单">
    {!compact && <header><strong>EMA 动态下单</strong><button type="button" aria-label="关闭动态下单" onClick={() => { onOpen(false); trigger.current?.focus(); }}><X size={15} /></button></header>}
    <fieldset disabled={active || !indicator.enabled} className="ema-order-fields">
      <label className="ema-order-mode" title={modeHelp}>下单模式<select aria-label="下单模式" aria-describedby={`${id}-mode`} value={draft.mode ?? "single"}
        onChange={event => onDraft({ ...draft, mode: event.target.value as EmaOrderMode })}>
        <option value="single">一单模式</option><option value="continuous">持续下单</option>
      </select></label>
      <label>EMA<select aria-label="EMA 周期" value={period} onChange={event => onDraft({ ...draft, period: Number(event.target.value) })}>
        {indicator.periods.map(item => <option key={item} value={item}>{item}</option>)}
      </select></label>
      <label>方向<select aria-label="方向" value={draft.side} onChange={event => onDraft({ ...draft, side: event.target.value as EmaOrderDraft["side"] })}>
        <option value="buy">买入</option><option value="sell">卖出</option>
      </select></label>
      <label>位置<select aria-label="位置" value={draft.direction} onChange={event => onDraft({ ...draft, direction: event.target.value as EmaOrderDraft["direction"] })}>
        <option value="above">EMA 上方</option><option value="below">EMA 下方</option>
      </select></label>
      <label title={offsetHelp}>{offsetLabel}<input type="text" inputMode="decimal" maxLength={64} value={draft.offset}
        aria-describedby={`${id}-offset`} onChange={event => onDraft({ ...draft, offset: event.target.value.replace(/[,，．]/g, ".") })} /></label>
      {draft.mode === "continuous" && <>
        <label className={draft.reentryKind === "interval" ? undefined : "ema-order-mode"} title={reentryHelp}>补单频率
          <select aria-label="补单频率" aria-describedby={`${id}-reentry`} value={draft.reentryKind ?? ""}
            onChange={event => onDraft({ ...draft, reentryKind: (event.target.value || undefined) as EmaOrderDraft["reentryKind"],
              intervalMinutes: draft.intervalMinutes ?? "5" })}>
            <option value="">默认补单</option><option value="interval">固定间隔</option><option value="candle">每根 K 线一单</option>
          </select>
        </label>
        {draft.reentryKind === "interval" && <label title={intervalHelp}>间隔（分钟）
          <input aria-label="补单间隔（分钟）" aria-describedby={`${id}-interval`} type="number" min="1"
            max={MAX_EMA_REENTRY_MINUTES} step="1" value={draft.intervalMinutes ?? ""}
            onChange={event => onDraft({ ...draft, intervalMinutes: event.target.value })} />
        </label>}
      </>}
    </fieldset>
    <span id={`${id}-mode`} className="live-sr-only">{modeHelp}</span>
    <span id={`${id}-offset`} className="live-sr-only">{offsetHelp}</span>
    {draft.mode === "continuous" && <span id={`${id}-reentry`} className="live-sr-only">{reentryHelp}</span>}
    {draft.mode === "continuous" && draft.reentryKind === "interval" && <span id={`${id}-interval`} className="live-sr-only">{intervalHelp}</span>}
    {draftError && <div role="alert" className="ema-order-status">{draftError}</div>}
    {preview && <output className="ema-order-price">{preview}</output>}
    {status && <div role="status" className="ema-order-status">{status}</div>}
    {blocked && <div className="ema-order-status">{blocked}</div>}
    {(!active || onMoveToBackground) && <div className="ema-order-actions">
      {onMoveToBackground && <button type="button" className="ghost-button" title="让原挂单在切换图表或关闭网页时继续跟踪" onClick={onMoveToBackground}>转到后台</button>}
      {!active && (!indicator.enabled ? <button type="button" className="ghost-button" onClick={onEnable}>开启 EMA</button>
        : <button type="button" className="primary-button" disabled={!!blocked} onClick={onStart} aria-describedby={!blocked ? `${id}-impact` : undefined}>启动 EMA 下单</button>)}
    </div>}
    {!active && indicator.enabled && !blocked && <div id={`${id}-impact`} className="ema-order-status">{consequence}</div>}
  </div>;
  const stopping = stopState === "stopping";
  const retryStop = stopState === "retry";
  const ToggleIcon = !active ? Play : stopping ? LoaderCircle : retryStop ? RotateCcw : Pause;
  const needsSetup = !quickStart || !!draftError;
  const toggleLabel = !active ? needsSetup ? "打开 EMA 下单设置" : "快捷启动 EMA 下单"
    : stopping ? "正在撤销动态挂单" : retryStop ? "重试撤销动态挂单" : "暂停动态下单并撤单";
  const handleOrderControl = () => {
    if (active) onStop();
    else if (needsSetup || !onStart()) onOpen(true);
  };
  return <div ref={toolbar} className={compact ? "ema-order-compact" : "indicator-toolbar ema-order-toolbar"}>
    <div className="ema-order-split" role="group" aria-label="EMA 动态下单控件">
      <button ref={trigger} type="button" className={open ? "active" : ""} aria-expanded={open} aria-controls={open ? id : undefined}
        title={active ? status ?? "正在跟踪 EMA" : "打开 EMA 动态下单设置"}
        onClick={() => onOpen(!open)}><MoveUpRight size={15} aria-hidden="true" /><span>动态下单{backgroundCount > 0 ? ` · 后台 ${backgroundCount}` : ""}</span><ChevronDown size={13} aria-hidden="true" /></button>
      <button type="button" className="ema-pause-button" data-state={active ? stopState ?? "running" : "idle"}
        disabled={active && (stopping || stopDisabled)} onClick={handleOrderControl} aria-label={toggleLabel} title={toggleLabel}>
        <ToggleIcon size={15} aria-hidden="true" />
      </button>
    </div>
    {open && (compact ? body : createPortal(body, document.body))}
  </div>;
}
