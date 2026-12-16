export type ReviewSessionFilters = {
  query: string;
  timeframe: string;
  modeLabel: string;
  status: "all" | "active" | "completed";
};

export const defaultReviewSessionFilters: ReviewSessionFilters = {
  query: "",
  timeframe: "all",
  modeLabel: "all",
  status: "all",
};

export const reviewSessionSortOptions = {
  "created-desc": { label: "创建时间 · 新到旧", field: "createdAt", descending: true },
  "created-asc": { label: "创建时间 · 旧到新", field: "createdAt", descending: false },
  "updated-desc": { label: "操作时间 · 新到旧", field: "updatedAt", descending: true },
  "updated-asc": { label: "操作时间 · 旧到新", field: "updatedAt", descending: false },
} as const;

export type ReviewSessionSort = keyof typeof reviewSessionSortOptions;
export const defaultReviewSessionSort: ReviewSessionSort = "updated-desc";

export type ReviewSessionFilterRecord = {
  instrumentId: string;
  timeframe: string;
  modeLabel: string;
  completed: boolean;
  patternNames: readonly string[];
};

export type ReviewRestoreRequest = {
  sessionId: string;
  preview: boolean;
  evidenceTimestamp?: number;
};

export type ReviewSessionHeader = {
  id: string;
  instrumentId: string;
  timeframe: string;
  dataSnapshotId?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
};

export type ReviewSessionDetail = ReviewSessionHeader & { stateJson: string };

export type ReviewSessionOverview = {
  id: string;
  updatedAt: string;
  stateJson: string;
  hasRecordedActivity: boolean;
};

export const REVIEW_OVERVIEW_BATCH_SIZE = 8;
