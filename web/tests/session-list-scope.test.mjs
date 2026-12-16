import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import ts from 'typescript';
import { REVIEW_OVERVIEW_BATCH_SIZE } from '../app/features/review/reviewContracts.ts';
import { compactReviewSessionState } from '../app/features/review/reviewController.ts';

const source = ts.createSourceFile('route.ts', readFileSync(new URL('../app/api/sessions/route.ts', import.meta.url), 'utf8'), ts.ScriptTarget.Latest, true);
const getter = source.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'GET');
const code = ts.transpileModule(getter.getText(source).replace('export ', ''), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;

test('review headers avoid reading history and selected detail keeps events without duplicating them', async () => {
  const sql = new DatabaseSync(':memory:');
  try {
    sql.exec('CREATE TABLE training_sessions(id TEXT, instrument_id TEXT, timeframe TEXT, data_snapshot_id TEXT, state_json TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT)');
    const state = { cursor: 80, positions: [], pendingOrders: [], events: [
      { type: 'drawing_created', payload: { note: '测试🙂'.repeat(20_000) } },
    ] };
    const payload = JSON.stringify(state);
    const insert = sql.prepare('INSERT INTO training_sessions VALUES(?,?,?,?,?,?,?,?)');
    for (let index = 0; index < 105; index++) insert.run(String(index), 'EURUSD.FX', '1m', 'snap', 'pointer', String(index).padStart(3, '0'), 'v1', null);
    insert.run('trash', 'EURUSD.FX', '1m', 'snap', 'pointer', '999', 'v1', 'deleted');
    const reads = [];
    const db = {
      prepare(query) {
        const statement = sql.prepare(query);
        let args = [];
        return {
          bind(...values) { args = values; return this; },
          async all() { return { results: statement.all(...args) }; },
          async first() { return statement.get(...args) ?? null; },
        };
      },
    };
    const get = new Function('ensureSchema', 'getRawDb', 'readSessionState', 'compactReviewSessionState', 'REVIEW_OVERVIEW_BATCH_SIZE', `${code}; return GET;`)(
      async () => {}, () => db, async (_db, id) => { reads.push(id); return payload; },
      compactReviewSessionState, REVIEW_OVERVIEW_BATCH_SIZE,
    );
    const read = async query => (await get(new Request(`http://localhost/api/sessions?${query}`))).json();
    const { sessions } = await read('history=1');
    assert.equal(sessions.length, 105);
    assert.equal(sessions[0].id, '104');
    assert.ok(sessions.every(session => !('stateJson' in session)));
    assert.deepEqual(reads, []);
    const { overviews } = await read('history=1&overview=104&overview=trash');
    assert.deepEqual(reads, ['104']);
    assert.equal(overviews.length, 1);
    assert.equal(overviews[0].hasRecordedActivity, true);
    assert.equal(JSON.parse(overviews[0].stateJson).cursor, 80);
    assert.ok(overviews[0].stateJson.length < 1000);
    const detail = await read('id=104&state=1');
    assert.equal('events' in detail, false);
    assert.deepEqual(JSON.parse(detail.session.stateJson), state);
  } finally { sql.close(); }
});
test('scoped session reads filter before limiting and preserve full history, trash and bound values', async () => {
 const db = new DatabaseSync(':memory:');
 try {
  db.exec('CREATE TABLE training_sessions(id TEXT, instrument_id TEXT, timeframe TEXT, data_snapshot_id TEXT, state_json TEXT, created_at TEXT, updated_at TEXT, deleted_at TEXT)');
  const insert = db.prepare('INSERT INTO training_sessions VALUES(?,?,?,?,?,?,?,?)');
  for (let i = 0; i < 25; i++) insert.run(String(i), '000831.SZ', '1d', '', '{}', String(i).padStart(2, '0'), '', null);
  insert.run('other-period', '000831.SZ', '1w', '', '{}', '99', '', null);
  insert.run('other-stock', '002657.SZ', '1d', '', '{}', '99', '', null);
  insert.run('trash', '000831.SZ', '1d', '', '{}', '99', '', 'deleted');
  const runtime = { prepare(sql) { let args = []; return { bind(...values) { args = values; return this; }, async all() { return { results: db.prepare(sql).all(...args) }; } }; } };
  const get = new Function('ensureSchema', 'getRawDb', 'readSessionState', `${code}; return GET;`)(async () => {}, () => runtime, async (_db, _id, state) => state);
  const read = async query => (await (await get(new Request('http://localhost/api/sessions?' + query))).json()).sessions;
  assert.equal((await read('instrument=000831.SZ&timeframe=1d')).length, 20);
  const all = await read('all=1&instrument=000831.SZ&timeframe=1d');
  assert.equal(all.length, 25); assert.equal(all[0].id, '24');
  assert.equal((await read('all=1')).length, 27);
  assert.deepEqual((await read('all=1&trash=1&instrument=000831.SZ&timeframe=1d')).map(s => s.id), ['trash']);
  assert.deepEqual(await read('all=1&instrument=' + encodeURIComponent("' OR 1=1 --")), []);
 } finally { db.close(); }
});
