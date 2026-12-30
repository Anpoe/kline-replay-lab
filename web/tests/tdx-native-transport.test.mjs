import assert from 'node:assert/strict';
import test from 'node:test';
import net from 'node:net';
import { deflateSync } from 'node:zlib';
import { setTimeout as wait } from 'node:timers/promises';
import { TdxCorporateActionsClient, buildTdxSecurityBarsRequest, buildTdxSecurityQuotesRequest, parseTdxSecurityBarsResponse, parseTdxSecurityQuotesResponse } from '../local-data/tdx-corporate-actions-client.mjs';

test('Beijing market 2 is distinct from Shenzhen and ETF snap prices are thousandths', () => {
  assert.equal(buildTdxSecurityBarsRequest('920001.BJ').readUInt16LE(12),2);
  assert.equal(buildTdxSecurityQuotesRequest(['920001.BJ'])[22],2);
  for (const [market,code,price] of [[2,'920001',39.71],[1,'510300',3.971],[0,'159915',3.971]]) {
    const packet = Buffer.alloc(62);
    packet.writeUInt16LE(1,2); packet[4]=market; packet.write(code,5,'ascii');
    packet[13]=0x80 | (3971 & 63); packet[14]=3971 >> 6;
    const [row] = parseTdxSecurityQuotesResponse(packet);
    assert.equal(row.instrumentId,`${code}.${['SZ','SH','BJ'][market]}`);
    assert.equal(row.price,price);
    assert.equal(row.lastClose,price);
  }
});

const body = Buffer.from('010039283501b4b6015414e401a032004911e1114e', 'hex');

test('historical daily packets reject dates which would silently roll into a later session',()=>{
  const packet=Buffer.from(body);
  for(const date of [20260229,20260431,20261301,20260001]){
    packet.writeUInt32LE(date,2);
    assert.throws(()=>parseTdxSecurityBarsResponse(packet),/日期无效/);
  }
  packet.writeUInt32LE(20240229,2);
  assert.equal(parseTdxSecurityBarsResponse(packet)[0].timestamp,Date.UTC(2024,1,29));
});

test('small fund volumes are decoded as whole lots without inverted exponents', async t => {
  const f = await fixture(t, ({socket,send,requests}) => {
    const packet=Buffer.from(body);
    packet.writeFloatLE([1,4,38][requests-1],packet.length-8);
    send(socket,packet);
  });
  for(const lots of [1,4,38]) assert.equal((await f.client.fetchDailyBars('160105.SZ',{assetType:'fund'}))[0].volume,lots);
});

test('binary32 historical totals preserve tiny lots, large ETF spacing and reject invalid values',()=>{
  const packet=Buffer.from(body);
  for(const lots of [0,1,3,10,38,16777216,43259112,43259116]){
    packet.writeFloatLE(lots,packet.length-8);
    packet.writeFloatLE(112.365,packet.length-4);
    const [bar]=parseTdxSecurityBarsResponse(packet);
    assert.equal(bar.volume,lots);assert.equal(bar.turnover,112.36);
  }
  for(const offset of [packet.length-8,packet.length-4])for(const invalid of [-1,Infinity,NaN]){
    const bad=Buffer.from(packet);bad.writeFloatLE(invalid,offset);
    assert.throws(()=>parseTdxSecurityBarsResponse(bad),/成交量额无效/);
  }
});

test('index history restores package volume units without changing stock wire units', async t => {
  const f = await fixture(t, ({socket,send,requests}) => send(socket, requests===1 ? body : Buffer.concat([body,Buffer.alloc(4)])));
  const [stock]=await f.client.fetchDailyBars('000001.SZ');
  const [index]=await f.client.fetchDailyBars('000001.SH',{assetType:'index'});
  assert.ok(stock.volume>0);
  assert.equal(index.volume,stock.volume*100);
});

test('two 20 03 frames stop retries without treating missing bars as a holiday', async t => {
  const f = await fixture(t, ({socket, send}) => send(socket, Buffer.from('2003', 'hex')));
  await assert.rejects(f.client.fetchDailyBars('000001.SH', { assetType: 'index', count: 64 }), { code:'TDX_INVALID_DAILY_RESPONSE' });
  assert.equal(f.requests(), 2);
});

test('one malformed reply can recover; a legitimate empty page stays empty', async t => {
  const f = await fixture(t, ({socket, send, requests}) => send(socket, [null, Buffer.from('2003','hex'), body, Buffer.alloc(2)][requests]));
  assert.equal((await f.client.fetchDailyBars('000001.SZ'))[0].close, 11.68);
  assert.deepEqual(await f.client.fetchDailyBars('000001.SZ'), []);
});

test('daily budget interrupts a stalled socket without reporting a user pause', async t => {
  const f = await fixture(t, () => {});
  f.client.dailyBudgetMs = 100;
  await assert.rejects(f.client.fetchDailyBars('000001.SZ'), /增量超时/);
});

async function fixture(t, onDaily) {
  const sockets = new Set();
  let connections = 0;
  let requests = 0;
  const send = async (socket, data, compressed = false) => {
    const payload = compressed ? deflateSync(data) : data;
    const header = Buffer.alloc(16);
    header.writeUInt16LE(payload.length, 12);
    header.writeUInt16LE(data.length, 14);
    // Exercise the real stream reader with a fragmented header and body.
    const response = Buffer.concat([header, payload]);
    for (const [start, end] of [[0, 7], [7, 19], [19, response.length]]) {
      if (socket.destroyed) return;
      socket.write(response.subarray(start, end));
      await wait(2);
    }
  };
  const server = net.createServer(socket => {
    connections += 1;
    sockets.add(socket);
    socket.on('error', () => {});
    socket.on('close', () => sockets.delete(socket));
    let incoming = Buffer.alloc(0);
    socket.on('data', chunk => {
      incoming = Buffer.concat([incoming, chunk]);
      while (incoming.length >= 10) {
        const length = incoming.readUInt16LE(6) + 10;
        if (incoming.length < length) return;
        const packet = incoming.subarray(0, length);
        incoming = incoming.subarray(length);
        if (packet.length === 38) {
          requests += 1;
          void onDaily({ socket, packet, requests, send });
        } else {
          void send(socket, Buffer.alloc(2));
        }
      }
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const client = new TdxCorporateActionsClient({ hosts: [['127.0.0.1', server.address().port]], timeoutMs: 150, retryDelayMs: 1 });
  t.after(async () => {
    client.close();
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
  });
  return { client, connections: () => connections, requests: () => requests };
}

test('native TDX TCP disconnect automatically reconnects and decodes fragmented compressed daily bars', async t => {
  const f = await fixture(t, async ({ socket, requests, send }) => {
    if (requests === 1) { socket.destroy(); return; }
    await send(socket, body, true);
  });
  const retries = [];
  const rows = await f.client.fetchDailyBars('000001.SZ', { onRetry: state => retries.push(state) });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].close, 11.68);
  assert.equal(rows[0].timestamp, Date.UTC(2026, 8, 21));
  assert.equal(f.connections(), 2);
  assert.equal(f.requests(), 2);
  assert.equal(retries.length, 1);
});

test('native TDX response timeout reconnects without publishing incomplete data', async t => {
  const f = await fixture(t, async ({ socket, requests, send }) => {
    if (requests === 1) return;
    await send(socket, body);
  });
  const rows = await f.client.fetchDailyBars('000001.SZ');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].close, 11.68);
  assert.equal(f.connections(), 2);
  assert.equal(f.requests(), 2);
});

test('native TDX abort closes an in-flight response and releases the queue for the next request', async t => {
  let received;
  const firstReceived = new Promise(resolve => { received = resolve; });
  const f = await fixture(t, async ({ socket, requests, send }) => {
    if (requests === 1) { received(); return; }
    await send(socket, body);
  });
  const controller = new AbortController();
  const pending = assert.rejects(f.client.fetchDailyBars('000001.SZ', { signal: controller.signal }), { name: 'AbortError' });
  await firstReceived;
  controller.abort();
  await pending;
  assert.equal((await f.client.fetchDailyBars('000002.SZ'))[0].instrumentId, '000002.SZ');
  assert.equal(f.connections(), 2);
  assert.equal(f.requests(), 2);
});
