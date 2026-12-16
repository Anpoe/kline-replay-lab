import { decompressSync } from "lzma-web/decompress";
import type { FxCandle } from "./dukascopyCsv.ts";

const PRICE_DIVISORS: Readonly<Record<string, number>> = {
  EURUSD: 100_000, GBPUSD: 100_000, USDJPY: 1_000, AUDUSD: 100_000,
  USDCAD: 100_000, USDCHF: 100_000, XAUUSD: 1_000,
};
const RECORD_BYTES = 24;
const MAX_RECORDS = 1_440;

export function minuteArchiveUrl(instrument: string, day: number, side: "BID" | "ASK") {
  const symbol = instrument.toUpperCase().replace(/[-/]/g, "");
  const divisor = Object.hasOwn(PRICE_DIVISORS, symbol) ? PRICE_DIVISORS[symbol] : undefined;
  if (!divisor) return null;
  const date = new Date(day);
  const month = String(date.getUTCMonth()).padStart(2, "0");
  const dayOfMonth = String(date.getUTCDate()).padStart(2, "0");
  return {
    url: `https://www.dukascopy.com/datafeed/${symbol}/${date.getUTCFullYear()}/${month}/${dayOfMonth}/${side}_candles_min_1.bi5`,
    divisor,
  };
}

export function decodeMinuteArchive(bytes: Uint8Array, day: number, divisor: number): FxCandle[] {
  if (bytes.length === 0) return [];
  if (bytes.length < 13 || bytes.length > 128 * 1024) throw new Error("Dukascopy 分钟文件大小无效");
  const header = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size = header.getUint32(5, true);
  if (header.getUint32(9, true) !== 0 || size > MAX_RECORDS * RECORD_BYTES || size % RECORD_BYTES !== 0) {
    throw new Error("Dukascopy 分钟文件格式无效");
  }
  const decoded = decompressSync(bytes);
  if (typeof decoded === "string" || decoded.length !== size) throw new Error("Dukascopy 分钟文件解压长度不一致");
  const records = new DataView(decoded.buffer, decoded.byteOffset, decoded.byteLength);
  const candles: FxCandle[] = [];
  let previous = -1;
  for (let offset = 0; offset < decoded.byteLength; offset += RECORD_BYTES) {
    const seconds = records.getUint32(offset);
    const volume = records.getFloat32(offset + 20);
    if (seconds <= previous || seconds >= 86_400 || seconds % 60 !== 0 || !Number.isFinite(volume) || volume < 0) {
      throw new Error("Dukascopy 分钟文件包含无效记录");
    }
    previous = seconds;
    const open = records.getUint32(offset + 4);
    const close = records.getUint32(offset + 8);
    const low = records.getUint32(offset + 12);
    const high = records.getUint32(offset + 16);
    // The archive fills closed minutes with a flat, zero-volume price.
    if (volume === 0 && open === close && open === low && open === high) continue;
    candles.push({ timestamp: day + seconds * 1000, open: open / divisor, close: close / divisor,
      low: low / divisor, high: high / divisor, volume: Math.round(volume * 1_000_000), turnover: null });
  }
  return candles;
}
