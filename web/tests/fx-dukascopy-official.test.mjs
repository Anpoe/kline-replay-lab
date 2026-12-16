import assert from "node:assert/strict";
import test from "node:test";
import { compressSync } from "lzma-web/sync";
import {
  DUKASCOPY_WIDGET_CONFIG_URL,
  DukascopyOfficialClient,
  formatDukascopyCsv,
} from "../app/lib/fx/dukascopyOfficialClient.ts";

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const firstMinute = Date.UTC(2026, 0, 5);

test("reads the public BID archive with retry, preserving prices and volume and skipping closed minutes", async () => {
  const bytes = new Uint8Array(48);
  const records = new DataView(bytes.buffer);
  [0, 110000, 110000, 110000, 110000, 60, 110001, 110003, 110000, 110004].forEach((value, i) => {
    records.setUint32(i < 5 ? i * 4 : 24 + (i - 5) * 4, value);
  });
  records.setFloat32(44, 2.5);
  let attempts = 0;
  const client = new DukascopyOfficialClient({
    fetcher: async () => assert.fail("the widget should not be needed when the archive is available"),
    retryBaseDelayMs: 0,
    archiveFetcher: async (url) => {
      assert.equal(url, "https://www.dukascopy.com/datafeed/EURUSD/2026/00/05/BID_candles_min_1.bi5");
      if (++attempts === 1) return new Response(null, { status: 503 });
      return new Response(Uint8Array.from(compressSync(bytes, 1)));
    },
  });
  const result = await client.downloadAndParseCsv({ instrument: "EURUSD", start: "2026-01-05", end: "2026-01-05" });
  assert.equal(attempts, 2);
  assert.deepEqual(result.candles, [{ timestamp: firstMinute + 60_000, open: 1.10001, close: 1.10003,
    low: 1.1, high: 1.10004, volume: 2_500_000, turnover: null }]);
});

function instrumentPayload() {
  return {
    code: "EUR/USD",
    histories: [{ period: "MINUTE", from: firstMinute }],
  };
}

function candlePayload() {
  return {
    timestamp: firstMinute,
    shift: 1,
    multiplier: 0.0001,
    open: 1.1,
    high: 1.1,
    low: 1.1,
    close: 1.1,
    times: [0, 60_000, 240_000],
    opens: [0, 1, 1],
    highs: [5, 2, 1],
    lows: [-1, 0, -2],
    closes: [1, 0, -1],
    volumes: [1, 2, 3],
  };
}

test("official client resolves Jetta config, decodes delta candles, and reuses the CSV parser", async () => {
  const requested = [];
  const dataOrigins = [];
  const dataCaches = [];
  const fetcher = async (url, init) => {
    const parsed = new URL(url);
    requested.push(parsed.toString());
    if (parsed.pathname.startsWith("/v1/")) {
      dataOrigins.push(new Headers(init?.headers).get("origin"));
      dataCaches.push(init?.cache);
    }
    if (parsed.pathname === "/config.json") {
      return jsonResponse({ JETTA_SERVER_URL: "https://jetta.test.dukascopy.com" });
    }
    if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
    if (parsed.pathname === "/v1/candles/minute/EUR-USD/BID/2026/1/5") return jsonResponse(candlePayload());
    return jsonResponse({ error: "not found" }, 404);
  };

  const client = new DukascopyOfficialClient({ fetcher });
  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-05",
    end: "2026-01-05",
    timeframe: "1m",
  });

  assert.equal(requested[0], `${DUKASCOPY_WIDGET_CONFIG_URL}`);
  assert.equal(result.availableFrom, firstMinute);
  assert.equal(result.report.accepted, 3);
  assert.deepEqual(result.candles.map((candle) => candle.timestamp), [
    firstMinute,
    firstMinute + 60_000,
    firstMinute + 300_000,
  ]);
  assert.equal(result.candles[1].open, 1.1001);
  assert.equal(result.candles[0].volume, 1_000_000);
  assert.ok(dataOrigins.length >= 2);
  assert.ok(dataOrigins.every((origin) => origin === "https://widgets.dukascopy.com"));
  assert.ok(dataCaches.every((cache) => cache === "no-store"));
});

test("official client negotiates gzip explicitly when the runtime does not add Accept-Encoding", async () => {
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    maxAttempts: 1,
    fetcher: async (url, init) => {
      if (new URL(url).pathname.includes("/instruments/")) return jsonResponse(instrumentPayload());
      if (new Headers(init?.headers).get("accept-encoding") !== "gzip") {
        return jsonResponse({ error: "Too Many Requests" }, 429);
      }
      return jsonResponse(candlePayload());
    },
  });

  const result = await client.downloadAndParseCsv({ instrument: "EURUSD", start: "2026-01-05", end: "2026-01-05" });
  assert.equal(result.candles.length, 3);
});

test("official client uses the XAU-USD instrument path for gold", async () => {
  const requested = [];
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    fetcher: async (url) => {
      const parsed = new URL(url);
      requested.push(parsed.pathname);
      if (parsed.pathname === "/v1/instruments/XAU-USD") {
        return jsonResponse({ code: "XAU/USD", histories: [{ period: "MINUTE", from: firstMinute }] });
      }
      if (parsed.pathname === "/v1/candles/minute/XAU-USD/BID/2026/1/5") {
        return jsonResponse({ ...candlePayload(), multiplier: 0.01 });
      }
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "XAUUSD",
    start: "2026-01-05",
    end: "2026-01-05",
    timeframe: "1m",
  });

  assert.equal(result.report.accepted, 3);
  assert.ok(requested.includes("/v1/instruments/XAU-USD"));
  assert.ok(requested.includes("/v1/candles/minute/XAU-USD/BID/2026/1/5"));
});

test("official client prefers the canonical hyphenated FX path over a compact metadata code", async () => {
  const requested = [];
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    fetcher: async (url) => {
      const parsed = new URL(url);
      requested.push(parsed.pathname);
      if (parsed.pathname === "/v1/instruments/EUR-USD") {
        return jsonResponse({ code: "EURUSD", histories: [{ period: "MINUTE", from: firstMinute }] });
      }
      if (parsed.pathname === "/v1/candles/minute/EUR-USD/BID/2026/1/5") return jsonResponse(candlePayload());
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-05",
    end: "2026-01-05",
  });

  assert.equal(result.report.accepted, 3);
  assert.equal(requested.filter((path) => path.includes("/candles/"))[0], "/v1/candles/minute/EUR-USD/BID/2026/1/5");
});

test("official client reports an empty range instead of treating pre-history as a provider failure", async () => {
  const requested = [];
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    fetcher: async (url) => {
      const parsed = new URL(url);
      requested.push(parsed.pathname);
      if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2000-01-01",
    end: "2000-01-31",
    timeframe: "1m",
  });

  assert.equal(result.candles.length, 0);
  assert.equal(result.report.accepted, 0);
  assert.equal(result.availableFrom, firstMinute);
  assert.deepEqual(requested, ["/v1/instruments/EUR-USD"]);
});

test("official client treats a too-late final day as an empty range", async () => {
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    dailyConcurrency: 1,
    fetcher: async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
      if (parsed.pathname === "/v1/candles/minute/EUR-USD/BID/2026/1/5") return jsonResponse(candlePayload());
      if (parsed.pathname === "/v1/candles/minute/EUR-USD/BID/2026/1/6") {
        return jsonResponse({ error: "From time is too late" }, 400);
      }
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-05",
    end: "2026-01-06",
    timeframe: "1m",
  });

  assert.equal(result.report.accepted, 3);
  assert.equal(result.candles.length, 3);
});

test("official client skips the Saturday closure for FX without skipping Sunday open", async () => {
  const requested = [];
  const completed = [];
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    dailyConcurrency: 1,
    fetcher: async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
      if (parsed.pathname.startsWith("/v1/candles/minute/EUR-USD/BID/2026/1/")) {
        requested.push(parsed.pathname);
        const day = Number(parsed.pathname.split("/").at(-1));
        return jsonResponse({
          data: [{
            timestamp: Date.UTC(2026, 0, day),
            open: 1.1,
            high: 1.2,
            low: 1,
            close: 1.15,
            volume: 1,
          }],
        });
      }
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-09",
    end: "2026-01-11",
    onDayComplete: (done, total) => completed.push([done, total]),
  });

  assert.equal(result.candles.length, 2);
  assert.ok(requested.some((path) => path.endsWith("/9")));
  assert.ok(!requested.some((path) => path.endsWith("/10")));
  assert.ok(requested.some((path) => path.endsWith("/11")));
  assert.deepEqual(completed, [[1, 3], [2, 3], [3, 3]]);
});

test("formats the built-in adapter result as a normal CSV response", () => {
  const csv = formatDukascopyCsv([{
    timestamp: firstMinute,
    open: 1.1,
    high: 1.2,
    low: 1,
    close: 1.15,
    volume: null,
    turnover: null,
  }]);
  assert.equal(csv, "timestamp,open,high,low,close,volume\n1767571200000,1.1,1.2,1,1.15,\n");
});

test("official client prefers production when widget config advertises a test host", async () => {
  const requested = [];
  const client = new DukascopyOfficialClient({
    timeoutMs: 20,
    fetcher: async (url) => {
      const parsed = new URL(url);
      requested.push(parsed.toString());
      if (parsed.pathname === "/config.json") {
        return jsonResponse({ JETTA_SERVER_URL: "https://jetta.test.dukascopy.com" });
      }
      if (parsed.hostname === "jetta.test.dukascopy.com") throw new Error("Network connection lost.");
      if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
      if (parsed.pathname === "/v1/candles/minute/EUR-USD/BID/2026/1/5") return jsonResponse(candlePayload());
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-05",
    end: "2026-01-05",
  });

  assert.equal(result.report.accepted, 3);
  assert.ok(!requested.some((url) => url.includes("jetta.test.dukascopy.com/v1/instruments/EUR-USD")));
  assert.ok(requested.some((url) => url.includes("jetta.dukascopy.com/v1/instruments/EUR-USD")));
  assert.ok(requested.some((url) => url.includes("/v1/candles/minute/EUR-USD/BID/2026/1/5")));
});

test("official client automatically retries a transient daily download failure", async () => {
  let candleAttempts = 0;
  const candleOrigins = [];
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    maxAttempts: 2,
    retryBaseDelayMs: 0,
    dailyConcurrency: 1,
    fetcher: async (url, init) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
      if (parsed.pathname === "/v1/candles/minute/EUR-USD/BID/2026/1/5") {
        candleAttempts += 1;
        candleOrigins.push(new Headers(init?.headers).get("origin"));
        if (candleAttempts === 1) throw new Error("Network connection lost.");
        return jsonResponse(candlePayload());
      }
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-05",
    end: "2026-01-05",
  });

  assert.equal(candleAttempts, 2);
  assert.deepEqual(candleOrigins, [
    "https://widgets.dukascopy.com",
    "https://widgets.dukascopy.com",
  ]);
  assert.equal(result.report.accepted, 3);
});

test("official client retries empty accepted metadata and never reads histories from null", async () => {
  for (const symbol of ["EURUSD", "XAUUSD"]) {
    let attempts = 0;
    const client = new DukascopyOfficialClient({
      serverUrl: "https://jetta.dukascopy.com", maxAttempts: 2, retryBaseDelayMs: 0,
      fetcher: async () => ++attempts === 1
        ? new Response(null, { status: 202 })
        : jsonResponse(instrumentPayload()),
    });
    assert.equal(await client.getMinuteAvailability(symbol), firstMinute);
    assert.equal(attempts, 2);
  }
});

test("official client reports persistent empty or invalid metadata as a recoverable provider failure", async () => {
  for (const payload of [null, [], "", 1]) {
    const client = new DukascopyOfficialClient({
      serverUrl: "https://jetta.dukascopy.com", maxAttempts: 1,
      fetcher: async () => jsonResponse(payload),
    });
    await assert.rejects(() => client.getMinuteAvailability("EURUSD"), /数据.*(?:为空|无效|未就绪).*重试/);
  }
});

test("official client explains an upstream access challenge instead of treating it as missing history", async () => {
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com", maxAttempts: 1,
    fetcher: async () => new Response(null, { status: 202, headers: { "x-amzn-waf-action": "challenge" } }),
  });
  await assert.rejects(() => client.getMinuteAvailability("EURUSD"), /访问验证.*无法获取行情.*重试/);
});

test("an internal test host is skipped when production requires access verification", async () => {
  const counts = { primary: 0, fallback: 0 };
  const client = new DukascopyOfficialClient({
    maxAttempts: 2, retryBaseDelayMs: 0,
    fetcher: async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/config.json") return jsonResponse({ JETTA_SERVER_URL: "https://jetta.test.dukascopy.com" });
      if (parsed.hostname === "jetta.dukascopy.com") {
        counts.primary += 1;
        return new Response(null, { status: 202, headers: { "x-amzn-waf-action": "challenge" } });
      }
      counts.fallback += 1;
      throw new TypeError("fetch failed");
    },
  });
  await assert.rejects(() => client.getMinuteAvailability("EURUSD"), /访问验证.*重试/);
  assert.deepEqual(counts, { primary: 1, fallback: 0 });
});

test("official client falls back to production when an advertised public host stays empty", async () => {
  const requested = [];
  const client = new DukascopyOfficialClient({
    maxAttempts: 1,
    fetcher: async (url) => {
      requested.push(String(url));
      if (new URL(url).pathname === "/config.json") {
        return jsonResponse({ JETTA_SERVER_URL: "https://jetta.eu.dukascopy.com" });
      }
      if (new URL(url).hostname === "jetta.eu.dukascopy.com") return new Response(null, { status: 202 });
      return jsonResponse(instrumentPayload());
    },
  });
  assert.equal(await client.getMinuteAvailability("EURUSD"), firstMinute);
  assert.match(requested[1], /jetta\.eu\.dukascopy\.com/);
  assert.match(requested.at(-1), /jetta\.dukascopy\.com/);
});

test("official client never marks an empty accepted daily response as a completed day", async () => {
  let completed = 0;
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com", maxAttempts: 1,
    fetcher: async (url) => String(url).includes("/instruments/")
      ? jsonResponse(instrumentPayload()) : new Response(null, { status: 202 }),
  });
  await assert.rejects(() => client.downloadAndParseCsv({
    instrument: "EURUSD", start: "2026-01-05", end: "2026-01-05",
    onDayComplete: () => { completed += 1; },
  }), /数据.*重试/);
  assert.equal(completed, 0);
});

test("official client reuses successful instrument metadata across task chunks", async () => {
  let instrumentRequests = 0;
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    fetcher: async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/v1/instruments/EUR-USD") {
        instrumentRequests += 1;
        return jsonResponse(instrumentPayload());
      }
      if (parsed.pathname.startsWith("/v1/candles/minute/EUR-USD/BID/2026/1/")) {
        return jsonResponse(candlePayload());
      }
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  await client.downloadAndParseCsv({ instrument: "EURUSD", start: "2026-01-05", end: "2026-01-05" });
  await client.downloadAndParseCsv({ instrument: "EURUSD", start: "2026-01-06", end: "2026-01-06" });

  assert.equal(instrumentRequests, 1);
});

test("official client limits daily concurrency and keeps candles ordered", async () => {
  let activeDownloads = 0;
  let maximumActiveDownloads = 0;
  const client = new DukascopyOfficialClient({
    serverUrl: "https://jetta.dukascopy.com",
    dailyConcurrency: 2,
    fetcher: async (url) => {
      const parsed = new URL(url);
      if (parsed.pathname === "/v1/instruments/EUR-USD") return jsonResponse(instrumentPayload());
      if (parsed.pathname.startsWith("/v1/candles/minute/EUR-USD/BID/2026/1/")) {
        activeDownloads += 1;
        maximumActiveDownloads = Math.max(maximumActiveDownloads, activeDownloads);
        await new Promise((resolve) => setTimeout(resolve, parsed.pathname.endsWith("/5") ? 12 : 2));
        activeDownloads -= 1;
        const day = Number(parsed.pathname.split("/").at(-1));
        return jsonResponse({
          data: [{
            timestamp: Date.UTC(2026, 0, day),
            open: 1.1,
            high: 1.2,
            low: 1,
            close: 1.15,
            volume: 1,
          }],
        });
      }
      return jsonResponse({ error: "not found" }, 404);
    },
  });

  const result = await client.downloadAndParseCsv({
    instrument: "EURUSD",
    start: "2026-01-05",
    end: "2026-01-07",
  });

  assert.equal(maximumActiveDownloads, 2);
  assert.deepEqual(result.candles.map((candle) => candle.timestamp), [
    Date.UTC(2026, 0, 5),
    Date.UTC(2026, 0, 6),
    Date.UTC(2026, 0, 7),
  ]);
});
