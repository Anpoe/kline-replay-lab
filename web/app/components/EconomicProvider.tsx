import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useRef,
  useMemo,
  type ReactNode,
} from "react";
import { country, mergeCalendar, type EconomicFilter, type Release } from "../lib/economicCalendar";
const cacheKey = "economic-releases-v2";
function readCache(): Release[] {
  try {
    const data = JSON.parse(localStorage.getItem(cacheKey) || "[]");
    return Array.isArray(data)
      ? data.filter(
          (r) =>
            r &&
            Number.isFinite(r.time) &&
            typeof r.name === "string" &&
            typeof r.value === "string" &&
            country(r),
        )
      : [];
  } catch {
    return [];
  }
}

type Feed = { filter: EconomicFilter; updates: Release[]; status: string; checked: number; refresh: () => void };
const Context = createContext<Feed | null>(null);
export function useEconomicFeed() {
  const value = useContext(Context);
  if (!value) throw new Error("Missing EconomicProvider");
  return value;
}
export function EconomicProvider({ filter, children }: { filter: EconomicFilter; children: ReactNode }) {
  const [updates, setUpdates] = useState<Release[]>([]);
  const [status, setStatus] = useState("正在更新");
  const [checked, setChecked] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const refresh = useCallback(async (manual = true) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setStatus("正在更新");
    try {
      const result = await fetch("/api/economic-calendar", {
        signal: controller.signal,
        method: manual ? "POST" : "GET",
      });
      if (!result.ok) throw new Error();
      const fresh: Release[] = await result.json();
      if (controller.signal.aborted) return;
      const cached = mergeCalendar(readCache(), fresh);
      const time = Date.now();
      setUpdates(cached);
      setChecked(time);
      setStatus(result.headers.get("X-Calendar-Actuals-Stale") === "1"
        ? "近期实际值不全，将自动重试"
        : result.headers.get("X-Calendar-Partial") === "1" ? "部分来源更新失败" : "已更新");
      try {
        localStorage.setItem(cacheKey, JSON.stringify(cached));
        localStorage.setItem(cacheKey + "-time", String(time));
      } catch {
        /* In-memory data remains available. */
      }
    } catch {
      if (!controller.signal.aborted) setStatus("更新失败，使用本地记录");
    } finally {
      if (pending.current === controller) pending.current = null;
    }
  }, []);
  useEffect(() => {
    const sync = () => void refresh(false);
    const initial = setTimeout(() => {
      setUpdates(readCache());
      try {
        setChecked(Number(localStorage.getItem(cacheKey + "-time")) || 0);
      } catch {
        /* optional cache */
      }
      sync();
    }, 0);
    const timer = setInterval(sync, 900000);
    window.addEventListener("online", sync);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
      pending.current?.abort();
      pending.current = null;
      window.removeEventListener("online", sync);
    };
  }, [refresh]);
  const value = useMemo(
    () => ({ filter, updates, status, checked, refresh }),
    [filter, updates, status, checked, refresh],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}
