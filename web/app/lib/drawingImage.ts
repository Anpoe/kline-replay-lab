import type { Chart, FigureTemplate, OverlayTemplate } from "klinecharts";
import { drawingOverlay } from "./drawingFigures.ts";

const dataImage = /^data:image\/(?:webp|png|jpeg);base64,[A-Za-z0-9+/=]+$/;
const maxDataLength = 360_000;

export function isDrawingImage(value: unknown): value is string {
  return typeof value === "string" && value.length <= maxDataLength && dataImage.test(value);
}

export async function prepareDrawingImage(file: File) {
  if (!["image/webp", "image/png", "image/jpeg"].includes(file.type)) throw new Error("请选择 PNG、JPG 或 WebP 图片。");
  if (file.size > 20 * 1024 * 1024) throw new Error("图片超过 20 MB，请选择更小的图片。");
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context || !bitmap.width || !bitmap.height) throw new Error("无法读取这张图片。");
    for (const limit of [720, 480, 320]) {
      const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const encoded = canvas.toDataURL("image/webp", 0.8);
      if (isDrawingImage(encoded)) return encoded;
    }
    throw new Error("图片处理后仍太大，请选择更小的图片。");
  } finally {
    bitmap.close();
  }
}

type ImageFigure = {
  x: number; y: number; width: number; height: number; source: string;
  redraw: (paneId: string) => void; paneId: string;
};
const redrawers = new WeakMap<Chart, (paneId: string) => void>();
const cache = new Map<string, { image: HTMLImageElement; pending: Map<ImageFigure["redraw"], string> }>();

export const drawingImageFigure: FigureTemplate<ImageFigure, Record<string, never>> = {
  name: "drawingImage",
  checkEventOn: (point, box) => point.x >= box.x && point.y >= box.y && point.x <= box.x + box.width && point.y <= box.y + box.height,
  draw: (context, attrs) => {
    let entry = cache.get(attrs.source);
    if (!entry) {
      if (cache.size >= 32) cache.delete(cache.keys().next().value!);
      const image = new Image();
      const pending = new Map<ImageFigure["redraw"], string>();
      image.onload = () => {
        for (const [redraw, paneId] of pending) redraw(paneId);
        pending.clear();
      };
      image.onerror = () => pending.clear();
      entry = { image, pending };
      cache.set(attrs.source, entry);
      image.src = attrs.source;
    }
    if (entry.image.naturalWidth) context.drawImage(entry.image, attrs.x, attrs.y, attrs.width, attrs.height);
    else if (!entry.image.complete) entry.pending.set(attrs.redraw, attrs.paneId);
  },
};

export const drawingImageOverlay: OverlayTemplate = drawingOverlay("trainingImage", 2, ctx => {
  const [a, b] = ctx.coordinates;
  if (!b) return [];
  const source = (ctx.overlay.extendData as { image?: unknown } | undefined)?.image;
  if (!isDrawingImage(source)) return [ctx.rect(a, b), ctx.label(a, "图片暂不可用")];
  const width = Math.abs(b.x - a.x), height = Math.abs(b.y - a.y);
  let redraw = redrawers.get(ctx.chart);
  if (!redraw) {
    const chart = ctx.chart as Chart & { updatePane?: (level: number, id: string) => void };
    redraw = paneId => chart.updatePane?.(1, paneId);
    redrawers.set(chart, redraw);
  }
  return [{ type: "drawingImage", attrs: {
    x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width, height, source, redraw, paneId: ctx.overlay.paneId,
  } }];
});
