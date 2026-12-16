import type { Coordinate, OverlayPerformEventParams } from "klinecharts";
import { arrow, drawingOverlay, drawingTextLines, interpolate, sampledCurve } from "./drawingFigures.ts";
import { chartTextBoxLayout, chartTextBoxStyle } from "./drawingTextBox.ts";
import { annotationLabelPoint, annotationText, editingChartText } from "./drawingAnnotations.ts";
import { arrowMarkDirections } from "./drawingCatalog.ts";
import type { FigureContext } from "./drawingFigures.ts";

const tau = Math.PI * 2;
const distance = (a: Coordinate, b: Coordinate) => Math.hypot(b.x - a.x, b.y - a.y);
const polar = (center: Coordinate, radius: number, angle: number) => ({
  x: center.x + radius * Math.cos(angle), y: center.y + radius * Math.sin(angle),
});

const arcFromPoints = (a: Coordinate, b: Coordinate, c: Coordinate) => {
  const bx = b.x - a.x, by = b.y - a.y, cx = c.x - a.x, cy = c.y - a.y;
  const determinant = 2 * (bx * cy - by * cx);
  if (Math.abs(determinant) < 0.001) return [a, b, c];
  const bb = bx ** 2 + by ** 2, cc = cx ** 2 + cy ** 2;
  const center = { x: a.x + (bb * cy - cc * by) / determinant, y: a.y + (bx * cc - cx * bb) / determinant };
  const angle = (point: Coordinate) => Math.atan2(point.y - center.y, point.x - center.x);
  const start = angle(a), forward = (theta: number) => (theta - start + tau) % tau;
  const end = forward(angle(c));
  const sweep = forward(angle(b)) <= end ? end : end - tau;
  return sampledCurve(ratio => polar(center, distance(center, a), start + sweep * ratio));
};

export const variableDrawingAnchors: Readonly<Partial<Record<string, number>>> = {
  trainingPath: 2, trainingPolyline: 2, trainingGhostFeed: 2,
};

export const geometryOverlays = [
  drawingOverlay("trainingCrossLine", 1, ctx => {
    const [{ x, y }] = ctx.coordinates;
    return [ctx.line([{ x: 0, y }, { x: ctx.bounding.width, y }]), ctx.line([{ x, y: 0 }, { x, y: ctx.bounding.height }])];
  }),
  drawingOverlay("trainingTrendAngle", 2, ctx => {
    const [a, b] = ctx.coordinates;
    if (!b) return [];
    const theta = Math.atan2(b.y - a.y, b.x - a.x);
    const radius = Math.min(28, distance(a, b));
    return [ctx.line([a, b]), ctx.line([a, { x: a.x + 46, y: a.y }], true),
      ctx.line(sampledCurve(ratio => polar(a, radius, theta * ratio), 24)),
      ctx.label(polar(a, radius + 7, theta / 2), `${Math.round(-theta * 180 / Math.PI)}°`)];
  }),
  drawingOverlay("trainingArrow", 2, ctx => ctx.coordinates[1] ? arrow(ctx, ctx.coordinates[0], ctx.coordinates[1]) : []),
  drawingOverlay("trainingCircle", 2, ctx => {
    const [a, b] = ctx.coordinates;
    return b ? [ctx.polygon(sampledCurve(ratio => polar(a, distance(a, b), tau * ratio)))] : [];
  }),
  drawingOverlay("trainingEllipse", 2, ctx => {
    const [a, b] = ctx.coordinates;
    if (!b) return [];
    const center = interpolate(a, b, 0.5);
    return [ctx.polygon(sampledCurve(ratio => ({
      x: center.x + (b.x - a.x) * Math.cos(tau * ratio) / 2,
      y: center.y + (b.y - a.y) * Math.sin(tau * ratio) / 2,
    })))];
  }),
  drawingOverlay("trainingTriangle", 3, ctx => ctx.coordinates.length >= 3 ? [ctx.polygon(ctx.coordinates)] : [ctx.line(ctx.coordinates)]),
  drawingOverlay("trainingRotatedRectangle", 3, ctx => {
    const [a, b, c] = ctx.coordinates;
    if (!c) return [ctx.line(ctx.coordinates)];
    const length = distance(a, b);
    if (length === 0) return [];
    const normal = { x: (a.y - b.y) / length, y: (b.x - a.x) / length };
    const depth = (c.x - b.x) * normal.x + (c.y - b.y) * normal.y;
    const offset = (p: Coordinate) => ({ x: p.x + normal.x * depth, y: p.y + normal.y * depth });
    return [ctx.polygon([a, b, offset(b), offset(a)])];
  }),
  drawingOverlay("trainingArc", 3, ctx => {
    const [a, b, c] = ctx.coordinates;
    return [ctx.line(c ? arcFromPoints(a, b, c) : ctx.coordinates)];
  }),
  ...(["trainingCurve", "trainingDoubleCurve"] as const).map((name, index) => drawingOverlay(name, index + 3, ctx => {
    const [start, end, control, secondControl] = ctx.coordinates;
    if (!control) return [ctx.line(ctx.coordinates)];
    return [ctx.line(sampledCurve(ratio => {
      if (!secondControl) return interpolate(interpolate(start, control, ratio), interpolate(control, end, ratio), ratio);
      const middle = interpolate(control, secondControl, ratio);
      return interpolate(interpolate(interpolate(start, control, ratio), middle, ratio),
        interpolate(middle, interpolate(secondControl, end, ratio), ratio), ratio);
    }))];
  })),
  drawingOverlay("trainingPath", 100, ctx => ctx.coordinates.length >= 2 ? [ctx.line(ctx.coordinates)] : []),
  drawingOverlay("trainingPolyline", 100, ctx => {
    const closed = (ctx.overlay.extendData as { closed?: boolean } | undefined)?.closed ?? ctx.overlay.currentStep === -1;
    return closed && ctx.coordinates.length >= 3 ? [ctx.polygon(ctx.coordinates)] : [ctx.line(ctx.coordinates)];
  }),
  drawingOverlay("trainingHighlighter", 1, ctx => {
    if (ctx.coordinates.length < 2) return [];
    const line = ctx.line(ctx.coordinates);
    const stroke = line.styles as { color: string; size?: number };
    const color = stroke.color;
    return [{ ...line, styles: { ...stroke, color, size: (stroke.size ?? 2) * 5, lineCap: "round", lineJoin: "round" } }];
  }, { drawingMode: "continuous", needDefaultPointFigure: false }),
  drawingOverlay("trainingSector", 3, ctx => {
    const [center, a, b] = ctx.coordinates;
    if (!b) return [ctx.line(ctx.coordinates)];
    const radius = distance(center, a), first = Math.atan2(a.y - center.y, a.x - center.x);
    const last = Math.atan2(b.y - center.y, b.x - center.x);
    const span = ((last - first + Math.PI * 3) % tau) - Math.PI;
    return [ctx.polygon([center, ...sampledCurve(ratio => polar(center, radius, first + span * ratio))])];
  }),
];

const pointNotes = [
  ["trainingNote", ""], ["trainingComment", ""],
  ["trainingPriceLabel", ""], ["trainingSymbol", ""], ["trainingAnchoredNote", ""],
  ["trainingFlag", "⚑"], ["trainingPin", "◆"],
] as const;

function blockArrow(tip: Coordinate, direction: Coordinate) {
  const point = (back: number, side: number) => ({
    x: tip.x - direction.x * back - direction.y * side,
    y: tip.y - direction.y * back + direction.x * side,
  });
  return [tip, point(12, 10), point(12, 5), point(23, 5), point(23, -5), point(12, -5), point(12, -10)];
}

function taperedArrow(tail: Coordinate, tip: Coordinate) {
  const length = distance(tail, tip);
  if (length < 1) return [];
  const direction = { x: (tip.x - tail.x) / length, y: (tip.y - tail.y) / length };
  const head = Math.min(length * 0.48, Math.max(8, length * 0.24));
  const half = head * 0.65;
  const point = (back: number, side: number) => ({
    x: tip.x - direction.x * back - direction.y * side,
    y: tip.y - direction.y * back + direction.x * side,
  });
  return [tip, point(head, half), point(head, half * 0.52), point(length, 0.75),
    point(length, -0.75), point(head, -half * 0.52), point(head, -half)];
}

function filledArrow(ctx: FigureContext, points: Coordinate[], labelAt: Coordinate, fallback: string) {
  if (!points.length) return [];
  const fill = ctx.polygon(points);
  const color = ctx.overlay.styles?.line?.color ?? fallback;
  const text = annotationText(ctx.overlay.extendData);
  const arrowFigure = { ...fill, styles: { style: "fill", color, borderSize: 0 } };
  const size = ctx.overlay.styles?.text?.size ?? 12;
  return [arrowFigure, ...drawingTextLines(text, size, ctx.options.textWrap).flatMap((line, index) => line
    ? [ctx.label({ x: labelAt.x, y: labelAt.y + index * size * 1.3 }, line)] : [])];
}

function constrainSignpost({ points }: OverlayPerformEventParams) {
  const [anchor, label] = points;
  if (label) {
    label.dataIndex = anchor.dataIndex;
    label.timestamp = anchor.timestamp;
  }
}

export const annotationOverlays = [
  drawingOverlay("trainingArrowMarker", 2, ctx => {
    const [tail, tip] = ctx.coordinates;
    if (!tip && ctx.overlay.currentStep !== -1) return [];
    return filledArrow(ctx, tip ? taperedArrow(tail, tip) : blockArrow(tail, { x: 1, y: 0 }), tail, "#2962ff");
  }),
  ...Object.entries(arrowMarkDirections).map(([name, direction]) => drawingOverlay(name, 1, ctx => {
    const [tip] = ctx.coordinates;
    return filledArrow(ctx, blockArrow(tip, direction), tip, direction.color);
  }, { needDefaultPointFigure: false })),
  drawingOverlay("trainingText", 1, ctx => {
    const text = annotationText(ctx.overlay.extendData);
    if (!text || editingChartText.has(ctx.overlay)) return [];
    const [{ x, y }] = ctx.coordinates;
    const box = chartTextBoxStyle(ctx.overlay, ctx.chart);
    const { lines, width, height, style } = chartTextBoxLayout(text, box);
    const textFigures = lines.flatMap((line, index) => line ? [{
      key: "annotation", type: "text",
      attrs: { x: x + style.paddingLeft, y: y + style.paddingTop + index * style.lineHeight, text: line, baseline: "top", align: "left", height: style.lineHeight },
      styles: { size: style.size, weight: style.weight, family: style.family, color: style.color,
        backgroundColor: "transparent", borderSize: 0, paddingLeft: 0, paddingRight: 0, paddingTop: 0, paddingBottom: 0 },
    }] : []);
    return [{ key: "annotation", type: "rect", attrs: { x, y, width, height },
      styles: { style: style.borderSize ? "stroke_fill" : "fill", color: style.backgroundColor, borderColor: style.borderColor, borderSize: style.borderSize },
    }, ...textFigures];
  }),
  ...pointNotes.map(([name, caption]) => drawingOverlay(name, 1, ctx => {
    let [point] = ctx.coordinates;
    const annotation = annotationText(ctx.overlay.extendData);
    if (name === "trainingPin") {
      const pin = ctx.label(point, "◆");
      const data = ctx.overlay.extendData as { pinOpen?: boolean } | undefined;
      if (!data?.pinOpen || !annotation) return [pin];
      const size = ctx.overlay.styles?.text?.size ?? 18;
      return [pin, ...drawingTextLines(annotation, size, ctx.options.textWrap).map((line, i) =>
        ctx.label({ x: point.x + size + 8, y: point.y + i * (size + 8) }, line, true))];
    }
    const value = ctx.overlay.points[0]?.value;
    const priced = name === "trainingPriceLabel";
    const text = priced && ctx.showPrice && value != null
      ? value.toFixed(ctx.digits) : annotation || caption || (priced ? "◆" : "");
    const boxed = priced || ["trainingNote", "trainingComment", "trainingAnchoredNote"].includes(name);
    if (name === "trainingAnchoredNote") {
      const data = ctx.overlay.extendData as { viewportX?: number; viewportY?: number } | undefined;
      if (data?.viewportX != null && data.viewportY != null) {
        point = { x: data.viewportX * ctx.bounding.width, y: data.viewportY * ctx.bounding.height };
      }
    }
    return drawingTextLines(text, ctx.overlay.styles?.text?.size ?? 18, ctx.options.textWrap).flatMap((line, index) => line
      ? [ctx.label({ x: point.x, y: point.y + index * (ctx.overlay.styles?.text?.size ?? 18) * 1.3 }, line, boxed)] : []);
  }, name === "trainingAnchoredNote" ? { needDefaultPointFigure: false } : {})),
  ...["trainingCallout", "trainingPriceNote", "trainingSignpost"].map(name => drawingOverlay(name, 2, ctx => {
    const [source, end] = ctx.coordinates;
    const label = annotationLabelPoint(name, ctx.coordinates);
    if (!label || (!end && ctx.overlay.currentStep !== -1)) return [];
    const value = ctx.overlay.points[0]?.value;
    const price = name === "trainingPriceNote" && ctx.showPrice && value != null ? value.toFixed(ctx.digits) : "";
    const text = [price, annotationText(ctx.overlay.extendData)].filter(Boolean).join("  ");
    const figures = end ? name === "trainingCallout" ? arrow(ctx, label, source) : [ctx.line([source, label])] : [];
    return [...figures, ...drawingTextLines(text, ctx.overlay.styles?.text?.size ?? 18, ctx.options.textWrap).flatMap((line, index) => line
      ? [ctx.label({ x: label.x, y: label.y + index * (ctx.overlay.styles?.text?.size ?? 18) * 1.3 }, line, true)] : [])];
  }, name === "trainingSignpost" ? { performEventMoveForDrawing: constrainSignpost, performEventPressedMove: constrainSignpost } : {})),
  drawingOverlay("trainingTable", 1, ctx => {
    const [{ x, y }] = ctx.coordinates;
    const rows = annotationText(ctx.overlay.extendData).split(/[\/\n]/).slice(0, 12).map(row => row.split(/[,，]/).slice(0, 8));
    const textSize = ctx.overlay.styles?.text?.size ?? 14;
    const widths = Array.from({ length: Math.max(...rows.map(row => row.length)) }, (_, index) =>
      Math.max(44, ...rows.map(row => (row[index]?.trim().length ?? 0) * textSize * 0.85 + 12)));
    const height = textSize + 10;
    return rows.flatMap((row, rowIndex) => {
      let left = x;
      return widths.flatMap((width, column) => {
        const top = y + rowIndex * height;
        const cell = [ctx.rect({ x: left, y: top }, { x: left + width, y: top + height }, 25),
          ctx.label({ x: left + 2, y: top + height }, row[column]?.trim() ?? "")];
        left += width;
        return cell;
      });
    });
  }),
];
