import { calculateTrainingReviewMetrics, type ReviewCandle, type TrainingReviewState } from "../../lib/reviewMetrics.ts";

self.onmessage = ({ data }: MessageEvent<{ state: TrainingReviewState; bars: ReviewCandle[] }>) => {
  self.postMessage(calculateTrainingReviewMetrics(data.state, data.bars));
};
