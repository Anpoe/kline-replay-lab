import {existsSync} from 'node:fs';
import {mkdir,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {completeTdxCatalog} from './cn-unified-catalog.mjs';
import {downloadTdxArchive} from './cn-unified-download.mjs';
import {UnifiedDaily} from './cn-unified-store.mjs';
import {archiveDigest,stageTdxZip} from './cn-unified-zip.mjs';
import {syncUnified} from './cn-unified-sync.mjs';
import {DailyReleases} from './cn-unified-release.mjs';
import {latestClosedCnDate} from './cn-maintenance.mjs';

// Explicit isolated initialization. With no fixture, download the pinned
// official archive in this job directory. No implicit legacy fallback.
export async function initializeTdxRelease(directory,archive,{
  plan,signal,now=()=>new Date(),names={},expectedChecksum,factory,progress=()=>{},allowRestricted=false,
}={}){
  if(plan?.source!=='tdx-zip'||plan.provider!=='tdx'||plan.adjustmentType!=='none'||
     plan.cnIncrementalSource!=='tdx-realtime'||plan.includeCorporateActions||plan.includeDelisted!==true){
    throw Error('Unsupported unified initialization plan');
  }
  const releases=new DailyReleases(directory);
  const online=archive==null;
  const work=online?join(releases.root,'init-work'):releases.root;
  const file=join(work,'initializing.sqlite');
  let store;
  try {
    const expected=releases.current().generation;
    if(expected!==0)throw Error('Already initialized; refusing to replace a published dataset');
    if(online)await mkdir(work,{recursive:true});
    archive??=await downloadTdxArchive(work,{signal,progress});
    store=new UnifiedDaily(file,{create:!existsSync(file)});
    const clock=now();
    const through=Date.parse(latestClosedCnDate(()=>clock));
    const saved=JSON.parse(store.getMeta.get('zipCoverage')?.v??'null');
    if(!saved){
      await stageTdxZip(store,archive,{signal,now:()=>clock,names,expectedChecksum,progress,
        assets:plan.assets,historyRange:plan.historyRange});
    } else if(!store.getMeta.get('verified') || saved.historyRange!==plan.historyRange ||
       JSON.stringify(saved.assets)!==JSON.stringify(plan.assets)||
       (expectedChecksum && saved.checksum!==expectedChecksum)||saved.endTimestamp>through||
       saved.checksum!==await archiveDigest(archive,signal)){
      throw Error('Initialization plan changed; use a separate staging directory');
    }
    signal?.throwIfAborted();
    const coverage=JSON.parse(store.getMeta.get('zipCoverage').v);
    const cursor=JSON.parse(store.getMeta.get('cursor')?.v??'null');
    let sync;
    if(coverage.needsCatchup || coverage.latest<through || (cursor && !cursor.initialPackage)){
      sync=await syncUnified(store,{now:()=>clock,signal,factory,progress:p=>progress({phase:'catchup',...p})});
      if(sync.quality!=='accepted' && !(allowRestricted===true && sync.quality==='review'))throw Error(`Daily catch-up requires review: ${sync.quality}`);
    }
    signal?.throwIfAborted();
    const catalog=online && plan.historyRange==='all' ? await completeTdxCatalog(store,{signal,progress,factory}) : undefined;
    const beforePublish=()=>{
      if(Date.parse(latestClosedCnDate(now))!==through)throw Error('Closed session changed; resume before publishing');
    };
    beforePublish();
    progress({phase:'publish',through});
    const release=await releases.publish(file,{expected,signal,allowRestricted,beforePublish});
    store.close();store=null;
    // Only this job's scratch files are disposable. A supplied archive or
    // migration input belongs to the caller. Never clean a failed import.
    const cleanupPending=[];
    if(online){
      const files=['initializing.sqlite','initializing.sqlite-wal','initializing.sqlite-shm'];
      if(plan.keepRawPackage===false)files.push('hsjday.zip','hsjday.download.json');
      for(const name of files){
        try{await rm(join(work,name),{force:true});}catch{cleanupPending.push(name);}
      }
    }
    return {release,through,sync,catalog,cleanupPending};
  } finally {store?.close();releases.close();}
}
