import { analysisOverlays } from "./drawingAnalysis.ts";
import { annotationOverlays, geometryOverlays } from "./drawingGeometry.ts";
import { lineOverlays } from "./drawingLines.ts";
import { drawingImageOverlay } from "./drawingImage.ts";

export const extraDrawingOverlays = [...lineOverlays, ...geometryOverlays, ...annotationOverlays, ...analysisOverlays, drawingImageOverlay];
