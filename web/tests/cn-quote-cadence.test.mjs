import test from 'node:test';
import assert from 'node:assert/strict';
import {cnQuoteInterval} from '../app/features/live/cnQuoteCadence.ts';
import {TdxObservations} from '../local-data/cn-tdx-snapshot.mjs';
import {latestClosedCnDate, latestClosedRealtimeDate} from '../local-data/cn-maintenance.mjs';
const at = t => Date.parse(`2026-12-29T${t}+08:00`);
test('closing auction data is not eligible for ingestion at 15:00',()=>{
  for(const t of ['14:59:59','15:00:00','15:04:59','15:05:00','15:30:00','15:34:59']){
    assert.equal(latestClosedCnDate(()=>new Date(at(t))),'2026-12-28');
    assert.equal(latestClosedRealtimeDate(()=>new Date(at(t))),null);
  }
  assert.equal(latestClosedCnDate(()=>new Date(at('15:35'))),'2026-12-29');
});
test('visible chart and lists throttle by size, lunch, close and weekends',()=>{
  assert.deepEqual([0,1,80,81,240,241,501].map(n=>cnQuoteInterval(n,at('10:00'))),[60000,3000,3000,6000,6000,15000,60000]);
  assert.deepEqual(['09:29','09:30','11:30','12:30','13:00','15:00','15:02','15:05'].map(t=>cnQuoteInterval(1,at(t))),[60000,3000,10000,60000,3000,10000,10000,60000]);
  assert.equal(cnQuoteInterval(1,Date.parse('2026-12-26T10:00+08:00')),60000);
});
test('display feed coalesces duplicate requests but exposes a new quote at three seconds',async()=>{
  let now=at('10:00'),calls=0;
  const id='600519.SH';
  const client={fetchDailyBars:async()=>[{timestamp:Date.parse('2026-12-28')},{timestamp:Date.parse('2026-12-29')}],
    fetchDailyQuotes:async()=>[{instrumentId:id,price:10+ ++calls,active:true,lastClose:9,open:10,high:20,low:9,volume:10,turnover:11000}]};
  const feed=new TdxObservations(client,()=>now,1000);
  const [a,b]=await Promise.all([feed.get([id]),feed.get([id])]);
  assert.equal(a,b);now+=500;await feed.get([id]);assert.equal(calls,1);
  now+=2500;assert.equal((await feed.get([id])).get(id).close,12);
  now=at('14:59:59.900');await feed.get([id]);now+=200;await feed.get([id]);assert.equal(calls,4);
});
test('lunch accepts delayed morning prints, reuses settled quotes and bypasses cache at 13:00',async()=>{
  let now, calls=0;
  const id='600519.SH';
  const feed=new TdxObservations({fetchDailyBars:async()=>[28,29].map(day=>({timestamp:Date.parse(`2026-12-${day}`)})),
    fetchDailyQuotes:async()=>[{instrumentId:id,price:10+ ++calls,active:true,lastClose:9,open:10,high:20,low:9,volume:10,turnover:11000}]},()=>now);
  for(const [time,price] of [['11:29:59.900',11],['11:30:00',12],['11:30:20',13],['11:31:59',14],['11:32:00',15],['11:35:00',15],['12:59:59.900',16],['13:00:00',17],['13:00:02',17],['13:00:03',18],['13:00:59',19],['13:01:03',20],['13:01:10',20]]){
    now=at(time);assert.equal((await feed.get([id])).get(id).close,price,time);
  }
});
