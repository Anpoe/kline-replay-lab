const RECORD_SIZE = 32;

export function instrumentIdFromEntry(entryPath) {
  const normalized = entryPath.replaceAll("\\", "/").toLowerCase();
  const match = normalized.match(/(?:^|\/)(sh|sz|bj)(\d{6})\.day$/);
  if (!match) return null;
  return `${match[2]}.${match[1].toUpperCase()}`;
}

export function classifyTdxInstrument(instrumentId) {
  const [code, exchange = ""] = instrumentId.split(".");
  if (exchange === "SH") {
    if (code.startsWith("000")) return "index";
    if (/^(110|113)/.test(code)) return "convertible-bond";
    if (/^(5|51|56|58)/.test(code)) return "fund";
    if (/^(600|601|603|605|688|689)/.test(code)) return "stock";
  }
  if (exchange === "SZ") {
    if (code.startsWith("399")) return "index";
    if (/^(123|127|128)/.test(code)) return "convertible-bond";
    if (/^(15|16|18)/.test(code)) return "fund";
    if (/^(000|001|002|003|300|301|302)/.test(code)) return "stock";
  }
  if (exchange === "BJ") {
    if (code.startsWith('899')) return 'index';
    if (/^[489]/.test(code)) return "stock";
  }
  return "other";
}

export function cnPriceLimitRatio(instrumentId) {
  const normalized = String(instrumentId).toUpperCase();
  if (/^(?:688|689)\d{3}\.SH$/.test(normalized)) return 0.2;
  if (/^(?:300|301|302)\d{3}\.SZ$/.test(normalized)) return 0.2;
  if (/^[489]\d{5}\.BJ$/.test(normalized)) return 0.3;
  return 0.1;
}

export function fallbackInstrumentName(instrumentId, assetType = classifyTdxInstrument(instrumentId)) {
  const [code, exchange] = instrumentId.split(".");
  const exchangeName = { SH: "沪", SZ: "深", BJ: "北" }[exchange] ?? exchange;
  const typeName = {
    stock: "股票",
    index: "指数",
    fund: "基金",
    "convertible-bond": "可转债",
    other: "证券",
  }[assetType];
  return `${exchangeName}${typeName} ${code}`;
}

function validRecord(date, open, high, low, close) {
  const year = Math.trunc(date / 10000);
  const month = Math.trunc((date % 10000) / 100);
  const day = date % 100;
  return (
    year >= 1990 &&
    year <= 2100 &&
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    open > 0 &&
    high >= Math.max(open, close) &&
    low > 0 &&
    low <= Math.min(open, close)
  );
}

// ETF eligibility is narrower than the exchange fund price format.
export function isEtfDay(id = '') {
  return /^(?:5[168]\d{4}\.SH|159\d{3}\.SZ)$/.test(id);
}

import { usesFundTicks } from '../app/lib/cnObservationRules.ts';
export { usesFundTicks };

export function parseTdxDayBuffer(buffer, options = {}) {
  const scale = usesFundTicks(options.instrumentId) ? 1000 : 100;
  const startTimestamp = Number(options.startTimestamp ?? Number.NEGATIVE_INFINITY);
  const endTimestamp = Number(options.endTimestamp ?? Number.POSITIVE_INFINITY);
  const bars = [];
  const completeLength = buffer.length - (buffer.length % RECORD_SIZE);
  for (let offset = 0; offset < completeLength; offset += RECORD_SIZE) {
    const date = buffer.readInt32LE(offset);
    const openRaw = buffer.readInt32LE(offset + 4);
    const highRaw = buffer.readInt32LE(offset + 8);
    const lowRaw = buffer.readInt32LE(offset + 12);
    const closeRaw = buffer.readInt32LE(offset + 16);
    if (!validRecord(date, openRaw, highRaw, lowRaw, closeRaw)) continue;
    const year = Math.trunc(date / 10000);
    const month = Math.trunc((date % 10000) / 100);
    const day = date % 100;
    const timestamp = Date.UTC(year, month - 1, day);
    // Date.UTC rolls invalid dates into the next month. A bad record must
    // never overwrite a genuine March 1st or May 1st bar.
    if (day > 28 && new Date(timestamp).getUTCDate() !== day) continue;
    if (timestamp < startTimestamp || timestamp > endTimestamp) continue;
    let volume = buffer.readUInt32LE(offset + 24);
    const turnover = Number(buffer.readFloatLE(offset + 20).toFixed(2));
    // A 32-bit quantity cannot hold some ETF sessions. Only infer lots when
    // the implied price is in range AND the share count would overflow uint32.
    if (scale === 1000 && volume * 100 > 0xffffffff && turnover > 0) {
      const implied = turnover / (volume * 100);
      if (implied >= lowRaw / scale - 0.001 && implied <= highRaw / scale + 0.001) volume *= 100;
    }
    bars.push({
      ...(options.includeOffset ? { offset } : {}),
      timestamp,
      open: openRaw / scale,
      high: highRaw / scale,
      low: lowRaw / scale,
      close: closeRaw / scale,
      turnover,
      volume,
    });
  }
  // Some vendor packages contain an exact duplicate record or a late-added
  // record out of order. Keep one canonical bar per session so coverage,
  // chart merges and rolling indicators do not count the same day twice.
  const canonical = new Map();
  for (const bar of bars) canonical.set(bar.timestamp, bar);
  return [...canonical.values()].sort((left, right) => left.timestamp - right.timestamp);
}

function isoWeekKey(timestamp) {
  const date = new Date(timestamp);
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const yearStart = Date.UTC(date.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86400000 + 1) / 7);
  return `${date.getUTCFullYear()}-${String(week).padStart(2, "0")}`;
}

export function aggregateWeekly(bars) {
  const weekly = [];
  let activeKey = "";
  let current = null;
  for (const bar of bars) {
    const key = isoWeekKey(bar.timestamp);
    if (key !== activeKey) {
      if (current) weekly.push(current);
      activeKey = key;
      current = { ...bar };
      continue;
    }
    current.high = Math.max(current.high, bar.high);
    current.low = Math.min(current.low, bar.low);
    current.close = bar.close;
    current.volume = Number(current.volume ?? 0) + Number(bar.volume ?? 0);
    current.turnover = Number(current.turnover ?? 0) + Number(bar.turnover ?? 0);
  }
  if (current) weekly.push(current);
  return weekly;
}

function monthKey(timestamp) {
  const date = new Date(timestamp);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function aggregateMonthly(bars) {
  const monthly = [];
  let activeKey = "";
  let current = null;
  for (const bar of bars) {
    const key = monthKey(bar.timestamp);
    if (key !== activeKey) {
      if (current) monthly.push(current);
      activeKey = key;
      current = { ...bar };
      continue;
    }
    current.high = Math.max(current.high, bar.high);
    current.low = Math.min(current.low, bar.low);
    current.close = bar.close;
    current.volume = Number(current.volume ?? 0) + Number(bar.volume ?? 0);
    current.turnover = Number(current.turnover ?? 0) + Number(bar.turnover ?? 0);
  }
  if (current) monthly.push(current);
  return monthly;
}

export const TDX_DAY_RECORD_SIZE = RECORD_SIZE;
