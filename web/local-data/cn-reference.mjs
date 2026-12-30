import {normalizeCorporateActions} from './corporate-actions-store.mjs';
import {snapshotJoin} from '../app/lib/cnObservationRules.ts';

// Confirm only simple cash dividends. Complex distributions require a separate
// adjustment policy. Never edit the historical close or a shared cached quote.
export function cashReference(last, q, events) {
  if (snapshotJoin(last,q)!=='reference' || q.previousSession!==last.timestamp) return q;
  const today=events.filter(e=>e.instrumentId===q.instrumentId && e.timestamp===q.timestamp);
  const e=today[0];
  if (today.length!==1 || e.category!==1 || !(e.cashPer10>0) || e.bonusSharesPer10 || e.rightsSharesPer10 || e.shareRatio) return q;
  const cash=e.cashPer10/10;
  if (Math.abs(last.close-cash-q.previousClose)>0.005001) return q;
  return {...q, cashDividend:cash};
}

export class ReferenceVerifier {
  constructor(client) {this.client=client; this.cache=new Map()}
  async verify(last,q,signal) {
    if(signal?.aborted || snapshotJoin(last,q)!=='reference' || q.previousSession!==last.timestamp) return q;
    const key=`${q.instrumentId}:${q.timestamp}`;
    const cached=this.cache.get(key);
    if(cached?.until>Date.now())return cashReference(last,q,cached.events);
    try {
      const events=normalizeCorporateActions(q.instrumentId,await this.client.fetchEvents(q.instrumentId,{signal}));
      if(this.cache.size>=512)this.cache.clear();
      this.cache.set(key,{events,until:Date.now()+600000});
      return cashReference(last,q,events);
    } catch {return q}
  }
  close(){this.client.close();this.cache.clear()}
}
