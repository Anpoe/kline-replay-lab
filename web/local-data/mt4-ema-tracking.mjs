import { calculateLatestEma, updateEma, MAX_MOVING_AVERAGE_PERIOD, MIN_MOVING_AVERAGE_PERIOD } from "../app/lib/chartIndicators.ts";
import { emaOrderChoice, emaOrderPrice, emaReentryWaitStatus } from "../app/lib/emaOrders.ts";
import { evaluateDisciplineGate } from "../app/features/sop/sopController.ts";
import { mt4EmaOrderMatch } from "../app/features/mt4/mt4EmaTracking.ts";
import { pendingOrderIdentity } from "../app/features/mt4/mt4Protection.mjs";
import { resolveOrderTakeProfit } from "../app/lib/orderPriceValidation.ts";

export const emaSampleBatchSize = 4;
export const emaSampleBarLimit = 1600;

export function validEmaStart(input, command, selection, symbol, serverTimestamp) {
  return input && command?.type === "open" && (command.orderType === "limit" || command.orderType === "stop")
    && (command.side === "buy" || command.side === "sell") && command.symbol === selection.symbol
    && input.timeframe === selection.timeframe && input.settings?.side === command.side
    && Number.isInteger(input.settings.period) && input.settings.period >= MIN_MOVING_AVERAGE_PERIOD
    && input.settings.period <= MAX_MOVING_AVERAGE_PERIOD && Number.isFinite(input.settings.priceOffset)
    && symbol && emaOrderPrice(input.ema, input.settings.priceOffset, symbol.tickSize || symbol.point, symbol.digits) === command.price
    && Number.isSafeInteger(input.lastCandle) && input.lastCandle > 0 && input.lastCandle < serverTimestamp;
}

export function emaTrackedOrder(run, orders) {
  return orders.find(order => order.ticket === run.ticket && order.symbol === run.symbol && mt4EmaOrderMatch(run, order) === "pending");
}

export function emaRenewalCommand(run, price, symbol, id, submittedTakeProfit) {
  const choice = emaOrderChoice(run.settings, price, symbol.ask, symbol.bid);
  if (!choice) return null;
  const entry = run.entry;
  const orderPrices = { side: choice.side, entryPrice: price, stopLoss: entry.stopLoss, takeProfit: entry.takeProfit, tick: symbol.tickSize || symbol.point };
  const takeProfit = submittedTakeProfit ?? resolveOrderTakeProfit(entry.discipline?.riskRewardDiscipline, orderPrices) ?? 0;
  if (entry.discipline) {
    const input = entry.discipline;
    const risk = entry.stopLoss > 0 ? Math.abs(price - entry.stopLoss) : 0;
    const reward = takeProfit > 0 ? Math.abs(takeProfit - price) : 0;
    const gate = evaluateDisciplineGate({
      ...input,
      instrument: { ...input.instrument, entryPrice: price },
      orderPrices: { ...orderPrices, takeProfit },
      riskReward: risk > 0 && reward > 0 ? reward / risk : undefined,
    });
    if (!gate.allowed) return { error: gate.checks.filter(check => check.status === "blocked").map(check => check.message).join("；") };
  }
  return { command: { id, accountKey: run.accountKey, symbol: run.symbol, type: "open", ...choice,
    lots: entry.lots, stopLoss: entry.stopLoss, takeProfit, slippage: entry.slippage, price,
    ...(entry.sizingMode === "risk-percent" ? { sizingMode: entry.sizingMode, riskPercent: entry.riskPercent } : {}) } };
}

export function reconcileEmaTracking(run, snapshot, command, now) {
  if (run.finished) return;
  const ticket = run.ticket ?? (command?.status === "succeeded" ? command.ticket : undefined);
  const live = snapshot.orders.find(order => order.ticket === ticket && order.symbol === run.symbol);
  const history = snapshot.history.find(order => order.ticket === ticket && order.symbol === run.symbol);
  const match = mt4EmaOrderMatch(run, live ?? history);
  if (run.entry?.discipline?.riskRewardDiscipline?.enabled && (match === "pending" || match === "filled")) {
    const order = live ?? history;
    Object.assign(run.entry, { stopLoss: order.stopLoss, takeProfit: order.takeProfit });
  }
  const cancelled = match === "cancelled" || (!live && snapshot.orders.length === snapshot.orderCount
    && run.command?.type === "cancel" && command?.status === "succeeded");
  const openingFailed = run.command?.type === "open" && ["failed", "cancelled"].includes(command?.status);
  if (match === "filled" && run.settings.mode === "continuous" && run.entry && !run.stopRequested) {
    run.ticket = undefined;
    run.identity = undefined;
    run.command = undefined;
    run.cancelRequested = false;
    run.resumePending = false;
    run.waitingSince = (snapshot.capturedAt + (snapshot.serverUtcOffset ?? 0)) * 1000;
    run.waitingSinceUtc = snapshot.capturedAt * 1000;
    run.lastRenewalCandle = undefined;
    run.status = run.pauseRequested ? "原挂单已成交，补单已暂停。" : emaReentryWaitStatus(run.settings.reentry);
  } else if (match === "filled") {
    run.finished = true;
    run.status = "动态挂单已成交，跟踪已停止。";
  } else if (run.stopRequested && (cancelled || openingFailed)) {
    run.finished = true;
    run.status = ticket ? "已停止跟踪并撤单。" : "开仓未完成，跟踪已结束。";
  } else if (run.pauseRequested && (cancelled || openingFailed)) {
    run.ticket = undefined;
    run.identity = undefined;
    run.command = undefined;
    run.cancelRequested = false;
    run.status = ticket ? "已暂停，当前挂单已撤销。" : "已暂停下单。";
  } else if (match === "cancelled") {
    run.finished = true;
    run.status = "原挂单已撤销，跟踪已结束。";
  } else if (command?.status === "succeeded" && run.command.type === "open" && live && match === "pending") {
    run.ticket = live.ticket;
    run.identity = pendingOrderIdentity(live);
    run.command = undefined;
    run.waitingSince = undefined;
    run.waitingSinceUtc = undefined;
    run.lastRenewalCandle = undefined;
    run.resumePending = false;
    run.status = undefined;
  } else if (command?.status === "succeeded" && run.command.type === "protect" && live && match === "pending" && (live.openPrice === command.price || now - (command.updatedAt ?? now) > 12000)) {
    run.command = undefined;
    run.status = undefined;
  } else if (["failed", "cancelled", "resolved"].includes(command?.status)) {
    if (run.command.type === "open" && command.status === "resolved") {
      run.status = "开仓结果待核对，请检查 MT4 的订单记录。";
      return;
    }
    if (run.command.type === "open" && run.waitingSince == null && !run.resumePending) run.finished = true;
    if (run.command.type === "cancel") run.cancelRequested = false;
    run.command = undefined;
    run.status = command.error || "MT4 指令未完成，请核对后重试。";
  }
  if (live && match === "pending") run.price = live.openPrice;
  if (run.finished) run.command = undefined;
}

export function emaBackgroundTarget(run, sample, symbol) {
  const period = run.settings.period;
  if (!sample.closes.length || (sample.baseTimestamp && (sample.baseTimestamp !== run.lastCandle || !Number.isFinite(run.ema)))) return null;
  const ema = sample.baseTimestamp
    ? sample.closes.reduce((previous, close) => updateEma(previous, close, period), run.ema)
    : calculateLatestEma(sample.closes.map(close => ({ close })), period);
  const price = emaOrderPrice(ema, run.settings.priceOffset, symbol.tickSize || symbol.point, symbol.digits);
  return price == null ? null : { ema, price };
}
