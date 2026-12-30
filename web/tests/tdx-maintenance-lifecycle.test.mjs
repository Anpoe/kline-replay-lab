import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { TdxLocalStore } from '../local-data/legacy-tdx-store.mjs';

import {dailyFirstPageSize} from '../local-data/tdx-daily-prefetch.mjs';

test('index review preserves normal page precision while stocks and funds use the short tail',()=>{
  for(const assetType of ['index','stock','fund']){
    assert.equal(dailyFirstPageSize({assetType},false),64);
    assert.equal(dailyFirstPageSize({assetType},true),assetType==='index'?64:2);
  }
});

const before = Date.UTC(2026, 8, 18);
const target = Date.UTC(2026, 8, 21);
const bar = (timestamp = target) => ({ timestamp, open: 10, high: 12, low: 9, close: 11, volume: 10, turnover: 11000 });

async function until(read, condition) {
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    const value = read();
    if (condition(value)) return value;
    await wait(5);
  }
  throw new Error('maintenance fixture timed out');
}

async function fixture(t, fetchDailyBars, count = 2) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kline-tdx-lifecycle-'));
  const stores = [];
  const manifest = {
    datasetVersion: 'tdx-lifecycle', initialSource: 'tdx-zip', incrementalSource: 'tdx-realtime', includeCorporateActions: false,
    assets: ['stock'], instruments: Array.from({ length: count }, (_, index) => ({
      id: `${String(index + 1).padStart(6, '0')}.SZ`, assetType: 'stock',
      relativePath: `tdx/day/sz/${String(index + 1).padStart(6, '0')}.day`, barCount: 1,
      firstTimestamp: before, lastTimestamp: before,
    })),
  };
  await mkdir(path.join(root, 'tdx/day/sz'), { recursive: true });
  const buffer = Buffer.alloc(32);
  buffer.writeInt32LE(20260918, 0);
  for (const [offset, value] of [[4, 1000], [8, 1200], [12, 900], [16, 1100], [24, 1000]]) buffer.writeInt32LE(value, offset);
  buffer.writeFloatLE(11000, 20);
  for (const instrument of manifest.instruments) await writeFile(path.join(root, instrument.relativePath), buffer);
  await writeFile(path.join(root, 'tdx/manifest.json'), JSON.stringify(manifest));
  const open = async fetcher => {
    const store = await new TdxLocalStore({ root, nowProvider: () => new Date('2026-09-22T12:00:00+08:00'),
      corporateActionsClient: { close() {} }, dailyQuotesClient: { fetchDailyBars: fetcher, close() {} },
    }).init();
    stores.push(store);
    return store;
  };
  t.after(async () => {
    for (const store of stores) {
      await until(() => store.maintenanceRunning, running => !running);
      store.close();
    }
    assert.ok(path.resolve(root).startsWith(path.join(os.tmpdir(), 'kline-tdx-lifecycle-')));
    await rm(root, { recursive: true, force: true });
  });
  return { root, manifest, open, store: await open(fetchDailyBars) };
}

const settled = store => until(() => store.getCnMaintenanceTask(), task => task && !['queued', 'running'].includes(task.status) && !store.maintenanceRunning);

test('four independent lanes finish out of order; failure keeps a contiguous checkpoint and resume skips committed rows',async t=>{
  const {store}=await fixture(t,async()=>{throw Error('unexpected fallback')},32);
  let fail=true,active=0,peak=0,closed=0;
  const reads=[];
  store.dailyLaneFactory=()=>({
    async fetchDailyBars(id){
      const n=Number(id.split('.')[0]); reads.push(n);active++;peak=Math.max(peak,active);
      await wait(n===1?20:2);active--;
      if(fail && n===7) throw Error('lane 7 failed');
      return [bar()];
    },close(){closed++},
  });
  await store.startCnMaintenance({automatic:true});
  const first=await settled(store);
  assert.equal(first.status,'failed'); assert.equal(first.nextInstrumentIndex,6);
  assert.equal(peak,4);assert.equal(closed,4);
  assert.equal(store.ensureOverlayDb().prepare('SELECT count(*) n FROM daily_overlay').get().n,6);
  fail=false; reads.length=0;
  await store.resumeCnMaintenance();const resumed=await settled(store);
  assert.equal(resumed.status,'completed');assert.equal(Math.min(...reads),7);
  assert.equal(resumed.progress.insertedBars,32);assert.equal(closed,8);
});

test('a transient lane timeout receives exactly one fresh connection; a second failure stays resumable',async t=>{
  for(const persistent of [false,true]) {
    const {store}=await fixture(t,async()=>[],24);let attempts=0;
    store.dailyLaneFactory=lane=>({async fetchDailyBars(id){
      if(id==='000005.SZ') {
        attempts++;
        if(persistent||lane<4) throw Object.assign(Error('timeout'),{code:'TDX_DAILY_BARS_UNAVAILABLE'});
      }
      return [bar()];
    },close(){}});
    await store.startCnMaintenance();const task=await settled(store);
    assert.equal(attempts,2);assert.equal(task.status,persistent?'failed':'completed');
    assert.equal(task.nextInstrumentIndex,persistent?4:24);
    if(persistent) assert.equal(task.publishedCursor.index,4);
  }
});

test('pausing aborts every prefetch lane without writing queued bars',async t=>{
  const {store}=await fixture(t,async()=>[],24);let started=0,closed=0;
  store.dailyLaneFactory=()=>({fetchDailyBars(id,{signal}){
    started++;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  },close(){closed++}});
  await store.startCnMaintenance();await until(()=>started,n=>n===4);
  await store.pauseCnMaintenance();const task=await settled(store);
  assert.equal(task.status,'paused');assert.equal(task.nextInstrumentIndex,0);assert.equal(closed,4);
  assert.equal(store.ensureOverlayDb().prepare('SELECT count(*) n FROM daily_overlay').get().n,0);
});

test('target-day coverage distinguishes stale responses from unchanged closed bars', async t => {
  let stale = true;
  const { store } = await fixture(t, async () => [bar(stale ? before : target)], 1);
  for (const [recheck, bars] of [[false, 0], [true, 1], [false, 1]]) {
    await store.startCnMaintenance({ automatic: true });
    const task = await settled(store);
    assert.equal(task.recheck, recheck);
    assert.equal(task.progress.targetBars, bars);
    stale = false;
  }
});

test('cold start after missing the entire close window catches up and does not refetch on restart', async t => {
  const calls=[];
  const {store,open}=await fixture(t,async id=>{calls.push(id);return [bar()];});
  store.nowProvider=()=>new Date('2026-09-21T20:00:00+08:00');
  const {id}=await store.startCnMaintenance({automatic:true});
  assert.equal((await settled(store)).progress.insertedBars,2);
  store.close();
  const next=await open(async()=>{throw Error('unexpected network request')});
  assert.equal((await next.startCnMaintenance({automatic:true})).id,id);
  assert.equal(calls.length,2);
});

test('scheduled review runs once, accepts late totals and missing rows but preserves disputed prices', async t=>{
  let review=false, calls=0;
  const {store}=await fixture(t,async (id,{count})=>{
    assert.equal(count,review?2:64);
    calls++;
    if(!review) return id==='000003.SZ' ? [bar(before)] : [bar()];
    return [{...bar(),volume:12,turnover:13200,close:id==='000002.SZ'?10:11}];
  },3);
  const start=()=>store.startCnMaintenance({automatic:true,scheduledReview:review});
  store.nowProvider=()=>new Date('2026-09-21T16:00:00+08:00');
  await start(); const first=await settled(store);
  assert.equal((await start()).id,first.id);
  review=true; store.nowProvider=()=>new Date('2026-09-21T18:00:00+08:00');
  await start(); const task=await settled(store);
  assert.equal(task.status,'completed'); assert.notEqual(task.id,first.id);
  assert.equal(task.progress.correctedBars,1); assert.equal(task.progress.insertedBars,1);
  assert.equal(task.reviewItems['000002.SZ'],'price');
  assert.equal(store.ensureOverlayDb().prepare('SELECT close FROM daily_overlay WHERE instrument_id=?').get('000002.SZ').close,11);
  assert.equal((await start()).id,task.id); assert.equal(calls,6);
});

test('scheduled cold start and changed dataset keep the full lookback; only the second version-matched pass uses short pages',async t=>{
  const {store}=await fixture(t,async()=>[],20);
  store.nowProvider=()=>new Date('2026-09-21T18:10:00+08:00');
  const counts=[];
  store.dailyLaneFactory=()=>({async fetchDailyBars(id,{count}){counts.push(count);return [bar(before),bar()]},close(){}});
  const run=async scheduledReview=>{await store.startCnMaintenance({automatic:true,scheduledReview});assert.equal((await settled(store)).status,'completed')};
  await run(false);await run(true);
  assert.deepEqual(counts,[...Array(20).fill(64),...Array(20).fill(2)]);
  (await store.getManifest()).datasetVersion='different';counts.length=0;
  await run(true);assert.deepEqual(counts,Array(20).fill(64));
  store.maintenanceTask=null;counts.length=0;await run(true);assert.deepEqual(counts,Array(20).fill(64));
});

test('stored coverage cannot hide a missing response in the evening pass',async t=>{
  let stale=false;
  const {store}=await fixture(t,async id=>[bar(stale&&id==='000001.SZ'?before:target)]);
  store.nowProvider=()=>new Date('2026-09-21T18:05:00+08:00');
  await store.startCnMaintenance({automatic:true});await settled(store);
  stale=true;await store.startCnMaintenance({automatic:true,scheduledReview:true});
  const partial=await settled(store);
  assert.deepEqual(partial.unverifiedIds,['000001.SZ']);assert.match(partial.coverageWarning,/复核未收到 1/);
  assert.equal(store.ensureOverlayDb().prepare('SELECT count(*) n FROM daily_overlay').get().n,2);
  stale=false;await store.startCnMaintenance({automatic:true,scheduledReview:true});
  const complete=await settled(store);assert.notEqual(complete.id,partial.id);assert.equal(complete.coverageWarning,undefined);
});

test('duplicate target rows roll back the instrument and cannot inflate coverage',async t=>{
  const {store}=await fixture(t,async()=>[bar(),bar()],1);
  await store.startCnMaintenance({automatic:true});const task=await settled(store);
  assert.equal(task.status,'failed');assert.match(task.error,/重复/);assert.equal(task.progress.targetBars,0);
  assert.equal(store.ensureOverlayDb().prepare('SELECT count(*) n FROM daily_overlay').get().n,0);
});

test('only a fraction of recent instruments returning today cannot be reused as full coverage',async t=>{
  let partial=true;
  const {store}=await fixture(t,async id=>[bar(partial && id!=='000001.SZ'?before:target)],20);
  const {id}=await store.startCnMaintenance({automatic:true});
  assert.match((await settled(store)).coverageWarning,/1\/20/);
  partial=false;
  assert.notEqual((await store.startCnMaintenance({automatic:true})).id,id);
  assert.equal((await settled(store)).coverageWarning,undefined);
});

test('automatic daily retry resumes only the failed target, never a manual pause', async t => {
  const calls = [];
  const { store } = await fixture(t, async id => {
    calls.push(id);
    if (calls.length === 2) throw new Error('fixture outage');
    return [bar()];
  });
  const { id } = await store.startCnMaintenance({ automatic: true });
  assert.equal((await settled(store)).status, 'failed');
  assert.equal((await store.startCnMaintenance({ automatic: true })).id, id);
  assert.equal((await settled(store)).status, 'completed');
  assert.deepEqual(calls, ['000001.SZ', '000002.SZ', '000002.SZ']);
  await store.startCnMaintenance();
  await store.pauseCnMaintenance();
  await settled(store);
  await assert.rejects(store.startCnMaintenance({ automatic: true }), /暂停/);
  assert.equal(store.getCnMaintenanceTask().status, 'paused');
});

for (const mode of ['incremental', 'repair']) {
  test(`TDX ${mode} rolls back coverage and counters when a symbol write fails midway`, async t => {
    const f = await fixture(t, async () => [bar(before - 86_400_000), bar()], 1);
    const db = f.store.ensureOverlayDb();
    const prepare = db.prepare.bind(db);
    let writes = 0;
    let failing = true;
    db.prepare = sql => {
      const statement = prepare(sql);
      if (/INSERT INTO daily_overlay/.test(sql)) {
        const run = statement.run.bind(statement);
        statement.run = (...args) => {
          writes += 1;
          if (failing && writes === 2) throw new Error('fixture write failure');
          return run(...args);
        };
      }
      return statement;
    };
    await f.store.startCnMaintenance({ mode });
    const failed = await settled(f.store);
    assert.equal(failed.status, 'failed');
    assert.equal(Number(prepare('SELECT COUNT(*) AS count FROM daily_overlay').get().count), 0);
    assert.equal((await f.store.getManifest()).instruments[0].barCount, 1);
    assert.equal(failed.progress.insertedBars, 0);
    failing = false;
    await f.store.resumeCnMaintenance();
    const completed = await settled(f.store);
    assert.equal(completed.status, 'completed');
    assert.equal(completed.progress.insertedBars, 2);
    const instrument = (await f.store.getManifest()).instruments[0];
    assert.equal(instrument.barCount, 3);
    assert.equal(instrument.firstTimestamp, before - 86_400_000);
    assert.equal(instrument.lastTimestamp, target);
  });

  test(`TDX ${mode} restart after a partial failure retains coverage of completed symbols`, async t => {
    const f = await fixture(t, async id => {
      if (id === '000002.SZ') throw new Error('fixture connection lost');
      return [bar()];
    });
    await f.store.startCnMaintenance({ mode });
    const failed = await settled(f.store);
    assert.equal(failed.status, 'failed');
    assert.equal(failed.nextInstrumentIndex, 1);
    const checkpoint = JSON.parse(await readFile(path.join(f.root, 'tdx/manifest.json'), 'utf8'));
    assert.equal(checkpoint.instruments[0].lastTimestamp, target);
    assert.equal(checkpoint.instruments[0].barCount, 2);
    f.store.close();
    const requests = [];
    const restarted = await f.open(async id => { requests.push(id); return [bar()]; });
    await restarted.resumeCnMaintenance();
    assert.equal((await settled(restarted)).status, 'completed');
    assert.deepEqual(requests, ['000002.SZ']);
    const manifest = JSON.parse(await readFile(path.join(f.root, 'tdx/manifest.json'), 'utf8'));
    for (const instrument of manifest.instruments) {
      assert.equal(instrument.lastTimestamp, target, `stale latest date for ${instrument.id}`);
      assert.equal(instrument.barCount, 2, `stale count for ${instrument.id}`);
    }
    const coverage = await restarted.getCoverage({ limit: 10 });
    assert.equal(coverage.coverage.filter(item => item.timeframe === '1d').reduce((sum, item) => sum + item.barCount, 0), 4);
  });

  test(`TDX ${mode} repairs a stale coverage checkpoint after an interrupted process`, async t => {
    const f = await fixture(t, async id => {
      if (id === '000002.SZ') throw new Error('fixture connection lost');
      return [bar()];
    });
    await f.store.startCnMaintenance({ mode });
    assert.equal((await settled(f.store)).nextInstrumentIndex, 1);
    f.store.close();
    // Reproduce a crash where the SQLite commit and task cursor reached disk,
    // while the manifest still contains its pre-update checkpoint.
    await writeFile(path.join(f.root, 'tdx/manifest.json'), JSON.stringify(f.manifest));
    const requests = [];
    const restarted = await f.open(async id => { requests.push(id); return [bar()]; });
    await restarted.resumeCnMaintenance();
    assert.equal((await settled(restarted)).status, 'completed');
    assert.deepEqual(requests, ['000002.SZ']);
    const manifest = await restarted.getManifest();
    assert.deepEqual(manifest.instruments.map(item => item.barCount), [2, 2]);
    assert.deepEqual(manifest.instruments.map(item => item.lastTimestamp), [target, target]);
  });
}

test('TDX repairs a committed overlay even when the interrupted task cursor was not advanced', async t => {
  const f = await fixture(t, async () => [bar()], 1);
  await f.store.startCnMaintenance({ mode: 'incremental' });
  await settled(f.store);
  f.store.close();
  await writeFile(path.join(f.root, 'tdx/manifest.json'), JSON.stringify(f.manifest));
  const task = JSON.parse(await readFile(path.join(f.root, 'cn-maintenance-task.json'), 'utf8'));
  Object.assign(task, { status: 'running', nextInstrumentIndex: 0, writeCompleted: false });
  task.progress.processedInstruments = 0;
  await writeFile(path.join(f.root, 'cn-maintenance-task.json'), JSON.stringify(task));
  const restarted = await f.open(async () => [bar()]);
  assert.equal(restarted.getCnMaintenanceTask().status, 'paused');
  await restarted.resumeCnMaintenance();
  assert.equal((await settled(restarted)).status, 'completed');
  const manifest = await restarted.getManifest();
  assert.equal(manifest.instruments[0].barCount, 2);
  assert.equal(manifest.instruments[0].lastTimestamp, target);
  assert.notEqual(manifest.datasetVersion, f.manifest.datasetVersion);
});

test('TDX reports manifest write failures instead of leaving a completed task running', async t => {
  const { store } = await fixture(t, async () => [bar()], 1);
  store.persistTdxMaintenanceManifest = async () => { throw new Error('fixture disk full'); };
  await store.startCnMaintenance({ mode: 'incremental' });
  const failed = await settled(store);
  assert.equal(failed.status, 'failed');
  assert.match(failed.error, /fixture disk full/);
});

test('TDX rapid pause then resume waits for the previous writer instead of losing the resume request', async t => {
  let release;
  let calls = 0;
  const pending = new Promise(resolve => { release = resolve; });
  const { store } = await fixture(t, async () => {
    calls += 1;
    return calls === 1 ? pending : [bar()];
  }, 1);
  await store.startCnMaintenance({ mode: 'incremental' });
  await until(() => calls, count => count === 1);
  await store.pauseCnMaintenance();
  const resumed = store.resumeCnMaintenance();
  // Release a request that was already in flight when the pause was clicked.
  setTimeout(() => release([bar()]), 20);
  await resumed;
  assert.equal((await settled(store)).status, 'completed');
  assert.equal(store.getCnMaintenanceTask().progress.insertedBars, 1);
});

test('TDX historical pagination catches up long gaps and repeated updates do not inflate counts', async t => {
  const days = [];
  for (let timestamp = target; days.length < 910; timestamp -= 86_400_000) {
    if (![0, 6].includes(new Date(timestamp).getUTCDay())) days.push(timestamp);
  }
  const history = [bar(target + 86_400_000), ...days.map(timestamp => bar(timestamp))];
  const requests = [];
  const { store, root, manifest } = await fixture(t, async (_id, { start = 0, count }) => {
    requests.push({ start, count });
    return history.slice(start, start + count);
  }, 1);
  manifest.instruments[0].firstTimestamp = days.at(-1) - 86_400_000;
  manifest.instruments[0].lastTimestamp = days.at(-1) - 86_400_000;
  await writeFile(path.join(root, 'tdx/manifest.json'), JSON.stringify(manifest));
  await store.startCnMaintenance({ mode: 'incremental' });
  const first = await settled(store);
  assert.equal(first.status, 'completed');
  assert.deepEqual(requests, [{ start: 0, count: 64 }, { start: 64, count: 800 }, { start: 864, count: 800 }]);
  const db = store.ensureOverlayDb();
  const initialCount = Number(db.prepare('SELECT COUNT(*) AS count FROM daily_overlay').get().count);
  assert.equal(initialCount, 909, 'existing base day remains in the .day file');
  assert.equal(first.progress.insertedBars, 909);
  assert.equal(db.prepare('SELECT 1 FROM daily_overlay WHERE timestamp > ?').get(target), undefined);
  const count = store.manifestCache.instruments[0].barCount;
  await store.startCnMaintenance({ mode: 'incremental' });
  const second = await settled(store);
  assert.equal(second.status, 'completed');
  assert.equal(second.progress.insertedBars, 0);
  assert.equal(store.manifestCache.instruments[0].barCount, count);
  assert.equal(Number(db.prepare('SELECT COUNT(*) AS count FROM daily_overlay').get().count), initialCount);
});
