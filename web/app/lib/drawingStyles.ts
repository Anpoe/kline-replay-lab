type StyleBag = Record<string, Record<string, unknown>>;
export type DrawingLinePattern = "solid" | "dashed" | "dotted";

export function drawingLinePattern(style: unknown, intervals: unknown): DrawingLinePattern {
  if (style === "dotted" || (style === "dashed" && Array.isArray(intervals) && intervals[0] > 0 && intervals[1] === intervals[0] * 2)) return "dotted";
  return style === "dashed" ? "dashed" : "solid";
}

export function drawingStrokePattern(pattern: DrawingLinePattern, width = 1) {
  const unit = Number.isFinite(width) && width > 0 ? width : 1;
  return {
    style: pattern === "solid" ? "solid" as const : "dashed" as const,
    dashedValue: pattern === "dotted" ? [unit, unit * 2] : pattern === "dashed" ? [unit * 4, unit * 3] : [],
  };
}

export function drawingColorParts(color: string, fallback = "#2962ff") {
  const hex = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color) ? color.toLowerCase() : fallback;
  return { hex: hex.slice(0, 7), opacity: hex.length === 9 ? Math.round(parseInt(hex.slice(7), 16) * 100 / 255) : 100 };
}

export function drawingColorWithOpacity(color: string, opacity: number) {
  const { hex } = drawingColorParts(color);
  const alpha = Math.round(Math.min(100, Math.max(0, opacity)) * 255 / 100);
  return alpha === 255 ? hex : hex + alpha.toString(16).padStart(2, "0");
}

export function drawingFill(color: string, alpha: number) {
  const parsed = /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(color);
  if (!parsed) return `color-mix(in srgb, ${color} ${Math.round(alpha * 100 / 255)}%, transparent)`;
  const original = color.length === 9 ? parseInt(color.slice(7), 16) : 255;
  return color.slice(0, 7) + Math.round(original * alpha / 255).toString(16).padStart(2, "0");
}

export function drawingVisualStyles(styles: unknown, color: string, borderSize: number, pattern?: DrawingLinePattern) {
  const existing = (styles && typeof styles === "object" ? styles : {}) as StyleBag;
  const width = borderSize > 0 ? borderSize : Number(existing.line?.size) || 2;
  const selected = pattern ?? drawingLinePattern(existing.line?.style ?? existing.rect?.borderStyle, existing.line?.dashedValue ?? existing.rect?.borderDashedValue);
  const stroke = drawingStrokePattern(selected, width);
  const border = drawingStrokePattern(selected, borderSize);
  return {
    ...existing,
    line: { ...existing.line, color, size: width, ...stroke },
    rect: { ...existing.rect, color: drawingFill(color, 36), borderColor: color, borderSize,
      borderStyle: border.style, borderDashedValue: border.dashedValue },
    text: { ...existing.text, color },
    point: { color: "#0c1416", borderSize: 2, radius: 4, ...existing.point, borderColor: color },
  };
}
