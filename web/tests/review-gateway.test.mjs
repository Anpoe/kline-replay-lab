import assert from "node:assert/strict";
import test from "node:test";

import { createReviewGateway } from "../app/features/review/reviewGateway.ts";

function response({ ok = true, payload = {} } = {}) {
  return {
    ok,
    async json() {
      return payload;
    },
  };
}

test("loads sessions through the existing list endpoints", async () => {
  const requests = [];
  const gateway = createReviewGateway(async (input, init) => {
    requests.push({ input, init });
    return response({ payload: { sessions: [{ id: "session-1" }] } });
  });

  assert.deepEqual(await gateway.loadSessions(), [{ id: "session-1" }]);
  assert.deepEqual(await gateway.loadSessions(true), [{ id: "session-1" }]);
  assert.equal(requests[0].input, "/api/sessions");
  assert.deepEqual(requests[0].init, {});
  assert.equal(requests[1].input, "/api/sessions?all=1");
});

test("random duplicate checks request only the current instrument and execution timeframe", async () => {
  let input;
  const gateway = createReviewGateway(async url => { input = url; return response({ payload: { sessions: [] } }); });
  await gateway.loadSessions(true, undefined, { instrumentId: '000831.SZ', timeframe: '1d' });
  assert.equal(input, '/api/sessions?all=1&instrument=000831.SZ&timeframe=1d');
});

test("preserves session save, restore, and permanent-delete request shapes", async () => {
  const requests = [];
  const gateway = createReviewGateway(async (input, init) => {
    requests.push({ input, init });
    return response({ payload: {} });
  });
  const session = { id: "session-1", instrumentId: "600519.SH", timeframe: "1d", state: { cursor: 4 } };

  await gateway.saveSession(session);
  await gateway.restoreSession("session-1");
  await gateway.deleteSession("session-1");
  await gateway.deleteSession("session-1", true);

  assert.deepEqual(requests[0], {
    input: "/api/sessions",
    init: {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(session),
    },
  });
  assert.deepEqual(requests[1], {
    input: "/api/sessions?id=session-1",
    init: {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "restore" }),
    },
  });
  assert.equal(requests[2].input, "/api/sessions?id=session-1");
  assert.equal(requests[2].init.method, "DELETE");
  assert.equal(requests[3].input, "/api/sessions?id=session-1&permanent=1");
  assert.equal(requests[3].init.method, "DELETE");
});

test("loads trash sessions and snapshot analysis with stable errors", async () => {
  const requests = [];
  const gateway = createReviewGateway(async (input, init) => {
    requests.push({ input, init });
    if (input.startsWith("/api/sessions?trash")) return response({ payload: { sessions: [{ id: "trash-1" }] } });
    if (input.startsWith("/api/snapshots?")) return response({ payload: { snapshot: { id: "snapshot-1" } } });
    if (input === "/api/snapshots/analysis") return response({ payload: { contexts: { "trade-1": {} } } });
    return response({ ok: false, payload: { error: "server unavailable" } });
  });

  assert.deepEqual(await gateway.loadTrashSessions(), [{ id: "trash-1" }]);
  assert.deepEqual(
    await gateway.loadSnapshot("snapshot-1", { startTimestamp: 100, endTimestamp: 200, lookbackBars: 30 }),
    { snapshot: { id: "snapshot-1" } },
  );
  assert.deepEqual(await gateway.loadSnapshotAnalysis([{ snapshotId: "snapshot-1", entryTimestamps: [100] }]), {
    contexts: { "trade-1": {} },
  });
  await assert.rejects(() => gateway.saveSession({}), { message: "保存训练记录失败" });
  assert.equal(requests[0].input, "/api/sessions?trash=1&all=1");
  assert.equal(requests[0].init.cache, "no-store");
  assert.match(requests[1].input, /^\/api\/snapshots\?id=snapshot-1&startTimestamp=100&endTimestamp=200&lookbackBars=30$/);
  assert.equal(requests[2].init.signal, undefined);
});

test("startup restores the last cursor, honors newer saves and excludes trash", async () => {
  const draft = { id: "last", instrumentId: "EURUSD", timeframe: "15m", updatedAt: "2026-12-14", state: { cursor: 47 } };
  let sessions = [];
  let trashed = false;
  const gateway = createReviewGateway(async input => {
    if (input.includes("trash=1")) return { status: trashed ? 200 : 404 };
    if (input.includes("state=1")) return response({payload:{session:{...sessions.find(row => input.includes("id=" + row.id)), stateJson:"{}"}}});
    return response({payload:{sessions}});
  });
  assert.equal(await gateway.loadLastTraining(null), null);
  assert.equal(JSON.parse((await gateway.loadLastTraining(draft)).stateJson).cursor, 47);
  trashed = true;
  assert.equal(await gateway.loadLastTraining(draft), null);
  sessions = [{ id:"other", updatedAt:"2026-12-13" }, { id:"last", updatedAt:"2026-12-12" }];
  assert.equal((await gateway.loadLastTraining(null)).id, "other");
  assert.equal((await gateway.loadLastTraining(draft)).id, "last");
  assert.equal(gateway.savedVersion("last"), "2026-12-12");
  assert.equal((await gateway.loadLastTraining({...draft,baseVersion:"2026-12-11"})).stateJson, "{}");
});
