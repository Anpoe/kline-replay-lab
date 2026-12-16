import { createSessionStateEncoder, type PreparedSessionState } from "./sessionChunks.ts";
import { calculateTrainingReviewMetrics, type ReviewCandle, type TrainingReviewState } from "./reviewMetrics.ts";

export type SessionPreparationRequest = {
  id: number;
  keys: string[];
  fields: Record<string, unknown>;
  arrays: Record<string, { prefix: number; items: unknown[] }>;
  reviewBarCount?: number;
};
export type SessionReviewBarsRequest = { id: number; offset: number; values: Float64Array };
export type SessionPreparationResponse = { id: number; result?: PreparedSessionState; error?: string };

type PreparationWorker = Pick<Worker, "postMessage" | "terminate" | "onmessage" | "onerror" | "onmessageerror">;

function browserWorker(): PreparationWorker | null {
  if (typeof window === "undefined" || typeof Worker === "undefined") return null;
  return new Worker(new URL("./sessionPreparation.worker.ts", import.meta.url), { type: "module" });
}

export function createSessionStatePreparer(workerFactory = browserWorker) {
  let worker: PreparationWorker | null = null;
  let workerUnavailable = false;
  let previousState: Record<string, unknown> = {};
  let reviewBars: readonly ReviewCandle[] | null = null;
  let uploadedBarCount = 0;
  let sequence = 0;
  let pending: Promise<unknown> = Promise.resolve();
  let rejectPreparation: ((error: Error) => void) | null = null;
  const encode = createSessionStateEncoder(typeof window === "undefined" ? undefined
    : () => new Promise(resolve => setTimeout(resolve, 0)));

  const encodeLocally = (state: Record<string, unknown>, bars?: readonly ReviewCandle[]) => encode(bars
    ? { ...state, reviewMetrics: calculateTrainingReviewMetrics(state as TrainingReviewState, bars as ReviewCandle[]) }
    : state);

  const prepareInWorker = (state: Record<string, unknown>, bars?: readonly ReviewCandle[]): Promise<PreparedSessionState> => {
    worker ??= workerFactory();
    if (!worker) {
      workerUnavailable = true;
      return encodeLocally(state, bars);
    }
    const request: SessionPreparationRequest = { id: ++sequence, keys: Object.keys(state), fields: {}, arrays: {} };
    if (bars) request.reviewBarCount = Math.min(bars.length, Number(state.cursor) + 1);
    for (const [key, value] of Object.entries(state)) {
      const previous = previousState[key];
      if (Object.hasOwn(previousState, key) && Object.is(previous, value)) continue;
      if (Array.isArray(previous) && Array.isArray(value)) {
        let prefix = 0;
        while (prefix < previous.length && prefix < value.length && previous[prefix] === value[prefix]) prefix += 1;
        request.arrays[key] = { prefix, items: value.slice(prefix) };
      } else request.fields[key] = value;
    }
    return new Promise((resolve, reject) => {
      rejectPreparation = reject;
      const active = worker!;
      const fail = (event: Event) => {
        event.preventDefault();
        reject(new Error("保存准备暂不可用"));
      };
      active.onerror = fail;
      active.onmessageerror = fail;
      active.onmessage = (event: MessageEvent<SessionPreparationResponse>) => {
        if (event.data.id !== request.id) return;
        rejectPreparation = null;
        if (event.data.result) {
          previousState = { ...state };
          resolve(event.data.result);
        } else reject(new Error(event.data.error ?? "保存准备未完成"));
      };
      void (async () => {
        if (bars) {
          if (reviewBars !== bars) { reviewBars = bars; uploadedBarCount = 0; }
          const count = request.reviewBarCount!;
          for (let offset = uploadedBarCount; offset < count; offset += 4096) {
            const end = Math.min(count, offset + 4096);
            const values = new Float64Array((end - offset) * 5);
            for (let index = offset; index < end; index += 1) {
              const bar = bars[index];
              const start = (index - offset) * 5;
              values[start] = bar.timestamp;
              values[start + 1] = bar.open;
              values[start + 2] = bar.high;
              values[start + 3] = bar.low;
              values[start + 4] = bar.close;
            }
            const page: SessionReviewBarsRequest = { id: -request.id, offset, values };
            active.postMessage(page, [values.buffer]);
            // Keep the initial history upload out of a long main-thread task.
            await new Promise(resolve => setTimeout(resolve, 0));
          }
          uploadedBarCount = Math.max(uploadedBarCount, count);
        }
        active.postMessage(request);
      })().catch(reject);
    });
  };

  return {
    prepare(state: Record<string, unknown>, bars?: readonly ReviewCandle[]): Promise<PreparedSessionState> {
      const work = pending.catch(() => {}).then(async () => {
        if (workerUnavailable) return encodeLocally(state, bars);
        try { return await prepareInWorker(state, bars); }
        catch {
          rejectPreparation = null;
          worker?.terminate();
          worker = null;
          previousState = {};
          reviewBars = null;
          uploadedBarCount = 0;
          workerUnavailable = true;
          return encodeLocally(state, bars);
        }
      });
      pending = work;
      return work;
    },
    dispose() {
      rejectPreparation?.(new Error("保存准备已取消"));
      rejectPreparation = null;
      worker?.terminate();
      worker = null;
      previousState = {};
      workerUnavailable = true;
    },
  };
}

const sessionPreparer = createSessionStatePreparer();
export const prepareSessionState = sessionPreparer.prepare;
