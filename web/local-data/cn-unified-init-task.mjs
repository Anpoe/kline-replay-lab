import {randomUUID} from 'node:crypto';
import {Worker} from 'node:worker_threads';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {writeJsonAtomic} from './atomic-json.mjs';
import {cnQuickPlan} from '../app/features/market-data/cnQuickPlan.ts';

const phases={download:['downloading','下载官方历史包'],import:['extracting','导入日线'],verify:['verifying','逐根核对历史行情'],
  integrity:['verifying','检查数据库完整性与历史包校验值'],catchup:['downloading','补查已收盘日线'],catalog:['cataloging','核对交易所目录'],publish:['verifying','检查并发布完整数据集']};
function checkPlan(input){
  const plan=cnQuickPlan().request;
  if(input?.includeCorporateActions || Object.keys(plan).some(k=>JSON.stringify(plan[k])!==JSON.stringify(input?.[k])))throw Error('仅支持通达信快速初始化方案');
  return plan;
}
export class UnifiedInitTask {
  constructor(releases,spawn=options=>new Worker(new URL('./cn-unified-init-worker.mjs',import.meta.url),options)){
    this.releases=releases;this.spawn=spawn;this.file=join(releases.root,'unified-init-task.json');this.task=null;
  }
  async load(){
    try{this.task=JSON.parse(await readFile(this.file,'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;}
    if(!this.task)return this;
    this.task.plan=checkPlan(this.task.plan);
    this.task.storage='unified';
    if(this.releases.current().active){
      if(this.task.status==='completed')return this;
      this.finish({done:true});
    }else if(['queued','running'].includes(this.task.status)){
      this.task.status='paused';this.task.message='上次初始化中断，可继续检查已保存的数据。';
    }else if(this.task.status==='completed')throw Error('Missing published initialization');
    await this.save();return this;
  }
  status(){return structuredClone(this.task);}
  save(){this.task.updatedAt=new Date().toISOString();return writeJsonAtomic(this.file,this.status());}
  async prepare(input){
    const plan=checkPlan(input);
    if(this.running || this.task || this.releases.current().active)throw Error('已有初始化任务或已发布数据，不会覆盖');
    this.task={id:randomUUID(),storage:'unified',plan,status:'paused',stage:'waiting',progress:{downloadedBytes:0,totalBytes:0,processedFiles:0,totalFiles:0,indexedInstruments:0}};
    await this.save();
  }
  async start(input){
    await this.prepare(input);
    return this.resume();
  }
  async resume(){
    if(this.running || this.releases.current().active || !['paused','failed'].includes(this.task?.status))throw Error('没有可继续的初始化任务');
    return this.launch();
  }
  async launch(){
    Object.assign(this.task,{status:'queued',stage:'waiting',error:null,message:'准备初始化 A 股历史行情。'});
    this.stopping=false;
    const started=this.save();
    const queued=this.status();
    this.running=this.execute(started).finally(()=>{this.running=null;this.worker=null;});
    await started;
    return queued;
  }
  async execute(started){
    let outcome;
    try{
      await started;
      if(this.stopping)outcome={paused:true};
      else{
        const worker=this.worker=this.spawn({workerData:{root:this.releases.root,plan:this.task.plan}});
        this.task.status='running';
        await new Promise(resolve=>{
          worker.on('message',m=>{if(m.phase)this.progress(m);else outcome=m;});
          worker.once('error',e=>{outcome={error:e.message};});
          worker.once('exit',resolve);
        });
      }
      if(this.releases.current().active)this.finish({...outcome,done:true});
      else this.finish({...outcome,done:false});
      await this.save();
    }catch(e){
      if(this.task.status==='completed')this.task.message+=' 任务状态保存失败，请重新检查目录。';
      else this.finish({error:e.message});
    }
  }
  progress(m){
    const [stage,label]=phases[m.phase];
    const p=this.task.progress;
    if(m.phase==='download')Object.assign(p,{downloadedBytes:m.next,totalBytes:m.total});
    if(m.phase==='import'||m.phase==='verify'||m.phase==='integrity')Object.assign(p,{processedFiles:m.next,totalFiles:m.total,indexedInstruments:m.indexed});
    const persist=this.task.stage!==stage || Date.now()-(this.lastSave??0)>10000;
    this.task.stage=stage;this.task.updatedAt=new Date().toISOString();
    this.task.message=`${label}${m.total && m.phase!=='download'?` ${m.next} / ${m.total}`:m.processed?` ${m.processed}`:''}`;
    if(persist){
      this.lastSave=Date.now();
      // The SQLite cursor is authoritative. A failed progress snapshot must not
      // interrupt import or overwrite a later terminal state.
      this.save().catch(()=>{this.lastSave=0;});
    }
  }
  finish(m){
    const t=this.task;
    if(m.done){
      t.status=t.stage='completed';t.error=null;t.progress.processedFiles=t.progress.totalFiles;
      t.progress.indexedInstruments+=m.admitted??0;
      t.message='已发布 A 股不复权日线。'+(m.deferred?` ${m.deferred} 个目录候选待核。`:'')+(m.failedSources?' 部分名称来源暂不可用。':'')+
        (m.cleanupPending?' 部分临时文件未能清理。':'');
    }else if(m.paused){t.status='paused';t.message='已暂停，继续时将核对下载版本和导入进度。';}
    else {t.status='failed';t.error=m.error??'初始化进程意外退出';t.message='初始化未完成，未替换原数据。';}
  }
  async pause(){this.stopping=true;this.worker?.postMessage('pause');await this.running;return this.status();}
}
