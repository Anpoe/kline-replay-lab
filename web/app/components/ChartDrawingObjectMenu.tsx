"use client";

import { ArrowDownToLine, ArrowUpToLine, Copy, EyeOff, Lock, Settings2, Trash2, Unlock } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

export type DrawingObjectAction = "settings" | "duplicate" | "front" | "back" | "lock" | "hide" | "delete";

export function ChartDrawingObjectMenu({ x, y, locked, onAction, onClose }: {
  x: number; y: number; locked: boolean; onAction: (action: DrawingObjectAction) => void; onClose: () => void;
}) {
  const menu = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const panel = menu.current;
    if (!panel) return;
    if (!panel.matches(":popover-open")) panel.showPopover();
    const bounds = panel.getBoundingClientRect();
    panel.style.left = `${Math.max(8, Math.min(x, window.innerWidth - bounds.width - 8))}px`;
    panel.style.top = `${Math.max(8, Math.min(y, window.innerHeight - bounds.height - 8))}px`;
    panel.querySelector("button")?.focus({ preventScroll: true });
  }, [x, y]);
  const items = [
    ["settings", "绘图设置", Settings2], ["duplicate", "复制绘图", Copy],
    ["front", "移到顶层", ArrowUpToLine], ["back", "移到底层", ArrowDownToLine],
    ["lock", locked ? "解锁绘图" : "锁定绘图", locked ? Unlock : Lock], ["hide", "隐藏绘图", EyeOff], ["delete", "删除绘图", Trash2],
  ] as const;

  return <div ref={menu} className="chart-drawing-object-menu" aria-label="绘图对象菜单" role="menu" popover="auto"
    onToggle={event => { if (event.newState === "closed") onClose(); }}
    onContextMenu={event => event.preventDefault()}
    onKeyDown={event => {
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
      event.preventDefault(); event.stopPropagation();
      const buttons = Array.from(event.currentTarget.querySelectorAll("button"));
      const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "Home" ? 0 : event.key === "End" ? buttons.length - 1
        : (current + (event.key === "ArrowDown" ? 1 : buttons.length - 1)) % buttons.length;
      buttons[next]?.focus();
    }}>
    {items.map(([action, label, Icon]) => <button type="button" role="menuitem" key={action} className={action === "delete" ? "danger" : undefined}
      onClick={() => onAction(action)}><Icon size={16} /><span>{label}</span></button>)}
  </div>;
}
