import { AutomaticOrderTarget, OrderPriceInput, type AutomaticTargetPrices } from '../../../components/OrderEntryControls';
import { Check } from 'lucide-react';
import type { PriceSelectionMode } from '../../../components/KLineReplayChart';
import type { Mt4BatchRow } from '../mt4OrderSettings';
import type { Mt4Symbol } from '../mt4Contracts';
export function Mt4BatchOrders({ rows, count, orderType, sizingMode, riskPreviewForRow, automaticTargetForRow, symbol, disabled, chartReady, selection, onChange, onPick }: {
  rows: Mt4BatchRow[]; count: number; orderType: string; sizingMode: string; symbol?: Mt4Symbol;
  riskPreviewForRow: (row: Mt4BatchRow) => { lots: string; stopLabel?: string; side: string };
  automaticTargetForRow?: (row: Mt4BatchRow) => AutomaticTargetPrices;
  disabled: boolean; chartReady: boolean; selection: { index: number; kind: PriceSelectionMode } | null;
  onChange: (index: number, field: keyof Mt4BatchRow, value: string) => void; onPick: (index: number, kind: PriceSelectionMode) => void;
}) {
  return <section className="mt4-batch-orders" aria-label="逐笔下单设置">
    <header><div><strong>逐笔设置</strong><span className="mt4-batch-count">{count} 笔</span></div><span className="mt4-batch-memory" tabIndex={0} title="按当前账户和品种自动保存，切换周期保留；减少订单数后，暂时隐藏的行也会保留"><Check size={12} aria-hidden="true" />自动记忆</span></header>
    <div className="mt4-batch-order-grid mt4-batch-order-head" aria-hidden="true"><span>序号</span><span>{sizingMode === 'risk-percent' ? '预估手数' : '每笔手数'}</span><span>触发价</span><span>止损</span><span>{automaticTargetForRow ? '自动止盈' : '止盈'}</span></div>
    {rows.slice(0, count).map((row, index) => {
      const preview = sizingMode === 'risk-percent' ? riskPreviewForRow(row) : undefined;
      return <div className="mt4-batch-order-grid" key={index} data-batch-row={index + 1}>
        <strong className="mt4-batch-row-number">{String(index + 1).padStart(2, '0')}</strong><label title={preview ? `预估${preview.side === 'sell' ? '卖出' : '买入'}手数，按该笔入场价和止损距离计算` : '该笔订单的固定手数'}><input aria-label={`第 ${index + 1} 笔手数`} type="number" min={symbol?.minLot} max={symbol?.maxLot} step={symbol?.lotStep} value={preview?.lots ?? row.lots} readOnly={sizingMode === 'risk-percent'} disabled={disabled} placeholder="—" onChange={e => onChange(index, 'lots', e.target.value)} /></label>
        {(['price', 'sl', 'tp'] as const).map(field => {
          if (field === 'tp' && automaticTargetForRow) return <AutomaticOrderTarget key={field} row={index + 1} {...automaticTargetForRow(row)} />;
          const kind: PriceSelectionMode = field === 'price' ? 'entry-trigger' : field === 'sl' ? 'stop-loss' : 'take-profit';
          const label = field === 'price' ? '触发价' : field === 'sl' ? '止损价' : '止盈价';
          const inheritedStop = field === 'sl' ? preview?.stopLabel : undefined;
          return field === 'price' && orderType === 'market' ? <span className="mt4-batch-market-price" key={field}>市价</span> : <OrderPriceInput key={field} compact placeholder={inheritedStop ?? (field === 'price' ? '输入价格' : '未设置')} description={inheritedStop} label="" inputLabel={`第 ${index + 1} 笔${label}`} value={row[field]} step={symbol?.point} disabled={disabled} pickDisabled={!chartReady} selected={selection?.index === index && selection.kind === kind} pickLabel={`第 ${index + 1} 笔：在图表选择${label}`} onChange={value => onChange(index, field, value)} onPick={() => onPick(index, kind)} />;
        })}
      </div>;
    })}
  </section>;
}
