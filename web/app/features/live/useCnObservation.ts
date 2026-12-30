import { useCallback, useEffect, useMemo, useState } from 'react';
import type { KLineData } from 'klinecharts';
import { snapshotJoin } from '../../lib/cnObservationRules';
import { loadObservationPage } from '../market-data/useObservationHistory';
import { mergeCandles } from '../../lib/candleHistory.mjs';
import { pollCnQuotes } from './cnQuoteCadence';

type Quote = KLineData & { instrumentId: string; quoteTimestamp: number; previousClose: number; stale: boolean; previousSession?: number; cashDividend?: number; receivedAt?: number; stored?: boolean };
type FormalPage = {instrument?: {id:string}; candles: KLineData[]; datasetVersion?:string; adjustmentType?:string};
type Entry = { id: string; quote?: Quote; raw: boolean; delayed: boolean; direction: string; checked: number; status: string };

// Observation only: changing the tail does not advance replay or execution evidence.
export function useCnObservation(id: string, timeframe: string, history: KLineData[]) {
  const [entry, setEntry] = useState<Entry>();
  const [formal, setFormal] = useState<{id:string; timeframe:string; bars:KLineData[]}>();
  const [revision, setRevision] = useState(0);
  const refresh = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    if (!id) return;
    let loadedVersion = '';
    return pollCnQuotes(1, async signal => {
      let q: Quote | undefined;
      let raw: boolean | undefined;
      let issue = '行情连接失败';
      try {
        const response = await fetch('/api/live-scan', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
          signal: AbortSignal.any([signal, AbortSignal.timeout(11000)]),
          body: JSON.stringify({ action: 'refresh', exchangeView: true, market: 'CN', instrumentIds: [id] }),
        });
        if (!response.ok) throw new Error();
        const result = await response.json() as { activeSource?: string; prices?: Quote[]; formalVersion?: string };
        q = result.prices?.find(row => row.instrumentId === id);
        raw = result.activeSource === 'tdx';
        if (!raw) { loadedVersion = ''; setFormal(undefined); }
        if (raw && result.formalVersion && result.formalVersion !== loadedVersion) {
          try {
            const page = await loadObservationPage<FormalPage>(id, timeframe, signal);
            if (signal.aborted) return false;
            if (page.datasetVersion === result.formalVersion && page.instrument?.id === id &&
                page.adjustmentType === 'none' && page.candles.length) {
              loadedVersion = result.formalVersion;
              setFormal({id, timeframe, bars:page.candles});
            }
          } catch { /* Retry the unpublished version at the next poll. */ }
        }
        issue = (result as {diagnostics?:Record<string,string>}).diagnostics?.[id] ?? '暂无有效快照';
      } catch { /* Keep a recent bar labeled as delayed rather than flashing yesterday's close. */ }
      if (signal.aborted) return false;
      const checked = Date.now();
      setEntry(old => {
        const prev = old?.id === id ? old.quote : undefined;
        if (old && prev && !prev.stale && checked - prev.quoteTimestamp < 30000 &&
            (!q || q.stale || q.quoteTimestamp < prev.quoteTimestamp)) return { ...old, checked, status: !q || q.stale ? issue : '行情接收延迟', delayed: true, direction: '' };
        const direction = q && prev && !prev.stale && !q.stale && prev.timestamp === q.timestamp && q.close !== prev.close
          ? (q.close > prev.close ? 'tick-up' : 'tick-down') : '';
        const unchanged = prev && q && q.timestamp === prev.timestamp && q.quoteTimestamp === prev.quoteTimestamp && q.close === prev.close && q.volume === prev.volume && q.cashDividend === prev.cashDividend && q.previousClose === prev.previousClose && q.previousSession === prev.previousSession && q.stale === prev.stale && q.high === prev.high && q.low === prev.low && q.open === prev.open && q.turnover === prev.turnover;
        const status = !q || q.stored ? issue : q.stale ? '行情接收延迟' : prev && !prev.stale && prev.timestamp === q.timestamp && prev.close === q.close ? '行情请求正常 · 价格暂未变化' : '行情请求正常';
        return { id, quote: unchanged ? prev : q, raw: raw ?? (old?.id === id && old.raw), delayed: false, direction, checked, status };
      });
      return !!q && !q.stale;
    });
  }, [id, revision, timeframe]);
  const current = entry?.id === id ? entry : undefined;
  const q = current?.quote;
  const raw = current?.raw;
  const confirmed = useMemo(() => raw && formal?.id === id && formal.timeframe === timeframe && formal.bars.at(-1)!.timestamp >= (history.at(-1)?.timestamp ?? 0)
    ? mergeCandles(history,formal.bars) as KLineData[] : history, [raw,formal,id,history,timeframe]);
  const bars = useMemo(() => {
    if (!id || !raw || !q || timeframe !== '1d' || snapshotJoin(confirmed.at(-1),q) !== 'append') return confirmed;
    return [...confirmed, q];
  }, [raw, q, confirmed, timeframe, id]);
  const reason = timeframe !== '1d' ? '仅日线叠加' : !raw ? '复权口径不同' : !confirmed.length ? '暂无历史' : snapshotJoin(confirmed.at(-1),q) === 'reference' ? '昨收不同，待核权息' : q && q.timestamp > confirmed.at(-1)!.timestamp ? '历史日期不匹配' : '正式日线';
  const sh = new Date((current?.checked ?? 0) + 28800000);
  const minutes = sh.getUTCHours() * 60 + sh.getUTCMinutes();
  const phase = sh.getUTCDay() % 6 === 0 ? '' : minutes === 780 ? '复市首分钟，报价可能仍为午间值 · ' : minutes >= 690 && minutes < 780 ? '午休 · ' : '';
  const label = !current ? '读取行情…' : !q ? '无可用快照 · 本地日线' :
    `${current.delayed ? '更新延迟' : q.stored ? '本地日线' : q.stale ? '旧报价' : q.receivedAt ? '通达信快照' : '交易所'} ${q.close} · ${q.receivedAt ? '接收于 ' : ''}${new Date(q.quoteTimestamp).toLocaleString('zh-CN', { timeZone:'Asia/Shanghai' })} · ${bars !== confirmed ? phase + '临时日K' : reason}`;
  const diagnostic = [current?.status ?? '正在读取报价', minutes >= 900 && minutes < 935 && '收盘后量额仍可能变化，15:35 后才检查当日正式日线', current && `最近检查：${new Date(current.checked).toLocaleTimeString('zh-CN',{timeZone:'Asia/Shanghai'})}（上海）`, q?.cashDividend && `现金除息：每股 ${q.cashDividend} 元，涨幅参考昨收 ${q.previousClose}，图表历史不复权`, q?.receivedAt && '通达信显示接收时间，不是成交时间', bars === confirmed && q && !q.stale && `未叠加：${reason}`, '点击重新读取快照；不作为成交依据'].filter(Boolean).join('\n');
  return { bars, label, diagnostic, refresh, direction: current?.direction, price: q?.close };
}
