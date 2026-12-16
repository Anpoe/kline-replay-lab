import type { Coordinate, OverlayPerformEventParams } from "klinecharts";
import { drawingOverlay, extendDrawingLine, interpolate } from "./drawingFigures.ts";

function horizontalPoints({ points, performPoint }: OverlayPerformEventParams) {
  if (!points[1]) return;
  points[0].value = performPoint.value;
  points[1].value = performPoint.value;
}

export const lineOverlays = ["segment", "straightLine", "rayLine", "horizontalStraightLine", "horizontalRayLine"].map(name => {
  const horizontal = name === "horizontalStraightLine" || name === "horizontalRayLine";
  const infinite = name === "straightLine" || name === "horizontalStraightLine";
  const ray = name === "rayLine" || name === "horizontalRayLine";
  return drawingOverlay(name, horizontal ? 1 : 2, ctx => {
    const [a, picked] = ctx.coordinates;
    if (name === "horizontalRayLine" && !picked) {
      const end = { x: Math.max(a.x, ctx.bounding.width), y: a.y };
      const line = ctx.line([a, end]);
      return ctx.options.text ? [line, ctx.label(interpolate(a, end, 0.5), ctx.options.text)] : [line];
    }
    if (!picked && !infinite) return [];
    const b = horizontal ? { x: picked?.x ?? a.x + 1, y: a.y } : picked;
    if (!b) return [];
    const left = ctx.options.extendLeft ?? (infinite || (ray && b.x < a.x));
    const right = ctx.options.extendRight ?? (infinite || (ray && b.x >= a.x));
    const points: Coordinate[] = a.x === b.x && (left || right)
      ? [{ x: a.x, y: left && right ? 0 : b.y < a.y ? 0 : a.y }, { x: a.x, y: left && right ? ctx.bounding.height : b.y >= a.y ? ctx.bounding.height : a.y }]
      : extendDrawingLine(a, b, ctx.bounding.width, left, right);
    const figures = [ctx.line(points)];
    if (ctx.options.text) figures.push(ctx.label(interpolate(a, b, 0.5), ctx.options.text));
    return figures;
  }, {
    needDefaultXAxisFigure: true, needDefaultYAxisFigure: true,
    ...(name === "horizontalRayLine" ? { performEventMoveForDrawing: horizontalPoints, performEventPressedMove: horizontalPoints } : {}),
  });
});
