import { refreshCalendar } from "./feeds";

let cache: { until: number; response: ReturnType<typeof refreshCalendar> } | undefined;
let previous: Awaited<ReturnType<typeof refreshCalendar>>["rows"] = [];

async function download(url: string) {
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), cache: "no-store" });
  if (!response.ok) throw new Error("Calendar unavailable");
  return response;
}

async function refresh() {
  const result = await refreshCalendar(download, Date.now(), previous);
  if (result.rows.length) previous = result.rows;
  return result;
}

async function calendarResponse(force: boolean) {
  if (!cache || Date.now() >= cache.until || force) cache = { until: Date.now() + 900000, response: refresh() };
  const { rows, partial, stale } = await cache.response;
  return Response.json(rows, {
    status: rows.length ? 200 : 503,
    headers: {
      "Cache-Control": "no-store",
      "X-Calendar-Partial": partial ? "1" : "0",
      "X-Calendar-Actuals-Stale": stale ? "1" : "0",
    },
  });
}
export function GET() {
  return calendarResponse(false);
}
export function POST() {
  return calendarResponse(true);
}
