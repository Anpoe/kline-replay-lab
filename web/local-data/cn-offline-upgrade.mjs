import {mkdtemp,mkdir,realpath,readFile,rename,rm} from 'node:fs/promises';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {UnifiedDaily} from './cn-unified-store.mjs';
import {stageTdxSnapshot} from './cn-unified-migration.mjs';
import {DailyReleases,openRelease} from './cn-unified-release.mjs';
import {writeJsonAtomic} from './atomic-json.mjs';
import {cnQuickPlan} from '../app/features/market-data/cnQuickPlan.ts';

// Offline only: accept a closed, immutable backup. Reserve a NEW destination
// atomically and publish a ready-to-open cn-daily folder only after verification.
// The existing service, profile, credentials and startup configuration are untouched.
export async function prepareOfflineUpgrade(snapshot,destination,{signal,progress,allowRestricted=false}={}){
  if(!isAbsolute(snapshot)||!isAbsolute(destination))throw Error('请指定备份与新目录的绝对路径');
  const source=await realpath(snapshot);
  const parent=await realpath(dirname(destination));
  const target=join(parent,basename(destination));
  const rel=relative(source,target);
  if(!rel||(!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)))throw Error('目标必须位于备份目录之外');
  const manifest=JSON.parse(await readFile(join(source,'tdx','manifest.json'),'utf8'));
  if(manifest.historyRange!=='all'||!Array.isArray(manifest.assets)||
    !['stock','index','fund'].every(asset=>manifest.assets.includes(asset))||manifest.includeDelisted===false){
    throw Error('仅支持股票、指数和基金全历史备份');
  }
  await mkdir(target);
  const work=await mkdtemp(join(target,'staging-'));
  const stage=join(work,'history.sqlite');
  const store=new UnifiedDaily(stage,{create:true});
  const releases=new DailyReleases(join(work,'release'));
  let result;
  try{
    result=await stageTdxSnapshot(store,source,{signal,progress,tradeDaysOnly:true});
    signal?.throwIfAborted();
    await releases.publish(stage,{signal,allowRestricted});
    const view=openRelease(releases.root);
    try{
      const n=view.manifest.instruments.length;
      result={...result,quality:view.manifest.quality,instruments:n};
      await writeJsonAtomic(join(releases.root,'unified-init-task.json'),{
        id:`migration-${releases.current().active}`,status:'completed',stage:'completed',storage:'unified',
        plan:cnQuickPlan().request,updatedAt:new Date().toISOString(),message:'已核验离线备份并建立独立日线库。',
        progress:{indexedInstruments:n,processedFiles:n,totalFiles:n,totalBytes:0,downloadedBytes:0}});
    }finally{view.close();}
  }finally{store.close();releases.close();}
  signal?.throwIfAborted();
  await rename(join(work,'release'),join(target,'cn-daily'));
  try{await rm(work,{force:true,recursive:true});}catch{result.cleanupPending=true;}
  return result;
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [mode,source,dest,restricted,...extra]=process.argv.slice(2);
  if(mode!=='--from-backup'||!source||!dest||extra.length||(restricted&&restricted!=='--allow-restricted')){
    console.error('node local-data/cn-offline-upgrade.mjs --from-backup <离线备份绝对路径> <不存在的新目录绝对路径> [--allow-restricted]');
    process.exitCode=2;
  }else{
    const controller=new AbortController();process.once('SIGINT',()=>controller.abort());
    const result=await prepareOfflineUpgrade(source,dest,{allowRestricted:!!restricted,signal:controller.signal,
      progress:p=>{if(p.next%500===0)console.log(p.phase,p.next,p.total);}});
    console.log(JSON.stringify(result));
  }
}
