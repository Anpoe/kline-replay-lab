import type { Chart, Overlay, OverlayEvent, OverlayFigure } from "klinecharts";
import { annotationText } from "./drawingAnnotations.ts";
import { plainDrawingTextLayout, plainDrawingTextStyle } from "./drawingFigures.ts";
import { readDrawingOptions } from "./drawingOptions.ts";
import { interpolatedDrawingIndex, interpolatedDrawingTimestamp } from "./timeframeView.ts";
import { drawingZoomScale } from "./drawingZoom.ts";

export function chartTextBoxStyle(overlay: Overlay, chart?: Chart) {
  const data = overlay.extendData as { textBoxWidth?: number; textBoxHeight?: number } | undefined;
  const options = readDrawingOptions(data);
  const text = overlay.styles?.text;
  const style = plainDrawingTextStyle(options, text?.size ?? 18, text?.color ?? overlay.styles?.line?.color ?? "#2962ff", text?.family);
  const width = data?.textBoxWidth;
  const height = data?.textBoxHeight;
  return { style, width, height, scale: drawingZoomScale(chart, overlay) };
}

export function chartTextBoxLayout(text: string, box: ReturnType<typeof chartTextBoxStyle>) {
  const { style, width, height, scale } = box;
  const wrap = width == null ? style.wrap : Math.min(style.wrap ?? Infinity, Math.max(1, width - style.paddingLeft - style.paddingRight));
  const layout = plainDrawingTextLayout(text, { ...style, wrap });
  return {
    lines: layout.lines, wrap: wrap == null ? undefined : wrap * scale,
    width: Math.max(width ?? 0, layout.width) * scale, height: Math.max(height ?? 0, layout.height) * scale,
    style: { ...style, size: style.size * scale, lineHeight: style.lineHeight * scale, borderSize: style.borderSize * scale,
      paddingLeft: style.paddingLeft * scale, paddingRight: style.paddingRight * scale, paddingTop: style.paddingTop * scale, paddingBottom: style.paddingBottom * scale },
  };
}

type TextBounds = { x: number; y: number; width: number; height: number };
const corners = [
  { left: true, top: true }, { left: false, top: true },
  { left: true, top: false }, { left: false, top: false },
];
const handleKeys = corners.map((_, index) => `text-box-corner-${index}`);

export function chartTextBoxHandles(box: TextBounds): OverlayFigure[] {
  return corners.map(({ left, top }, index) => ({
    key: handleKeys[index], type: "rect",
    attrs: { x: box.x + (left ? 0 : box.width) - 4, y: box.y + (top ? 0 : box.height) - 4, width: 8, height: 8 },
    styles: { style: "stroke_fill", color: "#111a1d", borderColor: "#85a9cf", borderSize: 1, borderRadius: 2, borderStyle: "solid" },
  }));
}

export function resizeChartTextBox(box: TextBounds, corner: typeof corners[number], dx: number, dy: number, minHeight: (width: number) => number, minWidth = 24) {
  const width = Math.max(minWidth, box.width + (corner.left ? -dx : dx));
  const height = Math.max(minHeight(width), box.height + (corner.top ? -dy : dy));
  return {
    x: box.x + (corner.left ? box.width - width : 0),
    y: box.y + (corner.top ? box.height - height : 0),
    width, height,
  };
}

type ResizeStart = { bounds: TextBounds; corner: typeof corners[number]; pageX: number; pageY: number; index: number; value?: number };
const resizing = new WeakMap<Overlay, ResizeStart>();

export function startChartTextBoxResize({ chart, overlay, figure, pageX, pageY }: OverlayEvent<unknown>) {
  const corner = corners[handleKeys.indexOf(figure?.key ?? "")];
  if (!corner || pageX == null || pageY == null) return;
  const point = overlay.points[0];
  const index = point?.timestamp == null ? point?.dataIndex : interpolatedDrawingIndex(chart.getDataList(), point.timestamp) ?? point.dataIndex;
  if (index == null) return;
  const pixel = chart.convertToPixel({ dataIndex: index, value: point.value }, { paneId: overlay.paneId });
  if (Array.isArray(pixel) || pixel.x == null || pixel.y == null) return;
  const { width, height } = chartTextBoxLayout(annotationText(overlay.extendData), chartTextBoxStyle(overlay, chart));
  resizing.set(overlay, { bounds: { x: pixel.x, y: pixel.y, width, height }, corner, pageX, pageY, index, value: point.value });
}

export function moveChartTextBoxResize({ chart, overlay, pageX, pageY }: OverlayEvent<unknown>) {
  const start = resizing.get(overlay);
  if (!start || pageX == null || pageY == null) return false;
  const box = chartTextBoxStyle(overlay, chart);
  const text = annotationText(overlay.extendData);
  const frame = resizeChartTextBox(start.bounds, start.corner, pageX - start.pageX, pageY - start.pageY,
    width => chartTextBoxLayout(text, { ...box, width: width / box.scale, height: undefined }).height, 24 * box.scale);
  const index = start.index + (frame.x - start.bounds.x) / chart.getBarSpace().bar;
  const converted = chart.convertFromPixel([{ y: frame.y }], { paneId: overlay.paneId });
  const point = Array.isArray(converted) ? converted[0] : converted;
  const value = frame.y === start.bounds.y ? start.value : point?.value ?? start.value;
  chart.overrideOverlay({
    id: overlay.id,
    points: [{ dataIndex: index, timestamp: interpolatedDrawingTimestamp(chart.getDataList(), index), value }],
    extendData: { ...overlay.extendData as object, textBoxWidth: frame.width / box.scale, textBoxHeight: frame.height / box.scale },
  });
  return true;
}

export function finishChartTextBoxResize(overlay: Overlay) {
  resizing.delete(overlay);
}
