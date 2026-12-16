import type { Coordinate } from "klinecharts";
import { hasSeparateAnnotationAnchor } from "./drawingCatalog.ts";

// Editing visibility is transient and never enters a saved drawing.
export const editingChartText = new WeakSet<object>();

export function annotationText(data: unknown) {
  return typeof data === "object" && data !== null && "text" in data && typeof data.text === "string" ? data.text : "";
}

export function annotationLabelPoint(name: string, points: readonly Coordinate[]) {
  const [source, label = source] = points;
  if (!source) return undefined;
  if (name === "trainingSignpost") return { x: source.x, y: label.y };
  if (name === "trainingTextBox" && label !== source) return { x: Math.min(source.x, label.x), y: Math.min(source.y, label.y) };
  return hasSeparateAnnotationAnchor(name) ? label : source;
}

export function annotationDraftResult(name: string, value: string | null, isNew: boolean) {
  const clean = value?.trim();
  if (value === null || (isNew && !clean && name !== "trainingPriceNote")) return null;
  return clean ?? "";
}
