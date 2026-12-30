import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp, mkdir, rm} from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {TdxLocalStore} from '../local-data/legacy-tdx-store.mjs';
import {prepareOverlayWindow, pendingCoverage, withScanOverlay} from '../local-data/tdx-overlay.mjs';

const sources=['tdx-realtime-daily','tdx-official-gap-repair'];
const id='600519.SH';
const day=86400000, end=Date.UTC(2026,11,29);
async function fixture(t) {
  const root=await mkdtemp(path.join(os.tmpdir(),'tdx-window-'));
  await mkdir(path.join(root,'tdx'));
  const store=new TdxLocalStore({root});
  t.after(async()=>{store.close();await rm(root,{recursive:true,force:true})});
  const db=store.ensureOverlayDb();
  const insert=db.prepare(`INSERT INTO daily_overlay (instrument_id,timestamp,open,high,low,close,volume,turnover,source,imported_at,volume_unit)
    VALUES(?,?,10,12,9,10,10,10000,?,?,?)`);
  return {store,db,insert};
}

test('bounded overlay queries isolate securities, windows, providers and unpublished timestamps',async t=>{
  const {db,insert}=await fixture(t);
  for(let i=0;i<1220;i++) insert.run(id,end-i*day,sources[i%2],i?'2026-01-01':'2026-12-29','shares');
  insert.run('600001.SH',end,'other','2026-12-30','shares');
  const read=prepareOverlayWindow(db,sources);
  assert.equal(read(id,end-29*day,end).size,30);
  assert.equal(read(id,end-1219*day,end).size,1220);
  assert.equal(read('600001.SH',end,end).size,0);
  assert.deepEqual([...pendingCoverage(db,sources,'2026-12-29')],[[id,'2026-12-29']]);
  assert.equal(pendingCoverage(db,sources,'2026-12-30').size,0);
});

test('WAL scan stays on one snapshot while the writer commits; failure releases the reader',async t=>{
  const {store,db,insert}=await fixture(t);
  insert.run(id,end,sources[0],'2026-12-29','shares');
  await assert.rejects(withScanOverlay(store.overlayDbFile,sources,async read=>{
    assert.equal(read(id,end,1)[0][4],10);
    await Promise.resolve();
    db.exec('UPDATE daily_overlay SET close=11');
    assert.equal(read(id,end,1)[0][4],10);
    throw Error('cancel scan');
  }),/cancel scan/);
  assert.equal(db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get().busy,0);
  await withScanOverlay(store.overlayDbFile,sources,async read=>assert.equal(read(id,end,1)[0][4],11));
});

test('legacy volume migration is bounded, atomic and idempotent across multiple pages',async t=>{
  const {store,db,insert}=await fixture(t);
  const manifest={instruments:[{id,assetType:'stock'}]};
  for(let i=0;i<1025;i++)insert.run(id,end-i*day,sources[0],'2026-12-29',null);
  db.exec(`CREATE TRIGGER interrupt BEFORE UPDATE ON daily_overlay WHEN NEW.timestamp=${end-900*day} BEGIN SELECT RAISE(ABORT,'interrupt'); END`);
  await assert.rejects(store.migrateRealtimeVolumeUnits(manifest),/interrupt/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM daily_overlay WHERE volume=10').get().n,1025);
  db.exec('DROP TRIGGER interrupt');
  assert.equal(await store.migrateRealtimeVolumeUnits(manifest),1025);
  assert.equal(await store.migrateRealtimeVolumeUnits(manifest),0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM daily_overlay WHERE volume=1000').get().n,1025);
});
