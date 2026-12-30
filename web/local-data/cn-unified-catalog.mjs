import {refreshNames} from './cn-catalog.mjs';
import {classifyTdxInstrument,usesFundTicks} from './tdx-day.mjs';
import {normalizeTdxDailyQuote} from './legacy-tdx-store.mjs';
import {TdxCorporateActionsClient} from './tdx-corporate-actions-client.mjs';
import {quantityIssue} from './cn-daily-review.mjs';
import {releaseQuality} from './cn-unified-quality.mjs';
import {origin} from './cn-unified-store.mjs';

const DAY=86400000;
// A directory listing alone is not a daily series. Exhaust the provider's
// available pages and require a closed target session before admitting it.
async function history(client,item,through,signal){
  const bars=[],seen=new Set();let oldest=Infinity;
  for(let start=0;start<64000;start+=800){
    const page=await client.fetchDailyBars(item.id,{assetType:item.assetType,start,count:800,signal});
    if(page.length>800)throw Error('Oversized candidate page');
    for(const b of page){
      if(b.timestamp>through)continue;
      if(!Number.isSafeInteger(b.timestamp)||b.timestamp%DAY||b.timestamp>=oldest||seen.has(b.timestamp)||
         b.closed===false||b.stale!=null||b.quoteTimestamp!=null||(b.instrumentId!=null&&b.instrumentId!==item.id))return null;
      seen.add(b.timestamp);
      if(b.volume===0&&b.turnover===0&&b.low===b.high)continue;
      const row=normalizeTdxDailyQuote(item.id,b,b.timestamp,item.assetType);
      if(!row||quantityIssue(row))return null;
      bars.push(row);
    }
    if(page.length<800){
      bars.sort((a,b)=>a.timestamp-b.timestamp);
      return bars.at(-1)?.timestamp===through?bars:null;
    }
    oldest=Math.min(...page.map(b=>b.timestamp));
  }
  return null;
}

// Staging uses a resumable writer lease. Published directories use optimistic
// validation so a crash during lookup cannot strand the visible WAL reader.
export async function completeTdxCatalog(store,{signal,lookup=refreshNames,factory=()=>new TdxCorporateActionsClient(),progress=()=>{},guard}={}){
  const owner=guard?undefined:store.claimWriter();
  const revision=store.db.prepare('PRAGMA data_version').get().data_version;
  let client;
  try{
    const coverage=JSON.parse(store.getMeta.get('zipCoverage')?.v??store.getMeta.get('migrationScope')?.v??'null');
    const cursor=JSON.parse(store.getMeta.get('cursor')?.v??'null');
    if(!coverage||!cursor?.complete||cursor.auditVersion!==1||coverage.historyRange!=='all'||
       cursor.version!==Number(store.getMeta.get('version')?.v??0)||!['accepted','review'].includes(cursor.quality))throw Error('Expected audited all-history ZIP');
    if(guard)releaseQuality(store,cursor);
    const instruments=store.db.prepare(`SELECT code id,asset assetType,last_day*86400000 lastTimestamp FROM security WHERE bars>0`).all();
    const {names,candidates,failed,verified}=await lookup(instruments,{});
    signal?.throwIfAborted();
    const pending=candidates.filter(i=>coverage.assets.includes(i.assetType)&&['fund','stock'].includes(i.assetType)&&
      /^\d{6}\.(SH|SZ|BJ)$/.test(i.id)&&classifyTdxInstrument(i.id)===i.assetType&&!store.select.get(i.id));
    if(pending.length>512)throw Error('Unexpected candidate count');
    const accepted=[],deferred=[];
    for(const item of pending){
      signal?.throwIfAborted();
      if(owner)store.transaction(()=>{},owner);
      client??=factory();
      const bars=await history(client,item,cursor.through,signal);
      if(bars)accepted.push({item,bars});else deferred.push(item.id);
      progress({phase:'catalog',next:accepted.length+deferred.length,total:pending.length});
    }
    signal?.throwIfAborted();
    return store.transaction(()=>{
      if(guard && store.db.prepare('PRAGMA data_version').get().data_version!==revision)throw Error('Catalog base changed concurrently');
      const set=store.db.prepare('UPDATE security SET name=? WHERE code=? AND name<>?');
      let renamed=0;
      for(const {id} of instruments)if(names[id])renamed+=set.run(names[id],id,names[id]).changes;
      for(const {item,bars} of accepted){
        store.importSeries({...item,pricePrecision:usesFundTicks(item.id)?3:2},bars,new Map(bars.map(b=>[b.timestamp,origin.online])));
        store.db.prepare('INSERT INTO life(sid,day,kind,detail,evidence) VALUES(?,?,?,?,?)').run(
          store.select.get(item.id).sid,cursor.through/DAY,'listed',item.id,'Exchange directory + TDX closed daily history');
      }
      if(renamed||accepted.length){
        store.bump();cursor.version++;
        const value=JSON.stringify(cursor);store.setMeta.run('cursor',value);store.setMeta.run(`dailyAudit:${cursor.through}`,value);
      }
      const report={verified,renamed,failed,admitted:accepted.map(x=>x.item.id),deferred,through:cursor.through};
      store.setMeta.run('catalogAudit',JSON.stringify(report));
      if(guard){releaseQuality(store,cursor);guard();signal?.throwIfAborted();}
      return report;
    },owner);
  }finally{if(owner)store.releaseWriter(owner);client?.close();}
}
