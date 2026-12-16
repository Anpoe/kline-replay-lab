import type { Chart, Coordinate, Overlay, OverlayFigure } from "klinecharts";
import { drawingTextMeasure } from "./drawingFigures.ts";
import { drawingLinePattern, drawingStrokePattern } from "./drawingStyles.ts";
import { chartTextBoxHandles } from "./drawingTextBox.ts";
import { drawingZoomOrigin, drawingZoomScale, zoomDrawingFigure } from "./drawingZoom.ts";

const highlightedByChart = new WeakMap<Chart, ReadonlySet<string>>();
const styledOverlays = new WeakSet<Overlay>();

export function isChartDrawingSelected(chart: Chart, id: string) {
  return highlightedByChart.get(chart)?.has(id) === true;
}

export function highlightChartDrawings(chart: Chart, selection: ReadonlySet<string>) {
  const old = highlightedByChart.get(chart);
  highlightedByChart.set(chart, selection);
  const changed = [...new Set([...(old ?? []), ...selection])].filter(id => Boolean(old?.has(id)) !== selection.has(id));
  for (const id of changed) chart.overrideOverlay({ id });
}

type FigureAttributes = Partial<Coordinate> & {
  coordinates?: Coordinate[]; r?: number; width?: number; height?: number;
  text?: string; align?: string; baseline?: string;
};

type BoundsTextStyle = {
  size?: number; family?: string; weight?: string | number;
  paddingTop?: number; paddingBottom?: number; paddingLeft?: number; paddingRight?: number;
};

export function drawingSelectionFigure(figures: readonly OverlayFigure[], pane: { width: number; height: number }, textDefaults: BoundsTextStyle = {}) {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  const include = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    left = Math.min(left, x); right = Math.max(right, x);
    top = Math.min(top, y); bottom = Math.max(bottom, y);
  };
  for (const figure of figures) {
    for (const attrs of (Array.isArray(figure.attrs) ? figure.attrs : [figure.attrs]) as FigureAttributes[]) {
      if (!attrs) continue;
      if (attrs.coordinates) {
        attrs.coordinates.forEach(({ x, y }) => include(x, y));
      } else if (attrs.x != null && attrs.y != null) {
        const { x, y, width, height, r = 0 } = attrs;
        if (figure.type === "text" && attrs.text) {
          const { size = 12, family = "Helvetica Neue", weight = "normal", paddingTop = 0, paddingBottom = 0,
            paddingLeft = 0, paddingRight = 0 } = { ...textDefaults, ...figure.styles as BoundsTextStyle };
          const w = width ?? drawingTextMeasure(size, weight, family)(attrs.text) + paddingLeft + paddingRight;
          const h = height ?? size + paddingTop + paddingBottom;
          const dx = attrs.align === "center" ? w / 2 : attrs.align === "right" || attrs.align === "end" ? w : 0;
          const dy = attrs.baseline === "middle" ? h / 2 : ["bottom", "alphabetic", "ideographic"].includes(attrs.baseline ?? "") ? h : 0;
          include(x - dx, y - dy); include(x - dx + w, y - dy + h);
        } else {
          include(x - r, y - r); include(x + (width ?? r), y + (height ?? r));
        }
      }
    }
  }
  if (right < 0 || bottom < 0 || left > pane.width || top > pane.height) return undefined;
  const padding = 4;
  const x = Math.max(0.5, left - padding), y = Math.max(0.5, top - padding);
  const width = Math.min(pane.width - 0.5, right + padding) - x;
  const height = Math.min(pane.height - 0.5, bottom + padding) - y;
  if (width <= 0 || height <= 0) return undefined;
  const dotted = drawingStrokePattern("dotted");
  return { key: "drawing-selection-outline", type: "rect", ignoreEvent: true,
    attrs: { x, y, width, height }, styles: { style: "stroke", borderSize: 1, borderRadius: 0,
      borderColor: "rgba(170, 194, 207, .42)", borderStyle: dotted.style, borderDashedValue: dotted.dashedValue },
  } satisfies OverlayFigure;
}

export function normalizeDrawingFigureStroke(figure: OverlayFigure, styles: Overlay["styles"]): OverlayFigure {
  if (figure.type === "line" || figure.type === "arc") {
    const stroke = { ...styles?.[figure.type], ...figure.styles as Partial<{ style: string; dashedValue: number[]; size: number }> };
    const pattern = drawingLinePattern(stroke.style, stroke.dashedValue);
    return pattern === "solid" ? figure : { ...figure, styles: { ...figure.styles as object, ...drawingStrokePattern(pattern, stroke.size) } };
  }
  if (figure.type !== "rect" && figure.type !== "polygon" && figure.type !== "circle") return figure;
  const border = { ...styles?.[figure.type], ...figure.styles as Partial<{ borderStyle: string; borderDashedValue: number[]; borderSize: number }> };
  const pattern = drawingLinePattern(border.borderStyle, border.borderDashedValue);
  if (pattern === "solid") return figure;
  const stroke = drawingStrokePattern(pattern, border.borderSize);
  return { ...figure, styles: { ...figure.styles as object, borderStyle: stroke.style, borderDashedValue: stroke.dashedValue } };
}

export function applyDrawingAppearance(overlay: Overlay) {
  const render = overlay.createPointFigures;
  if (!render || styledOverlays.has(overlay)) return;
  styledOverlays.add(overlay);
  overlay.createPointFigures = params => {
    const result = render.call(overlay, params);
    const origin = drawingZoomOrigin(overlay, params.coordinates, params.bounding);
    const scale = origin || overlay.name === "trainingTextBox" ? drawingZoomScale(params.chart, overlay) : 1;
    const figures = (Array.isArray(result) ? result : [result]).map(figure => {
      const normalized = normalizeDrawingFigureStroke(figure, overlay.styles);
      if (scale === 1) return normalized;
      const type = figure.type as keyof NonNullable<Overlay["styles"]>;
      const defaults = params.chart.getStyles().overlay[type] as Record<string, unknown> | undefined;
      const configured = overlay.styles?.[type] as Record<string, unknown> | undefined;
      const zoomed = zoomDrawingFigure(normalized, scale, origin, { ...defaults, ...configured });
      return normalizeDrawingFigureStroke(zoomed, overlay.styles);
    });
    if (overlay.currentStep !== -1 || !isChartDrawingSelected(params.chart, overlay.id)) return figures;
    const outline = drawingSelectionFigure(figures, params.bounding, { ...params.chart.getStyles().overlay.text, ...overlay.styles?.text });
    if (!outline) return figures;
    const box = overlay.name === "trainingText" && !overlay.lock
      ? figures.find(figure => figure.type === "rect" && figure.key === "annotation")
      : undefined;
    return [...figures, outline, ...(box ? chartTextBoxHandles(box.attrs as Parameters<typeof chartTextBoxHandles>[0]) : [])];
  };
}
