import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {downloadTdxArchive} from '../local-data/cn-unified-download.mjs';
const length=8*1024*1024;
async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'cn-download-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));return dir;
}
function response(start,etag='"day"'){
  const count=start?32:length;
  return new Response(Buffer.alloc(count,start?2:1),{status:206,headers:{etag,'content-length':String(count),
    'content-range':`bytes ${start}-${start+count-1}/${length+32}`}});
}
test('download resumes at durable boundary and refuses a different archive',async t=>{
  const dir=await fixture(t),stop=new AbortController();
  await assert.rejects(downloadTdxArchive(dir,{signal:stop.signal,fetcher:async()=>response(0),progress:()=>stop.abort()}),{name:'AbortError'});
  await assert.rejects(downloadTdxArchive(dir,{fetcher:async()=>response(length,'"other"')}),/changed/);
  const file=await downloadTdxArchive(dir,{fetcher:async(_url,{headers})=>{
    assert.equal(headers['If-Range'],'"day"');assert.equal(headers.Range,`bytes=${length}-${length+31}`);return response(length);
  }});
  const data=await readFile(file);assert.equal(data.length,length+32);assert.equal(data[length-1],1);assert.equal(data[length],2);
  assert.equal(await downloadTdxArchive(dir,{fetcher:()=>assert.fail()}),file);
});
test('never accepts an ignored range or truncated body',async t=>{
  const dir=await fixture(t);
  await assert.rejects(downloadTdxArchive(dir,{fetcher:async()=>new Response('not a range')}),/invalid range/);
  await assert.rejects(downloadTdxArchive(dir,{fetcher:async()=>new Response('short',{status:206,headers:response(0).headers})}),/Incomplete/);
});
