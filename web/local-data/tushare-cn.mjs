import { setTimeout as sleep } from 'node:timers/promises';
import { isEtfDay } from './tdx-day.mjs';

const dateKey = ts => new Date(ts).toISOString().slice(0,10).replaceAll('-', '');
export function tushareGroups(instruments) {
  const groups = new Map();
  for (const item of instruments) {
    const api = item.assetType === 'stock' ? 'daily' : item.assetType === 'index' ? 'index_daily'
      : item.assetType === 'fund' && isEtfDay(item.id) ? 'fund_daily' : null;
    if (!api) continue;
    if (!groups.has(api)) groups.set(api, { ids: new Set(), latest: 0 });
    const group = groups.get(api);
    group.ids.add(item.id);
    group.latest = Math.max(group.latest, Number(item.lastTimestamp) || 0);
  }
  return groups;
}
export function commonThrough(instruments) {
  const times = Array.from(tushareGroups(instruments).values(), g => g.latest).filter(Boolean);
  return times.length ? Math.min(...times) : null;
}

// Per-run cache only. The official index endpoint requires a code, so fetch a
// bounded date range per index, not one request per (index, missed day).
export function tushareReader({ instruments, dates, request, signal, throttle, progress, repair }) {
  const groups = tushareGroups(instruments);
  const multi = groups.size > 1;
  let indexDays, calendar, next = 0;
  // A late, partial publication must not advance the category cursor just
  // because one symbol arrived. Compare to the previous active universe.
  for (const group of groups.values()) group.active = instruments.filter(i => group.ids.has(i.id) && i.lastTimestamp === group.latest).length;
  async function query(api, params) {
    signal.throwIfAborted();
    if (next > Date.now()) await sleep(next - Date.now(), undefined, { signal });
    next = Date.now() + throttle;
    try { return await request(api, params); }
    catch (e) {
      signal.throwIfAborted();
      throw new Error(`${api} 请求失败：${e.message}`, { cause: e });
    }
  }
  async function loadIndices(start, group) {
    const range = dates.slice(start, start + 60);
    indexDays = new Map(range.map(d => [d, []]));
    let done = 0;
    for (const id of group.ids) {
      const result = await query('index_daily', { ts_code: id, start_date: range[0], end_date: range.at(-1) });
      if (result.invalid) throw new Error(`index_daily ${id} 返回无效记录`);
      for (const row of result.rows) {
        if (row.instrumentId !== id) throw new Error(`index_daily 返回代码与 ${id} 不符`);
        indexDays.get(dateKey(row.timestamp))?.push(row);
      }
      if (++done % 10 === 0 || done === group.ids.size) await progress(done, group.ids.size);
    }
  }
  return async function read(date, position) {
    if (!groups.size) throw new Error('没有可由 Tushare 更新的股票、指数或 ETF');
    if (multi || groups.has('index_daily') || groups.has('fund_daily')) {
      if (!calendar || !calendar.has(date)) {
        const range = dates.slice(position, position + 200);
        calendar = await query('trade_cal', { exchange:'SSE', start_date:range[0], end_date:range.at(-1) });
      }
      if (!calendar.has(date)) throw new Error(`交易日历未确认 ${date}，暂不推进进度`);
      if (!calendar.get(date)) return { rows:[], invalid:0, received:0 };
    }
    const rows = [];
    for (const api of ['fund_daily','daily','index_daily']) {
      const group = groups.get(api);
      if (!group || (!repair && group.latest && date <= dateKey(group.latest))) continue;
      let batch;
      if (api === 'index_daily') {
        if (!indexDays?.has(date)) await loadIndices(position, group);
        batch = indexDays.get(date);
      } else {
        const result = await query(api, { trade_date:date });
        if (result.rows.some(row => dateKey(row.timestamp) !== date)) throw new Error(`${api} 返回日期不符`);
        batch = result.rows.filter(row => group.ids.has(row.instrumentId));
        if (!batch.length && !calendar && !result.received) {
          const day = await query('trade_cal', { exchange:'SSE', start_date:date, end_date:date });
          if (day.get(date) === false) return { rows:[], invalid:0, received:0 };
        }
      }
      if (!batch.length) throw new Error(`${date} ${api} 无匹配行情，可能尚未发布；请稍后重试`);
      if (!repair && group.active >= 20 && batch.length < group.active * 0.8) {
        throw new Error(`${date} ${api} 仅匹配 ${batch.length} 条，上一交易日 ${group.active} 条；暂不写入，请检查覆盖或稍后重试`);
      }
      group.active = batch.length;
      if (new Set(batch.map(r => r.instrumentId)).size !== batch.length) throw new Error(`${api} 返回重复代码`);
      rows.push(...batch);
    }
    signal.throwIfAborted();
    return { rows, received: rows.length, invalid: 0 };
  };
}
