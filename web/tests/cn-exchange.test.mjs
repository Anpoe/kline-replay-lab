import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeExchange, mergeSnapshot, exchangeQuotes, shStocks } from '../local-data/cn-exchange.mjs';
import { parseTdxDayBuffer } from '../local-data/tdx-day.mjs';
import { shouldClaimDataAutoUpdate, normalizeDataAutoUpdateSettings } from '../app/lib/dataAutoUpdateSettings.ts';

const now = Date.parse('2026-12-28T14:30:00+08:00');
const values = [3.971,3.97,3.985,3.964,3.978,717073123,2849869056];
const quote = (time, data = values) => normalizeExchange('510300.SH','2026-12-28',time,data,now);

test('ETF uses milliyuan and unsigned volume; stock retains cents', () => {
  const b = Buffer.alloc(32);
  [20261225,2247,2265,2206,2206].forEach((v,i) => b.writeUInt32LE(v,i*4));
  b.writeUInt32LE(4106902562,24);
  for (const id of ['159915.SZ','510300.SH']) {
    const [row] = parseTdxDayBuffer(b,{instrumentId:id});
    assert.equal(row.close,2.206);
    assert.equal(row.volume,4106902562);
  }
  assert.equal(parseTdxDayBuffer(b,{instrumentId:'600519.SH'})[0].close,22.06);
  [20261228,2197,2227,2184,2214].forEach((v,i)=>b.writeUInt32LE(v,i*4));
  b.writeFloatLE(12194634752,20);
  b.writeUInt32LE(55145637,24);
  assert.equal(parseTdxDayBuffer(b,{instrumentId:'159915.SZ'})[0].volume,5514563700);
});

test('stale, future, malformed and incompatible quotes cannot extend history', () => {
  const bars = [{timestamp:Date.parse('2026-12-25'),close:3.978}];
  assert.equal(quote('15:00:00'),null);
  assert.equal(quote('14:30:00',[1,2,1,1,1]),null);
  assert.equal(mergeSnapshot(bars,quote('14:00:00')),false);
  assert.equal(mergeSnapshot([{...bars[0],close:39.78}],quote('14:30:00')),false);
  assert.equal(mergeSnapshot(bars,quote('14:29:30')),true);
  assert.equal(mergeSnapshot(bars,quote('14:30:00')),true);
  assert.equal(bars.length,2);
});

test('SZ auction volume is not mistaken for cumulative volume; incomplete backup is rejected', async t => {
  t.mock.method(globalThis,'fetch',async url => {
    const code=new URL(url).searchParams.get('code');
    return Response.json({data:{code,marketTime:'2026-12-29 14:58:32',now:12.14,open:12.07,high:12.21,low:11.98,close:12.08,volume:2321,amount:1642028586.87,
      picdowndata:code==='000002' ? [['09:30',1600],['14:58',1354759]] : []}});
  });
  const rows=await exchangeQuotes(['000002.SZ','000003.SZ']);
  assert.equal(rows.length,1);
  assert.equal(rows[0].volume,135635900);
});

test('exchange requests preserve exchange suffix, deduplicate and isolate unsupported symbols', async t => {
  const urls = [];
  t.mock.method(globalThis,'fetch',async url => {
    urls.push(url);
    return Response.json(url.includes('yunhq') ? {date:20261228,time:143000,snap:['000001',...values]} :
      {data:{code:'000001',marketTime:'2026-12-28 14:30:00',now:12,open:12,high:13,low:11,close:12,volume:40,amount:48000}});
  });
  t.mock.method(Date,'now',()=>now);
  const prices = await exchangeQuotes(['000001.SH','000001.SZ','000001.SH','920001.BJ']);
  assert.equal(urls.length,2);
  assert.deepEqual(prices.map(q=>q.instrumentId),['000001.SH','000001.SZ']);
  assert.equal(prices[1].volume,4000);
  await assert.rejects(exchangeQuotes(['000001']));
});

test('incomplete official list is not a successful full scan',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({total:2,list:[['600519',...values]]}));
  await assert.rejects(shStocks(),/不完整/);
});

test('an earlier successful startup does not swallow the evening check',()=>{
  const at = h=>new Date(2026,11,28,h,15);
  const settings = normalizeDataAutoUpdateSettings({enabled:true,scheduledEnabled:true,scheduledTime:'18:00',lastStatus:'completed',lastCheckDate:'2026-12-28',lastStartedAt:at(10).toISOString()});
  const claim = h=>shouldClaimDataAutoUpdate(settings,'2026-12-28',at(h).getTime());
  assert.equal(claim(17),false);
  assert.equal(claim(18),true);
  settings.lastStartedAt=at(18).toISOString();
  assert.equal(claim(19),false);
});
