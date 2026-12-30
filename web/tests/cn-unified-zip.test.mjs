import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile,readdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {zipSync} from 'fflate';
import {UnifiedDaily} from '../local-data/cn-unified-store.mjs';
import {cnQuickPlan} from '../app/features/market-data/cnQuickPlan.ts';
import {initializeTdxRelease} from '../local-data/cn-unified-initialize.mjs';
import {completeTdxCatalog} from '../local-data/cn-unified-catalog.mjs';
import {stageTdxZip} from '../local-data/cn-unified-zip.mjs';
import {DailyReleases,openRelease} from '../local-data/cn-unified-release.mjs';
import {parseTdxDayBuffer} from '../local-data/tdx-day.mjs';

const before=()=>new Date('2026-12-30T15:34:59+08:00');
const after=()=>new Date('2026-12-30T15:35:00+08:00');
function bar(date,price=1234){
  const b=Buffer.alloc(32);
  [date,price,price+10,price-10,price].forEach((v,i)=>b.writeInt32LE(v,i*4));
  b.writeFloatLE(12340,20);b.writeUInt32LE(1000,24);return b;
}
const series=Buffer.concat([bar(20010101),bar(20261229),bar(20261230),bar(20261231)]);
const fundSeries=Buffer.from(series);
for(let i=20;i<fundSeries.length;i+=32)fundSeries.writeFloatLE(1234,i);
const files={'sh/lday/sh600519.day':series,'sz159915.day':fundSeries,'bj920001.day':series,'sh000001.day':series,'ignored.txt':Buffer.from('x')};
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'cn-zip-')),file=join(root,'sample.zip');
  const db=join(root,'stage.sqlite');const store=new UnifiedDaily(db,{create:true});
  const releases=new DailyReleases(root);
  t.after(async()=>{releases.close();store.close();await rm(root,{recursive:true,force:true});});
  await writeFile(file,zipSync(files));return {root,file,db,store,releases};
}

test('quick plan catches up an older ZIP, refuses partial publication and resumes after an outage',async t=>{
  const {root,file,releases}=await fixture(t);
  const opts={now:after,plan:cnQuickPlan().request};
  await writeFile(file,zipSync({'sh600519.day':bar(20261229)}));
  const factory=()=>({close(){},async fetchDailyBars(){return [];}});
  await assert.rejects(initializeTdxRelease(root,file,{...opts,factory}),/No historical/);
  assert.equal(releases.current().generation,0);
  const wrong={...opts.plan,assets:['stock']};
  await assert.rejects(initializeTdxRelease(root,file,{...opts,plan:wrong,factory}),/plan changed/);
  const feed=()=>({close(){},async fetchDailyBars(){return [{timestamp:Date.UTC(2026,11,30),open:10,high:11,low:9,close:10,volume:10,turnover:10000}];}});
  const result=await initializeTdxRelease(root,file,{...opts,factory:feed});
  assert.equal(result.sync.added,1);assert.equal(result.release.generation,1);
  const reader=openRelease(root);
  try{assert.equal((await reader.getCandles('600519.SH')).candles.length,2);}finally{reader.close();}
  await assert.rejects(initializeTdxRelease(root,file,opts),/Already initialized/);
});

test('successful downloaded release removes only scratch data, keeps unrelated files and failed work',async t=>{
  const {root,file}=await fixture(t);
  const work=join(root,'init-work');await mkdir(work);
  const archive=await readFile(file);
  await writeFile(join(work,'hsjday.zip'),archive);
  await writeFile(join(work,'hsjday.download.json'),JSON.stringify({etag:'"pinned"',total:archive.length}));
  await writeFile(join(work,'unrelated.txt'),'keep');
  const plan={...cnQuickPlan().request,historyRange:'10y'};
  await assert.rejects(initializeTdxRelease(root,null,{plan,now:after,expectedChecksum:'invalid'}),/checksum/);
  assert.deepEqual(await readFile(join(work,'hsjday.zip')),archive);
  const result=await initializeTdxRelease(root,null,{plan,now:after});
  assert.deepEqual(result.cleanupPending,[]);assert.deepEqual(await readdir(work),['unrelated.txt']);
  assert.deepEqual(await readFile(file),archive);
  const view=openRelease(root);try{assert.equal(view.manifest.instruments.length,4);}finally{view.close();}
});

test('one current stock cannot mask a stale fund group in the ZIP',async t=>{
  const {file,db,store,releases}=await fixture(t);
  await writeFile(file,zipSync({'sh600519.day':series,'sz159915.day':bar(20261229)}));
  const result=await stageTdxZip(store,file,{now:after});
  assert.equal(result.latest,Date.UTC(2026,11,30));
  assert.equal(result.needsCatchup,true);
  await assert.rejects(releases.publish(db),/catch-up/);
  assert.equal(releases.current().generation,0);
});

test('crossing the close during import requires rechecking before publication',async t=>{
  const {root,file,releases}=await fixture(t);let clock=before;
  await assert.rejects(initializeTdxRelease(root,file,{plan:cnQuickPlan().request,now:()=>clock(),progress:()=>{clock=after;}}),/session changed/);
  assert.equal(releases.current().generation,0);
});

test('crossing the close during backup cannot advance the publication pointer',async t=>{
  const {root,file,releases}=await fixture(t);let clock=before;
  await assert.rejects(initializeTdxRelease(root,file,{plan:cnQuickPlan().request,now:()=>clock(),
    progress:p=>{if(p.phase==='publish')clock=after;}}),/session changed/);
  assert.equal(releases.current().generation,0);
});

test('ZIP builds one unified raw store directly, preserving fund precision and filtering future records',async t=>{
  const {root,file,db,store,releases}=await fixture(t);
  const result=await stageTdxZip(store,file,{now:before,names:{'600519.SH':'样本'}});
  assert.equal(result.indexed,4);assert.equal(result.checked,8);assert.equal(result.needsCatchup,false);
  assert.equal(result.latest,Date.UTC(2026,11,29));
  await releases.publish(db);
  const view=openRelease(root);
  try {
    assert.equal((await view.getCandles('159915.SZ')).candles[0].close,1.234);
    assert.equal((await view.getCandles('600519.SH')).instrument.name,'样本');
    assert.equal((await view.getLatestCandles(['920001.BJ']))[0].timestamp,result.latest);
    assert.equal((await readdir(root)).some(f=>f.endsWith('.day')),false);
  }finally{view.close();}
});

test('current ZIP holds implausible totals before publication and skips zero-trade placeholders',async t=>{
  const {root,file,releases}=await fixture(t);
  const zero=Buffer.alloc(32);[20261228,1234,1234,1234,1234].forEach((x,i)=>zero.writeInt32LE(x,i*4));
  const suspect=bar(20261230);suspect.writeFloatLE(100,20);
  const entries=Object.fromEntries(Array.from({length:5},(_,i)=>[`sh60000${i}.day`,i?series:Buffer.concat([zero,bar(20261229),suspect])]));
  await writeFile(file,zipSync(entries));
  const options={plan:cnQuickPlan().request,now:after,factory:()=>assert.fail('current package must not be refetched')};
  await assert.rejects(initializeTdxRelease(root,file,options),/incomplete/);
  assert.equal(releases.current().generation,0);
  await initializeTdxRelease(root,file,{...options,allowRestricted:true});
  const r=openRelease(root);
  try{
    assert.equal(r.manifest.quality.held,1);
    assert.equal(r.store.history('600000.SH').length,2);
    assert.deepEqual((await r.getCandles('600000.SH')).candles.map(b=>b.timestamp),[Date.UTC(2026,11,29)]);
  }finally{r.close()}
});

test('ZIP resume honors asset selection, lookback and cutoff; changing inputs cannot reuse staging',async t=>{
  const {file,store,db,releases}=await fixture(t);
  const stop=new AbortController();const plan={now:after,historyRange:'10y',assets:['stock'],chunk:1};
  await assert.rejects(stageTdxZip(store,file,{...plan,signal:stop.signal,progress:()=>stop.abort()}),{name:'AbortError'});
  await assert.rejects(releases.publish(db),/Unverified/);
  await assert.rejects(stageTdxZip(store,file,{...plan,now:before}),/changed/);
  await assert.rejects(stageTdxZip(store,file,{...plan,assets:['index']}),/changed/);
  const reopened=new UnifiedDaily(db);
  try{
    const result=await stageTdxZip(reopened,file,plan);
    assert.equal(result.start,1);assert.equal(result.indexed,2);assert.equal(result.checked,4);
    assert.equal(result.latest,Date.UTC(2026,11,30));
  }finally{reopened.close();}
});

test('exchange candidates require complete closed daily evidence; repeat catalog refresh is idempotent',async t=>{
  const {file,db,store,releases,root}=await fixture(t);
  await stageTdxZip(store,file,{now:after});
  const candidates=['526000.SH','551000.SH','551010.SH'].map(id=>({id,assetType:'fund',name:id}));
  const lookup=async()=>({names:{'600519.SH':'样本'},failed:[],verified:1,candidates});
  const factory=()=>({close(){},async fetchDailyBars(id){
    if(id==='551000.SH')return [];
    return [{timestamp:Date.UTC(2026,11,30),closed:id==='526000.SH',open:1.234,high:1.235,low:1.233,close:1.234,volume:10,turnover:1234}];
  }});
  const r=await completeTdxCatalog(store,{lookup,factory});
  assert.deepEqual(r.admitted,['526000.SH']);assert.equal(r.deferred.length,2);
  assert.equal(store.select.get('526000.SH').digits,3);
  assert.equal(store.select.get('600519.SH').name,'样本');
  assert.equal((await completeTdxCatalog(store,{lookup,factory})).admitted.length,0);
  await releases.publish(db);
  const view=openRelease(root);
  try{
    assert.equal((await view.getCandles('526000.SH')).candles[0].volume,1000);
    const rename=async()=>({names:{'600519.SH':'新名称'},failed:[],verified:1,candidates:[]});
    const live=await releases.refreshCatalog({lookup:rename,factory});
    assert.equal(live.renamed,1);
    assert.equal(view.byCode.get('600519.SH').name,'样本');
    const next=openRelease(root);
    try{
      assert.equal(next.byCode.get('600519.SH').name,'新名称');
      assert.notEqual(next.manifest.datasetVersion,view.manifest.datasetVersion);
      assert.equal(next.store.getMeta.get('writer'),undefined);
    }finally{next.close();}
    const race=async()=>{await releases.refreshCatalog({lookup:rename,factory});return lookup();};
    await assert.rejects(releases.refreshCatalog({lookup:race,factory}),/changed concurrently/);
  }finally{view.close();}
});

test('invalid dates cannot roll into March; duplicate securities, truncated records and wrong archive fail closed',async t=>{
  const {file,store}=await fixture(t);
  assert.deepEqual(parseTdxDayBuffer(bar(20260229)),[]);
  assert.equal(parseTdxDayBuffer(bar(20240229)).length,1);
  await assert.rejects(stageTdxZip(store,file,{now:before,expectedChecksum:'wrong'}),/checksum/);
  await writeFile(file,zipSync({...files,'other/sh600519.day':series}));
  await assert.rejects(stageTdxZip(store,file,{now:before}),/Duplicate/);
  await writeFile(file,zipSync({'sh600519.day':Buffer.alloc(31)}));
  await assert.rejects(stageTdxZip(store,file,{now:before}),/size/);
  assert.equal(store.getMeta.get('verified'),undefined);
});
