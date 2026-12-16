import type { Chart, Coordinate, KLineData, OverlayFigure } from "klinecharts";
import { arrow, drawingOverlay, extendDrawingLine, interpolate, sampledCurve, type FigureContext } from "./drawingFigures.ts";
import { channelDefaults, defaultFibLevels, defaultRangeStats, fibLevelPrice } from "./drawingOptions.ts";
import { drawingFill } from "./drawingStyles.ts";

const fib = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1];
const periods = [0, 1, 2, 3, 5, 8, 13, 21, 34, 55, 89];
const gann = [1 / 8, 1 / 4, 1 / 3, 1 / 2, 1, 2, 3, 4, 8];
const volumeBars = new WeakMap<Chart, readonly KLineData[]>();

export function setDrawingVolumeBars(chart: Chart, bars: readonly KLineData[] | undefined) {
  if (bars?.length) volumeBars.set(chart, bars);
  else volumeBars.delete(chart);
}

function volumeProfileBars(chart: Chart, displayed: KLineData[], first: number, last: number) {
  const fine = volumeBars.get(chart);
  const start = displayed[first]?.timestamp;
  const end = displayed[last + 1]?.timestamp ?? Infinity;
  if (fine && start != null && fine[0].timestamp <= start) {
    const boundary = (timestamp: number) => {
      let lower = 0, upper = fine.length;
      while (lower < upper) {
        const mid = (lower + upper) >>> 1;
        if (fine[mid].timestamp < timestamp) lower = mid + 1;
        else upper = mid;
      }
      return lower;
    };
    const from = boundary(start), to = boundary(end);
    if (to - from > last - first + 1 && to - from < 5000) return fine.slice(from, to);
  }
  return displayed.slice(first, last + 1);
}

const vertical = (ctx: FigureContext, x: number) => ctx.line([{ x, y: 0 }, { x, y: ctx.bounding.height }]);
const pointIndex = (ctx: FigureContext, point: number) => ctx.overlay.points[point]?.dataIndex ?? -1;
const pointPrice = (ctx: FigureContext, point: number) => ctx.overlay.points[point]?.value ?? NaN;
const barRange = (ctx: FigureContext) => {
  const bars = ctx.chart.getDataList();
  const a = pointIndex(ctx, 0), b = ctx.coordinates[1] ? pointIndex(ctx, 1) : bars.length - 1;
  return { bars, first: Math.max(0, Math.round(Math.min(a, b))), last: Math.min(bars.length - 1, Math.round(Math.max(a, b))) };
};

function timeSpan(ms: number) {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return `${Math.round(ms / 1000)}秒`;
  const days = Math.floor(minutes / 1440), hours = Math.floor(minutes / 60) % 24, rest = minutes % 60;
  return [days && `${days}天`, hours && `${hours}小时`, rest && `${rest}分`].filter(Boolean).join(" ");
}

function measure(name: string) {
  return drawingOverlay(name, 2, ctx => {
    const [a, b] = ctx.coordinates;
    if (!b) return [];
    const start = pointPrice(ctx, 0), end = pointPrice(ctx, 1);
    const gain = start !== 0 && Number.isFinite(start) && Number.isFinite(end)
      ? `${end >= start ? "+" : ""}${((end - start) / Math.abs(start) * 100).toFixed(2)}%` : "";
    const price = ctx.showPrice && Number.isFinite(end - start)
      ? `${end >= start ? "+" : ""}${(end - start).toFixed(ctx.digits)}` : "";
    const bars = Math.abs(pointIndex(ctx, 1) - pointIndex(ctx, 0));
    const timestamp = Math.abs((ctx.overlay.points[1]?.timestamp ?? 0) - (ctx.overlay.points[0]?.timestamp ?? 0));
    const volume = ctx.options.rangeStats?.includes("volume") || (!ctx.options.rangeStats && name !== "trainingPriceRange")
      ? (() => {
        const range = barRange(ctx);
        let total = 0;
        for (let i = range.first; i <= range.last; i++) total += range.bars[i].volume ?? 0;
        return total > 0 ? `量 ${Intl.NumberFormat("zh-CN", { notation: "compact", maximumFractionDigits: 2 }).format(total)}` : "";
      })() : "";
    const stats: Record<string, string> = { price, percent: gain,
      ticks: ctx.showPrice && Number.isFinite(end - start) ? `${Math.round((end - start) * 10 ** ctx.digits)} 跳` : "",
      bars: `${Math.round(bars)} 根 K 线`, elapsed: timestamp > 0 ? timeSpan(timestamp) : "", volume };
    const label = (ctx.options.rangeStats ?? defaultRangeStats(name)).map(key => stats[key]).filter(Boolean).join(" · ");
    const infoLine = name === "trainingInfoLine";
    const priceOnly = name === "trainingPriceRange", dateOnly = name === "trainingDateRange";
    const extendSides = priceOnly && ctx.options.extendRange;
    const extendHeight = dateOnly && ctx.options.extendRange;
    const useLegacyExtent = !(priceOnly || dateOnly) || ctx.options.extendRange === undefined;
    const extendLeft = useLegacyExtent && ctx.options.extendLeft, extendRight = useLegacyExtent && ctx.options.extendRight;
    const boundsA = { x: extendSides || (!dateOnly && extendLeft) ? 0 : Math.min(a.x, b.x),
      y: extendHeight || (dateOnly && extendLeft) ? 0 : Math.min(a.y, b.y) };
    const boundsB = { x: extendSides || (!dateOnly && extendRight) ? ctx.bounding.width : Math.max(a.x, b.x),
      y: extendHeight || (dateOnly && extendRight) ? ctx.bounding.height : Math.max(a.y, b.y) };
    const center = interpolate(a, b, 0.5);
    if (priceOnly && boundsB.x - boundsA.x < 12) {
      boundsA.x = center.x - 6;
      boundsB.x = center.x + 6;
    }
    if (dateOnly && boundsB.y - boundsA.y < 12) {
      boundsA.y = center.y - 6;
      boundsB.y = center.y + 6;
    }
    const draw = infoLine ? [ctx.line(extendDrawingLine(a, b, ctx.bounding.width, ctx.options.extendLeft, ctx.options.extendRight))] : [ctx.rect(boundsA, boundsB)];
    if (!infoLine && !dateOnly && a.y !== b.y) draw.push(...arrow(ctx, { x: center.x, y: a.y }, { x: center.x, y: b.y }));
    if (!infoLine && !priceOnly && a.x !== b.x) draw.push(...arrow(ctx, { x: a.x, y: center.y }, { x: b.x, y: center.y }));
    if (label) {
      const y = Math.max(a.y, b.y) + 6;
      const caption = ctx.label(center, label, true);
      caption.attrs = { x: center.x, y, text: label, align: "center", baseline: "top" };
      draw.push(caption);
    }
    if (ctx.options.text) draw.push(ctx.label({ x: center.x, y: Math.min(a.y, b.y) }, ctx.options.text));
    return draw;
  });
}

function parallelRails(ctx: FigureContext, start: Coordinate, end: Coordinate, offsets: Coordinate[]) {
  return offsets.map(offset => ctx.line([
    { x: start.x + offset.x, y: start.y + offset.y }, { x: end.x + offset.x, y: end.y + offset.y },
  ]));
}

function channel(name: string) {
  return drawingOverlay(name, 3, ctx => {
    const [a, b, c, d] = ctx.coordinates;
    if (!b) return [];
    if (!c) return [ctx.line([a, b])];
    const flat = name === "trainingFlatChannel";
    // Existing four-point channels retain their original rails.
    if (d) return channelFigures(ctx, [a, flat ? { x: b.x, y: a.y } : b], [c, d]);
    const second: [Coordinate, Coordinate] = flat
      ? [{ x: a.x, y: c.y }, { x: b.x, y: c.y }]
      : [c, { x: c.x + b.x - a.x, y: c.y + b.y - a.y }];
    return channelFigures(ctx, [a, b], second);
  });
}

function channelFigures(ctx: FigureContext, first: [Coordinate, Coordinate], second: [Coordinate, Coordinate]) {
  const defaults = channelDefaults(ctx.overlay.name, ctx.overlay.name === "parallelStraightLine" || ctx.coordinates.length > 3);
  const left = ctx.options.extendLeft ?? defaults.extendLeft, right = ctx.options.extendRight ?? defaults.extendRight;
  const [a, b] = extendDrawingLine(...first, ctx.bounding.width, left, right);
  const [c, d] = extendDrawingLine(...second, ctx.bounding.width, left, right);
  const figures = [ctx.line([a, b]), ctx.line([c, d])];
  if (ctx.options.showFill ?? defaults.showFill) figures.unshift(channelFill(ctx, [a, b, d, c]));
  if (ctx.options.middle ?? defaults.middle) figures.push(ctx.line([interpolate(a, c, 0.5), interpolate(b, d, 0.5)], true));
  if (ctx.overlay.name === "priceChannelLine") {
    figures.push(ctx.line([interpolate(c, a, 2), interpolate(d, b, 2)]));
  }
  if (ctx.options.text) figures.push(ctx.label(interpolate(interpolate(a, c, 0.5), interpolate(b, d, 0.5), 0.5), ctx.options.text));
  return figures;
}

function channelFill(ctx: FigureContext, coordinates: Coordinate[]) {
  const fill = ctx.polygon(coordinates);
  return { ...fill, styles: { ...(fill.styles as object), style: "fill", borderSize: 0 } };
}

function fork(name: string) {
  return drawingOverlay(name, 3, ctx => {
    const [a, b, c] = ctx.coordinates;
    if (!c) return [ctx.line(ctx.coordinates)];
    let origin = a;
    if (name === "trainingSchiff") origin = { x: a.x, y: (a.y + b.y) / 2 };
    if (name === "trainingModifiedSchiff") origin = interpolate(a, b, 0.5);
    if (name === "trainingInsidePitchfork") origin = interpolate(a, b, 0.5);
    const midpoint = name === "trainingInsidePitchfork" ? interpolate(b, c, 0.75) : interpolate(b, c, 0.5);
    if (name === "trainingPitchfan") {
      return [b, interpolate(b, c, 0.25), midpoint, interpolate(b, c, 0.75), c]
        .map(point => ctx.line([origin, extendToEdge(ctx, origin, point)]));
    }
    const end = extendToEdge(ctx, origin, midpoint);
    return [ctx.line([b, c], true), ...parallelRails(ctx, origin, end, [
      { x: 0, y: 0 }, { x: b.x - midpoint.x, y: b.y - midpoint.y }, { x: c.x - midpoint.x, y: c.y - midpoint.y },
    ])];
  });
}

function extendToEdge(ctx: FigureContext, a: Coordinate, b: Coordinate) {
  const dx = b.x - a.x, dy = b.y - a.y;
  if (!dx && !dy) return b;
  const x = dx > 0 ? ctx.bounding.width : 0, y = dy > 0 ? ctx.bounding.height : 0;
  const t = Math.max(1, Math.min(dx ? (x - a.x) / dx : Infinity, dy ? (y - a.y) / dy : Infinity));
  return interpolate(a, b, t);
}

const volumes = [
  drawingOverlay("trainingAnchoredVWAP", 1, ctx => {
    const { bars, first, last } = barRange(ctx);
    let sum = 0, volume = 0;
    const points: Coordinate[] = [];
    for (let i = first; i <= last; i++) {
      const bar = bars[i], weight = bar.volume ?? 0;
      if (weight <= 0) continue;
      sum += (bar.high + bar.low + bar.close) / 3 * weight;
      volume += weight;
      const x = ctx.indexX(i);
      if (x >= -20 && x <= ctx.bounding.width + 20 && (i === last || x - (points.at(-1)?.x ?? -Infinity) >= 1)) {
        const y = ctx.valueY(sum / volume);
        if (Number.isFinite(y)) points.push({ x, y });
      }
    }
    return points.length > 1 ? [ctx.line(points)] : [ctx.label(ctx.coordinates[0], points.length ? "VWAP" : "区间无成交量")];
  }),
  ...(["trainingVolumeProfile", "trainingAnchoredVolumeProfile"] as const).map((name, index) => drawingOverlay(name, index ? 1 : 2, ctx => {
    const { bars, first, last: rangeEnd } = barRange(ctx);
    const last = ctx.options.extendRight ? bars.length - 1 : rangeEnd;
    if (!index && !ctx.coordinates[1]) return [];
    const [anchor] = ctx.coordinates;
    const source = volumeProfileBars(ctx.chart, bars, first, last);
    let low = Infinity, high = -Infinity;
    for (const bar of source) {
      low = Math.min(low, bar.low);
      high = Math.max(high, bar.high);
    }
    const target = Math.max(2, Math.min(120, Math.round(ctx.options.rows ?? 24)));
    const tick = 10 ** -ctx.digits;
    const minTicks = Math.max(1, Math.floor((high - low) / (tick * 500)));
    const interval = Math.max(tick * Math.max(minTicks, 1, ctx.options.ticksPerRow || Math.round((high - low) / (target * tick))), tick);
    const count = Number.isFinite(high - low) ? Math.max(1, Math.min(501, Math.ceil((high - low) / interval))) : 1;
    const bins = Array.from({ length: count }, () => ({ up: 0, down: 0 }));
    const bucket = (price: number) => Math.max(0, Math.min(bins.length - 1, Math.floor((price - low) / interval)));
    for (const bar of source) {
      const start = bucket(bar.low), end = bucket(bar.high);
      const width = bar.high - bar.low;
      for (let j = start; j <= end; j++) {
        const overlap = Math.min(bar.high, low + (j + 1) * interval) - Math.max(bar.low, low + j * interval);
        const side = bar.close > bar.open ? "up" : "down";
        bins[j][side] += (bar.volume ?? 0) * (width > 0 ? Math.max(0, overlap / width) : 1);
      }
    }
    const totals = bins.map(bin => bin.up + bin.down), peak = Math.max(...totals);
    if (!(peak > 0)) return [ctx.label(anchor, "区间无成交量")];
    const poc = totals.indexOf(peak);
    let areaLeft = poc, areaRight = poc, area = peak;
    const threshold = totals.reduce((sum, value) => sum + value, 0) * (ctx.options.valueArea ?? 70) / 100;
    while (area < threshold && (areaLeft > 0 || areaRight < totals.length - 1)) {
      if ((totals[areaLeft - 1] ?? -1) >= (totals[areaRight + 1] ?? -1)) area += totals[--areaLeft];
      else area += totals[++areaRight];
    }
    const left = Math.min(ctx.indexX(first), ctx.indexX(last)), width = Math.max(26, Math.min(140, Math.abs(ctx.indexX(last) - left) * 0.45));
    const defaultColor = ctx.overlay.styles?.line?.color ?? "#2962ff";
    const volumeFigures: OverlayFigure[] = bins.flatMap(({ up, down }, i) => {
      const total = up + down;
      if (!(total > 0)) return [];
      const y = ctx.valueY(low + i * interval), nextY = ctx.valueY(low + (i + 1) * interval);
      if (![y, nextY, left, width].every(Number.isFinite)) return [];
      const inArea = i >= areaLeft && i <= areaRight;
      const alpha = i === poc ? 170 : inArea ? 105 : 55;
      const bar = (start: number, amount: number, color: string) => {
        const figure = ctx.rect({ x: start, y }, { x: start + amount / peak * width, y: nextY });
        return { ...figure, styles: { ...(figure.styles as object), color: drawingFill(color, alpha), borderSize: 0, style: "fill" } };
      };
      if (ctx.options.volumeMode === "split") return [bar(left, up, defaultColor), bar(left + up / peak * width, down, "#ef6a68")];
      if (ctx.options.volumeMode === "delta") return [bar(left, Math.abs(up - down), up >= down ? defaultColor : "#ef6a68")];
      return [bar(left, total, defaultColor)];
    });
    const pocY = ctx.valueY(low + (poc + 0.5) * interval);
    if (Number.isFinite(pocY)) volumeFigures.push(ctx.line([{ x: left, y: pocY }, { x: left + width, y: pocY }]));
    return volumeFigures;
  })),
];

const fibAndGann = [
  ...["fibonacciLine", "trainingFibExtension"].map(name => drawingOverlay(name, name === "fibonacciLine" ? 2 : 3, ctx => {
    const [a, b, c] = ctx.coordinates;
    const extension = name === "trainingFibExtension";
    if (!b || (extension && !c)) return [ctx.line(ctx.coordinates)];
    const start = pointPrice(ctx, extension ? 0 : 1), end = pointPrice(ctx, extension ? 1 : 0);
    const base = extension ? pointPrice(ctx, 2) : ctx.options.reverse ? end : start;
    const levels = (ctx.options.levels ?? defaultFibLevels(name)).filter(level => level.enabled && Number.isFinite(level.ratio)).slice(0, 30);
    const [left, right] = extension
      ? [ctx.options.extendLeft ? 0 : c.x, ctx.options.extendRight !== false ? Math.max(c.x + 50, ctx.bounding.width) : c.x + Math.max(50, Math.abs(b.x - a.x))]
      : [ctx.options.extendLeft === false ? Math.min(a.x, b.x) : 0, ctx.options.extendRight === false ? Math.max(a.x, b.x) : ctx.bounding.width];
    const figures: OverlayFigure[] = ctx.options.showTrend === false ? [] : [ctx.line(ctx.coordinates, true)];
    const resolved = levels.flatMap(level => {
      const price = fibLevelPrice(ctx.options.reverse ? end : start, ctx.options.reverse ? start : end, base, level.ratio, ctx.options.logarithmic === true);
      const y = ctx.valueY(price);
      return Number.isFinite(y) && Number.isFinite(price) ? [{ ...level, price, y }] : [];
    });
    if (ctx.options.showFill && resolved.length > 1) {
      const byY = resolved.toSorted((first, second) => first.y - second.y);
      byY.slice(1).forEach((level, i) => figures.push({ ...ctx.rect({ x: left, y: byY[i].y }, { x: right, y: level.y }),
        styles: { style: "fill", color: ctx.options.fill ?? drawingFill(level.color ?? ctx.overlay.styles?.line?.color ?? "#2962ff", 26), borderSize: 0 } }));
    }
    for (const level of resolved) {
      const stroke = ctx.line([{ x: left, y: level.y }, { x: right, y: level.y }]);
      if (level.color) stroke.styles = { ...(stroke.styles as object), color: level.color };
      figures.push(stroke);
      const caption = [ctx.options.showRatios !== false && String(level.ratio),
        ctx.showPrice && ctx.options.showPrices !== false && level.price.toFixed(ctx.digits), level.text].filter(Boolean).join(" · ");
      if (caption) {
        const label = ctx.label({ x: ctx.options.labelSide === "right" ? right - 8 : left, y: level.y }, caption);
        if (ctx.options.labelSide === "right") label.attrs = { ...(label.attrs as object), align: "right" };
        if (level.color) label.styles = { ...(label.styles as object), color: level.color };
        figures.push(label);
      }
    }
    return figures;
  }, { needDefaultXAxisFigure: true, needDefaultYAxisFigure: true })),
  drawingOverlay("trainingFibChannel", 3, ctx => {
    const [a, b, c] = ctx.coordinates;
    if (!b) return [];
    if (!c || a.x === b.x) return [ctx.line([a, b])];
    const y = c.y - interpolate(a, b, (c.x - a.x) / (b.x - a.x)).y;
    return parallelRails(ctx, a, b, [...fib, 1.618, 2.618].map(level => ({ x: 0, y: y * level })));
  }),
  ...(["trainingFibTime", "trainingTrendFibTime"] as const).map((name, index) => drawingOverlay(name, index ? 3 : 2, ctx => {
    const [a, b, c] = ctx.coordinates, start = index ? c : a;
    if (!b || !start) return [ctx.line(ctx.coordinates)];
    return [ctx.line(ctx.coordinates, true), ...periods.flatMap(ratio => {
      const x = start.x + (b.x - a.x) * ratio;
      return [vertical(ctx, x), ctx.label({ x, y: start.y }, String(ratio))];
    })];
  })),
  ...(["trainingFibFan", "trainingGannFan", "trainingFibWedge"] as const).map(name => drawingOverlay(name, name === "trainingFibWedge" ? 3 : 2, ctx => {
    const [a, b, c] = ctx.coordinates;
    if (!b) return [];
    if (name === "trainingFibWedge") {
      if (!c) return [ctx.line([a, b])];
      return fib.map(ratio => ctx.line([a, extendToEdge(ctx, a, interpolate(b, c, ratio))]));
    }
    return (name === "trainingGannFan" ? gann : fib).map(ratio => {
      const edge = extendToEdge(ctx, a, { x: b.x, y: a.y + (b.y - a.y) * ratio });
      return ctx.line([a, edge]);
    });
  })),
  ...(["trainingFibArcs", "trainingFibCircles", "trainingFibSpiral"] as const).map(name => drawingOverlay(name, 2, ctx => {
    const [a, b] = ctx.coordinates;
    if (!b) return [];
    const radius = Math.hypot(b.x - a.x, b.y - a.y), direction = Math.atan2(b.y - a.y, b.x - a.x);
    if (name === "trainingFibSpiral") {
      return [ctx.line(sampledCurve(fraction => {
        const theta = (fraction - 0.5) * Math.PI * 6, r = radius * 1.618 ** (theta * 2 / Math.PI);
        return { x: a.x + r * Math.cos(theta + direction), y: a.y + r * Math.sin(theta + direction) };
      }, 128))];
    }
    const arcs = name === "trainingFibArcs";
    return [ctx.line([a, b], true), ...[...fib.slice(1), 1.618, 2.618].map(level => ctx.line(sampledCurve(fraction => {
      const theta = direction + (arcs ? (fraction - 0.5) * Math.PI : fraction * Math.PI * 2);
      const center = arcs ? b : a;
      return { x: center.x + radius * level * Math.cos(theta), y: center.y + radius * level * Math.sin(theta) };
    })))];
  })),
  ...(["trainingGannBox", "trainingGannSquare", "trainingGannFixedSquare"] as const).map(name => drawingOverlay(name, 2, ctx => {
    const [a, raw] = ctx.coordinates;
    if (!raw) return [];
    const ratio = ctx.options.priceBarRatio;
    const b = ratio && ratio > 0
      ? { x: raw.x, y: ctx.valueY(pointPrice(ctx, 0) + Math.sign(pointPrice(ctx, 1) - pointPrice(ctx, 0)) * Math.abs(pointIndex(ctx, 1) - pointIndex(ctx, 0)) * ratio) }
      : name === "trainingGannFixedSquare" ? { x: raw.x, y: a.y + Math.sign(raw.y - a.y) * Math.abs(raw.x - a.x) } : { ...raw };
    if (!Number.isFinite(b.y)) return [];
    if (ctx.options.reverse) b.y = a.y - (b.y - a.y);
    const figures = [ctx.rect(a, b, 22)];
    for (const fraction of ctx.options.gannLevels === false ? [] : [0.2, 0.4, 0.6, 0.8]) {
      const point = interpolate(a, b, fraction);
      figures.push(ctx.line([{ x: point.x, y: a.y }, { x: point.x, y: b.y }], true), ctx.line([{ x: a.x, y: point.y }, { x: b.x, y: point.y }], true));
    }
    if (ctx.options.gannFans ?? name !== "trainingGannBox") for (const slope of gann) {
      const x = slope <= 1 ? b.x : a.x + (b.x - a.x) / slope;
      const y = slope >= 1 ? b.y : a.y + (b.y - a.y) * slope;
      figures.push(ctx.line([a, { x, y }]));
    }
    if (ctx.options.gannArcs) for (const radius of [0.25, 0.5, 0.75, 1]) {
      figures.push(ctx.line(sampledCurve(fraction => ({
        x: a.x + (b.x - a.x) * radius * Math.cos(fraction * Math.PI / 2),
        y: a.y + (b.y - a.y) * radius * Math.sin(fraction * Math.PI / 2),
      }))));
    }
    return figures;
  })),
];

const patternLabels = [
  ["trainingXABCD", "XABCD"], ["trainingCypher", "XABCD"], ["trainingABCD", "ABCD"],
  ["trainingTrianglePattern", "ABCDE"], ["trainingThreeDrives", "0A1B2C3"], ["trainingHeadShoulders", "0L1H2R3"],
  ["trainingWaveImpulse", "012345"], ["trainingWaveTriangle", "0ABCDE"], ["trainingWaveCorrection", "0ABC"],
  ["trainingWaveDouble", "0WXY"], ["trainingWaveTriple", "0WXYXZ"],
] as const;
const roman = ["0", "i", "ii", "iii", "iv", "v"];

const patterns = patternLabels.map(([name, labels]) => drawingOverlay(name, labels.length, ctx => {
  const points = ctx.coordinates;
  const figures = [ctx.line(points), ...points.map((point, i) => {
    const label = labels[i] ?? "";
    if (!name.startsWith("trainingWave")) return ctx.label(point, label);
    if (ctx.options.waveDegree === "parenthesized") return ctx.label(point, `(${label})`);
    if (ctx.options.waveDegree === "lowercase") return ctx.label(point, label.toLowerCase());
    if (ctx.options.waveDegree === "roman") return ctx.label(point, roman[Number(label)] ?? label.toLowerCase());
    return ctx.label(point, label);
  })];
  if (name === "trainingHeadShoulders" && points.length >= 5) figures.push(ctx.line([points[2], points[4]], true));
  if (ctx.options.showPatternRatios !== false && ["trainingXABCD", "trainingCypher", "trainingABCD", "trainingTrianglePattern", "trainingThreeDrives"].includes(name)) {
    for (let i = 2; i < points.length; i++) {
      const base = Math.abs(pointPrice(ctx, i - 1) - pointPrice(ctx, i - 2));
      const change = Math.abs(pointPrice(ctx, i) - pointPrice(ctx, i - 1));
      if (base > 0 && Number.isFinite(change)) {
        figures.push(ctx.line([points[i - 2], points[i]], true));
        figures.push(ctx.label(interpolate(points[i - 2], points[i], 0.5), (change / base).toFixed(3)));
      }
    }
  }
  return figures;
}));

export const analysisOverlays = [
  ...["parallelStraightLine", "priceChannelLine"].map(name => drawingOverlay(name, 3, ctx => {
    const [a, b, c] = ctx.coordinates;
    if (!b) return [];
    if (!c) return [ctx.line(extendDrawingLine(a, b, ctx.bounding.width, ctx.options.extendLeft ?? true, ctx.options.extendRight ?? true))];
    if (a.x === b.x) return [vertical(ctx, a.x), vertical(ctx, c.x)];
    const y = c.y - interpolate(a, b, (c.x - a.x) / (b.x - a.x)).y;
    return channelFigures(ctx, [a, b], [{ x: a.x, y: a.y + y }, { x: b.x, y: b.y + y }]);
  }, { needDefaultXAxisFigure: true, needDefaultYAxisFigure: true })),
  ...["trainingInfoLine", "trainingPriceRange", "trainingDateRange", "trainingDatePriceRange"].map(measure),
  channel("trainingFlatChannel"), channel("trainingDisjointChannel"),
  ...["trainingPitchfork", "trainingSchiff", "trainingModifiedSchiff", "trainingInsidePitchfork", "trainingPitchfan"].map(fork),
  ...fibAndGann, ...volumes, ...patterns,
  drawingOverlay("trainingRegression", 2, ctx => {
    if (!ctx.coordinates[1]) return [];
    const { bars, first, last } = barRange(ctx);
    const count = last - first + 1;
    if (count < 2) return [];
    const mid = (count - 1) / 2;
    const source = ctx.options.regressionSource ?? "close";
    let sum = 0;
    for (let i = first; i <= last; i++) sum += bars[i][source] ?? bars[i].close;
    const average = sum / count, timeVariance = count * (count ** 2 - 1) / 12;
    let covariance = 0, variance = 0;
    for (let i = 0; i < count; i++) {
      const distance = (bars[first + i][source] ?? bars[first + i].close) - average;
      covariance += (i - mid) * distance;
      variance += distance ** 2;
    }
    const slope = covariance / timeVariance;
    let residuals = 0;
    for (let i = 0; i < count; i++) residuals += ((bars[first + i][source] ?? bars[first + i].close) - average - (i - mid) * slope) ** 2;
    const sigma = Math.sqrt(residuals / count);
    const rail = (multiple: number) => extendDrawingLine(
      { x: ctx.indexX(first), y: ctx.valueY(average - mid * slope + multiple * sigma) },
      { x: ctx.indexX(last), y: ctx.valueY(average + mid * slope + multiple * sigma) },
      ctx.bounding.width, ctx.options.extendLeft, ctx.options.extendRight,
    );
    const line = rail(0);
    const upper = ctx.options.regressionShowUpper === false ? undefined : rail(Math.max(0, ctx.options.regressionUpper ?? 2));
    const lower = ctx.options.regressionShowLower === false ? undefined : rail(-Math.max(0, ctx.options.regressionLower ?? 2));
    const figures: OverlayFigure[] = [];
    if (ctx.options.showFill && (upper || lower)) {
      const [a, b] = upper ?? line, [c, d] = lower ?? line;
      figures.push(channelFill(ctx, [a, b, d, c]));
    }
    if (upper) figures.push(ctx.line(upper));
    if (lower) figures.push(ctx.line(lower));
    if (ctx.options.middle !== false) figures.push(ctx.line(line, true));
    if (ctx.options.regressionShowR && variance > 0) figures.push(ctx.label(line[0], `R = ${(covariance / Math.sqrt(variance * timeVariance)).toFixed(3)}`));
    if (ctx.options.text) figures.push(ctx.label(interpolate(line[0], line[1], 0.5), ctx.options.text));
    return figures;
  }),
  ...(["trainingCyclicLines", "trainingTimeCycles", "trainingSine"] as const).map(name => drawingOverlay(name, 2, ctx => {
    const [a, b] = ctx.coordinates;
    if (!b) return [];
    const step = Math.abs(b.x - a.x);
    if (step < 4) return [];
    const origin = Math.min(a.x, b.x);
    const start = origin - Math.ceil(origin / step) * step;
    const repeats = Math.ceil((ctx.bounding.width - start) / step) + 1;
    if (name === "trainingSine") {
      const amp = b.y - a.y;
      return [ctx.line(sampledCurve(fraction => {
        const x = start + fraction * (ctx.bounding.width - start);
        return { x, y: a.y + amp * Math.sin((x - a.x) / (b.x - a.x) * Math.PI / 2) };
      }, Math.min(512, repeats * 12)))];
    }
    return Array.from({ length: repeats }, (_, i) => {
      const x = start + i * step;
      if (name === "trainingCyclicLines") return vertical(ctx, x);
      return ctx.line(sampledCurve(ratio => ({ x: x + ratio * step, y: a.y - Math.sin(Math.PI * ratio) * Math.abs(b.y - a.y) }), 12));
    });
  })),
  drawingOverlay("trainingForecast", 2, ctx => {
    const [a, b] = ctx.coordinates;
    if (!b) return [];
    const source = pointPrice(ctx, 0), target = pointPrice(ctx, 1);
    const change = source && Number.isFinite(source) && Number.isFinite(target) ? `${((target - source) / Math.abs(source) * 100).toFixed(2)}%` : "";
    const label = ctx.showPrice && Number.isFinite(target) ? `${target.toFixed(ctx.digits)} · ${change}` : change;
    return [...arrow(ctx, a, b), ctx.label(b, label, true)];
  }),
  drawingOverlay("trainingBarsPattern", 3, ctx => {
    const { bars, first, last } = barRange(ctx);
    const [a, b, c] = ctx.coordinates;
    if (!c) return b ? [ctx.rect(a, b)] : [];
    const firstBar = bars[first], target = pointPrice(ctx, 2);
    if (!firstBar || !Number.isFinite(target)) return [];
    const offset = target - firstBar.open, targetIndex = pointIndex(ctx, 2);
    const figures: OverlayFigure[] = [];
    for (let i = first; i <= last; i++) {
      const index = targetIndex + i - first;
      const x = ctx.indexX(index);
      if (!Number.isFinite(x) || x < -10 || x > ctx.bounding.width + 10) continue;
      const bar = bars[i], y = (value: number) => ctx.valueY(value + offset);
      const width = Math.max(1, Math.abs(ctx.indexX(index + 1) - x) * 0.3);
      figures.push(ctx.line([{ x, y: y(bar.low) }, { x, y: y(bar.high) }]),
        ctx.rect({ x: x - width, y: y(bar.open) }, { x: x + width, y: y(bar.close) }, bar.close >= bar.open ? 28 : 110));
    }
    return figures;
  }),
  drawingOverlay("trainingGhostFeed", 100, ctx => {
    const points = ctx.coordinates;
    if (points.length < 2) return [];
    const figures = [ctx.line(points, true)];
    for (let i = 1; i < points.length; i++) {
      const before = points[i - 1], current = points[i];
      const width = Math.max(1, Math.min(5, Math.abs(current.x - before.x) / 6));
      figures.push(ctx.rect({ x: current.x - width, y: before.y }, { x: current.x + width, y: current.y }, 45));
    }
    return figures;
  }),
];
