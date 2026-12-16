import test from 'node:test';
import assert from 'node:assert/strict';
import { allDrawingTools, createDrawingRequest, drawingLabel, drawingToolGroups } from '../app/components/chartDrawingTools.ts';
import { drawingHasText, usesFreeAnnotationPosition } from '../app/lib/drawingCatalog.ts';
import { drawingMarkerCategory } from '../app/lib/chartMarkerVisibility.mjs';
import { drawingColorParts, drawingColorWithOpacity, drawingLinePattern, drawingVisualStyles } from '../app/lib/drawingStyles.ts';
import { applyDrawingAppearance, highlightChartDrawings, drawingSelectionFigure, normalizeDrawingFigureStroke } from '../app/lib/drawingSelection.ts';
import { chartTextBoxLayout, chartTextBoxStyle, resizeChartTextBox } from '../app/lib/drawingTextBox.ts';
import { drawingZoomReference, drawingZoomScale, shareDrawingZoomReferences, zoomDrawingFigure } from '../app/lib/drawingZoom.ts';
import { extraDrawingOverlays } from '../app/lib/drawingOverlays.ts';
import { rectangleOverlay } from '../app/lib/rectangleDrawing.ts';
import { annotationDraftResult, annotationLabelPoint } from '../app/lib/drawingAnnotations.ts';
import { drawingPositionSizing, fibLevelPrice } from '../app/lib/drawingOptions.ts';
import { drawingTextAppearance, drawingTextLines } from '../app/lib/drawingFigures.ts';

test('annotation menus omit retired tools while saved annotations retain editing and positioning', () => {
  assert.deepEqual(drawingToolGroups.find(group => group.id === 'text').tools.map(tool => tool.label), [
    '文字标记', '锚定便笺', '路标', '价格标签', '旗标', '箭头标记',
    '向上标记', '向下标记', '向左标记', '向右标记', '图标与表情', '图片',
  ]);
  for (const [name, label] of [
    ['trainingNote', '便笺'], ['trainingCallout', '标注气泡'], ['trainingComment', '评论'],
    ['trainingPriceNote', '价格便笺'], ['trainingTable', '表格'], ['trainingPin', '图钉'],
  ]) {
    assert.equal(allDrawingTools.some(tool => tool.name === name), false, name);
    assert.equal(drawingLabel(name), label);
    assert.equal(drawingHasText(name), true);
    assert.equal(usesFreeAnnotationPosition(name), true);
    assert.equal(drawingMarkerCategory(name), 'notes');
    assert.ok(extraDrawingOverlays.some(tool => tool.name === name), name);
  }
});

test('quick colors preserve opacity and keep borderless fills valid', () => {
  assert.deepEqual(drawingColorParts('#6bd14b80'), { hex: '#6bd14b', opacity: 50 });
  assert.equal(drawingColorWithOpacity('#6bd14b80', 100), '#6bd14b');
  const color = drawingColorWithOpacity('#6bd14b', 50);
  const styles = drawingVisualStyles({}, color, 0);
  assert.equal(styles.line.color, '#6bd14b80');
  const [figure] = rectangleOverlay.createPointFigures({
    overlay: { styles, currentStep: -1 }, coordinates: [{ x: 10, y: 10 }, { x: 50, y: 50 }],
  });
  assert.equal(figure.styles.color, '#6bd14b1c');
});

test('text drafts accept multiple lines and keep cancelled placeholders out of saved drawings', () => {
  assert.equal(annotationDraftResult('trainingText', '  等回调\n再观察  ', true), '等回调\n再观察');
  assert.equal(annotationDraftResult('trainingText', '   ', true), null);
  assert.equal(annotationDraftResult('trainingText', null, false), null);
  assert.equal(annotationDraftResult('trainingPriceNote', '', true), '');
});

test('plain text takes a single anchor, while price notes and signposts position a separate label', () => {
  const anchors = [{ x: 20, y: 100 }, { x: 120, y: 80 }];
  assert.equal(extraDrawingOverlays.find(tool => tool.name === 'trainingText').totalStep, 2);
  assert.equal(extraDrawingOverlays.find(tool => tool.name === 'trainingPriceNote').totalStep, 3);
  assert.equal(annotationLabelPoint('trainingText', anchors), anchors[0]);
  assert.equal(annotationLabelPoint('trainingPriceNote', anchors), anchors[1]);
  assert.equal(annotationLabelPoint('trainingPriceNote', anchors.slice(0, 1)), anchors[0]);
  assert.deepEqual(annotationLabelPoint('trainingSignpost', anchors), { x: 20, y: 80 });
});

test('Fibonacci levels can project in linear or logarithmic price space', () => {
  assert.equal(fibLevelPrice(100, 400, 100, 0.5, false), 250);
  assert.equal(fibLevelPrice(100, 400, 100, 0.5, true), 200);
  assert.equal(fibLevelPrice(400, 100, 400, 0.5, true), 200);
});

test('position sizing uses the risk and margin limits and rounds down to supported lots', () => {
  assert.deepEqual(drawingPositionSizing(50, 60, 45, { accountSize: 1000, riskPercent: 2, leverage: 2, lotStep: 0.5 }), {
    quantity: 4, risk: 20, reward: 40,
  });
  assert.deepEqual(drawingPositionSizing(100, 120, 99, { accountSize: 150, riskPercent: 10, leverage: 1, lotStep: 0.5 }), {
    quantity: 1.5, risk: 1.5, reward: 30,
  });
});

test('chart text styles independent fill, border and multi-byte wrapping', () => {
  const styles = drawingTextAppearance({ textBold: true, textItalic: true, textBorder: '#667788', textBackground: '#11223380' }, '#ffffff');
  assert.equal(styles.weight, 'italic bold');
  assert.equal(styles.backgroundColor, '#11223380');
  assert.equal(styles.borderColor, '#667788');
  assert.deepEqual(drawingTextLines('趋势回踩\n等确认', 10, 22), ['趋势', '回踩', '等确', '认']);
});

test('every tool from the shared rail opens a native or registered overlay and has its group visibility', async () => {
  globalThis.window = { navigator: { userAgent: '' } };
  const { getSupportedOverlays } = await import('klinecharts');
  delete globalThis.window;
  const names = new Set([...getSupportedOverlays(), ...extraDrawingOverlays.map(overlay => overlay.name),
    'trainingMeasuredMove', 'trainingRectangle', 'trainingTextBox', 'trainingPosition', 'trainingLongPosition', 'trainingShortPosition']);
  const tools = drawingToolGroups.flatMap(group => group.tools);
  assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
  assert.ok(tools.length >= 55);
  for (const tool of tools) assert.ok(names.has(tool.name), tool.name);
  assert.equal(drawingMarkerCategory('trainingEllipse'), 'shapes');
  assert.equal(drawingMarkerCategory('trainingPriceLabel'), 'notes');
  assert.equal(drawingMarkerCategory('trainingAnchoredVWAP'), 'measurements');
});

test('extensions use the price scale for projections and preserve hidden prices', () => {
  const overlay = extraDrawingOverlays.find(item => item.name === 'trainingFibExtension');
  const chart = {
    getStyles: () => ({ candle: { priceMark: { show: false } }, overlay: { line: {}, text: {} } }),
    getSymbol: () => ({ pricePrecision: 2 }),
    convertToPixel: ({ value }) => ({ y: 500 - value * 2 }),
  };
  const figures = overlay.createPointFigures({
    chart, overlay: { points: [{ value: 90 }, { value: 120 }, { value: 100 }] },
    coordinates: [{ x: 10, y: 320 }, { x: 20, y: 260 }, { x: 30, y: 300 }],
    bounding: { width: 180, height: 350 },
  });
  const label = figures.find(figure => figure.type === 'text' && figure.attrs.text === '1.618');
  assert.equal(label.attrs.y, 500 - (100 + 30 * 1.618) * 2 - 4);
});

test('anchored VWAP uses available OHLCV and reports missing volume', () => {
  const overlay = extraDrawingOverlays.find(item => item.name === 'trainingAnchoredVWAP');
  const bars = [
    { high: 100, low: 60, close: 80, volume: 500 },
    { high: 112, low: 88, close: 100, volume: 2 },
    { high: 128, low: 112, close: 120, volume: 6 },
  ];
  const chart = {
    getDataList: () => bars,
    getStyles: () => ({ candle: { priceMark: { show: true } }, overlay: { line: {}, text: {} } }),
    getSymbol: () => ({ pricePrecision: 2 }),
    convertToPixel: ({ value, dataIndex }) => ({ x: dataIndex * 20, y: 300 - value * 2 }),
  };
  const params = {
    chart, overlay: { currentStep: -1, points: [{ dataIndex: 1, value: 100 }] },
    coordinates: [{ x: 20, y: 100 }], bounding: { width: 180, height: 350 },
  };
  const [vwap] = overlay.createPointFigures(params);
  assert.deepEqual(vwap.attrs.coordinates, [{ x: 20, y: 100 }, { x: 40, y: 70 }]);
  bars[1].volume = 0;
  bars[2].volume = 0;
  assert.equal(overlay.createPointFigures(params)[0].attrs.text, '区间无成交量');
});

test('a filled in-progress shape previews without taking pointer events from drawing', () => {
  const overlay = extraDrawingOverlays.find(item => item.name === 'trainingCircle');
  const params = {
    chart: {
      getStyles: () => ({ candle: { priceMark: { show: true } }, overlay: { line: {}, text: {} } }),
      getSymbol: () => ({ pricePrecision: 2 }),
    },
    overlay: { currentStep: 2, points: [] },
    coordinates: [{ x: 20, y: 20 }, { x: 35, y: 20 }], bounding: { width: 180, height: 350 },
  };
  assert.equal(overlay.createPointFigures(params)[0].ignoreEvent, true);
  params.overlay.currentStep = -1;
  assert.equal(overlay.createPointFigures(params)[0].ignoreEvent, undefined);
});

function drawFixture(name, coordinates, { points = coordinates.map(({ y }, dataIndex) => ({ value: 500 - y, dataIndex })), data = {}, styles = {}, bars = [] } = {}) {
  const template = extraDrawingOverlays.find(item => item.name === name);
  return template.createPointFigures({
    chart: {
      getStyles: () => ({ candle: { priceMark: { show: true } }, overlay: { line: {}, text: {} } }),
      getSymbol: () => ({ pricePrecision: 2 }),
      getDataList: () => bars,
      convertToPixel: ({ value, dataIndex }) => ({ x: dataIndex * 100, y: 500 - value }),
    },
    overlay: { name, currentStep: -1, points, extendData: data, styles },
    coordinates,
    bounding: { width: 500, height: 400 },
  });
}

test('normal text starts at the placed point and multiple lines share one background and border', () => {
  const figures = drawFixture('trainingText', [{ x: 100, y: 120 }], {
    data: { text: '第一行\n\n第三行', drawingOptions: { textBackground: '#ffffff', textBorder: '#747474' } },
    styles: { text: { size: 20 } },
  });
  const background = figures.find(figure => figure.type === 'rect');
  assert.equal(background.attrs.x, 100);
  assert.equal(background.attrs.y, 120);
  assert.equal(background.styles.borderColor, '#747474');
  const text = figures.filter(figure => figure.type === 'text');
  assert.ok(text.every(figure => figure.styles.backgroundColor === 'transparent' && figure.styles.borderSize === 0));
  assert.deepEqual(text.map(figure => figure.attrs.baseline), ['top', 'top']);
  assert.deepEqual(text.map(figure => figure.attrs.y), [123, 175]);
});

test('horizontal ray requires one point and extends only to the right; legacy ray anchors still display', () => {
  assert.equal(extraDrawingOverlays.find(tool => tool.name === 'horizontalRayLine').totalStep, 2);
  const anchor = { x: 230, y: 130 };
  assert.deepEqual(drawFixture('horizontalRayLine', [anchor])[0].attrs.coordinates, [anchor, { x: 500, y: 130 }]);
  assert.deepEqual(drawFixture('horizontalRayLine', [anchor], { data: { drawingOptions: { extendLeft: true } } })[0].attrs.coordinates, [anchor, { x: 500, y: 130 }]);
  assert.deepEqual(drawFixture('horizontalRayLine', [anchor, { x: 160, y: 130 }])[0].attrs.coordinates, [{ x: 0, y: 130 }, anchor]);
});

test('parallel channels start bounded and extend only the requested side', () => {
  const points = [{ x: 100, y: 200 }, { x: 300, y: 100 }, { x: 250, y: 200 }];
  const tool = drawingToolGroups.flatMap(group => group.tools).find(item => item.name === 'parallelStraightLine');
  const options = createDrawingRequest(tool, 1, 'normal', '#2962ff', 2).extendData.drawingOptions;
  const [first, second] = drawFixture('parallelStraightLine', points, { data: { drawingOptions: { ...options, showFill: false, middle: false } } });
  assert.deepEqual(first.attrs.coordinates, points.slice(0, 2));
  assert.deepEqual(second.attrs.coordinates, [{ x: 100, y: 275 }, { x: 300, y: 175 }]);
  const [extended] = drawFixture('parallelStraightLine', points, { data: { drawingOptions: { ...options, extendRight: true } } });
  assert.equal(Math.min(...extended.attrs.coordinates.map(point => point.x)), 100);
  assert.equal(Math.max(...extended.attrs.coordinates.map(point => point.x)), 500);
  const [saved] = drawFixture('parallelStraightLine', points);
  assert.deepEqual(saved.attrs.coordinates.map(({ x }) => x), [0, 500]);
});

test('flat and disjoint channels take three points and retain older four-point rails', () => {
  const points = [{ x: 100, y: 200 }, { x: 300, y: 100 }, { x: 170, y: 230 }, { x: 360, y: 280 }];
  const plain = { data: { drawingOptions: { showFill: false } } };
  for (const name of ['trainingFlatChannel', 'trainingDisjointChannel']) {
    assert.equal(extraDrawingOverlays.find(tool => tool.name === name).totalStep, 4);
    assert.deepEqual(drawFixture(name, points, plain)[1].attrs.coordinates, points.slice(2));
  }
  assert.deepEqual(drawFixture('trainingFlatChannel', points.slice(0, 3), plain)[1].attrs.coordinates, [{ x: 100, y: 230 }, { x: 300, y: 230 }]);
  assert.deepEqual(drawFixture('trainingDisjointChannel', points.slice(0, 3), plain)[1].attrs.coordinates, [{ x: 170, y: 230 }, { x: 370, y: 130 }]);
});

test('combined date and price ranges mark both directions and pure date ranges can extend vertically', () => {
  const points = [{ x: 100, y: 200 }, { x: 300, y: 300 }];
  const [box, vertical, , horizontal] = drawFixture('trainingDatePriceRange', points);
  assert.deepEqual(box.attrs, { x: 100, y: 200, width: 200, height: 100 });
  assert.deepEqual(vertical.attrs.coordinates, [{ x: 200, y: 200 }, { x: 200, y: 300 }]);
  assert.deepEqual(horizontal.attrs.coordinates, [{ x: 100, y: 250 }, { x: 300, y: 250 }]);
  const [extended] = drawFixture('trainingDateRange', points, { data: { drawingOptions: { extendRange: true } } });
  assert.deepEqual(extended.attrs, { x: 100, y: 0, width: 200, height: 400 });
  const [reset] = drawFixture('trainingDateRange', points, { data: { drawingOptions: { extendLeft: true, extendRange: false } } });
  assert.deepEqual(reset.attrs, box.attrs);
});

test('regression uses the selected source and independent deviations about the fitted base', () => {
  const figures = drawFixture('trainingRegression', [{ x: 0, y: 100 }, { x: 200, y: 120 }], {
    points: [{ dataIndex: 0, value: 400 }, { dataIndex: 2, value: 380 }],
    bars: [{ open: 100, close: 400 }, { open: 100, close: 390 }, { open: 130, close: 380 }],
    data: { drawingOptions: { regressionSource: 'open', regressionUpper: 1, regressionLower: 3, regressionShowR: true } },
  });
  const [upper, lower, base] = figures.filter(figure => figure.type === 'line');
  const sigma = Math.sqrt(50);
  assert.equal(base.attrs.coordinates[0].y, 405);
  assert.ok(Math.abs(upper.attrs.coordinates[0].y - (405 - sigma)) < 1e-8);
  assert.ok(Math.abs(lower.attrs.coordinates[0].y - (405 + 3 * sigma)) < 1e-8);
  assert.equal(figures.find(figure => figure.type === 'text').attrs.text, 'R = 0.866');
});

test('short dashes and dots stay distinct across line widths, borders, and old snapshots', () => {
  const legacy = normalizeDrawingFigureStroke({ type: 'line', styles: { style: 'dashed', dashedValue: [2,2], size: 1 }, attrs: {} });
  assert.deepEqual(legacy.styles.dashedValue, [4,3]);
  const dotted = drawingVisualStyles({}, '#ab77ef', 1, 'dotted');
  assert.deepEqual(dotted.line.dashedValue, [1,2]);
  assert.deepEqual(dotted.rect.borderDashedValue, [1,2]);
  const thicker = drawingVisualStyles(JSON.parse(JSON.stringify(dotted)), '#fffefe', 3);
  assert.equal(drawingLinePattern(thicker.line.style, thicker.line.dashedValue), 'dotted');
  assert.deepEqual(thicker.rect.borderDashedValue, [3,6]);
  const [shape] = drawFixture('trainingCircle', [{x:40,y:40},{x:65,y:40}], { styles: thicker });
  assert.deepEqual(shape.styles.borderDashedValue, [3,6]);
});

test('selected marker outline is a faint dotted figure, scoped to its chart and ignored by hit testing', () => {
  const box = { type: 'rect', attrs: { x: 20, y: 40, width: 70, height: 30 } };
  const pane = { width: 200, height: 160 };
  const selection = drawingSelectionFigure([box], pane);
  assert.deepEqual(selection.attrs, { x: 16, y: 36, width: 78, height: 38 });
  assert.equal(selection.ignoreEvent, true);
  assert.deepEqual(selection.styles.borderDashedValue, [1,2]);
  assert.equal(drawingSelectionFigure([], pane), undefined);
  const chart = { getStyles: () => ({overlay:{text:{}}}), overrideOverlay() {} };
  const otherChart = { ...chart };
  const overlay = { id: 'mark', currentStep:-1, createPointFigures: () => box };
  applyDrawingAppearance(overlay);
  highlightChartDrawings(chart, new Set(['mark']));
  assert.equal(overlay.createPointFigures({ chart, bounding:pane }).length, 2);
  assert.equal(overlay.createPointFigures({ chart:otherChart, bounding:pane }).length, 1);
  highlightChartDrawings(chart, new Set());
  assert.equal(overlay.createPointFigures({ chart, bounding:pane }).length, 1);
});

test('all four text corners resize against the opposite corner and narrow boxes wrap', () => {
  const box = { x: 80, y: 60, width: 140, height: 100 };
  for (const left of [true, false]) {
    for (const top of [true, false]) {
      const resized = resizeChartTextBox(box, { left, top }, left ? 30 : -30, top ? 15 : -15, () => 50);
      assert.deepEqual(resized, { x: left ? 110 : 80, y: top ? 75 : 60, width: 110, height: 85 });
    }
  }
  const data = { text: '测试文字换行', textBoxWidth: 45, textBoxHeight: 10 };
  const [background, ...lines] = drawFixture('trainingText', [{ x: 80, y: 60 }], { data, styles: { text: { size: 20 } } });
  assert.deepEqual(background.attrs, { x: 80, y: 60, width: 45, height: 78 });
  assert.deepEqual(lines.map(line => line.attrs.text), ['测试', '文字', '换行']);
  assert.ok(lines.every(line => line.styles.size === 20));
});

test('zoom scales text boxes and their type without reflow or accumulated size changes', () => {
  let spacing = 10, precision = 0.2, span = 1;
  const chart = { getBarSpace: () => ({ bar: spacing }), getPeriod: () => ({ type: 'minute', span }),
    getSize: () => ({ height: 300 }), convertFromPixel: points => points.map(point => ({ value: point.y * precision })) };
  const overlay = { id: 'note', paneId: 'main',
    extendData: { drawingZoomReference: drawingZoomReference(chart, 'main'), textBoxWidth: 45, textBoxHeight: 90 }, styles: { text: { size: 20 } } };
  const render = () => chartTextBoxLayout('测试文字换行', chartTextBoxStyle(overlay, chart));
  const initial = render();
  spacing = 20; precision = 0.1;
  const zoomed = render();
  assert.deepEqual(zoomed.lines, initial.lines);
  assert.deepEqual([zoomed.width, zoomed.height, zoomed.style.size], [90, 180, 40]);
  spacing = 5; precision = 0.4;
  assert.equal(render().width, 22.5);
  spacing = 10; precision = 0.2;
  assert.deepEqual(render(), initial);
  assert.equal(overlay.extendData.textBoxWidth, 45);
  span = 5; precision = 0.16;
  assert.equal(render().width, 22.5, 'the period and price axis both contribute');
  span = 1; precision = 0.2;
  const legacy = { id: 'legacy', paneId: 'main' };
  const references = new Map();
  shareDrawingZoomReferences(chart, references);
  assert.equal(drawingZoomScale(chart, legacy), 1);
  const nextChart = { ...chart };
  shareDrawingZoomReferences(nextChart, references);
  spacing = 20; precision = 0.1;
  assert.equal(drawingZoomScale(nextChart, { ...legacy }), 2);
});

test('position target, stop and risk captions keep their default size at every zoom', () => {
  const label = { type: 'text', attrs: { x: 20, y: 40, text: '目标' }, styles: { size: 10 } };
  const overlay = { name: 'trainingPosition', id: 'position', currentStep: -1, createPointFigures: () => label };
  const chart = { getBarSpace: () => ({ bar: 25 }) };
  applyDrawingAppearance(overlay);
  assert.equal(overlay.createPointFigures({ chart, coordinates: [{ x: 10, y: 15 }, { x: 30, y: 40 }] })[0], label);
});

test('zoom preserves anchor geometry and scales fixed-size markers about their anchor', () => {
  const tip = { x: 90, y: 70 };
  const line = { type: 'line', attrs: { coordinates: [tip, { x: 95, y: 77 }] }, styles: { size: 2 } };
  assert.deepEqual(zoomDrawingFigure(line, 2).attrs, line.attrs);
  assert.equal(zoomDrawingFigure(line, 2).styles.size, 4);
  assert.deepEqual(zoomDrawingFigure(line, 2, tip).attrs.coordinates, [tip, { x: 100, y: 84 }]);
});

test('arrow marker uses its two anchors and the older one-anchor marker still renders', () => {
  assert.equal(extraDrawingOverlays.find(tool=>tool.name==='trainingArrowMarker').totalStep, 3);
  const tail={x:130,y:50},tip={x:50,y:130};
  const [arrow] = drawFixture('trainingArrowMarker',[tail,tip]);
  assert.equal(arrow.type,'polygon');
  assert.deepEqual(arrow.attrs.coordinates[0],tip);
  assert.equal(arrow.styles.style,'fill');
  assert.equal(drawFixture('trainingArrowMarker',[tail])[0].type,'polygon');
  for(const [name,color,displacement] of [['trainingArrowUp','#089981',[0,23]],['trainingArrowDown','#f23645',[0,-23]],['trainingArrowLeft','#2962ff',[23,0]],['trainingArrowRight','#2962ff',[-23,0]]]) {
    const [mark] = drawFixture(name,[tip]);
    assert.equal(mark.styles.color,color);
    assert.deepEqual(mark.attrs.coordinates[0],tip);
    const base=mark.attrs.coordinates.slice(3,5);
    assert.deepEqual([ (base[0].x+base[1].x)/2-tip.x, (base[0].y+base[1].y)/2-tip.y ],displacement);
  }
});
