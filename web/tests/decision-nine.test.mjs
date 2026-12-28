import test from "node:test";
import assert from "node:assert/strict";
import { decisionPlanScore, normalizeTemplate } from "../app/lib/decisionPlan.ts";
import { draftAfterDecisionSaved, validateDecisionPlan, createEmptyDecisionPlan, decisionPlanStatus } from "../app/lib/decisionWorkflow.ts";
import { emptyAnalysis, recordDecision, readAnalysis, decisionValue, mt4Draft } from "../app/features/mt4/mt4Analysis.ts";

const blank = { ...createEmptyDecisionPlan(), template: "nine" };
const plan = { ...blank, answers: ["上涨", "次强", "不做空", "回踩做多", "支撑位", "二次入场", "2%", "移动止损", "跌破支撑"] };

test("九问按非空答案计分，模板选择本身不构成计划", () => {
  assert.throws(() => validateDecisionPlan({ ...blank, answers: ["  "] }), /为空/);
  assert.equal(decisionPlanScore({ ...blank, answers: ["震荡"] }), 11);
  assert.equal(decisionPlanScore(plan), 100);
  assert.equal(decisionPlanStatus(plan), "计划已填写");
  assert.deepEqual(normalizeTemplate({ template: "unknown" }), {});
  assert.deepEqual(draftAfterDecisionSaved(plan, plan), createEmptyDecisionPlan());
  const changed = { ...plan, answers: ["下跌"] };
  assert.equal(draftAfterDecisionSaved(changed, plan), changed);
});

test("MT4 九问保存重载及回看保留答案和模板", () => {
  const state = recordDecision({ ...emptyAnalysis(), draft: mt4Draft(plan) },
    { id: "nine", recordedAt: 1000, candleTimestamp: 900, referencePrice: 42 });
  const restored = readAnalysis(JSON.stringify(state));
  assert.deepEqual(decisionValue(restored.decisions[0].draft), plan);
});
