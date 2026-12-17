import { accountPnl, sourceQuotePrice } from "../../lib/fxTrading.ts";
import type { DeterministicTradeMetric, ReviewCandle, ReviewPosition } from "../../lib/reviewMetrics.ts";

export type ReviewContext = {
  positions: ReviewPosition[];
  bars: ReviewCandle[];
  actions: readonly { barTimestamp: number }[];
  spreadBps: number;
  events: readonly {type: string; barTimestamp?: number; payload?: Record<string, unknown>}[];
};

type Observation = {
  issue?: string;
  bestCash?: number;
  bestR?: number;
  oneTime?: number;
  twoTime?: number;
  bestTime?: number;
  targetTime?: number;
  entryTime?: number;
  hasTarget?: boolean;
};

function observe(trade: DeterministicTradeMetric, position: ReviewPosition | undefined,
  bars: ReviewCandle[], exit: number, windowSize: number, spread: number, actions: ReviewContext["actions"]): Observation {
  if (!trade.evidenceComplete || !position || exit < 0) return { issue: "缺少行情或仓位" };
  if (trade.intrabarAmbiguous) return { issue: "止损止盈同根冲突" };
  const end = bars[exit + windowSize];
  if (!end) return { issue: `仅 ${bars.length - exit - 1} / ${windowSize} 根` };
  if (actions.some(a => a.barTimestamp > trade.exitTimestamp && a.barTimestamp <= end.timestamp)) {
    return { issue: "观察期跨权息日" };
  }
  const long = trade.side === "long";
  const target = position.takeProfit;
  const result: Observation = { hasTarget: target != null && target > 0 };
  for (let i = exit + 1; i <= exit + windowSize; i++) {
    const bar = bars[i];
    const price = long ? bar.high : bar.low;
    const quote = sourceQuotePrice(long ? "sell" : "buy", price, spread, position.instrumentEconomics);
    if (long ? quote >= trade.entryPrice : quote <= trade.entryPrice) result.entryTime ??= bar.timestamp;
    const trigger = position.instrumentEconomics?.quoteBasis === "bid" ? quote : price;
    if (result.hasTarget && target != null && (long ? trigger >= target : trigger <= target)) result.targetTime ??= bar.timestamp;
    const gain = accountPnl(trade.exitPrice, quote, trade.qty, trade.side, position.instrumentEconomics);
    if (gain == null || !Number.isFinite(gain)) return { issue: "缺少换算数据" };
    if (gain > (result.bestCash ?? 0)) {
      result.bestCash = gain;
      result.bestTime = bar.timestamp;
    } else result.bestCash ??= 0;
    if (!trade.initialRisk) continue;
    result.bestR = result.bestCash / trade.initialRisk;
    // Recovery after a loss is measured from entry. Continuation is measured from the fill.
    if (trade.exitReason === "stop_loss" && trade.netPnl < 0) {
      const pnl = accountPnl(trade.entryPrice, quote, trade.qty, trade.side, position.instrumentEconomics);
      if (pnl == null || !Number.isFinite(pnl)) return { issue: "缺少换算数据" };
      if (pnl >= trade.initialRisk) result.oneTime ??= bar.timestamp;
      if (pnl >= 2 * trade.initialRisk) result.twoTime ??= bar.timestamp;
    }
  }
  return result;
}

export function analyzeReview(trades: DeterministicTradeMetric[], positions: ReviewPosition[], bars: ReviewCandle[],
  windowSize: number, spread: number, actions: ReviewContext["actions"], events: ReviewContext["events"] = []) {
  const moves = new Map<string, number[]>();
  for (const {type, barTimestamp, payload} of events) {
    if (type !== "trailing_stop_moved" || barTimestamp == null || !payload) continue;
    const {positionId, previousPrice, nextPrice} = payload;
    if (typeof positionId !== "string" || typeof previousPrice !== "number" || typeof nextPrice !== "number"
      || !(previousPrice > 0 && nextPrice > 0) || previousPrice === nextPrice) continue;
    const times = moves.get(positionId) ?? [];
    times.push(barTimestamp);
    moves.set(positionId, times);
  }
  const byId = new Map(positions.map(p => [p.id, p]));
  const indices = new Map(bars.map((bar, index) => [bar.timestamp, index]));
  const rows = trades.map(trade => {
    const after = observe(trade, byId.get(trade.positionId), bars, indices.get(trade.exitTimestamp) ?? -1, windowSize, spread, actions);
    const reliable = trade.evidenceComplete && !trade.intrabarAmbiguous && trade.initialRisk;
    const first = trade.horizons.find(h => h.bars === 1 && h.timestamp != null && h.timestamp < trade.exitTimestamp);
    const firstR = reliable && first?.pnl != null ? first.pnl / reliable : undefined;
    const giveback = reliable && trade.mfe > 0 ? Math.max(0, trade.mfe - trade.grossPnl) / reliable : undefined;
    const originalId = trade.positionId.split(":partial:")[0];
    const moved = trade.exitReason === "stop_loss" && !!moves.get(originalId)?.some(
      time => time >= trade.entryTimestamp && time <= trade.exitTimestamp);
    return { trade, after, firstR, giveback, moved };
  });
  function group(label: string, hint: string, check: (row: typeof rows[number]) => boolean | undefined) {
    let total = 0;
    const matches = rows.filter(row => {
      const hit = check(row);
      if (hit != null) total++;
      return hit;
    });
    return { label, hint, total, matches };
  }
  const groups = {
    entry: group("入场次根浮亏 ≥ 0.25R", "入场后下一根收盘时仍持仓，且浮亏至少为初始风险四分之一。", ({firstR}) =>
      firstR == null ? undefined : firstR <= -0.25),
    manage: group("浮盈回吐 ≥ 0.5R", "曾有浮盈的交易中，最大浮盈减平仓毛盈亏达到半份初始风险的笔数。", ({giveback}) =>
      giveback == null ? undefined : giveback >= 0.5),
  };
  function exitGroup(label: string, hint: string, subset: typeof rows, recovery = false) {
    const valid = subset.filter(row => row.after.bestR != null);
    const filters = {
      returned: subset.filter(row => row.after.entryTime != null),
      one: valid.filter(({after}) => recovery ? after.oneTime != null : after.bestR! >= 1),
      two: valid.filter(({after}) => recovery ? after.twoTime != null : after.bestR! >= 2),
      half: valid.filter(({after}) => after.bestR! >= 0.5),
      missed: recovery ? subset.filter(({after}) => !after.issue && after.entryTime == null)
        : valid.filter(({after}) => after.bestR! < 0.5),
      continued: subset.filter(({after}) => after.bestCash != null && after.bestCash > 0),
      unavailable: subset.filter(row => row.after.bestR == null),
      target: subset.filter(row => row.after.targetTime != null),
    };
    return {
      label, hint, rows: subset, filters, qualified: valid.length,
      targets: subset.filter(row => row.after.hasTarget).length,
      observed: subset.filter(row => !row.after.issue).length,
      net: subset.reduce((sum, row) => sum + row.trade.netPnl, 0),
    };
  }
  const exits = {
    loss: exitGroup("亏损止损", "止损出场且净亏损。按原方向从入场价计算，达到 1R 或 2R 无需设置止盈价。",
      rows.filter(({trade}) => trade.exitReason === "stop_loss" && trade.netPnl < 0), true),
    trailing: exitGroup("移动止损", "持仓中调整过已有止损价，最终止损出场。净盈亏按实际成交统计，亏损单也计入亏损止损。",
      rows.filter(row => row.moved)),
    profit: exitGroup("固定止盈", "由止盈价触发平仓，按出场时生效的目标价归类。",
      rows.filter(({trade}) => trade.exitReason === "take_profit")),
  };
  return { rows, groups, exits };
}
