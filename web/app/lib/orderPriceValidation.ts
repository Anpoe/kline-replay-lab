export function entryProtectionError(side: "buy" | "sell", price: number, stopLoss?: number | null, takeProfit?: number | null) {
  const badStop = stopLoss != null && stopLoss > 0 && (side === "buy" ? stopLoss >= price : stopLoss <= price);
  const badTarget = takeProfit != null && takeProfit > 0 && (side === "buy" ? takeProfit <= price : takeProfit >= price);
  return badStop || badTarget ? side === "buy" ? "多头止损应低于预计入场价，止盈应高于预计入场价" : "空头止损应高于预计入场价，止盈应低于预计入场价" : "";
}

export type RiskRewardDiscipline = { enabled: boolean; ratio: number };

export type RiskRewardOrderPrices = {
  side: "buy" | "sell";
  entryPrice: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  tick: number;
};

export function validRiskRewardRatio(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function riskRewardTarget(rule: RiskRewardDiscipline, prices?: RiskRewardOrderPrices): { target: number } | { message: string } {
  if (!validRiskRewardRatio(rule.ratio)) return { message: "请在交易纪律中填写有效的盈亏比。" };
  if (!prices || !Number.isFinite(prices.entryPrice) || prices.entryPrice <= 0) return { message: "请先确认有效的委托价格。" };
  const { side, entryPrice, stopLoss, tick } = prices;
  if (!Number.isFinite(tick) || tick <= 0) return { message: "品种价格单位尚未就绪，请重新读取行情后再试。" };
  const label = `${rule.ratio}:1`;
  if (stopLoss == null || !Number.isFinite(stopLoss) || stopLoss <= 0) return { message: `盈亏比 ${label}：请先设置止损价。` };
  const direction = side === "buy" ? 1 : -1;
  const risk = direction * (entryPrice - stopLoss);
  if (!(risk > 0)) return { message: entryProtectionError(side, entryPrice, stopLoss) };
  const idealTarget = entryPrice + direction * risk * rule.ratio;
  const target = Number((Math.round(idealTarget / tick) * tick).toPrecision(15));
  if (!Number.isFinite(target) || target <= 0 || direction * (target - entryPrice) <= 0) {
    return { message: `盈亏比 ${label} 无法生成有效止盈价，请调整止损价或盈亏比。` };
  }
  return { target };
}

export function resolveOrderTakeProfit(rule: RiskRewardDiscipline | undefined, prices: RiskRewardOrderPrices) {
  if (!rule?.enabled) return prices.takeProfit ?? undefined;
  const result = riskRewardTarget(rule, prices);
  return "target" in result ? result.target : undefined;
}

export function checkOrderRiskReward(rule?: RiskRewardDiscipline, prices?: RiskRewardOrderPrices, hideTargetPrice = false): { message: string } | undefined {
  if (!rule?.enabled) return;
  const result = riskRewardTarget(rule, prices);
  if ("message" in result) return result;
  const { target } = result;
  const { takeProfit, tick } = prices ?? { tick: 0 };
  const tolerance = Math.min(tick / 1000, Number.EPSILON * Math.max(target, 1) * 8);
  if (takeProfit != null && Number.isFinite(takeProfit) && Math.abs(takeProfit - target) <= tolerance) return;
  const label = `${rule.ratio}:1`;
  return { message: hideTargetPrice ? `请使用符合 ${label} 的止盈价。` : `盈亏比 ${label}：请将止盈价设为 ${target}。` };
}

export function pendingPriceError(side: "buy" | "sell", orderType: "limit" | "stop", price: number, reference: number) {
  if (!Number.isFinite(price) || price <= 0) return "请重新选择大于零的挂单价格";
  if (!Number.isFinite(reference) || reference <= 0) return "报价尚未就绪，请重新读取后重试";
  const valid = side === "buy" ? orderType === "limit" ? price < reference : price > reference : orderType === "limit" ? price > reference : price < reference;
  return valid ? "" : "挂单价格不符合所选买卖方向及限价或突破类型，请重新选择";
}
