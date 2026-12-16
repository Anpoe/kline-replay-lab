"use client";
import { createPortal } from "react-dom";
import { floatingBars } from "./floatingBars";
import { useId, type ReactNode } from "react";
import { MousePointer2, Pencil, TrendingDown, TrendingUp, X } from "lucide-react";

type Choice = { value: string; label: string; disabled?: boolean };

export function OrderProtectionPrice({ label, value, prefix, disabled, onEdit, onClear }: {
  label: string; value?: string; prefix?: string; disabled?: boolean;
  onEdit?: (button: HTMLButtonElement) => void; onClear: () => void;
}) {
  return <span className="order-protection-price">{prefix && <span>{prefix}</span>}{onEdit
    ? <button type="button" className="mt4-protection-price" aria-label={label + "，点击图表选价"} title="点击图表修改保护价" disabled={disabled} onClick={event => onEdit(event.currentTarget)}><span>{value || "—"}</span><Pencil size={11} aria-hidden="true" /></button>
    : <span>{value || "—"}</span>}{value && <button type="button" className="order-protection-clear" aria-label={`删除${label}`} title={`删除${label}，保留另一侧保护价`} disabled={disabled} onClick={onClear}><X size={12} aria-hidden="true" /></button>}</span>;
}
export type OrderPricePickerProps = {
  label: string; value: string; inheritedValue?: string; selected: boolean; disabled?: boolean; title: string;
  pickLabel: string; clearLabel: string; onPick: () => void; onClear: () => void;
};
export function OrderPricePicker({ label, value, inheritedValue, selected, disabled, title, pickLabel, clearLabel, onPick, onClear }: OrderPricePickerProps) {
  const descriptionId = useId();
  const inheritedPrices = !value ? inheritedValue?.split(" / ") : undefined;
  const hasBothSides = inheritedPrices?.length === 2;
  return <label>{label}<span className="protection-picker-control">
    <button type="button" aria-label={pickLabel} aria-describedby={inheritedValue ? descriptionId : undefined} aria-pressed={selected} disabled={disabled} className={selected ? "active" : ""} data-stop-sides={hasBothSides || undefined} title={inheritedValue ? `${inheritedValue} · ${title}` : title} onClick={onPick}>
      {hasBothSides ? inheritedPrices.map(price => <span key={price}>{price}</span>) : value || inheritedValue || "点击图表选价"}
    </button>
    {value && <button type="button" aria-label={clearLabel} className="clear" title="清除价格" onClick={onClear}><X size={11} /></button>}
  </span>{inheritedValue && <span id={descriptionId} className="live-sr-only">{inheritedValue}</span>}</label>;
}
export function OrderPriceInput({ label, inputLabel, value, step, selected, disabled, pickDisabled, pickLabel, compact = false, placeholder, description, onChange, onPick }: {
  label: string; inputLabel: string; value: string; step?: number; selected: boolean; disabled?: boolean; pickDisabled?: boolean;
  pickLabel: string; compact?: boolean; placeholder?: string; description?: string; onChange: (value: string) => void; onPick: () => void;
}) {
  const descriptionId = useId();
  return <label>{label}<span className={`entry-trigger-control${compact ? " compact" : ""}`}><input type="number" min={0} value={value} step={step} disabled={disabled} placeholder={placeholder} onChange={e => onChange(e.target.value)} aria-label={inputLabel} aria-describedby={description ? descriptionId : undefined} title={description} /><button type="button" disabled={disabled || pickDisabled} aria-label={pickLabel} aria-pressed={selected} className={selected ? "active" : ""} title={pickLabel} onClick={onPick}><MousePointer2 size={13} />{!compact && "图表"}</button></span>{description && <span id={descriptionId} className="live-sr-only">{description}</span>}</label>;
}
export type AutomaticTargetPrices = { buy?: string; sell?: string };

export function AutomaticOrderTarget({ buy, sell, row }: AutomaticTargetPrices & { row?: number }) {
  const descriptionId = useId();
  const value = buy && sell && buy !== sell ? `多 ${buy} / 空 ${sell}` : buy ?? sell ?? "";
  const description = "按委托参考价、止损价和目标盈亏比自动计算";
  return <label>{row == null ? "自动止盈" : null}<span className={`entry-trigger-control${row == null ? "" : " compact"}`}>
    <input type="text" readOnly value={value} placeholder="—" aria-label={row == null ? "自动止盈" : `第 ${row} 笔自动止盈`} aria-describedby={descriptionId} title={value ? `${value} · ${description}` : description} />
    <span id={descriptionId} className="live-sr-only">{description}</span>
  </span></label>;
}

export function OrderEntryControls({ sizing, order, riskField, gap, thresholdField, entryField, stop, target, automaticTarget, extra, footer, info }: {
  sizing: { market?: string; value: string; options: readonly Choice[]; onChange: (value: string) => void };
  order: { value: string; options: readonly Choice[]; onChange: (value: string) => void };
  riskField?: ReactNode;
  gap: { mode: "off" | "high" | "low"; disabled?: boolean; title: string; onChange: () => void };
  thresholdField?: ReactNode; entryField?: ReactNode; stop?: OrderPricePickerProps; target?: OrderPricePickerProps;
  automaticTarget?: AutomaticTargetPrices;
  extra?: ReactNode; footer?: ReactNode; info?: string;
}) {
  return <div className="execution-order-controls" data-shared-order-controls>
    <label>下单方式{sizing.market && " · " + sizing.market}<select aria-label="下单方式" value={sizing.value} onChange={e => sizing.onChange(e.target.value)}>{sizing.options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select></label>
    {riskField}
    <label>开仓委托<select aria-label="开仓委托类型" value={order.value} onChange={e => order.onChange(e.target.value)}>{order.options.map(option => <option key={option.value} value={option.value} disabled={option.disabled}>{option.label}</option>)}</select></label>
    <label>跳空不买<button type="button" className={`opening-gap-mode-button ${gap.mode}`} disabled={gap.disabled} aria-label="跳空不买模式" aria-pressed={gap.mode !== "off"} title={gap.title} onClick={gap.onChange}>{gap.mode === "low" ? "低开不买" : "高开不买"}</button></label>
    {thresholdField}{entryField}{stop && <OrderPricePicker {...stop} />}{automaticTarget ? <AutomaticOrderTarget {...automaticTarget} /> : target && <OrderPricePicker {...target} />}{extra}{info && <small tabIndex={0} title={info} aria-label={info}>成交规则</small>}{footer}
  </div>;
}
type Action = { disabled: boolean; title?: string; label: string; mobileLabel: string; onClick: () => void };
export function OrderEntryActions({ quantity, sell, buy, children, floatingHost }: { floatingHost?: HTMLElement | null; quantity: ReactNode; sell: Action; buy: Action; children?: ReactNode }) {
  const actions = <div className="order-entry" data-shared-order-actions ref={floatingHost ? floatingBars["quick-order"] : undefined}>
    {quantity}
    <button type="button" className="sell-button" disabled={sell.disabled} title={sell.title} onClick={sell.onClick}><TrendingDown size={16} /><span className="desktop-order-label">{sell.label}</span><span className="mobile-order-label">{sell.mobileLabel}</span></button>
    <button type="button" className="buy-button" disabled={buy.disabled} title={buy.title} onClick={buy.onClick}><TrendingUp size={16} /><span className="desktop-order-label">{buy.label}</span><span className="mobile-order-label">{buy.mobileLabel}</span></button>
    {!floatingHost && children}
  </div>;
  return floatingHost ? createPortal(actions, floatingHost) : actions;
}
