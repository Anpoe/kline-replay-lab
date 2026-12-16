import assert from 'node:assert/strict';
import test from 'node:test';
import {
  chartMarkerGroups, drawingMarkerCategory, protectionMarkerCategory, readHiddenChartMarkers,
} from '../app/lib/chartMarkerVisibility.mjs';
import { readHistoryPreferences, rememberHistoryFilter } from '../app/lib/mt4History.mjs';

test('chart filters distinguish placed orders, position levels, drafts and saved plans', () => {
  assert.equal(protectionMarkerCategory({ source: 'order' }), 'pending');
  assert.equal(protectionMarkerCategory({ source: 'position', orderId: 'mt4-pending' }), 'pending');
  assert.equal(protectionMarkerCategory({ source: 'position' }), 'positions');
  assert.equal(protectionMarkerCategory({ source: 'draft' }), 'guides');
  assert.equal(protectionMarkerCategory({ source: 'rule' }), 'guides');
  assert.equal(protectionMarkerCategory({ source: 'plan' }), 'plans');
});

test('drawn positions, freehand notes and saved legacy overlays have filter categories', () => {
  assert.equal(drawingMarkerCategory('trainingLongPosition'), 'drawingPositions');
  assert.equal(drawingMarkerCategory('trainingTextNote'), 'notes');
  assert.equal(drawingMarkerCategory('brush'), 'notes');
  assert.equal(drawingMarkerCategory('trainingRectangle'), 'shapes');
  assert.equal(drawingMarkerCategory('trainingMeasuredMove'), 'measurements');
  assert.equal(drawingMarkerCategory('fibonacciLine'), 'measurements');
  assert.equal(drawingMarkerCategory('priceChannelLine'), 'lines');
});

test('MT4 remembers independent choices and reads the former three display states', () => {
  const account = 'a'.repeat(64);
  let preferences = readHistoryPreferences(null);
  const former = { symbol: 'XAUUSD', from: '', to: '', showOnChart: false, hideDrawings: true };
  assert.deepEqual(readHiddenChartMarkers({ ...former, showOnChart: true }), []);
  assert.deepEqual(readHiddenChartMarkers({ ...former, hideDrawings: false }),
    ['trades', 'guides', 'plans']);
  assert.deepEqual(readHiddenChartMarkers(former),
    ['trades', 'guides', 'plans', ...chartMarkerGroups.find(group => group.id === 'drawings').items.map(item => item.id)]);
  preferences = rememberHistoryFilter(preferences, account, { ...former, hiddenChartMarkers: ['plans', 'pending'] });
  const restored = readHistoryPreferences(JSON.stringify(preferences)).accounts[account];
  assert.deepEqual(readHiddenChartMarkers(restored), ['pending', 'plans']);
  assert.deepEqual(readHiddenChartMarkers({ ...former, hiddenChartMarkers: [] }), []);
  assert.deepEqual(readHiddenChartMarkers({ hiddenChartMarkers: ['notes', 'notes', 'bad'] }), ['notes']);
});
