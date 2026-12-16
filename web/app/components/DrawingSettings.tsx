"use client";

import { X } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { PersistedDrawing } from "./KLineReplayChart";
import { drawingLabel } from "./chartDrawingTools";
import { drawingHasText } from "../lib/drawingCatalog";
import { annotationText } from "../lib/drawingAnnotations";
import {
  defaultFibLevels, defaultRangeStats, isDirectionPosition, isDrawingChannel, isDrawingRange, isDrawingStraightLine,
  isDrawingVolumeProfile, isFibLevelsTool, isGannSquare, channelDefaults, rangeStatChoices, readDrawingOptions, readDrawingTemplate, regressionSources,
  removeDrawingTemplate, saveDrawingTemplate, withDrawingOptions, type DrawingOptions,
} from "../lib/drawingOptions";
import { drawingColorParts, drawingColorWithOpacity } from "../lib/drawingStyles";
import { TIMEFRAME_IDS, timeframeLabel } from "../lib/timeframeCatalog";

export function DrawingSettings({ drawing, onApply, onClose, hidePrice, hideDate }: {
  drawing: PersistedDrawing;
  onApply: (changes: Partial<PersistedDrawing>) => void;
  onClose: () => void;
  hidePrice?: boolean;
  hideDate?: boolean;
}) {
  const { name } = drawing;
  const dialog = useRef<HTMLDialogElement>(null);
  const [options, setOptions] = useState(() => ({ ...readDrawingOptions(drawing.extendData) }));
  const [styles, setStyles] = useState(drawing.styles);
  const [text, setText] = useState(() => drawingHasText(name) ? annotationText(drawing.extendData) : readDrawingOptions(drawing.extendData).text ?? "");
  const [points, setPoints] = useState(drawing.points);
  const [status, setStatus] = useState("");
  useLayoutEffect(() => {
    const modal = dialog.current;
    modal?.showModal();
    return () => { modal?.close(); };
  }, []);

  const set = <K extends keyof DrawingOptions>(key: K, value: DrawingOptions[K]) => setOptions(current => ({ ...current, [key]: value }));
  const toggle = (key: keyof DrawingOptions, label: string, checked = false) =>
    <label className="drawing-setting-toggle" key={key}><input type="checkbox" checked={Boolean(options[key] ?? checked)} onChange={event => set(key, event.target.checked)} />{label}</label>;
  const number = (key: keyof DrawingOptions, label: string, fallback: number, min: number, max: number, step: number | string = "any") =>
    <label className="drawing-setting-row" key={key}><span>{label}</span><input type="number" min={min} max={max} step={step}
      value={String(options[key] ?? fallback)} onChange={event => set(key, Number.isFinite(event.target.valueAsNumber) ? event.target.valueAsNumber : undefined)} /></label>;
  const color = (key: "textBackground" | "textBorder" | "fill", label: string, initial: string) => {
    const value = options[key];
    const colorParts = drawingColorParts(value ?? initial);
    return <div className="drawing-setting-row" key={key}>
      <label className="drawing-setting-toggle"><input type="checkbox" checked={value !== undefined} onChange={event => set(key, event.target.checked ? initial : undefined)} />{label}</label>
      <input type="color" aria-label={`${label}颜色`} disabled={!value} value={colorParts.hex} onChange={event => set(key, drawingColorWithOpacity(event.target.value, colorParts.opacity))} />
      <input type="number" aria-label={`${label}不透明度`} title="不透明度 (%)" min={0} max={100} value={colorParts.opacity} disabled={!value}
        onChange={event => { if (Number.isFinite(event.target.valueAsNumber)) set(key, drawingColorWithOpacity(colorParts.hex, event.target.valueAsNumber)); }} />
    </div>;
  };
  const section = (label: string, content: ReactNode) => <fieldset className="drawing-settings-section"><legend>{label}</legend>{content}</fieldset>;
  const isText = drawingHasText(name);
  const isRect = name === "trainingRectangle";
  const isChannel = isDrawingChannel(name);
  const isLine = isDrawingStraightLine(name);
  const isFib = isFibLevelsTool(name);
  const isRange = isDrawingRange(name);
  const supportsText = isText || isRect || isChannel || isLine || isRange;
  const rangeExtends = name === "trainingPriceRange" || name === "trainingDateRange";
  const channelStyle = channelDefaults(name, name === "parallelStraightLine" || drawing.points.length > 3);
  const levels = Array.isArray(options.levels) ? options.levels : defaultFibLevels(name);
  const rangeStats = options.rangeStats ?? defaultRangeStats(name);
  const selectedTimeframes = options.timeframes ?? TIMEFRAME_IDS;
  const updateLevel = (index: number, update: Partial<(typeof levels)[number]>) =>
    set("levels", levels.map((level, i) => i === index ? { ...level, ...update } : level));
  const setTemplateStatus = (action: "save" | "apply" | "remove") => {
    try {
      if (action === "save") { saveDrawingTemplate(name, { styles, options: { ...options, text: undefined } }); setStatus("已保存为同类工具的默认样式"); }
      if (action === "remove") { removeDrawingTemplate(name); setStatus("已恢复默认模板"); }
      if (action === "apply") {
        const template = readDrawingTemplate(name);
        if (!template) { setStatus("此工具还没有模板"); return; }
        setStyles(template.styles);
        setOptions(template.options);
        setStatus("模板已载入");
      }
    } catch { setStatus("模板未能保存，请检查浏览器存储空间"); }
  };
  const commit = () => {
    let next: Record<string, unknown> = withDrawingOptions(drawing.extendData, { ...options, ...(!isText && supportsText ? { text } : {}) });
    if (isText) next = { ...next, text: text.trim() };
    onApply({ styles, extendData: next, points });
    onClose();
  };

  return <dialog ref={dialog} className="drawing-settings" aria-label="绘图设置" onCancel={event => { event.preventDefault(); onClose(); }}>
    <form onSubmit={event => { event.preventDefault(); commit(); }}>
      <header><strong>{drawingLabel(name)}设置</strong><button type="button" className="ghost-button" aria-label="关闭绘图设置" onClick={onClose}><X size={16} /></button></header>
      <div className="drawing-settings-fields">
        {supportsText && section("文字", <>
          <label className="drawing-setting-row"><span>内容</span><textarea rows={2} maxLength={500} value={text} onChange={event => setText(event.target.value)} /></label>
          <div className="drawing-setting-group">{toggle("textBold", "粗体")}{toggle("textItalic", "斜体")}</div>
          {color("textBackground", "文字背景", "#111a1de6")}{color("textBorder", "文字边框", "#729199")}
          <label className="drawing-setting-row" title="0 表示按手动换行显示"><span>自动换行宽度</span>
            <input type="number" min={0} max={800} value={options.textWrap ?? 0} onChange={event => set("textWrap", event.target.valueAsNumber || undefined)} />
          </label>
        </>)}
        {(isRect || isChannel || isLine || isFib || isRange) && section("线条与区域", <>
          <div className="drawing-setting-group">
            {rangeExtends ? toggle("extendRange", name === "trainingDateRange" ? "纵向延伸" : "横向延伸") : <>
              {(name !== "horizontalRayLine" || points.length > 1) && toggle("extendLeft", "向左延伸", (isChannel && channelStyle.extendLeft) || ["straightLine", "horizontalStraightLine", "fibonacciLine"].includes(name))}
              {(name !== "horizontalRayLine" || points.length > 1) && toggle("extendRight", "向右延伸", (isChannel && channelStyle.extendRight) || ["trainingFibExtension", "fibonacciLine", "straightLine", "horizontalStraightLine", "rayLine", "horizontalRayLine"].includes(name))}
            </>}
            {(isRect || isChannel) && toggle("middle", "显示中线", isChannel && channelStyle.middle)}
          </div>
          {!isLine && <>{toggle("showFill", "显示填充", isRect || isRange || (isChannel && channelStyle.showFill))}{color("fill", "自定义填充", "#2962ff24")}</>}
        </>)}
        {name === "trainingRegression" && section("回归趋势", <>
          <label className="drawing-setting-row"><span>价格来源</span><select value={options.regressionSource ?? "close"}
            onChange={event => set("regressionSource", event.target.value as DrawingOptions["regressionSource"])}>
            {regressionSources.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select></label>
          {number("regressionUpper", "上轨标准差", 2, 0, 50)}{number("regressionLower", "下轨标准差", 2, 0, 50)}
          <div className="drawing-setting-group">{toggle("regressionShowUpper", "显示上轨", true)}{toggle("regressionShowLower", "显示下轨", true)}{toggle("regressionShowR", "显示相关系数")}</div>
        </>)}
        {isFib && section("斐波那契", <>
          <div className="drawing-setting-group">{toggle("showTrend", "趋势线", true)}{toggle("showRatios", "比例", true)}{toggle("showPrices", "价格", true)}{toggle("reverse", "反向")}{toggle("logarithmic", "对数计算")}</div>
          <label className="drawing-setting-row"><span>标签位置</span><select value={options.labelSide ?? "left"} onChange={event => set("labelSide", event.target.value as "left" | "right")}><option value="left">左侧</option><option value="right">右侧</option></select></label>
          <div className="drawing-level-list">{levels.map((level, index) => <div className="drawing-setting-row" key={index}>
            <input type="checkbox" aria-label={`显示级别 ${index + 1}`} checked={level.enabled} onChange={event => updateLevel(index, { enabled: event.target.checked })} />
            <input type="number" aria-label={`级别 ${index + 1}`} step="any" required value={Number.isFinite(level.ratio) ? level.ratio : ""} onChange={event => updateLevel(index, { ratio: event.target.valueAsNumber })} />
            <input type="color" aria-label={`级别 ${index + 1} 颜色`} value={drawingColorParts(level.color ?? "#2962ff").hex} onChange={event => updateLevel(index, { color: event.target.value })} />
            <input aria-label={`级别 ${index + 1} 文字`} placeholder="文字" maxLength={80} value={level.text ?? ""} onChange={event => updateLevel(index, { text: event.target.value })} />
            <button type="button" className="ghost-button" aria-label={`删除级别 ${index + 1}`} onClick={() => set("levels", levels.filter((_, i) => i !== index))}><X size={14} /></button>
          </div>)}</div>
          <button type="button" className="ghost-button" disabled={levels.length >= 30} onClick={() => set("levels", [...levels, { ratio: 1, enabled: true }])}>添加级别</button>
        </>)}
        {isDrawingRange(name) && section("统计", <div className="drawing-setting-group">{rangeStatChoices.map(([key, label]) => <label className="drawing-setting-toggle" key={key}><input type="checkbox" checked={rangeStats.includes(key)} onChange={event => set("rangeStats", event.target.checked ? [...rangeStats, key] : rangeStats.filter(value => value !== key))} />{label}</label>)}</div>)}
        {name.startsWith("trainingWave") && section("波浪标记", <label className="drawing-setting-row"><span>级别标注</span>
          <select value={options.waveDegree ?? "standard"} onChange={event => set("waveDegree", event.target.value as DrawingOptions["waveDegree"])}>
            <option value="standard">标准</option><option value="parenthesized">括号</option><option value="lowercase">小写</option><option value="roman">罗马数字</option>
          </select></label>)}
        {["trainingXABCD", "trainingCypher", "trainingABCD", "trainingTrianglePattern", "trainingThreeDrives"].includes(name)
          && section("形态标记", toggle("showPatternRatios", "显示比例", true))}
        {isDrawingVolumeProfile(name) && section("成交量分布", <>
          {number("rows", "目标行数", 24, 2, 120, 1)}{number("ticksPerRow", "每行价格单位数", 0, 0, 100000, 1)}{number("valueArea", "价值区间 (%)", 70, 1, 100, 1)}
          <label className="drawing-setting-row"><span>成交量</span><select value={options.volumeMode ?? "total"} onChange={event => set("volumeMode", event.target.value as DrawingOptions["volumeMode"])}><option value="total">总量</option><option value="split">上涨／下跌</option><option value="delta">差值</option></select></label>
          {name === "trainingVolumeProfile" && toggle("extendRight", "继续统计后续 K 线")}
        </>)}
        {isGannSquare(name) && section("江恩", <>
          {number("priceBarRatio", "每根 K 线的价格变化", 0, 0, 100000000)}<div className="drawing-setting-group">{toggle("gannLevels", "网格", true)}{toggle("gannFans", "扇线", name !== "trainingGannBox")}{toggle("gannArcs", "弧线", false)}{toggle("reverse", "反向")}</div>
        </>)}
        {isDirectionPosition(name) && section("仓位计算", <>
          {number("accountSize", "账户余额", 10000, 1, 10000000000)}
          {number("riskPercent", "风险 (%)", 1, 0.01, 100)}
          {number("leverage", "杠杆", 1, 1, 10000)}
          {number("lotStep", "数量步进", 1, 0.00000001, 100000)}
          {number("unitSize", "每单位合约量", 1, 0.00000001, 100000000)}
          {toggle("alwaysShowStats", "始终显示统计")}
          <button type="button" className="ghost-button" onClick={() => setOptions(current => ({ ...current, accountSize: current.accountSize ?? 10000, riskPercent: current.riskPercent ?? 1, leverage: current.leverage ?? 1 }))}>启用风险计算</button>
        </>)}
        {(!hideDate || !hidePrice) && points.length > 0 && section("坐标", points.map((point, index) => <div className="drawing-setting-row" key={index}>
          <span>点 {index + 1}</span>
          {!hideDate && <input type="number" aria-label={`点 ${index + 1} K 线序号`} title="K 线序号" step="any" value={point.dataIndex ?? ""} onChange={event => {
            const dataIndex = event.target.valueAsNumber;
            if (Number.isFinite(dataIndex)) setPoints(current => current.map((candidate, i) => i === index ? { ...candidate, dataIndex, timestamp: dataIndex === drawing.points[index].dataIndex ? drawing.points[index].timestamp : undefined } : candidate));
          }} />}
          {!hidePrice && point.value != null && <input type="number" aria-label={`点 ${index + 1} 价格`} title="价格" step="any" value={point.value} onChange={event => {
            const value = event.target.valueAsNumber;
            if (Number.isFinite(value)) setPoints(current => current.map((candidate, i) => i === index ? { ...candidate, value } : candidate));
          }} />}
        </div>))}
        {section("显示周期", <div className="drawing-setting-group">{TIMEFRAME_IDS.map(id => <label className="drawing-setting-toggle" key={id}><input type="checkbox"
          checked={selectedTimeframes.includes(id)} onChange={event => set("timeframes", event.target.checked ? [...selectedTimeframes, id] : selectedTimeframes.filter(value => value !== id))} />{timeframeLabel(id)}</label>)}</div>)}
      </div>
      <footer>
        <div className="drawing-settings-templates"><button type="button" className="ghost-button" onClick={() => setTemplateStatus("save")}>存为默认</button>
          <button type="button" className="ghost-button" onClick={() => setTemplateStatus("apply")}>载入模板</button>
          <button type="button" className="ghost-button" onClick={() => setTemplateStatus("remove")}>清除模板</button></div>
        <div className="drawing-settings-actions"><button type="button" className="ghost-button" onClick={onClose}>取消</button><button type="submit" className="primary-button">应用</button></div>
        {status && <div role="status">{status}</div>}
      </footer>
    </form>
  </dialog>;
}
