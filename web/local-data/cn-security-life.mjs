import {classifyTdxInstrument} from './tdx-day.mjs';
const DAY=86400000;
function session(timestamp){
  if(!Number.isSafeInteger(timestamp)||timestamp%DAY||timestamp<Date.UTC(1990,0,1))throw Error('Invalid date');
  return timestamp/DAY;
}
function log(store,sid,d,kind,detail,evidence){
  if(!evidence?.trim()||!detail?.trim())throw Error('Missing evidence');
  if(store.db.prepare('SELECT 1 FROM life WHERE sid=? AND day>? LIMIT 1').get(sid,d))throw Error('Out-of-order event');
  store.db.prepare('INSERT INTO life(sid,day,kind,detail,evidence) VALUES(?,?,?,?,?)').run(sid,d,kind,detail,evidence);
  store.bump();
}
// Explicit official evidence only. Missing observations are not suspensions.
export function transition(store,id,kind,timestamp,detail,evidence){
  const d=session(timestamp);
  return store.transaction(()=>{
    const item=store.select.get(id);
    if(!item)throw Error('Unknown security');
    const allowed={pending:['candidate'],suspended:['listed'],listed:['suspended'],delisted:['listed','suspended']};
    if(kind==='rename')store.db.prepare('UPDATE security SET name=? WHERE sid=?').run(detail,item.sid);
    else if(kind==='successor'){
      const next=store.select.get(detail);
      if(!next||next.sid===item.sid||next.asset!==item.asset||item.state!=='delisted'||next.state==='delisted')throw Error('Invalid successor');
      if(store.db.prepare(`SELECT 1 FROM life WHERE sid=? AND kind='successor'`).get(item.sid))throw Error('Successor exists');
    }else{
      if(!Object.hasOwn(allowed,kind)||!allowed[kind].includes(item.state))throw Error('Invalid lifecycle transition');
      store.db.prepare('UPDATE security SET state=? WHERE sid=?').run(kind,item.sid);
    }
    log(store,item.sid,d,kind,detail,evidence);
  });
}
export function admit(store,id,bars,{through,evidence,complete=false}={}){
  const cutoff=session(through);
  return store.transaction(()=>{
    const item=store.select.get(id);
    if(item?.state!=='pending'||!['stock','fund'].includes(item.asset)||classifyTdxInstrument(id)!==item.asset||!complete||!bars.length||bars.at(-1).timestamp!==through)throw Error('Incomplete admission');
    let prev=-1;
    for(const b of bars){
      const d=session(b.timestamp);
      if(d<=prev||d>cutoff||b.quoteTimestamp!=null||b.closed===false||b.stale!=null||!(b.volume>0&&b.turnover>0))throw Error('Invalid admission bar');
      if(b.turnover<(b.low-0.001)*Math.max(0,b.volume-100)||b.turnover>(b.high+0.001)*(b.volume+100))throw Error('Inconsistent quantity');
      store.write(item.sid,b,2);prev=d;
    }
    store.db.prepare(`UPDATE security SET first_day=?,last_day=?,bars=?,state='listed' WHERE sid=?`).run(session(bars[0].timestamp),cutoff,bars.length,item.sid);
    log(store,item.sid,cutoff,'listed',id,evidence);
  });
}
export function recordCash(store,id,{timestamp,reference,cashPerShare,evidence}){
  const d=session(timestamp),ref=Math.round(reference*1000),dividend=Math.round(cashPerShare*1000000);
  if(!evidence?.trim()||!(reference>0&&cashPerShare>0)||ref/1000!==reference||dividend/1000000!==cashPerShare)throw Error('Missing dividend evidence');
  store.transaction(()=>{
    const item=store.select.get(id),[previous,current]=store.history(id,{end:timestamp,count:2});
    if(item?.asset!=='stock'||current?.timestamp!==timestamp||Math.abs(previous.close-cashPerShare-reference)>0.005001)throw Error('Unverified reference');
    store.db.prepare('INSERT INTO cash VALUES(?,?,?,?,?)').run(item.sid,d,ref,dividend,evidence);
    store.bump();
  });
}
