import test from "node:test";
import assert from "node:assert/strict";
import {
  country,
  details,
  fromHistory,
  mergeCalendar,
  lowerBound,
  annual,
  weekly,
} from "../app/lib/economicCalendar.ts";
import data from "../app/lib/economicHistory.json" with { type: "json" };
const rows = fromHistory(data);
test("historical coverage, ordered timestamps and DST", () => {
  assert.equal(new Set(rows.map((r) => r.currency)).size, 9);
  assert.ok(
    rows.every((r, i) => country(r) && r.score >= 1 && r.score <= 3 && (!i || r.time >= rows[i - 1].time)),
  );
  for (const date of ["2025-01-10T13:30Z", "2025-07-03T12:30Z"]) {
    const index = lowerBound(rows, Date.parse(date));
    assert.ok(
      rows
        .slice(index, index + 12)
        .some((r) => r.time === Date.parse(date) && r.name === "Non-Farm Employment Change"),
    );
  }
  assert.equal(country(rows.find((r) => r.name.startsWith("German ") && r.currency === "EUR")), "德国");
});
test("rewind hides actual and subsequent prior without leaking revisions", () => {
  const jobs = rows.filter((r) => r.name === "Non-Farm Employment Change");
  const time = jobs[1].time;
  assert.equal(details(jobs, 1, time).actual, jobs[1].value);
  assert.deepEqual(details(jobs, 1, time - 1), { actual: null, prior: jobs[0].value });
  assert.equal(details(jobs, 2, time - 1).prior, "—");
});
test("online sources normalize offsets, preserve actual, skip unscheduled items and forecasts", () => {
  const csv = annual(
    'header\nFri Jan 2 2026,13:30,USD,High,"A, B",2%,3%,1%\nFri Jan 2 2026,All Day,USD,Low,Holiday,,,',
  );
  const feed = weekly([
    { date: "2026-01-02T08:30:00-05:00", title: "A, B", country: "USD", impact: "Medium", forecast: "3%" },
  ]);
  assert.deepEqual(mergeCalendar(csv, feed), [
    { time: Date.parse("2026-01-02T13:30Z"), currency: "USD", name: "A, B", score: 2, value: "2%" },
  ]);
});
import { normalizeEconomicFilter, filterReleases } from "../app/lib/economicCalendar.ts";
test("saved economic filters match countries, score and translated or original names", () => {
  const filter = normalizeEconomicFilter({ countries: ["美国"], scores: [3], keywords: "非农，cpi" });
  const result = filterReleases(rows, filter);
  assert.ok(
    result.length > 10 &&
      result.every((r) => r.currency === "USD" && r.score === 3 && /Non-Farm|CPI/i.test(r.name)),
  );
  assert.equal(filterReleases(rows, normalizeEconomicFilter({ countries: [] })).length, 0);
  assert.equal(filterReleases(rows, normalizeEconomicFilter()).length, rows.length);
});

import { calendarOffsetMs } from "../app/lib/economicCalendar.ts";
test("December 2026 NFP uses the MT4 server axis but retains its UTC disclosure time", () => {
  const utc = Date.parse("2026-12-04T13:30:00Z");
  const i = rows.findIndex((r) => r.time === utc && r.name === "Non-Farm Employment Change");
  assert.ok(i >= 0);
  assert.equal(utc + calendarOffsetMs(7199), Date.parse("2026-12-04T15:30:00Z"));
  assert.equal(calendarOffsetMs(10800), 10800000);
  assert.equal(calendarOffsetMs(-18000), -18000000);
  assert.equal(calendarOffsetMs(), 0);
  assert.equal(details(rows, i, utc - 1).actual, null);
  assert.notEqual(details(rows, i, utc).actual, null);
});

import { supplement } from "../app/api/economic-calendar/official.ts";
test("MT4 and Replay reveal December releases only at the UTC boundary, including discontinued CPI-common", () => {
  const time = Date.parse("2026-12-14T13:30Z");
  for (const [name, expected] of Object.entries({
    "CPI m/m": "-0.6%",
    "Median CPI y/y": "2.0%",
    "Trimmed CPI y/y": "1.7%",
    "Common CPI y/y": "已停发",
  })) {
    const i = rows.findIndex((r) => r.time === time && r.currency === "CAD" && r.name === name);
    assert.equal(details(rows, i, time - 1).actual, null);
    assert.equal(details(rows, i, time).actual, expected);
  }
  assert.equal(
    rows.find((r) => r.name === "Non-Farm Employment Change" && r.time === Date.parse("2026-12-04T13:30Z")).value,
    "-6K",
  );
});
test("official fallback fetches a dated release only after publication and keeps first values", async () => {
  const time = Date.parse("2026-12-14T13:30Z");
  const input = [{ time, name: "CPI m/m", currency: "CAD", score: 3, value: "" }];
  let calls = 0;
  const fetchTable = async (url) => {
    calls++;
    assert.match(url, /261214\/t001a-eng.htm$/);
    return new Response(
      "<table><tr><th>All-items</th><td>165.4</td><td>170.4</td><td>169.3</td><td><strong>-0.6</strong></td><td>2.4</td></tr></table>",
    );
  };
  await supplement(input, fetchTable, time - 1);
  assert.equal(calls, 0);
  await supplement(input, fetchTable, time);
  assert.equal(input[0].value, "-0.6%");
  await supplement(input, fetchTable, time + 1);
  assert.equal(calls, 1);
});
