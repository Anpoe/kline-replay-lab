"use client";
import { ChevronRight, Eraser, List, Magnet, MousePointer2, Redo2, Repeat2, Star, Trash2, Undo2 } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type CSSProperties } from "react";
import { allDrawingTools, drawingToolGroups, type DrawingTool } from "./chartDrawingTools";

const favoriteDrawingToolsKey = "kline.favorite-drawing-tools";
const emptyFavorites = "[]";
let inMemoryFavorites = emptyFavorites;

function favoriteSnapshot() {
  try { return window.localStorage.getItem(favoriteDrawingToolsKey) ?? inMemoryFavorites; }
  catch { return inMemoryFavorites; }
}

function subscribeToFavoriteTools(callback: () => void) {
  window.addEventListener(favoriteDrawingToolsKey, callback);
  window.addEventListener("storage", callback);
  return () => {
    window.removeEventListener(favoriteDrawingToolsKey, callback);
    window.removeEventListener("storage", callback);
  };
}
export function ChartDrawingRail({ className = "drawing-rail", description, observing, cursorActive, onCursor, activeTool, groupTools, openGroup, onOpenGroup,
  onSelectTool, onGroupTool, magnetMode, onMagnetMode, keepDrawing, onKeepDrawing, canUndo, canRedo, onUndo, onRedo, objectsOpen, onObjects, onClear, disabled }: {
  className?: string; description?: string; observing?: boolean; cursorActive: boolean; onCursor: () => void; activeTool?: string; groupTools: Record<string, string>;
  openGroup: string; onOpenGroup: (value: string) => void; onSelectTool: (tool: DrawingTool) => void; onGroupTool: (group: string, tool: string) => void;
  magnetMode: "normal" | "weak_magnet" | "strong_magnet"; onMagnetMode: (value: "normal" | "weak_magnet" | "strong_magnet") => void;
  keepDrawing: boolean; onKeepDrawing: (value: boolean) => void;
  canUndo: boolean; canRedo: boolean; onUndo: () => void; onRedo: () => void; objectsOpen: boolean; onObjects: () => void; onClear: () => void; disabled?: boolean;
}) {
  const rawFavorites = useSyncExternalStore(subscribeToFavoriteTools, favoriteSnapshot, () => emptyFavorites);
  const favorites = useMemo<string[]>(() => {
    try {
      const saved: unknown = JSON.parse(rawFavorites);
      return Array.isArray(saved) ? saved.filter((name): name is string => typeof name === "string") : [];
    } catch { return []; }
  }, [rawFavorites]);
  const favoriteGroup = useMemo(() => ({
    id: "favorites", label: "收藏工具",
    tools: favorites.flatMap(name => allDrawingTools.filter(tool => tool.name === name)),
  }), [favorites]);
  const expanded = openGroup === favoriteGroup.id ? favoriteGroup : drawingToolGroups.find(group => group.id === openGroup);
  const flyoutId = useId();
  const flyout = useRef<HTMLDivElement>(null);
  const rail = useRef<HTMLDivElement>(null);
  const toggleFavorite = (name: string) => {
    const next = favorites.includes(name) ? favorites.filter(item => item !== name) : [...favorites, name];
    inMemoryFavorites = JSON.stringify(next);
    try { window.localStorage.setItem(favoriteDrawingToolsKey, inMemoryFavorites); } catch { /* Keep current window's favorites. */ }
    window.dispatchEvent(new Event(favoriteDrawingToolsKey));
  };
  useLayoutEffect(() => {
    const menu = flyout.current;
    const trigger = rail.current?.querySelector<HTMLButtonElement>('[aria-expanded="true"]');
    if (!expanded || !menu || !trigger) return;
    if (!menu.matches(":popover-open")) menu.showPopover();
    const position = () => {
      const button = trigger.getBoundingClientRect();
      const box = menu.getBoundingClientRect();
      menu.style.left = `${Math.max(8, Math.min(button.right + 8, window.innerWidth - box.width - 8))}px`;
      menu.style.top = `${Math.max(8, Math.min(button.top, window.innerHeight - box.height - 8))}px`;
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [expanded]);
  return <><div ref={rail} className={`${className}${observing ? " observation-only" : ""}`} aria-label="画图工具" aria-description={description} title={description} data-shared-drawing-tools>
    <button type="button" className={cursorActive ? "active" : ""} aria-pressed={cursorActive} aria-label="光标" title="光标" onClick={onCursor}><MousePointer2 size={18} /></button>
    {favoriteGroup.tools.length > 0 && <button type="button" aria-expanded={openGroup === "favorites"} title="收藏工具" aria-label="收藏工具" disabled={disabled}
      onClick={() => onOpenGroup(openGroup === "favorites" ? "" : "favorites")}><Star size={17} /></button>}
    {drawingToolGroups.map(group => {
      const tool = group.tools.find(t => t.name === groupTools[group.id]) ?? group.tools[0], Icon = tool.icon;
      const hintId = `${flyoutId}-rail-${tool.name}`;
      const button = <button type="button" disabled={disabled} className={activeTool === tool.name ? "active" : ""} aria-pressed={activeTool === tool.name} title={tool.description ? `${tool.label}：${tool.description}` : tool.label} aria-label={tool.label} aria-describedby={tool.description ? hintId : undefined} onClick={() => onSelectTool(tool)}><Icon size={18} />{tool.description && <span id={hintId} hidden>{tool.description}</span>}</button>;
      return group.tools.length === 1 ? <span className="drawing-tool-single" key={group.id}>{button}</span>
        : <div className="drawing-tool-group" key={group.id}>{button}<button type="button" className="drawing-group-trigger" disabled={disabled} aria-expanded={openGroup === group.id} aria-controls={openGroup === group.id ? flyoutId : undefined} aria-label={`展开${group.label}`} title={`展开${group.label}`} onClick={() => onOpenGroup(openGroup === group.id ? "" : group.id)}><ChevronRight size={9} /></button></div>;
    })}
    <span className="tool-divider" />
    <button type="button" aria-label="切换磁吸 OHLC" title={magnetMode === "normal" ? "磁吸 OHLC：关闭；开启后对齐附近 K 线开高低收" : magnetMode === "weak_magnet" ? "磁吸 OHLC：弱吸附" : "磁吸 OHLC：强吸附"} className={magnetMode !== "normal" ? "active" : ""} onClick={() => onMagnetMode(magnetMode === "normal" ? "weak_magnet" : magnetMode === "weak_magnet" ? "strong_magnet" : "normal")}><Magnet size={18} /><small>{magnetMode === "weak_magnet" ? "弱" : magnetMode === "strong_magnet" ? "强" : ""}</small></button>
    <button type="button" aria-label="连续绘图" aria-pressed={keepDrawing} title="连续绘图：完成一笔后继续使用当前工具" className={keepDrawing ? "active" : ""} onClick={() => onKeepDrawing(!keepDrawing)}><Repeat2 size={17} /></button>
    <button type="button" aria-label="橡皮擦" aria-pressed={activeTool === "eraser"} title="点击擦除绘图，按住 Ctrl 或 ⌘ 局部擦除笔迹"
      className={activeTool === "eraser" ? "active" : ""} disabled={disabled} onClick={() => activeTool === "eraser" ? onCursor() : onSelectTool({ name: "eraser", label: "橡皮擦", icon: Eraser })}><Eraser size={17} /></button>
    <button type="button" aria-label="撤销绘图" title="撤销上一笔绘图" disabled={!canUndo} onClick={onUndo}><Undo2 size={18} /></button>
    <button type="button" aria-label="重做绘图" title="重做已撤销的绘图" disabled={!canRedo} onClick={onRedo}><Redo2 size={18} /></button>
    <button type="button" aria-label="绘图对象列表" title="对象树" className={objectsOpen ? "active" : ""} onClick={onObjects}><List size={18} /></button>
    <button type="button" aria-label="清除绘图" title="清除绘图" onClick={onClear}><Trash2 size={18} /></button>
  </div>{expanded && <div ref={flyout} id={flyoutId} className="drawing-tool-flyout" role="group" aria-label={expanded.label} popover="auto"
    style={{ "--drawing-tool-count": Math.max(1, expanded.tools.length) } as CSSProperties}
    onToggle={event => { if (event.newState === "closed") onOpenGroup(""); }}><strong>{expanded.label}</strong>{expanded.tools.map(tool => {
    const Icon = tool.icon;
    const hintId = `${flyoutId}-${tool.name}`;
    const favorite = favorites.includes(tool.name);
    return <div className="drawing-tool-row" key={tool.name}>
      <button type="button" className="drawing-tool-pick" title={tool.description} aria-label={tool.label} aria-describedby={tool.description ? hintId : undefined} onClick={() => {
        if (expanded.id !== "favorites") onGroupTool(expanded.id, tool.name);
        onSelectTool(tool);
      }}><Icon size={17} /><span>{tool.label}</span>{tool.description && <span id={hintId} hidden>{tool.description}</span>}</button>
      <button type="button" className="drawing-favorite-toggle" aria-label={`收藏${tool.label}`} title={favorite ? "取消收藏" : "收藏工具"} aria-pressed={favorite} onClick={() => toggleFavorite(tool.name)}><Star size={14} fill={favorite ? "currentColor" : "none"} /></button>
    </div>;
  })}</div>}</>;
}
