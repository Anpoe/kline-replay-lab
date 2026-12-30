import assert from 'node:assert/strict';
import test from 'node:test';
import {UnifiedDaily,origin} from '../local-data/cn-unified-store.mjs';
import {ingestBaoHistory,ingestTushareDay,refreshBaoProjection,updateBaoStockBasis} from '../local-data/cn-daily-input.mjs';
import {normalizeBaoStockRows} from '../local-data/baostock.mjs';
import {cnQuickPlan,cnRebuildPlan} from '../app/features/market-data/cnQuickPlan.ts';

const id='600519.SH', through=Date.UTC(2026,11,29), from=through-86400000;
const now=()=>new Date('2026-12-29T15:35:00+08:00');
const options={through,from,now};
const row={code:'sh.600519',date:'2026-12-29',adjustflag:'3',open:'10',high:'11',low:'9',close:'10',volume:'1000',amount:'10000'};
const payload={code:0,data:{fields:['ts_code','trade_date','open','high','low','close','vol','amount'],items:[[id,'20261229',10,11,9,10,10,10]]}};
function setup(t,code=id,assetType='stock') {
  const s=new UnifiedDaily(':memory:',{create:true});t.after(()=>s.close());
  s.transaction(()=>s.importSeries({id:code,name:'样本',assetType},[{timestamp:from,open:10,high:11,low:9,close:10,volume:1000,turnover:10000}],new Map()));
  return s;
}
test('TDX, BaoStock raw and Tushare converge on a single CN key, disputes are retained without overwriting',async t=>{
  const s=setup(t);
  const client={async queryHistory(q){assert.equal(q.adjustflag,'3');return [row];}};
  assert.equal((await ingestBaoHistory(s,client,id,options)).added,1);
  assert.equal(ingestTushareDay(s,'daily',payload,options).same,1);
  const newer={...s.history(id)[1],volume:1100,turnover:11000};
  const dispute=()=>s.apply([{id,bars:[newer]}],{through,source:origin.online,evidence:'TDX'});
  assert.equal(dispute().changed,0);dispute();
  assert.deepEqual(s.db.prepare('SELECT source FROM daily ORDER BY day').all().map(x=>x.source),[origin.package,origin.baostock]);
  assert.equal(s.db.prepare('SELECT count(*) n FROM review').get().n,1);
  assert.equal(s.history(id)[1].volume,1000);
});
test('BaoStock preserves sub-cent turnover and index precision; rejects qfq, wrong code, unclosed day and non-CN',async t=>{
  const code='399001.SZ',s=setup(t,code,'index');
  const ingest=(r,opts=options)=>ingestBaoHistory(s,{queryHistory:async()=>[r]},code,opts);
  const index={...row,code:'sz.399001',open:'10290.1203',high:'10388.2371',low:'10236.5615',close:'10317.8055',amount:'636392319254.3940'};
  for(const bad of [{adjustflag:'2'},{adjustflag:undefined},{code:row.code},{closed:false},{date:'2026-12-30'},{amount:'-1'}])await assert.rejects(ingest({...index,...bad}));
  await assert.rejects(ingest(index,{...options,now:()=>new Date('2026-12-29T15:34:59+08:00')}));
  assert.throws(()=>s.register({id,market:'US',assetType:'stock',name:'test'}));
  assert.equal((await ingest(index)).added,1);
  assert.equal(s.history(code).at(-1).close,10317.8055);
  assert.equal(s.entryBars(1,from)[0].turnover,636392319254.394);
  const next=through+86400000;
  s.apply([{id:code,bars:[{...s.history(code)[1],turnover:1479013094043.2,timestamp:next}]}],{through:next,source:origin.baostock,evidence:'BaoStock'});
  assert.equal(s.history(code)[2].turnover,1479013094043.2);
});
test('BaoStock raw seed and complete qfq projection share the same dates; no raw fallback on a partial basis',async t=>{
  const s=new UnifiedDaily(':memory:',{create:true});t.after(()=>s.close());
  const catalogItem={id,market:'CN',status:'1',assetType:'stock',name:'样本'};
  const raw=[{...row,date:'2026-12-28'},row];
  const staged=await ingestBaoHistory(s,{queryHistory:async()=>raw},id,{...options,catalogItem});
  assert.equal(staged.status,'staged');assert.equal(s.getMeta.get('verified'),undefined);
  const adjusted=raw.map(r=>({...r,adjustflag:'2',close:'9.12345'}));
  const refresh=rows=>refreshBaoProjection(s,{queryHistory:async()=>rows},id,{now});
  assert.equal((await refresh(raw)).status,'unavailable');
  await refresh(adjusted);
  await assert.rejects(refresh(adjusted.slice(1)),/Incomplete/);
  assert.equal(s.adjustedHistory(id)[0].close,9.12345);
  assert.equal(s.history(id)[0].close,10);
  assert.equal(s.adjustedHistory(id,{timeframe:'1w'})[0].volume,2000);
  const next=through+86400000;
  s.apply([{id,bars:[{...s.history(id)[0],timestamp:next}]}],{through:next,evidence:'TDX'});
  assert.throws(()=>s.adjustedHistory(id),/Incomplete/);
  assert.equal(s.history(id).length,3);
});
test('BaoStock ex-date replaces all historical adjusted prices atomically and repeated refresh does not bump version',async t=>{
  const s=setup(t),old={...row,date:'2026-12-28'};
  s.replaceBaoProjection(id,s.history(id),'old');
  const next=[{...old,close:'9.25',adjustflag:'2'},{...row,adjustflag:'2'}];
  const update=adjusted=>updateBaoStockBasis(s,{async queryHistory(q){
    if(q.adjustflag==='3')return q.startDate==='2026-12-29'?[row]:[old,row];
    assert.equal(q.startDate,'2026-12-28');return adjusted;
  }},id,options);
  await assert.rejects(update(next.slice(1)),/Incomplete/);
  assert.equal(s.history(id).length,1);assert.equal(s.adjustedHistory(id)[0].close,10);
  assert.deepEqual(await update(next),{added:1,projectionChanged:true});
  assert.equal(s.history(id)[0].close,10);assert.equal(s.adjustedHistory(id)[0].close,9.25);
  const version=s.getMeta.get('version').v;
  assert.deepEqual(await update(next),{added:0,projectionChanged:false});
  assert.equal(s.getMeta.get('version').v,version);
});

test('Tushare decimal lots and thousand-yuan amounts convert without binary drift',t=>{
  const s=setup(t);
  const data={...payload.data,items:[[id,'20261229',10,11,9,10,0.29,'0.29001']]};
  assert.equal(ingestTushareDay(s,'daily',{code:0,data},options).added,1);
  const last=s.history(id).at(-1);assert.equal(last.volume,29);assert.equal(last.turnover,290.01);
});

test('Tushare adapter checks API scope, calendar validity and duplicates atomically',t=>{
  const s=setup(t);const item=payload.data.items[0];
  assert.throws(()=>ingestTushareDay(s,'fund_daily',payload,options));
  for(const items of [[item,item],[[id,'20261159',...item.slice(2)]],[item,['000001.SZ',...item.slice(1)]]]){
    assert.throws(()=>ingestTushareDay(s,'daily',{code:0,data:{...payload.data,items}},options));
    assert.equal(s.history(id).length,1);
  }
  assert.equal(ingestTushareDay(s,'daily',payload,options).added,1);
  assert.equal(s.history(id)[1].turnover,10000);
});
test('BaoStock qfq excludes suspended and provisional bars; quick plans do not change global schedules',()=>{
  const adjusted={...row,adjustflag:'2'};
  assert.throws(()=>normalizeBaoStockRows([row]));
  for(const change of [{tradestatus:'0'},{closed:false},{date:'2026-12-30'}])assert.equal(normalizeBaoStockRows([{...adjusted,...change}],{through}).candles.length,0);
  assert.equal(cnQuickPlan('baostock').request.provider,'tdx');
  assert.equal(cnQuickPlan().request.cnIncrementalSource,'tdx-realtime');
  assert.deepEqual(cnQuickPlan().request.assets,['stock','index','fund']);
  assert.equal(cnRebuildPlan('baostock').saved.kind,'advanced');
  for(const provider of ['tdx','baostock']){
    const {saved,request}=cnRebuildPlan(provider);
    assert.equal(saved.cnInitialSource,request.source);assert.equal(saved.cnIncrementalSource,request.cnIncrementalSource);
    assert.equal(request.adjustmentType,provider==='tdx'?'none':'qfq');assert.equal(saved.usMarket,false);
    assert.equal(Object.hasOwn(request,'scheduledEnabled'),false);
  }
});
