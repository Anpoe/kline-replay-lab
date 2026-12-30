import test from 'node:test';
import assert from 'node:assert/strict';
import {UnifiedMaintenance} from '../local-data/cn-unified-maintenance.mjs';

const through=Date.UTC(2026,11,30),now=()=>new Date(through+43200000);
const done={through,added:2,changed:0,valid:2,pendingConflicts:0,unverified:[],noTrade:[],held:0};

test('maintenance coalesces starts, respects manual pauses and reports only committed inserts',async()=>{
  let count=0;
  const service=new UnifiedMaintenance({async updateDaily({progress,signal}){
    count++;progress({processed:1,received:30,valid:1});
    if(count===1)await new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
    progress({processed:2,received:60,valid:2});return done;
  }},{now});
  const first=service.start({scheduledReview:true},2);
  assert.equal(service.start().id,first.id);await Promise.resolve();
  assert.equal(service.status().progress.insertedBars,0);
  assert.equal((await service.pause()).status,'paused');
  assert.equal(service.start({automatic:true}).status,'paused');
  const retry=service.resume();assert.notEqual(retry.id,first.id);assert.equal(retry.nextInstrumentIndex,0);
  await service.running;
  const result=service.status();assert.equal(result.status,'completed');assert.equal(result.writeCompleted,true);
  assert.equal(result.scheduledReview,true);assert.equal(result.progress.insertedBars,2);
  assert.deepEqual(result.dates,['20261230']);assert.equal(result.progress.totalInstruments,2);
});

test('maintenance exposes failures and restricted results without claiming an unrestricted update',async()=>{
  let count=0;
  const service=new UnifiedMaintenance({async updateDaily(){if(!count++)throw Error('Insufficient group coverage');return {...done,held:1};}},{now});
  assert.throws(()=>service.start({mode:'repair'}),/仅支持/);
  service.start();await service.running;
  assert.equal(service.status().status,'failed');assert.equal(service.status().writeCompleted,false);
  service.resume();await service.running;
  assert.equal(service.status().status,'completed');assert.match(service.status().coverageWarning,/1 个品种/);
});
