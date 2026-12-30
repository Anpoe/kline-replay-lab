import {releaseQuality} from './cn-unified-quality.mjs';
import {quantityIssue} from './cn-daily-review.mjs';
import {latestClosedCnDate} from './cn-maintenance.mjs';
import {normalizeTdxDailyQuote} from './legacy-tdx-store.mjs';
import {dailyFirstPageSize,prefetchDailyPages} from './tdx-daily-prefetch.mjs';
import {TdxCorporateActionsClient} from './tdx-corporate-actions-client.mjs';

const DAY=86400000;
function connect(lane){
  const c=new TdxCorporateActionsClient({idleTimeoutMs:30000});
  c.hostCursor=lane%c.hosts.length;
  return c;
}
// Only completed chunks advance the durable cursor. Keyset pagination means a
// new listing never shifts the cursor. A new session always rechecks stale tails.
export async function syncUnified(store,options={}) {
  const owner=store.claimWriter();
  try { return await run(store,owner,options); }
  finally { store.releaseWriter(owner); }
}

// Build the reference universe from the last actual session in each group,
// not the entire historical directory (which includes retired securities).
function baseline(store,target,priorGroups) {
  const previous=store.db.prepare(`SELECT day FROM daily WHERE sid=? AND day<? ORDER BY day DESC LIMIT 1`);
  const groups=priorGroups??{};
  const reference=new Map();
  for(const row of store.db.prepare(`SELECT sid,code,asset,last_day FROM security WHERE state='listed'`).all()) {
    const key=`${row.asset}:${row.code.slice(-2)}`;
    const group=groups[key]??={day:0,expected:0,received:0};
    const day=row.last_day<target?row.last_day:previous.get(row.sid,target)?.day;
    if(!day)continue;
    reference.set(row.sid,day);
    if(priorGroups)continue;
    if(day>group.day){group.day=day;group.expected=0;}
    if(day===group.day)group.expected++;
  }
  return {groups,reference};
}

// A flat zero-quantity placeholder is evidence of a provider-reported no-trade
// day, not evidence that the exchange suspended the security. Never fabricate
// a bar or use these placeholders to satisfy the market coverage threshold.
function isNoTrade(store,item,b,target){
  if(!['stock','fund'].includes(item.assetType) || item.last_day>=target || b.volume!==0 || b.turnover!==0 ||
     !(b.close>0) || b.open!==b.close || b.low!==b.close || b.high!==b.close)return false;
  return store.history(item.id,{count:1})[0]?.close===b.close;
}

// Published databases use connection-local staging. Only the final checked
// transaction modifies main; a crash during fetch discards the temporary rows.
export async function updatePublishedDaily(store,options={}){
  const version=Number(store.getMeta.get('version')?.v??0);
  const cursor=JSON.parse(store.getMeta.get('cursor')?.v??'null');
  if(!store.getMeta.get('verified') || store.getMeta.get('writer') ||
     (cursor ? !cursor.complete || cursor.version!==version : Number(store.getMeta.get('verifiedVersion')?.v)!==version))throw Error('Expected verified daily base');
  const revision=store.db.prepare('PRAGMA data_version').get().data_version;
  store.db.exec('CREATE TEMP TABLE incoming(seq INTEGER PRIMARY KEY, payload TEXT NOT NULL) STRICT');
  try{
    const insert=store.db.prepare('INSERT INTO incoming(payload) VALUES(?)');
    const stage={save:batch=>insert.run(JSON.stringify(batch)),version,revision,previous:cursor?.through??0,
      allowRestricted:options.allowRestricted===true,guard:options.guard};
    return await run(store,null,{...options,resume:false},stage);
  }finally{store.db.exec('DROP TABLE temp.incoming');}
}

async function run(store,owner,{now=()=>new Date(),signal=new AbortController().signal,
  factory=connect,lanes=4,chunk=64,resume=true,scheduledReview=false,progress=()=>{}},stage){
  if(![1,2,4,6,8].includes(lanes)||!Number.isInteger(chunk)||chunk<1||chunk>256)throw Error('Unsafe batch settings');
  const through=Date.parse(latestClosedCnDate(now)),target=through/DAY;
  if(!Number.isInteger(target) || (stage && through<stage.previous))throw Error('Invalid cutoff');
  const prior=JSON.parse(store.getMeta.get('cursor')?.v??'null');
  signal.throwIfAborted();
  const sameVersion=prior?.through===through && prior.version===Number(store.getMeta.get('version')?.v??0);
  const continuing=resume && sameVersion && prior.complete===false && prior.groups && prior.auditVersion===1 && !prior.retry;
  const after=continuing?prior.sid:0;
  const tailReview=continuing?prior.tailReview:Boolean(scheduledReview && sameVersion && prior.complete && prior.quality==='accepted');
  const {groups,reference}=baseline(store,target,continuing?prior.groups:null);
  const unverified=continuing?[...prior.unverified??[]]:[];
  const noTrade=continuing?[...prior.noTrade]:[];
  const quantityIssues=continuing?[...prior.quantityIssues]:[];
  const checkpoint=(sid)=>({through,sid,complete:false,groups,tailReview,unverified,noTrade,quantityIssues,auditVersion:1});
  const items=store.db.prepare(`SELECT sid,code AS id,asset AS assetType,last_day FROM security
    WHERE sid>? AND state IN ('listed','suspended') ORDER BY sid`).all(after);
  const stats={through,after,processed:0,received:0,valid:0,added:0,changed:0,conflicts:0,protectedHistory:0,historicalDifferences:0,unverified,downshifts:0};
  stats.tailReview=tailReview;
  let offset=0,width=lanes,failures=0,paging,newEvidence=0;
  const replace=lane=>{failures++;return factory(lane)};
  try{
    while(offset<items.length){
      signal.throwIfAborted();
      const clients=Array.from({length:width},(_,i)=>factory(i));
      const pages=prefetchDailyPages(items,offset,clients,signal,replace,tailReview);
      try{
        while(offset<items.length){
          const batch=[];let valid=0,received=0;const missing=[];
          for(let i=offset;i<Math.min(items.length,offset+chunk);i++){
            const item=items[i],bars=[],seen=new Set();
            let reportedZero=false;
            const start=Math.min(item.last_day+1,target-29)*DAY;
            let page=await pages.take(i),count=dailyFirstPageSize(item,tailReview),cursor=0,oldest=Infinity;
            for(;;){
              signal.throwIfAborted();received+=page.length;
              for(const b of page){
                if(b.timestamp>through||b.timestamp<start)continue;
                if(b.closed===false||b.quoteTimestamp!=null||b.stale!=null||(b.instrumentId!=null&&b.instrumentId!==item.id))throw Error(`Invalid daily evidence: ${item.id}`);
                if(seen.has(b.timestamp))throw Error(`Repeated date: ${item.id}`);
                seen.add(b.timestamp);
                if(b.timestamp===through && isNoTrade(store,item,b,target))reportedZero=true;
                const row=normalizeTdxDailyQuote(item.id,b,b.timestamp,item.assetType);
                if(row&&(item.assetType==='index'||row.volume>0||row.turnover>0))bars.push(row);
              }
              if(count===2||page.length<count||page.some(b=>b.timestamp<=start))break;
              const first=Math.min(...page.map(b=>b.timestamp));cursor+=page.length;
              if(!Number.isFinite(first)||first>=oldest||cursor>64000)throw Error(`Paging stalled: ${item.id}`);
              oldest=first;count=800;paging??=factory(lanes+2);
              page=await paging.fetchDailyBars(item.id,{assetType:item.assetType,count,start:cursor,signal});
            }
            const group=groups[`${item.assetType}:${item.id.slice(-2)}`];
            const expected=group && reference.get(item.sid)===group.day;
            const latest=bars.find(b=>b.timestamp===through);
            if(latest){
              valid++;
              if(expected)group.received++;
              const reason=item.assetType==='index'?null:quantityIssue(latest);
              if(reason)quantityIssues.push({id:item.id,reason});
            } else if(reportedZero && expected)noTrade.push(item.id);
            else if(item.last_day===target || expected)missing.push(item.id);
            batch.push({id:item.id,bars});
          }
          signal.throwIfAborted();
          if(!received && batch.some(({id})=>store.select.get(id).state!=='suspended'))throw Error('No historical response for batch');
          unverified.push(...missing);
          const sid=items[offset+batch.length-1].sid;
          if(stage)stage.save(batch);
          else accumulate(store.apply(batch,{through,owner,evidence:'TDX historical daily',checkpoint:checkpoint(sid)}));
          offset+=batch.length;stats.processed=offset;stats.received+=received;stats.valid+=valid;
          progress({...stats,unverified:[...unverified]});
          if(failures>=2&&width>1&&offset<items.length){width=Math.max(1,Math.floor(width/2));failures=0;stats.downshifts++;break}
        }
      }finally{await pages.stop()}
    }
    signal.throwIfAborted();
    stats.groups=groups;
    stats.alerts=Object.entries(groups).filter(([,g])=>g.expected>0 && g.received<g.expected*0.8).map(([key])=>key);
    const covered=Object.values(groups).some(g=>g.received>0) && !stats.alerts.length;
    if(stage && !covered)throw Error('Insufficient group coverage');
    store.transaction(()=>{
      if(stage){
        if(store.db.prepare('PRAGMA data_version').get().data_version!==stage.revision ||
            Number(store.getMeta.get('version')?.v??0)!==stage.version)throw Error('Daily base changed concurrently');
        for(const {payload} of store.db.prepare('SELECT payload FROM temp.incoming ORDER BY seq').iterate()){
          accumulate(store.applyInTransaction(JSON.parse(payload),{through,evidence:'TDX historical daily'}));
        }
        const changedAudit=!sameVersion || ['quantityIssues','unverified','noTrade'].some(key=>
          JSON.stringify(prior[key])!==JSON.stringify(({quantityIssues,unverified,noTrade})[key]));
        if(!stats.added && !stats.changed && (newEvidence || changedAudit))store.bump();
      }
      const conflicts=store.db.prepare('SELECT COUNT(*) n FROM review WHERE day=?').get(target).n;
      stats.pendingConflicts=conflicts;
      stats.noTrade=noTrade;
      stats.quantityIssues=quantityIssues;
      stats.quality=!covered?'insufficient':conflicts || unverified.length || quantityIssues.length?'review':'accepted';
      const audit={...checkpoint(items.at(-1)?.sid??after),complete:covered,retry:stats.quality!=='accepted',
        pendingConflicts:conflicts,quality:stats.quality,version:Number(store.getMeta.get('version')?.v??0)};
      const value=JSON.stringify(audit);
      store.setMeta.run('cursor',value);
      // A resume cursor moves on to tomorrow. Keep the last completed audit
      // for each session, including zero-trade reports and quantity exceptions.
      store.setMeta.run(`dailyAudit:${through}`,value);
      if(stage){
        const quality=releaseQuality(store,audit);
        if(quality.status==='restricted' && !stage.allowRestricted)throw Error('Unresolved daily evidence');
        store.setMeta.run('restrictedRelease',quality.status==='restricted'?'1':'0');
        stats.publication=quality.status;
        stats.held=Object.keys(quality.holds).length;
        stats.version=audit.version;
        stage.guard?.();
        signal.throwIfAborted();
        if(Date.parse(latestClosedCnDate(now))!==through)throw Error('Closed session changed');
      }
    },owner);
    return stats;
    function accumulate(result){
      newEvidence+=result.newEvidence;
      stats.added+=result.added;stats.changed+=result.changed;stats.protectedHistory+=result.protectedHistory;
      for(const conflict of result.conflicts){
        if(conflict.day===target)stats.conflicts++;else stats.historicalDifferences++;
      }
    }
  }finally{paging?.close()}
}
