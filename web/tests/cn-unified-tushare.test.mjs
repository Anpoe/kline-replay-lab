import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {UnifiedDaily,origin} from '../local-data/cn-unified-store.mjs';
import {UnifiedMaintenance} from '../local-data/cn-unified-maintenance.mjs';
import {DailyReleases,openRelease} from '../local-data/cn-unified-release.mjs';

const day=86400000,through=Date.UTC(2026,11,30),now=()=>new Date(through+43200000);
const stock='600519.SH',sz='000001.SZ',index='000001.SH',etf='510300.SH',lof='160515.SZ';
const bar={open:10,high:11,low:9,close:10,volume:1000,turnover:10000};
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'cn-classified-')),file=join(root,'stage.sqlite');
  const store=new UnifiedDaily(file,{create:true}),catalog=new DailyReleases(root);
  t.after(async()=>{catalog.close();await rm(root,{recursive:true,force:true});});
  store.transaction(()=>{
    for(const id of [stock,sz,index,etf,lof])store.importSeries({id,name:id,assetType:id===index?'index':[stock,sz].includes(id)?'stock':'fund'},
      [{...bar,timestamp:through-2*day}],new Map());
  });
  store.setMeta.run('verified','fixture');store.setMeta.run('verifiedVersion','0');store.close();await catalog.publish(file);
  return {root,catalog};
}
function feed(override){
  return {provider:'tushare',now,throttle:0,async request(api,params){
    if(api==='trade_cal')return new Map([['20261229',true],['20261230',true]]);
    const ids=api==='daily'?[stock,sz]:api==='index_daily'?[index]:[etf];
    const dates=params.trade_date?[params.trade_date]:['20261229','20261230'];
    const rows=dates.flatMap(d=>ids.map(instrumentId=>({...bar,instrumentId,timestamp:d==='20261229'?through-day:through})));
    const result={rows,received:rows.length,invalid:0};return override?.(api,params,result)??result;
  }};
}
test('classified multi-day release advances stocks, ETF and index once, excludes LOF and pins readers',async t=>{
  const {root,catalog}=await fixture(t);const old=openRelease(root);
  try{
    const r=await catalog.updateDaily(feed());assert.equal(r.added,8);assert.equal(r.publication,'accepted');
    assert.equal(old.store.history(stock).length,1);
    const view=openRelease(root);
    try{
      for(const id of [stock,sz,etf,index]){
        assert.equal(view.store.history(id).length,3);
        assert.equal(view.store.one.get(view.store.select.get(id).sid,through/day)[7],origin.tushare);
      }
      assert.equal(view.store.history(lof).length,1);
      const retry=await catalog.updateDaily(feed(()=>assert.fail('already current')));assert.equal(retry.upToDate,true);
      assert.equal(retry.version,r.version);
    }finally{view.close();}
  }finally{old.close();}
});
test('explicit selection binds maintenance, rejects stale sources, and does not save credentials on error or resume',async t=>{
  const {root,catalog}=await fixture(t);
  const service=new UnifiedMaintenance(catalog,{now});
  const provider='tushare';
  await assert.rejects(catalog.updateDaily({...feed(),requireSelection:true}),/来源已变化/);
  await catalog.selectIncremental(provider);
  assert.throws(()=>service.start({provider}),/Tushare/);
  service.start({provider,request:async()=>{throw Error('mock-sensitive-value');}});
  await service.running;
  assert.equal(service.status().status,'failed');assert.doesNotMatch(JSON.stringify(service.status()),/mock-sensitive-value/);
  service.resume(feed().request);await service.running;
  assert.equal(service.status().progress.insertedBars,8);assert.equal(service.status().status,'completed');
  const view=openRelease(root);try{assert.equal(view.manifest.incrementalSource,provider);assert.equal(view.store.history(lof).length,1);}finally{view.close();}
  await catalog.selectIncremental('tdx-realtime');
  await assert.rejects(catalog.updateDaily({...feed(),requireSelection:true}),/来源已变化/);
});
test('late exchange, invalid, duplicate and missing category responses never commit a partial prefix',async t=>{
  const {root,catalog}=await fixture(t);
  for(const failure of [r=>({...r,rows:r.rows.slice(0,1)}),r=>({...r,invalid:1}),r=>({...r,rows:[...r.rows,r.rows[0]]}),r=>({...r,rows:[]})]){
    await assert.rejects(catalog.updateDaily(feed((api,p,r)=>api==='daily'&&p.trade_date==='20261230'?failure(r):r)));
    const view=openRelease(root);try{assert.equal(view.store.history(etf).length,1);assert.equal(view.store.getMeta.get('cursor'),undefined);}finally{view.close();}
  }
});
