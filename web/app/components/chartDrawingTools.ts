import {
  AlignHorizontalJustifyStart, ArrowBigDown, ArrowBigLeft, ArrowBigRight, ArrowBigUp, ArrowUpRight, Barcode,
  BookOpenText, Brush, CalendarRange, ChartArea, ChartCandlestick, ChartColumnBig, ChartGantt, ChartLine,
  ChartNoAxesCombined, ChevronDown, Circle, CircleDashed, CircleDot, Crosshair,
  Diamond, Flag, Focus, GitFork, Goal, Grid2X2, Grid3X3, Highlighter, Image as ImageIcon, LayoutGrid, MessageCircle,
  MessageSquare, MoveDiagonal, MoveVertical, Orbit, Pentagon, Percent, Pin, Proportions, Radius,
  RectangleHorizontal, Route, Ruler, Scale, Sigma, Spline, Square, SquareDashed, Sticker, StickyNote,
  Table2, Tag, Tent, TimerReset, TrendingDown, TrendingUp, Triangle, Type, Waves, Waypoints, Workflow,
  createLucideIcon, type LucideIcon,
} from "lucide-react";
import type { DrawingRequest } from "./KLineReplayChart";
import { arrowMarkDirection, drawingCatalog, drawingEntries, drawingHasText, usesFreeAnnotationPosition } from "../lib/drawingCatalog.ts";
import { drawingColorWithOpacity, drawingVisualStyles } from "../lib/drawingStyles.ts";
import { channelDefaults, readDrawingTemplate } from "../lib/drawingOptions.ts";

export type DrawingTool = {
  name: string;
  label: string;
  description?: string;
  icon: LucideIcon;
  kind?: "rectangle" | "position" | "text";
};

const trendIcon = createLucideIcon("TrendSegment", [
  ["path", { d: "m5.5 18.5 13-13", key: "line" }],
  ["circle", { cx: "4", cy: "20", r: "2", key: "start" }],
  ["circle", { cx: "20", cy: "4", r: "2", key: "end" }],
]);
const horizontalIcon = createLucideIcon("HorizontalLevel", [
  ["path", { d: "M2 12h8m4 0h8", key: "line" }],
  ["circle", { cx: "12", cy: "12", r: "2", key: "point" }],
]);
const verticalIcon = createLucideIcon("VerticalLevel", [
  ["path", { d: "M12 2v8m0 4v8", key: "line" }],
  ["circle", { cx: "12", cy: "12", r: "2", key: "point" }],
]);
const parallelIcon = createLucideIcon("ParallelChannel", [
  ["path", { d: "m3 14 14-10M7 20 14-10", key: "rails" }],
  ["path", { d: "m4 15 3 5m10-16 4 6", key: "ends" }],
]);
const fibonacciIcon = createLucideIcon("FibonacciLevels", [
  ["path", { d: "M3 5h18M3 10h18M3 14h18M3 19h18", key: "levels" }],
  ["path", { d: "m5 19 14-14", strokeDasharray: "1 3", key: "guide" }],
]);
const arrowMarkerIcon = createLucideIcon("ArrowMarker", [
  ["path", { d: "M3 20 14 8l-3-2 10-3-2 10-2-3L3 20Z", fill: "currentColor", strokeWidth: "1", key: "arrow" }],
]);
const toolIcons: Record<string, LucideIcon> = {
  segment: trendIcon, rayLine: ArrowUpRight, horizontalStraightLine: horizontalIcon,
  straightLine: MoveDiagonal, horizontalRayLine: AlignHorizontalJustifyStart, verticalStraightLine: verticalIcon,
  trainingCrossLine: Crosshair, trainingInfoLine: Ruler, trainingTrendAngle: Proportions,
  parallelStraightLine: parallelIcon, priceChannelLine: ChartNoAxesCombined, trainingRegression: Sigma,
  trainingFlatChannel: Tent, trainingDisjointChannel: Workflow, trainingPitchfork: GitFork,
  trainingSchiff: GitFork, trainingModifiedSchiff: GitFork, trainingInsidePitchfork: GitFork,
  fibonacciLine: fibonacciIcon, trainingFibExtension: ChartGantt, trainingFibChannel: parallelIcon,
  trainingFibTime: Barcode, trainingTrendFibTime: CalendarRange, trainingFibFan: GitFork,
  trainingFibArcs: Radius, trainingFibCircles: CircleDot, trainingFibSpiral: Orbit, trainingFibWedge: Goal,
  trainingPitchfan: Waypoints, trainingGannBox: Grid2X2, trainingGannSquare: Grid3X3,
  trainingGannFixedSquare: LayoutGrid, trainingGannFan: Waypoints,
  trainingXABCD: Workflow, trainingCypher: Route, trainingABCD: ChartLine, trainingTrianglePattern: Triangle,
  trainingThreeDrives: ChartNoAxesCombined, trainingHeadShoulders: ChartArea, trainingWaveImpulse: Waves,
  trainingWaveTriangle: ChevronDown, trainingWaveCorrection: Spline, trainingWaveDouble: Workflow,
  trainingWaveTriple: Waypoints, trainingCyclicLines: Barcode, trainingTimeCycles: TimerReset, trainingSine: Waves,
  trainingMeasuredMove: Ruler, trainingPriceRange: MoveVertical, trainingDateRange: CalendarRange,
  trainingDatePriceRange: SquareDashed, trainingForecast: ArrowUpRight, trainingBarsPattern: ChartCandlestick,
  trainingGhostFeed: ChartLine, trainingSector: Radius, trainingAnchoredVWAP: Focus,
  trainingVolumeProfile: ChartColumnBig, trainingAnchoredVolumeProfile: ChartGantt,
  trainingPosition: Scale, trainingLongPosition: TrendingUp, trainingShortPosition: TrendingDown,
  trainingRectangle: Square, trainingRotatedRectangle: Diamond, trainingCircle: Circle, trainingEllipse: CircleDashed,
  trainingTriangle: Triangle, trainingPath: Route, trainingPolyline: Pentagon, trainingArc: Radius,
  trainingCurve: Spline, trainingDoubleCurve: Waves, trainingArrow: ArrowUpRight,
  brush: Brush, trainingHighlighter: Highlighter,
  trainingText: Type, trainingNote: StickyNote, trainingAnchoredNote: BookOpenText,
  trainingSignpost: Flag, trainingCallout: MessageSquare, trainingComment: MessageCircle,
  trainingPriceLabel: Tag, trainingPriceNote: Percent, trainingTable: Table2,
  trainingFlag: Flag, trainingPin: Pin, trainingArrowMarker: arrowMarkerIcon,
  trainingArrowUp: ArrowBigUp, trainingArrowDown: ArrowBigDown, trainingArrowLeft: ArrowBigLeft,
  trainingArrowRight: ArrowBigRight, trainingSymbol: Sticker,
  trainingImage: ImageIcon,
};

export const drawingToolGroups = drawingCatalog.map(({ id, label, tools }) => ({
  id, label, tools: tools.map(([name, label, description, kind]): DrawingTool =>
    ({ name, label, description, kind, icon: toolIcons[name] ?? RectangleHorizontal })),
}));
export const allDrawingTools = drawingToolGroups.flatMap(group => group.tools);
export const trainingPositionTool = allDrawingTools.find(tool => tool.name === "trainingPosition")!;
export const defaultDrawingTools = Object.fromEntries(drawingToolGroups.map(group => [group.id, group.tools[0].name]));

export function drawingLabel(name: string) {
  return drawingEntries.get(name)?.[1] ?? (name === "trainingTextNote" || name === "trainingTextBox" ? "文字标记" : "绘图对象");
}

export function createDrawingRequest(
  tool: DrawingTool, nonce: number, mode: NonNullable<DrawingRequest>["mode"],
  color: string, size: number, text?: string,
): NonNullable<DrawingRequest> {
  const highlighter = tool.name === "trainingHighlighter";
  const stroke = arrowMarkDirection(tool.name)?.color ?? color;
  const styles = drawingVisualStyles(undefined, highlighter ? drawingColorWithOpacity(stroke, 35) : stroke, size);
  const template = readDrawingTemplate(tool.name);
  const options = tool.name === "parallelStraightLine" ? { ...channelDefaults(tool.name), ...template?.options } : template?.options;
  return {
    name: tool.name, nonce, mode: usesFreeAnnotationPosition(tool.name) ? "normal" : mode,
    styles: template?.styles ?? (drawingHasText(tool.name) ? { ...styles, text: { ...styles.text, size: tool.name === "trainingTable" ? 14 : 18 } } : styles),
    extendData: { toolLabel: tool.label, toolKind: tool.kind ?? "drawing", ...(["trainingPosition", "trainingLongPosition", "trainingShortPosition"].includes(tool.name) ? { positionPointOrder: "stop-first" } : {}), ...(text ? tool.name === "trainingImage" ? { image: text } : { text } : {}), ...(options ? { drawingOptions: options } : {}) },
  };
}
