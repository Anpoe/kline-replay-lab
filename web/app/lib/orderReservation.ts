import { estimatedBuyCashRequired, executionFee, executionPrice, executionPriceFromQuote, type ExecutionCostProfile, type OrderType } from "./executionEngine.ts";
import { isMarginEconomics, requiredMargin, type InstrumentEconomics } from "./fxTrading.ts";
import { calculateRiskSizedQuantity } from "./riskSizing.ts";

export function calculateOrderReservation(side: "buy" | "sell", type: OrderType, price: number, qty: number, profile: Partial<ExecutionCostProfile>, economics?: InstrumentEconomics) {
  const marginMode = isMarginEconomics(economics);
  const execution = marginMode && type !== "market" ? executionPriceFromQuote(side, price, profile) : executionPrice(side, price, profile, economics);
  const fee = executionFee(execution, qty, profile, economics);
  const margin = requiredMargin(execution, qty, economics);
  return { entryFee: fee, requiredOrderMargin: margin,
    reservedMargin: marginMode ? Number(margin) + fee : 0,
    reservedCash: !marginMode && side === "buy" ? estimatedBuyCashRequired(price, qty, profile, economics) : 0 };
}

export function resizeRiskSizedPendingOrder<T extends {
  side: "buy" | "sell"; qty: number; orderType?: OrderType; triggerPrice?: number; stopLoss?: number;
  sizingMode?: string; riskBudget?: number; riskPercent?: number; filledQty?: number; originalQty?: number;
  reservedCash?: number; reservedMargin?: number;
}>(order: T, options: {
  minimumQuantity: number; quantityStep: number; buyingPower: number; balance: number; capitalMode: boolean;
  profile: Partial<ExecutionCostProfile>; economics?: InstrumentEconomics; resizeRisk?: boolean;
}): T {
  if ((order.orderType !== "limit" && order.orderType !== "stop") || !order.triggerPrice) return order;
  const { capitalMode, economics, profile } = options;
  const marginMode = isMarginEconomics(economics);
  const available = options.buyingPower + (order.reservedMargin ?? 0) + (order.reservedCash ?? 0);
  let revised = order;
  if (order.sizingMode === "risk-percent" && options.resizeRisk !== false) {
    if (!(Number(order.stopLoss) > 0)) throw new Error("按风险下单的挂单需要保留止损价");
    if (!(Number(order.filledQty) > 0)) {
      const savedBudget = Number(order.riskBudget);
      const sizing = calculateRiskSizedQuantity({
        side: order.side, entryRawPrice: order.triggerPrice, entryPriceBasis: "quote", stopLoss: Number(order.stopLoss),
        equity: savedBudget > 0 ? savedBudget : options.balance, riskPercent: savedBudget > 0 ? 100 : order.riskPercent ?? 0,
        minimumQuantity: options.minimumQuantity, quantityStep: options.quantityStep, profile, instrumentEconomics: economics,
        availableCash: capitalMode && !marginMode ? available : undefined,
        availableMargin: capitalMode && marginMode ? available : undefined,
      });
      if (!sizing?.quantity) throw new Error("当前风险预算或可用资金不足以满足最小下单数量");
      revised = { ...order, qty: sizing.quantity, originalQty: sizing.quantity, riskBudget: sizing.riskBudget };
    }
  }
  const reservation = calculateOrderReservation(order.side, order.orderType, order.triggerPrice, revised.qty, profile, economics);
  if (marginMode && (reservation.requiredOrderMargin == null || !Number.isFinite(reservation.entryFee))) throw new Error("无法换算账户币种，请检查换算设置");
  if (capitalMode && (marginMode ? reservation.reservedMargin : reservation.reservedCash) > available + 0.000001) {
    throw new Error("当前可用资金不足以修改挂单");
  }
  return { ...revised, reservedCash: reservation.reservedCash, reservedMargin: reservation.reservedMargin || undefined };
}
