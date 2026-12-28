export const planQuestions: { label: string; choices?: string[]; hint?: string }[] = [
  { label: "市场方向", choices: ["上涨", "下跌", "震荡"] },
  { label: "市场节奏", choices: ["强", "次强", "弱", "不明确"] },
  { label: "一定不要做什么", hint: "例如，不做空" },
  { label: "交易计划", hint: "例如，等价格回踩支撑位后做多" },
  { label: "在哪里做", hint: "例如，攻防一体位" },
  { label: "等待什么信号", hint: "填写入场条件" },
  { label: "用多少仓位", hint: "填写比例或手数" },
  { label: "怎么离场", hint: "填写离场规则" },
  { label: "何时重新制定预案", hint: "例如，打破防守位" },
];

export type PlanTemplateFields = { template?: "classic" | "nine"; answers?: string[] };
export function normalizeTemplate(raw: { template?: unknown; answers?: unknown }): PlanTemplateFields {
  const answers = raw.answers;
  return {
    ...(raw.template === "nine" || raw.template === "classic" ? { template: raw.template } : {}),
    ...(Array.isArray(answers) ? { answers: planQuestions.map((_, i) =>
      typeof answers[i] === "string" ? answers[i].slice(0, 400) : "") } : {}),
  };
}

export function answeredCount(value: PlanTemplateFields) {
  return planQuestions.filter((_, i) => value.answers?.[i]?.trim()).length;
}

export type DecisionPlanValue = PlanTemplateFields & { marketState: string; location: string; reasons: string[]; stop: string; target: string; note: string };
export const defaultDecisionReasonTags = ["顺势", "关键位置", "突破回踩", "失败突破", "二次入场", "信号K确认"];
export function mergeLegacyDecisionReasonTags(shared: readonly string[], legacy: readonly string[], deleted: readonly string[]) {
  const hidden = new Set(deleted);
  return [...new Set([...shared, ...legacy.filter(tag => !defaultDecisionReasonTags.includes(tag) && !hidden.has(tag))])].slice(0, 30);
}
export function updateDeletedDecisionReasonTags(previous: readonly string[], next: readonly string[], deleted: readonly string[]) {
  const kept = new Set(next);
  return [...new Set([...deleted, ...previous.filter(tag => !kept.has(tag))])].filter(tag => !kept.has(tag));
}
export type DecisionReasonTagChanges = { added: string[]; removed: string[] };
export function isDecisionReasonTagChanges(value: unknown): value is DecisionReasonTagChanges {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const changes = value as Partial<DecisionReasonTagChanges>;
  const valid = (tags: unknown): tags is string[] => Array.isArray(tags) && tags.length <= 30
    && tags.every(tag => typeof tag === "string" && tag.length > 0 && tag.length <= 20 && tag.trim() === tag);
  return valid(changes.added) && valid(changes.removed) && !changes.added.some(tag => changes.removed!.includes(tag));
}
export function mergeSavedDecisionReasonTags(incoming: Record<string, unknown>, existing: unknown, changes?: DecisionReasonTagChanges) {
  const stored = existing && typeof existing === "object" && !Array.isArray(existing) ? existing as Record<string, unknown> : {};
  const hasStoredTags = Array.isArray(stored.reasonTags) || Array.isArray(stored.customReasonTags);
  const source = hasStoredTags ? stored : incoming;
  const strings = (value: unknown): string[] => Array.isArray(value) ? value.filter((tag): tag is string => typeof tag === "string") : [];
  if (!hasStoredTags && !Array.isArray(source.reasonTags) && !Array.isArray(source.customReasonTags) && !changes) return incoming;
  const previous = Array.isArray(source.reasonTags) ? strings(source.reasonTags) : [...defaultDecisionReasonTags, ...strings(source.customReasonTags)];
  const added = new Set(changes?.added ?? []);
  const deletedReasonTags = [...new Set([...strings(source.deletedReasonTags), ...(changes?.removed ?? [])])].filter(tag => !added.has(tag));
  const hidden = new Set(deletedReasonTags);
  const reasonTags = [...new Set([...previous, ...added])].filter(tag => !hidden.has(tag));
  if (reasonTags.length > 30) throw new Error("最多保留 30 个理由标签，请先删除不用的标签");
  return { ...incoming, reasonTags, customReasonTags: reasonTags.filter(tag => !defaultDecisionReasonTags.includes(tag)), deletedReasonTags };
}
export function decisionPlanScore(value: DecisionPlanValue) {
  if (value.template === "nine") return Math.round(100 * answeredCount(value) / planQuestions.length);
  return [value.marketState, value.location, value.stop, value.target].filter(Boolean).length * 15 + Math.min(new Set(value.reasons).size, 2) * 20;
}
