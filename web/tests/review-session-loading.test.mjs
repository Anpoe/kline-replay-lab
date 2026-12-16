import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";
import { buildReviewSessionSummariesInBatches } from "../app/features/review/reviewController.ts";

const source = ts.createSourceFile("TrainingWorkbench.tsx", readFileSync(
  new URL("../app/components/TrainingWorkbench.tsx", import.meta.url), "utf8",
), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
let callback;
let parseStateCallback;
let reviewHistoryCallback;
function visit(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === "loadSessions") {
    callback = node.initializer.arguments[0].getText(source);
  }
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === "parseTrainingState") {
    parseStateCallback = node.initializer.arguments[0].getText(source);
  }
  if (ts.isVariableDeclaration(node) && node.name.getText(source) === "loadReviewHistory") {
    reviewHistoryCallback = node.initializer.arguments[0].getText(source);
  }
  ts.forEachChild(node, visit);
}
visit(source);
assert.ok(callback, "the workbench session loader must exist");
const compiled = ts.transpileModule(`const load = ${callback};`, {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText;

test("reopening a legacy training prefers the last valid manual quantity to an overwritten default", () => {
  assert.ok(parseStateCallback);
  const code = ts.transpileModule(`const parse = ${parseStateCallback};`, {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const parse = new Function("defaultDecision", "defaultAppSettings", "normalizeExecutionCostProfile", `${code}\nreturn parse;`)(
    {}, { initialCapital: 1000, riskPercent: 1 }, profile => profile,
  );
  const saved = { cursor: 1, positions: [], pendingOrders: [], orderQty: 1, randomSeed: "fixture" };
  assert.equal(parse(saved).orderQty, 1);
  assert.equal(parse({ ...saved, orderQty: undefined }).orderQty, undefined);
  assert.equal(parse({ ...saved, events: [
    { type: "order_quantity_changed", payload: { quantity: 0.05 } },
    { type: "order_quantity_changed", payload: { quantity: 0.03 } },
    { type: "order_quantity_changed", payload: { quantity: 0 } },
  ] }).orderQty, 0.03);
});

function fixture(load) {
  const all = Array.from({ length: 486 }, (_, index) => ({ id: index }));
  const requests = [];
  let summaries = [];
  const scope = {
    sessionSummariesReadyRef: { current: false },
    sessionSummaryLoadRef: { current: { id: 0, controller: null } },
    reviewGateway: {
      async loadSessions(includeAll, signal) {
        requests.push(includeAll);
        return load ? load(includeAll, signal, all) : includeAll ? all : all.slice(0, 20);
      },
    },
    buildReviewSessionSummariesInBatches,
    compareTrainingSessionsByCreatedAt: (left, right) => left.id - right.id,
    buildSessionSummary: session => session,
    REVIEW_SESSION_SUMMARY_BATCH_SIZE: 500,
    setSessionSummaries: value => { summaries = value; },
  };
  const loadSessions = new Function(...Object.keys(scope), `${compiled}\nreturn load;`)(...Object.values(scope));
  return { loadSessions, requests, scope, summaries: () => summaries };
}

function reviewHistoryFixture(loadOverviews) {
  const headers = Array.from({ length: 513 }, (_, id) => ({ id, updatedAt: "current" }));
  let status, visible, summaries;
  const batches = [];
  const scope = {
    reviewHistoryLoadRef: { current: null },
    reviewHistorySummariesRef: { current: new Map() },
    sessionCleanupRunningRef: { current: false },
    setReviewHistoryStatus: value => { status = value; },
    setReviewHistoryHeaders: value => { visible = value; },
    setReviewHistorySummaries: value => { summaries = value; },
    buildSessionSummary: session => ({ session }),
    REVIEW_OVERVIEW_BATCH_SIZE: 8,
    reviewGateway: {
      loadHistoryHeaders: async () => headers,
      loadHistoryCheckpoint: async () => null,
      loadHistoryOverviews: async ids => {
        batches.push(ids);
        if (loadOverviews) await loadOverviews(ids);
        return ids.map(id => ({ id, updatedAt: "current", stateJson: "{}" }));
      },
    },
  };
  const { outputText } = ts.transpileModule(`const load = ${reviewHistoryCallback};`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } });
  const load = new Function(...Object.keys(scope), `${outputText}\nreturn load;`)(...Object.values(scope));
  return { load, batches, snapshot: () => ({ status, visible: visible?.length, summaries: summaries?.size }) };
}

test("review publishes all 513 headers before the first overview response", async () => {
  let finish;
  const held = new Promise(resolve => { finish = resolve; });
  const state = reviewHistoryFixture(() => held);
  const loading = state.load();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(state.batches, [[0]]);
  assert.deepEqual(state.snapshot(), { status: "loading", visible: 513, summaries: 0 });
  finish();
  await loading;
  assert.deepEqual(state.snapshot(), { status: "ready", visible: 513, summaries: 513 });
  await state.load();
  assert.equal(state.batches.flat().length, 513, "unchanged revisions are reused");
});

test("review keeps all actionable rows after an overview failure and retries only missing summaries", async () => {
  let fail = true;
  const state = reviewHistoryFixture(ids => {
    if (ids[0] === 1 && fail) throw new Error("temporary failure");
  });
  await state.load();
  assert.deepEqual(state.snapshot(), { status: "error", visible: 513, summaries: 1 });
  fail = false;
  await state.load();
  assert.deepEqual(state.snapshot(), { status: "ready", visible: 513, summaries: 513 });
  assert.deepEqual(state.batches.slice(0, 3).map(batch => batch[0]), [0, 1, 1]);
});

test("the original full-session loader can replace a recent-session cache", async () => {
  const state = fixture();
  await state.loadSessions();
  assert.equal(state.summaries().length, 20);
  await state.loadSessions(true);
  assert.equal(state.summaries().length, 486);
  assert.deepEqual(state.requests, [false, true]);
  await state.loadSessions(true);
  await state.loadSessions();
  assert.deepEqual(state.requests, [false, true]);
  assert.equal(state.summaries().length, 486);
});

test("saving invalidates history and a forced reload bypasses the complete cache", async () => {
  const state = fixture();
  await state.loadSessions(true);
  state.scope.sessionSummariesReadyRef.current = false;
  await state.loadSessions(true);
  await state.loadSessions(true, true);
  assert.deepEqual(state.requests, [true, true, true]);
});

test("failed full-history loading retains recent sessions and can retry", async () => {
  let fail = true;
  const state = fixture((includeAll, _signal, all) => {
    if (includeAll && fail) throw new Error("temporary failure");
    return includeAll ? all : all.slice(0, 20);
  });
  await state.loadSessions();
  await state.loadSessions(true);
  assert.equal(state.summaries().length, 20);
  fail = false;
  await state.loadSessions(true);
  assert.equal(state.summaries().length, 486);
});

test("a cancelled recent request cannot overwrite the complete history", async () => {
  let finishRecent;
  const state = fixture((includeAll, _signal, all) => includeAll ? all : new Promise(resolve => {
    finishRecent = () => resolve(all.slice(0, 20));
  }));
  const recent = state.loadSessions();
  await state.loadSessions(true);
  finishRecent();
  await recent;
  assert.equal(state.summaries().length, 486);
  await state.loadSessions(true);
  assert.deepEqual(state.requests, [false, true]);
});
