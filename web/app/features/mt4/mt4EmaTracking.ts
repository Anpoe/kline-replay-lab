import { MAX_MOVING_AVERAGE_PERIOD, MIN_MOVING_AVERAGE_PERIOD } from "../../lib/chartIndicators.ts";
import type { EmaOrderSettings } from "../../lib/emaOrders.ts";
import type { Mt4Order } from "./mt4Contracts.ts";
import { pendingOrderIdentity } from "./mt4Protection.mjs";

export type Mt4EmaTracking = {
  timeframe: number;
  settings: EmaOrderSettings;
  lastCandle: number;
  price: number;
  orderType: "limit" | "stop";
  ticket?: number;
  identity?: string;
  command?: { id: string; type: "open" | "protect" | "cancel"; submittedAt: number };
  status?: string;
  stopRequested?: boolean;
};

export function mt4EmaTrackingKey(accountKey: string, symbol: string) {
  return accountKey && symbol ? `kline.mt4.ema-tracking.v1:${JSON.stringify([accountKey, symbol])}` : "";
}

export function parseMt4EmaTracking(raw: string | null): Mt4EmaTracking | null {
  if (!raw) return null;
  try {
    const run = JSON.parse(raw) as Mt4EmaTracking | null;
    if (!run || ![1, 5, 15, 30, 60, 240, 1440, 10080, 43200].includes(run.timeframe)
      || !Number.isFinite(run.lastCandle) || run.lastCandle <= 0 || !Number.isFinite(run.price) || run.price <= 0
      || (run.orderType !== "limit" && run.orderType !== "stop") || !run.settings
      || !Number.isInteger(run.settings.period) || run.settings.period < MIN_MOVING_AVERAGE_PERIOD || run.settings.period > MAX_MOVING_AVERAGE_PERIOD
      || (run.settings.side !== "buy" && run.settings.side !== "sell") || !Number.isFinite(run.settings.priceOffset)) return null;
    if (run.ticket !== undefined && (!Number.isSafeInteger(run.ticket) || run.ticket < 1 || !run.identity?.startsWith(`${run.ticket}:`))) return null;
    if (run.command && (typeof run.command.id !== "string" || !run.command.id
      || !["open", "protect", "cancel"].includes(run.command.type)
      || !Number.isFinite(run.command.submittedAt) || run.command.submittedAt <= 0)) return null;
    if ((run.status !== undefined && typeof run.status !== "string")
      || (run.stopRequested !== undefined && typeof run.stopRequested !== "boolean")) return null;
    return run.ticket || run.command?.type === "open" ? run : null;
  } catch { return null; }
}

export function mt4EmaOrderMatch(run: Mt4EmaTracking, order: Mt4Order | undefined) {
  if (!order || (run.ticket != null && order.ticket !== run.ticket)) return undefined;
  const side = run.settings.side === "buy" ? 0 : 1;
  if (order.type === side) return "filled";
  const pendingType = (run.orderType === "limit" ? 2 : 4) + side;
  if (order.type !== pendingType || (run.identity && pendingOrderIdentity(order) !== run.identity)) return undefined;
  return order.closeTime > 0 ? "cancelled" : "pending";
}
