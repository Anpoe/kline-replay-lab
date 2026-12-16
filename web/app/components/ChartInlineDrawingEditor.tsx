"use client";

import { Check, X } from "lucide-react";
import { useId, useRef, useState } from "react";
import { chartTextBoxLayout, chartTextBoxStyle } from "../lib/drawingTextBox";

export function ChartInlineDrawingEditor({ text, x, y, size, plain, onComplete }: {
  text: string; x: number; y: number; size: number;
  plain?: ReturnType<typeof chartTextBoxStyle> & { maxWidth: number; maxHeight: number };
  onComplete: (text: string | null) => void;
}) {
  const input = useRef<HTMLTextAreaElement>(null);
  const hintId = useId();
  const [draft, setDraft] = useState(text);
  const commit = () => onComplete(input.current?.value ?? "");
  const layout = plain && chartTextBoxLayout(draft || "输入文字", plain);
  const style = layout ? layout.style : undefined;
  return <form className={plain ? "chart-inline-drawing-editor chart-inline-drawing-editor-plain" : "chart-inline-drawing-editor"} style={{ left: x, top: y }}
    onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) commit(); }}
    onMouseDown={event => { if (event.button === 2) event.preventDefault(); }}
    onContextMenu={event => {
      event.preventDefault();
      event.stopPropagation();
      onComplete(null);
    }}
    onSubmit={event => { event.preventDefault(); commit(); }}
    onKeyDown={event => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onComplete(null); }
    }}>
    <textarea autoFocus ref={input} aria-label="图上文字" aria-describedby={hintId} enterKeyHint="done" spellCheck={false}
      placeholder="输入文字" value={draft} onChange={event => setDraft(event.target.value)} rows={plain ? 1 : 2} maxLength={500}
      wrap={layout && !layout.wrap ? "off" : "soft"}
      style={plain && style && layout ? {
        width: Math.min(plain.maxWidth, Math.max(32, layout.width + 3)), height: Math.min(plain.maxHeight, layout.height + 1),
        fontFamily: style.family, fontSize: style.size, fontWeight: style.bold ? "bold" : "normal", fontStyle: style.italic ? "italic" : "normal",
        lineHeight: `${style.lineHeight}px`, color: style.color, backgroundColor: style.backgroundColor,
        boxShadow: style.borderSize ? `inset 0 0 0 ${style.borderSize}px ${style.borderColor}` : undefined,
        padding: `${style.paddingTop}px ${style.paddingRight}px ${style.paddingBottom}px ${style.paddingLeft}px`,
      } : { fontSize: Math.max(12, Math.min(32, size)) }}
      onKeyDown={event => {
        if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
          event.preventDefault(); event.stopPropagation(); commit();
        }
      }} />
    {!plain && <div className="chart-inline-drawing-actions">
      <button type="submit" aria-label="完成文字编辑" title="完成文字编辑"><Check size={15} /></button>
      <button type="button" aria-label="取消文字编辑" title="取消文字编辑" onClick={() => onComplete(null)}><X size={15} /></button>
    </div>}
    <span id={hintId} hidden>按 Enter 完成，Shift + Enter 换行，Esc 或右键取消。</span>
  </form>;
}
