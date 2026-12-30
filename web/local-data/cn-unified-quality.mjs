const DAY=86400000;

// Only publish a restricted view of a complete, audited batch. The raw
// staging evidence remains intact; a previously disputed session must not
// silently reappear when the next session becomes current.
export function releaseQuality(store,cursor){
  if(cursor?.complete!==true || !['accepted','review'].includes(cursor.quality) || cursor.auditVersion!==1 ||
     !Number.isSafeInteger(cursor.through) || cursor.through%DAY || cursor.through<Date.UTC(1990,0,1) ||
     cursor.version!==Number(store.getMeta.get('version')?.v??0) ||
     store.getMeta.get(`dailyAudit:${cursor.through}`)?.v!==store.getMeta.get('cursor')?.v){
    throw Error('Incomplete or stale daily audit');
  }
  const groups=Object.entries(cursor.groups??{});
  if(!groups.length || !groups.some(([,g])=>g.received>0) || groups.some(([,g])=>
      !Number.isSafeInteger(g.received)||!Number.isSafeInteger(g.expected)||g.expected<0 ||
      g.received>g.expected || g.received<g.expected*0.8))throw Error('Insufficient group coverage');
  const holds=new Map();
  function hold(id,from,reason){
    if(!Number.isSafeInteger(from)||from%DAY||from>cursor.through||from<Date.UTC(1990,0,1))throw Error('Invalid hold date');
    const item=store.select.get(id);
    if(!item)throw Error('Unknown held instrument');
    const old=holds.get(id);
    const reasons=old?.reasons??[];
    if(!reasons.includes(reason))reasons.push(reason);
    holds.set(id,{from:Math.min(old?.from??from,from),reasons,group:`${item.asset}:${id.slice(-2)}`});
  }
  for(const r of store.db.prepare(`SELECT code,day,rule FROM review JOIN security USING(sid) ORDER BY day,code`).iterate()){
    hold(r.code,r.day*DAY,r.rule);
  }
  for(const key of ['zipAudit','migrationAudit']){
    const base=JSON.parse(store.getMeta.get(key)?.v??'null');
    for(const {id,reason} of base?.quantityIssues??[])hold(id,base.through,reason);
  }
  for(const {v} of store.db.prepare(`SELECT v FROM meta WHERE k GLOB 'dailyAudit:*'`).iterate()){
    const audit=JSON.parse(v);
    for(const {id,reason} of audit.quantityIssues)hold(id,audit.through,reason);
    for(const id of audit.unverified)hold(id,audit.through,'unverified');
  }
  if(cursor.quality==='review'&&!holds.size)throw Error('Unexplained review state');
  const visible=new Map(store.db.prepare(`SELECT asset||':'||substr(code,-2) AS group_key,COUNT(*) AS n
    FROM security WHERE state='listed' AND last_day=? GROUP BY group_key`).all(cursor.through/DAY).map(r=>[r.group_key,r.n]));
  for(const [id,h] of holds){
    const item=store.select.get(id);
    if(item.last_day===cursor.through/DAY && item.state==='listed')visible.set(h.group,(visible.get(h.group)??0)-1);
  }
  if(groups.some(([name,g])=>(visible.get(name)??0)<g.expected*0.8))throw Error('Insufficient coverage after quarantine');
  return {through:cursor.through,status:holds.size?'restricted':'accepted',holds:Object.fromEntries(holds),
    noTrade:cursor.noTrade,visible:Object.fromEntries(visible)};
}
