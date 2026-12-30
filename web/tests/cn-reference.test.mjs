import test from 'node:test';
import assert from 'node:assert/strict';
import {cashReference,ReferenceVerifier} from '../local-data/cn-reference.mjs';
import {snapshotJoin,usesFundTicks} from '../app/lib/cnObservationRules.ts';
import {mergeSnapshot} from '../local-data/cn-exchange.mjs';
import {reviewDailyChange} from '../local-data/cn-daily-review.mjs';

const last=Object.freeze({timestamp:Date.UTC(2026,11,28),close:37.2});
const q=Object.freeze({instrumentId:'301275.SZ',previousSession:last.timestamp,timestamp:Date.UTC(2026,11,29),previousClose:36.9,close:37});
const e={instrumentId:q.instrumentId,timestamp:q.timestamp,category:1,cashPer10:3};
test('cash-only event explains reference without modifying the original series',async()=>{
  let calls=0;
  const verifier=new ReferenceVerifier({async fetchEvents(){calls++;return [{year:2026,month:12,day:29,category:1,fenhong:3}]}});
  const checked=await verifier.verify(last,q);
  assert.equal(checked.cashDividend,0.3);assert.equal(snapshotJoin(last,checked),'append');
  const bars=[last];assert.equal(mergeSnapshot(bars,checked),true);assert.equal(bars[0].close,37.2);
  await verifier.verify(last,q);assert.equal(calls,1);assert.equal(snapshotJoin(last,q),'reference');
  for(const event of [{cashPer10:4},{bonusSharesPer10:1},{rightsSharesPer10:1},{timestamp:last.timestamp},{instrumentId:'other'}])assert.equal(cashReference(last,q,[{...e,...event}]),q);
  assert.equal(cashReference(last,q,[e,e]),q);
});
test('551 funds share the same three-decimal format as other verified fund families',()=>{
  for(const code of ['551000.SH','551030.SH','551060.SH','526000.SH','159915.SZ'])assert.equal(usesFundTicks(code),true);
  assert.equal(usesFundTicks('551000.SZ'),false);
});
test('an index rounding difference is not a revision and falling volume is not late reporting',()=>{
  const b={open:10,high:11,low:9,close:10.002,volume:1000,turnover:10000};
  assert.equal(reviewDailyChange(b,{...b,close:10},'index'),'same');
  assert.equal(reviewDailyChange(b,{...b,volume:900},'fund'),'totals');
  assert.equal(reviewDailyChange(b,{...b,volume:1200,turnover:30000},'stock'),'totals');
});
