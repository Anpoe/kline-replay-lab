import type { Chart, Overlay } from "klinecharts";

// Hover temporarily promotes overlays to MAX_SAFE_INTEGER in KLineCharts.
function level(overlay: Overlay & { getPrevZLevel?: () => number }) {
  return overlay.zLevel === Number.MAX_SAFE_INTEGER ? overlay.getPrevZLevel?.() ?? 0 : overlay.zLevel;
}

export function drawingFront(chart: Chart, orders: number[]) {
  return Math.max(120, ...orders, ...chart.getOverlays().map(level));
}

type Context = CanvasRenderingContext2D;
type MainWidget = {
  _mainCanvas: { getElement(): HTMLCanvasElement };
  _overlayView: {
    getCompleteOverlays(): Overlay[];
    _drawOverlay(ctx: Context, overlay: Overlay): void;
  };
  updateOverlay(ctx: Context): void;
};

// KLineCharts 10 separates series and overlay canvases. Route only the paint
// context so the library still builds its normal interactive figures.
export function installDrawingLayers(chart: Chart, pane: string, group: string) {
  const runtime = chart as Chart & { getDrawPaneById?(id: string): { getMainWidget(): MainWidget } };
  const widget = runtime.getDrawPaneById?.(pane)?.getMainWidget();
  if (!widget?._overlayView?._drawOverlay || !widget._mainCanvas) return;
  const view = widget._overlayView;
  const main = widget._mainCanvas.getElement();
  let back: CanvasRenderingContext2D | null = null;
  const update = widget.updateOverlay.bind(widget);
  widget.updateOverlay = ctx => {
    if (back) back.reset();
    update(ctx);
  };
  const complete = view.getCompleteOverlays.bind(view);
  view.getCompleteOverlays = () => complete().slice().sort((a, b) => level(a) - level(b));
  const draw = view._drawOverlay.bind(view);
  view._drawOverlay = (ctx, overlay) => {
    if (overlay.groupId === group && level(overlay) < 0) {
      if (!back) {
        const canvas = document.createElement("canvas");
        canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
        main.parentNode?.insertBefore(canvas, main);
        back = canvas.getContext("2d");
      }
      if (back) {
        if (back.canvas.width !== ctx.canvas.width) back.canvas.width = ctx.canvas.width;
        if (back.canvas.height !== ctx.canvas.height) back.canvas.height = ctx.canvas.height;
        back.setTransform(ctx.getTransform());
        return draw(back, overlay);
      }
    }
    return draw(ctx, overlay);
  };
}
