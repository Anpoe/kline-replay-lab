// Official public exchange pages only. Never write indicative prices to daily_overlay.
const fields = 'code,last,open,high,low,prev_close,volume,amount';
const sse = 'https://yunhq.sse.com.cn:32042/v1/sh1';
const cache = new Map();
const waiting = [];
let active = 0;

export function shanghaiClock(now = Date.now()) {
  const d = new Date(now + 8 * 3600000);
  const minutes = d.getUTCHours() * 60 + d.getUTCMinutes();
  return { day: d.toISOString().slice(0, 10), minutes, weekday: d.getUTCDay(),
    session: d.getUTCDay() % 6 !== 0 && minutes >= 570 && minutes < 900 };
}

async function download(url) {
  // Bound concurrency across clients, including focus events from several tabs.
  if (active >= 4) await new Promise(resolve => waiting.push(resolve));
  else active++;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(3800), redirect: 'error' });
    if (!r.ok) throw new Error(`交易所 HTTP ${r.status}`);
    return await r.json();
  } finally {
    if (waiting.length) waiting.shift()(); else active--;
  }
}

function cached(url) {
  const now = Date.now();
  const existing = cache.get(url);
  const clock = shanghaiClock(now);
  const phase = clock.minutes < 570 ? 0 : clock.minutes < 690 ? 1 : clock.minutes < 780 ? 2 : clock.minutes < 900 ? 3 : 4;
  if (existing && existing.phase === phase && existing.until > now) return existing.data;
  for (const [key, item] of cache) if (item.until <= now) cache.delete(key);
  const data = download(url);
  const single = url.includes('/snap/') || url.includes('/getTimeData');
  const ttl = single && shanghaiClock(now).session ? (url.includes('/snap/') ? 2500 : 8000) : 15000;
  cache.set(url, { data, phase, until: now + ttl });
  return data;
}

export function normalizeExchange(id, day, time, values, now = Date.now()) {
  const [close, open, high, low, previousClose, volume, turnover] = values.map(Number);
  const quoteTimestamp = Date.parse(`${day}T${time}+08:00`);
  const timestamp = Date.parse(`${day}T00:00:00Z`);
  if (!Number.isFinite(quoteTimestamp) || quoteTimestamp > now + 60000 ||
      ![close, open, high, low, previousClose].every(v => Number.isFinite(v) && v > 0) ||
      high < Math.max(open, close) || low > Math.min(open, close)) return null;
  const clock = shanghaiClock(now);
  const limit = clock.minutes >= 690 && clock.minutes < 780 ? Date.parse(`${day}T11:30:00+08:00`) : now;
  const stale = clock.day !== day || (clock.session && limit - quoteTimestamp > 180000) ||
    (clock.minutes >= 900 && time < '15:00:00');
  return { instrumentId: id, timestamp, quoteTimestamp, stale, open, high, low, close, previousClose,
    volume: Number.isFinite(volume) && volume > 0 ? volume : null,
    turnover: Number.isFinite(turnover) && turnover > 0 ? turnover : null };
}

function shRow(data, row) {
  const date = String(data.date).replace(/^(....)(..)(..)$/, '$1-$2-$3');
  const time = String(data.time).padStart(6, '0').replace(/^(..)(..)(..)$/, '$1:$2:$3');
  return normalizeExchange(`${row[0]}.SH`, date, time, row.slice(1));
}

export async function shStocks() {
  const rows = new Map();
  const pages = await Promise.allSettled(['ashare', 'kshare'].map(async group => {
    const data = await cached(`${sse}/list/exchange/${group}?select=${fields}&begin=0&end=4000`);
    if (!data.list?.length || data.list.length !== data.total) throw new Error('行情列表不完整');
    for (const row of data.list) {
      const q = shRow(data, row);
      if (q && !q.stale) rows.set(q.instrumentId, q);
    }
  }));
  if (pages.some(p => p.status === 'rejected')) throw new Error('上交所批量行情不完整，请改用正式日线');
  return rows;
}

async function one(id) {
  const [code, market] = id.split('.');
  if (market === 'SH') {
    const data = await cached(`${sse}/snap/${code}?select=${fields}`);
    if (data.snap?.[0] === code) return shRow(data, data.snap);
  } else if (market === 'SZ') {
    const { data: d } = await cached(`https://www.szse.cn/api/market/ssjjhq/getTimeData?marketId=1&code=${code}`);
    if (d?.code !== code) return null;
    const [date, time] = d.marketTime.split(' ');
    const scale = code.startsWith('399') ? 1 : 100;
    // During the closing auction SZSE's volume may be only the indicative
    // auction quantity, while amount remains full-day. Never chart it as cumulative.
    const auction = time >= '14:57:00' && time <= '15:00:00';
    let volume = Number(d.volume) * scale;
    if (auction && scale === 100) {
      const implied = Number(d.amount) / volume;
      if (!(implied >= Number(d.low)*0.99 && implied <= Number(d.high)*1.01)) {
        if (!Array.isArray(d.picdowndata) || d.picdowndata[0]?.[0] !== '09:30') return null;
        volume = d.picdowndata.reduce((sum,row)=>sum+Number(row[1]),0) * scale;
        const avg = Number(d.amount) / volume;
        if (!(volume > 0 && avg >= Number(d.low)*0.99 && avg <= Number(d.high)*1.01)) return null;
      }
    }
    return normalizeExchange(id, date, time, [d.now, d.open, d.high, d.low, d.close, volume, d.amount]);
  }
  return null;
}

export async function exchangeQuotes(ids) {
  if (!Array.isArray(ids) || ids.length > 40 || ids.some(id => typeof id !== 'string' || !/^\d{6}\.(SH|SZ|BJ)$/.test(id))) throw new Error('证券列表无效或超出单批 40 只限制');
  const results = await Promise.allSettled([...new Set(ids)].map(one));
  return results.flatMap(r => r.status === 'fulfilled' && r.value ? [r.value] : []);
}

import { snapshotJoin } from '../app/lib/cnObservationRules.ts';
export function mergeSnapshot(candles, q) {
  const decision = snapshotJoin(candles.at(-1),q);
  if (decision !== 'append') return decision === 'formal';
  candles.push(q);
  return true;
}
