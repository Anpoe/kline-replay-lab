import assert from "node:assert/strict";
import test from "node:test";
import { applyCorporateActionsBeforeBar } from "../app/lib/corporateActionExecution.ts";

import {
  buildReviewSessionSummariesInBatches,
  compareReviewSessions,
  createReviewRestoreRequest,
  filterReviewSessions,
  hasMeaningfulTrainingActivity,
  nextReviewSessionVisibleCount,
  normalizeReviewError,
  reviewSessionTimestamp,
  visibleReviewSessionItems,
} from "../app/features/review/reviewController.ts";

test("empty completed A-share replay remains removable after automatic corporate actions", () => {
  const timestamp = Date.parse('2021-10-11T00:00:00Z');
  const result = applyCorporateActionsBeforeBar({
    events: [{ id: 'empty-action', instrumentId: '000831.SZ', date: '2021-10-11', timestamp,
      category: 1, label: 'D', description: '', cashPer10: 1, bonusSharesPer10: 0, rightsSharesPer10: 0, rightsPrice: 0 }],
    positions: [], pendingOrders: [], barTimestamp: timestamp, previousTimestamp: timestamp - 86400000,
    previousClose: 10, priceBasis: 'raw',
  });
  const automatic = { type: 'corporate_action_applied', payload: JSON.parse(JSON.stringify(result.appliedEvents[0])) };
  const state = { positions: [], pendingOrders: [], executions: [], orderRejections: [], drawings: [], hasDecisionContent: false,
    events: [{ type: 'session_created' }, automatic, { type: 'replay_advanced' }, { type: 'training_completed' }] };
  assert.equal(result.appliedEvents.length, 1);
  assert.equal(hasMeaningfulTrainingActivity(state), false);
  for (const payload of [
    { ...automatic.payload, quantityBefore: 100 }, { ...automatic.payload, quantityAfter: 100 },
    { ...automatic.payload, positionIds: ['position'] }, { ...automatic.payload, cancelledOrderIds: ['order'] },
    {}, null,
  ]) assert.equal(hasMeaningfulTrainingActivity({ ...state, events: [{ ...automatic, payload }] }), true);
  for (const key of ['positions', 'pendingOrders', 'executions', 'orderRejections', 'drawings']) {
    assert.equal(hasMeaningfulTrainingActivity({ ...state, [key]: [{ id: 'user-action' }] }), true);
  }
  assert.equal(hasMeaningfulTrainingActivity({ ...state, hasDecisionContent: true }), true);
});

const sessions = [
  { id: "completed", instrumentId: "600519.SH", timeframe: "1d", modeLabel: "随机训练", completed: true, patternNames: ["突破"] },
  { id: "active", instrumentId: "AAPL", timeframe: "1h", modeLabel: "自由训练", completed: false, patternNames: [] },
];

test("复盘筛选只依赖标准化会话摘要", () => {
  assert.deepEqual(filterReviewSessions(sessions, {
    query: "突破",
    timeframe: "all",
    modeLabel: "all",
    status: "all",
  }).map((session) => session.id), ["completed"]);
  assert.deepEqual(filterReviewSessions(sessions, {
    query: "",
    timeframe: "1h",
    modeLabel: "all",
    status: "active",
  }).map((session) => session.id), ["active"]);
});

test("复盘按创建时间或最后一次保存时间排序，兼容没有更新时间的记录", () => {
  const datedSessions = [
    { id: "recently-operated", createdAt: "2026-11-01T00:00:00Z", updatedAt: "2026-11-30T00:00:00Z" },
    { id: "newly-created", createdAt: "2026-11-25T00:00:00Z", updatedAt: "2026-11-26T00:00:00Z" },
    { id: "old-record", createdAt: "2026-11-15T00:00:00Z" },
    { id: "unknown-date", createdAt: "invalid", updatedAt: "" },
    { id: "equal-time", createdAt: "2026-11-15T00:00:00Z", updatedAt: "invalid" },
  ];
  const order = (sort) => datedSessions.toSorted((left, right) => compareReviewSessions(left, right, sort)).map(({ id }) => id);
  assert.deepEqual(order(), ["recently-operated", "newly-created", "old-record", "equal-time", "unknown-date"]);
  assert.deepEqual(order("created-desc"), ["newly-created", "old-record", "equal-time", "recently-operated", "unknown-date"]);
  assert.deepEqual(order("created-asc"), ["recently-operated", "old-record", "equal-time", "newly-created", "unknown-date"]);
  assert.deepEqual(order("updated-desc"), ["recently-operated", "newly-created", "old-record", "equal-time", "unknown-date"]);
  assert.deepEqual(order("updated-asc"), ["old-record", "equal-time", "newly-created", "recently-operated", "unknown-date"]);
  assert.equal(reviewSessionTimestamp(datedSessions[2], "updatedAt"), Date.parse(datedSessions[2].createdAt));
  assert.equal(reviewSessionTimestamp(datedSessions[3], "updatedAt"), null);
});

test("恢复请求明确区分预览和正式恢复", () => {
  assert.deepEqual(createReviewRestoreRequest("session-1", true, 123), {
    sessionId: "session-1",
    preview: true,
    evidenceTimestamp: 123,
  });
  assert.deepEqual(createReviewRestoreRequest("session-2"), {
    sessionId: "session-2",
    preview: false,
  });
});

test("复盘错误统一为用户可见文本", () => {
  assert.equal(normalizeReviewError(new Error("恢复失败")), "恢复失败");
  assert.equal(normalizeReviewError(null), "复盘操作失败");
});

test("复盘摘要分批构建保持顺序并在批次之间让出执行权", async () => {
  const yields = [];
  const result = await buildReviewSessionSummariesInBatches(
    [1, 2, 3, 4, 5],
    (value) => value === 3 ? null : `summary-${value}`,
    {
      batchSize: 2,
      yieldToBrowser: async () => yields.push(yields.length + 1),
    },
  );

  assert.deepEqual(result, {
    status: "completed",
    summaries: ["summary-1", "summary-2", "summary-4", "summary-5"],
  });
  assert.equal(yields.length, 2);
});

test("复盘摘要构建被取消时返回部分结果且不标记为完成", async () => {
  let cancelled = false;
  const result = await buildReviewSessionSummariesInBatches(
    [1, 2, 3, 4],
    (value) => `summary-${value}`,
    {
      batchSize: 2,
      shouldCancel: () => cancelled,
      yieldToBrowser: async () => {
        cancelled = true;
      },
    },
  );

  assert.deepEqual(result, {
    status: "cancelled",
    summaries: ["summary-1", "summary-2"],
  });
});

test("复盘列表按页递增并保留当前选中的历史记录", () => {
  const items = Array.from({ length: 120 }, (_, index) => ({
    id: `session-${index + 1}`,
    selected: index === 99,
  }));

  assert.equal(nextReviewSessionVisibleCount(50, items.length), 100);
  assert.equal(nextReviewSessionVisibleCount(100, items.length), 120);
  assert.deepEqual(
    visibleReviewSessionItems(items, 50).map((item) => item.id),
    [...Array.from({ length: 50 }, (_, index) => `session-${index + 1}`), "session-100"],
  );
});

test("训练清理判定忽略只看K线，但保留真实操作和决策记录", () => {
  const empty = {
    positions: [],
    pendingOrders: [],
    executions: [],
    orderRejections: [],
    drawings: [],
    hasDecisionContent: false,
    events: [{ type: "session_created" }, { type: "replay_advanced" }, { type: "training_completed" }],
  };

  assert.equal(hasMeaningfulTrainingActivity(empty), false);
  assert.equal(hasMeaningfulTrainingActivity({
    ...empty,
    events: [
      { type: "positions_settled_at_training_end" },
      { type: "positions_settled_at_replay_session_end" },
    ],
  }), false);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, hasDecisionContent: true }), true);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, drawings: [{ id: "drawing-1" }] }), true);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, positions: [{ id: "position-1" }] }), true);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, events: [{ type: "drawings_changed" }] }), true);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, events: [{ type: "decision_deleted" }] }), true);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, events: [{ type: "unknown_legacy_action" }] }), true);
  assert.equal(hasMeaningfulTrainingActivity({ ...empty, events: [null] }), true);
});
