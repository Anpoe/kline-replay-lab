import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {UnifiedInitTask} from '../local-data/cn-unified-init-task.mjs';
import {cnQuickPlan} from '../app/features/market-data/cnQuickPlan.ts';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'cn-init-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const publication={active:null};
  const catalog={root,current:()=>publication};
  function spawn({workerData}){
    assert.deepEqual(workerData.plan,cnQuickPlan().request);
    const worker=new EventEmitter();
    worker.postMessage=()=>{worker.emit('message',{paused:true});worker.emit('exit',0);};
    return worker;
  }
  return {publication,open:()=>new UnifiedInitTask(catalog,spawn).load()};
}

test('quick initialization persists a sanitized plan, pauses, resumes after restart and refuses overwrite',async t=>{
  const {open,publication}=await fixture(t);const first=await open();const plan=cnQuickPlan().request;
  await assert.rejects(first.start({...plan,provider:'baostock'}),/仅支持/);
  const queued=await first.start({...plan,extra:'not-persisted'});
  assert.equal(queued.status,'queued');assert.ok(queued.updatedAt);
  assert.ok(!(await readFile(first.file,'utf8')).includes('not-persisted'));
  await assert.rejects(first.start(plan),/不会覆盖/);
  first.worker.emit('message',{phase:'import',next:64,total:100,indexed:60});
  assert.equal((await first.pause()).status,'paused');
  const next=await open();assert.equal(next.status().progress.processedFiles,64);
  assert.equal((await next.resume()).id,queued.id);
  next.worker.emit('message',{phase:'verify',next:96,total:100,indexed:95});
  publication.active='published';next.worker.emit('message',{done:true,admitted:2});next.worker.emit('exit',0);await next.running;
  const last=await open();assert.equal(last.status().status,'completed');assert.equal(last.status().progress.indexedInstruments,97);
  await assert.rejects(last.resume(),/没有/);
});

test('successful worker message without a published generation is not completion',async t=>{
  const {open}=await fixture(t);const first=await open();await first.start(cnQuickPlan().request);
  first.worker.emit('message',{done:true});first.worker.emit('exit',1);await first.running;
  assert.equal((await open()).status().status,'failed');
});
