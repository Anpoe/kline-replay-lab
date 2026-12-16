import { MAX_MOVING_AVERAGE_PERIOD, MIN_MOVING_AVERAGE_PERIOD } from "./chartIndicators.ts";
import type { EmaOrderDraft, EmaOrderOffsetUnit } from "./emaOrders.ts";

export function emaOrderDraftKey(scope: readonly string[], unit: EmaOrderOffsetUnit) {
  return scope.length && scope.every(Boolean) ? `kline.ema-order.v1:${JSON.stringify([...scope, unit])}` : "";
}

export function parseEmaOrderDraft(stored: string | null, unit: EmaOrderOffsetUnit): { draft: EmaOrderDraft; error: string } {
  const fallback: EmaOrderDraft = { period: 20, side: "buy", direction: "below", offset: unit === "pips" ? "2" : "1" };
  if (stored == null) return { draft: fallback, error: "" };
  try {
    const draft = JSON.parse(stored) as Partial<EmaOrderDraft> | null;
    if (draft && typeof draft.period === "number" && Number.isInteger(draft.period)
      && draft.period >= MIN_MOVING_AVERAGE_PERIOD && draft.period <= MAX_MOVING_AVERAGE_PERIOD
      && (draft.side === "buy" || draft.side === "sell") && (draft.direction === "above" || draft.direction === "below")
      && typeof draft.offset === "string" && draft.offset.length <= 64
      && (draft.mode == null || draft.mode === "single" || draft.mode === "continuous")
      && (draft.reentryKind == null || draft.reentryKind === "candle" || draft.reentryKind === "interval")
      && (draft.intervalMinutes == null || (typeof draft.intervalMinutes === "string" && draft.intervalMinutes.length <= 16))) {
      return { draft: { period: draft.period, side: draft.side, direction: draft.direction, offset: draft.offset,
        ...(draft.mode ? { mode: draft.mode } : {}), ...(draft.reentryKind ? { reentryKind: draft.reentryKind } : {}),
        ...(draft.intervalMinutes != null ? { intervalMinutes: draft.intervalMinutes } : {}) }, error: "" };
    }
  } catch {}
  return { draft: fallback, error: "动态下单设置未能读取。修改后可重新保存。" };
}
