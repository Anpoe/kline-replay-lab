"use client";

import { ListFilter } from "lucide-react";
import { useId, useState, type CSSProperties } from "react";
import { chartMarkerGroups, type ChartMarkerCategory } from "../lib/chartMarkerVisibility.mjs";

const reviewUnavailable = ["pending", "positions", "guides"];

export function ChartMarkerFilter({ hidden, onChange, scope = "training" }: {
  hidden: readonly ChartMarkerCategory[];
  onChange: (hidden: readonly ChartMarkerCategory[]) => void;
  scope?: "training" | "review" | "mt4";
}) {
  const id = useId();
  const [position, setPosition] = useState<CSSProperties>();
  const groups = chartMarkerGroups.map(group => ({
    ...group,
    items: group.items.filter(({ id }) =>
      !(scope === "mt4" && id === "corporateActions") && !(scope === "review" && reviewUnavailable.includes(id))),
  })).filter(group => group.items.length > 0);
  const categories = groups.flatMap(group => group.items.map(item => item.id));
  const hiddenCount = categories.filter(category => hidden.includes(category)).length;
  const description = `筛选图表标记，已显示 ${categories.length - hiddenCount} / ${categories.length} 类`;
  const setAll = (visible: boolean) => {
    const unavailable = hidden.filter(category => !categories.includes(category));
    onChange(visible ? unavailable : [...unavailable, ...categories]);
  };

  return <>
    <button type="button" className="chart-marker-toggle" data-visibility={hiddenCount === 0 ? "all" : hiddenCount === categories.length ? "none" : "partial"}
      title={description} aria-describedby={`${id}-status`} popoverTarget={id} onClick={event => {
        const bounds = event.currentTarget.getBoundingClientRect();
        const gap = 8;
        const width = Math.min(336, window.innerWidth - gap * 2);
        const below = window.innerHeight - bounds.bottom - gap * 2;
        const above = bounds.top - gap * 2;
        setPosition({
          left: Math.max(gap, Math.min(bounds.left, window.innerWidth - width - gap)),
          ...(below >= Math.min(above, 420)
            ? { top: bounds.bottom + gap, maxHeight: below }
            : { bottom: window.innerHeight - bounds.top + gap, maxHeight: above }),
        });
      }}><ListFilter size={14} aria-hidden="true" />图表标记</button>
    <span className="live-sr-only" id={`${id}-status`} role="status">{description}</span>
    <section id={id} popover="auto" className="chart-marker-popover" aria-label="图表标记筛选" style={position}>
      <div className="chart-marker-actions">
        <button type="button" onClick={() => setAll(true)} disabled={hiddenCount === 0}>全部显示</button>
        <button type="button" onClick={() => setAll(false)} disabled={hiddenCount === categories.length}>全部隐藏</button>
      </div>
      {groups.map(group => <div className="chart-marker-group" key={group.id} role="group" aria-label={group.label}>
        <span aria-hidden="true">{group.label}</span>
        <div className="chart-marker-options">
          {group.items.map(item => {
            const visible = !hidden.includes(item.id);
            return <button key={item.id} type="button" aria-pressed={visible} title={item.hint}
              onClick={() => onChange(visible ? [...hidden, item.id] : hidden.filter(category => category !== item.id))}>{item.label}</button>;
          })}
        </div>
      </div>)}
    </section>
  </>;
}
