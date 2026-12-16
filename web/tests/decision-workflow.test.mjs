import test from 'node:test';
import assert from 'node:assert/strict';
import * as workflow from '../app/lib/decisionWorkflow.ts';
import { mt4PeriodEnd } from '../app/lib/mt4History.mjs';
import { validateDecisionPlan, decisionPlanStatus, commitDecisionRecord, updateDecisionRecord, removeDecisionRecord, normalizeDecisionTag, decisionProtectionMatches, ensureProtectiveDecisionRecord, createEmptyDecisionPlan, draftAfterDecisionSaved, decisionForEntry, decisionProtectionFromDrawings } from '../app/lib/decisionWorkflow.ts';
const value={marketState:'趋势',location:'回调位置',reasons:['顺势','关键位置'],stop:'10',target:'20',note:'等待确认'};
const record=(id='one')=>({id,barTimestamp:1000,referencePrice:15,decision:structuredClone(value),submittedAt:'2026-10-22T00:00:00Z'});

test('trade links retain older single links and restore independent manual links from saved events', () => {
  const positions = [{ id: 'trade', decisionSubmissionId: 'one' }, { id: 'legacy', decisionSubmissionId: 'two' }];
  const plans = [record('one'), record('two')];
  const change = (type, decisionSubmissionIds) => ({ type, payload: { positionId: 'trade', decisionSubmissionIds } });
  const linked = change('decision_trade_linked', ['one', 'two']);
  const unlinked = change('decision_trade_unlinked', ['two']);
  const cleared = change('decision_trade_unlinked', []);
  const read = (events, records = plans) => workflow.decisionTradeLinksByPosition(positions, JSON.parse(JSON.stringify(events)), records);
  assert.deepEqual(read([]).get('trade'), ['one']);
  assert.deepEqual(read([linked]).get('trade'), ['one', 'two']);
  assert.deepEqual(read([linked, unlinked]).get('trade'), ['two']);
  assert.deepEqual(read([linked, unlinked]).get('legacy'), ['two']);
  assert.deepEqual(read([linked, unlinked, cleared]).get('trade'), []);
  assert.deepEqual(read([linked], [plans[1]]).get('trade'), ['two']);
  assert.deepEqual(read([linked, { type: 'decision_trade_unlinked', payload: { positionId: 'trade' } }]).get('trade'), ['one', 'two']);
});

test('saved plan markers map lower-period plans onto the current chart and selected levels are read only', () => {
  const plan={...record(),barTimestamp:1500};
  const bars=[{timestamp:1000,high:18},{timestamp:2000,high:19}];
  const view=workflow.decisionChartView([plan],bars,{selectedId:plan.id,periodMs:1000});
  assert.equal(view.markers[0].timestamp,1000);
  assert.equal(view.markers[0].price,18);
  assert.deepEqual(view.protectionLines.map(line=>[line.kind,line.price,line.movable,line.source]),[['stop-loss',10,false,'plan'],['take-profit',20,false,'plan']]);
  assert.equal(plan.barTimestamp,1500);
  assert.equal(plan.decision.stop,'10');
});

test('chart marker visibility hides saved plans and their selected levels without changing records', () => {
  const saved=record(), before=structuredClone(saved),bars=[{timestamp:1000,high:18}];
  assert.deepEqual(workflow.decisionChartView([saved],bars,{selectedId:saved.id,visible:false}),{markers:[],protectionLines:[]});
  assert.deepEqual(saved,before);
  assert.equal(workflow.decisionChartView([saved],bars,{selectedId:saved.id}).protectionLines.length,2);
});

test('saved plan display rejects invalid levels, future training plans and markers outside loaded candles', () => {
  const bars=[{timestamp:1000,high:18},{timestamp:2000,high:19}];
  const future={...record('future'),barTimestamp:2500};
  assert.equal(workflow.decisionChartView([future],bars,{selectedId:future.id,currentTimestamp:2000,periodMs:1000}).protectionLines.length,0);
  const partial={...record(),decision:{...value,stop:'NaN',target:'20'}};
  assert.deepEqual(workflow.decisionChartView([partial],bars,{selectedId:partial.id}).protectionLines.map(line=>line.kind),['take-profit']);
  const old={...record(),barTimestamp:500};
  assert.equal(workflow.decisionChartView([old],bars,{selectedId:old.id}).markers.length,0);
});

test('plan markers respect missing candle intervals and calendar-month ends', () => {
  const missing={...record(),barTimestamp:2500};
  assert.equal(workflow.decisionChartView([missing],[{timestamp:1000,high:18},{timestamp:4000,high:19}],{periodEnd:t=>t+1000}).markers.length,0);
  const start=Date.parse('2026-10-01T00:00:00Z'), late=Date.parse('2026-10-31T12:00:00Z');
  const plan={...record(),barTimestamp:late};
  assert.equal(workflow.decisionChartView([plan],[{timestamp:start,high:18}],{periodEnd:t=>mt4PeriodEnd(t,43200)}).markers[0].timestamp,start);
  assert.equal(workflow.decisionChartView([{...plan,barTimestamp:Date.parse('2026-11-01T00:00:00Z')}],[{timestamp:start,high:18}],{periodEnd:t=>mt4PeriodEnd(t,43200)}).markers.length,0);
});
test('shared plan status never calls an incomplete plan formed merely for two reasons',()=>{assert.equal(decisionPlanStatus({...value,stop:'',target:''}),'待补止损 / 目标');assert.equal(decisionPlanStatus(value),'计划已填写');assert.equal(decisionPlanStatus({...value,reasons:['顺势','顺势']}),'再找一个独立理由');});
test('shared validation allows partial plans but rejects empty or invalid prices without changing the draft',()=>{assert.throws(()=>validateDecisionPlan({...value,stop:'-1'}),/止损/);assert.throws(()=>validateDecisionPlan({...value,target:'NaN'}),/目标/);assert.throws(()=>validateDecisionPlan({marketState:'',location:'',reasons:[],stop:'',target:'',note:'  '}),/为空/);assert.deepEqual(validateDecisionPlan({...value,stop:'',target:''}),{...value,stop:'',target:''});});
test('shared commit freezes plan contents and replaces the automatic card on the same candle',()=>{const draft=record();const old={...record('auto'),autoGenerated:true};const result=commitDecisionRecord([old],draft);assert.equal(result.saved.id,'auto');assert.equal(result.records.length,1);draft.decision.reasons.push('后来');assert.deepEqual(result.saved.decision.reasons,value.reasons);});
test('shared edit preserves original candle binding and save time, then deletion removes only its target',()=>{const original=record();const next=updateDecisionRecord([original,record('other')],'one',{...value,note:'修改'});assert.equal(next[0].barTimestamp,1000);assert.equal(next[0].submittedAt,original.submittedAt);assert.equal(next[0].referencePrice,15);assert.equal(next[0].decision.note,'修改');assert.equal(original.decision.note,value.note);assert.deepEqual(removeDecisionRecord(next,'one').map(r=>r.id),['other']);assert.throws(()=>updateDecisionRecord(next,'missing',value),/不存在/);});
test('shared tag normalization treats spacing and limits identically',()=>{assert.equal(normalizeDecisionTag('  独立   理由  '),'独立 理由');assert.equal(normalizeDecisionTag('x'.repeat(30)).length,20);assert.throws(()=>normalizeDecisionTag('  '),/不能为空/);});

test('protection matching ignores display precision but distinguishes missing levels',()=>{assert.equal(decisionProtectionMatches({stop:'1999.00',target:'2004.00'},'1999','2004'),true);assert.equal(decisionProtectionMatches({stop:'',target:'2004'},'0','2004'),false);assert.equal(decisionProtectionMatches({stop:'1999',target:'2004'},'1998','2004'),false);});

test('protective plans reuse matching manual decisions and update only one automatic decision per candle',()=>{const old=record();const matching=ensureProtectiveDecisionRecord([old],{...record('auto'),autoGenerated:true});assert.equal(matching.changed,false);assert.equal(matching.saved.id,'one');const changed={...record('auto'),decision:{...value,stop:'9'},autoGenerated:true};const created=ensureProtectiveDecisionRecord([old],changed);assert.equal(created.records.length,2);const updated=ensureProtectiveDecisionRecord(created.records,{...changed,id:'new',decision:{...value,stop:'8'}});assert.equal(updated.records.length,2);assert.equal(updated.saved.id,'auto');assert.equal(old.decision.stop,'10');});

test('successful saving clears every submitted field while preserving text typed after submission',()=>{const blank=createEmptyDecisionPlan();assert.deepEqual(draftAfterDecisionSaved(value,structuredClone(value)),blank);const newer={...value,note:'下一份计划'};assert.equal(draftAfterDecisionSaved(newer,value),newer);assert.deepEqual(draftAfterDecisionSaved(value,value),blank);const cleared=draftAfterDecisionSaved(value,value);cleared.reasons.push('新理由');assert.deepEqual(value.reasons,['顺势','关键位置']);});
test('entry can use the saved plan after clearing, while a new draft and historical backfills stay distinct',()=>{const blank=createEmptyDecisionPlan();const saved=record();assert.deepEqual(decisionForEntry(blank,[saved],1000),value);assert.equal(decisionForEntry({...blank,note:'新计划'},[saved],1000).note,'新计划');assert.deepEqual(decisionForEntry(blank,[{...saved,backfilled:true}],1000),blank);assert.deepEqual(decisionForEntry(blank,[saved],999),blank);});

test('unrelated drawings never resurrect a cleared draft; changing, deleting and undoing position levels still synchronize',()=>{
  const position={name:'trainingPosition',points:[{value:15},{value:20},{value:10}]};
  const note={name:'trainingTextNote',points:[{value:16}]};
  assert.deepEqual(decisionProtectionFromDrawings([], [position]),{stop:10,target:20});
  assert.equal(decisionProtectionFromDrawings([position],[structuredClone(position),note]),null);
  const moved={...position,points:[{value:15},{value:21},{value:9}]};
  assert.deepEqual(decisionProtectionFromDrawings([position,note],[moved,note]),{stop:9,target:21});
  assert.deepEqual(decisionProtectionFromDrawings([position],[note]),{stop:undefined,target:undefined});
  assert.deepEqual(decisionProtectionFromDrawings([note],[position,note]),{stop:10,target:20});
});

test('deleting a plan removes only its linked or uniquely matched positions', () => {
  const legacy = { name:'trainingPosition', points:[{}, {value:20}, {value:10}] };
  const linked = { ...legacy, points:[], extendData:{decisionSubmissionId:'one'} };
  const other = { ...legacy, extendData:{decisionSubmissionId:'two'} };
  const rect = { ...linked, name:'rectangle' };
  const items = [legacy,linked,other,rect];
  assert.deepEqual(workflow.withoutDecisionPositions(items,[record()],'one'), [other,rect]);
  assert.deepEqual(workflow.withoutDecisionPositions(items,[record(),record('two')],'one'), [legacy,other,rect]);
});
