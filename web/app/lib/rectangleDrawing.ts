import type { OverlayFigure, OverlayTemplate, Point } from "klinecharts";
import { drawingFill } from "./drawingStyles.ts";
import { readDrawingOptions } from "./drawingOptions.ts";
import { drawingTextAppearance, drawingTextLines } from "./drawingFigures.ts";

// Keep the saved two diagonal anchors; the other two handles exist only on canvas.
export function rectangleControlPoints(points: Array<Partial<Point>>) {
  const [start, end] = points;
  if (!start || !end) return points;
  return [{ ...start }, { ...end }, { ...end, value: start.value }, { ...start, value: end.value }];
}

export const rectangleOverlay: OverlayTemplate = {
  name: "trainingRectangle",
  totalStep: 3,
  needDefaultPointFigure: true,
  needDefaultXAxisFigure: true,
  needDefaultYAxisFigure: true,
  performEventMoveForDrawing: ({ points }) => {
    if (points.length >= 2) points.splice(0, points.length, ...rectangleControlPoints(points));
  },
  performEventPressedMove: ({ points, performPointIndex, performPoint }) => {
    if (points.length < 2) return;
    if (performPointIndex === 2) {
      points[0].value = performPoint.value;
      points[1] = { ...points[1], timestamp: performPoint.timestamp, dataIndex: performPoint.dataIndex };
    } else if (performPointIndex === 3) {
      points[0] = { ...points[0], timestamp: performPoint.timestamp, dataIndex: performPoint.dataIndex };
      points[1].value = performPoint.value;
    }
    points.splice(0, points.length, ...rectangleControlPoints(points));
  },
  createPointFigures: ({ overlay, coordinates, bounding }) => {
    if (coordinates.length < 2) return [];
    const [start, end] = coordinates;
    const styles = overlay.styles;
    const options = readDrawingOptions(overlay.extendData);
    const color = styles?.rect?.borderColor ?? styles?.line?.color ?? "#2962ff";
    const borderSize = styles?.rect?.borderSize ?? styles?.line?.size ?? 2;
    const left = options.extendLeft ? 0 : Math.min(start.x, end.x);
    const right = options.extendRight ? bounding.width : Math.max(start.x, end.x);
    const top = Math.min(start.y, end.y), height = Math.abs(end.y - start.y);
    const figures: OverlayFigure[] = [{
      type: "rect",
      attrs: { x: left, y: top, width: Math.max(0, right - left), height },
      styles: { style: options.showFill === false ? "stroke" : borderSize === 0 ? "fill" : "stroke_fill",
        color: options.fill ?? (borderSize === 0 ? drawingFill(color, 56) : styles?.rect?.color ?? drawingFill(color, 36)), borderColor: color, borderSize,
        borderStyle: styles?.rect?.borderStyle ?? "solid", borderDashedValue: styles?.rect?.borderDashedValue ?? [4, 4] },
      ignoreEvent: overlay.currentStep !== -1,
    }];
    if (options.middle) figures.push({ type: "line", attrs: { coordinates: [{ x: left, y: top + height / 2 }, { x: right, y: top + height / 2 }] }, styles: { ...styles?.line, color } });
    const textSize = styles?.text?.size ?? 14;
    const lines = options.text ? drawingTextLines(options.text, textSize, options.textWrap) : [];
    lines.forEach((text, index) => figures.push({
      type: "text", attrs: { x: (left + right) / 2, y: top + height / 2 + (index - (lines.length - 1) / 2) * textSize * 1.3,
        text, align: "center", baseline: "middle" },
      styles: { ...drawingTextAppearance(options, styles?.text?.color ?? color), size: textSize },
    }));
    return figures;
  },
};
