import test from 'node:test';
import assert from 'node:assert/strict';
import {UnifiedDaily,origin} from '../local-data/cn-unified-store.mjs';
import {reconcileTdxTotals} from '../local-data/cn-unified-reconcile.mjs';
import {corroboratesVolume} from '../local-data/cn-daily-review.mjs';
import {syncUnified} from '../local-data/cn-unified-sync.mjs';

const through=Date.UTC(2026,11,29),ids=['600001.SH','600002.SH','600003.SH'];
const bar={timestamp:through,open:10,high:11,low:9,close:10,volume:1000,turnover:10000};
function record(volume){
  const data=Buffer.alloc(32);
  [20261229,1000,1100,900,1000].forEach((n,i)=>data.writeInt32LE(n,i*4));
  data.writeFloatLE(10000,20);data.writeUInt32LE(volume,24);return data;
}
async function fixture(t){
  const s=new UnifiedDaily(':memory:',{create:true});t.after(()=>s.close());
  s.transaction(()=>ids.forEach(id=>s.importSeries({id,name:id,assetType:'stock'},[{...bar,timestamp:through-86400000}],new Map())));
  for(const volume of [10,11])await syncUnified(s,{now:()=>new Date(through+43200000),factory:()=>({close(){},
    async fetchDailyBars(id){return [{...bar,volume,close:id===ids[2]&&volume===11?10.1:10}];}
  })});
  return s;
}
const open=async()=>({etag:'sample',read:async id=>record(id===ids[0]?1003:1000)});
test('official totals settle once, keep price holds, audit provenance and advance cursor atomically',async t=>{
  const s=await fixture(t);
  const r=await reconcileTdxTotals(s,{open});
  assert.deepEqual(r,{checked:2,resolved:2,corrected:1,remaining:[]});
  assert.equal(s.history(ids[0]).at(-1).volume,1003);
  assert.equal(s.one.get(2,through/86400000)[7],origin.package);
  assert.equal(s.db.prepare('SELECT rule FROM review').get().rule,'price');
  assert.equal(s.db.prepare('SELECT count(*) n FROM revision').get().n,2);
  assert.equal(s.getMeta.get('cursor').v,s.getMeta.get(`dailyAudit:${through}`).v);
  assert.equal(JSON.parse(s.getMeta.get('cursor').v).pendingConflicts,1);
  assert.equal((await reconcileTdxTotals(s,{open})).checked,0);
});
test('no partial resolution after download failure, stale audit or interrupted SQL write',async t=>{
  const s=await fixture(t);
  const before=s.getMeta.get('cursor').v;
  await assert.rejects(reconcileTdxTotals(s,{open:async()=>({read(id){if(id===ids[1])throw Error('CRC');return record(1003);}})}),/CRC/);
  s.db.exec(`CREATE TRIGGER fail BEFORE INSERT ON revision WHEN NEW.sid=2 BEGIN SELECT RAISE(ABORT,'forced');END`);
  await assert.rejects(reconcileTdxTotals(s,{open}),/forced/);
  assert.equal(s.getMeta.get('cursor').v,before);
  await assert.rejects(reconcileTdxTotals(s,{open:async()=>{s.bump();return open();}}),/changed/);
  assert.equal(s.db.prepare('SELECT count(*) n FROM review').get().n,3);
  assert.equal(s.history(ids[0]).at(-1).volume,1000);
});
test('no price, amount, large volume or impossible VWAP exception',()=>{
  for(const change of [{timestamp:0},{volume:1101},{turnover:9999},{close:10.01},{volume:900}]){
    assert.equal(corroboratesVolume(bar,{...bar,...change},'stock'),false);
  }
});
