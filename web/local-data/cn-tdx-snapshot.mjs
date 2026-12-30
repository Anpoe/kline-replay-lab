import { TdxCorporateActionsClient } from './tdx-corporate-actions-client.mjs';
import { classifyTdxInstrument } from './tdx-day.mjs';
import { shanghaiClock } from './cn-exchange.mjs';

const benchmarks = { SH:'000001.SH', SZ:'399001.SZ', BJ:'899050.BJ' };
const dayMs = 86400000;

// Do not freeze the first 11:30 tick: the closing prints can arrive seconds later.
export function quotePhase(clock) {
  const n = clock.minutes;
  if (n >= 900) return 900;
  if (n >= 780) return 780;
  if (n >= 692) return 692;
  if (n >= 690) return 690;
  return 570;
}
// Quotes do not carry a trusted trading date. Verify each market against a
// dated index bar. Receipt time is NOT a timestamp for simulated execution.
export function observation(row, session, receivedAt) {
  const { instrumentId, open, high, low, price:close, lastClose:previousClose, volume, turnover } = row;
  const type = classifyTdxInstrument(instrumentId);
  if (!session || !row.active || !['stock','index','fund'].includes(type) ||
      ![open,high,low,close,previousClose,volume,turnover].every(n=>Number.isFinite(n) && n>0) ||
      low>Math.min(open,close) || high<Math.max(open,close)) return null;
  return { instrumentId, open,high,low,close,previousClose,turnover,
    volume: type==='index' ? volume : volume*100, timestamp:session.today,
    previousSession:session.previous, quoteTimestamp:receivedAt, receivedAt,
    source:'tdx-snapshot', stale:false, closed:false };
}

export class TdxObservations {
  constructor(client = new TdxCorporateActionsClient({timeoutMs:2500, idleTimeoutMs:30000, retryDelayMs:150}), now = Date.now, cacheMs = 15000) {
    this.cacheMs = cacheMs;
    this.client=client; this.now=now; this.cache=new Map(); this.issues=new Map(); this.pending=new Map(); this.sessions=new Map();
  }
  close() { this.client.close(); }
  async session(market, today, signal) {
    const last=this.sessions.get(market);
    if (last?.today===today && last.until>this.now()) return last.previous ? last : null;
    const rows=await this.client.fetchDailyBars(benchmarks[market],{assetType:'index',count:2,signal});
    const previous=rows.at(-2)?.timestamp;
    if (rows.at(-1)?.timestamp!==today || !previous || previous>=today || today-previous>31*dayMs) {
      this.sessions.set(market,{today,until:this.now()+30000});
      return null;
    }
    const session={today,previous,until:this.now()+60000};
    this.sessions.set(market,session);
    return session;
  }
  async get(ids, budgetMs=8000) {
    const clock=shanghaiClock(this.now());
    if (!clock.weekday || clock.weekday===6 || clock.minutes<570) return new Map();
    const key=`${clock.day}:${quotePhase(clock)}:${ids.join(',')}`;
    if (this.pending.has(key)) return this.pending.get(key);
    const job=this.collect([...new Set(ids)], Date.parse(clock.day+'T00:00:00Z'), AbortSignal.timeout(budgetMs));
    this.pending.set(key,job);
    try { return await job; } finally { this.pending.delete(key); }
  }
  async collect(ids,today,signal) {
    const out=new Map(), missing=[];
    const clock=shanghaiClock(this.now());
    const phase=quotePhase(clock);
    const ttl=phase===692 ? 300000 : clock.minutes>=905 ? 15000 : phase===900 ? Math.min(5000,this.cacheMs) : this.cacheMs;
    const boundary=today+(phase-480)*60000;
    for (const id of ids) {
      const q=this.cache.get(id);
      // A new receipt at 13:00 can still contain the morning close. Do not
      // carry early prints into the regular 15s scan cache at 13:01 either.
      const early = phase===780 && q?.receivedAt < boundary+60000;
      if (q?.timestamp===today && q.receivedAt>=boundary && this.now()-q.receivedAt<(early ? Math.min(ttl,3000) : ttl)) out.set(id,q);
      else missing.push(id);
    }
    const sessions=new Map();
    for (const market of new Set(missing.map(id=>id.split('.')[1]))) {
      if (signal.aborted) break;
      try { sessions.set(market,await this.session(market,today,signal)); } catch { /* leave market unverified */ }
    }
    for (const id of missing) {
      const session=sessions.get(id.split('.')[1]);
      this.issues.set(id,session === null ? '未核实当日交易日期' : session ? '未返回有效报价' : '行情连接失败或超时');
    }
    const valid=missing.filter(id=>sessions.get(id.split('.')[1]));
    for (let i=0,errors=0;i<valid.length && !signal.aborted && errors<2;i+=80) {
      const batch=valid.slice(i,i+80);
      try {
        const requestedAt=this.now();
        const rows=await this.client.fetchDailyQuotes(batch,{signal});
        const receivedAt=this.now();
        const startPhase=quotePhase(shanghaiClock(requestedAt));
        const receivedPhase=quotePhase(shanghaiClock(receivedAt));
        if (startPhase!==receivedPhase && receivedPhase!==692) continue;
        for (const row of rows) {
          if (!batch.includes(row.instrumentId)) continue;
          const q=observation(row,sessions.get(row.instrumentId.split('.')[1]),receivedAt);
          if (q) { this.issues.delete(q.instrumentId); this.cache.set(q.instrumentId,q); out.set(q.instrumentId,q); }
          else if (row.volume===0 && row.turnover===0) this.issues.set(row.instrumentId,'未观察到有效成交（量额为零）');
        }
        errors=0;
      } catch { errors++; for (const id of batch) this.issues.set(id,'行情连接失败或超时'); }
    }
    const end=this.now();
    const endPhase=quotePhase(shanghaiClock(end));
    // A scan begun during settlement may finish at 11:32. Keep that morning's
    // results for this scan, but only reuse settled rows on the next request.
    const earliest=today+((phase===690 && endPhase===692 ? 690 : endPhase)-480)*60000;
    for (const [id,q] of out) if (q.receivedAt<earliest || end-q.receivedAt>Math.max(60000,ttl)) out.delete(id);
    return out;
  }
}
