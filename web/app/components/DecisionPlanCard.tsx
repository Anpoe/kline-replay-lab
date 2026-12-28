"use client";
import { useSyncExternalStore, type ReactNode, type Ref } from "react";
import { PanelRightClose, PanelRightOpen, ListChecks, Pencil, Save, Sparkles, Trash2, TrendingUp, X } from "lucide-react";
import { decisionPlanStatus } from "../lib/decisionWorkflow";
import { planQuestions, decisionPlanScore, type DecisionPlanValue } from "../lib/decisionPlan";

export type ReasonTagEditorControls = {
  mode: "" | "edit" | "delete"; onMode: (mode: "" | "edit" | "delete") => void;
  editingTag: string; editingValue: string; onStartEdit: (tag: string) => void; onEditValue: (value: string) => void; onSaveEdit: () => void; onCancelEdit: () => void;
  customValue: string; onCustomValue: (value: string) => void; onAdd: () => void; onDelete: (tag: string) => void;
};
export type ReasonTagsState = "loading" | "error" | "ready";
const templateKey = "decision-plan-template";
function readTemplate() {
  try { return localStorage.getItem(templateKey) === "nine" ? "nine" : "classic"; }
  catch { return "classic"; }
}
function subscribeTemplate(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(templateKey, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(templateKey, refresh);
  };
}

export function DecisionPlanCard({ value: draft, editing, onChange: patch, reasonTags, reasonEditor, title = "事前决策卡", hint, notice,
  collapsed, onCollapsedChange, context, status, history, footer, className = "decision-panel", id, panelRef, reasonTagsState = "ready", onRetryReasonTags,
  hidePrice = false, selectedPrice, onPickPrice, onDrawPosition, hasPosition, drawingDisabled, submitLabel, submitDisabled, onSubmit, onDelete }: {
  editing?: boolean; value: DecisionPlanValue; onChange: (changes: Partial<DecisionPlanValue>) => void; reasonTags: readonly string[]; reasonEditor: ReasonTagEditorControls;
  reasonTagsState?: ReasonTagsState; onRetryReasonTags?: () => void;
  collapsed?: boolean; onCollapsedChange?: (collapsed: boolean) => void;
  title?: string; hint?: string; notice?: string; context?: ReactNode; status?: ReactNode; history?: ReactNode; footer?: ReactNode;
  className?: string; id?: string; panelRef?: Ref<HTMLElement>; hidePrice?: boolean;
  selectedPrice?: string | null; onPickPrice: (kind: "stop-loss" | "take-profit") => void; onDrawPosition: () => void;
  hasPosition?: boolean; drawingDisabled?: boolean; submitLabel: string; submitDisabled?: boolean; onSubmit: () => void; onDelete?: () => void;
}) {
  const preferred = useSyncExternalStore(subscribeTemplate, readTemplate, () => "classic" as const);
  const template = draft.template ?? (editing ? "classic" : preferred);
  const value = { ...draft, template };
  const nine = template === "nine";
  const onChange = (changes: Partial<DecisionPlanValue>) => patch({ template, ...changes });
  if (collapsed) return <button type="button" id={id} className="decision-expand" aria-expanded={false}
    aria-label="展开事前决策卡" title="展开事前决策卡" onClick={() => onCollapsedChange?.(false)}>
    <PanelRightOpen size={16} /><span>事前决策</span>
  </button>;
  const editor = reasonEditor;
  const tagsUnavailable = reasonTagsState !== "ready";
  const mode = (next: "edit" | "delete") => { editor.onMode(editor.mode === next ? "" : next); editor.onCancelEdit(); };
  return <aside className={`${className} shared-decision-card`} id={id} ref={panelRef} aria-label="事前决策卡" data-shared-decision-card>
    <header className="panel-title"><div><h2 title={hint}>{title}</h2><strong title={nine ? "按已回答的问题数计算完成度" : "市场、位置、止损和目标各15分，前两个独立理由各20分；衡量填写完整度"} aria-label={`决策完成度 ${decisionPlanScore(value)}%`}>{decisionPlanScore(value)}%</strong>
      {onCollapsedChange && <button type="button" className="decision-collapse" aria-expanded={true}
        aria-label="收起事前决策卡" title="收起事前决策卡" onClick={() => onCollapsedChange(true)}><PanelRightClose size={16} /></button>}
    </div>{notice && <p>{notice}</p>}</header>
    {context}
    <label>决策模板<select aria-label="决策模板" value={template} onChange={e => {
      const next = e.target.value === "nine" ? "nine" : "classic";
      patch({ template: next });
      try {
        localStorage.setItem(templateKey, next);
        window.dispatchEvent(new Event(templateKey));
      } catch { /* Current draft remains usable without browser storage. */ }
    }}><option value="classic">经典模板</option><option value="nine">交易九问</option></select></label>
    {nine ? <div className="decision-form-fields">{planQuestions.map(({ label, choices, hint }, i) => {
      const answer = value.answers?.[i] ?? "";
      const change = (text: string) => onChange({ answers: planQuestions.map((_, j) => j === i ? text : value.answers?.[j] ?? "") });
      return <label key={label}>{i + 1}. {label}
        {choices ? <select aria-label={label} value={answer} onChange={e => change(e.target.value)}>
          <option value="">请选择</option>{choices.map(choice => <option key={choice}>{choice}</option>)}
        </select> : <input aria-label={label} maxLength={400} placeholder={hint} value={answer} onChange={e => change(e.target.value)} />}
      </label>;
    })}</div> : <>
    <div className="decision-form-fields"><label>市场状态<select aria-label="市场状态" value={value.marketState} onChange={e => onChange({ marketState: e.target.value })}>
      <option value="">请选择市场状态</option>{["趋势", "宽通道", "震荡区间", "突破模式", "反转尝试"].map(v => <option key={v}>{v}</option>)}</select></label>
      <label>当前位置<select aria-label="当前位置" value={value.location} onChange={e => onChange({ location: e.target.value })}><option value="">请选择当前位置</option>{["回调位置", "区间上沿", "区间中部", "区间下沿", "关键突破位"].map(v => <option key={v}>{v}</option>)}</select></label></div>
    <fieldset aria-busy={reasonTagsState === "loading"}><legend><span title="选择至少两个独立理由可获得完整理由评分" aria-label="交易理由，至少两个独立理由可获得完整理由评分">交易理由</span><span className="reason-tag-management" aria-label="交易理由标签管理">
      <button type="button" disabled={tagsUnavailable} aria-label="编辑交易理由标签" title="编辑标签：再点击一个标签" aria-pressed={editor.mode === "edit"} className={editor.mode === "edit" ? "active" : ""} onClick={() => mode("edit")}><Pencil size={12} /></button>
      <button type="button" disabled={tagsUnavailable} aria-label="删除交易理由标签" title="删除标签：再点击标签旁的删除按钮" aria-pressed={editor.mode === "delete"} className={editor.mode === "delete" ? "active danger" : ""} onClick={() => mode("delete")}><Trash2 size={12} /></button></span></legend>
      <div className="reason-chips">{reasonTagsState === "loading" ? <span className="chart-view-status" role="status">正在读取标签…</span>
        : reasonTagsState === "error" ? <><span className="down" role="alert">标签未能读取</span>{onRetryReasonTags && <button type="button" onClick={onRetryReasonTags}>重试读取</button>}</>
        : reasonTags.map(reason => editor.editingTag === reason
        ? <form className="reason-tag-editor" key={reason} onSubmit={e => { e.preventDefault(); editor.onSaveEdit(); }}><input aria-label={`编辑交易理由标签 ${reason}`} maxLength={20} autoFocus value={editor.editingValue} onChange={e => editor.onEditValue(e.target.value)} />
          <button type="submit" aria-label="保存交易理由标签" title="保存"><Save size={12} /></button><button type="button" aria-label="取消编辑交易理由标签" title="取消" onClick={editor.onCancelEdit}><X size={12} /></button></form>
        : <span className={`reason-chip-wrap${editor.mode === "delete" ? " delete-mode" : ""}`} key={reason}><button type="button" aria-label={reason} aria-pressed={value.reasons.includes(reason)} className={value.reasons.includes(reason) ? "selected" : ""}
          onClick={() => { if (editor.mode === "edit") editor.onStartEdit(reason); else if (!editor.mode) onChange({ reasons: value.reasons.includes(reason) ? value.reasons.filter(r => r !== reason) : [...value.reasons, reason] }); }}>{value.reasons.includes(reason) ? "✓ " : "+ "}{reason}</button>
          {editor.mode === "delete" && <button type="button" className="reason-chip-delete" aria-label={`删除交易理由标签 ${reason}`} title="删除标签" onClick={() => editor.onDelete(reason)}><X size={10} /></button>}</span>)}</div>
      <form className="custom-reason-tag" onSubmit={e => { e.preventDefault(); if (!tagsUnavailable) editor.onAdd(); }}><input aria-label="自定义交易理由标签" disabled={tagsUnavailable} maxLength={20} placeholder="自定义理由" value={editor.customValue} onChange={e => editor.onCustomValue(e.target.value)} /><button type="submit" disabled={tagsUnavailable || !editor.customValue.trim()}>添加</button></form>
    </fieldset></>}
    <div className="price-plan">{([{ key: "stop", label: "失效 / 止损", kind: "stop-loss" }, { key: "target", label: "第一目标", kind: "take-profit" }] as const).map(p =>
      <button key={p.key} type="button" disabled={drawingDisabled} aria-pressed={selectedPrice === p.kind} className={`decision-price-level${selectedPrice === p.kind ? " active" : ""}`} onClick={() => onPickPrice(p.kind)}><span>{p.label}</span><strong>{hidePrice ? "已隐藏" : value[p.key] || "点击图表取点"}</strong></button>)}
      <button type="button" disabled={drawingDisabled} aria-pressed={hasPosition} className={`decision-position-draw${hasPosition ? " active" : ""}`} onClick={onDrawPosition}><TrendingUp size={14} />在图表绘制止损 / 目标</button></div>
    <label className="decision-plan-note">计划说明<textarea aria-label="计划说明" maxLength={4000} rows={4} placeholder="我在等待什么？什么情况放弃？" value={value.note} onChange={e => onChange({ note: e.target.value })} /></label>
    <div className="discipline-card" title="评分关注填写与计划过程，不代表胜率，不用结果倒推理由"><Sparkles size={18} /><strong>{decisionPlanStatus(value)}</strong></div>
    {status}{footer}
    <div className="decision-plan-actions"><button type="button" className="commit-plan" disabled={submitDisabled} onClick={onSubmit}><ListChecks size={17} />{submitLabel}</button>
      {onDelete && <button type="button" className="decision-delete-plan" onClick={onDelete}><Trash2 size={14} />删除计划</button>}</div>
    {history}
  </aside>;
}
