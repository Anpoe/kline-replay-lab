import { drawingCategories } from './drawingCatalog.ts';

export const chartMarkerGroups = [
  { id: 'trading', label: '交易', items: [
    { id: 'trades', label: '成交标记' },
    { id: 'pending', label: '挂单及保护价' },
    { id: 'positions', label: '持仓及保护价' },
    { id: 'guides', label: '下单参考线', hint: '预设止损、跳空阈值和 EMA 挂单区间' },
  ] },
  { id: 'planning', label: '计划', items: [
    { id: 'plans', label: '事前计划', hint: '计划标记、止损和目标价' },
  ] },
  { id: 'drawings', label: '手动画图', items: [
    { id: 'lines', label: '线段与通道' },
    { id: 'shapes', label: '图形与形态' },
    { id: 'measurements', label: '测量与分析工具' },
    { id: 'notes', label: '画笔与标记' },
    { id: 'drawingPositions', label: '多空仓位图' },
  ] },
  { id: 'market', label: '行情', items: [
    { id: 'corporateActions', label: '权息事件' },
  ] },
];

const categoryIds = chartMarkerGroups.flatMap(group => group.items.map(item => item.id));
const oldHiddenTrading = ['trades', 'guides', 'plans'];
const oldHiddenDrawings = chartMarkerGroups.find(group => group.id === 'drawings').items.map(item => item.id);
const oldHiddenAll = [...oldHiddenTrading, ...oldHiddenDrawings];
export const noHiddenChartMarkers = Object.freeze([]);

export function readHiddenChartMarkers({ hiddenChartMarkers, showOnChart, hideDrawings }) {
  if (Array.isArray(hiddenChartMarkers)) return categoryIds.filter(id => hiddenChartMarkers.includes(id));
  if (showOnChart !== false) return noHiddenChartMarkers;
  return hideDrawings ? oldHiddenAll : oldHiddenTrading;
}

export function protectionMarkerCategory({ source, orderId }) {
  if (source === 'order' || orderId) return 'pending';
  if (source === 'position') return 'positions';
  if (source === 'plan') return 'plans';
  return 'guides';
}

export function drawingMarkerCategory(name) {
  return drawingCategories.get(name) ?? (name === 'trainingTextNote' || name === 'trainingTextBox' ? 'notes' : 'lines');
}
