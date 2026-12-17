"use client";

import { ChartDrawingRail } from "../../../components/ChartDrawingRail";
import { ChartDrawingTextEditor } from "../../../components/ChartDrawingTextEditor";
import { DrawingObjectPanel } from "../../../components/DrawingObjectPanel";
import { DrawingPropertyBar } from "../../../components/DrawingPropertyBar";
import { createDrawingRequest, defaultDrawingTools, type DrawingTool } from "../../../components/chartDrawingTools";
import { drawingRequiresContentBeforePlacement } from "../../../lib/drawingCatalog";
import type { KLineData } from "klinecharts";
import { useMemo, useState } from "react";
import { ChartTimeframePicker } from "../../../components/ChartTimeframePicker";
import {
  KLineReplayChart,
  type DecisionMarker,
  type DrawingRequest,
  type PersistedDrawing,
  type TradeMarker,
} from "../../../components/KLineReplayChart";
import { formatAtrLegend, type AtrSettings, type MacdSettings, type MovingAverageSettings } from "../../../lib/chartIndicators";
import type { CorporateActionMarker } from "../../../lib/corporateActions";
import { DecisionDetails } from '../../../components/DecisionReview';
import { ChartMarkerFilter } from '../../../components/ChartMarkerFilter';
import { drawingMarkerCategory, type ChartMarkerCategory } from '../../../lib/chartMarkerVisibility.mjs';
import { decisionChartView, type DecisionRecord } from '../../../lib/decisionWorkflow';
import { canAggregateTimeframe, isSupportedTimeframe, TIMEFRAME_IDS, timeframeLookbackMs, type TimeframeId } from "../../../lib/timeframeCatalog";
import { aggregateReplayChartBars, findTimeframeViewCursor, remapReplayDrawingEdits, remapReplayDrawingPoints } from "../../../lib/timeframeView";

type ReviewChartInstrument = {
  id: string;
  symbol: string;
  name: string;
  market: string;
  timezone: string;
  pricePrecision: number;
};

function drawingsEqual(left: PersistedDrawing[], right: PersistedDrawing[]) {
  return left === right || JSON.stringify(left) === JSON.stringify(right);
}

type ReviewChartPreviewProps = {
  bars: KLineData[];
  instrument: ReviewChartInstrument;
  displayTimezone: string;
  displayTimezoneLabel: string;
  sourceTimeframe: string;
  dataIndexOffset: number;
  movingAverageSettings: MovingAverageSettings;
  macdSettings: MacdSettings;
  atrSettings: AtrSettings;
  initialDrawings: PersistedDrawing[];
  tradeMarkers: TradeMarker[];
  decisionMarkers: DecisionMarker[];
  evidenceTime?: number;
  evidenceTradeId?: string;
  onTradeSelect: (id?: string) => void;
  decisionRecords?: DecisionRecord[]; selectedDecisionId?: string; onDecisionSelect?: (id: string) => void; focusNonce?: number;
  decisionTradeLinks?: ReadonlyMap<string, readonly string[]>;
  hiddenChartMarkers: readonly ChartMarkerCategory[];
  onChartMarkersChange: (hidden: readonly ChartMarkerCategory[]) => void;
  corporateActionMarkers?: CorporateActionMarker[];
  onCorporateActionSelect?: (id: string) => void;
  loading?: boolean;
  error?: string;
  corporateActionsError?: string;
};

export function ReviewChartPreview({
  bars: sourceBars,
  instrument,
  displayTimezone,
  displayTimezoneLabel,
  sourceTimeframe,
  dataIndexOffset: sourceOffset,
  movingAverageSettings,
  macdSettings,
  atrSettings,
  initialDrawings,
  tradeMarkers: sourceTradeMarkers,
  decisionMarkers,
  evidenceTime, evidenceTradeId, onTradeSelect, decisionRecords = [], selectedDecisionId = '', onDecisionSelect = () => undefined, focusNonce,
  decisionTradeLinks,
  hiddenChartMarkers, onChartMarkersChange,
  corporateActionMarkers: sourceCorporateActionMarkers = [],
  onCorporateActionSelect = () => undefined,
  loading = false,
  error = "",
  corporateActionsError = "",
}: ReviewChartPreviewProps) {
  const [selectedTimeframe, setSelectedTimeframe] = useState<TimeframeId | null>(null);
  const timeframe = selectedTimeframe ?? sourceTimeframe;
  const availableTimeframes = TIMEFRAME_IDS.filter(item => item === sourceTimeframe || canAggregateTimeframe(sourceTimeframe, item));
  const bars = useMemo(() => selectedTimeframe
    ? aggregateReplayChartBars(sourceBars, selectedTimeframe, instrument)
    : sourceBars, [instrument, selectedTimeframe, sourceBars]);
  const dataIndexOffset = selectedTimeframe ? 0 : sourceOffset;
  const cutoffTimestamp = sourceBars.at(-1)?.timestamp ?? 0;
  const tradeMarkers = useMemo(() => {
    if (!selectedTimeframe) return sourceTradeMarkers;
    const plotTimestamp = (timestamp: number | undefined) => timestamp == null || timestamp < sourceBars[0]?.timestamp
      ? undefined : bars[findTimeframeViewCursor(bars, timestamp)]?.timestamp;
    return sourceTradeMarkers.map(marker => ({
      ...marker,
      entryPlotTimestamp: plotTimestamp(marker.entryTimestamp),
      exitPlotTimestamp: plotTimestamp(marker.exitTimestamp),
    }));
  }, [bars, selectedTimeframe, sourceBars, sourceTradeMarkers]);
  const corporateActionMarkers = useMemo(() => selectedTimeframe
    ? sourceCorporateActionMarkers.flatMap(marker => {
      const bar = bars[findTimeframeViewCursor(bars, marker.barTimestamp)];
      return bar ? [{ ...marker, barTimestamp: bar.timestamp, price: bar.low }] : [];
    })
    : sourceCorporateActionMarkers, [bars, selectedTimeframe, sourceCorporateActionMarkers]);
  const atrLegend = useMemo(() => atrSettings.enabled ? formatAtrLegend(atrSettings, bars, instrument.pricePrecision) : undefined,
    [atrSettings, bars, instrument.pricePrecision]);
  const selectedTradeId = evidenceTradeId && tradeMarkers.some(trade => trade.id === evidenceTradeId)
    ? evidenceTradeId : undefined;
  const evidenceBar = useMemo(() => evidenceTime == null ? undefined
    : bars[findTimeframeViewCursor(bars, evidenceTime)], [bars, evidenceTime]);
  const selectedIds = useMemo(() => {
    const linked = selectedTradeId ? decisionTradeLinks?.get(selectedTradeId) ?? [] : [];
    return selectedDecisionId && !linked.includes(selectedDecisionId) ? [...linked, selectedDecisionId] : linked;
  }, [decisionTradeLinks, selectedDecisionId, selectedTradeId]);
  const selectedDecisions = decisionRecords.filter(record => record.id === selectedDecisionId && record.barTimestamp <= cutoffTimestamp);
  const planChart = useMemo(() => decisionChartView(decisionRecords, bars, {
    selectedId: selectedDecisionId, currentTimestamp: cutoffTimestamp, periodMs: timeframeLookbackMs(timeframe) ?? undefined,
  }), [bars, cutoffTimestamp, decisionRecords, selectedDecisionId, timeframe]);
  const [selectedCorporateActionId, setSelectedCorporateActionId] = useState("");
  const selectedCorporateAction = corporateActionMarkers.find(action => action.id === selectedCorporateActionId);
  const [drawingRequest, setDrawingRequest] = useState<DrawingRequest>(null);
  const [clearNonce, setClearNonce] = useState(0);
  const [drawingsRestoreNonce, setDrawingsRestoreNonce] = useState(0);
  const [drawings, setDrawings] = useState<PersistedDrawing[]>(initialDrawings);
  const [drawingUndoStack, setDrawingUndoStack] = useState<PersistedDrawing[][]>([]);
  const [drawingRedoStack, setDrawingRedoStack] = useState<PersistedDrawing[][]>([]);
  const [drawingGroupOpen, setDrawingGroupOpen] = useState("");
  const [groupDrawingTools, setGroupDrawingTools] = useState<Record<string, string>>(defaultDrawingTools);
  const [drawingMagnetMode, setDrawingMagnetMode] = useState<"normal" | "weak_magnet" | "strong_magnet">("normal");
  const [drawingColor, setDrawingColor] = useState("#2962ff");
  const [drawingLineWidth, setDrawingLineWidth] = useState(2);
  const [keepDrawing, setKeepDrawing] = useState(true);
  const [selectedDrawingId, setSelectedDrawingId] = useState("");
  const [drawingObjectsOpen, setDrawingObjectsOpen] = useState(false);
  const [drawingTextTool, setDrawingTextTool] = useState<DrawingTool | null>(null);
  const [drawingText, setDrawingText] = useState("");
  const chartDrawings = useMemo(() => selectedTimeframe ? drawings.map(drawing => (
    remapReplayDrawingPoints(drawing, sourceBars, bars, sourceOffset)
  )) : drawings, [bars, drawings, selectedTimeframe, sourceBars, sourceOffset]);

  const changeTimeframe = (next: string) => {
    if (next === timeframe || !isSupportedTimeframe(next)) return;
    setDrawingRequest(null);
    setDrawingGroupOpen("");
    setDrawingTextTool(null);
    setSelectedTimeframe(next === sourceTimeframe ? null : next);
  };

  const handleDrawingsChange = (nextDrawings: PersistedDrawing[]) => {
    if (drawingsEqual(drawings, nextDrawings)) return;
    setDrawingUndoStack((history) => [...history, drawings].slice(-60));
    setDrawingRedoStack([]);
    setDrawings(nextDrawings);
    if (selectedDrawingId && !nextDrawings.some((drawing) => drawing.id === selectedDrawingId)) {
      setSelectedDrawingId("");
    }
  };

  const beginDrawing = (tool: DrawingTool) => {
    setDrawingGroupOpen("");
    setSelectedDrawingId("");
    if (drawingRequiresContentBeforePlacement(tool.name)) {
      setDrawingText("");
      setDrawingRequest(null);
      setDrawingTextTool(tool);
      return;
    }
    setDrawingTextTool(null);
    setDrawingRequest(request => createDrawingRequest(tool, (request?.nonce ?? 0) + 1, drawingMagnetMode, drawingColor, drawingLineWidth));
  };

  const beginTextDrawing = () => {
    const text = drawingText.trim();
    if (!text || !drawingTextTool) return;
    setDrawingTextTool(null);
    setDrawingText("");
    setSelectedDrawingId("");
    setDrawingRequest(request => createDrawingRequest(drawingTextTool, (request?.nonce ?? 0) + 1, drawingMagnetMode, drawingColor, drawingLineWidth, text));
  };

  const updateDrawing = (drawingId: string, updates: Partial<PersistedDrawing>) => {
    const nextDrawings = drawings.map((drawing) => drawing.id === drawingId ? { ...drawing, ...updates } : drawing);
    handleDrawingsChange(nextDrawings);
    setDrawingsRestoreNonce((nonce) => nonce + 1);
  };

  const removeDrawing = (drawingId: string) => {
    handleDrawingsChange(drawings.filter((drawing) => drawing.id !== drawingId));
    setSelectedDrawingId("");
    setDrawingsRestoreNonce((nonce) => nonce + 1);
  };

  const undoDrawing = () => {
    const previous = drawingUndoStack.at(-1);
    if (!previous) return;
    setDrawingUndoStack((history) => history.slice(0, -1));
    setDrawingRedoStack((history) => [...history, drawings].slice(-60));
    setDrawings(previous);
    setDrawingsRestoreNonce((nonce) => nonce + 1);
  };

  const redoDrawing = () => {
    const next = drawingRedoStack.at(-1);
    if (!next) return;
    setDrawingRedoStack((history) => history.slice(0, -1));
    setDrawingUndoStack((history) => [...history, drawings].slice(-60));
    setDrawings(next);
    setDrawingsRestoreNonce((nonce) => nonce + 1);
  };

  const selectedDrawing = drawings.find((drawing) => drawing.id === selectedDrawingId) ?? null;

  return (
    <article className="review-chart-card" aria-label="训练图表预览">
      <header className="review-chart-preview-head">
        <div>
          <span className="section-label">训练图表预览</span>
          <strong>{instrument.symbol}</strong>
          <small>{instrument.name}</small>
        </div>
        <ChartTimeframePicker value={timeframe} available={availableTimeframes}
          disabled={loading || !sourceBars.length} onChange={changeTimeframe} />
        <ChartMarkerFilter hidden={hiddenChartMarkers} onChange={onChartMarkersChange} scope="review" />
      </header>

      <div className="review-chart-area">
        <ChartDrawingRail className="drawing-rail review-drawing-rail" description="绘图仅保留在本次复盘" disabled={loading || !bars.length}
          cursorActive={!drawingRequest && !drawingTextTool}
          onCursor={() => { setDrawingRequest(null); setDrawingTextTool(null); setSelectedDrawingId(""); setDrawingGroupOpen(""); }}
          activeTool={drawingRequest?.name} groupTools={groupDrawingTools} openGroup={drawingGroupOpen} onOpenGroup={setDrawingGroupOpen}
          onSelectTool={beginDrawing} onGroupTool={(group, tool) => setGroupDrawingTools(current => ({ ...current, [group]: tool }))}
          magnetMode={drawingMagnetMode} onMagnetMode={setDrawingMagnetMode} keepDrawing={keepDrawing} onKeepDrawing={setKeepDrawing} canUndo={!!drawingUndoStack.length} canRedo={!!drawingRedoStack.length}
          onUndo={undoDrawing} onRedo={redoDrawing} objectsOpen={drawingObjectsOpen} onObjects={() => setDrawingObjectsOpen(open => !open)}
          onClear={() => { handleDrawingsChange([]); setSelectedDrawingId(""); setClearNonce(nonce => nonce + 1); }} />
        {drawingTextTool && <ChartDrawingTextEditor tool={drawingTextTool} value={drawingText} onChange={setDrawingText}
          onPlace={beginTextDrawing} onCancel={() => setDrawingTextTool(null)} />}
        {selectedDrawing && !hiddenChartMarkers.includes(drawingMarkerCategory(selectedDrawing.name)) && <DrawingPropertyBar
          key={selectedDrawing.id} drawing={selectedDrawing} defaultColor={drawingColor} defaultWidth={drawingLineWidth}
          onUpdate={changes => updateDrawing(selectedDrawing.id, changes)}
          onVisual={(styles, color, width) => {
            setDrawingColor(color);
            if (width > 0) setDrawingLineWidth(width);
            setDrawingRequest(request => request?.name === selectedDrawing.name ? { ...request, styles } : request);
          }}
          onDelete={() => removeDrawing(selectedDrawing.id)} onClose={() => setSelectedDrawingId("")} />}
        {drawingObjectsOpen && <DrawingObjectPanel drawings={drawings} selectedId={selectedDrawingId} onSelect={setSelectedDrawingId}
          onUpdate={updateDrawing} onDelete={removeDrawing} onClose={() => setDrawingObjectsOpen(false)} />}

        <div className="review-chart-wrap">
          <KLineReplayChart
            bars={bars}
            volumeSourceBars={selectedTimeframe ? sourceBars : undefined}
            dataIndexOffset={dataIndexOffset}
            symbol={instrument.symbol}
            timezone={displayTimezone}
            timeframe={timeframe}
            pricePrecision={instrument.pricePrecision}
            movingAverageSettings={movingAverageSettings}
            macdSettings={macdSettings}
            atrLegend={atrLegend}
            drawingRequest={drawingRequest} keepDrawing={keepDrawing}
            onDrawingCancel={() => setDrawingRequest(null)}
            onDrawingPreparationCancel={drawingTextTool ? () => setDrawingTextTool(null) : undefined}
            clearNonce={clearNonce}
            tradeMarkers={tradeMarkers}
            decisionMarkers={decisionRecords.length ? planChart.markers : decisionMarkers}
            decisionContext={{ records: decisionRecords, selectedIds, tradePlans: decisionTradeLinks, selectedTradeKey: selectedTradeId, keepUnlinked: true }}
            onTradeSelect={id => onTradeSelect(id)}
            decisionCards={selectedDecisions.map(record => ({ id: record.id, content: <DecisionDetails record={record} planLabel={planChart.markers.find(marker => marker.id === record.id)?.label}
              dateLabel={timestamp => new Date(timestamp).toLocaleString('zh-CN', { timeZone: displayTimezone, hour12: false })}
              priceLabel={price => price.toFixed(instrument.pricePrecision)}
              onClose={() => onDecisionSelect('')} onLocate={() => onDecisionSelect(record.id)} /> }))}
            corporateActionMarkers={corporateActionMarkers}
            protectionLines={planChart.protectionLines}
            hiddenChartMarkers={hiddenChartMarkers}
            focusTimestamp={evidenceBar?.timestamp ?? planChart.markers.find(marker => marker.id === selectedDecisionId)?.timestamp} focusNonce={focusNonce}
            inspectedTradeId={selectedTradeId}
            onTradeInspectionClose={() => onTradeSelect()}
            focusTradeId={evidenceTime == null && !selectedDecisionId ? selectedTradeId : undefined}
            priceSelectionMode={null}
            drawings={chartDrawings}
            selectedDrawingId={selectedDrawingId}
            drawingsRestoreNonce={drawingsRestoreNonce}
            hideDate={false}
            hidePrice={false}
            enableCandleContextMenu={false}
            onDecisionSelect={onDecisionSelect}
      onCorporateActionSelect={(id) => {
        setSelectedCorporateActionId(id);
        onCorporateActionSelect(id);
      }}
            onProtectionPriceSelect={() => undefined}
            onProtectionLineMove={() => false}
            onCandleContextMenu={() => undefined}
            onDrawingsChange={next => handleDrawingsChange(selectedTimeframe
              ? remapReplayDrawingEdits(next, drawings, chartDrawings, bars, sourceBars, sourceOffset)
              : next)}
            onDrawingSelect={(id) => setSelectedDrawingId(id ?? "")}
          />
          {!loading && error && <div className="review-chart-state error" role="alert">{error}</div>}
          {!loading && !error && !bars.length && <div className="review-chart-state">暂无可预览的 K 线</div>}
          {!hiddenChartMarkers.includes("corporateActions") && selectedCorporateAction && (
            <div className="corporate-action-card" role="status">
              <div><span>权息事件 · {selectedCorporateAction.label}</span><strong>{selectedCorporateAction.date}</strong></div>
              <p>{selectedCorporateAction.description}</p>
            </div>
          )}
          <div className="review-chart-watermark">REVIEW · READ ONLY · {displayTimezoneLabel}</div>
        </div>
      </div>
      {!loading && corporateActionsError && <p role="alert" className="rule-notice">{corporateActionsError}</p>}
    </article>
  );
}
