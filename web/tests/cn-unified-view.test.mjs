import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {UnifiedDaily, origin} from '../local-data/cn-unified-store.mjs';
import {UnifiedPreview} from '../local-data/cn-unified-view.mjs';
import {aggregateWeekly,aggregateMonthly} from '../local-data/tdx-day.mjs';

const id='600519.SH', day=86400000;
const bars=Array.from({length:401},(_,i)=>({timestamp:Date.UTC(2024,0,i+1),open:10,high:11,low:9,close:10,volume:1000,turnover:10000}));
async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'unified-preview-'));
  const file=join(dir,'daily.sqlite');
  const writer=new UnifiedDaily(file,{create:true});
  const readers=[];
  t.after(async()=>{for(const r of readers)r.close(); writer.close(); await rm(dir,{recursive:true,force:true});});
  writer.transaction(()=>writer.importSeries({id,name:'示例',assetType:'stock'},bars,new Map([[bars.at(-1).timestamp,origin.repair]])));
  writer.setMeta.run('verified','fixture');
  return {writer, open(){const view=new UnifiedPreview(file); readers.push(view);return view;}};
}

test('preview rejects unverified imports and paused batches; repairs cannot be downgraded', async t=>{
  const {writer,open}=await fixture(t);
  writer.db.exec('DELETE FROM meta');
  assert.throws(open,/Unverified/);
  writer.setMeta.run('verified','fixture');writer.setMeta.run('cursor','{"complete":false}');
  assert.throws(open,/incomplete/);
  const last=bars.at(-1);
  for(const source of [origin.package,origin.online]) {
    const result=writer.apply([{id,bars:[{...last,volume:1200,turnover:source===origin.package?10000:12000}]}],{through:last.timestamp,evidence:'fixture',source});
    assert.equal(result.changed,0);assert.equal(result.conflicts.length,1);
  }
});

test('preview keeps first 64 execution bars, exact boundaries and weekly/monthly history',async t=>{
  const {open}=await fixture(t);const view=open();
  assert.throws(()=>view.store.bump(),/readonly/);
  const [first]=await view.getLatestCandles([id,id],{[id]:bars[0].timestamp+1});
  assert.equal(first.entryTimestamp,bars[1].timestamp);assert.equal(first.hasMoreEntryBars,true);
  assert.deepEqual(first.entryBars,bars.slice(1,65).map(b=>({...b,closed:true})));
  const [last]=await view.getLatestCandles([id],{[id]:bars.at(-65).timestamp});
  assert.equal(last.entryBars.length,64);assert.equal(last.hasMoreEntryBars,undefined);
  assert.equal((await view.getLatestCandles([id],{[id]:bars.at(-1).timestamp}))[0].entryBars,undefined);
  assert.deepEqual((await view.getCandles(id,'1w')).candles,aggregateWeekly(bars));
  assert.deepEqual((await view.getCandles(id,'1mo')).candles,aggregateMonthly(bars));
  assert.equal(await view.getCandles(id,'1m'),null);
});

test('scan yields and keeps its version while another connection commits; reopen sees new version',async t=>{
  const {writer,open}=await fixture(t);const view=open();const last=bars.at(-1),through=last.timestamp+day;
  const pending=view.scanLatest({limit:1});
  writer.apply([{id,bars:[{...last,timestamp:through}]}],{through,evidence:'fixture'});
  const scan=await pending;
  assert.equal(scan.latestTimestamp,last.timestamp);assert.equal(scan.matchedCount,1);
  assert.equal((await view.getLatestCandles([id]))[0].timestamp,last.timestamp);
  const next=open();assert.notEqual(next.manifest.datasetVersion,view.manifest.datasetVersion);
  assert.equal((await next.getLatestCandles([id]))[0].timestamp,through);
});
