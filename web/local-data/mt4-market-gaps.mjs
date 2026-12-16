import { mt4PeriodEnd } from '../app/lib/mt4History.mjs';

const MAX_GAPS = 256;
const RETRY_MS = 60_000;
const RECHECK_MS = 30 * 60_000;
const RANGE_BARS = 360;

export class Mt4MarketGaps {
  gaps = new Map();

  observe(accountKey, symbol, timeframe, timestamps, now) {
    const scope = JSON.stringify([accountKey, symbol, timeframe]);
    const existing = (this.gaps.get(scope) ?? []).filter(gap => !gap.checkedUntil || gap.checkedUntil > now);
    for (let index = 1; index < timestamps.length; index++) {
      const left = timestamps[index - 1], right = timestamps[index];
      if (mt4PeriodEnd(left, timeframe) >= right) continue;
      if (existing.some(gap => gap.left <= left && gap.right >= right)) continue;
      existing.push({ accountKey, symbol, timeframe, left, right, cursor: right, rangeCursor: right, retryAt: 0, checkedUntil: 0, cacheCursor: right, cacheRetryAt: 0 });
    }
    if (!existing.length) {
      this.gaps.delete(scope);
      return;
    }
    this.gaps.set(scope, existing);
    const all = [...this.gaps.values()].flat();
    if (all.length <= MAX_GAPS) return;
    const retained = new Set(all.sort((a, b) => (b.right - b.left) - (a.right - a.left)).slice(0, MAX_GAPS));
    for (const [key, gaps] of this.gaps) {
      const keep = gaps.filter(gap => retained.has(gap));
      if (keep.length) this.gaps.set(key, keep);
      else this.gaps.delete(key);
    }
  }

  next(accountKey, symbols, now, cursor = 'cursor') {
    const available = new Set(symbols.map(instrument => instrument.symbol));
    let next = null;
    for (const gaps of this.gaps.values()) {
      for (const gap of gaps) {
        if (gap.accountKey !== accountKey || !available.has(gap.symbol)) continue;
        if (cursor === 'cacheCursor' ? !gap.cacheCursor || gap.cacheRetryAt > now : gap.checkedUntil || gap.retryAt > now) continue;
        if (!next || gap[cursor] - gap.left > next[cursor] - next.left) next = gap;
      }
    }
    return next;
  }

  range(gap) {
    const before = Math.floor(gap.rangeCursor / 1000);
    return { from: Math.max(Math.floor(gap.left / 1000) + 1, before - gap.timeframe * 60 * RANGE_BARS), before };
  }

  advanceRange(gap, from, now, read) {
    gap.rangeIncomplete ||= !read;
    if (from > Math.floor(gap.left / 1000) + 1) {
      gap.rangeCursor = from * 1000;
    } else if (gap.rangeIncomplete) {
      gap.rangeCursor = gap.right;
      gap.rangeIncomplete = false;
      gap.retryAt = now + RETRY_MS;
    } else {
      gap.checkedUntil = now + RECHECK_MS;
    }
  }

  advanceCache(gap, oldest, now) {
    if (oldest == null) gap.cacheRetryAt = now + RETRY_MS;
    else gap.cacheCursor = oldest > mt4PeriodEnd(gap.left, gap.timeframe) ? oldest : 0;
  }

  advance(gap, oldest, now) {
    if (oldest == null || oldest >= gap.cursor) {
      gap.retryAt = now + RETRY_MS;
    } else if (oldest <= mt4PeriodEnd(gap.left, gap.timeframe)) {
      // Recheck only if a later read still observes a gap in this interval.
      gap.checkedUntil = now + RECHECK_MS;
    } else {
      gap.cursor = oldest;
    }
  }
}
