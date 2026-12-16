"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import type { Chart } from "klinecharts";
import { decisionCardConnector, layoutDecisionCards, type ChartBox } from "../lib/decisionCardLayout";
import { drawingStrokePattern } from "../lib/drawingStyles";
import type { DecisionMarker } from "./KLineReplayChart";

export type DecisionChartCard = { id: string; content: ReactNode };

export function ChartDecisionCards({ chart, containerRef, markers, cards }: {
  chart: Chart | null; containerRef: RefObject<HTMLDivElement | null>; markers: DecisionMarker[]; cards: DecisionChartCard[];
}) {
  const layer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const container = containerRef.current;
    if (!chart || !container || !layer.current || !cards.length) return;
    const root = layer.current;
    const links = root.querySelector<SVGSVGElement>(".decision-card-connectors")!;
    let frame = 0;
    let previousGeometry = "";
    const place = () => {
      frame = 0;
      const size = chart.getSize("candle_pane", "main");
      if (!size) return;
      root.style.left = `${container.offsetLeft}px`; root.style.top = `${container.offsetTop}px`;
      root.style.width = `${size.width}px`; root.style.height = `${size.height}px`;
      const anchorElements = [...root.querySelectorAll<HTMLElement>(".decision-card-anchor")];
      const range = chart.getVisibleRange(), axis = chart.convertToPixel({ dataIndex: range.from, value: 1 }, { paneId: "candle_pane" });
      const nextAxis = chart.convertToPixel({ dataIndex: range.from, value: 2 }, { paneId: "candle_pane" });
      const signature = JSON.stringify([size.width, size.height, chart.getBarSpace().bar, range.from, range.to, axis, nextAxis,
        anchorElements.map(element => [element.offsetWidth, element.offsetHeight])]);
      if (signature === previousGeometry) return;
      previousGeometry = signature;
      links.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
      const paths = new Map([...links.querySelectorAll<SVGLineElement>("[data-plan-connector]")].map(line => [line.dataset.planConnector!, line]));
      for (const path of paths.values()) path.style.visibility = "hidden";
      const candles: ChartBox[] = [];
      const space = chart.getBarSpace().bar;
      for (const bar of chart.getDataList().slice(Math.max(0, Math.floor(range.from) - 1), Math.ceil(range.to) + 1)) {
        const top = chart.convertToPixel({ timestamp: bar.timestamp, value: bar.high }, { paneId: "candle_pane" });
        const bottom = chart.convertToPixel({ timestamp: bar.timestamp, value: bar.low }, { paneId: "candle_pane" });
        if (Array.isArray(top) || Array.isArray(bottom) || top.x == null || top.y == null || bottom.y == null || top.x < -space || top.x > size.width + space) continue;
        candles.push({ x: top.x - space / 2 - 4, y: Math.min(top.y, bottom.y) - 6, width: space + 8, height: Math.abs(bottom.y - top.y) + 12 });
      }
      const anchors = cards.flatMap(card => {
        const element = root.querySelector<HTMLElement>(`[data-plan-card="${CSS.escape(card.id)}"]`);
        const marker = markers.find(marker => marker.id === card.id);
        if (!element || !marker) { if (element) element.style.visibility = "hidden"; return []; }
        const point = chart.convertToPixel({ timestamp: marker.timestamp, value: marker.price }, { paneId: "candle_pane" });
        if (Array.isArray(point) || point.x == null || point.y == null) { element.style.visibility = "hidden"; return []; }
        element.setAttribute("aria-label", `${marker.label}详情`);
        element.style.maxHeight = `${Math.max(1, size.height - 16)}px`;
        element.style.width = `${Math.min(320, Math.max(1, size.width - 16))}px`;
        return [{ id: card.id, x: point.x, y: point.y - 22, width: element.offsetWidth, height: element.offsetHeight }];
      });
      const reserved: ChartBox[] = [];
      const returnBar = container.parentElement?.querySelector<HTMLElement>(".trade-inspection-bar");
      if (returnBar) {
        const cardBounds = returnBar.getBoundingClientRect(), plotBounds = root.getBoundingClientRect();
        reserved.push({ x: cardBounds.x - plotBounds.x - 8, y: cardBounds.y - plotBounds.y - 8, width: cardBounds.width + 16, height: cardBounds.height + 16 });
      }
      for (const box of layoutDecisionCards(anchors, size, candles, reserved)) {
        const element = root.querySelector<HTMLElement>(`[data-plan-card="${CSS.escape(box.id)}"]`)!;
        element.style.transform = `translate(${box.x}px, ${box.y}px)`;
        element.style.visibility = "visible";
        const path = paths.get(box.id), anchor = anchors.find(anchor => anchor.id === box.id)!;
        if (path) {
          const line = decisionCardConnector(box, anchor);
          for (const [name, value] of Object.entries(line)) path.setAttribute(name, String(value));
          path.style.visibility = "visible";
        }
      }
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(place); };
    const observer = new ResizeObserver(schedule);
    observer.observe(container);
    for (const child of root.querySelectorAll(".decision-card-anchor")) observer.observe(child);
    chart.subscribeAction("onZoom", schedule); chart.subscribeAction("onScroll", schedule); chart.subscribeAction("onVisibleRangeChange", schedule); chart.subscribeAction("onCrosshairChange", schedule);
    schedule();
    return () => {
      cancelAnimationFrame(frame); observer.disconnect();
      chart.unsubscribeAction("onZoom", schedule); chart.unsubscribeAction("onScroll", schedule); chart.unsubscribeAction("onVisibleRangeChange", schedule); chart.unsubscribeAction("onCrosshairChange", schedule);
    };
  }, [cards, chart, containerRef, markers]);
  return <div ref={layer} className="decision-card-layer"><svg className="decision-card-connectors" aria-hidden="true">{cards.map(card => <line key={card.id} data-plan-connector={card.id}
    strokeDasharray={drawingStrokePattern("dotted").dashedValue.join(" ")} />)}</svg>{cards.map(card => <div key={card.id} className="decision-card-anchor" data-plan-card={card.id}>{card.content}</div>)}</div>;
}
