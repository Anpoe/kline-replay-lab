"use client";
import { useEffect, useState } from "react";
import { drawingLinkData, drawingTradeKeys, toggleDrawingTrade } from "../lib/drawingTradeLinks";
import type { PersistedDrawing } from "./KLineReplayChart";

export function useDrawingTradePicker(scope: string, drawings: PersistedDrawing[], save: (id: string, data: object) => boolean) {
  const [draft, setDraft] = useState<{ scope: string; id: string; keys: string[] } | null>(null);
  const drawing = draft && scope && draft.scope === scope ? drawings.find(item => item.id === draft.id) : undefined;
  if (draft && !drawing) setDraft(null);
  const picking = Boolean(drawing);
  useEffect(() => {
    if (!picking) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setDraft(null); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [picking]);
  return {
    start: (target: PersistedDrawing) => setDraft({ scope, id: target.id, keys: drawingTradeKeys(target) }),
    selection: drawing && draft ? {
      keys: draft.keys,
      toggle: (key: string) => setDraft(current => current && ({ ...current, keys: toggleDrawingTrade(current.keys, key) })),
      clear: () => setDraft({ ...draft, keys: [] }),
      cancel: () => setDraft(null),
      finish: () => {
        if (save(drawing.id, drawingLinkData(drawing, draft.keys))) setDraft(null);
      },
    } : undefined,
  };
}

export type DrawingTradeSelection = ReturnType<typeof useDrawingTradePicker>["selection"];
