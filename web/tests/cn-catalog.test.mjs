import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshNames } from '../local-data/cn-catalog.mjs';

const rows = [{id:'000001.SH',assetType:'index'}, {id:'000001.SZ',assetType:'stock'}, {id:'920001.BJ',assetType:'stock'}];
const cached = {'000001.SZ':'平安银行','000001.SH':'上证指数'};
test('source outages preserve the last good names and report failures', async () => {
  const result=await refreshNames(rows,cached,async()=>{throw new Error('offline')});
  assert.equal(result.verified,0);
  assert.deepEqual(result.names,cached);
  assert.equal(result.failed.length,3);
});
test('partial name refresh cannot cross exchange IDs or erase a cached stock', async () => {
  const result=await refreshNames(rows,cached,async url=>{
    if(url.includes('cninfo')) return Response.json({stockList:[{category:'A股',code:'920001',zwjc:'纬达光电'}]});
    if(url.includes('sse.com.cn')) return Response.json({list:[['000001','上证指数']],total:1});
    return new Response('',{status:503});
  });
  assert.equal(result.verified,2);
  assert.equal(result.failed.length,1);
  assert.deepEqual(result.names,{...cached,'920001.BJ':'纬达光电'});
});
