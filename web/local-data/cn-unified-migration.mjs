import {createHash} from 'node:crypto';
import {readFileSync,realpathSync} from 'node:fs';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {setImmediate as yieldTurn} from 'node:timers/promises';
import {parseTdxDayBuffer,aggregateWeekly,aggregateMonthly} from './tdx-day.mjs';
import {origin} from './cn-unified-store.mjs';
import {quantityIssue} from './cn-daily-review.mjs';
import {latestClosedCnDate} from './cn-maintenance.mjs';

const fields=['timestamp','open','high','low','close','volume','turnover'];
const fingerprint=bytes=>createHash('sha256').update(bytes).digest('hex');
function checkRows(id,expected,actual) {
  if(actual.length!==expected.length)throw Error(`Length mismatch: ${id}`);
  for(let i=0;i<expected.length;i++)for(const key of fields){
    if(expected[i][key]!==actual[i][key])throw Error(`Migration mismatch: ${id} ${i} ${key}`);
  }
}

// Offline rehearsal only. Source must be an immutable snapshot; no pointer
// switch, no deletion, no initialization of a legacy store or its task files.
export async function stageTdxSnapshot(store,source,{chunk=50,signal,progress=()=>{},now,tradeDaysOnly=false}={}) {
  if(!Number.isInteger(chunk)||chunk<1||chunk>256)throw Error('Invalid migration chunk');
  const root=realpathSync(source),manifestFile=path.join(root,'tdx','manifest.json');
  const raw=readFileSync(manifestFile,'utf8'),m=JSON.parse(raw);
  if(m.incrementalSource!=='tdx-realtime'||(m.adjustmentType??'none')!=='none'||m.includeCorporateActions ||
     !m.datasetVersion || !Array.isArray(m.instruments)||!m.instruments.length)throw Error('Unsupported migration source');
  const through=Date.parse(latestClosedCnDate(now));
  const db=new DatabaseSync(path.join(root,'tdx','tushare-overlay.sqlite'),{readOnly:true});
  let owner;
  try {
    owner=store.claimWriter();
    if(store.getMeta.get('verified')||store.getMeta.get('cursor'))throw Error('Expected unpublished migration staging');
    const signature=fingerprint(tradeDaysOnly?'trade-days-v2:'+raw:raw);
    const prior=JSON.parse(store.getMeta.get('migration')?.v??'null');
    const start=prior?.next??0;
    if((prior && prior.signature!==signature)||!Number.isInteger(start)||start<0||start>m.instruments.length ||
       store.db.prepare('SELECT count(*) n FROM security').get().n!==start)throw Error('Source or staging changed');
    const version=()=>db.prepare('PRAGMA data_version').get().data_version,initial=version();
    db.exec('BEGIN');
    const query=db.prepare('SELECT * FROM daily_overlay WHERE instrument_id=? ORDER BY timestamp');
    function series(item) {
      const file=realpathSync(path.resolve(root,item.relativePath));
      if(!file.startsWith(root+path.sep)||!file.endsWith('.day'))throw Error('Invalid archive path');
      const data=readFileSync(file);
      if(data.length%32)throw Error(`Truncated archive: ${item.id}`);
      const bars=new Map(parseTdxDayBuffer(data,{instrumentId:item.id}).map(b=>[b.timestamp,b]));
      const sources=new Map();
      for(const row of query.all(item.id)) {
        if(!['tdx-realtime-daily','tdx-official-gap-repair'].includes(row.source)||row.volume_unit!=='shares'||sources.has(row.timestamp))throw Error(`Unverified source: ${item.id}`);
        sources.set(row.timestamp,row.source==='tdx-realtime-daily'?origin.online:origin.repair);
        bars.set(row.timestamp,row);
      }
      const rows=[...bars.values()].sort((a,b)=>a.timestamp-b.timestamp);
      if(!rows.length||rows.length!==item.barCount||rows[0].timestamp!==item.firstTimestamp||
         rows.at(-1).timestamp!==item.lastTimestamp||item.lastTimestamp>through)throw Error(`Manifest mismatch: ${item.id}`);
      if(!tradeDaysOnly || item.assetType==='index')return {rows,sources};
      const traded=rows.filter(b=>b.volume!==0 || b.turnover!==0 || b.high!==b.low);
      const placeholders=[];
      for(const b of rows){
        if(b.volume!==0 || b.turnover!==0 || b.high!==b.low || !sources.has(b.timestamp))continue;
        // Only exclude an overlay when the underlying .day agrees. Preserve
        // provenance separately, never resurrect a conflicting archived trade.
        const base=parseTdxDayBuffer(data,{instrumentId:item.id}).find(row=>row.timestamp===b.timestamp);
        if(!base || fields.some(key=>base[key]!==b[key]))throw Error(`Unverified overlay: ${item.id}`);
        placeholders.push({id:item.id,timestamp:b.timestamp,source:sources.get(b.timestamp)});
        sources.delete(b.timestamp);
      }
      return {rows:traded,sources,placeholders};
    }
    for(let i=start;i<m.instruments.length;i+=chunk){
      signal?.throwIfAborted();
      const part=m.instruments.slice(i,i+chunk),next=i+part.length;
      store.transaction(()=>{
        for(const item of part){const {rows,sources}=series(item);store.importSeries(item,rows,sources);}
        store.setMeta.run('migration',JSON.stringify({signature,next}));
      },owner);
      progress({phase:'import',next,total:m.instruments.length});
      await yieldTurn();
    }
    // Re-read even the previously committed prefix. A changed .day or overlay
    // cannot pass by reusing a cursor for the same manifest.
    const origins=store.db.prepare('SELECT day,source FROM daily WHERE sid=? AND source<>1 ORDER BY day');
    let checked=0,overlays=0,excluded=0;
    const target=Math.max(...m.instruments.map(i=>i.lastTimestamp));
    const groups={},quantityIssues=[],excludedOverlays=[];
    for(const [i,item] of m.instruments.entries()){
      signal?.throwIfAborted();
      if(i%chunk===0){
        store.transaction(()=>{},owner);
        progress({phase:'verify',next:i,total:m.instruments.length});
        await yieldTurn();
      }
      const {rows,sources,placeholders=[]}=series(item),security=store.select.get(item.id);
      excludedOverlays.push(...placeholders);
      excluded+=item.barCount-rows.length;
      if(!security || security.bars!==rows.length || security.name!==item.name || security.asset!==item.assetType ||
         security.digits!==(item.pricePrecision??2)||(rows.length && (security.first_day*86400000!==rows[0].timestamp||
         security.last_day*86400000!==rows.at(-1).timestamp)))throw Error(`Security mismatch: ${item.id}`);
      if(!rows.length)continue;
      const actual=store.history(item.id);
      checkRows(item.id,rows,actual);
      const recorded=origins.all(security.sid);
      if(recorded.length!==sources.size||recorded.some(r=>sources.get(r.day*86400000)!==r.source))throw Error(`Origin mismatch: ${item.id}`);
      if(i%100===0 || i===m.instruments.length-1){
        checkRows(item.id,aggregateWeekly(rows),store.history(item.id,{timeframe:'1w'}));
        checkRows(item.id,aggregateMonthly(rows),store.history(item.id,{timeframe:'1mo'}));
      }
      const key=`${item.assetType}:${item.id.slice(-2)}`;
      const group=groups[key]??={day:0,expected:0,received:0};
      const current=actual.at(-1).timestamp===target;
      const previous=(current?actual.at(-2):actual.at(-1))?.timestamp;
      if(previous){
        const d=previous/86400000;
        if(d>group.day)Object.assign(group,{day:d,expected:0,received:0});
        if(d===group.day){group.expected++;if(current)group.received++;}
      }
      if(current && item.assetType!=='index'){
        const reason=quantityIssue(actual.at(-1));
        if(reason)quantityIssues.push({id:item.id,reason});
      }
      checked+=actual.length;overlays+=recorded.length;
    }
    if(overlays+excludedOverlays.length!==db.prepare('SELECT COUNT(*) n FROM daily_overlay').get().n)throw Error('Orphan overlay rows');
    db.exec('COMMIT');
    if(store.db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||store.db.prepare('PRAGMA foreign_key_check').get())throw Error('Invalid staging database');
    signal?.throwIfAborted();
    if(version()!==initial||readFileSync(manifestFile,'utf8')!==raw)throw Error('Migration source changed');
    store.transaction(()=>{
      store.setMeta.run('initialSource','tdx-zip');
      store.setMeta.run('verifiedVersion',store.getMeta.get('version')?.v??'0');
      store.setMeta.run('verified',m.datasetVersion);
      const covered=Object.values(groups).every(g=>g.received>=g.expected*0.8) && Object.values(groups).some(g=>g.received>0);
      const audit=JSON.stringify({through:target,groups,quantityIssues,noTrade:[],unverified:[],auditVersion:1,
        complete:covered,quality:!covered?'insufficient':quantityIssues.length?'review':'accepted',
        retry:!covered||!!quantityIssues.length,version:Number(store.getMeta.get('version')?.v??0)});
      store.setMeta.run('cursor',audit);
      store.setMeta.run(`dailyAudit:${target}`,audit);
      store.setMeta.run('migrationAudit',JSON.stringify({through:target,quantityIssues,excluded,excludedOverlays}));
      if(tradeDaysOnly)store.setMeta.run('migrationScope',JSON.stringify({historyRange:m.historyRange,assets:m.assets}));
    },owner);
    return {start,checked,overlays,...(tradeDaysOnly?{excluded,excludedOverlays:excludedOverlays.length}:{})};
  } finally {
    db.close();
    if(owner)store.releaseWriter(owner);
  }
}
