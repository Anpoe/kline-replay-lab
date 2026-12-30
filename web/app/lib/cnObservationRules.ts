// Pure rules shared by chart, watchlist and local scanner. No I/O or execution state.
export function usesFundTicks(id = '') {
  return /^(?:5[012368]\d{4}\.SH|551\d{3}\.SH|1[568]\d{4}\.SZ)$/.test(id);
}
type Tail = { timestamp: number; close: number };
type Snapshot = { timestamp: number; previousSession?: number; previousClose: number; cashDividend?: number; stale?: boolean };
export function snapshotJoin(last: Tail | undefined, quote: Snapshot | undefined) {
  if (!last || !quote || quote.stale) return 'missing';
  if (last.timestamp >= quote.timestamp) return last.timestamp === quote.timestamp ? 'formal' : 'older';
  if (quote.previousSession ? last.timestamp !== quote.previousSession : quote.timestamp - last.timestamp > 4 * 86400000) return 'date';
  // An ex-date reference is not an adjusted historical close. Never silently
  // rebase a historical series solely because the quote has a different reference.
  const cash = quote.cashDividend ?? 0;
  if (!Number.isFinite(quote.previousClose) || !(quote.previousClose > 0) || !Number.isFinite(cash) || cash < 0 || Math.abs(last.close - cash - quote.previousClose) > (cash ? 0.005001 : 0.011)) return 'reference';
  return 'append';
}
