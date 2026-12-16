export type DrawingLinkData = { extendData?: unknown };

export function drawingTradeKeys(drawing: DrawingLinkData): string[] {
  const keys = (drawing.extendData as { linkedTradeKeys?: unknown } | undefined)?.linkedTradeKeys;
  return Array.isArray(keys) ? [...new Set(keys.filter((key): key is string => typeof key === "string" && !!key))] : [];
}

export function drawingLinkData(drawing: DrawingLinkData, keys: readonly string[]) {
  const data: Record<string, unknown> = { ...drawing.extendData as object };
  if (keys.length) data.linkedTradeKeys = [...new Set(keys)];
  else delete data.linkedTradeKeys;
  return data;
}

export function toggleDrawingTrade(keys: string[], key: string) {
  return keys.includes(key) ? keys.filter(item => item !== key) : [...keys, key];
}

export type TradePlans = ReadonlyMap<string, readonly string[]>;

export function chartLinkIndex(drawings: readonly DrawingLinkData[], plans?: TradePlans) {
  const trades = new Set<string>();
  const linkedPlans = new Set<string>();
  for (const drawing of drawings) for (const key of drawingTradeKeys(drawing)) trades.add(key);
  plans?.forEach((ids, key) => {
    if (ids.length) trades.add(key);
    for (const id of ids) linkedPlans.add(id);
  });
  return { trades, linkedPlans };
}
