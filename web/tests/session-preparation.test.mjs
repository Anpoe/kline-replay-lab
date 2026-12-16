import assert from 'node:assert/strict';
import test from 'node:test';
import { createSessionStateEncoder } from '../app/lib/sessionChunks.ts';
import { createSessionStatePreparer } from '../app/lib/sessionPreparation.ts';
import { createSessionPreparationHandler } from '../app/lib/sessionPreparation.worker.ts';
import { createReviewGateway } from '../app/features/review/reviewGateway.ts';
import { calculateTrainingReviewMetrics } from '../app/lib/reviewMetrics.ts';

test('immutable fields are encoded once and preserve the existing JSON and chunk bounds', async () => {
  let encodes = 0;
  const events = [{ toJSON() { encodes += 1; return { note: '中文🙂'.repeat(20_000) }; } }];
  const encode = createSessionStateEncoder();
  const first = await encode({ cursor: 1, events });
  const second = await encode({ cursor: 2, events });
  assert.equal(encodes, 1);
  assert.deepEqual(JSON.parse(second.stateJson), { cursor: 2, events: [{ note: '中文🙂'.repeat(20_000) }] });
  assert.equal(second.chunks.map(chunk => chunk.text).join(''), second.stateJson);
  assert.ok(second.chunks.every(chunk => Buffer.byteLength(chunk.text) <= 49_152));
  assert.ok(second.chunks.filter(chunk => first.chunks.some(old => old.hash === chunk.hash)).length > 1);
  const removed = await encode({ cursor: 3, omitted: undefined });
  assert.equal(removed.stateJson, '{"cursor":3}');
});

function workerFixture() {
  const messages = [];
  const handle = createSessionPreparationHandler();
  const worker = {
    onmessage: null, onerror: null, onmessageerror: null,
    postMessage(message) {
      messages.push(structuredClone(message));
      queueMicrotask(async () => worker.onmessage?.({ data: await handle(structuredClone(message)) }));
    },
    terminate() {},
  };
  return { messages, worker };
}

test('background preparation transfers only changed fields and appended array entries', async () => {
  const { messages, worker } = workerFixture();
  const preparer = createSessionStatePreparer(() => worker);
  const event = { id: 1, note: 'large'.repeat(100_000) };
  const events = [event];
  const state = { cursor: 1, events, decision: { note: 'first' } };
  assert.equal((await preparer.prepare(state)).stateJson, JSON.stringify(state));
  const next = { ...state, cursor: 2, events: [...events, { id: 2 }] };
  assert.equal((await preparer.prepare(next)).stateJson, JSON.stringify(next));
  assert.equal(messages[1].fields.events, undefined);
  assert.deepEqual(messages[1].arrays.events, { prefix: 1, items: [{ id: 2 }] });
  assert.deepEqual(Object.keys(messages[1].fields), ['cursor']);
  const changed = { events: [{ ...event, note: 'edited' }], cursor: 3 };
  assert.equal((await preparer.prepare(changed)).stateJson, JSON.stringify(changed));
  const truncated = { events: [], cursor: 4 };
  assert.equal((await preparer.prepare(truncated)).stateJson, JSON.stringify(truncated));
  preparer.dispose();
});

test('unavailable or failed background preparation falls back and preserves subsequent snapshots', async () => {
  const { worker } = workerFixture();
  worker.postMessage = () => queueMicrotask(() => worker.onerror?.({ preventDefault() {} }));
  const preparer = createSessionStatePreparer(() => worker);
  const first = { cursor: 1, events: [{ note: '恢复🙂'.repeat(20_000) }] };
  assert.equal((await preparer.prepare(first)).stateJson, JSON.stringify(first));
  const next = { ...first, cursor: 2 };
  assert.equal((await preparer.prepare(next)).stateJson, JSON.stringify(next));
  preparer.dispose();
});

test('queued preparations retain their own state even when later snapshots arrive', async () => {
  const { worker } = workerFixture();
  const preparer = createSessionStatePreparer(() => worker);
  const states = [1, 2, 3].map(cursor => ({ cursor, events: [{ cursor }] }));
  const results = await Promise.all(states.map(state => preparer.prepare(state)));
  assert.deepEqual(results.map(result => JSON.parse(result.stateJson)), states);
  preparer.dispose();
});

test('the gateway shares prepared chunks without serializing a large state again', async () => {
  const state = { cursor: 1, events: [{ note: '中文🙂'.repeat(30_000) }] };
  const prepared = await createSessionStateEncoder()(state);
  const requests = [];
  const gateway = createReviewGateway(async (_url, init) => {
    const payload = JSON.parse(init.body);
    requests.push(payload);
    return { ok: true, json: async () => payload.action === 'session-chunks'
      ? { missing: payload.chunks.filter(chunk => !chunk.text).map(chunk => chunk.index) }
      : { savedAt: 'saved' } };
  });
  Object.defineProperty(state, 'toJSON', { value() { throw new Error('duplicate full-state serialization'); } });
  await gateway.saveSession({ id: 'prepared', state }, undefined, Promise.resolve(prepared));
  assert.equal(requests[0].action, 'begin-session');
  assert.equal(requests.at(-1).action, 'commit-session');
});

test('ordinary gateway callers can reuse a mutable state object between saves', async () => {
  const saved = [];
  const gateway = createReviewGateway(async (_url, init) => {
    saved.push(JSON.parse(init.body));
    return { ok: true, json: async () => ({ savedAt: String(saved.length) }) };
  });
  const state = { cursor: 1, decision: { note: 'first' } };
  await gateway.saveSession({ id: 'mutable', state });
  state.cursor = 2;
  state.decision.note = 'second';
  await gateway.saveSession({ id: 'mutable', state });
  assert.equal(saved[0].state.cursor, 1);
  assert.equal(saved[1].state.cursor, 2);
  assert.equal(saved[1].state.decision.note, 'second');
  assert.equal(saved[1].expectedUpdatedAt, '1');
});

test('saved review metrics use the exact cursor and incrementally transfer candle evidence', async () => {
  const { messages, worker } = workerFixture();
  const preparer = createSessionStatePreparer(() => worker);
  const bars = Array.from({ length: 5000 }, (_, index) => ({ timestamp: index + 1, open: 100, high: 103, low: 98, close: 101 }));
  const state = { cursor: 4096, initialCapital: 1000, executionProfile: { spreadBps: 1 },
    positions: [{ id: 'closed', side: 'long', qty: 1, entryPrice: 100, entryTimestamp: 1,
      status: 'closed', exitPrice: 101, exitTimestamp: 20, realizedPnl: 1 }], events: [] };
  const first = JSON.parse((await preparer.prepare(state, bars)).stateJson);
  assert.deepEqual(first.reviewMetrics, JSON.parse(JSON.stringify(calculateTrainingReviewMetrics(state, bars))));
  assert.equal(messages.filter(message => message.values).length, 2);
  let offset = messages.length;
  const next = { ...state, cursor: 4100 };
  const second = JSON.parse((await preparer.prepare(next, bars)).stateJson);
  assert.deepEqual(second.reviewMetrics, JSON.parse(JSON.stringify(calculateTrainingReviewMetrics(next, bars))));
  assert.equal(messages.slice(offset).filter(message => message.values)[0].values.length, 4 * 5);
  offset = messages.length;
  const rewound = { ...state, cursor: 2 };
  const third = JSON.parse((await preparer.prepare(rewound, bars)).stateJson);
  assert.deepEqual(third.reviewMetrics, JSON.parse(JSON.stringify(calculateTrainingReviewMetrics(rewound, bars))));
  assert.equal(messages.slice(offset).filter(message => message.values).length, 0);
  const replaced = bars.map(bar => ({ ...bar, high: 104 }));
  const fourth = JSON.parse((await preparer.prepare(next, replaced)).stateJson);
  assert.deepEqual(fourth.reviewMetrics, JSON.parse(JSON.stringify(calculateTrainingReviewMetrics(next, replaced))));
  preparer.dispose();
});
