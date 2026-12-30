import {open,stat,rename,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';

const url='https://data.tdx.com.cn/vipdoc/hsjday.zip';
const block=8*1024*1024;
// The directory belongs to a single initialization job, not the live store.
// A changed archive requires a new job. Never append a response from another ZIP.
export async function downloadTdxArchive(directory,{signal,progress=()=>{},fetcher=fetch}={}){
  const part=join(directory,'hsjday.zip.part'),file=join(directory,'hsjday.zip'),meta=join(directory,'hsjday.download.json');
  const info=async path=>stat(path).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  signal?.throwIfAborted();
  let pinned=(await info(meta))?JSON.parse(await readFile(meta,'utf8')):null;
  if(pinned && (!Number.isSafeInteger(pinned.total)||pinned.total<22||pinned.total>2**31||
      !/^"[^"\r\n]+"$/.test(pinned.etag??'')))throw Error('Invalid ZIP download metadata');
  const ready=await info(file);
  if(ready){if(!pinned||ready.size!==pinned.total)throw Error('Unexpected local ZIP');return file;}
  const handle=await open(part,'a+');
  try{
    let offset=(await handle.stat()).size;
    if(offset && (!pinned || offset>pinned.total))throw Error('Invalid partial ZIP');
    while(!pinned || offset<pinned.total){
      signal?.throwIfAborted();
      const end=Math.min(offset+block,pinned?.total??Infinity)-1;
      const headers={Range:`bytes=${offset}-${end}`,'Accept-Encoding':'identity'};
      if(pinned)headers['If-Range']=pinned.etag;
      const timeout=AbortSignal.timeout(60000);
      const response=await fetcher(url,{headers,signal:signal?AbortSignal.any([timeout,signal]):timeout});
      const tag=response.headers.get('etag');
      const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('content-range')??'');
      const total=Number(m?.[3]);
      if(response.status!==206 || !m || !/^"[^"\r\n]+"$/.test(tag??'') ||
          !Number.isSafeInteger(total)||total<22||total>2**31||+m[1]!==offset||+m[2]!==Math.min(end,total-1)||
          Number(response.headers.get('content-length'))!==+m[2]-offset+1 ||
          (response.headers.get('content-encoding')??'identity')!=='identity'||
          (pinned && (tag!==pinned.etag || total!==pinned.total))){
        await response.body?.cancel();throw Error('TDX archive changed or invalid range');
      }
      const data=Buffer.from(await response.arrayBuffer());
      signal?.throwIfAborted();
      if(data.length!==+m[2]-offset+1)throw Error('Incomplete ZIP range');
      if(!pinned){
        pinned={etag:tag,total};
        await writeFile(meta+'.tmp',JSON.stringify(pinned));
        await rename(meta+'.tmp',meta);
      }
      await handle.writeFile(data);offset+=data.length;
      progress({phase:'download',next:offset,total});
    }
    await handle.sync();
  }finally{await handle.close();}
  signal?.throwIfAborted();
  await rename(part,file);
  return file;
}
