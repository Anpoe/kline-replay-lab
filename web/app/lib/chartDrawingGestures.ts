import type { Chart, Coordinate, MouseTouchEvent, Overlay, Point } from "klinecharts";
import { rectangleControlPoints } from "./rectangleDrawing.ts";
import { annotationNeedsShapeHandles, usesFreeAnnotationPosition } from "./drawingCatalog.ts";

type NativeOverlay = Overlay & { forceComplete?: () => void };
type NativeDrawingHost = {
  _chartEvent?: {
    mouseClickEvent(event: MouseTouchEvent): boolean;
    _event?: {
      _clickTimeoutId: unknown;
      _clickCoordinate: Coordinate;
      _resetClickTimeout(): void;
      _tapTimeoutId?: unknown;
      _tapCoordinate?: Coordinate;
      _resetTapTimeout?: () => void;
    };
  };
  getChartStore?: () => {
    getProgressOverlayInfo(): { overlay: NativeOverlay } | null;
    progressOverlayComplete(): void;
  };
};

export type DrawingPointerDown = { overlay: Overlay; step: number; x: number; y: number; close?: boolean; shift?: boolean };

export function unfinishedDrawing(chart: Chart | null) {
  return (chart as NativeDrawingHost | null)?.getChartStore?.().getProgressOverlayInfo()?.overlay ?? null;
}

export function keepDistantChartClicksIndependent(chart: Chart | null, pageX: number, pageY: number) {
  const click = (chart as NativeDrawingHost | null)?._chartEvent?._event;
  if (click?._clickTimeoutId == null || !click._clickCoordinate || typeof click._resetClickTimeout !== "function") return;
  const { x, y } = click._clickCoordinate;
  // Match KLineCharts' own distance check before it discards a second click.
  if (Math.abs(pageX - x) + Math.abs(pageY - y) >= 5) click._resetClickTimeout();
}

export function keepDistantChartTapsIndependent(chart: Chart | null, pageX: number, pageY: number) {
  const tap = (chart as NativeDrawingHost | null)?._chartEvent?._event;
  if (tap?._tapTimeoutId == null || !tap._tapCoordinate || typeof tap._resetTapTimeout !== "function") return;
  const { x, y } = tap._tapCoordinate;
  if (Math.abs(pageX - x) + Math.abs(pageY - y) >= 30) tap._resetTapTimeout();
}

export function resetChartClickPair(chart: Chart) {
  const event = (chart as NativeDrawingHost)._chartEvent?._event;
  if (event?._clickTimeoutId != null) event._resetClickTimeout();
  if (event?._tapTimeoutId != null) event._resetTapTimeout?.();
}

/** Keep click-based placement, but preserve the position between candle centers. */
export function placeFreeAnnotationPoint(chart: Chart, overlay: Overlay, x: number | undefined) {
  if (x == null || !usesFreeAnnotationPosition(overlay.name)) return;
  if (overlay.name === "trainingSignpost" && overlay.points.length > 1) return;
  const point = overlay.points.at(-1);
  if (point?.dataIndex == null) return;
  const center = chart.convertToPixel({ dataIndex: point.dataIndex }, { paneId: overlay.paneId });
  const barWidth = chart.getBarSpace().bar;
  if (!Array.isArray(center) && center.x != null && barWidth > 0) {
    point.dataIndex += (x - center.x) / barWidth;
    point.timestamp = undefined;
  }
}

/** After placement, use KLineCharts' native fractional-index drag handling. */
export function enableFreeAnnotationMovement(overlay: Overlay) {
  if (!usesFreeAnnotationPosition(overlay.name)) return;
  overlay.drawingMode = "continuous";
  overlay.mode = "normal";
  if (!annotationNeedsShapeHandles(overlay.name) || overlay.points.length < 2) overlay.needDefaultPointFigure = false;
}

export function isVariableDrawing(name: string | undefined) {
  return name === "trainingPath" || name === "trainingPolyline" || name === "trainingGhostFeed";
}

export function replayDroppedDrawingClick(chart: Chart, down: DrawingPointerDown, event: MouseTouchEvent) {
  const overlay = unfinishedDrawing(chart);
  if (overlay !== down.overlay || overlay.drawingMode !== "step" || overlay.currentStep !== down.step ||
    Math.hypot(event.x - down.x, event.y - down.y) > 6) return false;
  // KLineCharts 10 drops a quick second click when it is too far away to count
  // as a double click. Send only that unconsumed native click back to its dispatcher.
  return (chart as NativeDrawingHost)._chartEvent?.mouseClickEvent(event) ?? false;
}

export function completeVariableDrawing(chart: Chart, closed: boolean, placedCount?: number) {
  const store = (chart as NativeDrawingHost).getChartStore?.();
  const overlay = store?.getProgressOverlayInfo()?.overlay;
  if (!store || !overlay?.forceComplete || !isVariableDrawing(overlay.name)) return false;
  const points = overlay.points.slice(0, placedCount ?? overlay.currentStep - 1);
  if (points.length < (closed ? 3 : 2)) return false;
  if (overlay.name === "trainingPolyline") overlay.extendData = { ...(overlay.extendData as object), closed };
  overlay.points = points;
  overlay.forceComplete();
  store.progressOverlayComplete();
  overlay.onDrawEnd?.({ chart, overlay });
  return true;
}

export function constrainDrawingAngle(chart: Chart, overlay: Overlay) {
  const rectangle = overlay.name === "trainingRectangle";
  const square = rectangle || overlay.name === "trainingEllipse";
  if (!square && !["segment", "straightLine", "rayLine", "trainingArrow"].includes(overlay.name)) return;
  const [a, b] = chart.convertToPixel(overlay.points.slice(0, 2), { paneId: overlay.paneId }) as Coordinate[];
  if (!a || !b) return;
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return;
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4;
  const length = square ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.hypot(dx, dy);
  const x = a.x + length * (square ? Math.sign(dx || 1) : Math.cos(angle));
  const y = a.y + length * (square ? Math.sign(dy || 1) : Math.sin(angle));
  const [point] = chart.convertFromPixel([{ x, y }], { paneId: overlay.paneId }) as Overlay["points"];
  if (point?.dataIndex == null || point.value == null) return;
  if (square) {
    const converted = chart.convertToPixel({ dataIndex: point.dataIndex }, { paneId: overlay.paneId });
    if (!Array.isArray(converted) && converted.x != null) {
      const [adjusted] = chart.convertFromPixel([{ y: a.y + Math.sign(dy || 1) * Math.abs(converted.x - a.x) }],
        { paneId: overlay.paneId }) as Overlay["points"];
      if (adjusted?.value != null) point.value = adjusted.value;
    }
  }
  const points = [overlay.points[0], point];
  chart.overrideOverlay({ id: overlay.id, points: rectangle ? rectangleControlPoints(points) : points });
}

export function cutDrawingStroke(points: Partial<Point>[], pixels: Coordinate[], center: Coordinate, radius: number) {
  const pieces: Partial<Point>[][] = [];
  let piece: Partial<Point>[] = [];
  let removed = false;
  const finish = () => { if (piece.length > 1) pieces.push(piece); piece = []; };
  const fractionPoint = (index: number, t: number) => {
    const a = points[index], b = points[index + 1];
    if (t === 0) return a;
    if (t === 1) return b;
    const lerp = (key: "timestamp" | "dataIndex" | "value") => {
      const start = a[key], end = b[key];
      return start != null && end != null ? start + (end - start) * t : start ?? end;
    };
    return { timestamp: lerp("timestamp"), dataIndex: lerp("dataIndex"), value: lerp("value") };
  };
  for (let i = 0; i + 1 < Math.min(points.length, pixels.length); i++) {
    const a = pixels[i], b = pixels[i + 1];
    const x = a.x - center.x, y = a.y - center.y, dx = b.x - a.x, dy = b.y - a.y;
    const aa = dx * dx + dy * dy, bb = 2 * (x * dx + y * dy), cc = x * x + y * y - radius * radius;
    const discriminant = bb * bb - 4 * aa * cc;
    const roots = aa && discriminant > 0 ? [(-bb - Math.sqrt(discriminant)) / (2 * aa), (-bb + Math.sqrt(discriminant)) / (2 * aa)] : [];
    const ends = [0, ...roots.filter(t => t > 0 && t < 1), 1];
    for (let j = 1; j < ends.length; j++) {
      const from = ends[j - 1], to = ends[j], mid = (from + to) / 2;
      if ((x + dx * mid) ** 2 + (y + dy * mid) ** 2 < radius * radius) { removed = true; finish(); }
      else {
        if (!piece.length) piece.push(fractionPoint(i, from));
        piece.push(fractionPoint(i, to));
      }
    }
  }
  finish();
  return removed ? pieces : null;
}
