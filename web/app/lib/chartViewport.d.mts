import type { AxisRange } from "klinecharts";

export function tradeViewportPlacement(
  bars: readonly { timestamp: number; low: number; high: number }[],
  trade: { entryTimestamp: number; entryPrice: number; entryPlotTimestamp?: number; exitTimestamp?: number; exitPlotTimestamp?: number; exitPrice?: number },
  width: number, barSpace: number, related?: readonly { timestamp: number; price: number }[],
): { from: number; to: number; timestamp: number; min: number; max: number; barSpace: number } | null;

export function includePriceBounds(defaultRange: AxisRange, min: number, max: number): AxisRange;

export function chartShiftPlacement(width: number, barSpace: number, percent: number): { x: number; rightOffset: number; percent: number } | null;

export function isCandleInViewport(x: number | undefined, width: number, candleWidth: number): boolean;
