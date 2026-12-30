import {backup,DatabaseSync} from 'node:sqlite';
import {randomUUID} from 'node:crypto';
import {mkdirSync,realpathSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {UnifiedDaily} from './cn-unified-store.mjs';
import {updateTushareDaily} from './cn-unified-tushare.mjs';
import {updatePublishedDaily} from './cn-unified-sync.mjs';
import {completeTdxCatalog} from './cn-unified-catalog.mjs';
import {reconcileTdxTotals} from './cn-unified-reconcile.mjs';
import {UnifiedPreview} from './cn-unified-view.mjs';

// Offline initialization / migration releases only. Never copy the whole daily
// file for a routine update. Readers pin a WAL snapshot; a daily transaction
// updates only the active generation and never touches a legacy source.
const catalog='cn-releases.sqlite';
function releaseFile(root,id){
  if(!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))throw Error('Invalid release id');
  return join(root,`daily-${id}.sqlite`);
}
function state(db){
  return {...db.prepare('SELECT generation,active,previous FROM publication WHERE singleton=1').get()};
}
function advance(db,expected,id){
  db.exec('BEGIN IMMEDIATE');
  try {
    const changed=db.prepare(`UPDATE publication SET previous=active,active=?,generation=generation+1
      WHERE singleton=1 AND generation=?`).run(id,expected).changes;
    if(!changed)throw Error('Release changed concurrently');
    const result=state(db);
    db.exec('COMMIT');
    return result;
  } catch(error){if(db.isTransaction)db.exec('ROLLBACK');throw error;}
}
function checkRelease(file){
  const view=new UnifiedPreview(file);
  try {
    const {db,schemaVersion,getMeta}=view.store;
    const cursor=JSON.parse(getMeta.get('cursor')?.v??'null');
    const coverage=JSON.parse(getMeta.get('zipCoverage')?.v??'null');
    if(coverage && (coverage.needsCatchup || coverage.latest<coverage.endTimestamp) && !(cursor?.through>=coverage.endTimestamp)){
      throw Error('ZIP requires verified catch-up before publication');
    }
    const version=Number(getMeta.get('version')?.v??0);
    const checked=cursor?.version ?? Number(getMeta.get('verifiedVersion')?.v??0);
    if(version!==checked || (cursor && !Number.isInteger(cursor.version)))throw Error('Unverified changes after validation');
    if(schemaVersion!==2 || db.prepare('PRAGMA quick_check').get().quick_check!=='ok' ||
        db.prepare('PRAGMA foreign_key_check').get())throw Error('Invalid release');
    const mismatch=db.prepare(`SELECT s.sid FROM security s LEFT JOIN
      (SELECT sid,COUNT(*) n,MIN(day) lo,MAX(day) hi FROM daily GROUP BY sid) d USING(sid)
      WHERE s.bars<>coalesce(d.n,0) OR s.first_day IS NOT d.lo OR s.last_day IS NOT d.hi LIMIT 1`).get();
    if(mismatch)throw Error('Inconsistent release coverage');
  } finally {view.close();}
}
export function openRelease(root){
  const db=new DatabaseSync(join(root,catalog),{readOnly:true});
  try {
    const {generation,active}=state(db);
    if(!active)throw Error('No published daily dataset');
    const view=new UnifiedPreview(releaseFile(root,active));
    view.manifest.datasetVersion=`release:${generation}:${active}:${view.manifest.datasetVersion}`;
    return view;
  } finally {db.close();}
}
// Observe commits from a separate autocommit connection. The preview's own
// pinned transaction cannot observe data_version changes until it ends.
export class DailyReader {
  constructor(root){
    this.root=root;
    this.catalog=new DatabaseSync(join(root,catalog),{readOnly:true});
    try{this.refresh();}catch(error){this.close();throw error;}
  }
  refresh(){
    const {generation,active}=state(this.catalog);
    if(!active)throw Error('No published daily dataset');
    if(this.generation===generation && this.version===this.watch.prepare('PRAGMA data_version').get().data_version)return this.view;
    const watch=new DatabaseSync(releaseFile(this.root,active),{readOnly:true});
    let view;
    try{
      const version=watch.prepare('PRAGMA data_version').get().data_version;
      view=openRelease(this.root);
      if(state(this.catalog).generation!==generation)throw Error('Release changed concurrently');
      this.watch?.close();this.view?.close();
      this.watch=watch;this.view=view;this.generation=generation;this.version=version;
      return view;
    }catch(error){watch.close();view?.close();throw error;}
  }
  close(){this.watch?.close();this.view?.close();this.catalog.close();}
}

export class DailyReleases {
  constructor(directory){
    mkdirSync(directory,{recursive:true});
    this.root=realpathSync(directory);
    this.db=new DatabaseSync(join(this.root,catalog));
    this.db.exec(`PRAGMA busy_timeout=3000; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS publication(singleton INTEGER PRIMARY KEY CHECK(singleton=1),
        generation INTEGER NOT NULL,active TEXT,previous TEXT) STRICT;
      INSERT OR IGNORE INTO publication VALUES(1,0,NULL,NULL);`);
  }
  close(){this.db.close();}
  current(){return state(this.db);}
  selectIncremental(provider){
    if(!['tdx-realtime','tushare'].includes(provider))throw Error('Unsupported daily provider');
    return this.withPublished((store,guard)=>store.transaction(()=>{
      guard();
      store.setMeta.run('incrementalSource',provider);
    }));
  }
  refreshCatalog(options={}){return this.withPublished((store,guard)=>completeTdxCatalog(store,{...options,guard}));}
  async withPublished(work){
    const {active,generation}=this.current();
    if(!active)throw Error('No published daily dataset');
    const store=new UnifiedDaily(releaseFile(this.root,active));
    // Use a separate catalog handle for the brief final pointer fence. No
    // global lock is held over a provider request or during batch staging.
    const fence=new DatabaseSync(join(this.root,catalog));
    try{
      if(store.db.prepare('PRAGMA journal_mode').get().journal_mode!=='wal')throw Error('Expected WAL daily database');
      const guard=()=>{
        fence.exec('BEGIN IMMEDIATE');
        const current=state(fence);
        if(current.active!==active||current.generation!==generation)throw Error('Release changed concurrently');
      };
      return await work(store,guard,()=>fence.exec('ROLLBACK'));
    }finally{
      if(fence.isTransaction)fence.exec('ROLLBACK');
      fence.close();store.close();
    }
  }
  updateDaily(options={}){
    return this.withPublished(async(store,guard,unlock)=>{
      if(options.requireSelection && (store.getMeta.get('incrementalSource')?.v??'tdx-realtime')!==options.provider)
        throw Error('行情来源已变化，请刷新后重试');
      if(options.provider==='tushare')return await updateTushareDaily(store,{...options,guard});
      if(options.provider && options.provider!=='tdx-realtime')throw Error('Unsupported daily provider');
      const result=await updatePublishedDaily(store,{...options,guard});
      // The daily commit stands even if the later official archive is unavailable.
      // Release the first fence before any network I/O; reacquire it for corrections.
      if(options.scheduledReview && result.held && !options.signal?.aborted){
        unlock();
        try{
          const review=await reconcileTdxTotals(store,{signal:options.signal,open:options.openArchive,
            guard,expectedVersion:result.version});
          result.reconciliation=review;
          if(review.resolved){
            result.changed+=review.corrected;
            result.held=review.held;result.publication=review.publication;
            result.pendingConflicts=review.pendingConflicts;result.version=review.version;
          }
        }catch{result.reconciliation={deferred:true};}
      }
      return result;
    });
  }
  async publish(staging,{signal,expected=this.current().generation,allowRestricted=false,beforePublish}={}){
    signal?.throwIfAborted();
    if(this.current().generation!==expected)throw Error('Release changed concurrently');
    const id=randomUUID(),file=releaseFile(this.root,id);
    const source=new UnifiedPreview(staging,{allowRestricted});
    try {
      try {
        if(source.store.schemaVersion!==2)throw Error('Rebuild legacy experimental schema before publication');
        // Online backup includes committed WAL frames. Never copy the main file alone.
        await backup(source.store.db,file,{rate:512,progress:()=>signal?.throwIfAborted()});
      } finally {source.close();}
      signal?.throwIfAborted();
      if(allowRestricted===true && source.quality?.status==='restricted') {
        const candidate=new DatabaseSync(file);
        try {candidate.exec(`INSERT OR REPLACE INTO meta VALUES('restrictedRelease','1')`);}
        finally {candidate.close();}
      }
      checkRelease(file);
      beforePublish?.();
      signal?.throwIfAborted();
      return advance(this.db,expected,id);
    } catch(error) {
      // Only remove our unpublished candidate. On an uncertain commit or a
      // catalog failure prefer an orphan over deleting a published snapshot.
      const current=this.current();
      if(current.active!==id && current.previous!==id && current.generation<=expected+1){
        for(const suffix of ['-shm','-wal','-journal',''])rmSync(file+suffix,{force:true});
      }
      throw error;
    }
  }
  rollback(expected){
    const current=this.current();
    if(current.generation!==expected)throw Error('Release changed concurrently');
    if(!current.previous)throw Error('No prior release');
    checkRelease(releaseFile(this.root,current.previous));
    return advance(this.db,expected,current.previous);
  }
}
