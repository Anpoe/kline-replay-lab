import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import * as paging from '../app/lib/candlePaging.mjs';
import * as adjustments from '../app/lib/marketAdjustments.ts';
import * as timeframes from '../app/lib/timeframeCatalog.ts';
import * as timeframeAvailability from '../app/lib/timeframeAvailability.ts';

const source = ts.transpileModule(readFileSync(new URL('../app/api/candles/route.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function fixture(t, localRead = async () => null) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(`CREATE TABLE app_metadata (key TEXT PRIMARY KEY, value TEXT);
    INSERT INTO app_metadata VALUES ('sample_data_seeded', '1');
    CREATE TABLE instruments (id TEXT, symbol TEXT, name TEXT, market TEXT, timezone TEXT, price_precision INTEGER);
    INSERT INTO instruments VALUES ('EURUSD.FX', 'EURUSD', '欧元美元', 'FX', 'UTC', 5), ('600519.SH', '600519', '贵州茅台', 'CN', 'Asia/Shanghai', 2);
    CREATE TABLE candles (instrument_id TEXT, timeframe TEXT, adjustment_type TEXT, timestamp INTEGER, open REAL, high REAL, low REAL, close REAL, volume REAL, turnover REAL);
    CREATE TABLE candle_coverage (instrument_id TEXT, timeframe TEXT, bar_count INTEGER, first_timestamp INTEGER, last_timestamp INTEGER, adjustment_type TEXT, source TEXT);`);
  for (let timestamp = 1; timestamp <= 1201; timestamp++) sqlite.prepare("INSERT INTO candles VALUES ('EURUSD.FX', '1d', 'none', ?, 10, 11, 9, 10, 100, 1000)").run(timestamp);
  const writes = [];
  const db = {
    prepare(sql) {
      const statement = sqlite.prepare(sql);
      const write = /^(?:INSERT|UPDATE|DELETE)/i.test(sql);
      const bound = args => ({
        first: async () => statement.get(...args) ?? null,
        all: async () => ({ results: statement.all(...args) }),
        run: async () => { writes.push(sql); return statement.run(...args); },
        write,
      });
      return { ...bound([]), bind: (...args) => bound(args) };
    },
    async batch(statements) {
      return Promise.all(statements.map(statement => statement.write ? statement.run() : statement.all()));
    },
  };
  const route = {};
  new Function('require', 'exports', source)(id => {
    if (id === '../../../db/runtime') return { getRawDb: () => db, ensureSchema: async () => {} };
    if (id === '../../../db/sample-data') return { SAMPLE_INSTRUMENTS: [] };
    if (id === '../../lib/marketAdjustments') return adjustments;
    if (id === '../../lib/candlePaging.mjs') return paging;
    if (id === '../../lib/localDataService') return { readLocalDataJson: localRead };
    if (id === '../../lib/timeframeCatalog') return timeframes;
    if (id === '../../lib/timeframeAvailability') return timeframeAvailability;
    if (id === '../../lib/marketDataWriteGuard') return {};
    throw Error(`Unexpected dependency ${id}`);
  }, route);
  return { route, sqlite, writes };
}

const get = (route, query) => route.GET(new Request(`http://localhost/api/candles?${query}`));

test('coverage reads a single page, keeps market totals across filters, and prepares samples once', async t => {
  const localCalls = [];
  const { route, sqlite, writes } = fixture(t, async url => {
    localCalls.push(url);
    return { coverage: [{ id: '600519.SH' }], total: 3, summary: { barCount: 50, timeframes: ['1d', '1w'] } };
  });
  const insertInstrument = sqlite.prepare('INSERT INTO instruments VALUES (?, ?, ?, ?, ?, ?)');
  const insertCoverage = sqlite.prepare('INSERT INTO candle_coverage VALUES (?, ?, ?, ?, ?, ?, ?)');
  for (let index = 0; index < 21; index++) {
    const id = `US${String(index).padStart(2, '0')}`;
    insertInstrument.run(id, id, index === 1 ? 'Élise' : id, 'US', 'UTC', 2);
    insertCoverage.run(id, '1d', 100, 1, 100, 'all', 'alpaca');
    insertCoverage.run(id, '1d', 100, 1, 100, 'none', 'unadjusted');
  }
  insertCoverage.run('600519.SH', '1d', 99, 1, 99, 'qfq', 'sample');
  sqlite.exec("INSERT INTO instruments VALUES ('PAIR.FX', 'PAIR', 'Pair', 'FOREX', 'UTC', 5)");
  insertCoverage.run('PAIR.FX', '1m', 5, 1, 5, 'none', 'test');
  const read = async query => (await get(route, `coverage=1&${query}`)).json();
  const cn = await read('market=CN');
  assert.deepEqual(cn.coverage.map(row => row.id), ['600519.SH']);
  assert.deepEqual(writes, [], 'local coverage skips database preparation');
  const us = await read('market=US&pageSize=20&page=2');
  assert.deepEqual(us.coverage.map(row => row.id), ['US20']);
  assert.equal(us.total, 21);
  assert.deepEqual(us.summary, { barCount: 2100, timeframeCount: 1, hasNonSampleData: true });
  const searched = await read('market=US&q=' + encodeURIComponent('éli'));
  assert.deepEqual(searched.coverage.map(row => row.id), ['US01']);
  assert.equal(searched.total, 1);
  assert.deepEqual(searched.summary, us.summary);
  assert.deepEqual((await read('market=FX')).coverage.map(row => row.id), ['PAIR.FX']);
  const all = await read('pageSize=20');
  assert.equal(all.coverage.length, 20);
  assert.equal(all.total, 25);
  assert.equal(all.summary.barCount, 2155);
  assert.equal(localCalls.length, 2);
  assert.equal(writes.length, 1, 'only the preparation marker is written once');
});
test('actual candle API SQL pages latest-to-oldest without changing unpaged consumers', async t => {
  const { route } = fixture(t);
  const latest = await (await get(route, 'instrument=EURUSD.FX&limit=500')).json();
  assert.equal(latest.candles.length, 500);
  assert.equal(latest.candles[0].timestamp, 702);
  assert.equal(latest.hasBefore, true);
  const older = await (await get(route, 'instrument=EURUSD.FX&limit=500&before=702')).json();
  assert.deepEqual(older.candles.map(bar => bar.timestamp), Array.from({ length: 500 }, (_, i) => i + 202));
  const first = await (await get(route, 'instrument=EURUSD.FX&limit=500&before=202')).json();
  assert.equal(first.candles.length, 201);
  assert.equal(first.hasBefore, false);
  assert.equal((await (await get(route, 'instrument=EURUSD.FX')).json()).candles.length, 1201);
  assert.equal((await get(route, 'instrument=EURUSD.FX&limit=100000')).status, 400);
});

test('local service receives bounded cursors; an empty final page never switches to sample data', async t => {
  let received;
  const { route, sqlite } = fixture(t, async url => { received = url; return { instrument: { id: '600519.SH' }, candles: [], hasBefore: false }; });
  sqlite.exec("INSERT INTO candles VALUES ('600519.SH', '1d', 'qfq', 1, 10, 11, 9, 10, 100, 1000)");
  const page = await (await get(route, 'instrument=600519.SH&limit=500&before=100')).json();
  assert.match(received, /limit=500&before=100/);
  assert.deepEqual(page.candles, []);
  assert.equal(page.hasBefore, false);
});

test('an already running local service without paging still yields bounded client pages', async t => {
  const candles = Array.from({ length: 1201 }, (_, timestamp) => ({ timestamp }));
  const { route } = fixture(t, async () => ({ instrument: { id: '600519.SH' }, candles }));
  const page = await (await get(route, 'instrument=600519.SH&limit=500&before=800')).json();
  assert.equal(page.candles.length, 500);
  assert.equal(page.candles[0].timestamp, 300);
  assert.equal(page.candles.at(-1).timestamp, 799);
  assert.equal(page.hasBefore, true);
});
