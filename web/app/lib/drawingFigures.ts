import type { Coordinate, OverlayCreateFiguresCallbackParams, OverlayFigure, OverlayTemplate } from "klinecharts";
import { drawingFill, drawingStrokePattern } from "./drawingStyles.ts";
import { readDrawingOptions, type DrawingOptions } from "./drawingOptions.ts";

export type FigureContext = OverlayCreateFiguresCallbackParams<unknown> & {
  line: (points: Coordinate[], dashed?: boolean) => OverlayFigure;
  polygon: (points: Coordinate[], alpha?: number) => OverlayFigure;
  rect: (a: Coordinate, b: Coordinate, alpha?: number) => OverlayFigure;
  label: (point: Coordinate, text: string, boxed?: boolean) => OverlayFigure;
  valueY: (value: number) => number;
  indexX: (dataIndex: number) => number;
  showPrice: boolean;
  digits: number;
  options: DrawingOptions;
};

export function drawingTextAppearance(options: DrawingOptions, color: string, defaultBackground: string | CanvasGradient = "transparent", boxed = false) {
  const framed = boxed || Boolean(options.textBackground || options.textBorder);
  return {
    color,
    ...(options.textBold || options.textItalic ? { weight: `${options.textItalic ? "italic " : ""}${options.textBold ? "bold" : "normal"}` } : {}),
    backgroundColor: options.textBackground ?? defaultBackground,
    borderColor: options.textBorder ?? color, borderSize: options.textBorder || boxed ? 1 : 0,
    paddingLeft: framed ? 5 : 0, paddingRight: framed ? 5 : 0, paddingTop: framed ? 3 : 0, paddingBottom: framed ? 3 : 0,
  };
}

export function drawingTextLines(text: string, size: number, wrap?: number) {
  return text.split("\n").flatMap(paragraph => {
    if (!wrap || !paragraph) return [paragraph];
    const lines: string[] = [];
    let line = "", width = 0;
    for (const char of paragraph) {
      const glyphWidth = size * (char.codePointAt(0)! > 255 ? 1 : 0.56);
      if (width + glyphWidth > wrap && line) { lines.push(line); line = ""; width = 0; }
      line += char;
      width += glyphWidth;
    }
    return [...lines, line];
  });
}

export function plainDrawingTextStyle(options: DrawingOptions, size: number, color: string, family = 'Arial, sans-serif') {
  const appearance = drawingTextAppearance(options, color);
  return {
    ...appearance, size, family, weight: appearance.weight ?? 'normal',
    backgroundColor: options.textBackground ?? 'transparent',
    bold: options.textBold === true, italic: options.textItalic === true,
    lineHeight: size * 1.3, wrap: options.textWrap,
  };
}

export type PlainDrawingTextStyle = ReturnType<typeof plainDrawingTextStyle>;

let measureDrawingText: CanvasRenderingContext2D | null | undefined;

export function drawingTextMeasure(size: number, weight: string | number, family: string) {
  if (measureDrawingText === undefined && typeof document !== 'undefined') {
    measureDrawingText = document.createElement('canvas').getContext('2d');
  }
  const context = measureDrawingText;
  if (context) context.font = `${weight} ${size}px ${family}`;
  return (value: string) => context?.measureText(value).width ?? Array.from(value).reduce(
    (width, char) => width + size * (char.codePointAt(0)! > 255 ? 1 : 0.56), 0);
}

export function plainDrawingTextLayout(text: string, style: PlainDrawingTextStyle) {
  const widthOf = drawingTextMeasure(style.size, style.weight, style.family);
  const lines = text.split('\n').flatMap(paragraph => {
    if (!style.wrap || !paragraph) return [paragraph];
    const wrapped: string[] = [];
    let line = '';
    for (const chunk of paragraph.match(/[^\S\n]+|[\x21-\x7e]+|./gu) ?? [paragraph]) {
      if (line && widthOf(line + chunk) > style.wrap) { wrapped.push(line); line = ''; }
      if (widthOf(chunk) <= style.wrap) { line += chunk; continue; }
      for (const char of chunk) {
        if (line && widthOf(line + char) > style.wrap) { wrapped.push(line); line = ''; }
        line += char;
      }
    }
    return [...wrapped, line];
  });
  return {
    lines, width: Math.ceil(Math.max(...lines.map(widthOf))) + style.paddingLeft + style.paddingRight,
    height: lines.length * style.lineHeight + style.paddingTop + style.paddingBottom,
  };
}

export function extendDrawingLine(a: Coordinate, b: Coordinate, width: number, left = false, right = false) {
  if (a.x === b.x) return [a, b];
  const [start, end] = a.x < b.x ? [a, b] : [b, a];
  const slope = (end.y - start.y) / (end.x - start.x);
  return [
    left ? { x: Math.min(start.x, 0), y: start.y - Math.max(0, start.x) * slope } : start,
    right ? { x: Math.max(end.x, width), y: end.y + Math.max(0, width - end.x) * slope } : end,
  ];
}

export function drawingOverlay(name: string, anchors: number, draw: (ctx: FigureContext) => OverlayFigure[],
  options: Partial<OverlayTemplate> = {}): OverlayTemplate {
  return {
    name, totalStep: anchors + 1, needDefaultPointFigure: true,
    needDefaultXAxisFigure: false, needDefaultYAxisFigure: false,
    ...options,
    createPointFigures: params => {
      const { chart, overlay, coordinates } = params;
      if (!coordinates.length || coordinates.some(({ x, y }) => !Number.isFinite(x) || !Number.isFinite(y))) return [];
      const chartStyles = chart.getStyles();
      const options = readDrawingOptions(overlay.extendData);
      const stroke = { ...chartStyles.overlay.line, ...overlay.styles?.line };
      const color = stroke.color ?? "#2962ff";
      const convert = (point: { value?: number; dataIndex?: number }) => {
        const pixel = chart.convertToPixel(point, { paneId: overlay.paneId });
        return Array.isArray(pixel) ? pixel[0] : pixel;
      };
      const border = (alpha: number) => ({
        style: options.showFill === false ? "stroke" : "stroke_fill", color: options.fill ?? drawingFill(color, alpha), borderColor: color,
        borderSize: stroke.size ?? 2, borderStyle: stroke.style ?? "solid", borderDashedValue: stroke.dashedValue,
      });
      const figures = draw({
        ...params,
        line: (points, dashed) => ({ type: "line", attrs: { coordinates: points }, styles: { ...stroke, ...(dashed ? drawingStrokePattern("dashed", stroke.size) : {}) } }),
        polygon: (points, alpha = 28) => ({ type: "polygon", attrs: { coordinates: points }, styles: border(alpha) }),
        rect: (a, b, alpha = 28) => ({
          type: "rect", attrs: { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(b.x - a.x), height: Math.abs(b.y - a.y) },
          styles: border(alpha),
        }),
        label: (point, text, boxed) => ({
          type: "text", attrs: { x: point.x + 4, y: point.y - 4, text, align: "left", baseline: "bottom" },
          styles: { ...chartStyles.overlay.text, ...overlay.styles?.text, size: overlay.styles?.text?.size ?? 12,
            ...drawingTextAppearance(options, overlay.styles?.text?.color ?? color, boxed ? "#111a1de6" : undefined, boxed) },
        }),
        valueY: value => convert({ value })?.y ?? NaN,
        indexX: dataIndex => convert({ dataIndex })?.x ?? NaN,
        showPrice: chartStyles.candle.priceMark.show,
        digits: chart.getSymbol()?.pricePrecision ?? 2,
        options,
      });
      // While drawing, the preview must let the pane receive clicks and double clicks.
      return overlay.currentStep === -1 ? figures : figures.map(figure => ({ ...figure, ignoreEvent: true }));
    },
  };
}

export function interpolate(a: Coordinate, b: Coordinate, ratio: number): Coordinate {
  return { x: a.x + (b.x - a.x) * ratio, y: a.y + (b.y - a.y) * ratio };
}

export function sampledCurve(sample: (fraction: number) => Coordinate, segments = 48) {
  return Array.from({ length: segments + 1 }, (_, index) => sample(index / segments));
}

export function arrow(ctx: FigureContext, from: Coordinate, to: Coordinate) {
  const angle = Math.atan2(to.y - from.y, to.x - from.x);
  const size = Math.min(11, Math.hypot(to.x - from.x, to.y - from.y) * 0.55);
  const tip = (rotation: number) => ({ x: to.x - size * Math.cos(angle + rotation), y: to.y - size * Math.sin(angle + rotation) });
  return [ctx.line([from, to]), ctx.line([tip(-0.55), to, tip(0.55)])];
}
