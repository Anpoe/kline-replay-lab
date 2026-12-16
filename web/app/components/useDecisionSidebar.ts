"use client";

import { useCallback, useState, useSyncExternalStore } from "react";

function subscribe(notify: () => void) {
  window.addEventListener("storage", notify);
  return () => window.removeEventListener("storage", notify);
}

export function useChartPreference(name: string, fallback: number, min = 0, max = 1) {
  const key = `kline.chart.${name}.v1`;
  const stored = useSyncExternalStore(subscribe, () => {
    try {
      const raw = localStorage.getItem(key);
      const value = Number(raw);
      return raw && Number.isFinite(value) && value >= min && value <= max ? value : fallback;
    } catch { return fallback; }
  }, () => fallback);
  const [choice, setChoice] = useState<{ key: string; value: number }>();
  const remember = useCallback((value: number) => {
    setChoice({ key, value });
    try { localStorage.setItem(key, String(value)); }
    catch { /* Keep the in-memory choice if storage is disabled. */ }
  }, [key]);
  return [choice?.key === key ? choice.value : stored, remember] as const;
}

export function useDecisionSidebar(mode: "training" | "mt4") {
  const [hidden, saveHidden] = useChartPreference(mode + ".decision-hidden", 0);
  const [editing, setEditing] = useState(false);
  const remember = useCallback((value: boolean) => {
    setEditing(false);
    saveHidden(Number(value));
  }, [saveHidden]);
  const reveal = useCallback(() => setEditing(true), []);
  return { collapsed: !editing && Boolean(hidden), remember, reveal };
}
