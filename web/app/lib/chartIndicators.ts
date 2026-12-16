export type MovingAverageKind = "ma" | "ema";

export type MovingAverageIndicator = {
  enabled: boolean;
  periods: number[];
};

export type MovingAverageSettings = Record<MovingAverageKind, MovingAverageIndicator>;

export type MacdSettings = {
  enabled: boolean;
  periods: [number, number, number];
};

export type AtrSettings = {
  enabled: boolean;
  period: number;
};

export type AtrLegend = { period: number; reading: string };

export const MAX_MOVING_AVERAGE_LINES = 6;
export const MIN_MOVING_AVERAGE_PERIOD = 1;
export const MAX_MOVING_AVERAGE_PERIOD = 500;

export const defaultMovingAverageSettings: MovingAverageSettings = {
  ma: { enabled: true, periods: [5, 10, 20] },
  ema: { enabled: false, periods: [12, 26] },
};

export const defaultMacdSettings: MacdSettings = { enabled: false, periods: [12, 26, 9] };
export const defaultAtrSettings: AtrSettings = { enabled: false, period: 14 };

function normalizeIndicatorPeriod(value: unknown, fallback: number): number {
  const period = Number(value);
  return Number.isFinite(period) && period > 0
    ? Math.min(MAX_MOVING_AVERAGE_PERIOD, Math.max(MIN_MOVING_AVERAGE_PERIOD, Math.round(period)))
    : fallback;
}

export function normalizeMovingAveragePeriods(value: unknown, fallback: number[]): number[] {
  if (!Array.isArray(value)) return [...fallback];
  const periods = value
    .map(Number)
    .filter(Number.isFinite)
    .map((period) => Math.min(MAX_MOVING_AVERAGE_PERIOD, Math.max(MIN_MOVING_AVERAGE_PERIOD, Math.round(period))))
    .filter((period, index, values) => values.indexOf(period) === index)
    .slice(0, MAX_MOVING_AVERAGE_LINES);
  return periods.length ? periods : [...fallback];
}

export function normalizeMovingAverageSettings(value: unknown): MovingAverageSettings {
  const source = value && typeof value === "object"
    ? value as Partial<Record<MovingAverageKind, Partial<MovingAverageIndicator>>>
    : {};

  return {
    ma: {
      enabled: typeof source.ma?.enabled === "boolean" ? source.ma.enabled : defaultMovingAverageSettings.ma.enabled,
      periods: normalizeMovingAveragePeriods(source.ma?.periods, defaultMovingAverageSettings.ma.periods),
    },
    ema: {
      enabled: typeof source.ema?.enabled === "boolean" ? source.ema.enabled : defaultMovingAverageSettings.ema.enabled,
      periods: normalizeMovingAveragePeriods(source.ema?.periods, defaultMovingAverageSettings.ema.periods),
    },
  };
}

export function normalizeMacdSettings(value: unknown): MacdSettings {
  const source = value && typeof value === "object" ? value as Partial<MacdSettings> : {};
  const periods = Array.isArray(source.periods) ? source.periods : [];
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : defaultMacdSettings.enabled,
    periods: defaultMacdSettings.periods.map((fallback, index) => (
      normalizeIndicatorPeriod(periods[index], fallback)
    )) as MacdSettings["periods"],
  };
}

export function normalizeAtrSettings(value: unknown): AtrSettings {
  const source = value && typeof value === "object" ? value as Partial<AtrSettings> : {};
  return {
    enabled: typeof source.enabled === "boolean" ? source.enabled : defaultAtrSettings.enabled,
    period: normalizeIndicatorPeriod(source.period, defaultAtrSettings.period),
  };
}

export function updateEma(previous: number, close: number, period: number) {
  return (2 * close + (period - 1) * previous) / (period + 1);
}

export function calculateLatestEma(bars: readonly { close: number }[], period: number, end = bars.length) {
  if (end < period) return null;
  let sum = 0;
  for (let index = 0; index < period; index += 1) sum += bars[index].close;
  let ema = sum / period;
  for (let index = period; index < end; index += 1) ema = updateEma(ema, bars[index].close, period);
  return ema;
}

export function calculateEmaSeries(bars: readonly { close: number }[], periods: readonly number[]) {
  const values: number[] = [];
  let sum = 0;
  return bars.map(({ close }, index) => {
    sum += close;
    const row: Record<string, number> = {};
    periods.forEach((period, line) => {
      if (index + 1 < period) return;
      const value = index + 1 === period ? sum / period : updateEma(values[line], close, period);
      values[line] = value;
      row[`ema${line + 1}`] = value;
    });
    return row;
  });
}

type RangeBar = { high: number; low: number; close: number };

export function trueRange(bar: Pick<RangeBar, "high" | "low">, previousClose: number): number {
  return Math.max(bar.high - bar.low, Math.abs(bar.high - previousClose), Math.abs(bar.low - previousClose));
}

export function calculateLatestAtr(bars: readonly RangeBar[], period: number, end = bars.length): number | null {
  if (end < period) return null;
  let atr = 0;
  for (let index = 0; index < end; index += 1) {
    const bar = bars[index];
    const range = index === 0 ? bar.high - bar.low : trueRange(bar, bars[index - 1].close);
    atr = index < period
      ? atr + range / period
      : (atr * (period - 1) + range) / period;
  }
  return atr;
}

export function formatAtrLegend(settings: AtrSettings, bars: readonly RangeBar[], precision: number, end?: number): AtrLegend {
  return {
    period: settings.period,
    reading: calculateLatestAtr(bars, settings.period, end)?.toFixed(precision) ?? "—",
  };
}
