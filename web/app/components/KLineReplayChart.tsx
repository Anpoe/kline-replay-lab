"use client";

import { floatingBars } from "./floatingBars";
import { chartShiftPlacement, includePriceBounds, isCandleInViewport, tradeViewportPlacement } from "../lib/chartViewport.mjs";
import { incrementalBarUpdates } from "../lib/chartBarUpdates.mjs";
import { interpolatedDrawingIndex, interpolatedDrawingTimestamp } from "../lib/timeframeView.ts";
import { measuredMoveOverlay } from "../lib/measuredMove.ts";
import { rectangleControlPoints, rectangleOverlay } from "../lib/rectangleDrawing";
import { extraDrawingOverlays } from "../lib/drawingOverlays";
import { variableDrawingAnchors } from "../lib/drawingGeometry";
import { annotationDraftResult, annotationLabelPoint, annotationText, editingChartText } from "../lib/drawingAnnotations";
import { annotationNeedsShapeHandles, editDrawingTextOnChart, isArrowAnnotation, usesFreeAnnotationPosition } from "../lib/drawingCatalog";
import { ChartInlineDrawingEditor } from "./ChartInlineDrawingEditor";
import { DrawingSettings } from "./DrawingSettings";
import { ChartDrawingObjectMenu, type DrawingObjectAction } from "./ChartDrawingObjectMenu";
import { completeVariableDrawing, constrainDrawingAngle, cutDrawingStroke, enableFreeAnnotationMovement, isVariableDrawing, keepDistantChartClicksIndependent, keepDistantChartTapsIndependent, placeFreeAnnotationPoint, replayDroppedDrawingClick, resetChartClickPair, unfinishedDrawing, type DrawingPointerDown } from "../lib/chartDrawingGestures";
import { drawingPositionSizing, isDirectionPosition, readDrawingOptions } from "../lib/drawingOptions";
import { automaticPosition, normalizePositionDrawing, positionDrawingBounds, positionPointIndices } from "../lib/positionDrawing";
import { installDrawingLayers, drawingFront } from "../lib/chartDrawingLayers";
import { chartLinkIndex, drawingTradeKeys, type TradePlans } from "../lib/drawingTradeLinks";
import type { DrawingTradeSelection } from "./useDrawingTradePicker";
import { decisionDrawingPlanIds, decisionTradeChartView, type DecisionRecord } from "../lib/decisionWorkflow";
import { ChartDecisionCards, type DecisionChartCard } from "./ChartDecisionCards";
import { drawingTextAppearance } from "../lib/drawingFigures";
import { chartTextBoxStyle, finishChartTextBoxResize, moveChartTextBoxResize, startChartTextBoxResize } from "../lib/drawingTextBox";
import { setDrawingVolumeBars } from "../lib/drawingAnalysis";
import { createUuid } from "../lib/uuid";
import { drawingImageFigure } from "../lib/drawingImage";
import { drawingStrokePattern } from "../lib/drawingStyles";
import { applyDrawingAppearance, highlightChartDrawings, isChartDrawingSelected } from "../lib/drawingSelection";
import { drawingZoomReference, shareDrawingZoomReferences, type DrawingZoomReference } from "../lib/drawingZoom";
import { captureChartViewport, readReplayChartViewport, resetChartPriceRange, restoreReplayChartAnchor, restoreReplayChartPriceRange, saveReplayChartViewport, type ReplayChartViewport } from "../lib/replayChartViewport";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { EconomicCalendar } from "./EconomicCalendar";
import type { CandleTooltipStyle, Chart, Crosshair, IndicatorDrawCallback, KLineData, Overlay, OverlayCreate, OverlayEvent, OverlayFigure, OverlayTemplate, Period, Point } from "klinecharts";
import { calculateEmaSeries, type AtrLegend, type MacdSettings, type MovingAverageSettings } from "../lib/chartIndicators";
import { emaOrderPrice, type EmaOrderBand } from "../lib/emaOrders";
import { protectionLineText, type ProtectionLine, type ProtectionPriceKind } from "../lib/tradeProtection";
import type { TimeframeId } from "../lib/timeframeCatalog";
import type { CorporateActionMarker } from "../lib/corporateActions";
import type { ShortcutSettings } from "../lib/keyboardShortcuts";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";
import { ChartTradingMenu, type ChartTradingAdapter, type ChartTradingTarget, type PendingOrderCancellation } from "./ChartTradingMenu";
import { pendingOrderIdsAtPrice, protectionKindAtPrice } from "../lib/chartTrading";
import { drawingMarkerCategory, noHiddenChartMarkers, protectionMarkerCategory, type ChartMarkerCategory } from "../lib/chartMarkerVisibility.mjs";

export type { ProtectionLine, ProtectionPriceKind } from "../lib/tradeProtection";

export type PriceSelectionMode = ProtectionPriceKind | "entry-trigger";

export type DrawingRequest = {
  name: string;
  nonce: number;
  mode?: "normal" | "weak_magnet" | "strong_magnet";
  styles?: unknown;
  extendData?: unknown;
} | null;

export type PersistedDrawing = {
  id: string;
  name: string;
  paneId: string;
  points: Array<Partial<Point>>;
  lock: boolean;
  visible: boolean;
  zLevel: number;
  mode: "normal" | "weak_magnet" | "strong_magnet";
  styles?: unknown;
  extendData?: unknown;
};

export type TradeMarker = {
  tradeKey?: string;
  linkBadge?: string;
  id: string;
  side: "long" | "short";
  qty: number;
  entryQty?: number;
  entryPrice: number;
  entryTimestamp: number;
  exitPrice?: number;
  exitTimestamp?: number;
  realizedPnl?: number;
  hovered?: boolean;
  entryPlotTimestamp?: number;
  exitPlotTimestamp?: number;
  eventKind?: "entry" | "exit";
  clickable?: boolean;
};

export type DecisionMarker = {
  id: string;
  timestamp: number;
  price: number;
  label: string;
  hovered?: boolean;
};

export type CandleContextTarget = {
  dataIndex: number;
  timestamp: number;
  referencePrice: number;
};

type TradeOverlayData = TradeMarker;
type DecisionOverlayData = DecisionMarker & { onSelect?: (id: string) => void };
type CorporateActionOverlayData = CorporateActionMarker & { onSelect?: (id: string) => void };

const USER_DRAWING_GROUP = "user-drawings";
const EMPTY_MARKERS: never[] = [];
const TRADE_MARKER_GROUP = "trade-markers";
const DECISION_MARKER_GROUP = "decision-markers";
const CORPORATE_ACTION_GROUP = "corporate-action-markers";
const PROTECTION_LINE_GROUP = "protection-lines";
const MOBILE_CHART_QUERY = "(max-width: 600px)";
const MOBILE_REPLAY_BAR_SPACE = 8;
const DESKTOP_REPLAY_BAR_SPACE = 16;
const WHEEL_ZOOM_BASE = 1.1;
const PRICE_INDICATOR_PANE = "candle_pane";
const ATR_LEGEND_INDICATOR = "trainingAtrLegend";
const PRICE_INDICATOR_STYLES = {
  MA: ["#f2a93b", "#8f6ee8", "#2f80ed", "#20c997", "#ef6a68", "#e1c57f"],
  EMA: ["#ff7a45", "#b37feb", "#36cfc9", "#73d13d", "#ff85c0", "#69c0ff"],
} as const;

const EMA_ORDER_EDGE = "emaOrderEdge";

const calculateChartEma = (bars: KLineData[], indicator: { calcParams: unknown[]; extendData: unknown }) => {
  const series = calculateEmaSeries(bars, indicator.calcParams as number[]);
  const band = indicator.extendData as EmaOrderBand | undefined;
  if (!band) return series;
  const line = indicator.calcParams.indexOf(band.period);
  if (line < 0) return series;
  const key = `ema${line + 1}`;
  for (let index = band.period - 1; index < series.length; index += 1) {
    if (band.endTimestamp != null && bars[index].timestamp > band.endTimestamp) break;
    const target = emaOrderPrice(series[index][key], band.priceOffset, band.tick, band.precision);
    if (target != null) series[index][EMA_ORDER_EDGE] = target;
  }
  return series;
};

function chartEmaFigures(periods: readonly number[], band?: EmaOrderBand) {
  const lines: { key: string; title?: string; type?: string }[] = periods.map((period, index) => ({ key: `ema${index + 1}`, title: `EMA${period}: `, type: "line" }));
  // The edge participates in the visible price range. The custom draw paints it without adding an indicator legend.
  if (band) lines.push({ key: EMA_ORDER_EDGE });
  return lines;
}

const drawEmaOrderBand: IndicatorDrawCallback<unknown, unknown, unknown> = ({ ctx, chart, indicator, xAxis, yAxis }) => {
  const band = indicator.extendData as EmaOrderBand | undefined;
  if (!band) return false;
  const line = indicator.calcParams.indexOf(band.period);
  if (line < 0) return false;
  const { from, to } = chart.getVisibleRange();
  const key = `ema${line + 1}`;
  const points = [];
  for (let index = Math.max(0, from - 1); index < Math.min(to + 1, indicator.result.length); index += 1) {
    const row = indicator.result[index] as Record<string, number> | undefined;
    const target = row?.[EMA_ORDER_EDGE];
    if (row && target != null) points.push({ x: xAxis.convertToPixel(index), y: yAxis.convertToPixel(row[key]), edge: yAxis.convertToPixel(target) });
  }
  if (!points.length) return false;
  if (points.length === 1) points.push({ ...points[0], x: points[0].x + 3 });
  ctx.save();
  ctx.fillStyle = "rgba(218, 249, 102, .26)";
  ctx.strokeStyle = "rgba(218, 249, 102, .62)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  points.forEach(({ x, edge }, index) => index === 0 ? ctx.moveTo(x, edge) : ctx.lineTo(x, edge));
  ctx.stroke();
  for (let index = points.length - 1; index >= 0; index -= 1) ctx.lineTo(points[index].x, points[index].y);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return false;
};

function syncMovingAverageIndicators(chart: Chart, settings: MovingAverageSettings, emaOrderBand?: EmaOrderBand) {
  (["MA", "EMA"] as const).forEach((name) => {
    const config = name === "MA" ? settings.ma : settings.ema;
    const existing = chart.getIndicators({ paneId: PRICE_INDICATOR_PANE, name });
    if (!config.enabled) {
      if (existing.length) chart.removeIndicator({ paneId: PRICE_INDICATOR_PANE, name });
      return;
    }

    const override = {
      name,
      paneId: PRICE_INDICATOR_PANE,
      calcParams: config.periods,
      ...(name === "EMA" ? { calc: calculateChartEma, draw: drawEmaOrderBand, extendData: emaOrderBand ?? null, figures: chartEmaFigures(config.periods, emaOrderBand) } : {}),
      styles: {
        lines: PRICE_INDICATOR_STYLES[name].map((color) => ({ color, size: 1.2 })),
      },
    };
    if (existing.length) chart.overrideIndicator(override);
    else chart.createIndicator(override, true);
  });
}

function syncMacdIndicator(chart: Chart, settings: MacdSettings) {
  const existing = chart.getIndicators({ name: "MACD" });
  if (!settings.enabled) {
    if (existing.length) chart.removeIndicator({ name: "MACD" });
    return;
  }
  if (existing.length) {
    chart.overrideIndicator({ id: existing[0].id, name: "MACD", calcParams: settings.periods });
  } else {
    chart.createIndicator({ name: "MACD", calcParams: settings.periods }, false);
  }
}

function syncAtrLegend(chart: Chart, legend: AtrLegend | undefined) {
  const filter = { name: ATR_LEGEND_INDICATOR, paneId: PRICE_INDICATOR_PANE };
  const [existing] = chart.getIndicators(filter);
  if (!legend) {
    if (existing) chart.removeIndicator(filter);
    return;
  }
  const settings = {
    ...filter,
    calcParams: [legend.period],
    extendData: legend.reading,
  };
  if (existing) {
    if (existing.calcParams[0] !== legend.period || existing.extendData !== legend.reading) {
      chart.overrideIndicator(settings);
    }
  } else {
    chart.createIndicator(settings, true);
  }
}
let tradeOverlayRegistered = false;
let decisionOverlayRegistered = false;
let trainingDrawingOverlaysRegistered = false;
let protectionLineOverlayRegistered = false;
let candleCountdownOverlayRegistered = false;
type FigureStyleBag = {
  line?: { color?: string; size?: number; style?: string; dashedValue?: number[] };
  rect?: {
    color?: string;
    borderColor?: string;
    borderSize?: number;
    borderStyle?: string;
    borderDashedValue?: number[];
  };
  text?: { color?: string; size?: number };
};

type LegacyCandleTooltipStyle = Partial<CandleTooltipStyle> & {
  text: { color: string };
};

type OverlayIgnoreEvent =
  | "onClick"
  | "onDoubleClick"
  | "onRightClick"
  | "onPressedMoveStart"
  | "onPressedMoving"
  | "onPressedMoveEnd"
  | "onSelected"
  | "onDeselected";

const overlayIgnoreEvents: OverlayIgnoreEvent[] = [
  "onClick",
  "onDoubleClick",
  "onRightClick",
  "onPressedMoveStart",
  "onPressedMoving",
  "onPressedMoveEnd",
  "onSelected",
  "onDeselected",
];
const overlayHoverIgnoreEvents: OverlayIgnoreEvent[] = [
  "onDoubleClick",
  "onRightClick",
  "onPressedMoveStart",
  "onPressedMoving",
  "onPressedMoveEnd",
];

function ensureTrainingDrawingOverlays(registerOverlay: (template: OverlayTemplate) => void) {
  if (trainingDrawingOverlaysRegistered) return;

  registerOverlay(measuredMoveOverlay);

  registerOverlay(rectangleOverlay);
  extraDrawingOverlays.forEach(registerOverlay);

  const registerPositionOverlay = (name: string, direction: "long" | "short" | "auto") => {
    registerOverlay({
      name,
      totalStep: 4,
      needDefaultPointFigure: true,
      needDefaultXAxisFigure: true,
      needDefaultYAxisFigure: true,
      createPointFigures: ({ chart, overlay, coordinates }) => {
        const indices = positionPointIndices(overlay.extendData);
        const band = direction === "auto" && indices.stop === 1
          ? automaticPosition(Number(overlay.points[0]?.value), Number(overlay.points[1]?.value), overlay.points[2]?.value)
          : null;
        const entryIndex = band?.swap ? 1 : 0;
        const stopIndex = band?.swap ? 0 : indices.stop;
        const entryPoint = coordinates[entryIndex];
        const targetPoint = coordinates[indices.target];
        const stopPoint = coordinates[stopIndex];
        if (!entryPoint || (!targetPoint && !stopPoint)) return [];
        const entryValue = Number(overlay.points[entryIndex]?.value ?? 0);
        const rawTargetValue = Number(overlay.points[indices.target]?.value ?? entryValue);
        const rawStopValue = Number(overlay.points[stopIndex]?.value ?? entryValue);
        const resolvedDirection = direction !== "auto" ? direction
          : band ? band.direction
          : rawTargetValue >= entryValue ? "long" : "short";
        const targetDistance = Math.abs(rawTargetValue - entryValue);
        const stopDistance = Math.abs(rawStopValue - entryValue);
        const targetValue = resolvedDirection === "long" ? entryValue + targetDistance : entryValue - targetDistance;
        const keepRawStop = direction === "auto";
        const stopValue = keepRawStop
          ? rawStopValue
          : resolvedDirection === "long" ? entryValue - stopDistance : entryValue + stopDistance;
        const visualTargetPoint = {
          ...(targetPoint ?? entryPoint),
          y: resolvedDirection === "long"
            ? entryPoint.y - Math.abs((targetPoint ?? entryPoint).y - entryPoint.y)
            : entryPoint.y + Math.abs((targetPoint ?? entryPoint).y - entryPoint.y),
        };
        const visualStopPoint = !stopPoint ? undefined : keepRawStop ? stopPoint : {
          ...stopPoint,
          y: resolvedDirection === "long"
            ? entryPoint.y + Math.abs(stopPoint.y - entryPoint.y)
            : entryPoint.y - Math.abs(stopPoint.y - entryPoint.y),
        };
        const { leftX, rightX, width } = positionDrawingBounds(entryPoint.x, stopPoint?.x, targetPoint?.x);
        const styles = (overlay.styles ?? {}) as FigureStyleBag;
        const accent = styles.line?.color ?? "#2962ff";
        const lineSize = styles.line?.size ?? 1;
        const positionData = overlay.extendData && typeof overlay.extendData === "object"
          ? overlay.extendData as Record<string, unknown>
          : {};
        const options = readDrawingOptions(positionData);
        const labelsVisible = positionData.hovered === true || options.alwaysShowStats === true || isChartDrawingSelected(chart, overlay.id);
        const figures: OverlayFigure[] = [
          {
            type: "rect",
            attrs: {
              x: leftX,
              y: Math.min(entryPoint.y, visualTargetPoint.y),
              width,
              height: Math.abs(visualTargetPoint.y - entryPoint.y),
            },
            styles: {
              style: "stroke_fill",
              color: "rgba(38, 166, 154, 0.20)",
              borderColor: "rgba(38, 166, 154, 0.88)",
              borderSize: 1,
            },
            ignoreEvent: overlayIgnoreEvents,
          },
          {
            type: "line",
            attrs: { coordinates: [{ x: leftX, y: entryPoint.y }, { x: rightX, y: entryPoint.y }] },
            styles: { style: styles.line?.style ?? "solid", dashedValue: styles.line?.dashedValue, size: lineSize, color: accent },
            ignoreEvent: overlayIgnoreEvents,
          },
        ];

        const reward = resolvedDirection === "long" ? targetValue - entryValue : entryValue - targetValue;
        const rewardPct = entryValue ? (reward / entryValue) * 100 : 0;
        if (!targetPoint || !resolvedDirection) figures.shift();
        else figures.push({
          type: "text",
          attrs: {
            x: rightX - 5,
            y: visualTargetPoint.y,
            text: `目标 ${rewardPct >= 0 ? "+" : ""}${rewardPct.toFixed(2)}%`,
            align: "right",
            baseline: "middle",
          },
          styles: { color: labelsVisible ? "#dff8f0" : "rgba(0, 0, 0, 0)", size: 10, backgroundColor: labelsVisible ? "#168a73" : "rgba(0, 0, 0, 0)", borderRadius: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2 },
          ignoreEvent: overlayIgnoreEvents,
        });

        if (visualStopPoint) {
          figures.push({
            type: "rect",
            attrs: {
              x: leftX,
              y: Math.min(entryPoint.y, visualStopPoint.y),
              width,
              height: Math.abs(visualStopPoint.y - entryPoint.y),
            },
            styles: {
              style: "stroke_fill",
              color: "rgba(239, 83, 80, 0.18)",
              borderColor: "rgba(239, 83, 80, 0.88)",
              borderSize: 1,
            },
            ignoreEvent: overlayIgnoreEvents,
          });
          const risk = !resolvedDirection ? stopDistance : resolvedDirection === "long" ? entryValue - stopValue : stopValue - entryValue;
          const riskPct = entryValue ? (risk / entryValue) * 100 : 0;
          const ratio = risk > 0 ? Math.max(0, reward / risk) : 0;
          const sizing = direction === "auto" ? null : drawingPositionSizing(entryValue, targetValue, stopValue,
            { accountSize: 10000, riskPercent: 1, leverage: 1, ...options });
          figures.push(
            {
              type: "text",
              attrs: {
                x: rightX - 5,
                y: visualStopPoint.y,
                text: `止损 ${riskPct >= 0 ? "-" : "+"}${Math.abs(riskPct).toFixed(2)}%`,
                align: "right",
                baseline: "middle",
              },
              styles: { color: labelsVisible ? "#fff0ef" : "rgba(0, 0, 0, 0)", size: 10, backgroundColor: labelsVisible ? "#b84040" : "rgba(0, 0, 0, 0)", borderRadius: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2 },
              ignoreEvent: overlayIgnoreEvents,
            });
          if (resolvedDirection && targetPoint) figures.push(
            {
              type: "text",
              attrs: {
                x: rightX - 5,
                y: entryPoint.y,
                text: `${resolvedDirection === "long" ? "多" : "空"} · 盈亏比 1:${ratio.toFixed(2)}${sizing ? ` · 数量 ${sizing.quantity} · 风险 ${sizing.risk.toFixed(2)}` : ""}`,
                align: "right",
                baseline: "bottom",
              },
              styles: { color: labelsVisible ? "#ecf3f1" : "rgba(0, 0, 0, 0)", size: 10, backgroundColor: labelsVisible ? "rgba(15, 24, 27, .88)" : "rgba(0, 0, 0, 0)", borderColor: labelsVisible ? accent : "rgba(0, 0, 0, 0)", borderSize: 1, borderRadius: 3, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2 },
              ignoreEvent: overlayIgnoreEvents,
            },
          );
        }
        return figures;
      },
      onMouseEnter: ({ chart, overlay }) => {
        const data = overlay.extendData && typeof overlay.extendData === "object"
          ? overlay.extendData as Record<string, unknown>
          : {};
        if (data.hovered === true) return;
        chart.overrideOverlay({ id: overlay.id, extendData: { ...data, hovered: true } });
      },
      onMouseLeave: ({ chart, overlay }) => {
        const data = overlay.extendData && typeof overlay.extendData === "object"
          ? overlay.extendData as Record<string, unknown>
          : {};
        if (data.hovered !== true) return;
        chart.overrideOverlay({ id: overlay.id, extendData: { ...data, hovered: false } });
      },
    });
  };

  registerPositionOverlay("trainingPosition", "auto");
  registerPositionOverlay("trainingLongPosition", "long");
  registerPositionOverlay("trainingShortPosition", "short");
  registerOverlay({
    name: "trainingTextNote",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates }) => {
      const point = coordinates[0];
      const extendData = overlay.extendData as { text?: string } | null;
      const text = extendData?.text?.trim();
      if (!point || !text) return [];
      const styles = (overlay.styles ?? {}) as FigureStyleBag;
      const options = readDrawingOptions(overlay.extendData);
      return [{
        type: "text",
        attrs: { x: point.x + 7, y: point.y - 7, text, align: "left", baseline: "bottom" },
        styles: {
          size: styles.text?.size ?? 12,
          weight: 600,
          ...drawingTextAppearance(options, styles.text?.color ?? styles.line?.color ?? "#dce9e6"),
        },
        ignoreEvent: overlayIgnoreEvents,
      }];
    },
  });
  registerOverlay({
    name: "trainingTextBox",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates }) => {
      const start = coordinates[0];
      const end = coordinates[1];
      const extendData = overlay.extendData as { text?: string } | null;
      const text = extendData?.text?.trim();
      if (!start || !end || !text) return [];

      const styles = (overlay.styles ?? {}) as FigureStyleBag;
      const textColor = styles.text?.color ?? styles.line?.color ?? "#dce9e6";
      const options = readDrawingOptions(overlay.extendData);
      const fontSize = styles.text?.size ?? 18;
      const left = Math.min(start.x, end.x);
      const top = Math.min(start.y, end.y);
      const width = Math.max(36, Math.abs(end.x - start.x));
      const height = Math.max(fontSize + 16, Math.abs(end.y - start.y));
      const lineHeight = Math.max(14, fontSize * 1.35);
      const maxCharacters = Math.max(2, Math.floor((width - 14) / Math.max(5, fontSize * 0.62)));
      const maxLines = Math.max(1, Math.floor((height - 12) / lineHeight));
      const wrappedLines = text.split("\n").flatMap((paragraph) => {
        if (!paragraph) return [""];
        const chunks: string[] = [];
        for (let offset = 0; offset < paragraph.length; offset += maxCharacters) {
          chunks.push(paragraph.slice(offset, offset + maxCharacters));
        }
        return chunks;
      }).slice(0, maxLines);

      const figures: OverlayFigure[] = [];
      wrappedLines.forEach((line, index) => {
        figures.push({
          type: "text",
          attrs: {
            x: left + 7,
            y: top + 6 + index * lineHeight,
            text: line,
            align: "left",
            baseline: "top",
          },
          styles: {
            style: "fill",
            size: fontSize,
            weight: 600,
            family: "Helvetica Neue",
            borderRadius: 0,
            ...drawingTextAppearance(options, textColor),
          },
        });
      });
      return figures;
    },
  });
  trainingDrawingOverlaysRegistered = true;
}

function ensureProtectionLineOverlay(registerOverlay: (template: OverlayTemplate) => void) {
  if (protectionLineOverlayRegistered) return;
  registerOverlay({
    name: "trainingProtectionLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates, bounding }) => {
      const point = coordinates[0];
      const data = overlay.extendData as (ProtectionLine & { hovered?: boolean; strokeColor?: string }) | null;
      if (!point || !data) return [];
      if (data.id.startsWith("current-price:")) return [{
        type: "line",
        attrs: { coordinates: [{ x: 0, y: point.y }, { x: bounding.width, y: point.y }] },
        styles: { color: "rgba(0, 0, 0, 0)", size: 10 },
      }, ...(data.hovered ? [{
        type: "text", attrs: { x: 8, y: point.y - 5, text: data.hint ?? "", align: "left", baseline: "bottom" },
        styles: { color: "#24d6a2", size: 11, backgroundColor: "rgba(8, 16, 18, .82)", paddingLeft: 4, paddingRight: 4 },
      } as OverlayFigure] : [])];
      const stop = data.kind === "stop-loss";
      const color = data.strokeColor || (data.kind === "opening-gap-threshold"
        ? "#e1c57f"
        : data.kind === "entry-trigger" ? "#69c0ff" : stop ? "#ff6b68" : "#24d6a2");
      const { label, estimate } = protectionLineText(data, overlay.points[0]?.value);
      const draft = data.source === "draft";
      const ignoreEvent = draft ? data.movable ? ["onRightClick"] as OverlayIgnoreEvent[] : overlayIgnoreEvents : undefined;
      const stackEstimate = draft && bounding.width < 350;
      const textStyle = { color, size: 11, weight: 650, backgroundColor: "rgba(8, 16, 18, .82)", paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2 };
      return [{
        type: "line",
        attrs: { coordinates: [{ x: 0, y: point.y }, { x: bounding.width, y: point.y }] },
        styles: { color, size: data.stroke?.width ?? (data.source === "position" ? 1.6 : 1.2),
          ...drawingStrokePattern(draft ? "dotted" : "dashed", data.stroke?.width ?? (data.source === "position" ? 1.6 : 1.2)) },
        ignoreEvent,
      }, {
        type: "text",
        attrs: { x: 8, y: point.y - 5, text: data.hovered && data.hint ? `${label} · ${data.hint}` : label, align: "left", baseline: "bottom" },
        styles: textStyle,
        ignoreEvent,
      }, ...(estimate ? [{
        type: "text",
        attrs: {
          x: stackEstimate ? 8 : bounding.width - 8,
          y: stackEstimate ? point.y + 5 : point.y - 5,
          text: estimate,
          align: stackEstimate ? "left" : "right",
          baseline: stackEstimate ? "top" : "bottom",
        },
        styles: textStyle,
        ignoreEvent,
      }] : [])];
    },
    onMouseEnter: ({ chart, overlay }) => {
      const data = overlay.extendData as (ProtectionLine & { hovered?: boolean }) | null;
      if (data?.hint && !data.hovered) chart.overrideOverlay({ id: overlay.id, extendData: { ...data, hovered: true } });
    },
    onMouseLeave: ({ chart, overlay }) => {
      const data = overlay.extendData as (ProtectionLine & { hovered?: boolean }) | null;
      if (data?.hovered) chart.overrideOverlay({ id: overlay.id, extendData: { ...data, hovered: false } });
    },
  });
  protectionLineOverlayRegistered = true;
}

function ensureCandleCountdownOverlay(registerOverlay: (template: OverlayTemplate) => void) {
  if (candleCountdownOverlayRegistered) return;
  registerOverlay({
    name: "liveCandleCountdown", totalStep: 2,
    needDefaultPointFigure: false, needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates, bounding }) => {
      const point = coordinates[0], data = overlay.extendData as { text: string; color: string } | undefined;
      if (!point || !data || point.x < 0 || point.x > bounding.width || point.y < 0 || point.y > bounding.height) return [];
      return [{ type: "text", attrs: {
        x: Math.max(4, Math.min(point.x + 20, bounding.width - Math.max(44, data.text.length * 9))),
        y: Math.max(4, Math.min(point.y + 8, bounding.height - 20)), text: data.text, align: "left", baseline: "top",
      }, styles: { color: data.color, size: 14, weight: 600, backgroundColor: "transparent", borderColor: "transparent", borderSize: 0,
        paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 }, ignoreEvent: overlayIgnoreEvents }];
    },
  });
  candleCountdownOverlayRegistered = true;
}

function syncCandleCountdown(chart: Chart, text: string | null | undefined) {
  const id = "live-candle-countdown", bar = chart.getDataList().at(-1);
  if (!text || !bar) { chart.removeOverlay({ id }); return; }
  const overlay = { id, name: "liveCandleCountdown", groupId: "live-candle-status", paneId: PRICE_INDICATOR_PANE,
    points: [{ timestamp: bar.timestamp, value: bar.close }], lock: true, visible: true,
    extendData: { text, color: getComputedStyle(document.documentElement).getPropertyValue("--accent").trim() } };
  if (chart.getOverlays({ id }).length) chart.overrideOverlay(overlay);
  else chart.createOverlay(overlay);
}

function wheelZoomScale(event: WheelEvent, viewportHeight: number) {
  const delta = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_LINE
    ? 32
    : event.deltaMode === WheelEvent.DOM_DELTA_PAGE
      ? viewportHeight
      : 1);
  const steps = Math.min(2, Math.max(0.25, Math.abs(delta) / 100));
  return Math.pow(WHEEL_ZOOM_BASE, (delta < 0 ? 1 : -1) * steps);
}

function ensureTradeOverlay(registerOverlay: (template: OverlayTemplate<TradeOverlayData>) => void) {
  if (tradeOverlayRegistered) return;
  const template: OverlayTemplate<TradeOverlayData> = {
    name: "tradeLifecycle",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates }) => {
      const trade = overlay.extendData;
      const entry = coordinates[0];
      if (!trade || !entry) return [];

      const isLong = trade.side === "long";
      const entryColor = isLong ? "#36d6a6" : "#ff7b78";
      const tagAlpha = trade.hovered ? "ff" : "86";
      const pointAlpha = trade.hovered ? "ff" : "78";
      const lineAlpha = trade.hovered ? "9a" : "34";
      const ignored = trade.clickable ? overlayIgnoreEvents.filter(event => event !== "onClick") : overlayIgnoreEvents;
      const entryText = trade.eventKind === "exit" ? "平 " + (trade.realizedPnl ?? 0).toFixed(2) : (isLong ? "买" : "卖") + " " + (trade.entryQty ?? trade.qty);
      const figures: OverlayFigure[] = [
        {
          key: "entry-point", type: "circle",
          attrs: { x: entry.x, y: entry.y, r: 4 },
          styles: { style: "stroke_fill", color: "#0c1416", borderColor: entryColor + pointAlpha, borderSize: 2 },
          ignoreEvent: ignored,
        },
        {
          key: "entry-label", type: "text",
          attrs: {
            x: entry.x,
            y: entry.y + (isLong ? 14 : -14),
            text: entryText + (trade.linkBadge ?? ""),
            align: "center",
            baseline: isLong ? "top" : "bottom",
          },
          styles: {
            color: "#07120f" + tagAlpha,
            size: 10,
            weight: 700,
            backgroundColor: entryColor + tagAlpha,
            borderRadius: 4,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 3,
            paddingBottom: 3,
          },
          ignoreEvent: ignored,
        },
      ];

      const exit = coordinates[1];
      if (exit) {
        const pnlValue = trade.realizedPnl;
        const pnlText = pnlValue == null ? "待核验" : (pnlValue >= 0 ? "+" : "") + pnlValue.toFixed(2);
        figures.unshift({
          key: "trade-connector", type: "line",
          attrs: { coordinates: [entry, exit] },
          styles: { ...drawingStrokePattern("dashed"), size: 1, color: "#d6e7e3" + lineAlpha },
          ignoreEvent: ignored,
        });
        figures.push(
          {
            key: "exit-point", type: "circle",
            attrs: { x: exit.x, y: exit.y, r: 4 },
            styles: { style: "stroke_fill", color: "#0c1416", borderColor: "#d9e8e4" + pointAlpha, borderSize: 2 },
            ignoreEvent: ignored,
          },
          {
            key: "exit-label", type: "text",
            attrs: {
              x: exit.x,
              y: exit.y + (isLong ? -14 : 14),
              text: "平 " + pnlText,
              align: "center",
              baseline: isLong ? "bottom" : "top",
            },
            styles: {
              color: "#0b1416" + tagAlpha,
              size: 10,
              weight: 700,
              backgroundColor: "#d9e8e4" + tagAlpha,
              borderRadius: 4,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 3,
              paddingBottom: 3,
            },
            ignoreEvent: ignored,
          },
        );
      }
      return figures;
    },
    onMouseEnter: ({ chart, overlay }) => {
      const trade = overlay.extendData;
      if (!trade || trade.hovered) return;
      chart.overrideOverlay({ id: overlay.id, extendData: { ...trade, hovered: true } });
    },
    onMouseLeave: ({ chart, overlay }) => {
      const trade = overlay.extendData;
      if (!trade || !trade.hovered) return;
      chart.overrideOverlay({ id: overlay.id, extendData: { ...trade, hovered: false } });
    },
  };
  registerOverlay(template);
  tradeOverlayRegistered = true;
}

function ensureDecisionOverlay(registerOverlay: (template: OverlayTemplate<DecisionOverlayData>) => void) {
  if (decisionOverlayRegistered) return;
  registerOverlay({
    name: "decisionSubmission",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates }) => {
      const decision = overlay.extendData;
      const point = coordinates[0];
      if (!decision || !point) return [];
      const alpha = decision.hovered ? "ff" : "82";
      const pointAlpha = decision.hovered ? "ff" : "9a";
      return [
        {
          type: "circle",
          attrs: { x: point.x, y: point.y, r: 4 },
          styles: {
            style: "stroke_fill",
            color: "#0c1416",
            borderColor: "#f1c86a" + pointAlpha,
            borderSize: 2,
          },
          ignoreEvent: overlayHoverIgnoreEvents,
        },
        {
          type: "text",
          attrs: {
            x: point.x,
            y: point.y - 14,
            text: decision.label,
            align: "center",
            baseline: "bottom",
          },
          styles: {
            color: "#181207" + alpha,
            size: 10,
            weight: 700,
            backgroundColor: "#f1c86a" + alpha,
            borderRadius: 4,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 3,
            paddingBottom: 3,
          },
          ignoreEvent: overlayHoverIgnoreEvents,
        },
      ];
    },
    onClick: ({ overlay }) => {
      const decision = overlay.extendData;
      if (decision) decision.onSelect?.(decision.id);
    },
    onMouseEnter: ({ chart, overlay }) => {
      const decision = overlay.extendData;
      if (!decision || decision.hovered) return;
      chart.overrideOverlay({ id: overlay.id, extendData: { ...decision, hovered: true } });
    },
    onMouseLeave: ({ chart, overlay }) => {
      const decision = overlay.extendData;
      if (!decision || !decision.hovered) return;
      chart.overrideOverlay({ id: overlay.id, extendData: { ...decision, hovered: false } });
    },
  });
  decisionOverlayRegistered = true;
}

let corporateActionOverlayRegistered = false;

function ensureCorporateActionOverlay(registerOverlay: (template: OverlayTemplate<CorporateActionOverlayData>) => void) {
  if (corporateActionOverlayRegistered) return;
  registerOverlay({
    name: "corporateActionMarker",
    totalStep: 1,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ overlay, coordinates, bounding }) => {
      const action = overlay.extendData;
      const point = coordinates[0];
      if (!action || !point) return [];
      const markerY = bounding.height - 8;
      return [
        {
          type: "circle",
          attrs: { x: point.x, y: markerY, r: 5 },
          styles: { style: "stroke_fill", color: "#f1c86a", borderColor: "#261d08", borderSize: 2 },
          ignoreEvent: overlayHoverIgnoreEvents,
        },
        {
          type: "text",
          attrs: { x: point.x, y: markerY - 10, text: action.label, align: "center", baseline: "bottom" },
          styles: {
            color: "#1b1508",
            size: 10,
            weight: 800,
            backgroundColor: "#f1c86a",
            borderRadius: 4,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
          },
          ignoreEvent: overlayHoverIgnoreEvents,
        },
      ];
    },
  });
  corporateActionOverlayRegistered = true;
}

function syncTradeMarkers(chart: Chart, tradeMarkers: TradeMarker[], onSelect?: (id: string, event: "entry" | "exit") => void, picking = false) {
  chart.removeOverlay({ groupId: TRADE_MARKER_GROUP });
  tradeMarkers.forEach((trade) => {
    const points = [{ timestamp: trade.entryPlotTimestamp ?? trade.entryTimestamp, value: trade.entryPrice }];
    if (trade.exitTimestamp != null && trade.exitPrice != null) {
      points.push({ timestamp: trade.exitPlotTimestamp ?? trade.exitTimestamp, value: trade.exitPrice });
    }
    chart.createOverlay({
      name: "tradeLifecycle",
      groupId: TRADE_MARKER_GROUP,
      points,
      extendData: { ...trade, clickable: !!onSelect },
      onClick: onSelect ? ({ figure }) => { onSelect(trade.id, trade.eventKind === "exit" || figure?.key?.startsWith("exit") ? "exit" : "entry"); return true; } : undefined,
      lock: true,
      zLevel: picking ? 120 : 30,
    });
  });
}

function tradeMarkerSignature(tradeMarkers: TradeMarker[], selectable: boolean, picking: boolean) {
  return `${selectable}:${picking}:` + tradeMarkers.map((trade) => [
    trade.id, trade.linkBadge,
    trade.side,
    trade.qty,
    trade.entryQty ?? trade.qty,
    trade.entryTimestamp, trade.entryPlotTimestamp, trade.exitPlotTimestamp, trade.eventKind,
    trade.entryPrice,
    trade.exitTimestamp ?? "",
    trade.exitPrice ?? "",
    trade.realizedPnl ?? "",
  ].join(":"))
    .join("|");
}

function syncDecisionMarkers(
  chart: Chart,
  decisionMarkers: DecisionMarker[],
  onDecisionSelect: (id: string) => void,
) {
  chart.removeOverlay({ groupId: DECISION_MARKER_GROUP });
  decisionMarkers.forEach((decision) => {
    chart.createOverlay({
      name: "decisionSubmission",
      groupId: DECISION_MARKER_GROUP,
      points: [{ timestamp: decision.timestamp, value: decision.price }],
      extendData: { ...decision, onSelect: onDecisionSelect },
      lock: true,
      zLevel: 31,
    });
  });
}

function decisionMarkerSignature(decisionMarkers: DecisionMarker[]) {
  return decisionMarkers.map((decision) => [
    decision.id,
    decision.timestamp,
    decision.price,
    decision.label,
  ].join(":"))
    .join("|");
}

function syncProtectionLines(
  chart: Chart,
  protectionLines: ProtectionLine[],
  onMove: (line: ProtectionLine, price: number) => boolean,
  groupId = PROTECTION_LINE_GROUP,
  onContext?: (line: ProtectionLine) => void,
) {
  chart.removeOverlay({ groupId });
  const palette = protectionLines.some(line => line.stroke) ? getComputedStyle(document.documentElement) : null;
  protectionLines.forEach((line) => {
    chart.createOverlay({
      id: `protection:${line.id}`,
      name: "trainingProtectionLine",
      groupId,
      points: [{ timestamp: line.timestamp, value: line.price }],
      extendData: line.stroke ? { ...line, strokeColor: palette?.getPropertyValue(line.stroke.colorVariable).trim() } : line,
      lock: !line.movable,
      needDefaultPointFigure: line.source !== "draft",
      zLevel: line.source === "draft" ? 31 : line.source === "position" ? 30 : 29,
      onRightClick: event => { event.preventDefault?.(); onContext?.(event.overlay.extendData as ProtectionLine); },
      onPressedMoveEnd: ({ chart: eventChart, overlay }) => {
        const nextPrice = Number(overlay.points[0]?.value);
        if (Number.isFinite(nextPrice) && nextPrice > 0 && onMove(line, nextPrice)) return;
        const current = eventChart.getOverlays({ id: overlay.id })[0]?.extendData as ProtectionLine | undefined;
        if (!current) return;
        eventChart.overrideOverlay({
          id: overlay.id,
          points: [{ timestamp: current.timestamp, value: current.price }],
        });
      },
    });
  });
}

function protectionLineSignature(protectionLines: ProtectionLine[]) {
  return protectionLines.map((line) => [
    line.id,
    line.kind,
    line.price,
    line.timestamp,
    line.label,
    line.movable,
    line.stroke?.colorVariable,
    line.stroke?.width,
  ].join(":"))
    .join("|");
}

function pendingProtectionLines(cancellation: PendingOrderCancellation | undefined, timestamp: number | undefined, digits: number): ProtectionLine[] {
  if (!cancellation?.drawLines || timestamp == null) return [];
  return cancellation.orders.flatMap(order => {
    const id = `pending:${cancellation.scope}:${order.id}`;
    const shared = { timestamp, hint: "拖动修改价格，右键管理订单", source: "order" as const, movable: !cancellation.disabled, orderId: order.id };
    const lines: ProtectionLine[] = order.price > 0 ? [{ ...shared, id, kind: "entry-trigger", price: order.price, label: order.label }] : [];
    for (const [kind, price, prefix] of [
      ["stop-loss", order.stopLoss, "SL"],
      ["take-profit", order.takeProfit, "TP"],
    ] as const) {
      if (!price) continue;
      const caption = `${order.label.split(" ")[0]} ${prefix}`;
      lines.push({ ...shared, id: `${id}:${kind}`, kind, price, label: `${caption} · ${price.toFixed(digits)}`,
        estimate: order.estimate && { ...order.estimate, caption } });
    }
    return lines;
  });
}

// This hit area follows the native last-price line. Dragging never moves the quote.
function syncCurrentPriceLine(chart: Chart, line: ProtectionLine | null, onMove: (line: ProtectionLine, price: number) => void, dragging: { current: boolean }) {
  const groupId = "current-price-drag";
  if (!line) { chart.removeOverlay({ groupId }); dragging.current = false; return; }
  const id = `protection:${line.id}`;
  if (chart.getOverlays({ id })[0]) {
    chart.overrideOverlay({ id, extendData: line, ...(!dragging.current ? { points: [{ timestamp: line.timestamp, value: line.price }] } : {}) });
    return;
  }
  chart.removeOverlay({ groupId }); dragging.current = false;
  let dragStartPrice = line.price;
  chart.createOverlay({ id, name: "trainingProtectionLine", groupId, points: [{ timestamp: line.timestamp, value: line.price }],
    extendData: line, lock: false, needDefaultPointFigure: false, zLevel: 28,
    onPressedMoveStart: ({ overlay }) => { dragging.current = true; dragStartPrice = Number(overlay.points[0]?.value); },
    onRightClick: event => event.preventDefault?.(),
    onPressedMoveEnd: ({ chart: eventChart, overlay }) => {
      dragging.current = false;
      const current = eventChart.getOverlays({ id })[0]?.extendData as ProtectionLine | undefined;
      if (!current) return;
      const price = Number(overlay.points[0]?.value);
      eventChart.overrideOverlay({ id, points: [{ timestamp: current.timestamp, value: current.price }] });
      if (Number.isFinite(price) && price > 0 && Math.abs(price - dragStartPrice) > Number.EPSILON * Math.max(1, price)) onMove(current, price);
    },
  });
}

function serializeDrawing(overlay: Overlay, dataIndexOffset: number, visible = overlay.visible): PersistedDrawing {
  const rawExtendData = overlay.extendData ?? undefined;
  const transientKey = ["trainingPosition", "trainingLongPosition", "trainingShortPosition"].includes(overlay.name)
    ? "hovered" : overlay.name === "trainingPin" ? "pinOpen" : null;
  const extendData = transientKey && rawExtendData && typeof rawExtendData === "object"
    ? Object.fromEntries(Object.entries(rawExtendData).filter(([key]) => key !== transientKey)) : rawExtendData;
  return {
    id: overlay.id,
    name: overlay.name,
    paneId: overlay.paneId,
    points: (overlay.name === "trainingRectangle" ? overlay.points.slice(0, 2) : overlay.points).map((point) => ({
      dataIndex: point.dataIndex == null ? undefined : point.dataIndex + dataIndexOffset,
      timestamp: point.timestamp,
      value: point.value,
    })),
    lock: overlay.lock,
    visible,
    zLevel: overlay.zLevel === Number.MAX_SAFE_INTEGER
      ? (overlay as Overlay & { getPrevZLevel?: () => number }).getPrevZLevel?.() ?? 0 : overlay.zLevel,
    mode: overlay.mode,
    // The chart mutates overlay styles and data in place. Undo and save own a snapshot.
    styles: overlay.styles == null ? undefined : structuredClone(overlay.styles),
    extendData: extendData == null ? undefined : structuredClone(extendData),
  };
}

function duplicateUserDrawing(drawing: PersistedDrawing, zLevel: number): PersistedDrawing {
  const copy = { ...structuredClone(drawing), id: createUuid(), zLevel, lock: false };
  if (copy.extendData && typeof copy.extendData === "object") delete (copy.extendData as { linkedTradeKeys?: string[] }).linkedTradeKeys;
  // A copy of the linked plan is an independent measurement.
  if (copy.name === "trainingPosition") {
    const entry = copy.points[0], target = copy.points[positionPointIndices(copy.extendData).target];
    copy.name = Number(target?.value) >= Number(entry?.value) ? "trainingLongPosition" : "trainingShortPosition";
  }
  return copy;
}

function offsetDrawingCopy(drawing: PersistedDrawing, zLevel: number, bars: KLineData[], offset: number) {
  const copy = duplicateUserDrawing(drawing, zLevel);
  copy.points = copy.points.map(point => {
    const index = point.dataIndex == null ? bars.findIndex(bar => bar.timestamp === point.timestamp) : point.dataIndex - offset;
    if (index < 0) return point;
    const shifted = index + 3;
    const timestamp = interpolatedDrawingTimestamp(bars, shifted);
    return { ...point, dataIndex: shifted + offset, timestamp };
  });
  const anchor = copy.extendData as { viewportX?: number; viewportY?: number } | undefined;
  if (anchor?.viewportX != null && anchor.viewportY != null) {
    copy.extendData = { ...anchor, viewportX: Math.min(1, anchor.viewportX + 0.035), viewportY: Math.min(1, anchor.viewportY + 0.035) };
  }
  return copy;
}

type TrainingTextBoxData = Record<string, unknown> & {
  text?: string;
  textBaseWidth?: number;
  textBaseHeight?: number;
  textBaseSize?: number;
};

function positiveNumber(value: unknown) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/**
 * Keep the text size tied to the drawn box. KLineCharts moves the overlay
 * points when a handle is dragged, but it does not resize custom figures for
 * us, so we persist the original box as a baseline and derive a new font size
 * from the new box dimensions after each drag.
 */
function syncTrainingTextBoxScale(chart: Chart, overlay: Overlay, initializeBase = false) {
  if (overlay.name !== "trainingTextBox" || overlay.points.length < 2) return;

  const converted = chart.convertToPixel(overlay.points.map(point => ({
    dataIndex: point.timestamp == null ? point.dataIndex : interpolatedDrawingIndex(chart.getDataList(), point.timestamp),
    value: point.value,
  })), { paneId: overlay.paneId });
  const coordinates = (Array.isArray(converted) ? converted : [converted]) as Array<Partial<{ x: number; y: number }> >;
  const start = coordinates[0];
  const end = coordinates[1];
  if (start?.x == null || start.y == null || end?.x == null || end.y == null) return;

  const width = Math.max(36, Math.abs(end.x - start.x));
  const height = Math.max(24, Math.abs(end.y - start.y));
  const rawStyles = overlay.styles && typeof overlay.styles === "object"
    ? overlay.styles as Record<string, unknown>
    : {};
  const rawTextStyles = rawStyles.text && typeof rawStyles.text === "object"
    ? rawStyles.text as Record<string, unknown>
    : {};
  const currentSize = positiveNumber(rawTextStyles.size) ?? 18;
  const data = overlay.extendData && typeof overlay.extendData === "object"
    ? { ...(overlay.extendData as Record<string, unknown>) } as TrainingTextBoxData
    : {} as TrainingTextBoxData;
  const text = typeof data.text === "string" ? data.text : "";
  const baseSize = positiveNumber(data.textBaseSize);
  const baseWidth = positiveNumber(data.textBaseWidth);
  const baseHeight = positiveNumber(data.textBaseHeight);
  const inferredWidth = Math.max(36, text.length * currentSize * 0.62 + 14);
  const inferredHeight = Math.max(24, currentSize + 16);
  const effectiveBaseWidth = initializeBase ? width : baseWidth ?? inferredWidth;
  const effectiveBaseHeight = initializeBase ? height : baseHeight ?? inferredHeight;
  const effectiveBaseSize = initializeBase ? currentSize : baseSize ?? currentSize;
  const shouldScale = !initializeBase && baseWidth != null && baseHeight != null && baseSize != null;

  let nextSize = currentSize;
  if (shouldScale) {
    const scaleX = width / effectiveBaseWidth;
    const scaleY = height / effectiveBaseHeight;
    const xChanged = Math.abs(width - effectiveBaseWidth) > 0.01;
    const yChanged = Math.abs(height - effectiveBaseHeight) > 0.01;
    const scale = xChanged && yChanged
      ? Math.sqrt(scaleX * scaleY)
      : xChanged ? scaleX : scaleY;
    nextSize = Math.max(10, Math.min(96, effectiveBaseSize * scale));
  }

  const nextStyles = {
    ...rawStyles,
    text: {
      ...rawTextStyles,
      size: nextSize,
      backgroundColor: "transparent",
      borderColor: "transparent",
      borderSize: 0,
      paddingLeft: 0,
      paddingTop: 0,
      paddingRight: 0,
      paddingBottom: 0,
    },
  };
  const nextData: TrainingTextBoxData = {
    ...data,
    textBaseWidth: effectiveBaseWidth,
    textBaseHeight: effectiveBaseHeight,
    textBaseSize: effectiveBaseSize,
  };
  const missingBaseline = baseWidth == null || baseHeight == null || baseSize == null;
  if (initializeBase || missingBaseline || nextSize !== currentSize) {
    chart.overrideOverlay({ id: overlay.id, styles: nextStyles, extendData: nextData });
  }
}

// The chart's layer switch must not change any object's saved visibility.
const temporarilyHiddenDrawings = new WeakSet<Overlay>();
const uncommittedAnnotations = new WeakSet<Overlay>();

type AnnotationEditor = {
  overlay: Overlay;
  text: string;
  x: number;
  y: number;
  size: number;
  plain?: ReturnType<typeof chartTextBoxStyle> & { maxWidth: number; maxHeight: number };
  complete: (value: string | null) => void;
};

function syncDrawingVisibility(chart: Chart, hidden: readonly ChartMarkerCategory[], timeframe?: string, decisions?: { records: readonly DecisionRecord[]; selectedIds: readonly string[]; selectedTradeKey?: string; keepUnlinked?: boolean; linkedPlans?: ReadonlySet<string> }) {
  for (const overlay of chart.getOverlays({ groupId: USER_DRAWING_GROUP })) {
    if (overlay.currentStep !== -1) continue;
    const periods = timeframe && readDrawingOptions(overlay.extendData).timeframes;
    const keys = drawingTradeKeys(overlay);
    let hiddenPlan = keys.length > 0 && !keys.includes(decisions?.selectedTradeKey ?? "");
    if (!keys.length && decisions && overlay.name === "trainingPosition") {
      const ids = decisionDrawingPlanIds(overlay, decisions.records);
      hiddenPlan = !ids.some(id => decisions.selectedIds.includes(id))
        && !(decisions.keepUnlinked && (!ids.length || ids.some(id => !decisions.linkedPlans?.has(id))));
    }
    if (hiddenPlan || hidden.includes(drawingMarkerCategory(overlay.name)) || (Array.isArray(periods) && !periods.includes(timeframe!))) {
      if (!overlay.visible) continue;
      temporarilyHiddenDrawings.add(overlay);
      chart.overrideOverlay({ id: overlay.id, visible: false });
    } else if (temporarilyHiddenDrawings.delete(overlay)) {
      chart.overrideOverlay({ id: overlay.id, visible: true });
    }
  }
}

function getPersistedDrawings(chart: Chart, dataIndexOffset: number) {
  return chart.getOverlays({ groupId: USER_DRAWING_GROUP })
    .filter(overlay => overlay.currentStep === -1 && !uncommittedAnnotations.has(overlay))
    .map((overlay) => serializeDrawing(overlay, dataIndexOffset, temporarilyHiddenDrawings.has(overlay) || overlay.visible));
}

function completedDrawingPoints(overlay: Overlay) {
  const variableMinimum = variableDrawingAnchors[overlay.name];
  const points = variableMinimum === undefined ? overlay.points : overlay.points.filter((point, index, all) =>
    index === 0 || point.dataIndex !== all[index - 1].dataIndex || point.value !== all[index - 1].value);
  const minimum = variableMinimum ?? (overlay.drawingMode === "continuous" ? 2 : overlay.totalStep - 1);
  return points.length < minimum ? null : points;
}

function anchorDrawingNote(chart: Chart, overlay: Overlay) {
  if (overlay.name !== "trainingAnchoredNote") return;
  const size = chart.getSize(overlay.paneId, "main");
  const { dataIndex, value } = overlay.points[0];
  const position = chart.convertToPixel({ dataIndex, value }, { paneId: overlay.paneId });
  const point = Array.isArray(position) ? position[0] : position;
  if (!size?.width || !size.height || point?.x == null || point.y == null) return;
  chart.overrideOverlay({
    id: overlay.id,
    extendData: { ...(overlay.extendData as object), viewportX: point.x / size.width, viewportY: point.y / size.height },
  });
}

const anchoredNoteDrags = new WeakMap<Overlay, { x: number; y: number; pageX: number; pageY: number }>();

function startDrawingDrag({ chart, overlay, pageX, pageY }: OverlayEvent<unknown>) {
  syncTrainingTextBoxScale(chart, overlay, true);
  if (overlay.name !== "trainingAnchoredNote" || pageX == null || pageY == null) return;
  const data = overlay.extendData as { viewportX?: number; viewportY?: number } | undefined;
  if (data?.viewportX == null || data.viewportY == null) return;
  anchoredNoteDrags.set(overlay, { x: data.viewportX, y: data.viewportY, pageX, pageY });
}

function moveDrawing(event: OverlayEvent<unknown>) {
  if (moveChartTextBoxResize(event)) return;
  const { chart, overlay, figure, pageX, pageY } = event;
  if (overlay.drawingMode === "continuous" && chart.getDataList().length < 2) {
    for (const point of overlay.points) {
      if (point.dataIndex != null && !Number.isInteger(point.dataIndex)) point.timestamp = undefined;
    }
  }
  if (figure?.type === "circle") syncTrainingTextBoxScale(chart, overlay);
  const start = anchoredNoteDrags.get(overlay);
  if (!start || pageX == null || pageY == null) return;
  const size = chart.getSize(overlay.paneId, "main");
  if (!size?.width || !size.height) return;
  chart.overrideOverlay({
    id: overlay.id,
    extendData: {
      ...(overlay.extendData as object),
      viewportX: Math.max(0, Math.min(1, start.x + (pageX - start.pageX) / size.width)),
      viewportY: Math.max(0, Math.min(1, start.y + (pageY - start.pageY) / size.height)),
    },
  });
}

const periods: Record<TimeframeId, Period> = {
  "1m": { type: "minute", span: 1 },
  "5m": { type: "minute", span: 5 },
  "15m": { type: "minute", span: 15 },
  "30m": { type: "minute", span: 30 },
  "1h": { type: "hour", span: 1 },
  "4h": { type: "hour", span: 4 },
  "1d": { type: "day", span: 1 },
  "1w": { type: "week", span: 1 },
  "1mo": { type: "month", span: 1 },
};

export function KLineReplayChart({
  keyboardShortcuts,
  shortcutsEnabled = true,
  calendarClock,
  calendarServerOffset,
  liveUpdates = false,
  followNewBars = true,
  bars,
  volumeSourceBars,
  dataIndexOffset,
  symbol,
  timezone,
  timeframe,
  pricePrecision,
  movingAverageSettings,
  emaOrderBand: sourceEmaOrderBand,
  macdSettings,
  atrLegend,
  drawingRequest,
  keepDrawing = true,
  clearNonce,
  tradeMarkers: sourceTradeMarkers,
  decisionMarkers: sourceDecisionMarkers,
  decisionContext: sourceDecisionContext,
  drawingTradeSelection,
  decisionCards = EMPTY_MARKERS,
  corporateActionMarkers: sourceCorporateActionMarkers,
  protectionLines: baseProtectionLines,
  fitPendingOrderPrices = false,
  hiddenChartMarkers: sourceHidden = noHiddenChartMarkers,
  priceSelectionMode,
  drawings,
  selectedDrawingId,
  drawingsRestoreNonce,
  hideDate,
  hidePrice,
  enableCandleContextMenu: contextEnabled = true,
  latestCandleCountdown,
  focusTimestamp,
  focusNonce,
  focusTradeId,
  inspectedTradeId,
  onTradeInspectionClose,
  tradeInspectionReturnLabel = "返回图表",
  onHistoryRange,
  onInspectBar,
  onTradeSelect: selectTrade,
  tradeSelectionMode: selectingTrade = false,
  onDecisionSelect,
  onCorporateActionSelect,
  onProtectionPriceSelect,
  onProtectionLineMove,
  onCandleContextMenu,
  onDrawingsChange,
  onDrawingSelect,
  onDrawingCancel,
  onDrawingPreparationCancel,
  replayViewportKey,
  trading,
}: {
  keyboardShortcuts?: ShortcutSettings;
  shortcutsEnabled?: boolean;
  calendarClock?: number | null;
  calendarServerOffset?: number;
  liveUpdates?: boolean;
  followNewBars?: boolean;
  bars: KLineData[];
  volumeSourceBars?: readonly KLineData[];
  dataIndexOffset: number;
  symbol: string;
  timezone: string;
  timeframe: string;
  pricePrecision: number;
  movingAverageSettings: MovingAverageSettings;
  emaOrderBand?: EmaOrderBand;
  macdSettings: MacdSettings;
  atrLegend?: AtrLegend;
  drawingRequest: DrawingRequest;
  keepDrawing?: boolean;
  clearNonce: number;
  tradeMarkers: TradeMarker[];
  decisionMarkers: DecisionMarker[];
  decisionContext?: { records: readonly DecisionRecord[]; selectedIds: readonly string[]; selectedTradeKey?: string; tradePlans?: TradePlans; keepUnlinked?: boolean };
  drawingTradeSelection?: DrawingTradeSelection;
  decisionCards?: DecisionChartCard[];
  corporateActionMarkers: CorporateActionMarker[];
  protectionLines: ProtectionLine[];
  fitPendingOrderPrices?: boolean;
  hiddenChartMarkers?: readonly ChartMarkerCategory[];
  priceSelectionMode: PriceSelectionMode | null;
  drawings: PersistedDrawing[];
  selectedDrawingId: string;
  drawingsRestoreNonce: number;
  hideDate: boolean;
  hidePrice: boolean;
  enableCandleContextMenu?: boolean;
  latestCandleCountdown?: string | null;
  focusTimestamp?: number;
  focusNonce?: number;
  focusTradeId?: string;
  inspectedTradeId?: string;
  onTradeInspectionClose?: () => void;
  tradeInspectionReturnLabel?: string;
  onHistoryRange?: (range: { before: boolean; after: boolean }) => void;
  onInspectBar?: (timestamp: number | null) => void;
  onTradeSelect?: (id: string, event: "entry" | "exit") => void;
  tradeSelectionMode?: boolean;
  onDecisionSelect: (id: string) => void;
  onCorporateActionSelect: (id: string) => void;
  onProtectionPriceSelect: (kind: PriceSelectionMode, price: number) => void;
  onProtectionLineMove: (line: ProtectionLine, price: number) => boolean;
  onCandleContextMenu: (target: CandleContextTarget, options?: { preserveChartViewport?: boolean }) => void;
  onDrawingsChange: (drawings: PersistedDrawing[]) => void;
  onDrawingSelect: (id: string | null) => void;
  onDrawingCancel?: () => void;
  onDrawingPreparationCancel?: () => void;
  replayViewportKey?: string;
  trading?: ChartTradingAdapter;
}) {
  const tradeSelectionMode = selectingTrade || Boolean(drawingTradeSelection);
  const enableCandleContextMenu = contextEnabled && !drawingTradeSelection;
  const hiddenChartMarkers = useMemo(() => drawingTradeSelection ? sourceHidden.filter(category => category !== "trades") : sourceHidden, [sourceHidden, drawingTradeSelection]);
  const onTradeSelect = useMemo(() => drawingTradeSelection ? (id: string) => {
    const marker = sourceTradeMarkers.find(item => item.id === id);
    if (marker) drawingTradeSelection.toggle(marker.tradeKey ?? marker.id);
  } : selectTrade, [drawingTradeSelection, selectTrade, sourceTradeMarkers]);
  const links = useMemo(() => chartLinkIndex(drawings, sourceDecisionContext?.tradePlans), [drawings, sourceDecisionContext?.tradePlans]);
  const decisionContext = useMemo(() => sourceDecisionContext?.keepUnlinked
    ? { ...sourceDecisionContext, linkedPlans: links.linkedPlans } : sourceDecisionContext, [sourceDecisionContext, links]);
  const inspection = useMemo(() => {
    const plans = sourceDecisionMarkers.filter(plan => !links.linkedPlans.has(plan.id) || decisionContext?.selectedIds.includes(plan.id));
    const trades = sourceTradeMarkers.map(marker => {
      const key = marker.tradeKey ?? marker.id;
      const linkBadge = drawingTradeSelection ? drawingTradeSelection.keys.includes(key) ? " ✓" : "" : links.trades.has(key) ? " 🔗" : "";
      return linkBadge ? { ...marker, linkBadge } : marker;
    });
    return decisionTradeChartView(trades, plans, baseProtectionLines,
      tradeSelectionMode ? undefined : inspectedTradeId,
      decisionContext?.keepUnlinked ? plans.map(plan => plan.id) : decisionContext?.selectedIds);
  }, [links, drawingTradeSelection, sourceTradeMarkers, sourceDecisionMarkers, baseProtectionLines, tradeSelectionMode, inspectedTradeId, decisionContext]);
  const showPendingOrderLines = !inspectedTradeId && !hiddenChartMarkers.includes("pending");
  const showPositionLines = !inspectedTradeId && !hiddenChartMarkers.includes("positions");
  const showOrderGuides = !hiddenChartMarkers.includes("guides");
  const emaOrderBand = !inspectedTradeId && showOrderGuides ? sourceEmaOrderBand : undefined;
  const tradeMarkers = hiddenChartMarkers.includes("trades") ? EMPTY_MARKERS : inspection.trades;
  const decisionMarkers = hiddenChartMarkers.includes("plans") ? EMPTY_MARKERS : inspection.plans;
  const corporateActionMarkers = hiddenChartMarkers.includes("corporateActions") ? EMPTY_MARKERS : sourceCorporateActionMarkers;
  const draftStopLossLines = !inspectedTradeId && showOrderGuides && !hidePrice ? trading?.draftStopLossLines : undefined;
  const protectionLines = useMemo(() => {
    const visible = inspection.protectionLines.filter(line => !hiddenChartMarkers.includes(protectionMarkerCategory(line)));
    for (const line of draftStopLossLines ?? []) {
      visible.push(priceSelectionMode || drawingRequest ? { ...line, movable: false } : line);
    }
    return visible;
  }, [inspection.protectionLines, draftStopLossLines, drawingRequest, hiddenChartMarkers, priceSelectionMode]);
  const containerRef = useRef<HTMLDivElement>(null);
  const [calendarChart, setCalendarChart] = useState<Chart | null>(null);
  const chartRef = useRef<Chart | null>(null);
  const [cardChart, setCardChart] = useState<Chart | null>(null);
  const decisionContextRef = useRef(decisionContext);
  useEffect(() => { decisionContextRef.current = decisionContext; }, [decisionContext]);
  const primaryDrawingRef = useRef(selectedDrawingId);
  const drawingZoomReferences = useRef(new Map<string, DrawingZoomReference>());
  const focusAppliedRef = useRef('');
  const focusPriceBoundsRef = useRef({ min: Infinity, max: -Infinity });
  const tradeFocusScaleRef = useRef<{ key: string; barSpace: number } | null>(null);
  const preservedBarSpaceRef = useRef<number | null>(null);
  const refreshZoomAppliedRef = useRef(false);
  const barsRef = useRef<KLineData[]>(bars);
  const inspectionRef = useRef(onInspectBar);
  useEffect(() => { inspectionRef.current = onInspectBar; return () => onInspectBar?.(null); }, [onInspectBar]);
  const historyRangeRef = useRef(onHistoryRange);
  useEffect(() => { historyRangeRef.current = onHistoryRange; }, [onHistoryRange]);
  const countdownRef = useRef(latestCandleCountdown);
  const appliedBarsRef = useRef<KLineData[]>([]);
  const updateBarRef = useRef<((bar: KLineData) => void) | null>(null);
  const dataIndexOffsetRef = useRef(dataIndexOffset);
  const tradeMarkersRef = useRef<TradeMarker[]>(tradeMarkers);
  const decisionMarkersRef = useRef<DecisionMarker[]>(decisionMarkers);
  const corporateActionMarkersRef = useRef<CorporateActionMarker[]>(corporateActionMarkers);
  const protectionLinesRef = useRef<ProtectionLine[]>(protectionLines);
  const syncedTradeMarkersRef = useRef("");
  const syncedDecisionMarkersRef = useRef("");
  const syncedCorporateActionMarkersRef = useRef("");
  const syncedProtectionLinesRef = useRef("");
  const tradingPriceBoundsRef = useRef({ min: Infinity, max: -Infinity });
  const drawingsRef = useRef<PersistedDrawing[]>(drawings);
  const hiddenChartMarkersRef = useRef(hiddenChartMarkers);
  const movingAverageSettingsRef = useRef(movingAverageSettings);
  const emaOrderBandRef = useRef(emaOrderBand);
  const { period: bandPeriod = 0, priceOffset: bandOffset = 0, tick: bandTick = 0, precision: bandPrecision = 0, endTimestamp: bandEnd } = emaOrderBand ?? {};
  const macdSettingsRef = useRef(macdSettings);
  const atrLegendRef = useRef(atrLegend);
  const onDecisionSelectRef = useRef(onDecisionSelect);
  const onTradeSelectRef = useRef(onTradeSelect);
  useEffect(() => { onTradeSelectRef.current = onTradeSelect; }, [onTradeSelect]);
  const tradeSelectionModeRef = useRef(tradeSelectionMode);
  const tradeMarkersSelectable = Boolean(onTradeSelect);
  const onCorporateActionSelectRef = useRef(onCorporateActionSelect);
  const onProtectionPriceSelectRef = useRef(onProtectionPriceSelect);
  const onProtectionLineMoveRef = useRef(onProtectionLineMove);
  const contextOperationRef = useRef<{ kind: "marker"; line: ProtectionLine } | { kind: "drawing"; id?: string } | { kind: "price-selection" } | null>(null);
  const rememberMarkerContext = useCallback((line: ProtectionLine) => { contextOperationRef.current = { kind: "marker", line }; }, []);
  // Native overlay right-clicks run on mousedown, before the DOM contextmenu.
  // Do not prevent their default action: drawings still delete/cancel normally.
  const rememberDrawingContext = useCallback((event?: OverlayEvent<unknown>) => {
    const overlay = event?.overlay;
    const deviceChart = event?.chart;
    if (!overlay || !deviceChart) { contextOperationRef.current = { kind: "drawing" }; return; }
    if (overlay.currentStep === -1) {
      event.preventDefault?.();
      contextOperationRef.current = { kind: "drawing", id: overlay.id };
    } else {
      contextOperationRef.current = { kind: "drawing" };
      if (completeVariableDrawing(deviceChart, false)) event.preventDefault?.();
    }
  }, []);
  const onCandleContextMenuRef = useRef(onCandleContextMenu);
  const onDrawingsChangeRef = useRef(onDrawingsChange);
  const onDrawingSelectRef = useRef(onDrawingSelect);
  const onDrawingCancelRef = useRef(onDrawingCancel);
  const drawingRequestRef = useRef(drawingRequest);
  const keepDrawingRef = useRef(keepDrawing);
  const hiddenDrawingRequested = drawingRequest != null && hiddenChartMarkers.includes(drawingMarkerCategory(drawingRequest.name));
  const drawingKey = drawingRequest && !hiddenDrawingRequested ? `${drawingRequest.name}:${drawingRequest.nonce}` : "";
  const suppressDrawingEventsRef = useRef(false);
  const longPressTimerRef = useRef<number | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const lastContextTriggerRef = useRef<{ timestamp: number; triggeredAt: number } | null>(null);
  const [drawingActive, setDrawingActive] = useState(false);
  const volumeSourceRef = useRef(volumeSourceBars);
  const [drawingMenu, setDrawingMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const [drawingSettingsId, setDrawingSettingsId] = useState("");
  const [drawingSelection, setDrawingSelection] = useState<string[]>([]);
  const drawingPointerDown = useRef<DrawingPointerDown | null>(null);
  const copyModifier = useRef(false);
  const drawingClipboard = useRef<PersistedDrawing[]>([]);
  const drawingBeforeCloneDrag = useRef<PersistedDrawing | null>(null);
  const applyCloneDrag = useRef<((chart: Chart, original: PersistedDrawing, moved: PersistedDrawing) => void) | null>(null);
  const applyPartialErase = useRef<((event: OverlayEvent<unknown>) => boolean) | null>(null);
  const [annotationEditor, setAnnotationEditor] = useState<AnnotationEditor | null>(null);
  const [canFinishPath, setCanFinishPath] = useState(false);
  const annotationEditorRef = useRef<AnnotationEditor | null>(null);
  const shiftPercentRef = useRef(20);
  const followLatestRef = useRef(true);
  const applyingViewportRef = useRef(false);
  const inspectionViewportRef = useRef<{ symbol: string; view?: ReplayChartViewport } | null>(null);
  const pendingInspectionRestoreRef = useRef<ReplayChartViewport | null>(null);
  useLayoutEffect(() => {
    const saved = inspectionViewportRef.current;
    if (inspectedTradeId) {
      if (!saved || saved.symbol !== symbol) {
        inspectionViewportRef.current = { symbol, view: chartRef.current
          ? captureChartViewport(chartRef.current, PRICE_INDICATOR_PANE, shiftPercentRef.current, followLatestRef.current) : undefined };
      }
    } else if (saved) {
      if (saved.symbol === symbol) {
        pendingInspectionRestoreRef.current = liveUpdates && saved.view
          ? { barSpace: saved.view.barSpace, shift: saved.view.shift }
          : saved.view ?? null;
        if (liveUpdates) followLatestRef.current = true;
      }
      inspectionViewportRef.current = null;
    }
  }, [inspectedTradeId, symbol, liveUpdates]);
  const [shiftHandle, setShiftHandle] = useState({ x: 0, percent: 20 });
  const [tradingTarget, setTradingTarget] = useState<ChartTradingTarget | null>(null);
  const tradingContext = `${trading?.scope ?? ""}:${drawingActive}:${priceSelectionMode ?? ""}:${hiddenChartMarkers.join(",")}`;
  const [menuContext, setMenuContext] = useState(tradingContext);
  if (menuContext !== tradingContext) { setMenuContext(tradingContext); setTradingTarget(null); }
  const closeTradingMenu = useCallback(() => setTradingTarget(null), []);
  const tradingRef = useRef(trading);
  const currentPriceDraggingRef = useRef(false);
  const currentPriceMoveRef = useRef<(line: ProtectionLine, price: number) => void>(() => {});
  useEffect(() => { tradingRef.current = trading; }, [trading]);
  useEffect(() => {
    currentPriceMoveRef.current = (line, rawPrice) => {
      const latest = tradingRef.current;
      if (!latest || latest.disabled || line.id !== `current-price:${latest.scope}`) return;
      const price = latest.normalizePrice?.(rawPrice) ?? Number(rawPrice.toFixed(pricePrecision));
      const bounds = containerRef.current?.getBoundingClientRect();
      if (!bounds || !latest.positions.length) return;
      latest.onOpen?.();
      if (latest.positions.length === 1) {
        const position = latest.positions[0];
        const kind = protectionKindAtPrice(position.side, price, position.referencePrice);
        if (kind) latest.onProtection(kind, price, position.id);
      } else setTradingTarget({ x: bounds.right - 280, y: bounds.top + 80, price, scope: latest.scope, candle: null, protectionOnly: true });
    };
  }, [pricePrecision]);
  const refreshCurrentPriceLine = useCallback((chart: Chart) => {
    const latest = tradingRef.current, last = barsRef.current.at(-1);
    const line: ProtectionLine | null = showPositionLines && latest && !latest.disabled && latest.positions.length && last && !drawingActive && !priceSelectionMode
      ? { id: `current-price:${latest.scope}`, kind: "entry-trigger", price: last.close, timestamp: last.timestamp, label: "现价", hint: "拖动设置持仓止损或止盈", source: "rule", movable: true }
      : null;
    syncCurrentPriceLine(chart, line, (line, price) => currentPriceMoveRef.current(line, price), currentPriceDraggingRef);
    const pendingLines = showPendingOrderLines ? pendingProtectionLines(latest?.cancellation, last?.timestamp, pricePrecision) : [];
    syncProtectionLines(chart, pendingLines, (line, price) => tradingRef.current?.onMarkerAction?.(line, price) ?? false, "pending-order-lines", rememberMarkerContext);
  }, [drawingActive, priceSelectionMode, pricePrecision, rememberMarkerContext, showPendingOrderLines, showPositionLines]);
  const refreshCurrentPriceLineRef = useRef(refreshCurrentPriceLine);

  useKeyboardShortcuts({ settings: keyboardShortcuts, enabled: shortcutsEnabled, contextKey: `${symbol}:${timeframe}`,
    isAvailable: action => ["chartLeft", "chartRight", "chartZoomIn", "chartZoomOut", "chartLatest"].includes(action)
      && Boolean(chartRef.current?.getDataList().length) && !drawingActive && !priceSelectionMode,
    onAction: action => {
      const chart = chartRef.current;
      if (!chart) return false;
      if (action === "chartLeft" || action === "chartRight") {
        followLatestRef.current = false;
        chart.scrollByDistance(chart.getBarSpace().bar * (action === "chartLeft" ? 1 : -1), 0);
      } else if (action === "chartZoomIn" || action === "chartZoomOut") {
        chart.zoomAtCoordinate(action === "chartZoomIn" ? 1.15 : 1 / 1.15, undefined, 0);
      } else if (action === "chartLatest") {
        followLatestRef.current = true;
        alignViewport(chart, true);
      }
      return true;
    },
  });


  const alignViewport = useCallback((chart: Chart, forceLatest = false) => {
    const returning = pendingInspectionRestoreRef.current;
    if (returning) {
      pendingInspectionRestoreRef.current = null;
      focusAppliedRef.current = '';
      focusPriceBoundsRef.current = { min: Infinity, max: -Infinity };
      applyingViewportRef.current = true;
      shiftPercentRef.current = returning.shift;
      chart.setBarSpace(returning.barSpace);
      preservedBarSpaceRef.current = chart.getBarSpace().bar;
      if (returning.priceRange) restoreReplayChartPriceRange(chart, PRICE_INDICATOR_PANE, returning.priceRange);
      else resetChartPriceRange(chart, PRICE_INDICATOR_PANE);
      followLatestRef.current = !returning.anchor || !restoreReplayChartAnchor(chart, PRICE_INDICATOR_PANE, returning.anchor);
      applyingViewportRef.current = false;
      if (!followLatestRef.current) return;
      forceLatest = true;
    }
    const width = chart.getSize(PRICE_INDICATOR_PANE, "main")?.width ?? 0;
    const placement = chartShiftPlacement(width, chart.getBarSpace().bar, shiftPercentRef.current);
    if (!placement) return;
    setShiftHandle(previous => previous.x === placement.x && previous.percent === placement.percent ? previous : { x: placement.x, percent: placement.percent });
    if (forceLatest) focusPriceBoundsRef.current = { min: Infinity, max: -Infinity };
    const trade = !forceLatest && focusTradeId ? tradeMarkersRef.current.find(marker => marker.id === focusTradeId) : undefined;
    const tradeScaleKey = `${symbol}:${timeframe}:${focusTradeId}:${focusNonce ?? 0}`;
    if (trade && tradeFocusScaleRef.current?.key !== tradeScaleKey) tradeFocusScaleRef.current = { key: tradeScaleKey, barSpace: chart.getBarSpace().bar };
    const tradeView = trade ? tradeViewportPlacement(chart.getDataList(), trade, width, tradeFocusScaleRef.current?.barSpace ?? chart.getBarSpace().bar, [
      ...decisionMarkersRef.current.filter(marker => decisionContextRef.current?.selectedIds.includes(marker.id)),
      ...protectionLinesRef.current.filter(line => line.source === "plan").map(line => ({ timestamp: line.timestamp, price: line.price })),
    ]) : null;
    if (tradeView) {
      const focusKey = `${symbol}:${timeframe}:${focusTradeId}:${tradeView.timestamp}:${tradeView.to}:${focusNonce ?? 0}:${width}`;
      if (focusAppliedRef.current !== focusKey) {
        followLatestRef.current = false; applyingViewportRef.current = true;
        // Mark before changing scale: range notifications can request alignment.
        focusAppliedRef.current = focusKey;
        focusPriceBoundsRef.current = { min: tradeView.min, max: tradeView.max };
        chart.setBarSpace(tradeView.barSpace);
        preservedBarSpaceRef.current = chart.getBarSpace().bar;
        chart.scrollToTimestamp(tradeView.timestamp, 0);
        const point = chart.convertToPixel({ timestamp: tradeView.timestamp }, { paneId: PRICE_INDICATOR_PANE });
        if (!Array.isArray(point) && point.x != null) {
          chart.scrollByDistance((width - (tradeView.to - tradeView.from) * chart.getBarSpace().bar) / 2 - point.x, 0);
        }
        resetChartPriceRange(chart, PRICE_INDICATOR_PANE);
        applyingViewportRef.current = false;
      }
      return;
    }
    if (!forceLatest && focusTimestamp && chart.getDataList().length && barsRef.current.some(bar => Math.abs(bar.timestamp - focusTimestamp) < 32 * 86400000)) {
      const focusKey = `${symbol}:${timeframe}:${focusTimestamp}:${focusNonce ?? 0}`;
      if (focusAppliedRef.current !== focusKey) {
        followLatestRef.current = false; applyingViewportRef.current = true;
        chart.scrollToTimestamp(focusTimestamp, 0); chart.scrollByDistance(-placement.rightOffset, 0);
        focusAppliedRef.current = focusKey; applyingViewportRef.current = false;
      }
    }
    if (!forceLatest && !followLatestRef.current) return;
    applyingViewportRef.current = true;
    chart.setOffsetRightDistance(placement.rightOffset);
    chart.scrollToRealTime(0);
    applyingViewportRef.current = false;
  }, [focusTimestamp, focusNonce, focusTradeId, symbol, timeframe]);

  useEffect(() => {
    if (!inspectedTradeId && pendingInspectionRestoreRef.current && chartRef.current) alignViewport(chartRef.current);
  }, [alignViewport, inspectedTradeId]);

  const changeChartShift = (percent: number) => {
    shiftPercentRef.current = Math.max(5, Math.min(50, percent));
    followLatestRef.current = true;
    if (chartRef.current) alignViewport(chartRef.current, true);
  };

  useEffect(() => {
    dataIndexOffsetRef.current = dataIndexOffset;
  }, [dataIndexOffset]);

  const setDrawingInteraction = useCallback((active: boolean, chart = chartRef.current) => {
    setDrawingActive(active);
    chart?.setScrollEnabled(!active);
    chart?.setZoomEnabled(!active);
  }, []);

  const applyResponsiveViewport = useCallback((chart: Chart, applyRefreshDefault = false) => {
    const mobile = window.matchMedia(MOBILE_CHART_QUERY).matches;
    if (applyRefreshDefault && !refreshZoomAppliedRef.current) {
      const refreshBarSpace = mobile ? MOBILE_REPLAY_BAR_SPACE : DESKTOP_REPLAY_BAR_SPACE;
      chart.setBarSpace(refreshBarSpace);
      preservedBarSpaceRef.current = refreshBarSpace;
      refreshZoomAppliedRef.current = true;
    } else if (preservedBarSpaceRef.current != null) {
      chart.setBarSpace(preservedBarSpaceRef.current);
    }
    alignViewport(chart);
  }, [alignViewport]);

  const closeAnnotationEditor = useCallback((overlay: Overlay) => {
    if (annotationEditorRef.current?.overlay !== overlay) return false;
    annotationEditorRef.current = null;
    editingChartText.delete(overlay);
    setAnnotationEditor(null);
    return true;
  }, []);

  const openAnnotationEditor = useCallback((chart: Chart, overlay: Overlay, finishNewDrawing?: (keep: boolean) => void) => {
    if (annotationEditorRef.current || overlay.lock) return false;
    const size = chart.getSize(overlay.paneId, "main");
    if (!size?.width || !size.height) return false;
    const original = annotationText(overlay.extendData);
    const bars = chart.getDataList();
    const anchors = chart.convertToPixel(overlay.points.map(({ timestamp, dataIndex, value }) => ({
      dataIndex: timestamp == null ? dataIndex : interpolatedDrawingIndex(bars, timestamp) ?? dataIndex, value,
    })), { paneId: overlay.paneId }) as { x: number; y: number }[];
    const point = annotationLabelPoint(overlay.name, anchors);
    if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return false;
    const data = overlay.extendData as { viewportX?: number; viewportY?: number } | undefined;
    const x = data?.viewportX == null ? point.x : data.viewportX * size.width;
    const y = data?.viewportY == null ? point.y : data.viewportY * size.height;
    const paneTop = chart.getSize(overlay.paneId, "root")?.top ?? 0;
    const textStyle = overlay.styles?.text;
    const fontSize = textStyle?.size ?? 18;
    const plainBox = overlay.name === "trainingText" ? chartTextBoxStyle(overlay, chart) : undefined;
    const left = plainBox ? Math.max(4, Math.min(size.width - 34, x)) : Math.max(6, Math.min(size.width - 236, x + 4));
    const top = plainBox ? Math.max(4, Math.min(size.height - plainBox.style.lineHeight * plainBox.scale - 4, y)) : Math.max(4, Math.min(size.height - 68, y - 16));
    const editor: AnnotationEditor = {
      overlay, text: original,
      x: left, y: paneTop + top, size: fontSize,
      plain: plainBox ? { ...plainBox, maxWidth: size.width - left - 3, maxHeight: size.height - top - 2 } : undefined,
      complete: value => {
        if (!closeAnnotationEditor(overlay) || chart.getOverlays({ id: overlay.id })[0] !== overlay) return;
        resetChartClickPair(chart);
        const isNew = finishNewDrawing !== undefined;
        const text = annotationDraftResult(overlay.name, value, isNew);
        if (text !== null && (isNew || text !== original)) {
          chart.overrideOverlay({ id: overlay.id, extendData: { ...(overlay.extendData as object), text } });
          uncommittedAnnotations.delete(overlay);
          onDrawingsChangeRef.current(getPersistedDrawings(chart, dataIndexOffsetRef.current));
          onDrawingSelectRef.current(overlay.id);
        } else if (plainBox && !isNew) {
          chart.overrideOverlay({ id: overlay.id, extendData: { ...(overlay.extendData as object) } });
        }
        finishNewDrawing?.(text !== null);
      },
    };
    annotationEditorRef.current = editor;
    if (finishNewDrawing) uncommittedAnnotations.add(overlay);
    if (plainBox) {
      editingChartText.add(overlay);
      if (original) chart.overrideOverlay({ id: overlay.id, extendData: { ...(overlay.extendData as object) } });
    }
    setAnnotationEditor(editor);
    return true;
  }, [closeAnnotationEditor]);

  const clickAnnotation = useCallback((event: OverlayEvent<unknown>) => {
    const { chart, overlay, figure } = event;
    const active = drawingRequestRef.current;
    if (active?.name === "eraser" && overlay.currentStep === -1 && !overlay.lock && !uncommittedAnnotations.has(overlay)) {
      if (copyModifier.current && (overlay.name === "brush" || overlay.name === "trainingHighlighter")) {
        applyPartialErase.current?.(event);
        return;
      }
      chart.removeOverlay({ id: overlay.id });
      onDrawingSelectRef.current(null);
      return;
    }
    if (!active && copyModifier.current && overlay.currentStep === -1) {
      const previousId = primaryDrawingRef.current;
      setDrawingSelection(current => {
        const previous = current.length ? current : previousId && previousId !== overlay.id ? [previousId] : [];
        return previous.includes(overlay.id) ? previous.filter(id => id !== overlay.id) : [...previous, overlay.id];
      });
      return;
    }
    setDrawingSelection(current => current.length ? [] : current);
    if ((!active || active.name === "trainingPin") && overlay.name === "trainingPin" && figure?.type === "text") {
      const data = overlay.extendData as { pinOpen?: boolean } | undefined;
      chart.overrideOverlay({ id: overlay.id, extendData: { ...data, pinOpen: !data?.pinOpen } });
      return;
    }
    if ((figure?.type !== "text" && figure?.key !== "annotation") || (active && active.name !== overlay.name) || !editDrawingTextOnChart(overlay.name)) return;
    openAnnotationEditor(chart, overlay);
  }, [openAnnotationEditor]);

  const doubleClickDrawing = useCallback(({ overlay }: OverlayEvent<unknown>) => {
    if (overlay.currentStep !== -1 || uncommittedAnnotations.has(overlay)) return;
    setDrawingSettingsId(overlay.id);
    onDrawingSelectRef.current(overlay.id);
  }, []);

  const startUserDrawingDrag = useCallback((event: OverlayEvent<unknown>) => {
    startChartTextBoxResize(event);
    startDrawingDrag(event);
    drawingBeforeCloneDrag.current = copyModifier.current && !event.overlay.lock && event.overlay.currentStep === -1
      ? serializeDrawing(event.overlay, dataIndexOffsetRef.current) : null;
  }, []);

  const finishUserDrawingDrag = useCallback(({ chart, overlay, figure }: OverlayEvent<unknown>) => {
    finishChartTextBoxResize(overlay);
    anchoredNoteDrags.delete(overlay);
    if (figure?.type === "circle") syncTrainingTextBoxScale(chart, overlay);
    const original = drawingBeforeCloneDrag.current;
    drawingBeforeCloneDrag.current = null;
    if (suppressDrawingEventsRef.current) return;
    normalizePositionDrawing(overlay.name, overlay.points, overlay.extendData);
    if (original?.id === overlay.id && applyCloneDrag.current) {
      const moved = serializeDrawing(overlay, dataIndexOffsetRef.current);
      if (JSON.stringify(original.points) !== JSON.stringify(moved.points) || JSON.stringify(original.extendData) !== JSON.stringify(moved.extendData)) {
        applyCloneDrag.current(chart, original, moved);
        return;
      }
    }
    onDrawingsChangeRef.current(getPersistedDrawings(chart, dataIndexOffsetRef.current));
  }, []);

  const createPersistedDrawing = useCallback((chart: Chart, drawing: PersistedDrawing) => {
    const id = chart.createOverlay({
    id: drawing.id,
    name: drawing.name,
    groupId: USER_DRAWING_GROUP,
    paneId: drawing.paneId,
    points: (drawing.name === "trainingRectangle" ? rectangleControlPoints(drawing.points) : drawing.points).map(point => {
      if (point.timestamp != null) {
        const dataIndex = interpolatedDrawingIndex(chart.getDataList(), point.timestamp);
        return { ...point, dataIndex: dataIndex ?? (point.dataIndex == null ? undefined : point.dataIndex - dataIndexOffsetRef.current) };
      }
      return { ...point, dataIndex: point.dataIndex == null ? undefined : point.dataIndex - dataIndexOffsetRef.current };
    }),
    ...(drawing.name === "trainingTextBox" ? { needDefaultPointFigure: drawing.id === primaryDrawingRef.current }
      : usesFreeAnnotationPosition(drawing.name) && (!annotationNeedsShapeHandles(drawing.name) || drawing.points.length < 2) ? { needDefaultPointFigure: false } : {}),
    lock: drawing.lock,
    visible: drawing.visible,
    zLevel: drawing.zLevel,
    mode: drawing.mode,
    styles: structuredClone(drawing.styles) as OverlayCreate["styles"],
    extendData: structuredClone(drawing.extendData),
    onClick: clickAnnotation,
    onDoubleClick: event => doubleClickDrawing(event),
    onRightClick: rememberDrawingContext,
    onDrawEnd: ({ chart: eventChart, overlay }) => {
      enableFreeAnnotationMovement(overlay);
      syncTrainingTextBoxScale(eventChart, overlay, true);
      if (!suppressDrawingEventsRef.current) {
        onDrawingsChangeRef.current(getPersistedDrawings(eventChart, dataIndexOffsetRef.current));
      }
    },
    onPressedMoveStart: startUserDrawingDrag,
    onPressedMoving: moveDrawing,
    onPressedMoveEnd: finishUserDrawingDrag,
    onSelected: ({ chart, overlay }) => {
      primaryDrawingRef.current = overlay.id;
      syncTrainingTextBoxScale(chart, overlay, true);
      chart.overrideOverlay({
        id: overlay.id,
        ...(overlay.name === "trainingTextBox" ? { needDefaultPointFigure: true } : {}),
      });
      onDrawingSelectRef.current(overlay.id);
    },
    onDeselected: ({ chart, overlay }) => {
      primaryDrawingRef.current = "";
      chart.overrideOverlay({
        id: overlay.id,
        ...(overlay.name === "trainingTextBox" ? { needDefaultPointFigure: false } : {}),
      });
      onDrawingSelectRef.current(null);
    },
    onRemoved: ({ chart: eventChart }) => {
      if (suppressDrawingEventsRef.current) return;
      queueMicrotask(() => onDrawingsChangeRef.current(
        getPersistedDrawings(eventChart, dataIndexOffsetRef.current),
      ));
    },
    });
    if (typeof id === "string") chart.getOverlays({ id }).forEach(overlay => {
      overlay.drawingMode = "continuous";
      enableFreeAnnotationMovement(overlay);
      applyDrawingAppearance(overlay);
    });
    return id;
  }, [clickAnnotation, doubleClickDrawing, finishUserDrawingDrag, rememberDrawingContext, startUserDrawingDrag]);

  const restoreDrawings = useCallback((chart: Chart, nextDrawings: PersistedDrawing[]) => {
    const editor = annotationEditorRef.current;
    if (editor && !uncommittedAnnotations.has(editor.overlay)) closeAnnotationEditor(editor.overlay);
    suppressDrawingEventsRef.current = true;
    chart.getOverlays({ groupId: USER_DRAWING_GROUP }).filter(overlay => overlay.currentStep === -1 && !uncommittedAnnotations.has(overlay)).forEach(overlay => chart.removeOverlay({ id: overlay.id }));
    nextDrawings.forEach((drawing) => createPersistedDrawing(chart, drawing));
    syncDrawingVisibility(chart, hiddenChartMarkersRef.current, timeframe, decisionContextRef.current);
    suppressDrawingEventsRef.current = false;
  }, [closeAnnotationEditor, createPersistedDrawing, timeframe]);

  const applyDrawingSettings = (id: string, changes: Partial<PersistedDrawing>) => {
    const chart = chartRef.current;
    if (!chart) return;
    const bars = chart.getDataList();
    const points = changes.points?.map(p => {
      if (p.timestamp != null || p.dataIndex == null) return p;
      return { ...p, timestamp: interpolatedDrawingTimestamp(bars, p.dataIndex - dataIndexOffsetRef.current) };
    });
    const next = getPersistedDrawings(chart, dataIndexOffsetRef.current).map(item =>
      item.id === id ? { ...item, ...changes, ...(points ? { points } : {}) } : item);
    restoreDrawings(chart, next);
    onDrawingsChangeRef.current(next);
  };

  useEffect(() => {
    applyCloneDrag.current = (chart, original, moved) => {
      const drawings = getPersistedDrawings(chart, dataIndexOffsetRef.current);
      const copy = duplicateUserDrawing(moved, drawingFront(chart, drawings.map(item => item.zLevel)) + 1);
      const next = drawings.map(item => item.id === original.id ? original : item).concat(copy);
      restoreDrawings(chart, next);
      onDrawingsChangeRef.current(next);
      setDrawingSelection([copy.id]);
      onDrawingSelectRef.current(copy.id);
    };
    return () => { applyCloneDrag.current = null; };
  }, [restoreDrawings]);

  useEffect(() => {
    applyPartialErase.current = ({ chart, overlay, x, y }) => {
      if (x == null || y == null) return false;
      const pixels = chart.convertToPixel(overlay.points.map(point => ({
        value: point.value, dataIndex: point.timestamp == null ? point.dataIndex : interpolatedDrawingIndex(chart.getDataList(), point.timestamp),
      })), { paneId: overlay.paneId }) as { x: number; y: number }[];
      if (pixels.some(point => !Number.isFinite(point.x) || !Number.isFinite(point.y))) return false;
      const parts = cutDrawingStroke(overlay.points, pixels, { x, y }, 12);
      if (!parts) return false;
      const offset = dataIndexOffsetRef.current;
      const original = serializeDrawing(overlay, offset);
      const replacements = parts.map((points, index) => ({
        ...original,
        id: index ? createUuid() : original.id,
        points: points.map(point => ({ ...point, dataIndex: point.dataIndex == null ? undefined : point.dataIndex + offset })),
      }));
      const next = getPersistedDrawings(chart, offset).flatMap(drawing => drawing.id === original.id ? replacements : [drawing]);
      restoreDrawings(chart, next);
      onDrawingsChangeRef.current(next);
      onDrawingSelectRef.current(null);
      return true;
    };
    return () => { applyPartialErase.current = null; };
  }, [restoreDrawings]);

  const runDrawingAction = (id: string, action: DrawingObjectAction) => {
    setDrawingMenu(null);
    const chart = chartRef.current;
    if (!chart) return;
    const items = getPersistedDrawings(chart, dataIndexOffsetRef.current);
    const drawing = items.find(item => item.id === id);
    if (!drawing) return;
    if (action === "settings") { setDrawingSettingsId(id); return; }
    const ids = new Set(drawingSelection.includes(id) ? drawingSelection : [id]);
    const members = items.filter(item => ids.has(item.id)).sort((a, b) => a.zLevel - b.zLevel);
    const orders = items.map(item => item.zLevel);
    let next = items;
    if (action === "delete") next = items.filter(item => !ids.has(item.id));
    if (action === "lock" || action === "hide") next = items.map(item => ids.has(item.id)
      ? action === "lock" ? { ...item, lock: !drawing.lock } : { ...item, visible: false } : item);
    if (action === "front" || action === "back") {
      const base = action === "front" ? drawingFront(chart, orders) + 1 : Math.min(0, ...orders) - members.length;
      const levels = new Map(members.map((item, index) => [item.id, base + index]));
      next = items.map(item => levels.has(item.id) ? { ...item, zLevel: levels.get(item.id)! } : item);
    }
    if (action === "duplicate") {
      const copies = members.map((item, i) => offsetDrawingCopy(item, drawingFront(chart, orders) + i + 1, chart.getDataList(), dataIndexOffsetRef.current));
      next = items.concat(copies);
      setDrawingSelection(copies.map(copy => copy.id));
      onDrawingSelectRef.current(copies.at(-1)?.id ?? null);
    }
    if (action === "delete" || action === "hide") setDrawingSelection([]);
    restoreDrawings(chart, next);
    onDrawingsChangeRef.current(next);
  };

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;
    let disposeChart: (() => void) | null = null;

    void import("klinecharts").then(({ dispose, init, registerOverlay, registerFigure, registerIndicator, getSupportedIndicators }) => {
      if (cancelled || !containerRef.current) return;
      ensureTradeOverlay(registerOverlay);
      ensureProtectionLineOverlay(registerOverlay);
      ensureCandleCountdownOverlay(registerOverlay);
      ensureDecisionOverlay(registerOverlay);
      ensureCorporateActionOverlay(registerOverlay);
      ensureTrainingDrawingOverlays(registerOverlay);
      registerFigure(drawingImageFigure);
      if (!getSupportedIndicators().includes(ATR_LEGEND_INDICATOR)) {
        registerIndicator({
          name: ATR_LEGEND_INDICATOR,
          shortName: "ATR",
          zLevel: 1,
          figures: [],
          calc: () => [],
          createTooltipDataSource: ({ indicator }) => ({
            name: "ATR",
            calcParamsText: `(${indicator.calcParams[0]})`,
            legends: [{ title: "", value: String(indicator.extendData) }],
            features: [],
          }),
        });
      }
      const chart = init(containerRef.current, {
        layout: { barSpaceLimit: { min: 1 / Math.max(1, barsRef.current.length), max: 50 } },
        // The application owns bindings and their enable/disable state.
        hotkey: { enabled: false },
        locale: "zh-CN",
        timezone,
        styles: {
          grid: {
            horizontal: { ...drawingStrokePattern("dotted"), color: "rgba(133, 149, 158, 0.10)", size: 1 },
            vertical: { ...drawingStrokePattern("dotted"), color: "rgba(133, 149, 158, 0.08)", size: 1 },
          },
          candle: {
            bar: {
              upColor: "#1fc79a",
              downColor: "#ef6a68",
              noChangeColor: "#9ca8ad",
              upBorderColor: "#1fc79a",
              downBorderColor: "#ef6a68",
              noChangeBorderColor: "#9ca8ad",
              upWickColor: "#1fc79a",
              downWickColor: "#ef6a68",
              noChangeWickColor: "#9ca8ad",
            },
            priceMark: {
              show: !hidePrice,
              high: { color: "#87979d" },
              low: { color: "#87979d" },
              last: {
                upColor: "#1fc79a",
                downColor: "#ef6a68",
                noChangeColor: "#9ca8ad",
                line: drawingStrokePattern("dotted"),
              },
            },
            tooltip: {
              showRule: hideDate || hidePrice ? "none" : "follow_cross",
              title: { show: false },
              text: { color: "#aab6ba" },
            } as LegacyCandleTooltipStyle,
          },
          xAxis: {
            axisLine: { color: "rgba(133, 149, 158, 0.16)" },
            tickLine: { color: "rgba(133, 149, 158, 0.16)" },
            tickText: { color: hideDate ? "rgba(0, 0, 0, 0)" : "#687a81", size: 11 },
          },
          yAxis: {
            axisLine: { color: "rgba(133, 149, 158, 0.16)" },
            tickLine: { color: "rgba(133, 149, 158, 0.16)" },
            tickText: { color: hidePrice ? "rgba(0, 0, 0, 0)" : "#687a81", size: 11 },
          },
          crosshair: {
            horizontal: {
              line: { ...drawingStrokePattern("dashed"), color: "rgba(227, 238, 235, 0.35)" },
              text: {
                backgroundColor: hidePrice ? "rgba(0, 0, 0, 0)" : "#263238",
                color: hidePrice ? "rgba(0, 0, 0, 0)" : "#eff6f3",
              },
            },
            vertical: {
              line: { ...drawingStrokePattern("dashed"), color: "rgba(227, 238, 235, 0.35)" },
              text: {
                backgroundColor: hideDate ? "rgba(0, 0, 0, 0)" : "#263238",
                color: hideDate ? "rgba(0, 0, 0, 0)" : "#eff6f3",
              },
            },
          },
        },
      });
      if (!chart) return;
      installDrawingLayers(chart, PRICE_INDICATOR_PANE, USER_DRAWING_GROUP);
      chartRef.current = chart;
      setCalendarChart(chart);
      setCardChart(chart);
      let replayViewportReady = false;
      const savedReplayViewport = replayViewportKey ? readReplayChartViewport(replayViewportKey) : undefined;
      shareDrawingZoomReferences(chart, drawingZoomReferences.current);
      highlightChartDrawings(chart, new Set(primaryDrawingRef.current ? [primaryDrawingRef.current] : []));
      setDrawingVolumeBars(chart, volumeSourceRef.current);
      chart.overrideYAxis({ paneId: PRICE_INDICATOR_PANE, createRange: ({ defaultRange }) => {
        const { min, max } = tradingPriceBoundsRef.current;
        return includePriceBounds(defaultRange, Math.min(min, focusPriceBoundsRef.current.min), Math.max(max, focusPriceBoundsRef.current.max));
      } });
      focusAppliedRef.current = '';
      focusPriceBoundsRef.current = { min: Infinity, max: -Infinity };
      followLatestRef.current = true;
      chart.setSymbol({ ticker: symbol, pricePrecision, volumePrecision: 0 });
      chart.setPeriod(periods[timeframe as TimeframeId] ?? periods["1d"]);
      chart.setDataLoader({
        getBars: ({ callback }) => {
          const currentBars = [...barsRef.current];
          // The chart mutates its input list when it appends a live candle.
          // Keep the previous application frame independent for rollover detection.
          appliedBarsRef.current = [...currentBars];
          callback(currentBars, false);
        },
        subscribeBar: ({ callback }) => {
          updateBarRef.current = callback;
        },
        unsubscribeBar: () => {
          updateBarRef.current = null;
        },
      });
      chart.setZoomAnchor("cursor");
      let hoveredCorporateActionId = "";
      const handleCorporateActionCrosshair = (data?: unknown) => {
        const crosshair = data as Crosshair | undefined;
        const point = crosshair?.x != null
          ? (chart.convertFromPixel([{ x: crosshair.x, y: crosshair.y }], { paneId: PRICE_INDICATOR_PANE }) as Partial<Point>[])[0]
          : undefined;
        const timestamp = point?.timestamp;
        // Use the raw column index: the library clamps kLineData in blank margins.
        const index = point?.dataIndex;
        inspectionRef.current?.(crosshair?.paneId === PRICE_INDICATOR_PANE && index != null
          ? chart.getDataList()[index]?.timestamp ?? null : null);
        const hoveredAction = crosshair?.paneId === PRICE_INDICATOR_PANE && timestamp != null
          ? corporateActionMarkersRef.current.find((action) => action.barTimestamp === timestamp)
          : undefined;
        const nextId = hoveredAction?.id ?? "";
        if (nextId === hoveredCorporateActionId) return;
        hoveredCorporateActionId = nextId;
        onCorporateActionSelectRef.current(nextId);
      };
      chart.subscribeAction("onCrosshairChange", handleCorporateActionCrosshair);
      const mainPane = chart.getDom(PRICE_INDICATOR_PANE, 'main');
      const clearInspection = () => inspectionRef.current?.(null);
      mainPane?.addEventListener('pointerleave', clearInspection);
      const chartContainer = containerRef.current;
      const handleWheelZoom = (event: WheelEvent) => {
        if (!event.deltaY || !chartContainer) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        const bounds = chartContainer.getBoundingClientRect();
        const x = Math.min(bounds.width, Math.max(0, event.clientX - bounds.left));
        chart.zoomAtCoordinate(wheelZoomScale(event, bounds.height), { x, y: 0 });
        preservedBarSpaceRef.current = chart.getBarSpace().bar;
      };
      chartContainer.addEventListener("wheel", handleWheelZoom, { capture: true, passive: false });
      chart.createIndicator("VOL", false);
      syncMovingAverageIndicators(chart, movingAverageSettingsRef.current, emaOrderBandRef.current);
      syncMacdIndicator(chart, macdSettingsRef.current);
      syncAtrLegend(chart, atrLegendRef.current);
      syncTradeMarkers(chart, tradeMarkersRef.current, onTradeSelectRef.current ? (id, event) => onTradeSelectRef.current?.(id,event) : undefined, tradeSelectionModeRef.current);
      syncedTradeMarkersRef.current = tradeMarkerSignature(tradeMarkersRef.current, Boolean(onTradeSelectRef.current), tradeSelectionModeRef.current);
      syncDecisionMarkers(chart, decisionMarkersRef.current, (id) => onDecisionSelectRef.current(id));
      syncedDecisionMarkersRef.current = decisionMarkerSignature(decisionMarkersRef.current);
      syncCorporateActionMarkers(chart, corporateActionMarkersRef.current, (id) => onCorporateActionSelectRef.current(id));
      syncedCorporateActionMarkersRef.current = corporateActionMarkerSignature(corporateActionMarkersRef.current);
      syncProtectionLines(chart, protectionLinesRef.current, (line, price) => onProtectionLineMoveRef.current(line, price), PROTECTION_LINE_GROUP, rememberMarkerContext);
      refreshCurrentPriceLineRef.current(chart);
      syncedProtectionLinesRef.current = protectionLineSignature(protectionLinesRef.current);
      restoreDrawings(chart, drawingsRef.current);
      const latestCandleVisible = () => {
        const last = chart.getDataList().at(-1);
        const width = chart.getSize(PRICE_INDICATOR_PANE, "main")?.width ?? 0;
        const point = last ? chart.convertToPixel({ timestamp: last.timestamp, value: last.close }, { paneId: PRICE_INDICATOR_PANE }) : undefined;
        const coordinate = Array.isArray(point) ? point[0] : point;
        return isCandleInViewport(coordinate?.x, width, chart.getBarSpace().gapBar);
      };
      // Visible-range changes precede onZoom. Keep the settled pre-zoom state;
      // a zoom that reveals the latest candle must not also jump to it.
      let latestVisibleBeforeZoom = latestCandleVisible();
      let historyRangePending = false;
      const preserveCurrentZoom = () => {
        preservedBarSpaceRef.current = chart.getBarSpace().bar;
        if (!applyingViewportRef.current) {
          focusPriceBoundsRef.current = { min: Infinity, max: -Infinity };
          historyRangePending = true;
          followLatestRef.current = latestVisibleBeforeZoom;
          if (latestVisibleBeforeZoom) alignViewport(chart, true);
        }
        latestVisibleBeforeZoom = latestCandleVisible();
      };
      const preserveManualScroll = () => {
        if (!applyingViewportRef.current) { followLatestRef.current = false; historyRangePending = true; focusPriceBoundsRef.current = { min: Infinity, max: -Infinity }; }
        latestVisibleBeforeZoom = latestCandleVisible();
      };
      chart.subscribeAction("onZoom", preserveCurrentZoom);
      chart.subscribeAction("onScroll", preserveManualScroll);
      // Axis measurement and indicator layout can change the plot width without
      // resizing its outer container. Wait for layout to settle before aligning;
      // onScroll runs after onVisibleRangeChange and must retain manual panning.
      let shiftLayoutFrame: number | null = null;
      const scheduleShiftLayout = () => {
        if (applyingViewportRef.current || shiftLayoutFrame != null) return;
        shiftLayoutFrame = requestAnimationFrame(() => {
          shiftLayoutFrame = null;
          if (chartRef.current === chart) {
            alignViewport(chart);
            latestVisibleBeforeZoom = latestCandleVisible();
            if (historyRangePending) {
              historyRangePending = false;
              const range = chart.getVisibleRange();
              historyRangeRef.current?.({ before: range.from < 30, after: range.to > chart.getDataList().length - 30 });
            }
          }
        });
      };
      chart.subscribeAction("onVisibleRangeChange", scheduleShiftLayout);
      const shiftResize = new ResizeObserver(scheduleShiftLayout);
      shiftResize.observe(chartContainer);
      const initialLayoutFrame = requestAnimationFrame(() => {
        const initialViewport = pendingInspectionRestoreRef.current ?? savedReplayViewport;
        if (initialViewport) {
          preservedBarSpaceRef.current = initialViewport.barSpace;
          refreshZoomAppliedRef.current = true;
          shiftPercentRef.current = initialViewport.shift;
        }
        applyResponsiveViewport(chart, true);
        if (initialViewport?.priceRange && !focusTimestamp) restoreReplayChartPriceRange(chart, PRICE_INDICATOR_PANE, initialViewport.priceRange);
        if (initialViewport?.anchor && !focusTimestamp) {
          applyingViewportRef.current = true;
          followLatestRef.current = !restoreReplayChartAnchor(chart, PRICE_INDICATOR_PANE, initialViewport.anchor);
          applyingViewportRef.current = false;
        }
        replayViewportReady = true;
        syncCandleCountdown(chart, countdownRef.current);
      });
      const saveReplayViewport = () => {
        if (replayViewportKey && replayViewportReady) {
          saveReplayChartViewport(chart, replayViewportKey, PRICE_INDICATOR_PANE, shiftPercentRef.current, followLatestRef.current);
        }
      };
      if (replayViewportKey) window.addEventListener("pagehide", saveReplayViewport);

      disposeChart = () => {
        saveReplayViewport();
        if (replayViewportKey) window.removeEventListener("pagehide", saveReplayViewport);
        cancelAnimationFrame(initialLayoutFrame);
        preservedBarSpaceRef.current = chart.getBarSpace().bar;
        chartContainer.removeEventListener("wheel", handleWheelZoom, { capture: true });
        chart.unsubscribeAction("onZoom", preserveCurrentZoom);
        chart.unsubscribeAction("onScroll", preserveManualScroll);
        chart.unsubscribeAction("onVisibleRangeChange", scheduleShiftLayout);
        if (shiftLayoutFrame != null) cancelAnimationFrame(shiftLayoutFrame);
        shiftResize.disconnect();
        mainPane?.removeEventListener('pointerleave', clearInspection);
        clearInspection();
        chart.unsubscribeAction("onCrosshairChange", handleCorporateActionCrosshair);
        onCorporateActionSelectRef.current("");
        dispose(chart);
      };
    });

    return () => {
      cancelled = true;
      disposeChart?.();
      chartRef.current = null;
      setCalendarChart(null);
      setCardChart(null);
      appliedBarsRef.current = [];
      updateBarRef.current = null;
      syncedTradeMarkersRef.current = "";
      syncedDecisionMarkersRef.current = "";
      syncedCorporateActionMarkersRef.current = "";
      syncedProtectionLinesRef.current = "";
    };
  }, [alignViewport, applyResponsiveViewport, focusTimestamp, hideDate, hidePrice, pricePrecision, rememberMarkerContext, replayViewportKey, restoreDrawings, symbol, timeframe, timezone]);

  useEffect(() => {
    barsRef.current = bars;
    const chart = chartRef.current;
    if (!chart) return;
    const barSpaceBeforeUpdate = chart.getBarSpace().bar;
    preservedBarSpaceRef.current = barSpaceBeforeUpdate;
    const previouslyApplied = appliedBarsRef.current;
    const previousLastTimestamp = previouslyApplied.at(-1)?.timestamp;
    const anchor = !followLatestRef.current && previouslyApplied.length
      ? captureChartViewport(chart, PRICE_INDICATOR_PANE, shiftPercentRef.current, false)?.anchor
      : undefined;
    const rebased = previouslyApplied.length > 0 && bars.length > 0 && previouslyApplied[0].timestamp !== bars[0].timestamp;
    const rebaseDrawingIndexes = () => {
      if (!rebased) return;
      chart.getOverlays({ groupId: USER_DRAWING_GROUP }).forEach(overlay => chart.overrideOverlay({
        id: overlay.id,
        points: overlay.points.map(point => ({ ...point, dataIndex: point.timestamp == null ? point.dataIndex
          : interpolatedDrawingIndex(bars, point.timestamp) ?? point.dataIndex })),
      }));
    };
    const restoreViewport = () => {
      // Replay follows each step. Observation keeps a manually selected range.
      if (followNewBars && !focusTimestamp && bars.length && previousLastTimestamp !== bars.at(-1)?.timestamp) followLatestRef.current = true;
      if (followLatestRef.current) { alignViewport(chart); return; }
      if (!anchor) return;
      applyingViewportRef.current = true;
      try {
        restoreReplayChartAnchor(chart, PRICE_INDICATOR_PANE, anchor);
      } finally {
        applyingViewportRef.current = false;
      }
    };
    const updates = incrementalBarUpdates(previouslyApplied, bars);
    if (updates?.length === 0) return;
    const updateBar = updateBarRef.current;
    if (updates && updateBar) {
      // Replay and live quotes share the same tail-update path. A historical
      // correction, rewind or window rebase still requires an authoritative load.
      updates.forEach(updateBar);
      const chartBars = chart.getDataList();
      const chartLastTimestamp = chartBars.at(-1)?.timestamp;
      if (chartBars.length !== bars.length || chartLastTimestamp !== bars.at(-1)?.timestamp) {
        chart.resetData();
      } else {
        appliedBarsRef.current = [...bars];
      }
    } else {
      chart.resetData();
    }

    requestAnimationFrame(() => {
      if (chartRef.current !== chart) return;
      // KLineCharts draws candles and overlays on separate canvases. Explicitly
      // invalidate the layout so Chrome cannot retain an old candle layer while
      // a trade marker and the price axis continue to move.
      chart.resize();
      chart.setBarSpace(barSpaceBeforeUpdate);
      rebaseDrawingIndexes(); restoreViewport();
    });
  }, [alignViewport, bars, focusTimestamp, followNewBars, liveUpdates, onHistoryRange]);

  useEffect(() => {
    movingAverageSettingsRef.current = movingAverageSettings;
    if (chartRef.current) syncMovingAverageIndicators(chartRef.current, movingAverageSettings, emaOrderBandRef.current);
  }, [movingAverageSettings]);

  useEffect(() => {
    const band = bandPeriod > 0 ? { period: bandPeriod, priceOffset: bandOffset, tick: bandTick, precision: bandPrecision, endTimestamp: bandEnd } : undefined;
    emaOrderBandRef.current = band;
    chartRef.current?.overrideIndicator({ name: "EMA", paneId: PRICE_INDICATOR_PANE, extendData: band ?? null,
      figures: chartEmaFigures(movingAverageSettingsRef.current.ema.periods, band) });
  }, [bandEnd, bandOffset, bandPeriod, bandPrecision, bandTick]);

  useEffect(() => {
    countdownRef.current = latestCandleCountdown;
    const frame = requestAnimationFrame(() => { if (chartRef.current) syncCandleCountdown(chartRef.current, latestCandleCountdown); });
    return () => cancelAnimationFrame(frame);
  }, [latestCandleCountdown, bars]);

  useEffect(() => {
    macdSettingsRef.current = macdSettings;
    if (chartRef.current) syncMacdIndicator(chartRef.current, macdSettings);
  }, [macdSettings]);

  useEffect(() => {
    atrLegendRef.current = atrLegend;
    if (chartRef.current) syncAtrLegend(chartRef.current, atrLegend);
  }, [atrLegend]);

  useEffect(() => {
    const mobileQuery = window.matchMedia(MOBILE_CHART_QUERY);
    const handleViewportChange = () => {
      const chart = chartRef.current;
      if (!chart) return;
      requestAnimationFrame(() => alignViewport(chart));
    };

    mobileQuery.addEventListener("change", handleViewportChange);
    return () => mobileQuery.removeEventListener("change", handleViewportChange);
  }, [alignViewport]);

  useEffect(() => {
    tradeMarkersRef.current = tradeMarkers;
    tradeSelectionModeRef.current = tradeSelectionMode;
    const signature = tradeMarkerSignature(tradeMarkers, tradeMarkersSelectable, tradeSelectionMode);
    if (chartRef.current && signature !== syncedTradeMarkersRef.current) {
      syncTradeMarkers(chartRef.current, tradeMarkers, tradeMarkersSelectable ? (id, event) => onTradeSelectRef.current?.(id,event) : undefined, tradeSelectionMode);
      syncedTradeMarkersRef.current = signature;
      requestAnimationFrame(() => {
        if (chartRef.current) alignViewport(chartRef.current);
      });
    }
  }, [alignViewport, tradeMarkers, tradeMarkersSelectable, tradeSelectionMode]);

  useEffect(() => {
    decisionMarkersRef.current = decisionMarkers;
    const signature = decisionMarkerSignature(decisionMarkers);
    if (chartRef.current && signature !== syncedDecisionMarkersRef.current) {
      syncDecisionMarkers(chartRef.current, decisionMarkers, (id) => onDecisionSelectRef.current(id));
      syncedDecisionMarkersRef.current = signature;
    }
  }, [decisionMarkers]);

  useEffect(() => {
    corporateActionMarkersRef.current = corporateActionMarkers;
    const signature = corporateActionMarkerSignature(corporateActionMarkers);
    if (chartRef.current && signature !== syncedCorporateActionMarkersRef.current) {
      onCorporateActionSelectRef.current("");
      syncCorporateActionMarkers(
        chartRef.current,
        corporateActionMarkers,
        (id) => onCorporateActionSelectRef.current(id),
      );
      syncedCorporateActionMarkersRef.current = signature;
    }
  }, [corporateActionMarkers]);

  useEffect(() => {
    const previous = protectionLinesRef.current;
    protectionLinesRef.current = protectionLines;
    const signature = protectionLineSignature(protectionLines);
    const chart = chartRef.current;
    if (chart && signature !== syncedProtectionLinesRef.current) {
      syncProtectionLines(
        chart,
        protectionLines,
        (line, price) => onProtectionLineMoveRef.current(line, price),
        PROTECTION_LINE_GROUP, rememberMarkerContext,
      );
      syncedProtectionLinesRef.current = signature;
    } else if (chart) {
      // Tick values can change with currency conversion. Keep the overlay and any active drag.
      protectionLines.forEach((line, index) => {
        const estimate = previous[index]?.estimate;
        if ((!estimate && !line.estimate) || JSON.stringify(estimate) === JSON.stringify(line.estimate)) return;
        const id = `protection:${line.id}`;
        const data = chart.getOverlays({ id })[0]?.extendData as (ProtectionLine & { hovered?: boolean; strokeColor?: string }) | undefined;
        if (data) chart.overrideOverlay({ id, extendData: { ...data, estimate: line.estimate } });
      });
    }
    let min = Infinity;
    let max = -Infinity;
    for (const line of protectionLines) {
      if (line.source !== "draft" && !(fitPendingOrderPrices && line.source === "position" && line.orderId)) continue;
      if (!Number.isFinite(line.price) || line.price <= 0) continue;
      min = Math.min(min, line.price);
      max = Math.max(max, line.price);
    }
    const bounds = tradingPriceBoundsRef.current;
    if (min !== bounds.min || max !== bounds.max) {
      tradingPriceBoundsRef.current = { min, max };
      chart?.resize();
    }
  }, [fitPendingOrderPrices, protectionLines, rememberMarkerContext]);

  useEffect(() => {
    refreshCurrentPriceLineRef.current = refreshCurrentPriceLine;
    if (chartRef.current) refreshCurrentPriceLine(chartRef.current);
  }, [trading, bars, refreshCurrentPriceLine]);

  useEffect(() => {
    drawingsRef.current = drawings;
    for (const drawing of drawings) {
      const linkedId = (drawing.extendData as { decisionSubmissionId?: string } | undefined)?.decisionSubmissionId;
      const overlay = linkedId && chartRef.current?.getOverlays({ id: drawing.id })[0];
      if (overlay && (overlay.extendData as { decisionSubmissionId?: string } | undefined)?.decisionSubmissionId !== linkedId) {
        chartRef.current?.overrideOverlay({ id: drawing.id, extendData: { ...overlay.extendData as object, decisionSubmissionId: linkedId } });
      }
    }
  }, [drawings]);

  useEffect(() => {
    volumeSourceRef.current = volumeSourceBars;
    if (chartRef.current) setDrawingVolumeBars(chartRef.current, volumeSourceBars);
  }, [volumeSourceBars]);

  useEffect(() => {
    hiddenChartMarkersRef.current = hiddenChartMarkers;
    if (chartRef.current) syncDrawingVisibility(chartRef.current, hiddenChartMarkers, timeframe, decisionContext);
  }, [hiddenChartMarkers, timeframe, decisionContext, drawings]);

  useEffect(() => {
    const selectedText = selectedDrawingId && drawings.some((drawing) => drawing.id === selectedDrawingId && drawing.name === "trainingTextBox")
      ? selectedDrawingId
      : "";
    primaryDrawingRef.current = selectedDrawingId;
    const chart = chartRef.current;
    if (!chart) return;
    highlightChartDrawings(chart, new Set(selectedDrawingId ? [selectedDrawingId, ...drawingSelection] : drawingSelection));
    chart.getOverlays({ groupId: USER_DRAWING_GROUP }).forEach((overlay) => {
      if (overlay.name === "trainingTextBox") chart.overrideOverlay({ id: overlay.id, needDefaultPointFigure: overlay.id === selectedText });
    });
  }, [drawings, selectedDrawingId, drawingSelection]);

  useEffect(() => {
    onDrawingsChangeRef.current = onDrawingsChange;
  }, [onDrawingsChange]);

  useEffect(() => {
    onDrawingSelectRef.current = onDrawingSelect;
  }, [onDrawingSelect]);

  useEffect(() => { onDrawingCancelRef.current = onDrawingCancel; }, [onDrawingCancel]);
  useEffect(() => { keepDrawingRef.current = keepDrawing; }, [keepDrawing]);
  useEffect(() => { if (priceSelectionMode && drawingKey) onDrawingCancelRef.current?.(); }, [drawingKey, priceSelectionMode]);
  useEffect(() => { if (hiddenDrawingRequested) onDrawingCancelRef.current?.(); }, [hiddenDrawingRequested]);
  useEffect(() => {
    drawingRequestRef.current = drawingRequest;
    if (!drawingRequest) return;
    chartRef.current?.getOverlays({ groupId: USER_DRAWING_GROUP }).filter(overlay => overlay.currentStep !== -1).forEach(overlay => {
      chartRef.current?.overrideOverlay({ id: overlay.id, styles: drawingRequest.styles as OverlayCreate["styles"], mode: drawingRequest.mode ?? "normal" });
    });
  }, [drawingRequest]);

  useEffect(() => {
    onDecisionSelectRef.current = onDecisionSelect;
  }, [onDecisionSelect]);

  useEffect(() => {
    onCorporateActionSelectRef.current = onCorporateActionSelect;
  }, [onCorporateActionSelect]);

  useEffect(() => {
    onProtectionPriceSelectRef.current = onProtectionPriceSelect;
  }, [onProtectionPriceSelect]);

  useEffect(() => {
    onProtectionLineMoveRef.current = onProtectionLineMove;
  }, [onProtectionLineMove]);

  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setScrollEnabled(!drawingActive && !priceSelectionMode);
    chart.setZoomEnabled(!drawingActive && !priceSelectionMode);
  }, [drawingActive, priceSelectionMode]);

  useEffect(() => {
    onCandleContextMenuRef.current = onCandleContextMenu;
  }, [onCandleContextMenu]);

  useEffect(() => {
    if (!drawingKey || !chartRef.current) return;
    const chart = chartRef.current;
    setDrawingInteraction(true, chart);
    if (drawingKey.startsWith("eraser:")) return () => setDrawingInteraction(false, chart);
    let disposed = false;
    let pendingId: string | null = null;
    const finishDrawing = () => {
      if (disposed) return;
      disposed = true;
      setDrawingInteraction(false, chart);
      onDrawingCancelRef.current?.();
    };
    const continueDrawing = () => {
      if (keepDrawingRef.current) queueMicrotask(createNext);
      else finishDrawing();
    };
    const createNext = () => {
      const drawingRequest = drawingRequestRef.current;
      if (disposed || !drawingRequest) return;
      const overlayId = chart.createOverlay({
        name: drawingRequest.name,
        groupId: USER_DRAWING_GROUP,
        ...(drawingRequest.name === "trainingTextBox" || (usesFreeAnnotationPosition(drawingRequest.name) && !annotationNeedsShapeHandles(drawingRequest.name)) ? { needDefaultPointFigure: false } : {}),
        mode: drawingRequest.mode ?? "normal",
        modeSensitivity: 8,
        styles: drawingRequest.styles as OverlayCreate["styles"],
        extendData: drawingRequest.extendData,
        onClick: clickAnnotation,
        onDoubleClick: event => doubleClickDrawing(event),
        onRightClick: rememberDrawingContext,
        onDrawStart: ({ overlay }) => applyDrawingAppearance(overlay),
        onDrawing: ({ chart: eventChart, overlay, x }) => {
          if (overlay.name !== "trainingPosition") normalizePositionDrawing(overlay.name, overlay.points, overlay.extendData);
          placeFreeAnnotationPoint(eventChart, overlay, x);
          if (isVariableDrawing(overlay.name) && overlay.currentStep <= 3) queueMicrotask(() => setCanFinishPath(overlay.currentStep >= 3 && !disposed));
        },
        onDrawEnd: ({ chart: eventChart, overlay }) => {
          normalizePositionDrawing(overlay.name, overlay.points, overlay.extendData);
          pendingId = null;
          if (isVariableDrawing(overlay.name)) setCanFinishPath(false);
          const points = completedDrawingPoints(overlay);
          if (!points) {
            eventChart.removeOverlay({ id: overlay.id });
            queueMicrotask(createNext);
            return;
          }
          if (points.length !== overlay.points.length) eventChart.overrideOverlay({ id: overlay.id, points });
          const down = drawingPointerDown.current;
          if (down?.overlay === overlay && down.shift) constrainDrawingAngle(eventChart, overlay);
          if (points.length === 1 && isDirectionPosition(overlay.name)) {
            const entry = points[0];
            const pixel = eventChart.convertToPixel(entry, { paneId: overlay.paneId });
            const size = eventChart.getSize(overlay.paneId, "main");
            if (!Array.isArray(pixel) && pixel.x != null && pixel.y != null && size) {
              const direction = overlay.name === "trainingLongPosition" ? -1 : 1;
              const x = pixel.x + Math.max(38, Math.min(110, size.width / 5));
              const yDelta = Math.max(20, Math.min(75, size.height / 6));
              const targets = eventChart.convertFromPixel([{ x, y: pixel.y - direction * yDelta }, { x, y: pixel.y + direction * yDelta }],
                { paneId: overlay.paneId }) as Overlay["points"];
              if (targets.every(point => point.value != null)) eventChart.overrideOverlay({ id: overlay.id, points: [entry, ...targets] });
            }
          }
          if (overlay.name === "trainingPolyline" && !("closed" in (overlay.extendData as object ?? {}))) {
            overlay.extendData = { ...(overlay.extendData as object), closed: false };
          }
          // Placement uses the selected tool's original gesture. Finished
          // drawings need fractional coordinates on every display timeframe.
          overlay.drawingMode = "continuous";
          if (usesFreeAnnotationPosition(overlay.name)) {
            const reference = drawingZoomReference(eventChart, overlay.paneId);
            if (reference) eventChart.overrideOverlay({ id: overlay.id, extendData: { ...overlay.extendData as object, drawingZoomReference: reference } });
            const bars = eventChart.getDataList();
            for (const point of overlay.points) {
              if (point.timestamp == null && point.dataIndex != null) point.timestamp = interpolatedDrawingTimestamp(bars, point.dataIndex);
            }
            enableFreeAnnotationMovement(overlay);
          }
          anchorDrawingNote(eventChart, overlay);
          syncTrainingTextBoxScale(eventChart, overlay, true);
          primaryDrawingRef.current = overlay.id;
          eventChart.overrideOverlay({
            id: overlay.id,
            ...(overlay.name === "trainingTextBox" ? { needDefaultPointFigure: true } : {}),
          });
          if (overlay.name !== "trainingPriceNote" && overlay.name !== "trainingPin" && !isArrowAnnotation(overlay.name) && editDrawingTextOnChart(overlay.name)
            && openAnnotationEditor(eventChart, overlay, keep => {
              pendingId = null;
              if (!keep) eventChart.removeOverlay({ id: overlay.id });
              continueDrawing();
            })) {
            pendingId = overlay.id;
            return;
          }
          onDrawingsChangeRef.current(getPersistedDrawings(eventChart, dataIndexOffsetRef.current));
          syncDrawingVisibility(eventChart, hiddenChartMarkersRef.current, timeframe, decisionContextRef.current);
          onDrawingSelectRef.current(overlay.id);
          continueDrawing();
        },
        onPressedMoveStart: startUserDrawingDrag,
        onPressedMoving: moveDrawing,
        onPressedMoveEnd: finishUserDrawingDrag,
        onSelected: ({ chart, overlay }) => {
          primaryDrawingRef.current = overlay.id;
          syncTrainingTextBoxScale(chart, overlay, true);
          chart.overrideOverlay({
            id: overlay.id,
            ...(overlay.name === "trainingTextBox" ? { needDefaultPointFigure: true } : {}),
          });
          onDrawingSelectRef.current(overlay.id);
        },
        onDeselected: ({ chart, overlay }) => {
          primaryDrawingRef.current = "";
          chart.overrideOverlay({
            id: overlay.id,
            ...(overlay.name === "trainingTextBox" ? { needDefaultPointFigure: false } : {}),
          });
          onDrawingSelectRef.current(null);
        },
        onRemoved: ({ chart: eventChart, overlay }) => {
          const wasDraft = uncommittedAnnotations.delete(overlay);
          if (wasDraft) closeAnnotationEditor(overlay);
          if (!wasDraft && !suppressDrawingEventsRef.current) {
            queueMicrotask(() => onDrawingsChangeRef.current(
              getPersistedDrawings(eventChart, dataIndexOffsetRef.current),
            ));
          }
          if (!suppressDrawingEventsRef.current && overlay.id === pendingId) finishDrawing();
        },
      });
      pendingId = typeof overlayId === "string" ? overlayId : null;
      if (!pendingId) finishDrawing();
    };
    createNext();
    return () => {
      disposed = true;
      setCanFinishPath(false);
      const suppressed = suppressDrawingEventsRef.current;
      suppressDrawingEventsRef.current = true;
      try { if (pendingId) chart.removeOverlay({ id: pendingId }); }
      finally { suppressDrawingEventsRef.current = suppressed; }
      setDrawingInteraction(false, chart);
    };
  }, [clickAnnotation, closeAnnotationEditor, doubleClickDrawing, drawingKey, finishUserDrawingDrag, openAnnotationEditor, rememberDrawingContext, setDrawingInteraction, startUserDrawingDrag, timeframe]);

  useEffect(() => {
    if (!drawingKey) return;
    const finishOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || annotationEditorRef.current ||
        (event.target instanceof HTMLElement && event.target.closest("input,textarea,select,dialog,[contenteditable]"))) return;
      if (chartRef.current && completeVariableDrawing(chartRef.current, false)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    document.addEventListener("keydown", finishOnEscape, true);
    return () => document.removeEventListener("keydown", finishOnEscape, true);
  }, [drawingKey]);

  useEffect(() => {
    if (!drawingsRestoreNonce || !chartRef.current) return;
    restoreDrawings(chartRef.current, drawingsRef.current);
  }, [drawingsRestoreNonce, restoreDrawings]);

  useEffect(() => {
    if (!clearNonce || !chartRef.current) return;
    suppressDrawingEventsRef.current = true;
    chartRef.current.removeOverlay({ groupId: USER_DRAWING_GROUP });
    suppressDrawingEventsRef.current = false;
    setDrawingInteraction(false);
    onDrawingCancelRef.current?.();
  }, [clearNonce, setDrawingInteraction]);

  useEffect(() => {
    if (!drawingActive || !containerRef.current) return;
    const container = containerRef.current;
    const preventTouchScroll = (event: TouchEvent) => {
      if (event.cancelable) event.preventDefault();
    };
    container.addEventListener("touchmove", preventTouchScroll, { passive: false, capture: true });
    return () => container.removeEventListener("touchmove", preventTouchScroll, { capture: true });
  }, [drawingActive]);

  useEffect(() => () => {
    if (longPressTimerRef.current != null) window.clearTimeout(longPressTimerRef.current);
  }, []);

  const resolveCandleAt = (clientX: number, clientY: number) => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return null;

    const bounds = container.getBoundingClientRect();
    const candlePane = chart.getSize("candle_pane", "root");
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    if (!candlePane || x < 0 || x > (chart.getSize("candle_pane", "main")?.width ?? candlePane.width) || y < candlePane.top || y > candlePane.top + candlePane.height) return null;

    const converted = chart.convertFromPixel([{ x, y }], { paneId: "candle_pane" });
    const point = Array.isArray(converted) ? converted[0] : converted;
    const dataIndex = Math.round(point?.dataIndex ?? Number.NaN);
    const bar = barsRef.current[dataIndex];
    if (!bar) return null;

    return {
      dataIndex: dataIndex + dataIndexOffsetRef.current,
      timestamp: bar.timestamp,
      referencePrice: bar.close,
    } satisfies CandleContextTarget;
  };

  const resolvePriceAt = (clientX: number, clientY: number) => {
    const chart = chartRef.current;
    const container = containerRef.current;
    if (!chart || !container) return null;
    const bounds = container.getBoundingClientRect();
    const candlePane = chart.getSize("candle_pane", "root");
    const x = clientX - bounds.left;
    const y = clientY - bounds.top;
    if (!candlePane || x < 0 || x > (chart.getSize("candle_pane", "main")?.width ?? candlePane.width) || y < candlePane.top || y > candlePane.top + candlePane.height) return null;
    const converted = chart.convertFromPixel([{ x, y }], { paneId: "candle_pane" });
    const point = Array.isArray(converted) ? converted[0] : converted;
    const value = Number(point?.value);
    return Number.isFinite(value) && value > 0 ? value : null;
  };

  const triggerCandleContext = (target: CandleContextTarget, options?: { preserveChartViewport?: boolean }) => {
    const now = Date.now();
    const previous = lastContextTriggerRef.current;
    if (!options?.preserveChartViewport && previous?.timestamp === target.timestamp && now - previous.triggeredAt < 900) return;
    lastContextTriggerRef.current = { timestamp: target.timestamp, triggeredAt: now };
    onCandleContextMenuRef.current(target, options);
  };

  const cancelLongPress = () => {
    if (longPressTimerRef.current != null) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
    touchStartRef.current = null;
  };

  const handleContextMouseDown = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (event.button === 0) {
      copyModifier.current = event.ctrlKey || event.metaKey;
      event.currentTarget?.focus({ preventScroll: true });
      const chart = chartRef.current;
      keepDistantChartClicksIndependent(chart, event.pageX, event.pageY);
      const overlay = unfinishedDrawing(chart);
      if (!chart || !overlay || overlay.groupId !== USER_DRAWING_GROUP || overlay.drawingMode !== "step") return;
      const bounds = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      const start = overlay.currentStep > 3 && overlay.name === "trainingPolyline"
        ? chart.convertToPixel(overlay.points[0], { paneId: overlay.paneId, absolute: true }) : null;
      const close = start && !Array.isArray(start) && start.x != null && start.y != null && Math.hypot(x - start.x, y - start.y) <= 9;
      drawingPointerDown.current = { overlay, step: overlay.currentStep, x, y, close: Boolean(close), shift: event.shiftKey };
      return;
    }
    if (event.button !== 2) return;
    if (annotationEditorRef.current || onDrawingPreparationCancel) {
      // Keep focus until contextmenu can discard the draft. Native chart
      // right-click handlers run on mousedown and must not see this gesture.
      event.preventDefault();
      event.stopPropagation();
      contextOperationRef.current = null;
      return;
    }
    contextOperationRef.current = drawingActive ? { kind: "drawing" } : priceSelectionMode ? { kind: "price-selection" } : null;
    setTradingTarget(null);
  };

  const handleContextMenu = (event: ReactMouseEvent<HTMLDivElement>) => {
    event.preventDefault();
    cancelLongPress();
    const operation = contextOperationRef.current;
    contextOperationRef.current = null;
    const editor = annotationEditorRef.current;
    if (editor || onDrawingPreparationCancel) {
      event.stopPropagation();
      if (editor) editor.complete(null);
      else onDrawingPreparationCancel?.();
      return;
    }
    const unfinished = drawingActive && operation?.kind === "drawing" && operation.id ? unfinishedDrawing(chartRef.current) : null;
    if (operation?.kind === "drawing" && operation.id && (!unfinished || unfinished.currentStep <= 1) && !priceSelectionMode) {
      if (drawingActive) onDrawingCancelRef.current?.();
      if (!drawingSelection.includes(operation.id)) setDrawingSelection([]);
      setDrawingMenu({ id: operation.id, x: event.clientX, y: event.clientY });
      onDrawingSelectRef.current(operation.id);
      return;
    }
    if (!enableCandleContextMenu || drawingActive || priceSelectionMode || (operation && operation.kind !== "marker")) {
      setTradingTarget(null);
      return;
    }
    if (operation?.kind === "marker") {
      if (trading) {
        trading.onOpen?.();
        setTradingTarget({ x: event.clientX, y: event.clientY, price: operation.line.price, scope: trading.scope, candle: null, marker: operation.line });
      } else setTradingTarget(null);
      return;
    }
    if (trading) {
      const rawPrice = resolvePriceAt(event.clientX, event.clientY);
      if (rawPrice == null) return;
      trading.onOpen?.();
      const tolerance = Math.abs((resolvePriceAt(event.clientX, event.clientY + 6) ?? resolvePriceAt(event.clientX, event.clientY - 6) ?? rawPrice) - rawPrice);
      const cancelIds = pendingOrderIdsAtPrice(showPendingOrderLines ? trading.cancellation?.orders ?? [] : [], rawPrice, tolerance);
      const candle = resolveCandleAt(event.clientX, event.clientY);
      setTradingTarget({ x: event.clientX, y: event.clientY, price: trading.normalizePrice?.(rawPrice) ?? Number(rawPrice.toFixed(pricePrecision)), scope: trading.scope, candle, ...(cancelIds.length ? { cancelIds } : {}) });
      return;
    }
    const target = resolveCandleAt(event.clientX, event.clientY);
    setTradingTarget(target ? { x: event.clientX, y: event.clientY, price: target.referencePrice, scope: "", candle: target } : null);
  };

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.pointerType === "touch") {
      copyModifier.current = event.ctrlKey || event.metaKey;
      keepDistantChartTapsIndependent(chartRef.current, event.pageX, event.pageY);
    }
    if (!enableCandleContextMenu) return;
    if (drawingActive || annotationEditorRef.current || onDrawingPreparationCancel) return;
    if (priceSelectionMode) return;
    if (event.pointerType !== "touch") return;
    const target = resolveCandleAt(event.clientX, event.clientY);
    if (!target) return;
    cancelLongPress();
    touchStartRef.current = { x: event.clientX, y: event.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTimerRef.current = null;
      touchStartRef.current = null;
      if (typeof navigator !== "undefined" && "vibrate" in navigator) navigator.vibrate(30);
      triggerCandleContext(target);
    }, 520);
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = touchStartRef.current;
    if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 10) return;
    cancelLongPress();
  };

  const handleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    const down = drawingPointerDown.current;
    const chart = chartRef.current;
    if (drawingActive && chart && down && unfinishedDrawing(chart) === down.overlay) {
      const bounds = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
      if (!(down.close && Math.hypot(x - down.x, y - down.y) <= 6 && completeVariableDrawing(chart, true, down.step - 1))) {
        replayDroppedDrawingClick(chart, down, { x, y, pageX: event.pageX, pageY: event.pageY, preventDefault: () => event.preventDefault() });
      }
      drawingPointerDown.current = null;
      return;
    }
    drawingPointerDown.current = null;
    if (!priceSelectionMode || drawingActive) return;
    const price = resolvePriceAt(event.clientX, event.clientY);
    if (price != null) onProtectionPriceSelectRef.current(priceSelectionMode, price);
  };

  const handleDrawingKeys = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || (event.key.toLowerCase() !== "c" && event.key.toLowerCase() !== "v") ||
      drawingActive || priceSelectionMode || window.getSelection()?.toString()) return;
    const chart = chartRef.current;
    if (!chart) return;
    const offset = dataIndexOffsetRef.current;
    const items = getPersistedDrawings(chart, offset);
    if (event.key.toLowerCase() === "c") {
      const ids = drawingSelection.length ? drawingSelection : [selectedDrawingId];
      const copied = items.filter(drawing => ids.includes(drawing.id));
      if (!copied.length) return;
      drawingClipboard.current = copied;
    } else {
      if (!drawingClipboard.current.length) return;
      const front = drawingFront(chart, items.map(item => item.zLevel));
      const copies = drawingClipboard.current.map((item, index) => offsetDrawingCopy(item, front + index + 1, chart.getDataList(), offset));
      const next = items.concat(copies);
      restoreDrawings(chart, next);
      onDrawingsChangeRef.current(next);
      setDrawingSelection(copies.map(copy => copy.id));
      onDrawingSelectRef.current(copies.at(-1)?.id ?? null);
    }
    event.preventDefault();
    event.stopPropagation();
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (priceSelectionMode && !drawingActive && event.pointerType === "touch") {
      const price = resolvePriceAt(event.clientX, event.clientY);
      if (price != null) {
        onProtectionPriceSelectRef.current(priceSelectionMode, price);
      }
    }
    cancelLongPress();
  };

  const priceSelectionLabel = priceSelectionMode === "stop-loss"
    ? "止损"
    : priceSelectionMode === "take-profit"
      ? "止盈"
      : "触发价";
  const settingsDrawing = drawings.find(item => item.id === drawingSettingsId);
  const menuDrawing = drawingMenu && drawings.find(item => item.id === drawingMenu.id);
  const linkedInspection = decisionContext?.selectedTradeKey && links.trades.has(decisionContext.selectedTradeKey);
  const selectedCount = drawings.filter(item => drawingSelection.includes(item.id) && item.visible).length;

  return <>{!hideDate && calendarClock !== undefined && <EconomicCalendar chart={calendarChart} clock={calendarClock} serverOffset={calendarServerOffset} timezone={timezone} timeframe={timeframe} />}{drawingTradeSelection && <div className="trade-inspection-bar drawing-trade-picker" ref={floatingBars["drawing-link"]}>
    <span role="status">{tradeMarkers.length ? "点选交易 · 已选 " + drawingTradeSelection.keys.length + " 笔" : "当前图表暂无交易 · 已选 " + drawingTradeSelection.keys.length + " 笔"}</span>
    <button type="button" className="ghost-button" disabled={!drawingTradeSelection.keys.length} onClick={drawingTradeSelection.clear}>清空</button>
    <button type="button" className="ghost-button" onClick={drawingTradeSelection.cancel}>取消</button>
    <button type="button" className="ghost-button" onClick={drawingTradeSelection.finish}>完成</button>
  </div>}{!drawingTradeSelection && (inspectedTradeId || linkedInspection) && onTradeInspectionClose && <div className="trade-inspection-bar" role="status" ref={floatingBars["trade-inspection-bar"]}>
    <button type="button" className="ghost-button" title={liveUpdates ? "恢复全部交易和计划，回到最新 K 线" : "恢复全部交易、计划和查看前的图表位置，保留当前训练进度"} onClick={onTradeInspectionClose}>{tradeInspectionReturnLabel}</button>
  </div>}{atrLegend && (
    <span className="live-sr-only">最近收盘 ATR({atrLegend.period}) {atrLegend.reading === "—" ? "暂无读数" : atrLegend.reading}</span>
  )}{[...protectionLines, ...(showPendingOrderLines ? pendingProtectionLines(trading?.cancellation, bars.at(-1)?.timestamp, pricePrecision) : [])].map(line => {
    if (!line.estimate) return null;
    const { label, estimate } = protectionLineText(line);
    return estimate ? <span className="live-sr-only" key={line.id}>{label} · {estimate}</span> : null;
  })}<div
    ref={containerRef}
    tabIndex={0}
    className={`chart-canvas${drawingActive ? " drawing-active" : ""}${priceSelectionMode ? " price-selecting" : ""}${tradeSelectionMode ? " trade-selecting" : ""}`}
    aria-label={drawingActive
      ? `${symbol} K线图，正在绘图`
      : priceSelectionMode
        ? `${symbol} K线图，点击选择${priceSelectionLabel}`
        : tradeSelectionMode
          ? `${symbol} K线图，点击选择要关联的交易`
          : enableCandleContextMenu
          ? symbol + " K线图，右键打开菜单，选择补写事前决策卡，或长按 K 线直接补写"
          : symbol + " K线图，仅用于查看和添加图表标记"}
    title={drawingActive
      ? "正在绘图：拖动手指不会滚动页面或平移图表"
      : priceSelectionMode
        ? `点击图表选择${priceSelectionLabel}`
        : tradeSelectionMode ? "点击买卖标记、平仓标记或交易连线"
          : enableCandleContextMenu ? trading ? undefined : "右键选择补写事前决策卡，或长按 K 线直接补写" : "仅用于查看行情和添加图表标记"}
    onClickCapture={handleClick}
    onKeyDown={handleDrawingKeys}
    onMouseDownCapture={handleContextMouseDown}
    onContextMenu={handleContextMenu}
    onPointerDown={handlePointerDown}
    onPointerMove={handlePointerMove}
    onPointerUp={handlePointerUp}
    onPointerCancel={cancelLongPress}
    onPointerLeave={() => {
      inspectionRef.current?.(null);
      cancelLongPress();
      onCorporateActionSelectRef.current("");
    }}
  />{!hiddenChartMarkers.includes("plans") && <ChartDecisionCards chart={cardChart} containerRef={containerRef} markers={decisionMarkers} cards={decisionCards} />}{annotationEditor && <ChartInlineDrawingEditor key={annotationEditor.overlay.id} text={annotationEditor.text}
    x={annotationEditor.x} y={annotationEditor.y} size={annotationEditor.size} plain={annotationEditor.plain} onComplete={annotationEditor.complete} />}
  {drawingMenu && menuDrawing && <ChartDrawingObjectMenu x={drawingMenu.x} y={drawingMenu.y} locked={menuDrawing.lock}
    onAction={action => runDrawingAction(menuDrawing.id, action)} onClose={() => setDrawingMenu(null)} />}
  {drawingActive && isVariableDrawing(drawingRequest?.name) && <button ref={floatingBars["drawing-path-done"]} className="drawing-path-done" type="button"
    disabled={!canFinishPath} title="至少选两个点，完成开放路径" onClick={() => { if (chartRef.current) completeVariableDrawing(chartRef.current, false); }}>完成路径</button>}
  {selectedCount > 1 && <button ref={floatingBars["drawing-selection-status"]} className="drawing-selection-status" type="button" title="取消多选"
    onClick={() => setDrawingSelection([])}>已选 {selectedCount} 项 ×</button>}
  {settingsDrawing && <DrawingSettings key={settingsDrawing.id} drawing={settingsDrawing} hidePrice={hidePrice} hideDate={hideDate}
    onApply={changes => applyDrawingSettings(settingsDrawing.id, changes)} onClose={() => setDrawingSettingsId("")} />}
  {tradingTarget && tradingTarget.scope === (trading?.scope ?? "") && <ChartTradingMenu key={`${tradingTarget.x}:${tradingTarget.y}:${tradingTarget.price}:${tradingTarget.protectionOnly}:${tradingTarget.marker?.id}`} target={tradingTarget} trading={trading} priceLabel={hidePrice ? "—" : tradingTarget.price.toFixed(pricePrecision)} onDecision={onCandleContextMenu} onClose={closeTradingMenu} />}{shiftHandle.x > 0 && <button className="chart-shift-handle" style={{ left: shiftHandle.x }}
    role="slider" aria-label="平移图表" aria-valuemin={50} aria-valuemax={95} aria-valuenow={100 - shiftHandle.percent}
    aria-valuetext={`右侧留白 ${Math.round(shiftHandle.percent)}%`} title="拖动三角设置留白；最新 K 线可见时缩放对齐，换根自动对齐；方向键微调，双击恢复"
    onPointerDown={event => { event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); }}
    onPointerMove={event => {
      if (!event.currentTarget.hasPointerCapture(event.pointerId) || !chartRef.current || !containerRef.current) return;
      const width = chartRef.current.getSize(PRICE_INDICATOR_PANE, "main")?.width ?? 0;
      if (width) changeChartShift(100 * (1 - (event.clientX - containerRef.current.getBoundingClientRect().left) / width));
    }}
    onPointerUp={event => { if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId); }}
    onDoubleClick={() => changeChartShift(20)} onKeyDown={event => {
      if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) {
        event.preventDefault(); changeChartShift(event.key === "Home" ? 50 : event.key === "End" ? 5 : shiftPercentRef.current + (event.key === "ArrowLeft" ? 2 : -2));
      }
    }} />}</>;
}

function syncCorporateActionMarkers(
  chart: Chart,
  markers: CorporateActionMarker[],
  onSelect: (id: string) => void,
) {
  chart.removeOverlay({ groupId: CORPORATE_ACTION_GROUP });
  markers.forEach((action) => {
    chart.createOverlay({
      name: "corporateActionMarker",
      groupId: CORPORATE_ACTION_GROUP,
      points: [{ timestamp: action.barTimestamp, value: action.price }],
      extendData: { ...action, onSelect },
      lock: true,
      zLevel: 32,
    });
  });
}

function corporateActionMarkerSignature(markers: CorporateActionMarker[]) {
  return markers.map((action) => [action.id, action.barTimestamp, action.price, action.label, action.date, action.description].join(":")).join("|");
}
