export function positionDrawingBounds(entryX: number, stopX = entryX, targetX = entryX) {
  const leftX = Math.min(entryX, stopX, targetX);
  const rightX = Math.max(entryX, stopX, targetX);
  return { leftX, rightX, width: Math.max(1, rightX - leftX) };
}

/** Existing snapshots use entry/target/stop; new drawings place risk before reward. */
export function positionPointIndices(data: unknown) {
  const stopFirst = (data as { positionPointOrder?: string } | undefined)?.positionPointOrder === 'stop-first';
  return { target: stopFirst ? 2 : 1, stop: stopFirst ? 1 : 2 };
}

export function automaticPosition(first: number, second: number, target?: number) {
  const direction = target == null ? null : target > Math.max(first, second) ? 'long'
    : target < Math.min(first, second) ? 'short' : null;
  const swap = direction === 'long' ? first < second : direction === 'short' && first > second;
  return { direction, swap };
}

export function normalizePositionDrawing<T extends { value?: number }>(name: string, points: T[], data: unknown) {
  if (!['trainingPosition', 'trainingLongPosition', 'trainingShortPosition'].includes(name) || positionPointIndices(data).stop !== 1) return;
  const entry = points[0]?.value, stop = points[1]?.value;
  if (entry == null || stop == null) return;
  const target = points[2]?.value;
  if (name === 'trainingPosition') {
    // Keep the risk band fixed. Only assign its edges when committing the target.
    if (automaticPosition(entry, stop, target).swap) {
      points[0].value = stop;
      points[1].value = entry;
    }
    return;
  }
  const long = name === 'trainingLongPosition';
  points[1].value = entry + (long ? -1 : 1) * Math.abs(stop - entry);
  if (points[2]?.value != null) points[2].value = entry + (long ? 1 : -1) * Math.abs(points[2].value - entry);
}
