import { DatabaseSync } from 'node:sqlite';

// Run after upgrading the volume_unit column. The partial index stays empty
// on modern databases. Neither index changes any user candle.
export function indexOverlay(db) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS daily_overlay_imported_idx ON daily_overlay(imported_at);
    CREATE INDEX IF NOT EXISTS daily_overlay_legacy_volume_idx ON daily_overlay(source)
      WHERE volume IS NOT NULL AND (volume_unit IS NULL OR volume_unit <> 'shares');
  `);
}

// Pin one read-only WAL snapshot across asynchronous batches. Never hold a
// read transaction on the connection that commits the daily update.
export async function withScanOverlay(file, sources, scan) {
  if (!file) return scan(null);
  const db = new DatabaseSync(file, {readOnly:true});
  try {
    db.exec('BEGIN');
    db.prepare('SELECT 1 FROM daily_overlay LIMIT 1').get();
    const query = db.prepare(`SELECT timestamp, open, high, low, close, volume, turnover
      FROM daily_overlay WHERE instrument_id = ? AND timestamp <= ?
      AND source IN (${sources.map(() => '?').join(', ')}) ORDER BY timestamp DESC LIMIT ?`);
    query.setReturnArrays(true);
    return await scan((id, end, records) => query.all(id, end, ...sources, records));
  } finally {
    db.close();
  }
}

export function pendingCoverage(db, sources, publishedAt) {
  const query = db.prepare(`SELECT instrument_id, MAX(imported_at) AS lastWrite
    FROM daily_overlay INDEXED BY daily_overlay_imported_idx
    WHERE imported_at >= ? AND source IN (?, ?) GROUP BY instrument_id`);
  const writes = new Map();
  for (const row of query.iterate(publishedAt || '', ...sources)) writes.set(row.instrument_id, row.lastWrite);
  return writes;
}

// Keep memory proportional to a single security's requested window. The
// primary key supports both exact day and multi-year catch-up queries.
export function prepareOverlayWindow(db, sources) {
  const query = db.prepare(`SELECT timestamp, open, high, low, close, volume, turnover, is_new
    FROM daily_overlay WHERE instrument_id = ? AND timestamp BETWEEN ? AND ? AND source IN (?, ?)`);
  return (id, start, end) => {
    const bars = new Map();
    for (const bar of query.iterate(id, start, end, ...sources)) bars.set(bar.timestamp, bar);
    return bars;
  };
}
