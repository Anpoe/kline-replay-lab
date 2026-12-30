import {parentPort,workerData} from 'node:worker_threads';
import {initializeTdxRelease} from './cn-unified-initialize.mjs';

const controller=new AbortController();
parentPort.on('message',message=>{if(message==='pause')controller.abort();});
try{
  const result=await initializeTdxRelease(workerData.root,null,{
    plan:workerData.plan,allowRestricted:true,signal:controller.signal,
    progress:({phase,next,total,indexed,processed})=>parentPort.postMessage({phase,next,total,indexed,processed}),
  });
  parentPort.postMessage({done:true,admitted:result.catalog?.admitted.length??0,deferred:result.catalog?.deferred.length??0,
    failedSources:result.catalog?.failed.length??0,cleanupPending:result.cleanupPending.length});
}catch(error){parentPort.postMessage({paused:controller.signal.aborted,error:error.message});}
finally{parentPort.close();}
