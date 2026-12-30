import assert from 'node:assert/strict';
import test from 'node:test';
import {crc32,deflateRawSync} from 'node:zlib';
import {openDayArchive} from '../local-data/tdx-package-range.mjs';

function archive({corrupt=false,rotate=false,stored=false}={}) {
  const raw=Buffer.alloc(32,1),name=Buffer.from('vipdoc/sz/lday/sz399289.day');
  const compressed=stored?raw:deflateRawSync(raw);
  const file=Buffer.alloc(70000);file.writeUInt32LE(0x04034b50);file.writeUInt16LE(stored?0:8,8);
  file.writeUInt16LE(name.length,26);name.copy(file,30);compressed.copy(file,30+name.length);
  const dir=Buffer.alloc(46+name.length);dir.writeUInt32LE(0x02014b50);dir.writeUInt16LE(stored?0:8,10);
  dir.writeUInt32LE(corrupt?0:crc32(raw),16);dir.writeUInt32LE(compressed.length,20);dir.writeUInt32LE(raw.length,24);
  dir.writeUInt16LE(name.length,28);name.copy(dir,46);
  const end=Buffer.alloc(22);end.writeUInt32LE(0x06054b50);end.writeUInt16LE(1,8);end.writeUInt16LE(1,10);
  end.writeUInt32LE(dir.length,12);end.writeUInt32LE(file.length,16);
  const data=Buffer.concat([file,dir,end]);let calls=0;
  return async (_, {headers})=>{
    if(calls++)assert.equal(headers['If-Range'],'"first"');
    const [,s,e]=/^bytes=(\d*)-(\d+)$/.exec(headers.Range);
    const start=s?+s:data.length-Number(e),last=s?+e:data.length-1;
    return new Response(data.subarray(start,last+1),{status:206,headers:{'content-range':`bytes ${start}-${last}/${data.length}`,'content-length':String(last-start+1),etag:rotate&&calls>1?'"second"':'"first"'}});
  };
}

test('verified compressed and stored package members, missing code consumes no request',async()=>{
  for(const stored of [false,true]){
    const a=await openDayArchive({fetcher:archive({stored})});const bytes=a.bytes;
    assert.equal(await a.read('399289.SH'),null);assert.equal(a.bytes,bytes);
    assert.deepEqual(await a.read('399289.SZ'),Buffer.alloc(32,1));
  }
});
test('parallel requests cannot double spend the last member budget',async()=>{
  const probe=await openDayArchive({fetcher:archive()});
  await probe.read('399289.SZ');
  const limited=await openDayArchive({fetcher:archive(),budget:probe.bytes});
  const results=await Promise.allSettled([limited.read('399289.SZ'),limited.read('399289.SZ')]);
  assert.deepEqual(results.map(r=>r.status),['fulfilled','rejected']);
  assert.match(results[1].reason.message,/流量/);
  assert.equal(limited.bytes,probe.bytes);
});

test('range inspection refuses full response, changed version, excess bytes and CRC failure',async()=>{
  let cancelled=false;
  await assert.rejects(openDayArchive({fetcher:async()=>new Response(new ReadableStream({cancel(){cancelled=true}}))}),/分段/);
  assert.equal(cancelled,true);
  await assert.rejects(openDayArchive({fetcher:archive({rotate:true})}),/版本/);
  await assert.rejects(openDayArchive({fetcher:archive(),budget:65557}),/流量/);
  const a=await openDayArchive({fetcher:archive({corrupt:true})});
  await assert.rejects(a.read('399289.SZ'),/校验失败/);
});
