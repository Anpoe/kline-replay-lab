import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {UnifiedDaily} from '../local-data/cn-unified-store.mjs';
import {stageTdxSnapshot} from '../local-data/cn-unified-migration.mjs';
import {prepareOfflineUpgrade} from '../local-data/cn-offline-upgrade.mjs';
import {openRelease} from '../local-data/cn-unified-release.mjs';
import {UnifiedPreview} from '../local-data/cn-unified-view.mjs';

const firstTimestamp=Date.UTC(2025,0,2),lastTimestamp=firstTimestamp+86400000;
async function fixture(t){
  const root=await mkdtemp(join(tmpdir(),'cn-migrate-'));
  const dir=join(root,'tdx');await mkdir(dir);
  const data=Buffer.alloc(32);
  [20250102,1000,1200,900,1100].forEach((n,i)=>data.writeInt32LE(n,i*4));
  data.writeFloatLE(10000,20);data.writeInt32LE(1000,24);
  const instruments=['600001.SH','600002.SH','600003.SH'].map(id=>({id,name:id,assetType:'stock',barCount:2,firstTimestamp,lastTimestamp,relativePath:`tdx/${id}.day`}));
  const manifest={instruments,incrementalSource:'tdx-realtime',datasetVersion:'fixture'};
  await writeFile(join(dir,'manifest.json'),JSON.stringify(manifest));
  const db=new DatabaseSync(join(dir,'tushare-overlay.sqlite'));
  db.exec('CREATE TABLE daily_overlay(instrument_id,timestamp,open,high,low,close,volume,turnover,source,volume_unit)');
  for(const item of instruments){
    await writeFile(join(root,item.relativePath),data);
    db.prepare(`INSERT INTO daily_overlay VALUES(?,?,11,12,10,11,123,1353,'tdx-realtime-daily','shares')`).run(item.id,lastTimestamp);
  }
  db.close();
  const file=join(root,'daily.sqlite'),store=new UnifiedDaily(file,{create:true});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true});});
  return {root,file,store,manifest,data};
}
async function interrupt(f){
  const ac=new AbortController();
  await assert.rejects(stageTdxSnapshot(f.store,f.root,{signal:ac.signal,chunk:1,progress:()=>ac.abort()}),{name:'AbortError'});
  assert.equal(f.store.getMeta.get('verified'),undefined);
  assert.throws(()=>new UnifiedPreview(f.file),/Unverified/);
}
test('migration resumes from a durable batch and checks prices, source and weekly/monthly projections',async t=>{
  const f=await fixture(t);await interrupt(f);
  const reopened=new UnifiedDaily(f.file);
  try{assert.deepEqual(await stageTdxSnapshot(reopened,f.root),{start:1,checked:6,overlays:3});}finally{reopened.close();}
  const view=new UnifiedPreview(f.file);
  try{assert.equal((await view.getInstruments()).length,3);}finally{view.close();}
  await assert.rejects(stageTdxSnapshot(f.store,f.root),/unpublished/);
});
test('matching an anomalous legacy row does not authorize publishing it for execution',async t=>{
  const f=await fixture(t);
  const db=new DatabaseSync(join(f.root,'tdx','tushare-overlay.sqlite'));
  db.exec(`UPDATE daily_overlay SET turnover=10 WHERE instrument_id='600001.SH'`);db.close();
  await stageTdxSnapshot(f.store,f.root);
  assert.equal(f.store.history('600001.SH').at(-1).turnover,10);
  assert.equal(JSON.parse(f.store.getMeta.get('cursor').v).quality,'review');
  assert.throws(()=>new UnifiedPreview(f.file),/incomplete/);
  assert.throws(()=>new UnifiedPreview(f.file,{allowRestricted:true}),/coverage after quarantine/);
});

test('offline upgrade requires an empty destination outside the source, verifies before activation and never replaces the backup',async t=>{
  const f=await fixture(t);const target=await mkdtemp(join(tmpdir(),'cn-offline-'));
  t.after(()=>rm(target,{recursive:true,force:true}));
  const dest=join(target,'new'),manifest=join(f.root,'tdx','manifest.json');
  await assert.rejects(prepareOfflineUpgrade(f.root,dest),/全历史/);
  await writeFile(manifest,JSON.stringify({...f.manifest,historyRange:'all',assets:['stock','index','fund']}));
  await assert.rejects(prepareOfflineUpgrade(f.root,join(f.root,'new')),/之外/);
  await assert.rejects(prepareOfflineUpgrade(f.root,target),{code:'EEXIST'});
  const report=await prepareOfflineUpgrade(f.root,dest);
  assert.equal(report.checked,6);assert.equal(report.instruments,3);assert.equal(report.excluded,0);
  const view=openRelease(join(dest,'cn-daily'));
  try{assert.equal(view.manifest.quality.status,'accepted');}finally{view.close();}
  await assert.rejects(prepareOfflineUpgrade(f.root,dest),{code:'EEXIST'});
  assert.equal((await stageTdxSnapshot(f.store,f.root)).checked,6);
});

test('modified archive prefix, source metadata or provenance never receives verification',async t=>{
  const f=await fixture(t);await interrupt(f);
  const archive=join(f.root,f.manifest.instruments[0].relativePath);
  const changed=Buffer.from(f.data);changed.writeInt32LE(1150,16);await writeFile(archive,changed);
  await assert.rejects(stageTdxSnapshot(f.store,f.root),/Migration mismatch/);
  await writeFile(archive,f.data);
  f.store.db.exec('UPDATE daily SET source=3 WHERE source=2');
  await assert.rejects(stageTdxSnapshot(f.store,f.root),/Origin mismatch/);
  await writeFile(join(f.root,'tdx','manifest.json'),JSON.stringify({...f.manifest,datasetVersion:'other'}));
  await assert.rejects(stageTdxSnapshot(f.store,f.root),/Source or staging changed/);
  assert.equal(f.store.getMeta.get('verified'),undefined);
});
