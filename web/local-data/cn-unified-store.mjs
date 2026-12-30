import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { aggregateWeekly, aggregateMonthly, cnPriceLimitRatio } from './tdx-day.mjs';
import { scanHistoryLength, screenRecentCandles } from './pattern-scan.mjs';
import { normalizeLiveScanLookbackDays, restrictMatchesToMarketDays } from '../app/lib/liveScanLookback.mjs';
import { corroboratesVolume, reviewDailyChange } from './cn-daily-review.mjs';

const DAY = 86400000;
const schema = `
CREATE TABLE security(
  sid INTEGER PRIMARY KEY, code TEXT UNIQUE NOT NULL, name TEXT NOT NULL, asset TEXT NOT NULL,
  digits INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('candidate','pending','listed','suspended','delisted')),
  first_day INTEGER, last_day INTEGER, bars INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE TABLE daily(
  sid INTEGER NOT NULL REFERENCES security, day INTEGER NOT NULL,
  o INTEGER NOT NULL,h INTEGER NOT NULL,l INTEGER NOT NULL,c INTEGER NOT NULL,
  volume INTEGER, amount ANY, source INTEGER NOT NULL CHECK(source IN (1,2,3,4,5)),
  CHECK(amount IS NULL OR typeof(amount)='integer' OR (source=4 AND typeof(amount)='real')),
  CHECK(l>0 AND l<=o AND l<=c AND h>=o AND h>=c AND volume>=0 AND amount>=0),
  PRIMARY KEY(sid,day)
) STRICT, WITHOUT ROWID;
CREATE TABLE revision(seq INTEGER PRIMARY KEY,sid INTEGER NOT NULL,day INTEGER NOT NULL,
  old_bar TEXT NOT NULL,new_bar TEXT NOT NULL,evidence TEXT NOT NULL,created TEXT NOT NULL) STRICT;
CREATE TABLE meta(k TEXT PRIMARY KEY,v TEXT NOT NULL) STRICT;
CREATE TABLE life(seq INTEGER PRIMARY KEY,sid INTEGER NOT NULL REFERENCES security,
  day INTEGER NOT NULL,kind TEXT NOT NULL,detail TEXT NOT NULL,evidence TEXT NOT NULL,
  UNIQUE(sid,day,kind)) STRICT;
CREATE TABLE cash(sid INTEGER NOT NULL REFERENCES security,day INTEGER NOT NULL,ref INTEGER NOT NULL,
  dividend INTEGER NOT NULL,evidence TEXT NOT NULL,PRIMARY KEY(sid,day)) STRICT, WITHOUT ROWID;
-- Provider-adjusted OHLC is a projection, not an alternate raw candle.
-- Quantities and trading dates always come from daily.
CREATE TABLE qfq(sid INTEGER NOT NULL,day INTEGER NOT NULL,o REAL NOT NULL,h REAL NOT NULL,l REAL NOT NULL,c REAL NOT NULL,
  provider TEXT NOT NULL CHECK(provider='baostock'), basis TEXT NOT NULL,
  CHECK(l>0 AND l<=o AND l<=c AND h>=o AND h>=c),
  PRIMARY KEY(sid,day), FOREIGN KEY(sid,day) REFERENCES daily(sid,day)) STRICT, WITHOUT ROWID;
CREATE TABLE review(sid INTEGER NOT NULL, day INTEGER NOT NULL, source INTEGER NOT NULL,
  rule TEXT NOT NULL, proposed TEXT NOT NULL, evidence TEXT NOT NULL,
  PRIMARY KEY(sid,day,source), FOREIGN KEY(sid,day) REFERENCES daily(sid,day)) STRICT, WITHOUT ROWID;
PRAGMA user_version=2;`;
export const origin = Object.freeze({package:1,online:2,repair:3,baostock:4,tushare:5});
// Scale by provenance so the original TDX encodings and old read-only files
// remain intact. BaoStock index OHLC and turnover both have four decimals.
function scales(source) {
  // Preserve provider amounts as finite yuan (SQLite REAL). A scaled broad
  // index turnover can exceed the exact integer range of the Node binding.
  if (source === origin.baostock) return [10000,1];
  if (source === origin.tushare) return [10000,100];
  return [1000,100];
}
function integer(n, scale=1) {
  const v=Math.round(n*scale);
  if (!Number.isFinite(n)||!Number.isSafeInteger(v)||v/scale!==n) throw Error(`Cannot encode without loss: ${n}`);
  return v;
}
function day(ts) {
  if (!Number.isSafeInteger(ts)||ts%DAY||ts<Date.UTC(1990,0,1)||ts>Date.UTC(2100,11,31)) throw Error('Invalid session date');
  return ts/DAY;
}
function unpack([d,o,h,l,c,v,a,source]) {
  const [price,amount] = scales(source);
  return {timestamp:d*DAY,open:o/price,high:h/price,low:l/price,close:c/price,volume:v,turnover:a==null?null:a/amount};
}
function equal(a,b){return ['timestamp','open','high','low','close','volume','turnover'].every(k=>a[k]===b[k])}

// Experimental CN raw daily repository. Open explicitly, never infer a writable
// destination from the legacy data directory. No network requests in transactions.
export class UnifiedDaily {
  constructor(file,{create=false,readOnly=false}={}) {
    this.db=new DatabaseSync(file,{readOnly});
    const db=this.db;
    try {
      if(create){
        if(db.prepare('SELECT 1 FROM sqlite_master LIMIT 1').get())throw Error('Destination is not empty');
        db.exec(`PRAGMA journal_mode=WAL; BEGIN; ${schema} COMMIT;`);
      }
      this.schemaVersion=db.prepare('PRAGMA user_version').get().user_version;
      if(this.schemaVersion!==2 && !(readOnly && this.schemaVersion===1))throw Error('Unsupported daily schema: rebuild in a new staging directory');
      db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA cache_size=-32768;');
      this.select=db.prepare('SELECT * FROM security WHERE code=?');
      this.tail=db.prepare('SELECT day,o,h,l,c,volume,amount,source FROM daily WHERE sid=? AND day<=? ORDER BY day DESC LIMIT ?');
      this.tail.setReturnArrays(true);
      this.following=db.prepare('SELECT day,o,h,l,c,volume,amount,source FROM daily WHERE sid=? AND day>? ORDER BY day LIMIT 65');
      this.following.setReturnArrays(true);
      this.one=db.prepare('SELECT day,o,h,l,c,volume,amount,source FROM daily WHERE sid=? AND day=?');
      this.one.setReturnArrays(true);
      this.put=db.prepare('INSERT INTO daily VALUES(?,?,?,?,?,?,?,?,?)');
      this.change=db.prepare('UPDATE daily SET o=?,h=?,l=?,c=?,volume=?,amount=?,source=? WHERE sid=? AND day=?');
      this.getMeta=db.prepare('SELECT v FROM meta WHERE k=?');
      this.setMeta=db.prepare('INSERT INTO meta VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v');
    } catch(e){db.close();throw e}
  }
  close(){this.db.close()}
  bump(){this.setMeta.run('version',String(Number(this.getMeta.get('version')?.v??0)+1))}
  // A short SQLite transaction serializes lease acquisition. Network I/O is
  // outside SQLite; an expired writer must never commit after a takeover.
  claimWriter() {
    const owner=randomUUID();
    this.transaction(()=>this.renewWriter(owner));
    return owner;
  }
  renewWriter(owner) {
    this.setMeta.run('writer',JSON.stringify({owner,until:Date.now()+120000}));
  }
  releaseWriter(owner) {
    this.db.prepare(`DELETE FROM meta WHERE k='writer' AND json_extract(v,'$.owner')=?`).run(owner);
  }
  transaction(fn,owner){
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const lease=JSON.parse(this.getMeta.get('writer')?.v??'null');
      if(owner && (lease?.owner!==owner || lease.until<=Date.now()))throw Error('Maintenance lease lost');
      if(!owner && lease?.until>Date.now())throw Error('CN maintenance already running');
      if(owner)this.renewWriter(owner);
      const result=fn();
      if(result?.then)throw Error('Async transaction rejected');
      this.db.exec('COMMIT');
      return result;
    }catch(e){if(this.db.isTransaction)this.db.exec('ROLLBACK');throw e}
  }
  register({id,name,assetType,pricePrecision=2,market='CN'}){
    if(market!=='CN'||!/^\d{6}\.(SH|SZ|BJ)$/.test(id))throw Error('Invalid security');
    if(!this.db.isTransaction)return this.transaction(()=>this.register({id,name,assetType,pricePrecision,market}));
    return Number(this.db.prepare(`INSERT INTO security(code,name,asset,digits,state) VALUES(?,?,?,?,'candidate')`).run(id,name,assetType,pricePrecision).lastInsertRowid);
  }
  // Internal importer: caller owns the migration transaction and destination.
  importSeries(item,rows,online){
    if(!this.db.isTransaction)throw Error('Import requires a transaction');
    if(item.adjustmentType && item.adjustmentType!=='none')throw Error('Expected raw CN history');
    const sid=this.register(item);let first,last;
    for(const b of rows){const d=day(b.timestamp);if(d<=last)throw Error('Unsorted import');
      this.write(sid,b,online.get(b.timestamp)??origin.package);first??=d;last=d}
    if(rows.length)this.db.prepare(`UPDATE security SET first_day=?,last_day=?,bars=?,state='listed' WHERE sid=?`).run(first,last,rows.length,sid);
  }
  write(sid,b,source,update=false){
    if(!this.db.isTransaction)throw Error('Write requires a transaction');
    if ((b.adjustmentType != null && b.adjustmentType !== 'none') || (b.market != null && b.market !== 'CN') ||
        b.closed===false || b.stale!=null || b.quoteTimestamp!=null) throw Error('Expected raw closed CN bar');
    const [price,amount]=scales(source);
    const d=day(b.timestamp),o=integer(b.open,price),h=integer(b.high,price),l=integer(b.low,price),c=integer(b.close,price);
    const v=b.volume==null?null:integer(b.volume);
    if(b.turnover!=null && !Number.isFinite(b.turnover))throw Error('Invalid turnover');
    const a=b.turnover==null?null:source===origin.baostock?b.turnover:BigInt(integer(b.turnover,amount));
    if(update)this.change.run(o,h,l,c,v,a,source,sid,d);else this.put.run(sid,d,o,h,l,c,v,a,source);
  }
  history(id,{end=Date.UTC(2100,11,31),count=-1,timeframe='1d'}={}){
    const item=this.select.get(id);if(!item)return [];
    if(!Number.isInteger(count)||count< -1||!['1d','1w','1mo'].includes(timeframe))throw Error('Invalid page');
    const rows=this.tail.all(item.sid,day(end),timeframe==='1d'?count:-1).reverse().map(unpack);
    if(timeframe==='1d')return rows;
    const bars=timeframe==='1w'?aggregateWeekly(rows):aggregateMonthly(rows);
    return count===-1?bars:bars.slice(Math.max(0,bars.length-count));
  }
  // One complete basis per security. Never splice an adjusted tail into an older
  // basis, or fill missing adjusted prices using raw OHLC.
  replaceBaoProjection(id,rows,basis) {
    if(!basis?.trim() || !rows.length)throw Error('Missing qfq basis');
    return this.transaction(()=>this.replaceBaoProjectionInTransaction(id,rows,basis));
  }
  replaceBaoProjectionInTransaction(id,rows,basis){
      if(!this.db.isTransaction || !basis?.trim() || !rows.length)throw Error('Missing qfq transaction or basis');
      const item=this.select.get(id);
      if(!item || rows.length!==item.bars)throw Error('Incomplete qfq history');
      const previous=this.db.prepare('SELECT day,o,h,l,c,basis FROM qfq WHERE sid=? ORDER BY day').all(item.sid);
      if(previous.length===rows.length && previous.every((r,i)=>{
        const b=rows[i];return b.closed!==false && b.stale==null && b.quoteTimestamp==null && r.day*DAY===b.timestamp &&
          r.o===b.open && r.h===b.high && r.l===b.low && r.c===b.close && r.basis===basis;
      }))return false;
      this.db.prepare('DELETE FROM qfq WHERE sid=?').run(item.sid);
      const insert=this.db.prepare(`INSERT INTO qfq VALUES(?,?,?,?,?,?,'baostock',?)`);
      let last=-1;
      for(const b of rows){
        const d=day(b.timestamp);
        if(d<=last || ![b.open,b.high,b.low,b.close].every(Number.isFinite) || b.closed===false || b.stale!=null || b.quoteTimestamp!=null)throw Error('Invalid qfq history');
        insert.run(item.sid,d,b.open,b.high,b.low,b.close,basis);
        last=d;
      }
      this.bump();return true;
  }
  adjustedHistory(id,{timeframe='1d',count=-1}={}) {
    if(!Number.isInteger(count)||count< -1||!['1d','1w','1mo'].includes(timeframe))throw Error('Invalid page');
    const item=this.select.get(id);
    if(!item || !item.bars)return [];
    const rows=this.db.prepare(`SELECT q.day,q.o,q.h,q.l,q.c,d.volume,d.amount,d.source,q.basis
      FROM qfq q JOIN daily d USING(sid,day) WHERE q.sid=? ORDER BY q.day`).all(item.sid);
    if(rows.length!==item.bars || rows.some(r=>r.basis!==rows[0].basis))throw Error('Incomplete qfq history');
    const daily=rows.map(r=>({timestamp:r.day*DAY,open:r.o,high:r.h,low:r.l,close:r.c,volume:r.volume,
      turnover:r.amount==null?null:r.amount/scales(r.source)[1]}));
    const bars=timeframe==='1w'?aggregateWeekly(daily):timeframe==='1mo'?aggregateMonthly(daily):daily;
    return count===-1?bars:bars.slice(Math.max(0,bars.length-count));
  }
  entryBars(sid,after) {
    if(!Number.isFinite(after))return [];
    return this.following.all(sid,Math.floor(after/DAY)).map(unpack);
  }
  // Commit a validated batch and its resume cursor together. Existing package
  // records win over online quotes. A change needs explicit source evidence.
  apply(batch,options={}){
    return this.transaction(()=>this.applyInTransaction(batch,options),options.owner);
  }
  applyInTransaction(batch,{through,checkpoint,evidence,source=origin.online}={}){
    if(!this.db.isTransaction)throw Error('Batch requires transaction');
    const cutoff=day(through);
    if(!evidence?.trim()||![origin.online,origin.package,origin.baostock,origin.tushare].includes(source))throw Error('Missing source evidence');
      const result={added:0,changed:0,same:0,protectedHistory:0,conflicts:[],newEvidence:0};
      const seen=new Set();
      // A second response from a different TDX node may merely alternate
      // between conflicting versions. A matching quote is not a resolution.
      const clearReview=this.db.prepare("DELETE FROM review WHERE sid=? AND day=? AND source=? AND rule='totals'");
      for(const {id,bars} of batch){
        const item=this.select.get(id);if(!item||!['listed','suspended'].includes(item.state))throw Error(`Not active: ${id}`);
        let first=item.first_day,last=item.last_day,count=item.bars;
        for(const b of bars){
          const d=day(b.timestamp),key=`${id}:${d}`;
          if((b.instrumentId!=null && b.instrumentId!==id)||(b.adjustmentType!=null && b.adjustmentType!=='none')||
              (b.market!=null && b.market!=='CN'))throw Error('Expected matching raw CN history');
          if(seen.has(key)||d>cutoff||b.closed===false||b.quoteTimestamp!=null||b.stale!=null)throw Error('Duplicate, future or provisional bar');
          seen.add(key);
          if(item.asset!=='index'&&!(b.volume>0||b.turnover>0))throw Error('No trade');
          const old=this.one.get(item.sid,d);
          if(old){
            const prior=unpack(old);
            if(equal(prior,b)){
              if(source===origin.package && old[7]===origin.online && corroboratesVolume(prior,b,item.asset))clearReview.run(item.sid,d,origin.online);
              result.same++;continue;
            }
            // Online history is a gap source, not an authority for rewriting
            // earlier official package rows. Count these separately from disputes.
            if(source===origin.online && old[7]===origin.package &&
                (d<cutoff || corroboratesVolume(b,prior,item.asset))){result.protectedHistory++;continue}
            const rule=reviewDailyChange(prior,b,item.asset);
            // Index ZIP levels have two decimals; nodes may quote three. Keep the
            // verified ZIP unchanged if both the rounded levels and lot reconcile.
            // This is not authority to replace a stored online bar or lift a hold.
            if(source===origin.online && old[7]===origin.package && item.asset==='index' &&
                rule!=='price' && b.turnover>0 && b.turnover===prior.turnover && prior.volume>0 &&
                b.volume>0 && Math.abs(b.volume-prior.volume)<=100){result.protectedHistory++;continue;}
            // Package quantity reconciliation requires unchanged OHLC and amount.
            const exactVolume=source===origin.package&&corroboratesVolume(prior,b,item.asset);
            if(rule==='same' && old[7]===source){result.same++;continue}
            if(old[7]!==origin.online||!(exactVolume||(source===origin.online&&rule==='increase'))){
              const reason=rule==='same'?'precision':rule;
              result.conflicts.push({id,day:d,rule:reason});
              result.newEvidence+=this.db.prepare(`INSERT INTO review VALUES(?,?,?,?,?,?) ON CONFLICT(sid,day,source)
                DO UPDATE SET rule=excluded.rule,proposed=excluded.proposed,evidence=excluded.evidence
                WHERE review.rule<>'price' AND excluded.rule='price'`).run(
                item.sid,d,source,reason,JSON.stringify([b.open,b.high,b.low,b.close,b.volume,b.turnover]),evidence).changes;
              continue;
            }
            this.write(item.sid,b,source,true);
            if(exactVolume)clearReview.run(item.sid,d,origin.online);
            this.db.prepare('INSERT INTO revision(sid,day,old_bar,new_bar,evidence,created) VALUES(?,?,?,?,?,?)').run(item.sid,d,JSON.stringify(old),JSON.stringify(this.one.get(item.sid,d)),evidence,new Date().toISOString());
            result.changed++;
          }else{
            this.write(item.sid,b,source);result.added++;count++;first=first==null?d:Math.min(first,d);last=last==null?d:Math.max(last,d);
          }
        }
        if(count!==item.bars)this.db.prepare('UPDATE security SET first_day=?,last_day=?,bars=? WHERE sid=?').run(first,last,count,item.sid);
      }
      if(result.added||result.changed)this.bump();
      if(checkpoint!=null){
        const saved=typeof checkpoint==='object'?{...checkpoint,version:Number(this.getMeta.get('version')?.v??0)}:checkpoint;
        this.setMeta.run('cursor',JSON.stringify(saved));
      }
      return result;
  }
  scan({presets=[],filters={},lookbackDays=1}={}){
    const lookback=normalizeLiveScanLookbackDays(lookbackDays),count=scanHistoryLength(presets,lookback);
    const refs=this.db.prepare('SELECT day,ref,dividend FROM cash WHERE sid=? AND day BETWEEN ? AND ?');
    const ids=this.db.prepare(`SELECT sid,code,last_day FROM security WHERE asset='stock' AND state='listed' ORDER BY sid`).all();
    const latest=ids.reduce((v,x)=>Math.max(v,x.last_day??0),0),dates=new Set(),matches=[];let scanned=0;
    for(const {sid,code,last_day} of ids){if(last_day!==latest)continue;
      const rows=this.history(code,{count});scanned++;
      for(const r of refs.all(sid,day(rows[0].timestamp),latest)){
        const bar=rows.find(b=>b.timestamp===r.day*DAY);
        if(bar)Object.assign(bar,{cashDividend:r.dividend/1000000,previousClose:r.ref/1000});
      }
      for(const bar of rows)dates.add(bar.timestamp);
      const match=screenRecentCandles(rows,presets,{...filters,limitUpRatio:cnPriceLimitRatio(code),priceTick:0.01},lookback);
      if(match)matches.push({...match,instrumentId:code});
    }
    return {scanned,results:restrictMatchesToMarketDays(matches,dates,lookback)};
  }
}
