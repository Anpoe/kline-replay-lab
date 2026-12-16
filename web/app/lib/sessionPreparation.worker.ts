import { createSessionStateEncoder } from "./sessionChunks.ts";
import { calculateTrainingReviewMetrics, type ReviewCandle, type TrainingReviewState } from "./reviewMetrics.ts";
import type { SessionPreparationRequest, SessionPreparationResponse, SessionReviewBarsRequest } from "./sessionPreparation.ts";

export function createSessionPreparationHandler() {
  let state: Record<string, unknown> = {};
  let bars: ReviewCandle[] = [];
  const encode = createSessionStateEncoder();
  return async (request: SessionPreparationRequest | SessionReviewBarsRequest): Promise<SessionPreparationResponse> => {
    try {
      if ("values" in request) {
        if (request.offset === 0) bars = [];
        for (let index = 0; index < request.values.length; index += 5) {
          const [timestamp, open, high, low, close] = request.values.subarray(index, index + 5);
          bars[request.offset + index / 5] = { timestamp, open, high, low, close };
        }
        return { id: request.id };
      }
      const next: Record<string, unknown> = {};
      for (const key of request.keys) {
        const array = request.arrays[key];
        if (array) {
          const previous = Array.isArray(state[key]) ? state[key] : [];
          next[key] = [...previous.slice(0, array.prefix), ...array.items];
        } else next[key] = Object.hasOwn(request.fields, key) ? request.fields[key] : state[key];
      }
      const preparedState = request.reviewBarCount == null ? next : {
        ...next, reviewMetrics: calculateTrainingReviewMetrics(next as TrainingReviewState, bars.slice(0, request.reviewBarCount)),
      };
      const result = await encode(preparedState);
      state = next;
      return { id: request.id, result };
    } catch (error) {
      return { id: request.id, error: error instanceof Error ? error.message : String(error) };
    }
  };
}

// A worker has no document. Keep the pure handler importable in Node tests.
if (typeof self !== "undefined" && typeof document === "undefined") {
  const handle = createSessionPreparationHandler();
  self.onmessage = async (event: MessageEvent<SessionPreparationRequest | SessionReviewBarsRequest>) => {
    self.postMessage(await handle(event.data));
  };
}
