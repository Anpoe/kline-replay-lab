import { useId, useMemo, useState } from "react";
import { analyzeReview, type ReviewContext } from "../reviewQuality";

import type { DeterministicReviewMetrics } from "../../../lib/reviewMetrics";
import type { ExecutionReason } from "../../../lib/executionEngine";
import { ListFilter, Settings2 } from "lucide-react";

type ReviewSummary = {
  heroLabel: string;
  heroValue: string;
  heroTone: "up" | "down";
  heroMeta: string;
  tradeWinRate: number;
  tradeMeta: string;
  submittedPlans: number;
  resultValue: string;
  resultTone: "up" | "down";
  resultMeta: string;
};

type ReviewPanelProps = ReviewContext & {
  chartError?: string;
  onPreview: (tradeId: string, point?: number) => void;
  title: string;
  summary: ReviewSummary;
  hasReviewedSession: boolean;
  reviewMetrics?: DeterministicReviewMetrics;
  metricsLoading: boolean;
  timeframe: string;
  onOpenPatternFilters: () => void;
  onOpenSettings: () => void;
  linkedDecisionLabel: (positionId: string) => string | undefined;
  onBack: () => void;
  onEvidence: (timestamp: number, label: string) => void;
  formatDate: (timestamp: number, timeframe: string) => string;
  money: (value: number) => string;
  percent: (value: number) => string;
  profitFactorLabel: (value: number | null, infinite?: boolean) => string;
  exitReasonLabel: (value: ExecutionReason | undefined) => string;
  resultWarning?: string;
};

export function ReviewPanel({
  bars, positions, spreadBps, actions, events, chartError, onPreview,
  title,
  summary,
  hasReviewedSession,
  reviewMetrics,
  metricsLoading,
  timeframe,
  onOpenPatternFilters,
  onOpenSettings,
  linkedDecisionLabel,
  onBack,
  onEvidence,
  formatDate,
  money,
  percent,
  profitFactorLabel,
  exitReasonLabel,
  resultWarning = "",
}: ReviewPanelProps) {
  const [windowSize, setWindowSize] = useState(30);
  const [side, setSide] = useState("");
  const [selected, setSelected] = useState("");
  const [focusTime, setFocusTime] = useState(0);
  const detailId = useId();
  const available = useMemo(() => new Set(bars.map(bar => bar.timestamp)), [bars]);
  const {rows, groups, exits} = useMemo(() => analyzeReview(
    (reviewMetrics?.trades ?? []).filter(t => !side || t.side === side),
    positions, bars, windowSize, spreadBps, actions, events,
  ), [reviewMetrics, positions, bars, windowSize, spreadBps, actions, events, side]);
  type ExitKey = keyof typeof exits;
  type Outcome = keyof typeof exits.loss.filters;
  const [filter, setFilter] = useState<ExitKey | "entry" | "manage" | "all">("all");
  const [outcomeKey, setOutcomeKey] = useState<Outcome | "all">("all");
  const exit = filter === "loss" || filter === "trailing" || filter === "profit" ? exits[filter] : null;
  const secondary = filter === "entry" || filter === "manage" ? groups[filter] : null;
  const visible = exit ? outcomeKey === "all" ? exit.rows : exit.filters[outcomeKey] : secondary?.matches ?? rows;
  const options: [Outcome, string][] = filter === "loss"
    ? [["returned", "回到入场价"], ["one", "达到 +1R"], ["two", "达到 +2R"], ["target", "达到止盈价"], ["missed", "未回到入场价"]]
    : [["continued", "有延续"], ["half", "再走 ≥ 0.5R"], ["one", "再走 ≥ 1R"], ["two", "再走 ≥ 2R"], ["missed", "不足 0.5R"]];
  if (exit?.filters.unavailable.length) options.push(["unavailable", "无法计算 R"]);
  function recoveryPoint(after: typeof rows[number]["after"]): [number | undefined, string] {
    if (outcomeKey === "target") return [after.targetTime, "达到止盈价"];
    if (outcomeKey !== "returned") {
      if (outcomeKey !== "one" && after.twoTime != null) return [after.twoTime, "达到 +2R"];
      if (after.oneTime != null) return [after.oneTime, "达到 +1R"];
    }
    return [after.entryTime, after.entryTime == null ? "未回到入场价" : "回到入场价"];
  }
  const current = visible.findIndex(row => row.trade.positionId === selected);
  const active = visible[current]?.trade;
  const date = (time: number) => formatDate(time, timeframe);
  const formatR = (value: number) => (value > 0 ? "+" : "") + value.toFixed(2) + "R";
  function choose(key: typeof filter) {
    setFilter(key);
    setOutcomeKey("all");
    setSelected("");
  }
  function preview(index: number, point?: number) {
    const {positionId, entryTimestamp, exitTimestamp} = visible[index].trade;
    const time = point ?? (available.has(exitTimestamp) ? exitTimestamp : entryTimestamp);
    setSelected(positionId);
    setFocusTime(time);
    onPreview(positionId, point);
    requestAnimationFrame(() => {
      const detail = document.getElementById(detailId);
      detail?.focus({preventScroll: true});
      detail?.scrollIntoView({block: "start"});
    });
  }
  return (
    <>
      <div className="page-heading">
        <div><span>REVIEW</span><h1>训练复盘</h1><p>{title}</p></div>
        {hasReviewedSession && <button className="ghost-button" onClick={onBack}>返回当前训练</button>}
      </div>
      <div className="review-utility-bar" aria-label="复盘工具">
        <div className="review-utility-copy">
          <span>REVIEW TOOLS</span>
          <strong>复盘工具</strong>
        </div>
        <div className="review-utility-actions">
          <button type="button" className="ghost-button" onClick={onOpenPatternFilters}><ListFilter size={15} />形态筛选</button>
          <button type="button" className="ghost-button" onClick={onOpenSettings}><Settings2 size={15} />设置</button>
        </div>
      </div>
      {resultWarning && <p className="rule-notice" role="alert">{resultWarning}</p>}
      {!resultWarning && <div className="review-grid">
        <div className="review-hero">
          <span>{summary.heroLabel}</span><strong className={summary.heroTone}>{summary.heroValue}</strong><small>{summary.heroMeta}</small>
        </div>
        <div className="metric-card"><span>本场按交易胜率</span><strong>{summary.tradeWinRate}%</strong><small>{summary.tradeMeta}</small></div>
        <div className="metric-card"><span>已提交计划</span><strong>{summary.submittedPlans}</strong></div>
        <div className="metric-card"><span>本场训练结果</span><strong className={summary.resultTone}>{summary.resultValue}</strong><small>{summary.resultMeta}</small></div>
      </div>}
      <article className="deterministic-review-card" aria-busy={metricsLoading}>
        <div className="quality-bar">
          <h2>交易质量分析</h2>
          <label>出场后观察
            <select value={windowSize} onChange={e => { setWindowSize(Number(e.target.value)); choose(filter); }}>
              {[10, 30, 60].map(n => <option key={n} value={n}>{n} 根</option>)}
            </select>
          </label>
        </div>
        {resultWarning ? <div className="empty-state">收益暂不可用</div>
          : metricsLoading ? <div className="empty-state" role="status">正在分析交易…</div>
          : !reviewMetrics ? <div className="empty-state">此记录未保存交易指标，请继续训练后重新保存。</div>
          : !reviewMetrics.trades.length ? <div className="empty-state">本场还没有平仓交易，平仓后可查看分析。</div>
          : <>
            {chartError && <p className="rule-notice" role="alert">图表不可用，请重新打开复盘。{chartError}</p>}
            <div className="quality-findings">
              {(Object.keys(exits) as ExitKey[]).map(key => {
                const group = exits[key];
                const loss = key === "loss";
                const hits = loss ? group.filters.returned.length : group.filters.half.length;
                const total = loss ? group.observed : group.qualified;
                const rate = total ? hits / total * 100 : 0;
                const help = group.hint + " 从出场下一根开始，只统计完整观察期。再走幅度从实际出场价算起，不计新增费用。";
                return <button key={key} type="button" title={help}
                  aria-pressed={filter === key} onClick={() => choose(filter === key ? "all" : key)}>
                  <span className="sr-only">{help}</span>
                  <span>{group.label} · {group.rows.length} 笔</span>
                  <b>{total ? rate.toFixed(1) + "%" : "—"}</b>
                  <small>{loss ? "回到入场价" : "再走 ≥ 0.5R"} · {hits} 笔</small>
                  <i><i style={{width: rate + "%"}} /></i>
                  <span>可统计 {total} 笔{group.rows.length > total && ` · 未计入 ${group.rows.length - total} 笔`}</span>
                </button>;
              })}
            </div>
            <div className="quality-options">
              {(["entry", "manage"] as const).map(key => {
                const {label, hint, matches, total} = groups[key];
                return <button key={key} title={hint} aria-pressed={filter === key}
                  onClick={() => choose(filter === key ? "all" : key)}>
                  <span className="sr-only">{hint}</span>
                  {label} · {matches.length} 笔{total ? `（${(matches.length / total * 100).toFixed(1)}%）` : " · 暂无样本"}
                </button>;
              })}
            </div>
            <div className="quality-bar">
              <h3 aria-live="polite">{exit?.label ?? secondary?.label ?? "逐笔交易"} · {visible.length} 笔
                {exit && visible.length > 0 && <span> · 净盈亏 {money(outcomeKey === "all" ? exit.net : visible.reduce((sum, row) => sum + row.trade.netPnl, 0))}</span>}
              </h3>
              <div>
                <select aria-label="交易方向" value={side} onChange={e => { setSide(e.target.value); choose(filter); }}>
                  <option value="">全部方向</option><option value="long">做多</option><option value="short">做空</option>
                </select>
                <button className="ghost-button" onClick={() => { choose("all"); setSide(""); }}>全部交易</button>
              </div>
            </div>
            {exit && <div className="quality-options" role="group" aria-label="出场后表现">
              <button aria-pressed={outcomeKey === "all"} onClick={() => choose(filter)}>组内全部 {exit.rows.length}</button>
              {options.map(([key, label]) => <button key={key} aria-pressed={outcomeKey === key}
                onClick={() => { setOutcomeKey(key); setSelected(""); }}>
                {label} · {exit.filters[key].length} 笔{key === "target" && `（设有目标 ${exit.targets} 笔）`}
              </button>)}
            </div>}
            <div className="deterministic-trades-wrap" key={filter + side + windowSize + outcomeKey}>
              <table className="orders-table deterministic-trades-table">
                <thead><tr><th>入场 → 出场</th><th>方向</th><th title="净盈亏除以初始风险，缺少初始风险时显示横线">净盈亏（R）</th><th>净盈亏金额</th><th>最大浮亏</th><th>最大浮盈</th>
                  {filter === "entry" && <th>次根浮盈亏</th>}{filter === "manage" && <th>回吐</th>}
                  <th>出场方式</th><th title="从平仓下一根开始，按原交易方向观察。再走幅度以实际出场价为基准，不含新增费用。">出场后 {windowSize} 根</th></tr></thead>
                <tbody>{visible.map((row, index) => {
                  const {trade: t, after} = row;
                  const recovery = t.exitReason === "stop_loss" && t.netPnl < 0 && filter !== "trailing";
                  const value = (r: number | undefined, amount: number) => r == null ? money(amount) : formatR(r);
                  const link = (time: number, label: string) => available.has(time)
                    ? <button className="evidence-link" onClick={() => preview(index, time)}>{label}</button> : label;
                  const [event, label] = recovery ? recoveryPoint(after) : [after.bestTime,
                    after.bestCash == null ? "缺少行情" : after.bestCash > 0
                      ? "再走 " + value(after.bestR, after.bestCash) : "未延续"];
                  const outcome = after.issue ?? label;
                  return <tr key={t.positionId} aria-selected={selected === t.positionId}
                    onClick={event => {
                      if (!(event.target as Element).closest("button")) preview(index);
                    }}>
                    <td data-label="入场 → 出场"><span>{link(t.entryTimestamp, date(t.entryTimestamp))} → {link(t.exitTimestamp, date(t.exitTimestamp))}</span></td>
                    <td data-label="方向">{t.side === "long" ? "多" : "空"}</td>
                    <td data-label="净盈亏（R）">{t.rMultiple == null ? "—" : <strong className={t.netPnl >= 0 ? "up" : "down"}>{formatR(t.rMultiple)}</strong>}</td>
                    <td data-label="净盈亏金额">
                      <button type="button" className="review-trade-amount" onClick={() => preview(index)}
                        aria-label={`${money(t.netPnl)}，查看 ${date(t.entryTimestamp)} 至 ${date(t.exitTimestamp)} 整笔交易`}>
                        <strong className={t.netPnl >= 0 ? "up" : "down"}>{money(t.netPnl)}</strong>
                      </button>
                    </td>
                    <td data-label="最大浮亏">{t.evidenceComplete ? link(t.maeTimestamp, value(t.maeR,t.mae)) : "—"}</td>
                    <td data-label="最大浮盈">{t.evidenceComplete ? link(t.mfeTimestamp, value(t.mfeR,t.mfe)) : "—"}</td>
                    {filter === "entry" && <td data-label="次根浮盈亏">{row.firstR == null ? "—" : link(t.horizons.find(h => h.bars === 1)?.timestamp ?? t.entryTimestamp, formatR(row.firstR))}</td>}
                    {filter === "manage" && <td data-label="回吐">{row.giveback == null ? "—" : formatR(row.giveback)}</td>}
                    <td data-label="出场方式">{row.moved ? "移动止损" : exitReasonLabel(t.exitReason as ExecutionReason | undefined)}</td>
                    <td data-label="出场后"><span>{event == null ? outcome : link(event, outcome)}{!after.issue && after.bestR == null && " · 缺初始风险"}</span></td>
                  </tr>;
                })}
                {!visible.length && <tr><td colSpan={filter === "entry" || filter === "manage" ? 9 : 8} className="orders-empty">没有符合条件的交易 <button className="evidence-link" onClick={() => { choose("all"); setSide(""); }}>查看全部</button></td></tr>}
                </tbody>
              </table>
            </div>
            {active && <div className="quality-detail" id={detailId} tabIndex={-1}>
              <div className="quality-bar">
                <div><button className="ghost-button" disabled={current <= 0} onClick={() => preview(current - 1)}>上一笔</button>
                  {current + 1} / {visible.length}
                  <button className="ghost-button" disabled={current + 1 >= visible.length} onClick={() => preview(current + 1)}>下一笔</button></div>
                {available.has(focusTime) ? <button className="evidence-link" onClick={() => onEvidence(focusTime, "交易")}>进入回放 · {date(focusTime)}</button> : "当前图表缺少对应 K 线"}
              </div>
              <div className="quality-facts">
                <span>{date(active.entryTimestamp)} · {active.entryPrice} → {active.exitPrice}</span>
                {active.evidenceComplete && <span>持仓 {active.holdingBars} 根</span>}
                <span>净盈亏 {money(active.netPnl)}</span><span>费用 {active.fees.toFixed(2)}</span>
                <span>计划 · {linkedDecisionLabel(active.positionId) || "未关联"}</span>
                <span>入场后{active.horizons.map(h => <span key={h.bars}>　{h.bars} 根 {h.returnPct == null ? "—" : percent(h.returnPct)}</span>)}</span>
              </div>
            </div>}
            <details className="quality-summary"><summary>本场收益与风险</summary>
            <div className="deterministic-metrics-grid">
              <div><span>期望值 / 笔</span><strong className={reviewMetrics.expectancy >= 0 ? "up" : "down"}>{money(reviewMetrics.expectancy)}</strong><small>{reviewMetrics.expectancyR == null ? "无初始止损，无法计算 R" : `${reviewMetrics.expectancyR.toFixed(2)}R`}</small></div>
              <div><span>平均 R</span><strong>{reviewMetrics.averageR == null ? "—" : `${reviewMetrics.averageR.toFixed(2)}R`}</strong><small>{reviewMetrics.rQualifiedTrades} / {reviewMetrics.closedTrades} 笔有冻结初始风险</small></div>
              <div><span>盈亏比 / PF</span><strong>{reviewMetrics.payoffRatio == null ? "—" : reviewMetrics.payoffRatio.toFixed(2)} / {profitFactorLabel(reviewMetrics.profitFactor, reviewMetrics.profitFactorInfinite)}</strong><small>平均赢 {money(reviewMetrics.averageWin)} · 平均亏 {money(-reviewMetrics.averageLoss)}</small></div>
              <div><span>最大回撤</span><strong className="down">{money(-reviewMetrics.maxDrawdown)}</strong><small>{reviewMetrics.maxDrawdownPct.toFixed(2)}% · 水下最长 {reviewMetrics.maxUnderwaterBars} 根</small></div>
              <div><span>交易成本</span><strong>{reviewMetrics.fees.toFixed(2)}</strong><small>毛盈亏 {money(reviewMetrics.grossPnl)} · 净盈亏 {money(reviewMetrics.netPnl)}</small></div>
              <div><span>最大连续亏损</span><strong>{reviewMetrics.maxConsecutiveLosses}</strong><small>按平仓先后顺序计算</small></div>
            </div>
            </details>
          </>}
      </article>
    </>
  );
}
