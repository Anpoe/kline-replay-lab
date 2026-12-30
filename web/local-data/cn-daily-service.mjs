import {lstat,mkdir,readdir,rename,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {DailyReader,DailyReleases} from './cn-unified-release.mjs';
import {UnifiedInitTask} from './cn-unified-init-task.mjs';
import {CorporateActionsStore} from './corporate-actions-store.mjs';
import {UnifiedMaintenance} from './cn-unified-maintenance.mjs';

const conflict=message=>Object.assign(new Error(message),{status:409});
async function stat(file){
  try{return await lstat(file);}catch(error){if(error.code!=='ENOENT')throw error;return null;}
}
// This directory is reserved exclusively for a user-requested quick setup.
// Never infer consent to migrate from the presence of a legacy manifest.
export class CnDailyService {
  constructor(root,stores){
    this.path=join(root,'cn-daily');this.stores=stores;this.legacy=stores.tdx;
  }
  async checkEmpty(){
    if(this.stores.baostock.db?.prepare('SELECT 1 FROM instruments LIMIT 1').get() ||
        this.legacy.getTask() || this.stores.baostock.getTask() || this.legacy.running || this.stores.baostock.running ||
        await stat(this.legacy.manifestFile) || await stat(this.stores.baostock.manifestFile) ||
        await stat(this.legacy.taskFile) || await stat(this.stores.baostock.taskFile) ||
        await stat(join(this.legacy.root,'tdx','day')) || await stat(this.legacy.overlayDbFile)){
      throw conflict('检测到已有 A 股数据或任务，不会自动更换行情库。');
    }
  }
  async restore(){
    const dir=await stat(this.path);
    if(!dir)return;
    if(!dir.isDirectory() || dir.isSymbolicLink())throw conflict('统一行情目录无效');
    await this.checkEmpty();
    const files=await readdir(this.path);
    if(!files.includes('cn-releases.sqlite') || !files.includes('unified-init-task.json'))throw conflict('行情任务或版本目录缺失，请检查数据目录');
    for(const name of files)if((await lstat(join(this.path,name))).isSymbolicLink())throw conflict('行情库包含外部链接');
    await this.open();this.refresh();
  }
  async open(){
    this.releases=new DailyReleases(this.path);
    // The sidecar belongs to the dataset, not to a replaceable WAL read view.
    this.actions=await new CorporateActionsStore({root:this.path}).init();
    this.maintenance=new UnifiedMaintenance(this.releases,{afterPublish:()=>this.syncActions()});
    this.initialization=await new UnifiedInitTask(this.releases).load();
  }
  async start(plan){
    await this.checkEmpty();
    const pending=join(this.legacy.root,`cn-init-${randomUUID()}`);
    await mkdir(pending);
    try{
      const releases=new DailyReleases(pending);
      try{await new UnifiedInitTask(releases).prepare(plan);}finally{releases.close();}
      if(await stat(this.path))throw conflict('已有行情任务，请刷新');
      await rename(pending,this.path);
    }catch(error){await rm(pending,{recursive:true,force:true});throw error;}
    await this.open();return this.initialization.resume();
  }
  refresh(){
    if(!this.releases?.current().active)return;
    this.reader??=new DailyReader(this.path);
    const view=this.stores.tdx=this.reader.refresh();
    view.corporateActions=this.actions;
    view.manifest.includeCorporateActions=this.actions.state.enabled;
  }
  async syncActions(manual=false){
    const actions=this.actions;
    if(!this.reader)throw conflict('请先完成日线初始化');
    if(!manual){
      const state=actions.state;
      if(!state.enabled || state.task?.status!=='completed' ||
        (state.lastCompletedAt && Date.now()-Date.parse(state.lastCompletedAt)<86400000))return;
    }
    return actions.start(this.reader.view.manifest.instruments);
  }
  async selectIncremental(provider,{automatic,token}={}){
    if(automatic || !this.reader || this.maintenance.running || this.catalogRunning || this.maintenance.task?.status==='paused')
      throw conflict('请在当前任务结束后手动切换来源');
    if(provider==='tushare' && !String(token??'').trim())throw conflict('请先在设置中配置 Tushare');
    await this.releases.selectIncremental(provider);
    this.maintenance.task=null;
    return {status:'completed',source:provider,message:provider==='tushare'?'已切换至 Tushare 分类增量，尚未验证权限。':'已切换至通达信在线增量。'};
  }
  refreshCatalog(){
    if(this.catalogRunning)return this.catalogTask;
    if(!this.reader || this.maintenance.running)throw conflict('请等待行情任务完成后再更新目录');
    if(this.reader.view.manifest.incrementalSource==='tushare')throw conflict('请切回通达信后再核对新上市品种');
    const task=this.catalogTask={id:randomUUID(),status:'running',message:'核对交易所目录与新增品种',processed:0,total:0,resolved:0};
    const controller=this.catalogController=new AbortController();
    this.catalogRunning=this.releases.refreshCatalog({signal:controller.signal,progress:p=>{
      task.processed=p.next;task.total=p.total;task.message=`核对新增品种 ${p.next} / ${p.total}`;
    }}).then(report=>{
      task.status='completed';task.resolved=report.renamed;
      task.candidates=report.deferred.map(id=>({id,name:'待核'}));
      task.message=`更新 ${report.renamed} 个名称，新增 ${report.admitted.length} 个品种。`+(report.failed.length?' 部分来源不可用。':'');
    }).catch(()=>{task.status='failed';task.error='目录更新未完成，未替换原行情。';}).finally(()=>{this.catalogRunning=null;});
    return task;
  }
  async clear(){
    if(this.actions.running || this.catalogRunning || this.initialization.running || this.maintenance.running)throw conflict('请先暂停行情任务');
    await this.checkEmpty();
    const dir=await lstat(this.path);
    if(dir.isSymbolicLink() || !dir.isDirectory())throw conflict('行情目录无效');
    const retired=join(this.legacy.root,`cn-cleared-${randomUUID()}`);
    await this.close();
    try{await rename(this.path,retired);}catch(error){await this.restore();throw error;}
    await rm(retired,{recursive:true,force:true});
    return {market:'CN',cleared:true};
  }
  async close(){
    this.catalogController?.abort();await this.catalogRunning;this.catalogTask=null;
    await this.initialization?.pause();await this.maintenance?.close();this.reader?.close();this.actions?.close();this.actions=null;
    this.stores.tdx=this.legacy;this.initialization=this.reader=this.maintenance=this.releases=null;
  }
}
