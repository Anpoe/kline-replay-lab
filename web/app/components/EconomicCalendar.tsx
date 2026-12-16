import { useEffect, useMemo, useRef, useState } from "react";
import type { Chart } from "klinecharts";
import history from "../lib/economicHistory.json";
import { calendarOffsetMs, country, details, fromHistory, lowerBound, mergeCalendar, type Release } from "../lib/economicCalendar";
import { timeframeLookbackMs } from "../lib/timeframeCatalog";

import { useEconomicFeed } from "./EconomicProvider";
import { flags, names, filterReleases } from "../lib/economicCalendar";
let archive: Release[] | undefined;
function historyRows() {
  return (archive ??= fromHistory(history));
}
type Mark = { x: number; y: number; width: number; indices: number[]; score: number; edge: boolean };

function layout(chart: Chart, rows: Release[], upcoming: number, interval: number, offset: number) {
  const bars = chart.getDataList(),
    size = chart.getSize("candle_pane", "main");
  if (!bars.length || !size || !interval || size.width < 60) return [];
  const range = chart.getVisibleRange(),
    last = bars.length - 1;
  const start = bars[Math.max(0, range.from)]?.timestamp ?? bars[last].timestamp;
  const end = bars[range.to]?.timestamp ?? bars[last].timestamp + Math.max(1, range.realTo - last + 1) * interval;
  const marks: Mark[] = [];
  const lane: Mark[] = [];
  const add = (i: number, x: number, edge = false) => {
    const row = rows[i];
    const same = lane.find(
      (m) =>
        i >= upcoming === m.indices[0] >= upcoming &&
        Math.abs(x - m.x) < 26 &&
        country(rows[m.indices[0]]) === country(row),
    );
    const level = lane.findIndex((m) => x - m.x >= 26);
    const target = same ?? (level < 0 && lane.length >= 3 ? lane[2] : undefined);
    if (target && !edge) {
      target.indices.push(i);
      target.score = Math.max(target.score, row.score);
      return;
    }
    const slot = edge ? 3 : level < 0 ? lane.length : level;
    const mark = {
      x,
      y: Math.max(0, size.height - 28 - slot * 27),
      width: size.width,
      indices: [i],
      score: row.score,
      edge,
    };
    lane[slot] = mark;
    marks.push(mark);
  };
  let nextVisible = false;
  for (let i = lowerBound(rows, start - offset); i < rows.length && rows[i].time < end - offset; i++) {
    const time = rows[i].time + offset;
    let point;
    if (time > bars[last].timestamp) {
      point = chart.convertToPixel({ timestamp: time }, { paneId: "candle_pane" });
    } else {
      let lo = 0,
        hi = bars.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (bars[mid].timestamp <= time) lo = mid + 1;
        else hi = mid;
      }
      if (!lo || time - bars[lo - 1].timestamp >= interval) continue;
      point = chart.convertToPixel({ dataIndex: lo - 1 }, { paneId: "candle_pane" });
    }
    if (Array.isArray(point) || point.x == null || point.x < 0 || point.x > size.width) continue;
    if (i === upcoming) nextVisible = true;
    add(i, Math.max(13, Math.min(size.width - 13, point.x)));
  }
  if (!nextVisible && rows[upcoming] && range.to >= last && rows[upcoming].time + offset >= bars[last].timestamp) {
    add(upcoming, size.width - 4, true);
    for (let i = upcoming + 1; rows[i]?.time === rows[upcoming].time; i++) {
      const edge = marks.at(-1)!;
      edge.indices.push(i);
      edge.score = Math.max(edge.score, rows[i].score);
    }
  }
  return marks;
}

export function EconomicCalendar({
  chart,
  clock,
  serverOffset,
  timezone,
  timeframe,
}: {
  chart: Chart | null;
  clock: number | null;
  serverOffset?: number;
  timezone: string;
  timeframe: string;
}) {
  const { filter, updates } = useEconomicFeed();
  const [wall, setWall] = useState(() => Date.now());
  const [selected, select] = useState<Release | null>(null);
  const [view, setView] = useState<{ source: Release[]; marks: Mark[] }>();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (clock !== null) return;
    const timer = setInterval(() => setWall(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [clock]);
  const all = useMemo(() => (updates.length ? mergeCalendar(historyRows(), updates) : historyRows()), [updates]);
  const rows = useMemo(() => filterReleases(all, filter), [all, filter]);
  const offset = calendarOffsetMs(serverOffset);
  const now = clock ?? wall;
  const next = lowerBound(rows, now + 1);
  const format = useMemo(
    () => new Intl.DateTimeFormat("zh-CN", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }),
    [timezone],
  );
  const short = useMemo(
    () =>
      new Intl.DateTimeFormat("zh-CN", {
        timeZone: timezone,
        month: "numeric",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    [timezone],
  );
  useEffect(() => {
    if (!chart) return;
    let frame = 0;
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        setView({ source: rows, marks: layout(chart, rows, next, timeframeLookbackMs(timeframe) ?? 0, offset) }),
      );
    };
    schedule();
    chart.subscribeAction("onVisibleRangeChange", schedule);
    const observer = new ResizeObserver(schedule);
    const dom = chart.getDom("candle_pane", "main");
    if (dom) observer.observe(dom);
    return () => {
      observer.disconnect();
      chart.unsubscribeAction("onVisibleRangeChange", schedule);
      cancelAnimationFrame(frame);
    };
  }, [chart, rows, next, timeframe, offset]);
  useEffect(() => {
    if (selected === null) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) select(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") select(null);
    };
    document.addEventListener("pointerdown", outside, true);
    document.addEventListener("focusin", outside, true);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside, true);
      document.removeEventListener("focusin", outside, true);
      document.removeEventListener("keydown", escape);
    };
  }, [selected]);
  const marks = view?.source === rows ? view.marks : [];
  const active = marks.find((m) => rows[m.indices[0]] === selected);
  return (
    <div ref={root}>
      {marks.map((m) => {
        const row = rows[m.indices[0]];
        if (!row) return null;
        const region = country(row);
        const count = m.indices.length;
        const title =
          region +
          " · " +
          format.format(row.time + offset) +
          " · " +
          (names[row.name] ?? row.name) +
          " · " +
          m.score +
          "/3";
        return (
          <button
            key={m.indices[0]}
            className="econ-dot"
            data-level={m.score}
            data-edge={m.edge}
            data-future={row.time > now}
            style={{ left: m.x, top: m.y }}
            title={title}
            aria-label={count > 1 ? count + " 项经济事件，" + title : title}
            data-multiple={count > 1}
            aria-expanded={active === m}
            onClick={() => select(active === m ? null : row)}
          >
            {count > 1 ? (
              count
            ) : (
              <span
                className="econ-flag"
                style={{ backgroundImage: "url(/economic-flags/" + flags[region] + ".svg)" }}
              />
            )}
            {m.edge && " " + short.format(row.time + offset) + " →"}
          </button>
        );
      })}
      {active && (
        <section
          className="econ-pop"
          data-level={active.score}
          role="dialog"
          aria-label="经济事件"
          key={selected?.time}
          style={{
            width: Math.min(310, active.width),
            left: Math.max(0, Math.min(active.width - 310, active.x - 155)),
            top: active.y - 4,
            maxHeight: Math.max(80, active.y - 6),
          }}
        >
          <h4>经济事件</h4>
          {active.indices.map((i) => {
            const row = rows[i];
            if (!row) return null;
            const { actual, prior } = details(rows, i, now);
            return (
              <article key={i}>
                <header>
                  <time title={serverOffset == null ? timezone : "MT4 服务器时间"}>{format.format(row.time + offset)}</time>
                  <span
                    className="econ-bars"
                    aria-label={"重要程度 " + row.score + "/3"}
                    title={"重要程度 " + row.score + "/3"}
                  >
                    {[1, 2, 3].map((n) => (
                      <i key={n} style={{ height: 4 * n, opacity: n <= row.score ? 1 : 0.22 }} />
                    ))}
                  </span>
                </header>
                <strong>
                  <span
                    className="econ-flag"
                    role="img"
                    aria-label={country(row)}
                    title={country(row)}
                    style={{ backgroundImage: "url(/economic-flags/" + flags[country(row)] + ".svg)" }}
                  />
                  {names[row.name] ?? row.name}
                </strong>
                <dl>
                  <div>
                    <dt>实际值</dt>
                    <dd>{actual === "—" ? "暂无数据" : actual ?? "待公布"}</dd>
                  </div>
                  <div>
                    <dt>前值</dt>
                    <dd>{prior}</dd>
                  </div>
                </dl>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
