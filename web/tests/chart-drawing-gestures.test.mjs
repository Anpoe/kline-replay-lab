import assert from 'node:assert/strict';
import test from 'node:test';
import { completeVariableDrawing, cutDrawingStroke, keepDistantChartClicksIndependent, replayDroppedDrawingClick } from '../app/lib/chartDrawingGestures.ts';

test('fast far-apart clicks advance only the same unfinished step', () => {
  const drawing = { currentStep: 2, drawingMode: 'step' };
  const events = [];
  const chart = { _chartEvent: { mouseClickEvent: event => events.push(event) },
    getChartStore: () => ({ getProgressOverlayInfo: () => ({ overlay: drawing }) }) };
  const down = { overlay: drawing, step: 2, x: 50, y: 70 };
  const event = { x: 54, y: 71, pageX: 94, pageY: 111 };
  replayDroppedDrawingClick(chart, down, event);
  drawing.currentStep = 3;
  replayDroppedDrawingClick(chart, down, event);
  assert.deepEqual(events, [event]);
});

test('distant left clicks reset the native pair while nearby double clicks are retained', () => {
  let resets = 0;
  const event = { _clickTimeoutId: 5, _clickCoordinate: { x: 20, y: 20 }, _resetClickTimeout() { resets++; } };
  const chart = { _chartEvent: { _event: event } };
  keepDistantChartClicksIndependent(chart, 22, 22);
  assert.equal(resets, 0);
  keepDistantChartClicksIndependent(chart, 25, 20);
  assert.equal(resets, 1);
});

test('right click or Escape commits only placed vertices; clicking back closes the polygon', () => {
  const points = [{value: 1}, {value: 2}, {value: 3}, {value: 99}];
  let committed;
  const drawing = {
    name: 'trainingPolyline', currentStep: 4, drawingMode: 'step', points,
    extendData: { toolLabel: '多段线' },
    forceComplete() { this.currentStep = -1; },
    onDrawEnd({ overlay }) { committed = overlay; },
  };
  const store = { getProgressOverlayInfo: () => ({ overlay: drawing }), progressOverlayComplete() {} };
  const chart = { getChartStore: () => store };
  assert.equal(completeVariableDrawing(chart, false), true);
  assert.deepEqual(committed.points, points.slice(0, 3));
  assert.equal(committed.extendData.closed, false);
  drawing.currentStep = 4;
  drawing.points = points;
  assert.equal(completeVariableDrawing(chart, true), true);
  assert.equal(committed.extendData.closed, true);
});

test('a partial eraser cuts a brush segment at the eraser boundary', () => {
  const points = [{ timestamp: 0, value: 3 }, { timestamp: 100, value: 3 }];
  const pixels = [{ x: 0, y: 10 }, { x: 100, y: 10 }];
  const pieces = cutDrawingStroke(points, pixels, { x: 50, y: 10 }, 10);
  assert.deepEqual(pieces.map(piece => piece.map(p => p.timestamp)), [[0, 40], [60, 100]]);
  assert.equal(cutDrawingStroke(points, pixels, { x: 50, y: 50 }, 10), null);
});
