import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {syncUnified} from '../local-data/cn-unified-sync.mjs';
import {UnifiedDaily} from '../local-data/cn-unified-store.mjs';
import {DailyReader,DailyReleases,openRelease} from '../local-data/cn-unified-release.mjs';

const id='600519.SH';
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'cn-releases-'));
  const readers=[],file=join(dir,'stage.sqlite');
  const s=new UnifiedDaily(file,{create:true}),releases=new DailyReleases(dir);
  t.after(async()=>{for(const r of readers)r.close();s.close();releases.close();await rm(dir,{recursive:true,force:true});});
  const bar={timestamp:Date.UTC(2026,0,5),open:10,high:11,low:9,close:10,volume:100,turnover:1000};
  s.transaction(()=>s.importSeries({id,name:'样本',assetType:'stock'},[bar],new Map()));
  s.setMeta.run('verified','sample');s.setMeta.run('verifiedVersion','0');
  function read(){const r=openRelease(dir);readers.push(r);return r;}
  return {dir,s,file,releases,read,bar};
}

test('WAL snapshot publication pins old readers; rollback restores prior bars with a fresh version',async t=>{
  const {s,file,releases,read,bar}=await fixture(t);
  assert.throws(read,/No published/);
  const first=await releases.publish(file),old=read();
  const through=bar.timestamp+86400000;
  s.apply([{id,bars:[{...bar,timestamp:through}]}],{through,evidence:'fixture'});
  await assert.rejects(releases.publish(file),/Unverified changes/);
  s.setMeta.run('cursor',JSON.stringify({through,version:1,complete:true,quality:'accepted'}));
  const second=await releases.publish(file),next=read();
  assert.equal(second.previous,first.active);
  assert.equal((await old.getCandles(id)).candles.length,1);
  assert.equal((await next.getCandles(id)).candles.length,2);
  const restored=releases.rollback(second.generation),again=read();
  assert.equal(restored.active,first.active);
  assert.notEqual(again.manifest.datasetVersion,old.manifest.datasetVersion);
  assert.equal((await again.getCandles(id)).candles.length,1);
  assert.equal((await next.getCandles(id)).candles.length,2);
  assert.throws(()=>releases.rollback(second.generation),/concurrently/);
});

test('restricted snapshot cuts off before suspect rows for charts, orders and scans, even after a clean next day',async t=>{
  const {s,file,releases,read,bar}=await fixture(t);
  const day=86400000,through=bar.timestamp+day;
  s.transaction(()=>{
    for(let i=1;i<5;i++)s.importSeries({id:`60000${i}.SH`,name:`stock${i}`,assetType:'stock'},[bar],new Map());
  });
  const sync=(timestamp,bad)=>syncUnified(s,{now:()=>new Date(timestamp+day/2),factory:()=>({close(){},
    async fetchDailyBars(code){return [{...bar,timestamp,volume:10,turnover:bad.includes(code)?100:10000}];}
  })});
  const options={allowRestricted:true};
  const first=await sync(through,[id]);
  assert.equal(first.quality,'review');
  await assert.rejects(releases.publish(file),/incomplete/);
  await releases.publish(file,options);
  const r=read();
  assert.equal(r.manifest.quality.held,1);
  assert.equal(r.manifest.instruments.find(i=>i.id===id).barCount,1);
  for(const tf of ['1d','1w','1mo'])assert.equal((await r.getCandles(id,tf)).candles.at(-1).volume,100);
  const [last]=await r.getLatestCandles([id],{[id]:bar.timestamp});
  assert.equal(last.timestamp,bar.timestamp);assert.equal(last.entryBars,undefined);
  assert.equal((await r.scanLatest()).scannedCount,4);
  assert.equal(s.history(id).length,2);
  const next=await sync(through+day,[]);
  assert.equal(next.quality,'accepted');
  await assert.rejects(releases.publish(file),/Unresolved/);
  await releases.publish(file,options);
  assert.equal((await read().getCandles(id)).candles.length,1);
  const before=releases.current();
  await sync(through+2*day,['600001.SH']);
  await assert.rejects(releases.publish(file,options),/after quarantine/);
  assert.deepEqual(releases.current(),before);
});

test('daily WAL publication pins readers, stages without cloning and rolls back failing quality gates',async t=>{
  const {dir,file,releases,read,bar}=await fixture(t);
  const first=await releases.publish(file),old=read();
  const day=86400000,through=bar.timestamp+day;
  const feed=(timestamp,turnover=10000)=>({now:()=>new Date(timestamp+day/2),factory:()=>({close(){},
    async fetchDailyBars(){return [{...bar,timestamp,volume:10,turnover}];}
  })});
  const result=await releases.updateDaily({...feed(through),progress:()=>assert.equal(read().store.history(id).length,1)});
  assert.equal(result.added,1);assert.equal(result.publication,'accepted');
  assert.deepEqual(releases.current(),first);
  assert.equal(old.store.history(id).length,1);
  const current=read();assert.equal(current.store.history(id).length,2);
  assert.notEqual(current.manifest.datasetVersion,old.manifest.datasetVersion);
  const repeat=await releases.updateDaily(feed(through));
  assert.equal(repeat.added,0);assert.equal(repeat.version,result.version);
  await assert.rejects(releases.updateDaily(feed(through+day,100)),/coverage after quarantine/);
  await assert.rejects(releases.updateDaily(feed(through+day*2,100)),/coverage after quarantine/);
  const after=read();assert.equal(after.store.history(id).length,2);
  assert.equal(after.manifest.datasetVersion,current.manifest.datasetVersion);
  assert.equal((await readdir(dir)).filter(f=>/^daily-.*\.sqlite$/.test(f)).length,1);
});

test('scheduled review preserves the daily commit on archive failure, then confirms only audited totals',async t=>{
  const {s,file,releases,read,bar}=await fixture(t);
  s.transaction(()=>{for(let i=1;i<=4;i++)s.importSeries({id:`60000${i}.SH`,name:`stock${i}`,assetType:'stock'},[bar],new Map());});
  await releases.publish(file);
  const timestamp=bar.timestamp+86400000;
  const feed=(volume,openArchive)=>({now:()=>new Date(timestamp+43200000),scheduledReview:true,allowRestricted:true,openArchive,
    factory:()=>({close(){},async fetchDailyBars(code){return [{...bar,timestamp,volume:code===id?volume:10,turnover:10000}];}})});
  await releases.updateDaily(feed(10));
  const failed=await releases.updateDaily(feed(11,async()=>{throw Error('offline');}));
  assert.equal(failed.reconciliation.deferred,true);assert.equal(failed.held,1);
  const old=read();assert.equal((await old.getCandles(id)).candles.length,1);
  const data=Buffer.alloc(32);[20260106,1000,1100,900,1000].forEach((v,i)=>data.writeInt32LE(v,4*i));
  data.writeFloatLE(10000,20);data.writeUInt32LE(1003,24);
  const result=await releases.updateDaily(feed(10,async()=>({etag:'test',read:async()=>data})));
  assert.equal(result.reconciliation.resolved,1);assert.equal(result.held,0);assert.equal(result.publication,'accepted');
  assert.equal((await read().getCandles(id)).candles.at(-1).volume,1003);
  assert.equal((await old.getCandles(id)).candles.length,1);
});

test('reader observes WAL and generation changes only on refresh, including rollback',async t=>{
  const {dir,file,releases,bar}=await fixture(t);await releases.publish(file);
  const reader=new DailyReader(dir);
  try{
    const initial=reader.view;
    assert.equal(reader.refresh(),initial);
    const timestamp=bar.timestamp+86400000;
    await releases.updateDaily({now:()=>new Date(timestamp+43200000),factory:()=>({close(){},async fetchDailyBars(){return [{...bar,timestamp,volume:10,turnover:10000}];}})});
    assert.equal(reader.view.store.history(id).length,1);
    assert.equal(reader.refresh().store.history(id).length,2);
    await releases.publish(file);
    assert.equal(reader.refresh().store.history(id).length,1);
    releases.rollback(2);
    assert.equal(reader.refresh().store.history(id).length,2);
  }finally{reader.close();}
});

test('daily update cannot overwrite a competing writer or a replacement generation',async t=>{
  const {file,releases,read,bar}=await fixture(t);await releases.publish(file);
  const timestamp=bar.timestamp+86400000;
  const feed={now:()=>new Date(timestamp+43200000),factory:()=>({close(){},async fetchDailyBars(){return [{...bar,timestamp,volume:10,turnover:10000}];}})};
  const both=await Promise.allSettled([releases.updateDaily(feed),releases.updateDaily(feed)]);
  assert.equal(both.filter(r=>r.status==='fulfilled').length,1);
  assert.match(both.find(r=>r.status==='rejected').reason.message,/concurrently/);
  await releases.publish(file);
  await assert.rejects(releases.updateDaily({...feed,progress:()=>releases.rollback(2)}),/concurrently/);
  releases.rollback(3);assert.equal(read().store.history(id).length,1);
});

test('two publishing connections racing for the same generation cannot replace each other',async t=>{
  const {dir,file,releases,read}=await fixture(t);
  const other=new DailyReleases(dir);
  try {
    const results=await Promise.allSettled([releases.publish(file),other.publish(file)]);
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1);
    assert.match(results.find(r=>r.status==='rejected').reason.message,/concurrently/);
    assert.equal(releases.current().generation,1);
    assert.equal((await read().getCandles(id)).candles.length,1);
    assert.equal((await readdir(dir)).filter(f=>/^daily-.*\.sqlite$/.test(f)).length,1);
  } finally {other.close();}
});

test('stale publisher, partial migration, bad coverage and cancellation preserve last good release',async t=>{
  const {dir,s,file,releases,read}=await fixture(t);
  const first=await releases.publish(file);
  await assert.rejects(releases.publish(file,{expected:0}),/concurrently/);
  await assert.rejects(releases.publish(file,{signal:AbortSignal.abort()}),{name:'AbortError'});
  s.setMeta.run('cursor',JSON.stringify({complete:true,quality:'review'}));
  await assert.rejects(releases.publish(file),/incomplete/);
  s.db.exec(`DELETE FROM meta WHERE k='cursor'; UPDATE security SET bars=2`);
  await assert.rejects(releases.publish(file),/coverage/);
  assert.deepEqual(releases.current(),first);
  assert.equal((await readdir(dir)).filter(f=>/^daily-.*\.sqlite$/.test(f)).length,1);
  assert.equal((await read().getCandles(id)).candles.length,1);
});
