import {releaseQuality} from './cn-unified-quality.mjs';
import {origin} from './cn-unified-store.mjs';
import {openDayArchive} from './tdx-package-range.mjs';
import {parseTdxDayBuffer} from './tdx-day.mjs';

const DAY=86400000;
import {corroboratesVolume} from './cn-daily-review.mjs';

// Only resolve outstanding online totals. No price adjudication, no backfill,
// and no publication pointer change. Read one pinned ZIP before taking the lock.
export async function reconcileTdxTotals(store,{signal,open=openDayArchive,limit=64,guard,expectedVersion}={}){
  if(!Number.isInteger(limit)||limit<1||limit>128)throw Error('Invalid reconciliation limit');
  const cursorText=store.getMeta.get('cursor')?.v;
  const cursor=JSON.parse(cursorText??'null');
  const checked=()=>cursor?.complete===true && cursor.auditVersion===1 && ['review','accepted'].includes(cursor.quality) &&
    cursor.version===Number(store.getMeta.get('version')?.v??0) && store.getMeta.get('cursor')?.v===cursorText &&
    store.getMeta.get(`dailyAudit:${cursor.through}`)?.v===cursorText;
  if(!checked() || (expectedVersion!==undefined && cursor.version!==expectedVersion))throw Error('Reconciliation requires completed audit');
  const revision=store.db.prepare('PRAGMA data_version').get().data_version;
  const pending=store.db.prepare(`SELECT r.sid,r.day,s.code,s.asset,r.proposed,r.evidence FROM review r
    JOIN security s USING(sid) JOIN daily d USING(sid,day)
    WHERE r.source=? AND r.rule='totals' AND d.source=? AND r.day<=?
    AND NOT EXISTS(SELECT 1 FROM review x WHERE x.sid=r.sid AND x.day=r.day AND x.source<>r.source)
    ORDER BY r.day DESC,r.sid LIMIT ?`);
  const read=()=>pending.all(origin.online,origin.online,cursor.through/DAY,limit);
  const rows=read(),result={checked:rows.length,resolved:0,corrected:0,remaining:[]};
  if(!rows.length)return result;
  signal?.throwIfAborted();
  const archive=await open({signal});
  const series=new Map();
  for(const {code} of rows){
    signal?.throwIfAborted();
    if(series.has(code))continue;
    const data=await archive.read(code);
    const bars=data?parseTdxDayBuffer(data,{instrumentId:code,startTimestamp:rows.at(-1).day*DAY,endTimestamp:cursor.through}):[];
    series.set(code,new Map(bars.map(b=>[b.timestamp,b])));
  }
  signal?.throwIfAborted();
  return store.transaction(()=>{
    if(!checked() || store.db.prepare('PRAGMA data_version').get().data_version!==revision ||
        JSON.stringify(read())!==JSON.stringify(rows))throw Error('Audit changed during reconciliation');
    for(const r of rows){
      const timestamp=r.day*DAY,official=series.get(r.code).get(timestamp);
      const [prior]=store.history(r.code,{end:timestamp,count:1});
      if(!corroboratesVolume(prior,official,r.asset)){
        result.remaining.push({id:r.code,timestamp});continue;
      }
      const old=store.one.get(r.sid,r.day);
      store.write(r.sid,official,origin.package,true);
      store.db.prepare('INSERT INTO revision(sid,day,old_bar,new_bar,evidence,created) VALUES(?,?,?,?,?,?)').run(
        r.sid,r.day,JSON.stringify(old),JSON.stringify(store.one.get(r.sid,r.day)),
        JSON.stringify({kind:'tdx-official-totals',etag:archive.etag,proposed:r.proposed,evidence:r.evidence}),new Date().toISOString());
      store.db.prepare('DELETE FROM review WHERE sid=? AND day=? AND source=?').run(r.sid,r.day,origin.online);
      result.resolved++;
      if(prior.volume!==official.volume)result.corrected++;
    }
    if(result.resolved){
      store.bump();cursor.version++;
      cursor.pendingConflicts=store.db.prepare('SELECT count(*) n FROM review WHERE day=?').get(cursor.through/DAY).n;
      cursor.retry=Boolean(cursor.pendingConflicts||cursor.quantityIssues.length||cursor.unverified.length);
      cursor.quality=cursor.retry?'review':'accepted';
      const value=JSON.stringify(cursor);
      store.setMeta.run('cursor',value);store.setMeta.run(`dailyAudit:${cursor.through}`,value);
      if(guard){
        const quality=releaseQuality(store,cursor);
        store.setMeta.run('restrictedRelease',quality.status==='restricted'?'1':'0');
        Object.assign(result,{publication:quality.status,held:Object.keys(quality.holds).length,
          pendingConflicts:cursor.pendingConflicts,version:cursor.version});
        guard();signal?.throwIfAborted();
      }
    }
    return result;
  });
}
