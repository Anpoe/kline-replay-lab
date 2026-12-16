export type ChartMarkerCategory = 'trades' | 'pending' | 'positions' | 'guides' | 'plans'
  | 'lines' | 'shapes' | 'measurements' | 'notes' | 'drawingPositions' | 'corporateActions';

export const chartMarkerGroups: readonly {
  id: string;
  label: string;
  items: readonly { id: ChartMarkerCategory; label: string; hint?: string }[];
}[];
export const noHiddenChartMarkers: readonly ChartMarkerCategory[];

export function readHiddenChartMarkers(preference: {
  hiddenChartMarkers?: unknown;
  showOnChart?: boolean;
  hideDrawings?: boolean;
}): readonly ChartMarkerCategory[];
export function protectionMarkerCategory(line: { source: string; orderId?: string }): ChartMarkerCategory;
export function drawingMarkerCategory(name: string): ChartMarkerCategory;
