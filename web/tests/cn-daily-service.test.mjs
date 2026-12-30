import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,mkdir,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {CnDailyService} from '../local-data/cn-daily-service.mjs';
import {TdxLocalStore} from '../local-data/legacy-tdx-store.mjs';
import {BaoStockLocalStore} from '../local-data/baostock-store.mjs';
import {DailyReleases} from '../local-data/cn-unified-release.mjs';
import {UnifiedInitTask} from '../local-data/cn-unified-init-task.mjs';
import {UnifiedDaily} from '../local-data/cn-unified-store.mjs';
import {cnQuickPlan} from '../app/features/market-data/cnQuickPlan.ts';

async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'daily-service-'));
  const stores={tdx:await new TdxLocalStore({root}).init(),baostock:await new BaoStockLocalStore({root}).init()};
  const service=new CnDailyService(root,stores);
  t.after(async()=>{await service.close();stores.tdx.close();stores.baostock.close();await rm(root,{recursive:true,force:true});});
  return {service,stores,root};
}
const plan=cnQuickPlan().request;
test('quick creation does not replace legacy data, malformed manifests or an interrupted legacy setup',async t=>{
  const {service,stores,root}=await fixture(t);
  await service.restore();assert.equal(service.initialization,undefined);
  await mkdir(join(root,'tdx'),{recursive:true});
  for(const path of [stores.tdx.manifestFile,stores.baostock.manifestFile,stores.tdx.overlayDbFile,stores.tdx.taskFile]){
    await writeFile(path,'legacy');
    await assert.rejects(service.start(plan),{status:409});
    assert.equal(await readFile(path,'utf8'),'legacy');await rm(path);
  }
  await assert.rejects(service.start({...plan,provider:'baostock'}),/仅支持/);
  assert.ok(!(await readdir(root)).some(f=>f.startsWith('cn-init-')||f==='cn-daily'));
});
test('restore without a lab flag pins the published generation, and explicit clear preserves preferences',async t=>{
  const {service,stores,root}=await fixture(t),legacy=stores.tdx;
  const releases=new DailyReleases(service.path),file=join(root,'fixture.sqlite');
  const stage=new UnifiedDaily(file,{create:true});
  try{
    await new UnifiedInitTask(releases).prepare(plan);
    stage.transaction(()=>stage.importSeries({id:'600519.SH',name:'样本',assetType:'stock'},[
      {timestamp:Date.UTC(2026,0,5),open:10,high:11,low:9,close:10,volume:100,turnover:1000}],new Map()));
    stage.setMeta.run('verified','fixture');stage.setMeta.run('verifiedVersion','0');
    await releases.publish(file);
  }finally{stage.close();releases.close();}
  const prefs=join(root,'source-selection.json');await writeFile(prefs,'{"source":"baostock"}');
  await service.restore();assert.notEqual(stores.tdx,legacy);
  assert.equal(service.initialization.status().status,'completed');
  assert.equal((await stores.tdx.getInstruments()).length,1);
  const version=stores.tdx.manifest.datasetVersion;
  const raw=await stores.tdx.getCandles('600519.SH');
  assert.equal(stores.tdx.manifest.includeCorporateActions,false);
  await service.syncActions();assert.equal(service.actions.state.task,null);
  let calls=0;
  service.actions.client.fetchEvents=async id=>{
    assert.equal(id,'600519.SH');calls++;
    return [{year:2026,month:1,day:5,category:1,fenhong:3}];
  };
  await service.syncActions(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(service.actions.state.task.status,'completed');
  await service.syncActions();assert.equal(calls,1);
  service.actions.state.lastCompletedAt='2020-01-01T00:00:00Z';
  await service.syncActions();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,2);
  assert.deepEqual(legacy.corporateActions.getEvents('600519.SH'),[]);
  await assert.rejects(service.selectIncremental('tushare'),{status:409});
  await assert.rejects(service.selectIncremental('tushare',{automatic:true,token:'fake'}),{status:409});
  await service.selectIncremental('tushare',{token:'fake'});
  await service.close();await service.restore();
  assert.equal(stores.tdx.manifest.incrementalSource,'tushare');
  assert.equal(stores.tdx.manifest.includeCorporateActions,true);
  const current=await stores.tdx.getCandles('600519.SH');
  assert.equal(current.corporateActions[0].cashPer10,3);
  assert.deepEqual(current.candles,raw.candles);
  assert.equal(stores.tdx.manifest.datasetVersion,version);
  assert.throws(()=>service.refreshCatalog(),{status:409});
  await service.selectIncremental('tdx-realtime');service.refresh();
  assert.equal(stores.tdx.manifest.incrementalSource,'tdx-realtime');
  service.maintenance.running=Promise.resolve();await assert.rejects(service.clear(),{status:409});service.maintenance.running=null;
  assert.deepEqual(await service.clear(),{market:'CN',cleared:true});
  assert.equal(stores.tdx,legacy);assert.equal(await readFile(prefs,'utf8'),'{"source":"baostock"}');
  assert.ok(!(await readdir(root)).includes('cn-daily'));
});
