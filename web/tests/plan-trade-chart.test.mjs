import test from 'node:test';
import assert from 'node:assert/strict';
import { decisionChartView, decisionDrawingPlanIds, decisionProtectionFromDrawings, decisionTradeLinksByPosition, decisionTradeChartView } from '../app/lib/decisionWorkflow.ts';
import { automaticPosition, normalizePositionDrawing, positionDrawingBounds, positionPointIndices } from '../app/lib/positionDrawing.ts';
import { decisionCardConnector, layoutDecisionCards } from '../app/lib/decisionCardLayout.ts';
import { allDrawingTools, createDrawingRequest } from '../app/components/chartDrawingTools.ts';

const plan = (id, timestamp = 1000) => ({ id, barTimestamp: timestamp, referencePrice: 100, submittedAt: '2026-12-11T00:00:00Z',
  decision: { marketState: '', location: '', reasons: [], stop: '95.00', target: '110.00', note: id } });

test('inspecting a trade temporarily hides other trades, unlinked plans and unrelated protection guides', () => {
  const trades = [{ id: 'one' }, { id: 'two' }], plans = [plan('a'), plan('b'), plan('c')];
  const protectionLines = [
    { id: 'decision:a:stop-loss', source: 'plan' }, { id: 'decision:b:take-profit', source: 'plan' },
    { id: 'decision:c:stop-loss', source: 'plan' }, { id: 'pos-one', source: 'position', positionId: 'one' },
    { id: 'pos-two', source: 'position', positionId: 'two' }, { id: 'draft', source: 'draft' },
  ];
  const before = structuredClone({ trades, plans, protectionLines });
  const selected = decisionTradeChartView(trades, plans, protectionLines, 'one', ['a', 'b']);
  assert.deepEqual(selected.trades, [trades[0]]);
  assert.deepEqual(selected.plans.map(plan => plan.id), ['a', 'b']);
  assert.deepEqual(selected.protectionLines.map(line => line.id), ['decision:a:stop-loss', 'decision:b:take-profit', 'pos-one']);
  assert.deepEqual(decisionTradeChartView(trades, plans, protectionLines, 'two').plans, []);
  const restored = decisionTradeChartView(trades, plans, protectionLines);
  assert.equal(restored.trades, trades); assert.equal(restored.plans, plans); assert.equal(restored.protectionLines, protectionLines);
  assert.deepEqual({ trades, plans, protectionLines }, before);
});

test('stop alone never selects a direction or moves before a distinct target exists', () => {
  for (const stop of [95, 105]) {
    const points = [{ value: 100 }, { value: stop }];
    for (const target of [undefined, 100, stop, (100 + stop) / 2]) {
      if (target != null) points[2] = { value: target };
      assert.deepEqual(automaticPosition(100, stop, target), { direction: null, swap: false });
      normalizePositionDrawing('trainingPosition', points, { positionPointOrder: 'stop-first' });
      assert.equal(points[1].value, stop);
    }
  }
});

test('position preview and completed zones span all anchors in either drawing direction', () => {
  const bounds = { leftX: 10, rightX: 90, width: 80 };
  assert.deepEqual(positionDrawingBounds(90, 10), bounds);
  assert.deepEqual(positionDrawingBounds(10, 90), bounds);
  for (const [entry, stop, target] of [[90, 40, 10], [10, 90, 40], [40, 10, 90], [40, 90, 10]]) {
    assert.deepEqual(positionDrawingBounds(entry, stop, target), bounds);
    for (const sign of [-1, 1]) {
      const points = [{ x: entry, value: 100 }, { x: stop, value: 100 + sign * 5 }, { x: target, value: 100 + sign * 15 }];
      const extendData = { positionPointOrder: 'stop-first' };
      normalizePositionDrawing('trainingPosition', points, extendData);
      assert.deepEqual(points.map(p => p.x), [entry, stop, target]);
      assert.deepEqual(decisionProtectionFromDrawings([], [{ name: 'trainingPosition', points, extendData }]),
        { stop: 100, target: 100 + sign * 15 });
    }
  }
});

test('new position tools place stop before target while old snapshots retain their point meaning', () => {
  for (const name of ['trainingPosition', 'trainingLongPosition', 'trainingShortPosition']) {
    const request = createDrawingRequest(allDrawingTools.find(tool => tool.name === name), 1, 'normal', '#2962ff', 1);
    assert.deepEqual(positionPointIndices(request.extendData), { stop: 1, target: 2 });
  }
  const legacy = { name: 'trainingPosition', points: [{ value: 100 }, { value: 110 }, { value: 95 }] };
  const current = { ...legacy, points: [{ value: 100 }, { value: 95 }, { value: 110 }], extendData: { positionPointOrder: 'stop-first' } };
  assert.deepEqual(decisionProtectionFromDrawings([], [current]), { stop: 95, target: 110 });
  assert.equal(decisionProtectionFromDrawings([legacy], [current]), null);
  const points = [{ value: 100 }, { value: 95 }, { value: 90 }];
  normalizePositionDrawing('trainingPosition', points, current.extendData);
  assert.deepEqual(points.map(point => point.value), [95, 100, 90]);
  for (const target of [110, 100, 89, 84, 112]) {
    points[2].value = target;
    normalizePositionDrawing('trainingPosition', points, current.extendData);
    assert.deepEqual(points.map(point => point.value), target < 95 ? [95, 100, target] : [100, 95, target]);
  }
  const short = [{ value: 100 }, { value: 110 }, { value: 120 }];
  normalizePositionDrawing('trainingShortPosition', short, current.extendData);
  assert.deepEqual(short.map(point => point.value), [100, 110, 80]);
});

test('a trade exposes every explicit plan link and never reveals future plans', () => {
  const records = [plan('first'), plan('second', 2000), plan('future', 4000)];
  const links = decisionTradeLinksByPosition([{ id: 'trade', decisionSubmissionId: 'first' }], [
    { type: 'decision_trade_linked', payload: { positionId: 'trade', decisionSubmissionIds: ['first', 'second', 'future'] } },
  ], records);
  const bars = [{ timestamp: 1000, high: 101 }, { timestamp: 2000, high: 102 }, { timestamp: 3000, high: 103 }];
  const before = structuredClone(records);
  assert.equal(decisionChartView(records, bars).protectionLines.length, 0);
  const selected = decisionChartView(records, bars, { selectedIds: links.get('trade'), currentTimestamp: 3000 });
  assert.equal(selected.protectionLines.length, 4);
  assert.deepEqual(new Set(selected.protectionLines.map(line => line.id.split(':')[1])), new Set(['first', 'second']));
  assert.deepEqual(records, before);
});

test('plan box visibility uses explicit links after price edits and recognizes unlinked legacy drawings', () => {
  const records = [plan('one'), plan('two')];
  const legacy = { name: 'trainingPosition', points: [{ value: 100 }, { value: 110.001 }, { value: 94.999 }] };
  assert.deepEqual(decisionDrawingPlanIds(legacy, records), ['one', 'two']);
  const linked = { ...legacy, extendData: { decisionSubmissionId: 'one' } };
  assert.deepEqual(decisionDrawingPlanIds(linked, [{ ...plan('one'), decision: { ...plan('one').decision, stop: '80', target: '140' } }]), ['one']);
  assert.deepEqual(decisionDrawingPlanIds(linked, [plan('two')]), []);
  assert.deepEqual(decisionDrawingPlanIds({ ...legacy, name: 'trainingLongPosition' }, records), []);
});

test('plan cards prefer nearby free space and avoid both candles and previously placed cards', () => {
  const bounds = { width: 1000, height: 600 };
  const candles = [{ x: 400, y: 220, width: 200, height: 150 }];
  const boxes = layoutDecisionCards([
    { id: 'one', x: 490, y: 210, width: 280, height: 120 },
    { id: 'two', x: 510, y: 210, width: 280, height: 120 },
  ], bounds, candles);
  const area = (a, b) => Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
  for (const box of boxes) {
    assert.equal(area(box, candles[0]), 0);
    assert.ok(box.x >= 8 && box.y >= 8 && box.x + box.width <= 992 && box.y + box.height <= 592);
  }
  assert.equal(area(boxes[0], boxes[1]), 0);
  const [narrow] = layoutDecisionCards([{ id: 'one', x: 5, y: 5, width: 320, height: 800 }], { width: 300, height: 200 }, []);
  assert.equal(narrow.width, 284); assert.equal(narrow.height, 184);
});

test('plan cards keep their own anchors when arranged together: trough below and later plan to the right', () => {
  const anchors = [
    { id: '37', x: 650, y: 245, width: 280, height: 120 },
    { id: '38', x: 750, y: 345, width: 280, height: 100 },
    { id: '39', x: 865, y: 255, width: 280, height: 90 },
  ];
  const candles = Array.from({ length: 60 }, (_, index) => ({ x: 30 + index * 15, y: 60 + Math.min(index * 7, 220), width: 10, height: 100 }));
  const boxes = layoutDecisionCards(anchors, { width: 1500, height: 520 }, candles);
  assert.ok(boxes.find(box => box.id === '38').y > anchors[1].y);
  assert.ok(boxes.find(box => box.id === '39').x > anchors[2].x);
  assert.deepEqual(layoutDecisionCards([...anchors].reverse(), { width: 1500, height: 520 }, candles), boxes);
  for (const box of boxes) {
    const anchor = anchors.find(anchor => anchor.id === box.id), line = decisionCardConnector(box, anchor);
    assert.equal(line.x2, anchor.x); assert.equal(line.y2, anchor.y);
    assert.ok(line.x1 === box.x || line.x1 === box.x + box.width || line.y1 === box.y || line.y1 === box.y + box.height);
  }
});
