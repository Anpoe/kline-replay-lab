import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';

const route=await readFile(new URL('../app/api/cn-maintenance/route.ts',import.meta.url),'utf8');
const code=ts.transpileModule(route,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;
test('only an explicit Tushare request reads provider settings and sends a credential',async()=>{
  let reads=0,incrementalSource='tdx-realtime',sent;
  const api={};
  const modules={
    '../../lib/localDataService':{readLocalDataJson:async()=>({incrementalSource}),fetchLocalData:async(path,init)=>{
      sent=JSON.parse(init.body);return Response.json({path});
    }},
    '../../lib/providerCredentials':{loadProviderSecrets:async()=>{reads++;return {secrets:{tushareToken:'test-only'}};}},
    '../../lib/marketDataWriteGuard':{marketDataWriteResponse:(_,work)=>work()},
  };
  new Function('require','exports',code)(name=>modules[name],api);
  const post=async body=>{const response=await api.POST({json:async()=>body});assert.equal(response.status,200);};
  for(incrementalSource of ['tdx-realtime','tdx-package','baostock',undefined]){
    await post({action:'start',automatic:true,mode:'incremental'});assert.ok(!('token' in sent));
  }
  incrementalSource='tushare';await post({action:'pause'});await post({mode:'switch-tdx'});assert.equal(reads,0);
  await post({action:'resume'});assert.equal(sent.token,'test-only');
  incrementalSource='tdx-realtime';await post({mode:'switch-tushare'});assert.equal(reads,2);assert.equal(sent.token,'test-only');
});
