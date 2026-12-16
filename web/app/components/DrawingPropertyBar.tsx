"use client";
import { propertiesBarRef } from "./floatingBars";
import { drawingTradeKeys } from "../lib/drawingTradeLinks";
import { Link2, Eye, EyeOff, Lock, Settings2, Trash2, Unlock, X } from "lucide-react";
import { useId, useRef, useState, type CSSProperties } from "react";
import type { PersistedDrawing } from "./KLineReplayChart";
import { drawingLabel } from "./chartDrawingTools";
import { drawingHasText, isArrowAnnotation } from "../lib/drawingCatalog";
import { drawingColorParts, drawingColorWithOpacity, drawingFill, drawingLinePattern, drawingStrokePattern, drawingVisualStyles, type DrawingLinePattern } from "../lib/drawingStyles";
import { DrawingSettings } from "./DrawingSettings";

const baseColors = [
  ["白", "#ffffff"], ["灰", "#8e9aa0"], ["黑", "#171d20"],
  ["红", "#ed5265"], ["橙", "#f29736"], ["黄", "#efcd3d"],
  ["绿", "#57bb64"], ["青", "#24b9a0"], ["天蓝", "#35bce9"],
  ["蓝", "#2962ff"], ["紫", "#8f6ee8"], ["粉", "#ea61b2"],
] as const;
const tones = [["浅", 0.58], ["", 0], ["深", -0.36]] as const;
const presets = tones.flatMap(([tone, amount]) => baseColors.map(([label, hex]) => {
  const channels = [1, 3, 5].map(index => {
    const channel = Number.parseInt(hex.slice(index, index + 2), 16);
    const target = amount < 0 ? 0 : 255;
    return Math.round(channel + (target - channel) * Math.abs(amount)).toString(16).padStart(2, "0");
  });
  return { label: tone + label, color: "#" + channels.join("") };
}));

type DrawingStyles = { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] }; text?: { color?: string; size?: number }; rect?: { borderColor?: string; borderSize?: number; borderStyle?: string; borderDashedValue?: number[] } };

export function DrawingPropertyBar({ drawing, defaultColor, defaultWidth, onUpdate, onVisual, onLinkTrades, onDelete, onClose }: {
  drawing: PersistedDrawing;
  defaultColor: string;
  defaultWidth: number;
  onUpdate: (changes: Partial<PersistedDrawing>) => void;
  onVisual: (styles: PersistedDrawing["styles"], color: string, width: number) => void;
  onLinkTrades?: () => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const sizeHintId = useId();
  const paletteId = useId();
  const colorButton = useRef<HTMLButtonElement>(null);
  const palette = useRef<HTMLDivElement>(null);
  const [sizeDraft, setSizeDraft] = useState<string | null>(null);
  const [opacityDraft, setOpacityDraft] = useState<string | null>(null);
  const [palettePosition, setPalettePosition] = useState({ left: 0, top: 0 });
  const [settingsOpen, setSettingsOpen] = useState(false);
  const isRectangle = drawing.name === "trainingRectangle";
  const isText = drawingHasText(drawing.name);
  const styles = (drawing.styles ?? {}) as DrawingStyles;
  const data = (drawing.extendData ?? {}) as { text?: string };
  const showTextControls = isText && (!isArrowAnnotation(drawing.name) || Boolean(data.text));
  const color = (isText ? styles.text?.color : styles.line?.color) ?? styles.rect?.borderColor ?? styles.line?.color ?? defaultColor;
  const width = (isRectangle ? styles.rect?.borderSize : undefined) ?? styles.line?.size ?? defaultWidth;
  const pattern = isRectangle
    ? drawingLinePattern(styles.rect?.borderStyle ?? styles.line?.style, styles.rect?.borderDashedValue ?? styles.line?.dashedValue)
    : drawingLinePattern(styles.line?.style, styles.line?.dashedValue);
  const textSize = styles.text?.size ?? 18;
  const { hex, opacity } = drawingColorParts(color, defaultColor);
  const previewOpacity = opacityDraft === null || opacityDraft === "" ? opacity : Math.max(0, Math.min(100, Number(opacityDraft)));
  const applyVisual = (newColor: string, newWidth: number, nextPattern = pattern) => {
    const nextStyles = drawingVisualStyles(styles, newColor, newWidth, nextPattern);
    onUpdate({ styles: nextStyles });
    onVisual(nextStyles, newColor, newWidth);
  };
  const pickColor = (value: string) => {
    const next = drawingColorWithOpacity(value, previewOpacity);
    if (next !== color) applyVisual(next, width);
    setOpacityDraft(null);
  };
  const commitOpacity = () => {
    if (opacityDraft !== null && opacityDraft !== "") pickColor(hex);
    else setOpacityDraft(null);
  };
  const commitSize = (value: number) => {
    if (!Number.isFinite(value) || value < 10 || value > 96) return;
    const size = Math.round(value * 10) / 10;
    if (size === textSize) return;
    onUpdate({ styles: { ...styles, text: { ...styles.text, size } }, extendData: { ...data, textBaseSize: size } });
  };
  const positionPalette = () => {
    const bounds = colorButton.current?.getBoundingClientRect();
    if (!bounds || !palette.current) return;
    const panel = palette.current.getBoundingClientRect();
    const left = Math.max(8, Math.min(bounds.left, window.innerWidth - panel.width - 8));
    const top = Math.max(8, Math.min(bounds.bottom + 6, window.innerHeight - panel.height - 8));
    setPalettePosition({ left, top });
  };

  return <><div className={`drawing-property-bar ${showTextControls ? "text-box-properties" : ""}`} aria-label="绘图属性" ref={propertiesBarRef}>
    <span className="drawing-selected-name" title={drawingLabel(drawing.name)}>{drawingLabel(drawing.name)}</span>
    {showTextControls && <input className="drawing-text-content" value={data.text ?? ""} maxLength={drawing.name === "trainingSymbol" ? 16 : 500} aria-label="文字内容" title="文字内容" onChange={event => onUpdate({ extendData: { ...data, text: event.target.value } })} />}
    <button ref={colorButton} type="button" className="drawing-color-trigger" popoverTarget={paletteId} aria-label="绘图颜色" title="绘图颜色与不透明度">
      <span><i style={{ backgroundColor: color }} /></span>
    </button>
    <div ref={palette} id={paletteId} popover="auto" className="drawing-color-palette" style={palettePosition} aria-label="绘图调色板" onToggle={event => {
      if (event.newState === "open") positionPalette();
      else setOpacityDraft(null);
    }}>
      <div className="drawing-color-presets">{presets.map(preset => <button key={preset.label} type="button"
        aria-label={`绘图颜色：${preset.label}`} title={preset.label} aria-pressed={preset.color === hex}
        style={{ backgroundColor: preset.color }} onClick={() => { pickColor(preset.color); palette.current?.hidePopover(); }} />)}</div>
      <label className="drawing-custom-color">自定义颜色<input type="color" value={hex} aria-label="自定义绘图颜色" onChange={event => pickColor(event.target.value)} /></label>
      <div className="drawing-opacity-control" title="调整图形的不透明度">
        <label htmlFor={`${paletteId}-alpha`}>不透明度</label>
        <input id={`${paletteId}-alpha`} type="range" min={0} max={100} value={previewOpacity}
          style={{ "--drawing-opacity-color": hex, "--drawing-opacity-thumb": drawingFill(hex, Math.round(previewOpacity * 255 / 100)) } as CSSProperties}
          aria-valuetext={`${previewOpacity}%`} onChange={event => setOpacityDraft(event.target.value)}
          onPointerUp={commitOpacity} onKeyUp={commitOpacity} onBlur={commitOpacity} />
        <input type="number" min={0} max={100} step={1} value={opacityDraft ?? opacity}
          aria-label="不透明度百分比" onChange={event => setOpacityDraft(event.target.value)} onBlur={commitOpacity}
          onKeyDown={event => { if (event.key === "Enter") commitOpacity(); }} />
        <span aria-hidden="true">%</span>
      </div>
    </div>
    {!isText && <select value={width} aria-label={isRectangle ? "矩形边框" : "线条粗细"} title={isRectangle ? "矩形边框" : "线条粗细"} onChange={event => applyVisual(color, Number(event.target.value))}>
      {isRectangle && <option value={0}>无边框</option>}{[1, 2, 3, 4, 5].map(size => <option key={size} value={size}>{size}px</option>)}
    </select>}
    {!isText && <span className="drawing-line-style">
      <svg aria-hidden="true" width="22" height="12" viewBox="0 0 22 12"><path d="M1 6h20" fill="none" stroke="currentColor"
        strokeWidth="1.5" strokeDasharray={drawingStrokePattern(pattern).dashedValue.join(" ")} /></svg>
      <select value={pattern} aria-label="线型" title="线型" onChange={event => applyVisual(color, width, event.target.value as DrawingLinePattern)}>
        <option value="solid">实线</option><option value="dashed">短虚线</option><option value="dotted">点虚线</option>
      </select>
    </span>}
    {showTextControls && <div className="drawing-text-size-control" title="文字大小：10–96px；可拖动调节或输入数值，精确到 0.1px">
      <input type="range" min={10} max={96} step={0.1} value={textSize} aria-label="连续调节文字大小" aria-describedby={sizeHintId} aria-valuetext={`${Number(textSize.toFixed(1))}px`} onChange={event => commitSize(event.target.valueAsNumber)} />
      <input type="number" min={10} max={96} step={0.1} value={sizeDraft ?? Number(textSize.toFixed(1))} aria-label="文字大小" aria-describedby={sizeHintId} onChange={event => { setSizeDraft(event.target.value); commitSize(event.target.valueAsNumber); }} onBlur={event => { if (event.target.value !== "") commitSize(Math.max(10, Math.min(96, event.target.valueAsNumber))); setSizeDraft(null); }} />
      <span id={sizeHintId} className="live-sr-only">10–96px，可输入数值或用方向键按 0.1px 微调</span>
      <span aria-hidden="true">px</span>
    </div>}
    {onLinkTrades && <button type="button" title={`关联交易（${drawingTradeKeys(drawing).length} 笔）`} aria-label="关联交易" className={drawingTradeKeys(drawing).length ? "linked-drawing" : undefined} onClick={onLinkTrades}><Link2 size={16} /></button>}
    <button type="button" title="绘图设置" aria-label="绘图设置" onClick={() => setSettingsOpen(true)}><Settings2 size={16} /></button>
    <button type="button" title={drawing.lock ? "解锁绘图" : "锁定绘图"} aria-label={drawing.lock ? "解锁绘图" : "锁定绘图"} onClick={() => onUpdate({ lock: !drawing.lock })}>{drawing.lock ? <Unlock size={16} /> : <Lock size={16} />}</button>
    <button type="button" title={drawing.visible ? "隐藏绘图" : "显示绘图"} aria-label={drawing.visible ? "隐藏绘图" : "显示绘图"} onClick={() => onUpdate({ visible: !drawing.visible })}>{drawing.visible ? <Eye size={16} /> : <EyeOff size={16} />}</button>
    <button type="button" className="danger" title="删除绘图" aria-label="删除当前绘图" onClick={onDelete}><Trash2 size={16} /></button>
    <button type="button" title="关闭属性栏" aria-label="关闭绘图属性" onClick={onClose}><X size={15} /></button>
  </div>{settingsOpen && <DrawingSettings drawing={drawing} hidePrice hideDate onApply={onUpdate} onClose={() => setSettingsOpen(false)} />}</>;
}
