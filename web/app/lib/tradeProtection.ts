import {
  openingGapThresholdPrice,
  type OpeningGapMode,
  type OpeningGapUnit,
} from "./openingGapFilter.ts";
import { accountPnl, type InstrumentEconomics } from "./fxTrading.ts";
import { positionReturnPct, type TradingMode } from "./tradingAccount.ts";

export type ProtectionPriceKind = "stop-loss" | "take-profit";
export type ProtectionLineKind = ProtectionPriceKind | "entry-trigger" | "opening-gap-threshold";

export type ProtectionValuation = { digits: number; mode: TradingMode; currency: string; instrumentEconomics?: InstrumentEconomics };
export type AccountProtectionEstimate = ProtectionValuation & { entryPrice: number; qty: number; side: "long" | "short" };
type ProtectionEstimate = { draftText: string; caption: string; digits: number } | ({ caption: string } & (AccountProtectionEstimate | {
  digits: number;
  entryPrice: number;
  amountPerPriceUnit: number;
  currency: string;
}));

export type ProtectionLine = {
  id: string;
  kind: ProtectionLineKind;
  price: number;
  timestamp: number;
  label: string;
  estimate?: ProtectionEstimate;
  hint?: string;
  stroke?: { colorVariable: string; width: number };
  movable: boolean;
  source: "draft" | "position" | "rule" | "plan" | "order";
  positionId?: string;
  orderId?: string;
  side?: "long" | "short";
};

const estimatedMoney = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: "exceptZero" });
const lossMoney = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export type StopLossPreview = { side: "buy" | "sell"; amount: number; currency: string };

function stopLossPreviewText({ side, amount, currency }: StopLossPreview) {
  return `${side === "buy" ? "买入" : "卖出"}预计亏损 ${lossMoney.format(amount)} ${currency}`;
}

export function draftStopLossLine({ price, timestamp, digits, loss, orderLabel = "", movable = false }: {
  price: number; timestamp: number; digits: number; loss?: StopLossPreview; orderLabel?: string; movable?: boolean;
}): ProtectionLine | undefined {
  if (positivePrice(price) == null || positivePrice(timestamp) == null) return;
  const estimate = loss && Number.isFinite(loss.amount) && loss.amount > 0 && loss.currency
    ? stopLossPreviewText(loss) : "预计亏损 —";
  const caption = `预设止损${orderLabel}`;
  return {
    id: `draft-stop-loss:${orderLabel}`,
    kind: "stop-loss",
    price,
    timestamp,
    label: `${caption} · ${price.toFixed(digits)}`,
    estimate: { draftText: estimate, caption, digits },
    stroke: { colorVariable: "--danger", width: 1 },
    movable,
    source: "draft",
  };
}

export function accountProtectionEstimate(
  position: { entryPrice?: number; qty?: number; side: "long" | "short"; instrumentEconomics?: InstrumentEconomics },
  valuation?: ProtectionValuation,
): AccountProtectionEstimate | undefined {
  const entryPrice = positivePrice(position.entryPrice), qty = positivePrice(position.qty);
  if (!valuation || entryPrice == null || qty == null) return undefined;
  const instrumentEconomics = position.instrumentEconomics ?? valuation.instrumentEconomics;
  return { ...valuation, entryPrice, qty, side: position.side, instrumentEconomics, currency: instrumentEconomics?.accountCurrency || valuation.currency };
}

export function protectionLineText(line: ProtectionLine, currentPrice = line.price): { label: string; estimate?: string } {
  const estimate = line.estimate;
  if (!estimate || !Number.isFinite(currentPrice) || currentPrice <= 0) return { label: line.label };
  const displayed = currentPrice.toFixed(estimate.digits);
  const price = Number(displayed);
  if ("draftText" in estimate) {
    return displayed === line.price.toFixed(estimate.digits)
      ? { label: line.label, estimate: estimate.draftText }
      : { label: `${estimate.caption} · ${displayed}` };
  }
  const returns = "mode" in estimate && estimate.mode === "return";
  const amount = "amountPerPriceUnit" in estimate
    ? (price - estimate.entryPrice) * estimate.amountPerPriceUnit
    : returns ? positionReturnPct({ ...estimate, status: "open" }, price)
      : accountPnl(estimate.entryPrice, price, estimate.qty, estimate.side, estimate.instrumentEconomics);
  if (amount == null || !Number.isFinite(amount)) return { label: line.label };
  return {
    label: price === line.price ? line.label : `${estimate.caption} · ${displayed}`,
    estimate: `预计 ${estimatedMoney.format(amount)}${returns ? "%" : ` ${estimate.currency}`}`,
  };
}

type ProtectionPosition = {
  id: string;
  status: "open" | "closed";
  side: "long" | "short";
  entryTimestamp: number;
  entryPrice?: number;
  qty?: number;
  instrumentEconomics?: InstrumentEconomics;
  stopLoss?: number;
  takeProfit?: number;
};

type DeriveProtectionLinesInput = {
  currentTimestamp: number;
  openingGapPreviousClose?: number;
  openingGapMode?: OpeningGapMode;
  openingGapUnit?: OpeningGapUnit;
  openingGapThreshold?: number;
  positions: ProtectionPosition[];
  hoveredClosedPositionId: string | null;
  movable: boolean;
  valuation?: ProtectionValuation;
};

function positivePrice(value: number | undefined) {
  return Number.isFinite(value) && Number(value) > 0 ? Number(value) : undefined;
}

export function commonPositionStopLoss(
  positions: readonly Pick<ProtectionPosition, "side" | "stopLoss">[],
  orderSide: StopLossPreview["side"],
  referencePrice: number,
  minimumDistance = 0,
): number | undefined {
  if (positivePrice(referencePrice) == null) return;
  const positionSide = orderSide === "buy" ? "long" : "short";
  const matching = positions.filter(position => position.side === positionSide);
  const stop = positivePrice(matching[0]?.stopLoss);
  if (stop == null || matching.some(position => position.stopLoss !== stop)) return;
  const distance = orderSide === "buy" ? referencePrice - stop : stop - referencePrice;
  if (distance >= Math.max(1e-10, minimumDistance)) return stop;
}

export function inheritedStopLossText(buy: number | undefined, sell: number | undefined, priceLabel: (price: number) => string) {
  if (buy != null && sell != null) return `多 ${priceLabel(buy)} / 空 ${priceLabel(sell)}`;
  if (buy != null) return `沿用多仓 ${priceLabel(buy)}`;
  if (sell != null) return `沿用空仓 ${priceLabel(sell)}`;
}

export function consumeOrderStopDraft(value: string, orderStop: number | undefined) {
  return positivePrice(orderStop) != null && Number(value) === orderStop ? "" : value;
}

export function deriveProtectionLines({
  currentTimestamp,
  openingGapPreviousClose,
  openingGapMode,
  openingGapUnit,
  openingGapThreshold,
  positions,
  hoveredClosedPositionId,
  movable,
  valuation,
}: DeriveProtectionLinesInput): ProtectionLine[] {
  const lines: ProtectionLine[] = [];
  const openingGapPrice = openingGapThresholdPrice(openingGapPreviousClose ?? Number.NaN, {
    mode: openingGapMode,
    unit: openingGapUnit,
    threshold: openingGapThreshold,
  });

  if (openingGapPrice != null) lines.push({
    id: "opening-gap-threshold",
    kind: "opening-gap-threshold",
    price: openingGapPrice,
    timestamp: currentTimestamp,
    label: openingGapMode === "low" ? "低开不买阈值" : "高开不买阈值",
    movable,
    source: "rule",
  });

  positions
    .filter((position) => position.status === "open")
    .forEach((position, index) => {
      const estimate = position.entryTimestamp <= currentTimestamp ? accountProtectionEstimate(position, valuation) : undefined;
      for (const [kind, value, prefix] of [
        ["stop-loss", position.stopLoss, "SL"],
        ["take-profit", position.takeProfit, "TP"],
      ] as const) {
        const price = positivePrice(value);
        if (price == null) continue;
        const caption = `${prefix} #${index + 1}`;
        lines.push({
          id: `${position.id}:${kind}`,
          kind,
          price,
          timestamp: position.entryTimestamp,
          label: estimate ? `${caption} · ${price.toFixed(estimate.digits)}` : caption,
          estimate: estimate && { ...estimate, caption },
          movable,
          source: "position",
          positionId: position.id,
          side: position.side,
        });
      }
    });

  const hoveredClosedPosition = hoveredClosedPositionId
    ? positions.find((position) => (
      position.id === hoveredClosedPositionId && position.status === "closed"
    ))
    : undefined;
  const historicalStop = positivePrice(hoveredClosedPosition?.stopLoss);
  if (hoveredClosedPosition && historicalStop != null) lines.push({
    id: `${hoveredClosedPosition.id}:historical-stop-loss`,
    kind: "stop-loss",
    price: historicalStop,
    timestamp: hoveredClosedPosition.entryTimestamp,
    label: "历史 SL",
    movable: false,
    source: "position",
    positionId: hoveredClosedPosition.id,
    side: hoveredClosedPosition.side,
  });

  return lines;
}
