import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import http from "node:http";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Mt4Bridge } from "../local-data/mt4-bridge.mjs";
import { handleMt4Request, startMt4TerminalServer } from "../local-data/mt4-http.mjs";
import { readFileSync } from "node:fs";
import ts from "typescript";

const configuredFixture = (ea, token) => Buffer.from(`${ea} ${createHash("sha256").update(token).digest("hex")}`);

async function serverFixture(t, { native = false } = {}) {
  const root = await mkdtemp(path.join(os.tmpdir(), "kline-mt4-http-"));
  const bridge = await new Mt4Bridge({ root, buildEa: native ? undefined : async ({ ea }, token) => configuredFixture(ea, token) }).init();
  const server = http.createServer(async (request, response) => {
    if (!await handleMt4Request(bridge, request, response)) { response.writeHead(404); response.end(); }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(async () => { await new Promise(resolve => server.close(resolve)); await rm(root, { recursive: true, force: true }); });
  return { root, bridge, origin: `http://127.0.0.1:${server.address().port}`, headers: { "x-kline-mt4-session": bridge.uiSession } };
}

async function mt4Folder(root, { portable = false } = {}) {
  const directory = path.join(root, "测试 MT4 数据");
  const experts = path.join(directory, "MQL4", "Experts");
  const presets = path.join(directory, "MQL4", "Presets");
  await Promise.all([mkdir(experts, { recursive: true }), mkdir(path.join(directory, "config"), { recursive: true })]);
  await writeFile(path.join(directory, portable ? "terminal.exe" : "origin.txt"), "isolated fixture");
  return { directory, experts, presets };
}

const installRequest = (fixture, directory, edition = "panel", headers = fixture.headers) => fetch(`${fixture.origin}/mt4/ui`, {
  method: "POST", headers, body: JSON.stringify({ action: "install", directory, edition }),
});

test("first-use installation verifies the folder, pairs once and writes the configured EA and safe preset", async t => {
  const f = await serverFixture(t);
  const { directory, experts, presets } = await mt4Folder(f.root);
  assert.equal((await installRequest(f, directory, "panel", {})).status, 401);
  assert.equal((await installRequest(f, directory, "panel", { ...f.headers, origin: "https://example.org" })).status, 403);
  assert.equal((await installRequest(f, experts)).status, 400);
  assert.equal((await installRequest(f, directory, "../other")).status, 400);
  assert.equal(f.bridge.status().paired, false);
  assert.deepEqual(await readdir(experts), []);
  const response = await installRequest(f, `"${directory}"`);
  assert.equal(response.status, 200);
  const status = await response.json();
  assert.equal(status.paired, true);
  assert.equal(status.enabled, false);
  assert.equal(status.token, undefined);
  assert.equal(status.installerVersion, 2);
  assert.equal(status.installation.edition, "panel");
  assert.equal(status.installation.changed, true);
  assert.equal(status.installation.backupDirectory, "");
  assert.deepEqual(await readFile(path.join(experts, "BatchOrderPanelEA.ex4")), configuredFixture("BatchOrderPanelEA.ex4", f.bridge.state.token));
  const preset = await readFile(path.join(presets, "KLineTrainingCamp.set"), "utf8");
  assert.match(preset, /InpAllowReal=false/);
  const restarted = await new Mt4Bridge({ root: f.root }).init();
  assert.ok(preset.includes(`InpPairToken=${restarted.state.token}\r\n`));
  assert.equal(preset, await (await fetch(`${f.origin}/mt4/config`, { headers: f.headers })).text());
});

test("updates back up changed files, keep other EAs and repeat without rewriting", async t => {
  const f = await serverFixture(t);
  const { directory, experts, presets } = await mt4Folder(f.root, { portable: true });
  await mkdir(presets);
  await writeFile(path.join(experts, "KLineTradeBridge.ex4"), "previous EA");
  await writeFile(path.join(experts, "OtherEA.ex4"), "other EA");
  await writeFile(path.join(presets, "KLineTrainingCamp.set"), "previous preset");
  const [first, second] = await Promise.all([installRequest(f, directory, "bridge"), installRequest(f, directory, "bridge")]);
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  const receipts = await Promise.all([first.json(), second.json()]);
  const updated = receipts.find(result => result.installation.changed).installation;
  assert.equal(receipts.filter(result => result.installation.changed).length, 1);
  assert.equal(await readFile(path.join(updated.backupDirectory, "KLineTradeBridge.ex4"), "utf8"), "previous EA");
  assert.equal(await readFile(path.join(updated.backupDirectory, "KLineTrainingCamp.set"), "utf8"), "previous preset");
  assert.deepEqual(await readFile(path.join(experts, "KLineTradeBridge.ex4")), configuredFixture("KLineTradeBridge.ex4", f.bridge.state.token));
  assert.equal(await readFile(path.join(experts, "OtherEA.ex4"), "utf8"), "other EA");
  assert.deepEqual(await readdir(path.join(directory, "KLineBackups")), [path.basename(updated.backupDirectory)]);
});

test("authenticated download returns the configured EA as a private attachment and follows new pairing", async t => {
  const f = await serverFixture(t);
  const { directory, experts } = await mt4Folder(f.root);
  const download = (headers = f.headers) => fetch(`${f.origin}/mt4/ui`, {
    method: "POST", headers, body: JSON.stringify({ action: "download-ea", directory, edition: "bridge" }),
  });
  assert.equal((await download({})).status, 401);
  assert.equal((await download({ ...f.headers, origin: "https://example.org" })).status, 403);
  const first = await download();
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "no-store");
  assert.equal(first.headers.get("content-type"), "application/octet-stream");
  assert.equal(first.headers.get("content-disposition"), 'attachment; filename="KLineTradeBridge.ex4"');
  const executable = Buffer.from(await first.arrayBuffer());
  assert.deepEqual(executable, configuredFixture("KLineTradeBridge.ex4", f.bridge.state.token));
  assert.deepEqual(await readdir(experts), []);
  await installRequest(f, directory, "bridge");
  assert.deepEqual(await readFile(path.join(experts, "KLineTradeBridge.ex4")), executable);
  await f.bridge.ui({ action: "reset-pairing" });
  assert.notDeepEqual(Buffer.from(await (await download()).arrayBuffer()), executable);
});

test("missing MT4 compiler leaves existing EA files intact and reports recovery", async t => {
  const f = await serverFixture(t, { native: true });
  const { directory, experts } = await mt4Folder(f.root);
  await writeFile(path.join(experts, "BatchOrderPanelEA.ex4"), "existing EA");
  const response = await installRequest(f, directory);
  assert.equal(response.status, 409);
  assert.match((await response.json()).error, /MetaEditor|Windows/);
  assert.equal(await readFile(path.join(experts, "BatchOrderPanelEA.ex4"), "utf8"), "existing EA");
});

test("installation is blocked during trading and refuses redirected MT4 subfolders", async t => {
  const f = await serverFixture(t);
  const { directory, experts, presets } = await mt4Folder(f.root);
  f.bridge.enabled = true;
  const active = await installRequest(f, directory);
  assert.equal(active.status, 409);
  assert.match((await active.json()).error, /暂停/);
  assert.equal(f.bridge.status().paired, false);
  f.bridge.enabled = false;
  f.bridge.state.commands.push({ id: "uncertain", status: "unknown" });
  const unresolved = await installRequest(f, directory);
  assert.equal(unresolved.status, 409);
  assert.match((await unresolved.json()).error, /核对/);
  f.bridge.state.commands.pop();
  const outside = await mkdtemp(path.join(f.root, "outside-"));
  await symlink(outside, presets, process.platform === "win32" ? "junction" : "dir");
  assert.equal((await installRequest(f, directory)).status, 400);
  assert.deepEqual(await readdir(outside), []);
  assert.deepEqual(await readdir(experts), []);
});
test("local service isolates MT4 from browser origins and invalid hosts", async t => {
  const { origin, headers: authorized } = await serverFixture(t);
  assert.equal((await fetch(`${origin}/mt4/status`, { headers: authorized })).status, 200);
  for (const headers of [{ origin: "https://evil.test" }, { "sec-fetch-site": "cross-site" }, { host: "evil.test" }]) {
    const status = await new Promise((resolve, reject) => {
      const request = http.get(`${origin}/mt4/status`, { headers: { ...authorized, ...headers } }, response => { response.resume(); resolve(response.statusCode); });
      request.on("error", reject);
    });
    assert.equal(status, 403, JSON.stringify(headers));
  }
  assert.equal((await fetch(`${origin}/mt4/status`, { method: "OPTIONS", headers: authorized })).status, 404);
  assert.equal((await fetch(`${origin}/mt4/status`)).status, 401);
  assert.equal((await fetch(`${origin}/mt4/browser-session`, { headers: { origin: "https://evil.test" } })).status, 403);
  const session = await fetch(`${origin}/mt4/browser-session`, { headers: { origin: "http://127.0.0.1:3101" } });
  assert.equal(session.headers.get("access-control-allow-origin"), "http://127.0.0.1:3101");
  assert.deepEqual(await session.json(), { token: authorized["x-kline-mt4-session"] });
});

test("receipt wait uses the existing authenticated status endpoint", async t => {
  const { origin, headers } = await serverFixture(t);
  const knownId = "11111111-1111-4111-8111-111111111111";
  assert.equal((await fetch(`${origin}/mt4/status?waitFor=${knownId}`)).status, 401);
  assert.equal((await fetch(`${origin}/mt4/status?waitFor=invalid`, { headers })).status, 400);
  const response = await fetch(`${origin}/mt4/status?waitFor=${knownId}`, { headers });
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).commands, []);
});
test("first-use config uses standard HTTP for MT4 and keeps real trading off", async t => {
  const { origin, headers } = await serverFixture(t);
  assert.equal((await fetch(`${origin}/mt4/config`, { headers })).status, 409);
  const pair = await (await fetch(`${origin}/mt4/ui`, { headers, method: "POST", body: JSON.stringify({ action: "pair" }) })).json();
  assert.equal(pair.token.length, 48);
  const config = await (await fetch(`${origin}/mt4/config`, { headers })).text();
  assert.match(config, /^InpBridgeUrl=http:\/\/127\.0\.0\.1\/mt4\/terminal\r\n/);
  assert.match(config, /InpAllowReal=false/);
  const status = await (await fetch(`${origin}/mt4/status`, { headers })).json();
  assert.equal(status.token, undefined);
  assert.equal((await fetch(`${origin}/mt4/terminal`, { method: "POST", body: "{}" })).status, 401);
});
test("terminal receiver shares the bridge and exposes only the terminal endpoint", async t => {
  const { bridge, headers } = await serverFixture(t);
  const receiver = await startMt4TerminalServer(bridge, { port: 0 });
  t.after(() => new Promise(resolve => receiver.close(resolve)));
  const origin = `http://127.0.0.1:${receiver.address().port}`;
  assert.equal((await fetch(`${origin}/mt4/status`, { headers })).status, 404);
  assert.equal((await fetch(`${origin}/mt4/browser-session`, { headers: { origin: "http://127.0.0.1:3101" } })).status, 404);
  assert.equal((await fetch(`${origin}/mt4/terminal`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${origin}/mt4/terminal`, { method: "GET" })).status, 404);
  assert.equal(bridge.transportError, "");
  const pair = await bridge.ui({ action: "pair" });
  const now = Math.floor(Date.now() / 1000);
  const snapshot = { commandPollVersion: 1, protocolVersion: 1, sessionId: "receiver-test", capturedAt: now,
    account: { login: "12345", server: "Test-Demo", mode: "demo", currency: "USD", balance: 1000, equity: 1000,
      margin: 0, freeMargin: 1000, profit: 0, connected: true, tradeAllowed: true, allowReal: false },
    symbols: [{ symbol: "EURUSD", digits: 5, point: 0.00001, bid: 1.1, ask: 1.1002, quoteTime: now,
      minLot: 0.01, maxLot: 100, lotStep: 0.01, contractSize: 100000, tickValue: 1, tickSize: 0.00001, stopLevel: 0, freezeLevel: 0, tradeAllowed: true }],
    orders: [], history: [], chart: { symbol: "EURUSD", timeframe: 5, bars: [] }, receipts: [] };
  const connected = await fetch(`${origin}/mt4/terminal`, { method: "POST", headers: { authorization: `Bearer ${pair.token}`, "content-type": "application/json" }, body: JSON.stringify(snapshot) });
  assert.equal(connected.status, 200);
  assert.equal((await connected.json()).wire, "");
  const fast = await fetch(origin+"/mt4/execution", {method:"POST",headers:{authorization:"Bearer "+pair.token,"content-type":"application/json"},body:JSON.stringify(snapshot)});
  assert.equal(fast.status,200);assert.equal((await fast.json()).fastPollMs,200);
  assert.equal((await fetch(origin+"/mt4/execution", {method:"POST",body:"{}"})).status,401);
  assert.equal((await fetch(origin+"/mt4/execution", {method:"POST",headers:{origin:"https://evil.test",authorization:"Bearer "+pair.token},body:JSON.stringify(snapshot)})).status,403);
  assert.equal(bridge.status().connection, "connected");
  assert.equal(bridge.status().enabled, false);
});
test("occupied terminal port produces a recoverable connection error", async t => {
  const { bridge } = await serverFixture(t);
  const occupied = http.createServer();
  await new Promise(resolve => occupied.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => occupied.close(resolve)));
  await assert.rejects(() => startMt4TerminalServer(bridge, { port: occupied.address().port }), /EADDRINUSE/);
  assert.match(bridge.status().transportError, /占用/);
});
const routeSource = ts.transpileModule(readFileSync(new URL("../app/api/mt4/route.ts", import.meta.url), "utf8"),
  { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
function routeFixture() {
  const calls = []; const route = {};
  new Function("require", "exports", routeSource)(() => ({ fetchLocalData: async (path, init) => {
    calls.push({ path, init });
    if (init?.body && JSON.parse(init.body).action === "download-ea") return new Response(Buffer.from("fixture EA"), {
      headers: { "content-disposition": 'attachment; filename="BatchOrderPanelEA.ex4"' },
    });
    return path === "/mt4/config" ? new Response("InpAllowReal=false") : Response.json({ protocolVersion: 1, token: "secret", paired: true });
  } }), route);
  return { route, calls };
}
test("Web gateway rejects cross-origin and remote requests before proxying", async () => {
  const { route, calls } = routeFixture();
  for (const request of [new Request("http://example.test/api/mt4"), new Request("http://localhost:3101/api/mt4", { headers: { origin: "https://evil.test" } }),
    new Request("http://localhost:3101/api/mt4", { headers: { "sec-fetch-site": "cross-site" } }), new Request("http://localhost:3101/api/mt4", { method: "POST", body: '{"action":"pause"}' })]) {
    assert.equal((await (request.method === "POST" ? route.POST(request) : route.GET(request))).status, 403);
  }
  assert.equal(calls.length, 0);
});
test("Web gateway preserves the configured EA attachment and private response headers", async () => {
  const { route, calls } = routeFixture();
  const url = "http://127.0.0.1:3101/api/mt4";
  const body = JSON.stringify({ action: "download-ea", directory: "C:\\MT4", edition: "panel" });
  const headers = { origin: "http://127.0.0.1:3101", "content-type": "application/json", "x-kline-mt4-session": "a".repeat(48) };
  assert.equal((await route.POST(new Request(url, { method: "POST", headers: { ...headers, origin: "https://example.org" }, body }))).status, 403);
  const result = await route.POST(new Request(url, { method: "POST", headers, body }));
  assert.equal(result.status, 200);
  assert.equal(result.headers.get("content-type"), "application/octet-stream");
  assert.equal(result.headers.get("content-disposition"), 'attachment; filename="BatchOrderPanelEA.ex4"');
  assert.equal(result.headers.get("cache-control"), "no-store");
  assert.equal(await result.text(), "fixture EA");
  assert.deepEqual(calls.map(call => call.path), ["/mt4/ui"]);
});
test("Web gateway removes pairing token and downloads config without caching", async () => {
  const { route, calls } = routeFixture();
  const headers = { origin: "http://localhost:3101", "content-type": "application/json", "x-kline-mt4-session": "a".repeat(48) };
  const result = await route.POST(new Request("http://localhost:3101/api/mt4", { method: "POST", headers, body: '{"action":"pair"}' }));
  assert.equal(result.status, 200); assert.equal((await result.json()).token, undefined);
  const config = await route.GET(new Request("http://localhost:3101/api/mt4?action=config", { headers }));
  assert.match(config.headers.get("content-disposition"), /KLineTradeBridge.set/);
  assert.equal(config.headers.get("cache-control"), "no-store"); assert.equal(await config.text(), "InpAllowReal=false");
  assert.deepEqual(calls.map(c => c.path), ["/mt4/ui", "/mt4/config"]);
});
test("Web gateway validates operation and body before forwarding", async () => {
  const { route, calls } = routeFixture();
  for (const body of ["null", "[1]", "not-json", '{"action":"terminal"}', "a".repeat(16385)]) {
    const result = await route.POST(new Request("http://127.0.0.1:3101/api/mt4", { method: "POST", headers: { "x-kline-mt4": "1" }, body }));
    assert.ok([400, 413].includes(result.status));
  }
  assert.equal(calls.length, 0);
});
test("Web requests without the local browser session cannot read or mutate MT4", async () => {
  const { route, calls } = routeFixture();
  assert.equal((await route.GET(new Request("http://127.0.0.1:3101/api/mt4"))).status, 401);
  assert.equal((await route.POST(new Request("http://127.0.0.1:3101/api/mt4", { method: "POST", headers: { "x-kline-mt4": "1" }, body: '{"action":"pause"}' }))).status, 401);
  assert.equal(calls.length, 0);
});
