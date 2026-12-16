import type { Chart, Coordinate, Overlay, OverlayFigure } from "klinecharts";
import { usesFreeAnnotationPosition } from "./drawingCatalog.ts";

export type DrawingZoomReference = { barSpace: number; periodMs: number; pricePerPixel: number };
const restoredScales = new WeakMap<Chart, Map<string, DrawingZoomReference>>();
const periodMilliseconds = { second: 1_000, minute: 60_000, hour: 3_600_000, day: 86_400_000,
  week: 604_800_000, month: 2_629_746_000, year: 31_556_952_000 };

export function shareDrawingZoomReferences(chart: Chart, references: Map<string, DrawingZoomReference>) {
  restoredScales.set(chart, references);
}

export function drawingZoomReference(chart: Chart, paneId: string): DrawingZoomReference | undefined {
  const barSpace = chart.getBarSpace?.().bar;
  if (!barSpace || !Number.isFinite(barSpace) || barSpace < 0) return undefined;
  const period = chart.getPeriod?.();
  const periodMs = period ? periodMilliseconds[period.type] * period.span : 1;
  const height = chart.getSize?.(paneId, "main")?.height ?? 0;
  const prices = height > 0 && chart.convertFromPixel?.([{ y: height / 4 }, { y: height * 3 / 4 }], { paneId });
  const pricePerPixel = Array.isArray(prices) ? Math.abs(Number(prices[1]?.value) - Number(prices[0]?.value)) / (height / 2) : 0;
  return { barSpace, periodMs, pricePerPixel: Number.isFinite(pricePerPixel) ? pricePerPixel : 0 };
}

export function drawingZoomScale(chart: Chart | undefined, overlay: Overlay) {
  if (!chart) return 1;
  const current = drawingZoomReference(chart, overlay.paneId);
  if (!current) return 1;
  const data = overlay.extendData as { drawingZoomReference?: DrawingZoomReference } | undefined;
  let scales = restoredScales.get(chart);
  if (!scales) {
    scales = new Map();
    restoredScales.set(chart, scales);
  }
  const baseline = data?.drawingZoomReference ?? scales.get(overlay.id);
  if (!baseline) {
    scales.set(overlay.id, current);
    return 1;
  }
  const horizontal = current.barSpace / baseline.barSpace * (baseline.periodMs / current.periodMs);
  const vertical = current.pricePerPixel > 0 && baseline.pricePerPixel > 0 ? baseline.pricePerPixel / current.pricePerPixel : 1;
  const scale = Math.sqrt(horizontal * vertical);
  return scale > 0 && Number.isFinite(scale) ? scale : 1;
}

export function drawingZoomOrigin(overlay: Overlay, coordinates: Coordinate[], pane: { width: number; height: number }) {
  if (coordinates?.length !== 1 || !usesFreeAnnotationPosition(overlay.name) || overlay.name === "trainingText") return undefined;
  const data = overlay.extendData as { viewportX?: number; viewportY?: number } | undefined;
  return overlay.name === "trainingAnchoredNote" && data?.viewportX != null && data.viewportY != null
    ? { x: data.viewportX * pane.width, y: data.viewportY * pane.height }
    : coordinates[0];
}

type ZoomAttrs = Partial<Coordinate> & { width?: number; height?: number; r?: number; coordinates?: Coordinate[] };
type ZoomStyles = Record<string, unknown>;
const dimensions = ["width", "height", "r"] as const;
const textDimensions = ["size", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom", "borderSize", "borderRadius"];

export function zoomDrawingFigure(figure: OverlayFigure, scale: number, origin: Coordinate | undefined, base: ZoomStyles = {}) {
  if (scale === 1) return figure;
  const styles = { ...base, ...figure.styles as ZoomStyles };
  const keys = figure.type === "text" ? textDimensions : ["size", "borderSize", "borderRadius"];
  for (const key of keys) {
    if (typeof styles[key] === "number") styles[key] *= scale;
  }
  // Custom text figures may supply an explicit line height even without an origin.
  const project = (attrs: ZoomAttrs): ZoomAttrs => {
    if (!origin) return figure.type === "text" && attrs.height != null ? { ...attrs, height: attrs.height * scale } : attrs;
    const result = { ...attrs };
    if (attrs.coordinates) result.coordinates = attrs.coordinates.map(point => ({
      x: origin.x + (point.x - origin.x) * scale, y: origin.y + (point.y - origin.y) * scale,
    }));
    if (attrs.x != null) result.x = origin.x + (attrs.x - origin.x) * scale;
    if (attrs.y != null) result.y = origin.y + (attrs.y - origin.y) * scale;
    for (const dimension of dimensions) {
      if (attrs[dimension] != null) result[dimension] = attrs[dimension] * scale;
    }
    return result;
  };
  const attrs = Array.isArray(figure.attrs) ? figure.attrs.map(project) : project(figure.attrs as ZoomAttrs);
  return { ...figure, attrs, styles };
}
