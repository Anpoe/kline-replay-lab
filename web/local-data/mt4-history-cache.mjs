import { open, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { aggregateCandlesToTimeframe } from '../app/lib/timeframeAggregation.ts';

const HEADER_BYTES = 148;
const RECORD_BYTES = 60;
const CACHE_BATCH = 400;
const leaf = value => typeof value === 'string' && value && value !== '.' && value !== '..' && !/[\\/:*?"<>|\x00-\x1f]/.test(value);

export async function readMt4HistoryCache(directory, { server, symbol, timeframe, left, right }, limit = CACHE_BATCH) {
  if (!leaf(server) || !leaf(symbol)) return [];
  let file;
  try {
    file = await open(path.join(directory, 'history', server, `${symbol}${timeframe}.hst`), 'r');
    const header = Buffer.alloc(HEADER_BYTES);
    if ((await file.read(header, 0, header.length, 0)).bytesRead !== header.length) return [];
    const fileSymbol = header.toString('ascii', 68, 80).split('\0')[0];
    if (header.readInt32LE(0) !== 401 || fileSymbol !== symbol || header.readInt32LE(80) !== timeframe) return [];
    const rows = Math.floor(((await file.stat()).size - HEADER_BYTES) / RECORD_BYTES);

    async function lowerBound(timestamp) {
      let start = 0, end = rows;
      const recordTime = Buffer.alloc(8);
      while (start < end) {
        const index = (start + end) >>> 1;
        const { bytesRead } = await file.read(recordTime, 0, recordTime.length, HEADER_BYTES + index * RECORD_BYTES);
        if (bytesRead !== recordTime.length) throw new Error('Incomplete MT4 cache record');
        if (Number(recordTime.readBigInt64LE()) * 1000 < timestamp) start = index + 1;
        else end = index;
      }
      return start;
    }

    const end = await lowerBound(right);
    const first = Math.max(end - limit, await lowerBound(left + 1));
    if (end <= first) return [];
    const data = Buffer.alloc((end - first) * RECORD_BYTES);
    if ((await file.read(data, 0, data.length, HEADER_BYTES + first * RECORD_BYTES)).bytesRead !== data.length) return [];
    const bars = [];
    let previous = left;
    for (let offset = 0; offset < data.length; offset += RECORD_BYTES) {
      const timestamp = Number(data.readBigInt64LE(offset)) * 1000;
      const prices = [8, 16, 24, 32].map(index => data.readDoubleLE(offset + index));
      const [open, high, low, close] = prices;
      const volume = Number(data.readBigInt64LE(offset + 40));
      if (!Number.isSafeInteger(timestamp) || timestamp <= previous || timestamp >= right || !prices.every(price => Number.isFinite(price) && price >= 0)
        || low > Math.min(open, close) || high < Math.max(open, close) || !Number.isSafeInteger(volume) || volume < 0) return [];
      bars.push({ timestamp, open, high, low, close, volume });
      previous = timestamp;
    }
    return bars;
  } catch {
    // The terminal can rotate or rewrite its cache while it is being read.
    return [];
  } finally {
    await file?.close();
  }
}

export async function readMt4MinuteFallback(directory, { server, symbol, timeframe, left, right }, limit = CACHE_BATCH) {
  if (![5, 15, 30].includes(timeframe)) return [];
  const step = 60_000, width = timeframe * step;
  const end = Math.floor(right / width) * width;
  const minutes = await readMt4HistoryCache(directory, { server, symbol, timeframe: 1, left, right: end }, limit * timeframe);
  const complete = [];
  for (let i = 0; i + timeframe <= minutes.length; i++) {
    const open = minutes[i].timestamp;
    if (open % width || minutes[i + timeframe - 1].timestamp !== open + width - step) continue;
    const group = minutes.slice(i, i + timeframe);
    if (!group.every((bar, index) => bar.timestamp === open + index * step)) continue;
    complete.push(...group.map(bar => ({ ...bar, turnover: null })));
    i += timeframe - 1;
  }
  return aggregateCandlesToTimeframe(complete, `${timeframe}m`).map(({ timestamp, open, high, low, close, volume }) => ({ timestamp, open, high, low, close, volume }));
}

export async function mt4HistoryDirectories(configured, server) {
  if (!leaf(server)) return [];
  const root = process.platform === 'win32' && process.env.APPDATA ? path.join(process.env.APPDATA, 'MetaQuotes', 'Terminal') : null;
  const terminals = root ? await readdir(root, { withFileTypes: true }).catch(() => []) : [];
  const defaults = terminals.filter(entry => entry.isDirectory() && /^[a-f\d]{32}$/i.test(entry.name)).map(entry => path.join(root, entry.name));
  const candidates = [...new Set(configured ? [configured, ...defaults] : defaults)];
  const verified = await Promise.all(candidates.map(directory => stat(path.join(directory, 'history', server)).then(info => info.isDirectory(), () => false)));
  return candidates.filter((_, index) => verified[index]);
}

export async function loadMt4CachedBars(configured, activeServer, sources, range) {
  const directories = await mt4HistoryDirectories(configured, activeServer);
  const selected = new Map();
  for (const { accountKey, server } of sources) {
    for (const directory of directories) {
      const bars = await readMt4HistoryCache(directory, { ...range, server });
      for (const bar of bars) {
        if (!selected.has(bar.timestamp)) selected.set(bar.timestamp, { accountKey, bar });
      }
    }
  }
  const active = sources.find(source => source.server === activeServer);
  if (active) for (const directory of directories) {
    const bars = await readMt4MinuteFallback(directory, { ...range, server: activeServer });
    for (const bar of bars) {
      if (!selected.has(bar.timestamp)) selected.set(bar.timestamp, { accountKey: active.accountKey, bar });
    }
  }
  return [...selected.values()].sort((a, b) => a.bar.timestamp - b.bar.timestamp).slice(-CACHE_BATCH);
}
