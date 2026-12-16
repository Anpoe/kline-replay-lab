import { annual, weekly, mergeCalendar, type Release } from "../../lib/economicCalendar";

import { supplement } from "./official";

let cache: { until: number; response: Promise<{ rows: Release[]; partial: boolean }> } | undefined;

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), cache: "no-store" });
  if (!response.ok) throw new Error("Calendar unavailable");
  return response;
}

async function refresh() {
  const feeds = await Promise.allSettled([
    download("https://raw.githubusercontent.com/janickfarrell/forfac/main/forexfactory_calendar.csv").then(
      async (r) => annual(await r.text()),
    ),
    download("https://nfs.faireconomy.media/ff_calendar_thisweek.json").then(async (r) => weekly(await r.json())),
  ]);
  const sources = feeds.map((f) => (f.status === "fulfilled" ? f.value : []));
  const rows = mergeCalendar(...sources);
  const incomplete = await supplement(rows, download);
  return { rows, partial: incomplete || sources.some((rows) => !rows.length) };
}

async function calendarResponse(force: boolean) {
  if (!cache || Date.now() >= cache.until || force) cache = { until: Date.now() + 900000, response: refresh() };
  const { rows, partial } = await cache.response;
  return Response.json(rows, {
    status: rows.length ? 200 : 503,
    headers: { "Cache-Control": "no-store", "X-Calendar-Partial": partial ? "1" : "0" },
  });
}
export function GET() {
  return calendarResponse(false);
}
export function POST() {
  return calendarResponse(true);
}
