import test from 'node:test';
import assert from 'node:assert/strict';
import {syncUnified} from '../local-data/cn-unified-sync.mjs';
import {UnifiedDaily,origin} from '../local-data/cn-unified-store.mjs';
import {transition,admit,recordCash} from '../local-data/cn-security-life.mjs';
import {scanHistoryLength,screenRecentCandles} from '../local-data/pattern-scan.mjs';
const day=86400000,through=Date.UTC(2026,11,29),id='600519.SH';
const item={id,name:'测试',assetType:'stock'};
const bar=(lag=0)=>({timestamp:through-day*lag,open:10,high:11,low:9,close:10,volume:1000,turnover:10000});
const opts={through,evidence:'official fixture',checkpoint:9};
function fixture(t){const s=new UnifiedDaily(':memory:',{create:true});t.after(()=>s.close());return s}
test('unified: backfill, idempotence, provisional bar exclusion, precision and cursor rollback',t=>{
 const s=fixture(t);s.transaction(()=>s.importSeries(item,[bar(3),bar(1)],new Map()));
 const batch=[{id,bars:[bar(2),{...bar(),volume:4325911400,turnover:1619962112.12}]}];
 assert.equal(s.apply(batch,opts).added,2);assert.equal(s.apply(batch,opts).same,2);
 assert.equal(s.history(id).length,4);assert.equal(s.history(id,{count:1})[0].volume,4325911400);
 assert.equal(s.history(id,{timeframe:'1mo'})[0].volume,4325914400);
 for(const bad of [{close:10.0001},{quoteTimestamp:42},{timestamp:through+day},{closed:false},{volume:-1},{stale:false}]){
  assert.throws(()=>s.apply([{id,bars:[bar(5),{...bar(4),...bad}]}],{...opts,checkpoint:11}));
  assert.equal(s.history(id).length,4);assert.equal(s.getMeta.get('cursor').v,'9');
 }
});
test('unified: exact package volume replaces rounded quantities once, disputed prices stay unchanged',t=>{
 const s=fixture(t);s.transaction(()=>s.importSeries(item,[bar()],new Map([[through,origin.online]])));
 const apply=change=>s.apply([{id,bars:[{...bar(),...change}]}],{...opts,source:origin.package});
 assert.equal(apply({close:9.9}).conflicts.length,1);assert.equal(apply({volume:1003}).changed,1);
 assert.equal(apply({volume:1003}).same,1);assert.equal(apply({volume:999}).conflicts.length,1);
 assert.equal(s.db.prepare('SELECT count(*) n FROM revision').get().n,1);
});
test('online volume conflicts persist until an official package corroborates the original or supplies the exact quantity',t=>{
 const s=fixture(t);s.transaction(()=>s.importSeries(item,[bar()],new Map([[through,origin.online]])));
 const apply=(volume,source)=>s.apply([{id,bars:[{...bar(),volume}]}],{...opts,source});
 const pending=()=>s.db.prepare('SELECT count(*) n FROM review').get().n;
 apply(1100,origin.online);apply(1000,origin.online);assert.equal(pending(),1);
 apply(1000,origin.package);assert.equal(pending(),0);
 apply(1100,origin.online);assert.equal(pending(),1);
 assert.equal(apply(1003,origin.package).changed,1);assert.equal(pending(),0);
});
test('unified: candidate gate, uncertain history rollback, event history and successor separation',t=>{
 const s=fixture(t);s.register(item);assert.throws(()=>s.apply([{id,bars:[bar()]}],opts));
 const event=(kind,detail='confirmed')=>transition(s,id,kind,through,detail,'exchange');
 event('pending');assert.throws(()=>admit(s,id,[bar(1),{...bar(),turnover:10}],{...opts,complete:true}));assert.equal(s.history(id).length,0);
 admit(s,id,[bar(1),bar()],{...opts,complete:true});assert.equal(s.scan().scanned,1);
 event('rename','新名称');event('suspended');assert.equal(s.scan().scanned,0);
 transition(s,id,'listed',through+day,'resumed','notice');assert.equal(s.scan().scanned,1);
 transition(s,id,'delisted',through+2*day,'delisted','notice');assert.equal(s.scan().scanned,0);
 s.register({...item,id:'600520.SH'});transition(s,id,'successor',through+2*day,'600520.SH','notice');
 assert.equal(s.history(id).length,2);assert.equal(s.history('600520.SH').length,0);
});
test('unified: verified simple cash changes percentage, not unadjusted prices',t=>{
 const s=fixture(t);s.transaction(()=>s.importSeries(item,[bar(1),bar()],new Map()));
 const info={timestamp:through,reference:9.7,cashPerShare:0.3,evidence:'cash notice'};
 assert.throws(()=>recordCash(s,id,{...info,reference:9.5}));recordCash(s,id,info);
 assert.ok(s.scan().results[0].changePct>3);assert.equal(s.history(id)[0].close,10);
});
test('rounded node index levels and one lot cannot hide an already verified official row',t=>{
  const s=fixture(t),index={...item,id:'000010.SH',assetType:'index'};
  s.transaction(()=>s.importSeries(index,[bar()],new Map()));
  const apply=changes=>s.apply([{id:index.id,bars:[{...bar(),open:10.004,volume:1099,...changes}]}],opts);
  assert.equal(apply({}).protectedHistory,1);
  assert.equal(s.db.prepare('SELECT count(*) n FROM review').get().n,0);
  for(const change of [{open:10.006},{volume:1101},{turnover:10001}])assert.equal(apply(change).conflicts.length,1);
  assert.equal(apply({}).protectedHistory,1);
  assert.equal(s.db.prepare('SELECT rule FROM review').get().rule,'price');
  assert.deepEqual(s.history(index.id),[bar()]);
});
const clock=()=>new Date('2026-12-29T19:00:00+08:00');
function populate(s,n){
  s.transaction(()=>{for(let i=0;i<n;i++)s.importSeries({...item,id:`${600000+i}.SH`},[bar(1)],new Map())});
}
test('unified sync: a failed chunk leaves its cursor behind and resumes without repeating durable chunks',async t=>{
 const s=fixture(t);populate(s,12);let fail=true;const calls=[];
 const factory=()=>({close(){},async fetchDailyBars(code){calls.push(code);if(fail&&code==='600006.SH')throw Error('fail');return [{...bar(),volume:10}]}});
 await assert.rejects(syncUnified(s,{now:clock,chunk:4,factory}),/fail/);
 assert.equal(s.db.prepare('SELECT count(*) n FROM daily').get().n,16);
 fail=false;calls.length=0;const result=await syncUnified(s,{now:clock,chunk:4,factory});
 assert.equal(result.after,4);assert.equal(result.added,8);assert.equal(calls.length,8);
 assert.equal(s.history('600006.SH').length,2);
});
test('unified sync: multiple temporary failures reduce concurrency at a committed boundary',async t=>{
 const s=fixture(t);populate(s,36);let failures=2;
 const factory=()=>({close(){},async fetchDailyBars(){if(failures-->0)throw Object.assign(Error('timeout'),{code:'TDX_DAILY_BARS_UNAVAILABLE'});return [{...bar(),volume:10}]}});
 const result=await syncUnified(s,{now:clock,chunk:8,factory});assert.equal(result.downshifts,1);assert.equal(result.added,36);
 assert.equal(s.db.prepare('SELECT COUNT(*) n FROM daily').get().n,72);
});
test('long EMA and suspended dates use actual session count, matching full history',t=>{
 const s=fixture(t);const bars=Array.from({length:1300},(_,i)=>({...bar((1299-i)*3),close:(9000+i)/1000}));
 s.transaction(()=>s.importSeries(item,bars,new Map()));
 const presets=[{kind:'custom',conditions:[{kind:'ema_relation',parameters:{fastPeriod:10,slowPeriod:300}}]}];
 assert.ok(scanHistoryLength(presets,5)>=1205);
 const actual=s.scan({presets,lookbackDays:5}).results[0];
 assert.equal(actual.matchedTimestamp,screenRecentCandles(bars,presets,{},5).matchedTimestamp);
 assert.equal(scanHistoryLength([],5),24);
});
