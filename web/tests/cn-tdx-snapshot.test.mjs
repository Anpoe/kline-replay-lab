import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TdxObservations,observation} from '../local-data/cn-tdx-snapshot.mjs';
import {classifyTdxInstrument,cnPriceLimitRatio} from '../local-data/tdx-day.mjs';
import {normalizeTdxDailyQuote} from '../local-data/legacy-tdx-store.mjs';
import {mergeSnapshot} from '../local-data/cn-exchange.mjs';
const today=Date.parse('2026-12-28'), previous=Date.parse('2026-12-25');
const row=instrumentId=>({instrumentId,active:true,price:10,lastClose:9,open:9,high:11,low:8,turnover:10000,volume:10});
test('沪深北按80只拆批，只接收日期已核实、代码匹配的报价；重复刷新使用缓存',async()=>{
  const calls=[];
  const client={fetchDailyBars:async id=>id==='899050.BJ'?[{timestamp:previous}]:[{timestamp:previous},{timestamp:today}],
    fetchDailyQuotes:async ids=>{calls.push(ids.length);return [...ids.map(row),row('000999.SZ')];}};
  const feed=new TdxObservations(client,()=>today+7200000);
  const ids=[...Array.from({length:80},(_,n)=>`${600000+n}.SH`),'000001.SZ','920001.BJ'];
  const quotes=await feed.get(ids);
  assert.equal(quotes.size,81);
  assert.equal(quotes.has('920001.BJ'),false);
  assert.equal(quotes.get('000001.SZ').volume,1000);
  await feed.get(ids);
  assert.deepEqual(calls,[80,1]);
  assert.equal(mergeSnapshot([{timestamp:previous-86400000,close:9}],quotes.get('000001.SZ')),false);
  assert.equal(mergeSnapshot([{timestamp:previous,close:9}],quotes.get('000001.SZ')),true);
});
test('开盘样本：302创业板、北证50与未成交占位行情',()=>{
  assert.equal(classifyTdxInstrument('302132.SZ'),'stock');
  assert.equal(cnPriceLimitRatio('302132.SZ'),0.2);
  assert.equal(classifyTdxInstrument('899050.BJ'),'index');
  assert.equal(observation(row('899050.BJ'),{today,previous},today+7200000).volume,10);
  const empty={...row('920009.BJ'),volume:0,turnover:0};
  assert.equal(observation(empty,{today,previous},today+7200000),null);
  assert.equal(normalizeTdxDailyQuote(empty.instrumentId,empty,today),null);
  assert.equal(normalizeTdxDailyQuote('160137.SZ',empty,today,'fund'),null);
});
test('周末及开盘前不请求盘中快照',async()=>{
  for (const now of [today-86400000,today+3600000]) {
    let called=false;
    const feed=new TdxObservations({fetchDailyBars:async()=>{called=true;}},()=>now);
    assert.equal((await feed.get(['000001.SZ'])).size,0);
    assert.equal(called,false);
  }
});
