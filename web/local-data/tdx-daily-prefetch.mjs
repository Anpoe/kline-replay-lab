// Some TDX nodes return lower index price precision for short pages, even
// on the same connection. Keep the normal index request on every pass.
export function dailyFirstPageSize(instrument, tailReview) {
  return tailReview && ['stock', 'fund'].includes(instrument.assetType) ? 2 : 64;
}

// One in-flight request per connection. Only the consumer may advance the
// durable cursor. A failed or paused run discards all speculative results.
export function prefetchDailyPages(instruments, start, clients, signal, replacement, tailReview = false) {
  const pending = new Map();
  const idle = [...clients];
  const limit = clients.length * 4;
  let next = start, stopped = false;
  function pump() {
    while (!stopped && !signal.aborted && idle.length && pending.size < limit && next < instruments.length) {
      const index = next++;
      const instrument = instruments[index];
      let client = idle.pop();
      const options = {assetType: instrument.assetType, count: dailyFirstPageSize(instrument, tailReview), signal};
      const job = Promise.resolve().then(async () => {
        signal.throwIfAborted();
        try { return await client.fetchDailyBars(instrument.id, options); }
        catch (error) {
          if (stopped || signal.aborted || !replacement || error?.code !== 'TDX_DAILY_BARS_UNAVAILABLE') throw error;
          const lane = clients.indexOf(client);
          client.close();
          client = clients[lane] = replacement(lane + clients.length);
          return client.fetchDailyBars(instrument.id, options);
        }
      }).then(rows => ({rows}), error => {
        stopped = true;
        return {error};
      }).finally(() => { idle.push(client); pump(); });
      pending.set(index, job);
    }
  }
  pump();
  return {
    async take(index) {
      signal.throwIfAborted();
      const result = await pending.get(index);
      signal.throwIfAborted();
      if (!result) throw new Error('通达信预取进度不一致');
      if ('error' in result) throw result.error;
      pending.delete(index);
      pump();
      return result.rows;
    },
    async stop() {
      stopped = true;
      for (const client of clients) client.close();
      await Promise.allSettled(pending.values());
      pending.clear();
    },
  };
}
