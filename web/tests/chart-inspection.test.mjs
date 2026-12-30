import test from 'node:test';
import assert from 'node:assert/strict';
import {createChartInspection, inspectedIndex, quoteDirection} from '../app/lib/chartInspection.ts';

test('OHLC follows live tail, holds inspected history through prepends, and clears on leave',()=>{
  const pointer=createChartInspection();let notifications=0;
  const off=pointer.subscribe(()=>notifications++);
  let bars=[{timestamp:2,close:12},{timestamp:3,close:13}];
  const read=()=>bars[inspectedIndex(bars,pointer.read())]?.close;
  assert.equal(read(),13);
  pointer.set(2);pointer.set(2);assert.equal(notifications,1);
  bars=[{timestamp:1,close:11},bars[0],{timestamp:3,close:14}];
  assert.equal(read(),12);assert.equal(bars.at(-1).close,14);
  pointer.set(null);assert.equal(read(),14);
  pointer.set(3);bars[2]={timestamp:3,close:15};assert.equal(read(),15);
  pointer.set(99);assert.equal(read(),15);off();
  assert.equal(inspectedIndex([],null),-1);
});

test('OHLC fields compare independently to the preceding displayed close, not candle direction',()=>{
  assert.deepEqual([11,12,9,10.5].map(v=>quoteDirection(v,10,2)),['up','up','down','up']);
  assert.deepEqual([9,10,8,9.5].map(v=>quoteDirection(v,10,2)),['down','','down','down']);
  assert.equal(quoteDirection(11,undefined,2),'');
  assert.equal(quoteDirection(10.004,10,2),'');
  assert.equal(quoteDirection(10.004,10,3),'up');
});
