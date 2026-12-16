export type ChartBox = { x: number; y: number; width: number; height: number };
export type DecisionCardAnchor = { id: string; x: number; y: number; width: number; height: number };

function overlap(a: ChartBox, b: ChartBox) {
  return Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x))
    * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
}

export function decisionCardConnector(box: ChartBox, anchor: { x: number; y: number }) {
  const x = Math.max(box.x, Math.min(anchor.x, box.x + box.width));
  const y = Math.max(box.y, Math.min(anchor.y, box.y + box.height));
  return { x1: x, y1: y, x2: anchor.x, y2: anchor.y };
}

function crossing(a: ReturnType<typeof decisionCardConnector>, b: ReturnType<typeof decisionCardConnector>) {
  const side = (x: number, y: number, line: typeof a) => (line.x2 - line.x1) * (y - line.y1) - (line.y2 - line.y1) * (x - line.x1);
  return side(b.x1, b.y1, a) * side(b.x2, b.y2, a) < 0 && side(a.x1, a.y1, b) * side(a.x2, a.y2, b) < 0;
}

/** Prefer clear space close to each plan; keep every card inside the price pane. */
export function layoutDecisionCards(anchors: DecisionCardAnchor[], bounds: { width: number; height: number }, candles: ChartBox[], reserved: ChartBox[] = []) {
  const ordered = anchors.toSorted((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
  const candidates = ordered.map(anchor => {
    const width = Math.min(anchor.width, Math.max(1, bounds.width - 16));
    const height = Math.min(anchor.height, Math.max(1, bounds.height - 16));
    const clampX = (x: number) => Math.max(8, Math.min(x, bounds.width - width - 8));
    const clampY = (y: number) => Math.max(8, Math.min(y, bounds.height - height - 8));
    const xs = [anchor.x + 18, anchor.x - width - 18, anchor.x - width / 2, 8, bounds.width - width - 8];
    const ys = [anchor.y - height / 2, anchor.y - height - 18, anchor.y + 18, 8, bounds.height - height - 8];
    const unique = new Map<string, { box: ChartBox & { id: string }; line: ReturnType<typeof decisionCardConnector>; score: number }>();
    for (const x of xs) for (const y of ys) {
      const box = { x: clampX(x), y: clampY(y), width, height, id: anchor.id };
      const line = decisionCardConnector(box, anchor);
      const distance = Math.hypot(line.x1 - line.x2, line.y1 - line.y2);
      const score = candles.reduce((sum, candle) => sum + overlap(box, candle), 0) * 100
        + reserved.reduce((sum, obstacle) => sum + overlap(box, obstacle), 0) * 10000
        + ordered.reduce((sum, point) => sum + overlap(box, { x: point.x - 12, y: point.y - 12, width: 24, height: 24 }), 0) * 1000
        + distance * 10 + Math.hypot(box.x + width / 2 - anchor.x, box.y + height / 2 - anchor.y);
      unique.set(`${box.x}:${box.y}`, { box, line, score });
    }
    return [...unique.values()].toSorted((a, b) => a.score - b.score);
  });
  // A small beam compares complete arrangements instead of assigning the first
  // card the best spot and sending later cards to unrelated edges of the chart.
  type Choice = (typeof candidates)[number][number];
  let layouts: { choices: Choice[]; score: number }[] = [{ choices: [], score: 0 }];
  for (const options of candidates) {
    layouts = layouts.flatMap(layout => options.map(option => ({ choices: [...layout.choices, option],
      score: layout.score + option.score + layout.choices.reduce((sum, previous) => sum
        + overlap(previous.box, option.box) * 10000 + (crossing(previous.line, option.line) ? 100000 : 0), 0),
    }))).sort((a, b) => a.score - b.score).slice(0, 24);
  }
  return layouts[0]?.choices.map(choice => choice.box) ?? [];
}
