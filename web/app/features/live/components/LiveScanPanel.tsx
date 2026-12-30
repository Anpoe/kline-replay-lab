import { Activity, RotateCcw, X } from "lucide-react";
import type { PatternPreset } from "../../../lib/patternFilters";
import type {
  LiveScanMarket,
  LiveScanResponse,
  LiveScanSort,
} from "../liveScanContracts";

type LiveScanPanelProps = {
  market: LiveScanMarket;
  presets: readonly PatternPreset[];
  presetIds: readonly string[];
  minPrice: string;
  maxPrice: string;
  minVolume: string;
  minChangePct: string;
  maxChangePct: string;
  excludeLimitUp: boolean;
  lookbackDays: number;
  sort: LiveScanSort;
  limit: number;
  status: string;
  error: string;
  running: boolean;
  data: LiveScanResponse | null;
  onClose: () => void;
  onMarketChange: (market: LiveScanMarket) => void;
  onTogglePreset: (presetId: string) => void;
  onClearPresets: () => void;
  onMinPriceChange: (value: string) => void;
  onMaxPriceChange: (value: string) => void;
  onMinVolumeChange: (value: string) => void;
  onMinChangePctChange: (value: string) => void;
  onMaxChangePctChange: (value: string) => void;
  onExcludeLimitUpChange: (value: boolean) => void;
  onLookbackDaysChange: (value: number) => void;
  onSortChange: (sort: LiveScanSort) => void;
  onLimitChange: (limit: number) => void;
  onStart: (skipUpdate: boolean) => void;
  onRestore: () => void;
  onSelectResult: (resultIndex: number) => void;
};

export function LiveScanPanel({
  market,
  presets,
  presetIds,
  minPrice,
  maxPrice,
  minVolume,
  minChangePct,
  maxChangePct,
  excludeLimitUp,
  lookbackDays,
  sort,
  limit,
  status,
  error,
  running,
  data,
  onClose,
  onMarketChange,
  onTogglePreset,
  onClearPresets,
  onMinPriceChange,
  onMaxPriceChange,
  onMinVolumeChange,
  onMinChangePctChange,
  onMaxChangePctChange,
  onExcludeLimitUpChange,
  onLookbackDaysChange,
  onSortChange,
  onLimitChange,
  onStart,
  onRestore,
  onSelectResult,
}: LiveScanPanelProps) {
  return (
    <div className="task-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !running) onClose();
    }}>
      <section className="task-modal live-scan-modal" role="dialog" aria-modal="true" aria-labelledby="live-scan-title">
        <div className="task-modal-head">
          <div>
            <span>LIVE MARKET SCREENER</span>
            <h2 id="live-scan-title">实时筛选</h2>
            <p>在回看范围内，任一交易日同时满足所选条件即可入选；打开结果后可继续观察最新日线。</p>
          </div>
          <button aria-label="关闭实时筛选" disabled={running} onClick={onClose}><X size={19} /></button>
        </div>

        <div className="live-scan-market" role="group" aria-label="筛选市场">
          {(["CN", "US"] as LiveScanMarket[]).map((value) => (
            <button key={value} className={market === value ? "active" : ""} onClick={() => onMarketChange(value)}>
              {value === "CN" ? "A 股" : "美股"}<small>{value === "CN" ? "正式日线 / 盘中快照" : "Alpaca 已收盘日线"}</small>
            </button>
          ))}
        </div>

        <fieldset className="task-pattern-filter">
          <legend>筛选形态（可选，多个形态任一命中）</legend>
          <div className="task-pattern-head">
            <span>{presetIds.length ? `已选择 ${presetIds.length} 个形态` : "不选择形态时仅使用价格和流动性条件"}</span>
            {presetIds.length > 0 && <button type="button" onClick={onClearPresets}>清除形态</button>}
          </div>
          <div className="task-pattern-options">
            {presets.map((preset) => {
              const selected = presetIds.includes(preset.id);
              return <button type="button" key={preset.id} className={selected ? "active" : ""} title={preset.description} onClick={() => onTogglePreset(preset.id)}>{selected ? "✓ " : "+ "}{preset.name}</button>;
            })}
          </div>
        </fieldset>

        <div className="live-scan-filter-grid">
          <label title="回看最近 1–60 个交易日，包含最近一个已收盘交易日；任一天同时满足筛选条件即可入选。">回看交易日<input type="number" min="1" max="60" step="1" aria-label="回看交易日，范围为 1–60 个交易日，包含最近一个已收盘交易日。" value={lookbackDays} onChange={(event) => onLookbackDaysChange(Number(event.target.value))} /></label>
          <label>最低收盘价<input type="number" min="0" step="0.01" placeholder="不限" value={minPrice} onChange={(event) => onMinPriceChange(event.target.value)} /></label>
          <label>最高收盘价<input type="number" min="0" step="0.01" placeholder="不限" value={maxPrice} onChange={(event) => onMaxPriceChange(event.target.value)} /></label>
          <label>20 日平均成交量<input type="number" min="0" step="1000" placeholder="不限" value={minVolume} onChange={(event) => onMinVolumeChange(event.target.value)} /></label>
          <label>最低涨幅 (%)<input type="number" step="0.1" placeholder="不限" value={minChangePct} onChange={(event) => onMinChangePctChange(event.target.value)} /></label>
          <label>最高涨幅 (%)<input type="number" step="0.1" placeholder="不限" value={maxChangePct} onChange={(event) => onMaxChangePctChange(event.target.value)} /></label>
          <label>排序<select value={sort} onChange={(event) => onSortChange(event.target.value as LiveScanSort)}><option value="turnover">平均成交额从高到低</option><option value="volume">平均成交量从高到低</option><option value="change">当日涨幅从高到低</option></select></label>
          <label>最多显示<select value={limit} onChange={(event) => onLimitChange(Number(event.target.value))}><option value={50}>50 个</option><option value={100}>100 个</option><option value={200}>200 个</option><option value={500}>500 个</option><option value={0}>无限制</option></select></label>
        </div>

        {market === "CN" && (
          <div className="live-scan-filter-options">
            <label title="按各板块涨停价排除命中当天收盘涨停的股票">
              <input type="checkbox" checked={excludeLimitUp} onChange={(event) => onExcludeLimitUpChange(event.target.checked)} />
              <span>排除涨停</span>
              <small>按板块涨停价判断</small>
            </label>
          </div>
        )}

        <div className="pattern-scan-status">{market === 'CN' ? '快照筛选按沪深北分批读取。只叠加与上个交易日相符的临时日 K，不写入历史。已收录今日正式日线时优先用正式数据。' : '美股按最近已收盘交易日筛选，不含盘中报价。'}</div>
        {status && <div className="pattern-scan-status"><Activity size={14} />{status}</div>}
        {error && <div className="task-error"><strong>{error}</strong><button type="button" onClick={() => onStart(true)}>使用本地现有最新数据筛选</button></div>}

        {data && (
          <div className="live-scan-results">
            <header>
              <div><strong>筛选结果</strong><span>行情日期 {new Date(data.latestTimestamp).toLocaleDateString("zh-CN")} · 最近 {data.lookbackDays ?? 1} 个交易日 · 命中 {data.matchedCount.toLocaleString()} 个</span></div>
              <small>点击一行打开该标的最新日线</small>
            </header>
            <div className="live-scan-result-list">
              {data.results.length ? data.results.map((result, resultIndex) => (
                <button type="button" key={result.instrumentId} onClick={() => onSelectResult(resultIndex)}>
                  <span><strong>{result.symbol}</strong><small>{result.name}</small></span>
                  <span>{result.presetNames.join("、") || "基础条件"}<small>最近命中 {new Date(result.matchedTimestamp ?? result.timestamp).toLocaleDateString("zh-CN")} · {result.lagTradingDays ? `${result.lagTradingDays} 个交易日前` : "最新交易日"}</small></span>
                  <span className={result.changePct >= 0 ? "up" : "down"}>{result.changePct >= 0 ? "+" : ""}{result.changePct.toFixed(2)}%</span>
                  <span>{result.close.toLocaleString(undefined, { maximumFractionDigits: 4 })}</span>
                  <span>{result.averageVolume.toLocaleString(undefined, { maximumFractionDigits: 0 })}</span>
                </button>
              )) : <div className="live-scan-empty">回看范围内没有命中品种，请扩大回看范围或放宽筛选条件。</div>}
            </div>
          </div>
        )}

        <div className="task-modal-actions">
          <button className="ghost-button" disabled={running} onClick={onClose}>关闭</button>
          <button className="ghost-button" disabled={running || !data?.results.length} title="恢复上次筛选结果和浮动导航位置" onClick={onRestore}><RotateCcw size={15} />恢复筛选</button>
          {market === 'CN' && <button className="ghost-button" disabled={running} onClick={() => onStart(false)}>沪深北 · 快照筛选</button>}
          <button className="primary-button" disabled={running} onClick={() => onStart(market === 'CN')}><Activity size={16} />{running ? "正在筛选…" : market === 'CN' ? '全市场 · 正式日线筛选' : "更新数据并开始筛选"}</button>
        </div>
      </section>
    </div>
  );
}
