import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeBaoStockRaw,normalizeBaoStockRows} from '../local-data/baostock.mjs';

const row={code:'sh.600519',date:'2026-07-27',adjustflag:'3',open:'10.1234',high:'11',low:'9',close:'10',volume:'100',amount:'1000'};
const options={instrumentId:'600519.SH',through:Date.UTC(2026,6,27)};

test('BaoStock raw and adjusted requests check symbol and actual adjustment flag',()=>{
  assert.equal(normalizeBaoStockRaw([row]).candles[0].open,10.1234);
  assert.throws(()=>normalizeBaoStockRows([row],options),/复权/);
  assert.throws(()=>normalizeBaoStockRows([{...row,adjustflag:undefined}],options),/复权/);
  assert.throws(()=>normalizeBaoStockRaw([{...row,adjustflag:'2'}],options),/复权/);
  assert.throws(()=>normalizeBaoStockRaw([{...row,code:'sz.000001'}],options),/代码/);
  assert.throws(()=>normalizeBaoStockRaw([row],{through:NaN}),/截止/);
});

test('BaoStock reports suspended separately from duplicates and rejects malformed or provisional rows',()=>{
  const invalid=[{date:'2026-02-29'},{date:'2026-07-27extra'},{date:'2026-07-28'},{amount:'NaN'},
    {volume:'-1'},{closed:false},{stale:false},{quoteTimestamp:1}];
  const {candles,report}=normalizeBaoStockRaw([row,row,{...row,tradestatus:'0'},...invalid.map(x=>({...row,...x}))],options);
  assert.equal(candles.length,1);assert.equal(report.suspended,1);assert.equal(report.duplicates,1);
  assert.equal(report.invalid,invalid.length);
});
