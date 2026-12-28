import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import { pendingOrderIdsAtPrice } from '../app/lib/chartTrading.ts';
import { entryProtectionError, pendingPriceError, resolveOrderTakeProfit } from '../app/lib/orderPriceValidation.ts';
import { createEmptyDecisionPlan, hasDecisionPlanContent, validateDecisionPlan, updateDecisionRecord, commitDecisionRecord, draftAfterDecisionSaved } from '../app/lib/decisionWorkflow.ts';
import { decisionValue, mt4Draft } from '../app/features/mt4/mt4Analysis.ts';

function callbacks(path, names) {
  const parsed=ts.createSourceFile(path,readFileSync(new URL(path,import.meta.url),'utf8'),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const found=new Map();
  const visit=node=>{if(ts.isVariableDeclaration(node)&&names.includes(node.name.getText(parsed)))found.set(node.name.getText(parsed),node.initializer.getText(parsed));ts.forEachChild(node,visit);};
  visit(parsed);
  return ts.transpileModule(names.map(name=>`const ${name}=${found.get(name)};`).join('\n')+`\nreturn {${names.join(',')}};`,{compilerOptions:{target:ts.ScriptTarget.ES2022}}).outputText;
}
const code=callbacks('../app/components/KLineReplayChart.tsx',['rememberDrawingContext','rememberMarkerContext','triggerCandleContext','handleContextMouseDown','handleContextMenu']);
function fixture(overrides={}) {
  const decisions=[],menus=[],drawMenus=[],candle={dataIndex:7,timestamp:1000,referencePrice:2000};
  const context={useCallback:fn=>fn,enableCandleContextMenu:true,showPendingOrderLines:true,drawingActive:false,priceSelectionMode:null,trading:{scope:'chart-a',normalizePrice:price=>price,onOpen(){}},
    resolvePriceAt:(_x,y)=>y,resolveCandleAt:()=>candle,pricePrecision:2,pendingOrderIdsAtPrice,
    cancelLongPress(){},setTradingTarget:target=>{if(target)menus.push(target);else context.closed=true;},lastContextTriggerRef:{current:null},contextOperationRef:{current:null},
    chartRef:{current:null},annotationEditorRef:{current:null},onDrawingPreparationCancel:undefined,unfinishedDrawing:()=>null,keepDistantChartClicksIndependent(){},copyModifier:{current:false},drawingSelection:[],setDrawingSelection(){},setDrawingMenu:target=>drawMenus.push(target),onDrawingSelectRef:{current(){}},
    onCandleContextMenuRef:{current:(...args)=>decisions.push(args)},...overrides};
  const runtime=new Function('context',`with(context){${code}}`)(context);
  return {context,decisions,menus,drawMenus,candle,runtime,right(){runtime.handleContextMenu({clientX:120,clientY:1990,preventDefault(){},stopPropagation(){}});}};
}

test('right-click offers the original candle without opening the decision editor',()=>{
  const f=fixture();f.right();
  assert.equal(f.menus.length,1);assert.equal(f.menus[0].price,1990);
  assert.deepEqual(f.decisions,[]);
  assert.equal(f.menus[0].candle.referencePrice,2000,'decision reference remains the candle close');
});
test('pending order interaction replaces general trading and decision backfill',()=>{
  const f=fixture({trading:{scope:'chart-a',cancellation:{orders:[{id:'pending',price:1990}]}}});f.right();
  assert.deepEqual(f.menus[0].cancelIds,['pending']);assert.equal(f.decisions.length,0);
});
test('a hidden order line does not capture a chart right-click',()=>{
  const f=fixture({showPendingOrderLines:false,trading:{scope:'chart-a',cancellation:{orders:[{id:'pending',price:1990}]}}});
  f.right();
  assert.equal(f.menus[0].cancelIds,undefined);
  assert.equal(f.decisions.length,0);
});
test('native label hits take priority even when the text is far above the line price',()=>{
  const line={id:'pending',kind:'entry-trigger',price:2000,orderId:'order-one',label:'Buy Limit'};
  const f=fixture({contextOperationRef:{current:{kind:'marker',line}}});f.right();
  assert.equal(f.menus[0].marker,line);assert.equal(f.menus[0].price,2000);assert.equal(f.decisions.length,0);
});
test('reopening a trading menu on the same candle keeps its decision card closed',()=>{
  const f=fixture();f.right();f.right();assert.equal(f.menus.length,2);assert.equal(f.decisions.length,0);
});
test('blank chart space opens trading alone, and unavailable panes or drawing do not start backfill',()=>{
  const blank=fixture({resolveCandleAt:()=>null});blank.right();assert.equal(blank.menus.length,1);assert.deepEqual(blank.decisions,[]);
  for(const override of [{resolvePriceAt:()=>null},{drawingActive:true},{priceSelectionMode:'stop-loss'},{priceSelectionMode:'take-profit'},{priceSelectionMode:'entry-trigger'},{enableCandleContextMenu:false}]){const f=fixture(override);f.right();assert.deepEqual(f.menus,[]);assert.deepEqual(f.decisions,[]);}
});

test('native drawing deletion remains exclusive after cancellation has already ended drawing mode',()=>{
  const f=fixture({drawingActive:true});
  f.runtime.handleContextMouseDown({button:2});
  f.runtime.rememberDrawingContext();
  f.context.drawingActive=false; // Native mousedown already removed the drawing.
  f.right();
  assert.deepEqual(f.menus,[]);assert.deepEqual(f.decisions,[]);assert.equal(f.context.closed,true);
  assert.equal(f.context.contextOperationRef.current,null);
  f.runtime.handleContextMouseDown({button:2});f.right();
  assert.equal(f.menus.length,1);assert.equal(f.decisions.length,0,'the next background gesture works normally');
});

test('each right gesture resets ownership, while a held marker gesture does not expire',()=>{
  const f=fixture();
  const line={id:'sl',kind:'stop-loss',price:1980};
  f.runtime.handleContextMouseDown({button:2});f.runtime.rememberMarkerContext(line);
  const savedNow=Date.now;
  try {Date.now=()=>savedNow()+5000;f.right();} finally {Date.now=savedNow;}
  assert.equal(f.menus[0].marker,line);assert.equal(f.decisions.length,0);
  f.runtime.rememberDrawingContext();
  f.runtime.handleContextMouseDown({button:0});assert.equal(f.context.contextOperationRef.current.kind,'drawing');
  f.runtime.handleContextMouseDown({button:2});f.right();assert.equal(f.menus[1].marker,undefined);
});

test('object right-clicks never fall through to backfill in decision-only charts',()=>{
  const f=fixture({trading:undefined});f.runtime.rememberDrawingContext();f.right();
  f.runtime.rememberMarkerContext({id:'plan-stop',kind:'stop-loss',price:1980,source:'plan'});f.right();
  assert.deepEqual(f.decisions,[]);assert.deepEqual(f.menus,[]);
});

test('an active text editor owns the right click before blur, and cancels without opening any chart menu',()=>{
  for (const drawingActive of [false,true]) {
    let prevented=false, stopped=false;
    const completed=[];
    const f=fixture({drawingActive,annotationEditorRef:{current:{complete:value=>completed.push(value)}}});
    f.runtime.handleContextMouseDown({button:2,preventDefault(){prevented=true;},stopPropagation(){stopped=true;}});
    assert.equal(prevented,true);
    assert.equal(stopped,true);
    f.runtime.rememberMarkerContext({id:'old-marker',price:2000});
    f.right();
    assert.deepEqual(completed,[null]);
    assert.deepEqual(f.menus,[]);assert.deepEqual(f.drawMenus,[]);assert.deepEqual(f.decisions,[]);
  }
});

test('right-click on the chart dismisses a tool preparing its content, then normal chart right-click resumes',()=>{
  let dismissed=0;
  const f=fixture({onDrawingPreparationCancel:()=>{dismissed++;f.context.onDrawingPreparationCancel=undefined;}});
  f.runtime.handleContextMouseDown({button:2,preventDefault(){},stopPropagation(){}});
  f.right();
  assert.equal(dismissed,1);
  assert.deepEqual(f.drawMenus,[]);assert.deepEqual(f.menus,[]);assert.deepEqual(f.decisions,[]);
  f.runtime.handleContextMouseDown({button:2});f.right();
  assert.equal(f.menus.length,1);
  assert.equal(f.decisions.length,0);
});

test('restored drawings open the object menu without falling through to trading or deleting the object',()=>{
  const f=fixture();let created;
  const chart={createOverlay:value=>{created=value;return value.id;},getOverlays:()=>[]};
  const context={useCallback:fn=>fn,USER_DRAWING_GROUP:'user-drawings',primaryDrawingRef:{current:''},dataIndexOffsetRef:{current:0},usesFreeAnnotationPosition:()=>false,enableFreeAnnotationMovement(){},startUserDrawingDrag(){},finishUserDrawingDrag(){},moveDrawing(){},clickAnnotation(){},doubleClickDrawing(){},rememberDrawingContext:f.runtime.rememberDrawingContext};
  const drawingCode=callbacks('../app/components/KLineReplayChart.tsx',['createPersistedDrawing']);
  const {createPersistedDrawing}=new Function('context',`with(context){${drawingCode}}`)(context);
  createPersistedDrawing(chart,{id:'line',name:'segment',points:[],visible:true});
  let prevented=false;
  created.onRightClick({chart,overlay:{id:'line',currentStep:-1},preventDefault(){prevented=true;}});
  f.right();assert.deepEqual(f.menus,[]);assert.deepEqual(f.decisions,[]);
  assert.equal(prevented,true);
  assert.deepEqual(f.drawMenus,[{id:'line',x:120,y:1990}]);
});
test('decision-only charts also wait for explicit menu selection',()=>{
  const f=fixture({trading:undefined});f.right();f.right();assert.equal(f.menus.at(-1).candle,f.candle);assert.deepEqual(f.decisions,[]);
});

const queueCode=callbacks('../app/components/TrainingWorkbench.tsx',['checkOpeningOrder','queueOpenOrder']);

const evidenceCode = callbacks('../app/components/TrainingWorkbench.tsx', ['openReviewEvidence']);
test('locating earlier evidence in a locked replay moves the chart without rewinding training', () => {
  let cursor = 2, focus = null;
  const context = {
    reviewedSession: null, bars: [{ timestamp: 1000 }, { timestamp: 2000 }, { timestamp: 3000 }],
    cursor, sessionId: 'training', liveMode: false, rewindLocked: true,
    setPlaying() {}, setSelectedDecisionId() {}, setView() {}, setSaveState() {},
    setCursor: value => { cursor = value; },
    setReplayEvidenceFocus: update => { focus = update(focus); },
  };
  const { openReviewEvidence } = new Function('context', `with(context){${evidenceCode}}`)(context);
  openReviewEvidence(1000, '计划');
  openReviewEvidence(1000, '计划');
  assert.equal(cursor, 2);
  assert.deepEqual(focus, { timestamp: 1000, sessionId: 'training', cursor: 2, nonce: 2 });
  context.rewindLocked = false;
  openReviewEvidence(1000, '计划');
  assert.equal(cursor, 0);
});

const submitCode=callbacks('../app/components/TrainingWorkbench.tsx',['submitDecision']);
for (const mode of ['new','edit','backfill']) test(`saving a ${mode} decision clears its form instead of restoring an earlier draft`,()=>{
  const submitted={marketState:'趋势',location:'回调位置',reasons:['顺势'],stop:'90',target:'120',note:'本次计划'};
  const original={id:'saved',barTimestamp:1000,cursor:0,referencePrice:100,submittedAt:'2026-01-01',decision:{...submitted,note:'原记录'}};
  const context={editingDecisionId:mode==='edit'?'saved':'',decisionSubmissions:[original],decision:submitted,
    decisionTarget:mode==='new'?null:{dataIndex:0,timestamp:1000,referencePrice:100},bars:[{timestamp:1000,close:100},{timestamp:2000,close:105}],cursor:1,currentBar:{timestamp:2000,close:105},
    decisionDraftBeforeBackfill:{...submitted,note:'进入编辑前的旧草稿'},backfillAssociation:'none',backfillCandidates:[],trainingComplete:false,
    hasDecisionContent:hasDecisionPlanContent,validateDecisionPlan,updateDecisionRecord,commitDecisionRecord,draftAfterDecisionSaved,createUuid:()=> 'new-plan',
    setDecision:fn=>context.decision=fn(context.decision),setDecisionSubmissions:fn=>context.decisionSubmissions=fn(context.decisionSubmissions),
    setDecisionDraftBeforeBackfill:value=>context.decisionDraftBeforeBackfill=value,setDecisionTarget:value=>context.decisionTarget=value,
    selectedDecisionId:'saved',setEditingDecisionId:value=>context.editingDecisionId=value,setSelectedDecisionId:value=>context.selectedDecisionId=value,setBackfillAssociation(){},setSaveState(){},appendEvent(){},revealNext(){context.advanced=true;}};
  new Function('context',`with(context){${submitCode}}`)(context).submitDecision();
  assert.deepEqual(context.decision,createEmptyDecisionPlan());
  assert.equal(context.selectedDecisionId,'','successful save clears the linked-plan selection for the next draft');
  assert.equal(context.decisionSubmissions.find(item=>item.id===(mode==='edit'?'saved':'new-plan')).decision.note,'本次计划');
  assert.equal(Boolean(context.advanced),false);
  if(mode!=='new')assert.equal(context.decisionDraftBeforeBackfill,null);
});

const finishSaveCode=callbacks('../app/features/mt4/components/Mt4ChartWorkbench.tsx',['finishDecisionSave']);
test('MT4 clears only after the saved record is acknowledged, retaining failures and newer edits',()=>{
  const draft={marketState:'趋势',location:'回调位置',reasons:['顺势'],stopLoss:'90',takeProfit:'120',note:'已提交'};
  const record={id:'one',draft};
  const make=()=>{
    const editor={decisionId:'one',originalDraft:{...draft,note:'旧草稿'}};
    const context={useCallback:fn=>fn,current:{current:{draft,editor}},pendingDecisionSave:{current:{id:'one',record:JSON.stringify(record),draft,editor:JSON.stringify(editor)}},
      selectedDecisionId:'one',setSelectedDecisionId:value=>context.selectedDecisionId=value,
      decisionValue,mt4Draft,draftAfterDecisionSaved,store:next=>{context.current.current=next;return true;},onPlanProtectionChange(){}};
    return {context,finish:new Function('context',`with(context){${finishSaveCode}}`)(context).finishDecisionSave};
  };
  const failed=make();failed.finish({decisions:[]});assert.equal(failed.context.current.current.draft,draft);
  const saved=make();saved.finish({decisions:[record]});assert.deepEqual(decisionValue(saved.context.current.current.draft),createEmptyDecisionPlan());assert.equal(saved.context.current.current.editor,undefined);
  assert.equal(saved.context.selectedDecisionId,'');assert.equal(failed.context.selectedDecisionId,'one');
  const newer=make();newer.context.current.current.draft={...draft,note:'保存期间输入的新内容'};newer.finish({decisions:[record]});assert.equal(newer.context.current.current.draft.note,'保存期间输入的新内容');
  assert.equal(newer.context.selectedDecisionId,'one');
});

const editCode=callbacks('../app/components/TrainingWorkbench.tsx',['editDecision','selectDecisionForEditing','cancelDecisionBackfill']);

const selectChartTradeCode=callbacks('../app/components/TrainingWorkbench.tsx',['selectChartTrade']);
const exitTradeInspectionCode=callbacks('../app/components/TrainingWorkbench.tsx',['exitTradeInspection']);
test('returning to training clears temporary inspection and focus without resetting the replay cursor',()=>{
  const context={editingDecisionId:'',selectedTradeId:'one',selectedDecisionId:'plan',focus:{timestamp:1000},
    setSelectedTradeId:value=>context.selectedTradeId=value,setSelectedDecisionId:value=>context.selectedDecisionId=value,
    setReplayEvidenceFocus:value=>context.focus=value,setCursor(){throw Error('return reset replay progress');}};
  new Function('context',`with(context){${exitTradeInspectionCode}}`)(context).exitTradeInspection();
  assert.equal(context.selectedTradeId,'');assert.equal(context.selectedDecisionId,'');assert.equal(context.focus,null);
});
test('trade selection only focuses the viewport; entry and exit time actions explicitly request rewind',()=>{
  const evidence=[];
  const context={positions:[{id:'one',entryTimestamp:1000,exitTimestamp:2000}],pendingOrders:[],editingDecisionId:'',sessionId:'session',cursor:9,
    setSelectedDecisionId:value=>context.selectedDecisionId=value,setSelectedTradeId:value=>context.selectedTradeId=value,setPlaying(){},
    setReplayEvidenceFocus:update=>context.focus=update(context.focus),openReviewEvidence:(...args)=>evidence.push(args),
    setCursor(){throw Error('trade selection changed replay cursor');}};
  const {selectChartTrade}=new Function('context',`with(context){${selectChartTradeCode}}`)(context);
  selectChartTrade('one');assert.equal(context.focus.timestamp,1000);assert.equal(context.focus.tradeId,'one');assert.equal(context.focus.cursor,9);assert.equal(context.selectedTradeId,'one');assert.deepEqual(evidence,[]);
  selectChartTrade('one','exit');assert.equal(context.focus.timestamp,2000);assert.deepEqual(evidence,[]);
  selectChartTrade('one','entry',true);selectChartTrade('one','exit',true);assert.deepEqual(evidence,[[1000,'开仓'],[2000,'平仓']]);
});
test('selecting a saved plan loads its prices and fields; switching then cancelling restores the original draft',()=>{
  const original={marketState:'趋势',location:'回调位置',stop:'70',target:'150',reasons:['当前理由'],note:'当前草稿'};
  const one={id:'one',barTimestamp:1000,cursor:99,decision:{...original,stop:'90',target:'120',note:'计划一'}};
  const two={id:'two',barTimestamp:2000,cursor:0,decision:{...original,stop:'80',target:'130',note:'计划二'}};
  const context={useCallback:fn=>fn,bars:[{timestamp:1000,close:100},{timestamp:2000,close:110}],cursor:1,
    decision:original,decisionSubmissions:[one,two],decisionDraftBeforeBackfill:null,
    setSelectedTradeId:value=>context.selectedTradeId=value,
    setDecision:value=>context.decision=typeof value==='function'?value(context.decision):value,
    setDecisionDraftBeforeBackfill:value=>context.decisionDraftBeforeBackfill=value,revealDecision:()=>context.collapsed=false,setEditingDecisionId:value=>context.editingId=value,setSelectedDecisionId:value=>context.selectedId=value,
    setDecisionTarget:value=>context.target=value,setProtectionPriceSelection(){},setDrawingRequest(){},setBackfillAssociation(){},setPlaying(){},setSaveState(){},
    requestAnimationFrame(){throw Error('marker selection must preserve viewport');}};
  const runtime=new Function('context',`with(context){${editCode}}`)(context);
  runtime.selectDecisionForEditing('one'); assert.equal(context.collapsed,false);
  assert.equal(context.selectedTradeId,'');
  assert.equal(context.editingId,'one');assert.equal(context.selectedId,'one');assert.equal(context.target.timestamp,1000);
  assert.deepEqual(context.decision,one.decision);assert.notEqual(context.decision.reasons,one.decision.reasons);
  runtime.selectDecisionForEditing('two');assert.deepEqual(context.decision,two.decision);assert.equal(context.target.timestamp,2000);
  runtime.cancelDecisionBackfill();assert.deepEqual(context.decision,original);assert.equal(context.editingId,'');
  assert.equal(context.decisionDraftBeforeBackfill,null);assert.equal(one.decision.note,'计划一');
});

const protectionCode=callbacks('../app/components/TrainingWorkbench.tsx',['applyDraftProtectionPrice']);
test('picking a historical plan protection edits its form without changing orders or generating a new plan',()=>{
  const context={decisionTarget:{timestamp:1000},decision:{stop:'90',target:'120'},protectionPriceText:value=>value.toFixed(2),
    setDecision:fn=>context.decision=fn(context.decision),setProtectionPriceSelection(){},setSaveState(){},
    setOrderStopLoss(){throw Error('changed new order');},setOrderTakeProfit(){throw Error('changed new order');},ensureProtectiveDecisionCard(){throw Error('created another plan');}};
  const {applyDraftProtectionPrice}=new Function('context',`with(context){${protectionCode}}`)(context);
  assert.equal(applyDraftProtectionPrice('stop-loss',88),true);assert.equal(context.decision.stop,'88.00');assert.equal(context.decision.target,'120');
});

const mt4SelectCode=callbacks('../app/features/mt4/components/Mt4ChartWorkbench.tsx',['selectDecisionForEditing']);
test('MT4 marker selection edits the original local plan or opens its saved source, while frozen evidence stays read-only',()=>{
  const record={id:'local',candleTimestamp:1000,referencePrice:100,draft:{stopLoss:'90',takeProfit:'120'}};
  const source={scope:'trade:42',timeframe:5,decisionId:'archive'};
  const edits=[],sources=[],selected=[];
  const context={planViews:[{record:{id:'local'}},{record:{id:'archive'},source}],readOnly:false,current:{current:{decisions:[record]}},
    setSelectedTradeId:value=>context.selectedTradeId=value,
    beginEditor:(...args)=>edits.push(args),onOpenPlanSource:value=>sources.push(value),setSelectedDecisionId:value=>selected.push(value)};
  const runtime=new Function('context',`with(context){${mt4SelectCode}}`)(context);
  runtime.selectDecisionForEditing('local');assert.deepEqual(edits,[[{timestamp:1000,referencePrice:100},record]]);
  assert.equal(context.selectedTradeId,'');
  runtime.selectDecisionForEditing('archive');assert.deepEqual(sources,[source]);
  context.readOnly=true;runtime.selectDecisionForEditing('local');assert.deepEqual(selected,['local']);assert.equal(edits.length,1);
});
test('trading while backfilling validates the preserved current plan rather than historical edits',()=>{
  const rejections=[];
  const currentBar={close:100,timestamp:1000};
  const context={useCallback:fn=>fn,appSettingsRef:{current:{}},resolveOrderTakeProfit,orderQty:1,invalidFixedOrderQty:false,currentBar,positionSizeMode:'fixed',liveMode:false,cursor:10,trainingTask:{endCursor:100},bars:Array(101).fill(currentBar),trainingComplete:false,
    orderType:'market',orderTriggerPrice:'',orderStopLoss:'',orderTakeProfit:'',decision:{stop:'90',target:''},decisionTarget:{timestamp:1},
    currentEntryDecision:{stop:'105',target:''},effectiveOrderStop:105,entryProtectionError,pendingPriceError,executionProfile:{spreadBps:0},instrumentEconomics:undefined,riskPercent:1,riskBalance:1000,availableBuyingPower:1000,
    appendEvent(){},calculateOpeningRiskSize(){},evaluateEntryDiscipline(){},instrument:{id:'x',market:'FX'},marketRules:{},timeframe:'1m',tradingMode:'return',
    sourceQuotePrice:(_side,price)=>price,rejectOrderAttempt:(...args)=>rejections.push(args)};
  new Function('context',`with(context){${queueCode}}`)(context).queueOpenOrder('buy',{orderType:'limit',triggerPrice:100});
  assert.equal(rejections[0][0].code,'invalid_protective_level');
  assert.equal(rejections[0][1].stopLoss,105);
});

test('空决策不会保存或推进回放',()=>{
  const context={editingDecisionId:'',decisionTarget:null,decision:createEmptyDecisionPlan(),
    bars:[{timestamp:1000,close:100}],cursor:0,validateDecisionPlan,
    setSaveState(message){context.message=message;},revealNext(){assert.fail('禁止推进');}};
  new Function('context',`with(context){${submitCode}}`)(context).submitDecision();
  assert.match(context.message,/为空/);
});
