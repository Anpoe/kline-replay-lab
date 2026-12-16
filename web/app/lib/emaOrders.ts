import { chartOrderChoicesAtPrice } from "./chartTrading.ts";
import type { MovingAverageIndicator } from "./chartIndicators.ts";

export type EmaOrderMode = "single" | "continuous";
export type EmaReentry = { kind: "candle" } | { kind: "interval"; minutes: number };
export const MAX_EMA_REENTRY_MINUTES = 1440;

export type EmaOrderSettings = {
  period: number;
  side: "buy" | "sell";
  priceOffset: number;
  mode?: EmaOrderMode;
  reentry?: EmaReentry;
};

export type EmaOrderDraft = {
  period: number; side: EmaOrderSettings["side"]; direction: "above" | "below"; offset: string; mode?: EmaOrderMode;
  reentryKind?: EmaReentry["kind"]; intervalMinutes?: string;
};
export type EmaOrderOffsetUnit = "price" | "pips";
export type EmaOrderOffsetSpec = { unit: EmaOrderOffsetUnit; size: number; tick: number; precision: number };
export type EmaOrderBand = { period: number; priceOffset: number; tick: number; precision: number; endTimestamp?: number };

export function validEmaReentry(value: unknown): value is EmaReentry | undefined {
  if (value === undefined) return true;
  if (!value || typeof value !== "object") return false;
  const { kind, minutes } = value as { kind?: unknown; minutes?: unknown };
  return kind === "candle" || (kind === "interval" && typeof minutes === "number"
    && Number.isInteger(minutes) && minutes >= 1 && minutes <= MAX_EMA_REENTRY_MINUTES);
}

export function emaReentryDraftError(draft: EmaOrderDraft) {
  return draft.mode === "continuous" && draft.reentryKind === "interval"
    && !validEmaReentry({ kind: "interval", minutes: Number(draft.intervalMinutes) })
    ? `间隔请输入 1 至 ${MAX_EMA_REENTRY_MINUTES} 分钟的整数。` : "";
}

export function emaDraftWithRunMode(draft: EmaOrderDraft, settings: EmaOrderSettings): EmaOrderDraft {
  return { ...draft, mode: settings.mode, reentryKind: settings.reentry?.kind,
    intervalMinutes: settings.reentry?.kind === "interval" ? String(settings.reentry.minutes) : undefined };
}

export function emaReentryReady(reentry: EmaReentry | undefined, elapsedMs: number, nextCandle: boolean) {
  if (reentry?.kind === "interval") return elapsedMs >= reentry.minutes * 60000;
  return reentry?.kind !== "candle" || nextCandle;
}

export function emaReentryWaitStatus(reentry: EmaReentry | undefined) {
  return reentry?.kind === "interval" ? `挂单已成交，等待 ${reentry.minutes} 分钟间隔。` : "挂单已成交，等待下一根 K 线补单。";
}

export function emaOrderOffsetSpec(pipSize: number | undefined, tick: number, precision: number): EmaOrderOffsetSpec | null {
  if (!Number.isFinite(tick) || tick <= 0 || !Number.isInteger(precision) || precision < 0 || precision > 20) return null;
  return pipSize != null && Number.isFinite(pipSize) && pipSize > 0
    ? { unit: "pips", size: pipSize, tick, precision }
    : { unit: "price", size: 1, tick, precision };
}

export function emaSettingsFromDraft(draft: EmaOrderDraft, indicator: MovingAverageIndicator, offsetSpec: EmaOrderOffsetSpec | null): EmaOrderSettings | null {
  const period = indicator.periods.includes(draft.period) ? draft.period : indicator.periods[0];
  const offsetText = draft.offset.trim();
  const offset = Number(offsetText);
  if (!offsetSpec || !indicator.enabled || !period || !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(offsetText)
    || !Number.isFinite(offset) || offset < 0
    || emaReentryDraftError(draft)) return null;
  const distance = offset * offsetSpec.size;
  const settings: EmaOrderSettings = { period, side: draft.side, priceOffset: draft.direction === "above" ? distance : -distance, mode: draft.mode ?? "single" };
  if (settings.mode === "continuous" && draft.reentryKind) {
    settings.reentry = draft.reentryKind === "interval" ? { kind: "interval", minutes: Number(draft.intervalMinutes) } : { kind: "candle" };
  }
  return settings;
}

export function emaOrderChoice(settings: EmaOrderSettings, price: number | null, ask: number, bid: number) {
  return price == null ? undefined : chartOrderChoicesAtPrice(price, ask, bid).find(choice => choice.side === settings.side);
}

export function emaOrderPrice(ema: number | null, priceOffset: number, tick: number, precision: number) {
  if (ema == null || ![ema, priceOffset, tick].every(Number.isFinite) || ema <= 0 || tick <= 0) return null;
  if (!Number.isInteger(precision) || precision < 0 || precision > 20) return null;
  const ticks = (ema + priceOffset) / tick;
  if (!Number.isFinite(ticks)) return null;
  const rounded = (priceTicks: number) => Number((priceTicks * tick).toFixed(precision));
  let price = rounded(Math.round(ticks + Number.EPSILON * Math.abs(ticks)));
  const emaTicks = ema / tick;
  const tolerance = Number.EPSILON * Math.abs(emaTicks);
  if (priceOffset > 0 && price <= ema) price = rounded(Math.floor(emaTicks + tolerance) + 1);
  if (priceOffset < 0 && price >= ema) price = rounded(Math.ceil(emaTicks - tolerance) - 1);
  return price > 0 && Number.isFinite(price) ? price : null;
}
