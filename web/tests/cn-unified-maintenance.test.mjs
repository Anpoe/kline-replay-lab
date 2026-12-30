import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {UnifiedPreview} from '../local-data/cn-unified-view.mjs';
import {UnifiedDaily} from '../local-data/cn-unified-store.mjs';
import {syncUnified} from '../local-data/cn-unified-sync.mjs';
import {transition} from '../local-data/cn-security-life.mjs';

const through=Date.UTC(2026,11,29),day=86400000;
const now=()=>new Date(through+day/2);
const row=(timestamp=through)=>({timestamp,open:10,high:11,low:9,close:10,volume:10,turnover:10000});
const ids=['600001.SH','600002.SH','000001.SZ','399001.SZ'];
const feed=fetchDailyBars=>({now,chunk:2,factory:()=>({fetchDailyBars,close(){}})});
function populate(s){
  s.transaction(()=>ids.forEach((id,i)=>s.importSeries({id,name:id,assetType:i===3?'index':'stock'},
    [{...row(through-day),volume:i===3?10:1000}],new Map())));
}
function fixture(t){const s=new UnifiedDaily(':memory:',{create:true});populate(s);t.after(()=>s.close());return s;}

test('hard stop rolls back an open transaction, preserves the preceding cursor and resumes only after lease expiry',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cn-crash-')),file=join(dir,'daily.sqlite');
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const initial=new UnifiedDaily(file,{create:true});
  populate(initial);initial.setMeta.run('verified','fixture');initial.close();
  const moduleURL=new URL('../local-data/cn-unified-store.mjs',import.meta.url).href;
  const syncURL=new URL('../local-data/cn-unified-sync.mjs',import.meta.url).href;
  const child=spawn(process.execPath,['--input-type=module','-e',`
    import {UnifiedDaily} from ${JSON.stringify(moduleURL)};
    import {syncUnified} from ${JSON.stringify(syncURL)};
    const store=new UnifiedDaily(process.argv[1]);
    await syncUnified(store,{chunk:2,now:()=>new Date(${through+day/2}),
      factory:()=>({close(){},async fetchDailyBars(){return [${JSON.stringify(row())}]}}),
      progress(){
        store.db.exec('BEGIN IMMEDIATE; DELETE FROM daily');
        process.send('transaction-open');
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,15000);
        throw Error('Parent did not stop child');
      }});
  `,file],{stdio:['ignore','ignore','inherit','ipc'],windowsHide:true});
  const exit=once(child,'exit');
  try {
    const [message]=await Promise.race([once(child,'message'),exit]);
    assert.equal(message,'transaction-open');
  } finally {child.kill('SIGKILL');await exit;}
  assert.throws(()=>new UnifiedPreview(file),/incomplete/);
  const s=new UnifiedDaily(file);
  try {
    assert.equal(s.db.prepare('PRAGMA quick_check').get().quick_check,'ok');
    assert.equal(s.db.prepare('SELECT COUNT(*) n FROM daily').get().n,6);
    assert.equal(JSON.parse(s.getMeta.get('cursor').v).sid,2);
    await assert.rejects(syncUnified(s,feed(async()=>[row()])),/already running/);
    // Simulate the clock passing the lease deadline, not a clean shutdown.
    s.db.exec(`UPDATE meta SET v=json_set(v,'$.until',0) WHERE k='writer'`);
    const resumed=await syncUnified(s,feed(async()=>[row()]));
    assert.equal(resumed.after,2);assert.equal(resumed.added,2);assert.equal(resumed.quality,'accepted');
    const preview=new UnifiedPreview(file);preview.close();
  } finally {s.close();}
});

test('writer lease excludes another connection and fences an expired writer after takeover',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'cn-writers-')),file=join(dir,'daily.sqlite');
  const a=new UnifiedDaily(file,{create:true}),b=new UnifiedDaily(file);
  t.after(async()=>{a.close();b.close();await rm(dir,{recursive:true,force:true});});
  populate(a);
  const old=a.claimWriter();
  await assert.rejects(syncUnified(b,feed(async()=>[row()])),/already running/);
  assert.throws(()=>b.apply([],{through,evidence:'other'}),/already running/);
  a.setMeta.run('writer',JSON.stringify({owner:old,until:0}));
  const current=b.claimWriter();
  assert.throws(()=>a.apply([],{through,evidence:'old',owner:old}),/lease lost/);
  a.releaseWriter(old);
  assert.throws(()=>a.claimWriter(),/already running/);
  b.releaseWriter(current);
  assert.equal((await syncUnified(a,feed(async()=>[row()]))).quality,'accepted');
});

test('a matching recheck from another node cannot clear a disputed price',async t=>{
  const s=fixture(t);
  await syncUnified(s,feed(async()=>[row()]));
  const review=await syncUnified(s,feed(async id=>[{...row(),close:id===ids[0]?11:10}]));
  assert.equal(review.quality,'review');assert.equal(review.conflicts,1);
  assert.equal(s.history(ids[0]).at(-1).close,10);
  const clean=await syncUnified(s,{...feed(async()=>[row()]),scheduledReview:true});
  assert.equal(clean.tailReview,false);assert.equal(clean.quality,'review');
  assert.equal(clean.conflicts,0);assert.equal(clean.pendingConflicts,1);
  const another=await syncUnified(s,feed(async id=>[{...row(),volume:id===ids[0]?11:10}]));
  assert.equal(another.quality,'review');
  assert.equal(s.db.prepare('SELECT rule FROM review WHERE day=?').get(through/day).rule,'price');
});

test('reported zero trade, unavailable and abnormal totals remain distinct across a resumed audit',async t=>{
  const s=fixture(t);
  const controller=new AbortController();
  const options=feed(async id=>{
    if(id===ids[0])return [{...row(),high:10,low:10,volume:0,turnover:0}];
    if(id===ids[1])return [{...row(),turnover:100}];
    if(id===ids[2])return [row(through-day)];
    return [row()];
  });
  await assert.rejects(syncUnified(s,{...options,signal:controller.signal,progress:()=>controller.abort()}),{name:'AbortError'});
  const result=await syncUnified(s,options);
  assert.equal(result.after,2);assert.equal(result.quality,'insufficient');
  assert.deepEqual(result.noTrade,[ids[0]]);assert.deepEqual(result.unverified,[ids[2]]);
  assert.deepEqual(result.quantityIssues,[{id:ids[1],reason:'outside-range'}]);
  assert.equal(s.history(ids[0]).length,1);assert.equal(s.select.get(ids[0]).state,'listed');
  assert.equal(result.groups['stock:SH'].received,1);
});

test('impossible amount on a newly inserted day blocks quality even with complete group coverage',async t=>{
  const s=fixture(t);
  const stats=await syncUnified(s,feed(async id=>[{...row(),turnover:id===ids[0]?100:10000}]));
  assert.equal(stats.quality,'review');assert.equal(stats.valid,4);
  const cursor=JSON.parse(s.getMeta.get('cursor').v);
  assert.deepEqual(cursor.quantityIssues,[{id:ids[0],reason:'outside-range'}]);
  assert.equal(cursor.retry,true);
  await syncUnified(s,{...feed(async()=>[row(through+day)]),now:()=>new Date(through+day*1.5)});
  assert.equal(JSON.parse(s.getMeta.get('cursor').v).through,through+day);
  const previous=JSON.parse(s.getMeta.get(`dailyAudit:${through}`).v);
  assert.equal(previous.quality,'review');assert.deepEqual(previous.quantityIssues,cursor.quantityIssues);
});

test('partial market coverage cannot hide behind other groups; next pass retries before short review',async t=>{
  const s=fixture(t);
  const partial=await syncUnified(s,feed(async id=>[row(id===ids[2]?through-day:through)]));
  assert.equal(partial.quality,'insufficient');assert.deepEqual(partial.alerts,['stock:SZ']);
  assert.deepEqual(partial.unverified,[ids[2]]);
  assert.equal(JSON.parse(s.getMeta.get('cursor').v).complete,false);
  const counts=new Map();const opts={...feed(async(id,{count})=>{counts.set(id,count);return [row()];}),scheduledReview:true};
  const retry=await syncUnified(s,opts);
  assert.equal(retry.after,0);assert.equal(retry.added,1);assert.equal(retry.quality,'accepted');
  assert.equal(counts.get(ids[0]),64);
  const review=await syncUnified(s,opts);
  assert.equal(review.added,0);assert.equal(counts.get(ids[0]),2);assert.equal(counts.get(ids[3]),64);
  s.transaction(()=>s.bump());
  assert.equal((await syncUnified(s,opts)).tailReview,false);
});

test('pause keeps group coverage with durable cursor; a new session restarts the universe',async t=>{
  const s=fixture(t);const controller=new AbortController();
  const pause=()=>syncUnified(s,{...feed(async()=>[row()]),signal:controller.signal,progress:()=>controller.abort()});
  await assert.rejects(pause(),{name:'AbortError'});
  const resumed=await syncUnified(s,feed(async()=>[row()]));
  assert.equal(resumed.after,2);assert.equal(resumed.groups['stock:SH'].received,2);assert.equal(resumed.quality,'accepted');
  const next=await syncUnified(s,{...feed(async()=>[row(through+day)]),now:()=>new Date(through+day*1.5),scheduledReview:true});
  assert.equal(next.after,0);assert.equal(next.added,4);assert.equal(next.tailReview,false);
});

test('suspended-only empty batch advances without fabricating bars; active empty and provisional responses fail',async t=>{
  const s=fixture(t);
  await assert.rejects(syncUnified(s,feed(async()=>[])),/No historical/);
  await assert.rejects(syncUnified(s,feed(async()=>[{...row(),closed:false}])),/Invalid daily/);
  for(const id of ids.slice(0,2))transition(s,id,'suspended',through,'halt','notice');
  const result=await syncUnified(s,feed(async id=>id.endsWith('.SH')?[]:[row()]));
  assert.equal(result.quality,'accepted');assert.equal(result.added,2);assert.equal(s.history(ids[0]).length,1);
});
