import {createHash} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {crc32} from 'node:zlib';
import unzipper from 'unzipper';
import {latestClosedCnDate} from './cn-maintenance.mjs';
import {CN_ASSET_TYPES} from './cn-asset-scope.mjs';
import {classifyTdxInstrument,fallbackInstrumentName,instrumentIdFromEntry,parseTdxDayBuffer,usesFundTicks} from './tdx-day.mjs';
import {quantityIssue} from './cn-daily-review.mjs';
import {origin} from './cn-unified-store.mjs';

const DAY=86400000;
export async function archiveDigest(file,signal){
  const hash=createHash('sha256');
  for await(const part of createReadStream(file,{signal}))hash.update(part);
  return hash.digest('hex');
}
async function readBars({entry,id,assetType},range,signal){
  if(!Number.isSafeInteger(entry.uncompressedSize)||entry.uncompressedSize>1024*1024||entry.uncompressedSize%32)throw Error(`Invalid day size: ${id}`);
  const chunks=[];let size=0;
  for await(const chunk of entry.stream()){
    signal?.throwIfAborted();
    size+=chunk.length;
    if(size>entry.uncompressedSize)throw Error(`Oversized archive entry: ${id}`);
    chunks.push(chunk);
  }
  const data=Buffer.concat(chunks);
  if(size!==entry.uncompressedSize||crc32(data)!==entry.crc32)throw Error(`Invalid day CRC: ${id}`);
  const rows=parseTdxDayBuffer(data,{instrumentId:id,...range});
  // A zero-trade placeholder is not an executable session. Do this before
  // both import and verification, not in the shared legacy .day parser.
  if(assetType==='index')return rows;
  return rows.filter(b=>b.volume!==0 || b.turnover!==0 || b.high!==b.low);
}
function describe(id,assetType,names){
  return {id,assetType,market:'CN',pricePrecision:usesFundTicks(id)?3:2,
    name:names[id] || fallbackInstrumentName(id,assetType)};
}
// The ZIP is input, never a second permanent history store. Resume only with
// the same archive, selected assets and closed-date window. No network I/O
// or decompression inside SQLite transactions.
export async function stageTdxZip(store,file,{
  now=()=>new Date(),signal,progress=()=>{},assets=['stock','index','fund'],historyRange='all',
  names={},chunk=32,expectedChecksum,
}={}){
  signal?.throwIfAborted();
  if(!Array.isArray(assets)||!assets.length||assets.some(a=>!CN_ASSET_TYPES.has(a))||
      !['all','10y','20y'].includes(historyRange)||!Number.isInteger(chunk)||chunk<1||chunk>128)throw Error('Invalid ZIP plan');
  const clock=now();
  const endTimestamp=Date.parse(latestClosedCnDate(()=>clock));
  const startTimestamp=historyRange==='all'?undefined:Date.UTC(clock.getUTCFullYear()-parseInt(historyRange,10),0,1);
  const range={startTimestamp,endTimestamp};
  const owner=store.claimWriter();
  try {
    if(['verified','cursor','migration','initialSource'].some(k=>store.getMeta.get(k)))throw Error('Expected unpublished ZIP staging');
    const checksum=await archiveDigest(file,signal);
    if(expectedChecksum && checksum!==expectedChecksum)throw Error('ZIP checksum mismatch');
    const signature=createHash('sha256').update(JSON.stringify(['trade-days-v2',checksum,[...new Set(assets)].sort(),range])).digest('hex');
    const directory=await unzipper.Open.file(file);
    const unique=new Map();
    for(const entry of directory.files){
      const id=instrumentIdFromEntry(entry.path);
      if(!id)continue;
      const assetType=classifyTdxInstrument(id);
      if(!assets.includes(assetType))continue;
      if(unique.has(id))throw Error(`Duplicate ZIP security: ${id}`);
      unique.set(id,{entry,id,assetType});
    }
    const entries=[...unique.values()].sort((a,b)=>a.id.localeCompare(b.id));
    const prior=JSON.parse(store.getMeta.get('zipImport')?.v??'null');
    const start=prior?.next??0;
    let indexed=prior?.indexed??0;
    if((prior && prior.signature!==signature)||!Number.isInteger(start)||start<0||start>entries.length||
       store.db.prepare('SELECT count(*) n FROM security').get().n!==indexed)throw Error('ZIP, cutoff, plan or staging changed');
    for(let i=start;i<entries.length;i+=chunk){
      const batch=[];
      for(const entry of entries.slice(i,i+chunk)){
        signal?.throwIfAborted();
        const bars=await readBars(entry,range,signal);
        if(bars.length)batch.push({item:describe(entry.id,entry.assetType,names),bars});
      }
      signal?.throwIfAborted();
      const next=Math.min(i+chunk,entries.length);
      store.transaction(()=>{
        for(const {item,bars} of batch)store.importSeries(item,bars,new Map());
        indexed+=batch.length;
        store.setMeta.run('zipImport',JSON.stringify({signature,next,indexed}));
      },owner);
      progress({phase:'import',next,total:entries.length,indexed});
    }
    if(!indexed)throw Error('No closed daily history in ZIP');
    const check=store.db.prepare('SELECT 1 FROM daily WHERE sid=? AND source<>? LIMIT 1');
    let checked=0,verified=0,latest=0;
    const groups={},quantityIssues=[];
    for(const [i,entry] of entries.entries()){
      signal?.throwIfAborted();
      if(i%chunk===0){
        store.transaction(()=>{},owner);
        progress({phase:'verify',next:i,total:entries.length,indexed});
      }
      const expected=await readBars(entry,range,signal);
      const row=store.select.get(entry.id);
      if(!expected.length && !row)continue;
      const item=describe(entry.id,entry.assetType,names);
      if(!row||!expected.length||row.asset!==item.assetType||row.name!==item.name||row.digits!==item.pricePrecision||
         row.bars!==expected.length||row.first_day*DAY!==expected[0].timestamp||row.last_day*DAY!==expected.at(-1).timestamp||
         check.get(row.sid,origin.package))throw Error(`ZIP metadata mismatch: ${entry.id}`);
      const actual=store.history(entry.id);
      if(expected.length!==actual.length)throw Error(`ZIP coverage mismatch: ${entry.id}`);
      for(const [j,b] of expected.entries()){
        for(const field of ['timestamp','open','high','low','close','volume','turnover']){
          if(b[field]!==actual[j][field])throw Error(`ZIP data mismatch: ${entry.id} ${j} ${field}`);
        }
      }
      const key=`${entry.assetType}:${entry.id.slice(-2)}`;
      const group=groups[key]??={latest:0,previous:0,expected:0,received:0};
      const last=actual.at(-1).timestamp;
      if(entry.assetType!=='index' && last===endTimestamp){
        const reason=quantityIssue(actual.at(-1));
        if(reason)quantityIssues.push({id:entry.id,reason});
      }
      const previous=last===endTimestamp?actual.at(-2)?.timestamp:last;
      group.latest=Math.max(group.latest,last);
      if(previous>group.previous){group.previous=previous;group.expected=0;group.received=0;}
      if(previous===group.previous){group.expected++;if(last===endTimestamp)group.received++;}
      verified++;checked+=actual.length;latest=Math.max(latest,last);
    }
    progress({phase:'integrity',next:entries.length,total:entries.length,indexed});
    signal?.throwIfAborted();
    if(verified!==indexed || store.db.prepare('PRAGMA quick_check').get().quick_check!=='ok'||
       store.db.prepare('PRAGMA foreign_key_check').get()||await archiveDigest(file,signal)!==checksum)throw Error('ZIP verification failed');
    signal?.throwIfAborted();
    const needsCatchup=Object.values(groups).some(g=>g.latest<endTimestamp || g.received<g.expected*0.8);
    const version=`tdx-zip-${signature}`;
    store.transaction(()=>{
      store.setMeta.run('initialSource','tdx-zip');
      store.setMeta.run('verifiedVersion',store.getMeta.get('version')?.v??'0');
      store.setMeta.run('verified',version);
      store.setMeta.run('zipCoverage',JSON.stringify({assets,historyRange,latest,endTimestamp,checksum,groups,needsCatchup}));
      store.setMeta.run('zipAudit',JSON.stringify({through:endTimestamp,quantityIssues}));
      if(!needsCatchup){
        const audit=JSON.stringify({through:endTimestamp,complete:true,groups,unverified:[],noTrade:[],quantityIssues,
          auditVersion:1,quality:quantityIssues.length?'review':'accepted',retry:!!quantityIssues.length,
          version:Number(store.getMeta.get('version')?.v??0),initialPackage:true});
        store.setMeta.run('cursor',audit);
        store.setMeta.run(`dailyAudit:${endTimestamp}`,audit);
      }
    },owner);
    return {start,indexed,checked,latest,through:endTimestamp,needsCatchup,version};
  }finally{store.releaseWriter(owner);}
}
