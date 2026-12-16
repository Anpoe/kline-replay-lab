"use client";
import { floatingBars } from "./floatingBars";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { DrawingTool } from "./chartDrawingTools";
import { isDrawingImage, prepareDrawingImage } from "../lib/drawingImage";

const chartSymbols = [
  ["★", "星标"], ["✓", "勾选"], ["✕", "叉号"], ["!", "感叹号"], ["?", "问号"],
  ["⬆", "向上"], ["⬇", "向下"], ["⚑", "旗标"], ["●", "圆点"], ["◆", "菱形"],
  ["👀", "观察"], ["💡", "想法"], ["🎯", "目标"], ["🔥", "关注"], ["⚠️", "风险"],
] as const;

export function ChartDrawingTextEditor({ tool, value, onChange, onPlace, onCancel, className = "drawing-text-editor" }: {
  tool: DrawingTool; value: string; onChange: (value: string) => void; onPlace: () => void; onCancel: () => void; className?: string;
}) {
  const hintId = useId();
  const [imageStatus, setImageStatus] = useState("");
  const [imageLoading, setImageLoading] = useState(false);
  const imageRequest = useRef(0);
  useEffect(() => () => { imageRequest.current++; }, []);
  const imageTool = tool.name === "trainingImage";
  const ready = imageTool ? isDrawingImage(value) && !imageLoading : Boolean(value.trim());
  const loadImage = async (file: File | undefined) => {
    const request = ++imageRequest.current;
    onChange("");
    if (!file) { setImageLoading(false); setImageStatus(""); return; }
    setImageLoading(true);
    try {
      const source = await prepareDrawingImage(file);
      if (request !== imageRequest.current) return;
      onChange(source); setImageStatus("图片已就绪");
    } catch (error) {
      if (request === imageRequest.current) setImageStatus(error instanceof Error && error.message.startsWith("图片") ? error.message : "无法读取图片，请选择有效的 PNG、JPG 或 WebP 文件。");
    } finally {
      if (request === imageRequest.current) setImageLoading(false);
    }
  };
  return <form className={className} aria-label={tool.label} title={tool.description} onSubmit={e => { e.preventDefault(); if (ready) onPlace(); }}
    onContextMenu={event => { event.preventDefault(); event.stopPropagation(); onCancel(); }} ref={floatingBars["drawing-text"]}>
    {imageTool ? <input autoFocus type="file" accept="image/png,image/jpeg,image/webp" aria-label="选择图片" aria-describedby={hintId}
      onChange={event => { void loadImage(event.target.files?.[0]); }} onKeyDown={event => { if (event.key === "Escape") onCancel(); }} />
      : <input autoFocus value={value} aria-label="图表文字" aria-describedby={tool.description ? hintId : undefined} placeholder={tool.label} maxLength={tool.name === "trainingSymbol" ? 16 : 500} onChange={e => onChange(e.target.value)} onKeyDown={e => { if (e.key === "Escape") onCancel(); }} />}
    {tool.description && <span id={hintId} hidden>{tool.description}</span>}
    <button type="submit" disabled={!ready}>放置</button><button type="button" aria-label="取消文字标记" onClick={onCancel}><X size={15} /></button>
    {imageTool && (imageLoading || imageStatus) && <div className="drawing-image-status" role="status">{imageLoading ? "正在读取图片…" : imageStatus}</div>}
    {tool.name === "trainingSymbol" && <div className="drawing-symbol-picker" role="group" aria-label="常用图标与表情">
      {chartSymbols.map(([symbol, label]) => <button key={symbol} type="button" aria-label={label} title={label} aria-pressed={value === symbol}
        onClick={() => onChange(symbol)}>{symbol}</button>)}
    </div>}
  </form>;
}
