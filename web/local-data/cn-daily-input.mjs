import {baoStockCodeFromInstrumentId, normalizeBaoStockRaw, normalizeBaoStockRows} from './baostock.mjs';
import {normalizeTushareDailyRows} from './legacy-tdx-store.mjs';
import {tushareGroups} from './tushare-cn.mjs';
import {origin} from './cn-unified-store.mjs';
import {latestClosedCnDate} from './cn-maintenance.mjs';

const iso = ts => new Date(ts).toISOString().slice(0,10);
function cutoff(through, now) {
  if (!Number.isSafeInteger(through) || through % 86400000 || through > Date.parse(latestClosedCnDate(now))) {
    throw Error('Expected a closed CN session');
  }
}

// Provider adapters supply RAW daily evidence only. One shared security table,
// one (sid,day) key and one conflict policy regardless of the supplying feed.
export async function ingestBaoHistory(store, client, id, {from, through, now, signal, catalogItem} = {}) {
  cutoff(through,now);
  const item = store.select.get(id);
  if (!/\.(SH|SZ)$/.test(id) || (!item && (catalogItem?.id !== id || catalogItem.market !== 'CN' ||
      catalogItem.status !== '1' || !['stock','fund','index'].includes(catalogItem.assetType) || store.getMeta.get('verified')))) {
    throw Error('Unsupported BaoStock instrument');
  }
  if (!Number.isSafeInteger(from) || from % 86400000 || from > through) throw Error('Invalid range');
  signal?.throwIfAborted();
  const rows = await client.queryHistory({code:baoStockCodeFromInstrumentId(id), startDate:iso(from),
    endDate:iso(through), frequency:'d', adjustflag:'3'});
  signal?.throwIfAborted();
  if (!Array.isArray(rows)) throw Error('Invalid BaoStock response');
  const {candles,report} = normalizeBaoStockRaw(rows,{instrumentId:id,through});
  if (report.invalid || report.duplicates || candles.some(b=>b.timestamp<from)) throw Error('Invalid BaoStock history');
  if (!candles.length) return {status:'unconfirmed',id};
  if (!item) {
    // Seed unpublished staging only. A nonempty provider response is NOT a
    // completeness certificate and cannot publish a new listing on a live DB.
    return store.transaction(()=>{
      if (store.getMeta.get('verified')) throw Error('Cannot seed a published dataset');
      const sources=new Map(candles.map(b=>[b.timestamp,origin.baostock]));
      store.importSeries(catalogItem,candles,sources);
      if (!store.getMeta.get('initialSource'))store.setMeta.run('initialSource','baostock');
      store.bump();
      return {status:'staged',added:candles.length};
    });
  }
  return store.apply([{id,bars:candles}],{through,source:origin.baostock,evidence:'BaoStock query_history_k_data_plus adjustflag=3'});
}

export async function refreshBaoProjection(store,client,id,{now,signal}={}) {
  const item=store.select.get(id);
  if (!item?.bars || !/\.(SH|SZ)$/.test(id)) throw Error('Unsupported BaoStock instrument');
  const through=item.last_day*86400000;
  cutoff(through,now);
  signal?.throwIfAborted();
  const rows=await client.queryHistory({code:baoStockCodeFromInstrumentId(id),startDate:iso(item.first_day*86400000),
    endDate:iso(through),frequency:'d',adjustflag:'2'});
  signal?.throwIfAborted();
  if (Array.isArray(rows) && rows.length && rows.every(r=>String(r?.adjustflag)==='3')) {
    const raw=normalizeBaoStockRaw(rows,{instrumentId:id,through});
    if (raw.report.invalid || raw.report.duplicates) throw Error('Invalid raw response');
    return {status:item.asset==='index'?'index-level':'unavailable',adjustmentType:'none'};
  }
  if (!Array.isArray(rows) || rows.some(r=>String(r?.adjustflag)!=='2'))throw Error('Expected qfq response');
  const {candles,report}=normalizeBaoStockRows(rows,{instrumentId:id,through});
  if (report.invalid || report.duplicates)throw Error('Invalid qfq history');
  store.replaceBaoProjection(id,candles,`baostock-qfq:${iso(through)}`);
  return {status:'ready',adjustmentType:'qfq'};
}

// Refresh a stock's entire adjusted basis and raw increment in one transaction.
// Never expose a raw tail if the matching qfq request fails or changes dates.
export async function updateBaoStockBasis(store,client,id,{through,now,signal}={}){
  cutoff(through,now);
  const item=store.select.get(id);
  if(item?.asset!=='stock'||item.state!=='listed'||!item.bars||!/^\d{6}\.(SH|SZ)$/.test(id)||
     through<item.last_day*86400000)throw Error('Unsupported stock or date');
  const version=store.getMeta.get('version')?.v;
  const request={code:baoStockCodeFromInstrumentId(id),frequency:'d',endDate:iso(through)};
  signal?.throwIfAborted();
  const raw=await client.queryHistory({...request,startDate:iso(item.last_day*86400000),adjustflag:'3'});
  signal?.throwIfAborted();
  const options={instrumentId:id,through};
  const {candles,report}=normalizeBaoStockRaw(raw,options);
  if(report.invalid||report.duplicates||candles[0]?.timestamp!==item.last_day*86400000||candles.at(-1)?.timestamp!==through)throw Error('Incomplete raw increment');
  const rows=await client.queryHistory({...request,startDate:iso(item.first_day*86400000),adjustflag:'2'});
  signal?.throwIfAborted();
  const adjusted=normalizeBaoStockRows(rows,options);
  if(adjusted.report.invalid||adjusted.report.duplicates||adjusted.candles.at(-1)?.timestamp!==through)throw Error('Incomplete qfq history');
  return store.transaction(()=>{
    if(store.getMeta.get('version')?.v!==version)throw Error('BaoStock base changed concurrently');
    const result=store.applyInTransaction([{id,bars:candles}],{through,source:origin.baostock,evidence:'BaoStock raw + full qfq'});
    if(result.conflicts.length)throw Error('Raw overlap requires review');
    const changed=store.replaceBaoProjectionInTransaction(id,adjusted.candles,`baostock-qfq:${iso(through)}`);
    return {added:result.added,projectionChanged:changed};
  });
}

// Caller supplies the API response, not credentials. Reject partial or ambiguous
// batches rather than counting a subset as a successfully covered trading day.
export function ingestTushareDay(store, api, payload, {through, now} = {}) {
  cutoff(through,now);
  if (!['daily','index_daily','fund_daily'].includes(api)) throw Error('Unsupported Tushare API');
  const {rows,invalid} = normalizeTushareDailyRows(payload);
  if (invalid || !rows.length || !Array.isArray(payload.data?.fields) ||
      ['adj_factor','adj','adjustflag'].some(k=>payload.data.fields.includes(k))) throw Error('Invalid Tushare daily batch');
  const batch = rows.map(bar=>{
    const id = bar.instrumentId, item = store.select.get(id);
    if (!item || bar.timestamp !== through || !tushareGroups([{id,assetType:item.asset}]).has(api)) {
      throw Error(`Unexpected ${api} instrument or session`);
    }
    return {id,bars:[bar]};
  });
  return store.apply(batch,{through,source:origin.tushare,evidence:`Tushare ${api}`});
}
