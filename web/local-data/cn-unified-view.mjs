import { setImmediate as yieldTurn } from 'node:timers/promises';
import { fallbackInstrumentName } from './tdx-day.mjs';
import { commonThrough } from './tushare-cn.mjs';
import { releaseQuality } from './cn-unified-quality.mjs';
import { TdxReadView } from './legacy-tdx-store.mjs';
import { UnifiedDaily } from './cn-unified-store.mjs';
import { TdxObservations } from './cn-tdx-snapshot.mjs';
import { ReferenceVerifier } from './cn-reference.mjs';
import { TdxCorporateActionsClient } from './tdx-corporate-actions-client.mjs';

const DAY = 86400000;
const source = 'cn-unified-raw';

// Pin one verified snapshot. DailyReader swaps views only between requests;
// neither scans nor paginated evidence can read uncommitted WAL frames.
export class UnifiedPreview extends TdxReadView {
  constructor(file, options = {}) {
    super();
    const store = this.store = new UnifiedDaily(file, {readOnly:true});
    try {
      store.db.exec('BEGIN');
      const base = store.getMeta.get('verified')?.v;
      const cursor = JSON.parse(store.getMeta.get('cursor')?.v ?? 'null');
      const lease = JSON.parse(store.getMeta.get('writer')?.v ?? 'null');
      const restricted=options.allowRestricted===true || store.getMeta.get('restrictedRelease')?.v==='1';
      if (!base || lease || (cursor !== null && (cursor?.complete !== true ||
          (store.schemaVersion >= 2 && cursor.quality !== 'accepted' && !restricted)))) {
        throw Error('Unverified or incomplete daily dataset');
      }
      if(cursor?.auditVersion===1 || cursor?.quality==='review'){
        this.quality=releaseQuality(store,cursor);
        if(!restricted && this.quality.status==='restricted')throw Error('Unresolved daily evidence');
      }
      this.holds=new Map(Object.entries(this.quality?.holds??{}));
      const bounds=store.db.prepare('SELECT count(*) bars,max(day) last_day FROM daily WHERE sid=? AND day<?');
      const rows = store.db.prepare(`SELECT * FROM security WHERE bars>0 AND state IN ('listed','suspended','delisted') ORDER BY sid`).all().filter(row=>{
        const held=this.holds.get(row.code);
        if(held)Object.assign(row,bounds.get(row.sid,held.from/DAY));
        return row.bars>0;
      });
      if (!rows.length) throw Error('Empty daily dataset');
      this.byCode = new Map(rows.map(r => [r.code,r]));
      this.manifest = {
        datasetVersion:`daily:${base}:${store.getMeta.get('version')?.v ?? 0}`,
        initialSource:store.getMeta.get('initialSource')?.v ?? 'tdx-zip', seriesSource:source,
        incrementalSource:store.getMeta.get('incrementalSource')?.v ?? 'tdx-realtime', includeCorporateActions:false,
        ...(this.quality ? {quality:{status:this.quality.status,through:this.quality.through,held:this.holds.size,noTrade:this.quality.noTrade.length}} : {}),
        instruments:rows.map(r => ({
          id:r.code, symbol:r.code, name:r.name, nameResolved:Boolean(r.name && r.name !== r.code && r.name !== r.code.slice(0,6) &&
            r.name !== fallbackInstrumentName(r.code,r.asset)),
          market:'CN', exchange:r.code.slice(-2), timezone:'Asia/Shanghai', pricePrecision:r.digits,
          assetType:r.asset, barCount:r.bars, firstTimestamp:r.first_day*DAY, lastTimestamp:r.last_day*DAY,
          timeframes:['1d','1w','1mo'], state:r.state,
          ...(this.holds.has(r.code)?{qualityHold:this.holds.get(r.code)}:{}),
        })),
      };
      this.refs = store.db.prepare('SELECT day,ref,dividend FROM cash WHERE sid=? AND day BETWEEN ? AND ?');
      this.nowProvider = options.nowProvider;
      this.observations = options.observations ?? new TdxObservations();
      this.displayQuotes = new TdxObservations(undefined, Date.now, 1000);
      this.references = options.observations ? null : new ReferenceVerifier(new TdxCorporateActionsClient({timeoutMs:1800,idleTimeoutMs:30000}));
    } catch (error) { store.close(); throw error; }
  }
  close() {
    this.observations.close();
    this.displayQuotes.close();
    this.references?.close();
    this.store.close();
  }
  getTask() { return null; }
  getCatalogTask() { return null; }
  getCnMaintenanceTask() { return null; }
  getManifest() { return this.manifest; }
  tushareThrough(manifest) { return commonThrough(manifest.instruments); }
  async getCandles(id, timeframe='1d') {
    const row = this.byCode.get(id);
    if (!row || !['1d','1w','1mo'].includes(timeframe)) return null;
    return {
      instrument:{id,symbol:id,name:row.name,market:'CN',timezone:'Asia/Shanghai',pricePrecision:row.digits,assetType:row.asset},
      timeframe, adjustmentType:'none', source, datasetVersion:this.manifest.datasetVersion,
      corporateActions:this.corporateActions?.state.enabled ? this.corporateActions.getEvents(id) : [], candles:this.store.history(id,{timeframe,end:row.last_day*DAY}),
      ...(this.holds.has(id)?{qualityHold:this.holds.get(id)}:{}),
    };
  }
  async getLatestCandles(ids=[], entryAfter={}) {
    const requested = new Set(ids);
    const result = [];
    for (const id of requested) {
      const row = this.byCode.get(id);
      if (!row) continue;
      const end=row.last_day*DAY;
      const tail = this.store.history(id,{count:2,end});
      const bars = this.store.entryBars(row.sid,Number(entryAfter?.[id])).filter(b=>b.timestamp<=end);
      result.push({
        instrumentId:id,...tail.at(-1),closed:true,
        ...(this.holds.has(id)?{qualityHold:this.holds.get(id)}:{}),
        ...(tail.length === 2 ? {previousClose:tail[0].close} : {}),
        ...(bars.length ? {entryTimestamp:bars[0].timestamp,entryOpen:bars[0].open,
          entryBars:bars.slice(0,64).map(b => ({...b,closed:true}))} : {}),
        ...(bars.length > 64 ? {hasMoreEntryBars:true} : {}),
      });
    }
    return result;
  }
  async scanLatest(options) {
    const result=await super.scanLatest(options);
    if(this.holds.size)result.coverage+=` · 待核隔离 ${this.holds.size} 个品种`;
    return result;
  }
  readScanWindow(options) { return this.scanWindow(options); }
  scanLoader(manifest, count) {
    return async batch => {
      await yieldTurn();
      return batch.map(({id}) => {
        if(this.holds.has(id))return null;
        const rows = this.store.history(id,{count});
        if (!rows.length) return rows;
        for (const r of this.refs.all(this.byCode.get(id).sid,rows[0].timestamp/DAY,rows.at(-1).timestamp/DAY)) {
          const bar = rows.find(b => b.timestamp === r.day*DAY);
          if (bar) Object.assign(bar,{previousClose:r.ref/1000,cashDividend:r.dividend/1000000});
        }
        return rows;
      });
    };
  }
}
