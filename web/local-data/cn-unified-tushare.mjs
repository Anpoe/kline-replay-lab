import {latestClosedCnDate} from './cn-maintenance.mjs';
import {tushareGroups,tushareReader} from './tushare-cn.mjs';
import {origin} from './cn-unified-store.mjs';
import {quantityIssue} from './cn-daily-review.mjs';
import {releaseQuality} from './cn-unified-quality.mjs';

const DAY=86400000;
const compact=timestamp=>new Date(timestamp).toISOString().slice(0,10).replaceAll('-','');
// The caller supplies the existing normalized request adapter. Do not persist
// request parameters, credentials or raw provider errors with release metadata.
export async function updateTushareDaily(store,{request,now=()=>new Date(),signal=new AbortController().signal,
  progress=()=>{},throttle=350,allowRestricted=false,guard}={}){
  if(typeof request!=='function')throw Error('Missing Tushare request adapter');
  const revision=store.db.prepare('PRAGMA data_version').get().data_version;
  const version=Number(store.getMeta.get('version')?.v??0);
  const prior=JSON.parse(store.getMeta.get('cursor')?.v??'null');
  if(!store.getMeta.get('verified')||store.getMeta.get('writer')||
     (prior?!prior.complete||prior.version!==version:Number(store.getMeta.get('verifiedVersion')?.v)!==version))throw Error('Expected verified daily base');
  const through=Date.parse(latestClosedCnDate(now));
  const instruments=store.db.prepare(`SELECT code id,asset assetType,last_day*86400000 lastTimestamp FROM security
    WHERE state='listed' AND bars>0 ORDER BY sid`).all();
  const universe=new Map();
  for(const {ids} of tushareGroups(instruments).values())for(const id of ids)universe.set(id,null);
  const groups={};
  for(const item of instruments){
    if(!universe.has(item.id))continue;
    const key=`${item.assetType}:${item.id.slice(-2)}`;
    const group=groups[key]??={day:0,expected:0,received:0};
    const day=item.lastTimestamp/DAY;
    if(day>group.day){group.day=day;group.expected=0;}
    if(day===group.day)group.expected++;
    universe.set(item.id,{...item,key});
  }
  if(!universe.size)throw Error('No supported Tushare instruments');
  const baseline=Math.min(...Object.values(groups).map(g=>g.day))*DAY;
  if(prior?.through>through || instruments.some(i=>i.lastTimestamp>through))throw Error('Invalid cutoff');
  if(baseline===through)return {through,added:0,changed:0,version,upToDate:true};
  if(through-baseline>60*DAY)throw Error('Tushare catch-up exceeds 60 calendar days');
  const dates=[];
  for(let d=baseline+DAY;d<=through;d+=DAY)dates.push(compact(d));
  const read=tushareReader({instruments,dates,signal,throttle,progress,repair:true,request:async(api,params)=>{
    const reply=await request(api,params);
    if(api!=='trade_cal' && (reply.invalid || !Array.isArray(reply.rows)))throw Error('Invalid Tushare rows');
    return reply;
  }});
  const pending=new Map(),audits=[];
  for(const [position,date] of dates.entries()){
    const timestamp=baseline+(position+1)*DAY;
    const {rows}=await read(date,position);
    if(!rows.length)continue;
    const received=new Set(),quantityIssues=[],unverified=[];
    for(const row of rows){
      const item=universe.get(row.instrumentId);
      if(!item || row.timestamp!==timestamp || received.has(item.id) || row.closed===false || row.stale!=null || row.quoteTimestamp!=null)
        throw Error('Invalid Tushare session');
      received.add(item.id);
      if(item.lastTimestamp>=timestamp)continue;
      const reason=item.assetType==='index'?null:quantityIssue(row);
      if(reason)quantityIssues.push({id:item.id,reason});
      if(!pending.has(item.id))pending.set(item.id,[]);
      pending.get(item.id).push(row);
    }
    const auditGroups={};
    for(const [key,g] of Object.entries(groups)){
      if(g.day*DAY>=timestamp)continue;
      const active=[...universe.values()].filter(i=>i.key===key && i.lastTimestamp===g.day*DAY);
      const missing=active.filter(i=>!received.has(i.id));
      const count=active.length-missing.length;
      if(!active.length || count<active.length*0.8)throw Error(`Insufficient Tushare coverage ${date} ${key}`);
      auditGroups[key]={day:g.day,expected:active.length,received:count};
      unverified.push(...missing.map(i=>i.id));
      g.day=timestamp/DAY;
    }
    for(const id of received){const item=universe.get(id);item.lastTimestamp=Math.max(item.lastTimestamp,timestamp);}
    audits.push({through:timestamp,groups:auditGroups,quantityIssues,unverified,noTrade:[],complete:true,auditVersion:1,provider:'tushare'});
  }
  signal.throwIfAborted();
  if(!audits.length)return {through,added:0,changed:0,version,holiday:true};
  return store.transaction(()=>{
    if(store.db.prepare('PRAGMA data_version').get().data_version!==revision || Number(store.getMeta.get('version')?.v??0)!==version)throw Error('Daily base changed concurrently');
    const result=store.applyInTransaction([...pending].map(([id,bars])=>({id,bars})),{through,source:origin.tushare,evidence:'Tushare classified daily'});
    if(result.conflicts.length)throw Error('Unexpected Tushare overlap');
    for(const audit of audits){
      const key=`dailyAudit:${audit.through}`;
      const old=JSON.parse(store.getMeta.get(key)?.v??'null');
      if(old){
        audit.unverified=[...new Set([...old.unverified,...audit.unverified])];
        audit.quantityIssues.push(...old.quantityIssues);audit.noTrade=old.noTrade;
        audit.groups={...old.groups,...audit.groups};
      }
      audit.version=Number(store.getMeta.get('version').v);
      audit.quality=audit.unverified.length||audit.quantityIssues.length?'review':'accepted';
      store.setMeta.run(key,JSON.stringify(audit));
    }
    const current=audits.at(-1);
    if(current.through<(prior?.through??0))throw Error('Stale Tushare target');
    store.setMeta.run('cursor',JSON.stringify(current));
    const quality=releaseQuality(store,current);
    if(quality.status==='restricted' && allowRestricted!==true)throw Error('Unresolved daily evidence');
    store.setMeta.run('restrictedRelease',quality.status==='restricted'?'1':'0');
    guard?.();signal.throwIfAborted();
    if(Date.parse(latestClosedCnDate(now))!==through)throw Error('Closed session changed');
    return {through:current.through,added:result.added,changed:result.changed,version:current.version,publication:quality.status,held:Object.keys(quality.holds).length};
  });
}
