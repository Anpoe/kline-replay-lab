import {randomUUID} from 'node:crypto';
import {latestClosedCnDate} from './cn-maintenance.mjs';

// The task outlives individual WAL read views. Pausing discards the connection's
// temporary rows; resume rechecks the entire universe, never a partial suffix.
export class UnifiedMaintenance {
  constructor(releases,{now=()=>new Date(),factory}={}){
    this.releases=releases;this.now=now;this.factory=factory;this.task=null;
  }
  status(){return structuredClone(this.task);}
  start({mode='incremental',automatic=false,scheduledReview=false}={},total=0){
    if(mode!=='incremental')throw Error('统一日线当前仅支持每日增量');
    if(this.running)return this.status();
    if(automatic && this.task?.status==='paused')return this.status();
    const date=latestClosedCnDate(this.now,'compact');
    const task=this.task={id:`tdx_realtime_${randomUUID()}`,kind:'tdx-realtime-daily-maintenance',
      source:'tdx-realtime',atomic:true,updatedAt:this.now().toISOString(),mode,status:'queued',automatic,scheduledReview,dates:[date],
      nextInstrumentIndex:0,nextDateIndex:0,writeCompleted:false,message:'准备检查已收盘日线。',
      progress:{processedDates:0,totalDates:1,totalInstruments:total,processedInstruments:0,
        receivedRows:0,acceptedRows:0,insertedBars:0,correctedBars:0,unchangedBars:0,
        ignoredRows:0,invalidRows:0,missingRows:0,targetBars:0,reviewConflicts:0,skippedInstruments:0}};
    this.controller=new AbortController();
    this.running=Promise.resolve().then(()=>this.run(task,this.controller.signal)).finally(()=>{this.running=null;});
    return this.status();
  }
  async run(task,signal){
    try{
      signal.throwIfAborted();task.status='running';
      const result=await this.releases.updateDaily({now:this.now,factory:this.factory,signal,
        scheduledReview:task.scheduledReview,allowRestricted:true,progress:p=>{
          task.updatedAt=this.now().toISOString();task.nextInstrumentIndex=p.processed;
          Object.assign(task.progress,{processedInstruments:p.processed,receivedRows:p.received,targetBars:p.valid});
          task.message=`已检查 ${p.processed} 个品种，验收前不会替换原行情。`;
        }});
      task.dates=[new Date(result.through).toISOString().slice(0,10).replaceAll('-','')];
      task.status='completed';task.writeCompleted=true;task.nextDateIndex=1;
      Object.assign(task.progress,{processedDates:1,insertedBars:result.added,correctedBars:result.changed,
        acceptedRows:result.valid,reviewConflicts:result.pendingConflicts,missingRows:result.unverified.length,
        skippedInstruments:result.noTrade.length,held:result.held});
      task.message=`新增 ${result.added} 根，修订 ${result.changed} 根，零成交 ${result.noTrade.length} 个品种。`;
      task.publication=result.publication;
      if(result.reconciliation?.deferred)task.message+=' 官方包复核未完成，争议记录仍保留。';
      if(result.reconciliation?.resolved)task.message+=` 官方包确认 ${result.reconciliation.resolved} 条数量记录。`;
      if(result.held){task.coverageWarning=`已发布可用行情，${result.held} 个品种仍有待核记录。`;task.message+=task.coverageWarning;}
    }catch(error){
      if(signal.aborted){task.status='paused';task.message='已暂停，未发布的临时行情已丢弃。继续时将从头复查。';}
      else {task.status='failed';task.error=error.message;task.message='日线验收未完成，原行情已保留。';}
    }finally{task.updatedAt=this.now().toISOString();}
  }
  async pause(){this.controller?.abort();await this.running;return this.status();}
  resume(){
    if(!['paused','failed'].includes(this.task?.status))throw Error('没有可继续的日线任务');
    return this.start({scheduledReview:this.task.scheduledReview},this.task.progress.totalInstruments);
  }
  async close(){await this.pause();this.releases.close();}
}
