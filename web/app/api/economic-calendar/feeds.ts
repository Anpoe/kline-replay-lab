import history from "../../lib/economicHistory.json" with { type: "json" };
import { annual, weekly, fromHistory, mergeCalendar, type Release } from "../../lib/economicCalendar.ts";
import { supplement, lookbackMs } from "./official.ts";

const day = 86_400_000;
const csv = "https://raw.githubusercontent.com/janickfarrell/forfac/main/forexfactory_calendar.csv";
const schedule = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";

// The bundled calendar still has dated events when a mirror disappears.
// Only decode the recent slice, and never count the archive as a live feed.
function recentArchive(now: number) {
  const rows: string[] = [];
  for (let i = history.rows.length - 1; i >= 0; i--) {
    const line = history.rows[i];
    const time = Number(line.slice(0, line.indexOf("|"))) * 1000;
    if (time < now - lookbackMs) break;
    if (time <= now) rows.push(line);
  }
  return fromHistory({ names: history.names, rows });
}

export async function refreshCalendar(
  download: (url: string) => Promise<Response>,
  now = Date.now(),
  previous: Release[] = [],
) {
  const [year, week] = await Promise.allSettled([
    download(csv).then(async r => annual(await r.text())),
    download(schedule).then(async r => weekly(await r.json())),
  ]);
  const actuals = year.status === "fulfilled" ? year.value : [];
  const events = week.status === "fulfilled" ? week.value : [];
  // Allow a long weekend. Neither future events nor isolated official
  // releases establish that the broad actuals feed is still publishing.
  const stale = !actuals.some(r => r.value.trim() && r.time <= now && now - r.time <= 4 * day);
  const hasSchedule = events.some(r => r.time >= now - 7 * day && r.time <= now + 7 * day);
  const rows = mergeCalendar(
    recentArchive(now), previous.filter(r => r.time >= now - lookbackMs), actuals, events,
  );
  const pending = rows.filter(r => !r.value && r.time <= now && now - r.time < lookbackMs);
  const incomplete = await supplement(pending, download, now);
  const online = actuals.length || events.length || pending.some(r => r.value);
  return { rows: online ? rows : [], stale, partial: stale || !hasSchedule || incomplete };
}
