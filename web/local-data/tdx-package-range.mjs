import {inflateRawSync,crc32} from 'node:zlib';
import {instrumentIdFromEntry} from './tdx-day.mjs';

const url='https://data.tdx.com.cn/vipdoc/hsjday.zip';
const maxEntry=2*1024*1024;
// Read-only evidence for daily reconciliation. No full-download fallback or
// mixing of two package versions. Standard single-disk ZIP32 only.
export async function openDayArchive({fetcher=fetch,signal,budget=12*1024*1024}={}) {
  if(!Number.isSafeInteger(budget)||budget<1)throw Error('无效的流量限制');
  let etag,total,bytes=0;
  async function range(start,length){
    if(!Number.isSafeInteger(length)||length<1||length>4*1024*1024||bytes+length>budget) throw Error('分段核验超出流量限制');
    const headers={Range:start===null?`bytes=-${length}`:`bytes=${start}-${start+length-1}`,'Accept-Encoding':'identity'};
    if(etag)headers['If-Range']=etag;
    const timeout=AbortSignal.timeout(15000);
    // Reserve before yielding: concurrent member requests share this cap.
    bytes+=length;
    const response=await fetcher(url,{headers,signal:signal?AbortSignal.any([signal,timeout]):timeout});
    const match=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range')??'');
    const tag=response.headers.get('etag');
    if(response.status!==206||!/^"[^"\r\n]*"$/.test(tag??'')||!match||!Number.isSafeInteger(+match[3])||
       (response.headers.get('content-encoding')??'identity').toLowerCase()!=='identity'||
       (etag&&(etag!==tag||+match[3]!==total))||+match[1]!== (start??+match[3]-length)||
       +match[2]>=+match[3]||+match[2]-+match[1]+1!==length||Number(response.headers.get('content-length'))!==length){
      await response.body?.cancel();throw Error('官方包版本变化或不支持分段读取，已停止');
    }
    etag=tag;total=+match[3];
    const buffer=Buffer.from(await response.arrayBuffer());
    if(buffer.length!==length)throw Error('官方包分段不完整');
    return buffer;
  }
  const tail=await range(null,65557);
  const pos=tail.lastIndexOf(Buffer.from('504b0506','hex'));
  if(pos<0||pos+22>tail.length||pos+22+tail.readUInt16LE(pos+20)!==tail.length||tail.readUInt32LE(pos+4)!==0)throw Error('不支持的 ZIP 尾部');
  const count=tail.readUInt16LE(pos+10),size=tail.readUInt32LE(pos+12),offset=tail.readUInt32LE(pos+16);
  if(!count||count===65535||count!==tail.readUInt16LE(pos+8)||offset+size!==total-tail.length+pos)throw Error('ZIP 目录边界异常');
  const directory=await range(offset,size),entries=new Map();let p=0;
  for(let i=0;i<count;i++){
    if(p+46>size||directory.readUInt32LE(p)!==0x02014b50)throw Error('ZIP 目录无效');
    const nameLen=directory.readUInt16LE(p+28),name=directory.toString('latin1',p+46,p+46+nameLen),id=instrumentIdFromEntry(name);
    if(p+46+nameLen>size || directory.readUInt16LE(p+34)!==0)throw Error('ZIP 目录边界异常');
    if(id){
      if(entries.has(id))throw Error(`ZIP 重复品种 ${id}`);
      entries.set(id,{name,method:directory.readUInt16LE(p+10),crc:directory.readUInt32LE(p+16),packed:directory.readUInt32LE(p+20),raw:directory.readUInt32LE(p+24),start:directory.readUInt32LE(p+42)});
    }
    p+=46+nameLen+directory.readUInt16LE(p+30)+directory.readUInt16LE(p+32);
  }
  if(p!==size)throw Error('ZIP 目录长度异常');
  return {etag,total,get bytes(){return bytes},ids:new Set(entries.keys()),async read(id){
    const e=entries.get(id);if(!e)return null;
    if(e.raw>maxEntry||e.raw%32||e.packed>maxEntry||![0,8].includes(e.method)||e.start+30+e.name.length+e.packed>offset)throw Error('日线条目格式异常');
    const block=await range(e.start,Math.min(offset-e.start,30+e.name.length+e.packed+256));
    const n=block.readUInt16LE(26),begin=30+n+block.readUInt16LE(28);
    if(block.readUInt32LE(0)!==0x04034b50||(block.readUInt16LE(6)&1)||block.readUInt16LE(8)!==e.method||block.toString('latin1',30,30+n)!==e.name||begin+e.packed>block.length)throw Error('日线文件头与目录不符');
    const data=block.subarray(begin,begin+e.packed);
    const raw=e.method===8?inflateRawSync(data,{maxOutputLength:maxEntry}):data;
    if(raw.length!==e.raw||crc32(raw)!==e.crc)throw Error('日线文件校验失败');
    return raw;
  }};
}
