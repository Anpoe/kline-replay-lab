export type FibLevel = { ratio: number; enabled: boolean; color?: string; text?: string };
export type DrawingOptions = {
  textBold?: boolean;
  textItalic?: boolean;
  textBackground?: string;
  textBorder?: string;
  textWrap?: number;
  fill?: string;
  showFill?: boolean;
  middle?: boolean;
  extendLeft?: boolean;
  extendRight?: boolean;
  showTrend?: boolean;
  showRatios?: boolean;
  showPrices?: boolean;
  reverse?: boolean;
  logarithmic?: boolean;
  labelSide?: "left" | "right";
  levels?: FibLevel[];
  text?: string;
  timeframes?: string[];
  rangeStats?: string[];
  extendRange?: boolean;
  regressionSource?: RegressionSource;
  regressionUpper?: number;
  regressionLower?: number;
  regressionShowUpper?: boolean;
  regressionShowLower?: boolean;
  regressionShowR?: boolean;
  rows?: number;
  ticksPerRow?: number;
  volumeMode?: "total" | "split" | "delta";
  valueArea?: number;
  priceBarRatio?: number;
  gannFans?: boolean;
  gannArcs?: boolean;
  gannLevels?: boolean;
  accountSize?: number;
  leverage?: number;
  riskPercent?: number;
  lotStep?: number;
  unitSize?: number;
  alwaysShowStats?: boolean;
  waveDegree?: "standard" | "parenthesized" | "lowercase" | "roman";
  showPatternRatios?: boolean;
};

export const rangeStatChoices = [
  ["price", "价格差"], ["percent", "涨跌幅"], ["ticks", "最小价格单位"],
  ["bars", "K 线数"], ["elapsed", "时间跨度"], ["volume", "成交量"],
] as const;

export const regressionSources = [["close", "收盘价"], ["open", "开盘价"], ["high", "最高价"], ["low", "最低价"]] as const;
type RegressionSource = (typeof regressionSources)[number][0];

export function readDrawingOptions(data: unknown): DrawingOptions {
  if (typeof data !== "object" || !data || !("drawingOptions" in data)) return {};
  const value = data.drawingOptions;
  return value && typeof value === "object" ? value as DrawingOptions : {};
}

export function withDrawingOptions(data: unknown, options: DrawingOptions) {
  return { ...(data && typeof data === "object" ? data : {}), drawingOptions: options };
}

export function isFibLevelsTool(name: string) { return name === "fibonacciLine" || name === "trainingFibExtension"; }
export function isDrawingRange(name: string) { return ["trainingPriceRange", "trainingDateRange", "trainingDatePriceRange", "trainingInfoLine"].includes(name); }
export function isDrawingVolumeProfile(name: string) { return ["trainingVolumeProfile", "trainingAnchoredVolumeProfile"].includes(name); }
export function isGannSquare(name: string) { return ["trainingGannBox", "trainingGannSquare", "trainingGannFixedSquare"].includes(name); }
export function isDirectionPosition(name: string) { return name === "trainingLongPosition" || name === "trainingShortPosition"; }
export function isDrawingChannel(name: string) { return ["parallelStraightLine", "priceChannelLine", "trainingFlatChannel", "trainingDisjointChannel", "trainingRegression"].includes(name); }
export function isDrawingStraightLine(name: string) { return ["segment", "straightLine", "rayLine", "horizontalStraightLine", "horizontalRayLine"].includes(name); }
export function channelDefaults(name: string, preserveSavedDefaults = false) {
  const extended = name === "priceChannelLine" || (name === "parallelStraightLine" && preserveSavedDefaults);
  return { extendLeft: extended, extendRight: extended,
    middle: name === "trainingRegression" || (name === "parallelStraightLine" && !preserveSavedDefaults),
    showFill: name !== "priceChannelLine" && name !== "trainingRegression" && !preserveSavedDefaults };
}

export function defaultFibLevels(name: string): FibLevel[] {
  const ratios = name === "fibonacciLine"
    ? [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2.618, 3.618, 4.236]
    : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1, 1.272, 1.618, 2, 2.618, 3.618, 4.236];
  return ratios.map(ratio => ({ ratio, enabled: true }));
}

export function defaultRangeStats(name: string) {
  const price = ["price", "percent", "ticks"], time = ["bars", "elapsed", "volume"];
  if (name === "trainingPriceRange") return price;
  if (name === "trainingDateRange") return time;
  return [...price, ...time];
}

export function fibLevelPrice(start: number, end: number, base: number, ratio: number, logarithmic: boolean) {
  if (logarithmic && Math.min(start, end, base) > 0) return base * (end / start) ** ratio;
  return base + (end - start) * ratio;
}

export function drawingPositionSizing(entry: number, target: number, stop: number, options: DrawingOptions) {
  const { accountSize, leverage, riskPercent, lotStep = 1, unitSize = 1 } = options;
  const risk = Math.abs(entry - stop) * unitSize;
  if (!accountSize || !riskPercent || !leverage || risk <= 0 || entry <= 0 || lotStep <= 0 || unitSize <= 0) return null;
  const riskLimit = accountSize * riskPercent / 100 / risk;
  const marginLimit = accountSize * leverage / (entry * unitSize);
  // Guard decimal lot steps against flooring 0.30 / 0.1 to 0.2.
  const quantity = Number((Math.floor(Math.min(riskLimit, marginLimit) / lotStep + 1e-10) * lotStep).toFixed(8));
  return { quantity, risk: quantity * risk, reward: quantity * Math.abs(target - entry) * unitSize };
}

const templateKey = (name: string) => `kline.drawing-template.${name}`;
export type DrawingTemplate = { styles?: unknown; options: DrawingOptions };
export function readDrawingTemplate(name: string): DrawingTemplate | undefined {
  try {
    const result = JSON.parse(window.localStorage.getItem(templateKey(name)) ?? "null") as DrawingTemplate | null;
    return result?.options ? result : undefined;
  } catch { return undefined; }
}
export function saveDrawingTemplate(name: string, template: DrawingTemplate) {
  window.localStorage.setItem(templateKey(name), JSON.stringify(template));
}
export function removeDrawingTemplate(name: string) {
  window.localStorage.removeItem(templateKey(name));
}
