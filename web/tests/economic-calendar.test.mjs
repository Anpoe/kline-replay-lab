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
import { refreshCalendar } from "../app/api/economic-calendar/feeds.ts";
const rows = fromHistory(data);

const table = (...rows) => "<table>" + rows.map(row =>
  "<tr>" + row.map(cell => "<td>" + cell + "</td>").join("") + "</tr>").join("") + "</table>";
const ukCpi = "Release date: 16 December 2026 " + table(
  ["", "CPI 12-month rate (%)", "CPI 1-month rate (%)"],
  ["", "October 2026", "November 2026", "November 2025", "November 2026"],
  ["CPI All items", "3.6", "3.6", "-0.2", "-0.3"],
  ["CPI exc food, energy, alcohol and tobacco (core CPI)", "2.8", "2.8", "-0.2", "-0.2"]);

test("a frozen CSV and a live schedule cannot hide stale actuals or prevent official backfill", async () => {
  const now = Date.parse("2027-01-22T09:00Z");
  const result = await refreshCalendar(async url => {
    if (url.endsWith(".csv")) return new Response("header\nTue Dec 1 2026,10:00,EUR,High,CPI Flash Estimate y/y,3.7%");
    if (url.endsWith(".json")) return Response.json([
      { title: "Retail Sales y/y", country: "JPY", date: "2027-01-20T23:50Z", impact: "Low", previous: "1%" },
      ...["CPI y/y", "Core CPI y/y"].map(title => ({ title, country: "GBP", date: "2027-01-20T07:00Z", impact: "High" })),
      ...["Final CPI y/y", "Final Core CPI y/y"].map(title => ({ title, country: "EUR", date: "2027-01-19T10:00Z", impact: "Medium" })),
    ]);
    if (url.endsWith("/consumerpriceinflation/december2026")) return new Response(ukCpi
      .replace("16 December 2026", "20 January 2027").replace("November 2026", "December 2026"));
    if (url.endsWith("2-19012027-ap")) return new Response("Euro indicators 19 January 2027 " + table(
      ["Euro area inflation rate (%), selected aggregates"], ["", "Annual rate", "Monthly rate"],
      ["All-items HICP", "1000", "3.7", "-0.6"], ["energy, food, alcohol &amp; tobacco", "720", "2.4", "-0.7"]));
    throw new Error("offline");
  }, now);
  assert.ok(result.partial);
  assert.ok(result.stale);
  const value = (currency, name) => result.rows.findLast(r => r.currency === currency && r.name === name && r.time <= now)?.value;
  assert.equal(value("GBP", "Core CPI y/y"), "2.8%");
  assert.equal(value("EUR", "Final CPI y/y"), "3.7%");
  assert.equal(value("EUR", "Final Core CPI y/y"), "2.4%");
  assert.equal(value("JPY", "Retail Sales y/y"), "");
  const i = result.rows.findIndex(r => r.currency === "GBP" && r.name === "CPI y/y" && r.value === "3.6%");
  assert.equal(details(result.rows, i, result.rows[i].time - 1).actual, null);
});

test("dated UK releases reject the wrong publication day or reference month", async () => {
  const time = Date.parse("2026-12-16T07:00Z");
  const input = [{ time, currency: "GBP", name: "CPI y/y", value: "" }];
  for (const html of [ukCpi.replace("16 December", "15 December"), ukCpi.replace("November 2026", "August 2026")]) {
    assert.equal(await supplement(input, async () => new Response(html), time), true);
    assert.equal(input[0].value, "");
  }
});

test("December backfill keeps prior releases and respects the release clock in all nine markets", () => {
  const recent = rows.filter(r => r.time >= Date.parse("2026-12-02") && r.time < Date.parse("2026-12-28") && r.value);
  assert.equal(new Set(recent.map(r => r.currency)).size, 9);
  assert.ok(recent.length >= 58);
  const i = rows.findIndex(r => r.time === Date.parse("2026-12-16T07:00Z") && r.name === "CPI y/y" && r.currency === "GBP");
  assert.equal(details(rows, i, rows[i].time - 1).actual, null);
  assert.equal(details(rows, i, rows[i].time).actual, "3.6%");
});

test("official release parsers distinguish signed growth, units, time zones and monthly data", async () => {
  const input = [
    ["2026-12-11T07:00Z", "GBP", "Manufacturing Production m/m", "-0.4%"],
    ["2026-12-09T19:00Z", "USD", "Federal Funds Rate", "4.25%"],
    ["2026-12-09T14:45Z", "CAD", "Overnight Rate", "2.75%"],
    ["2026-12-17T12:00Z", "GBP", "Official Bank Rate", "4.00%"],
    ["2026-12-16T21:45Z", "NZD", "GDP q/q", "0.3%"],
    ["2026-12-15T02:00Z", "CNY", "Retail Sales y/y", "0.5%"],
    ["2026-12-23T13:30Z", "USD", "Core PCE Price Index m/m", "0.2%"],
  ].map(([date, currency, name, expected]) => ({ time: Date.parse(date), currency, name, expected, value: "" }));
  const fetchReport = async url => {
    if (url.endsWith("october2026")) return new Response("Release date: 11 December 2026 Manufacturing output fell by 0.4% in October 2026.");
    if (url.endsWith("monetary20261209a.htm")) return new Response("target range for the federal funds rate by 1/4 percentage point to 4 to 4-1/4 percent");
    if (url.endsWith("fad-press-release-2026-12-09/")) return new Response("target for the overnight rate by 25 basis points to 2.75%");
    if (url.endsWith("/december-2026")) return new Response("<title>Bank Rate maintained at 4% - December 2026</title> Published on 17 December 2026");
    if (url.endsWith("september-2026-quarter/")) return new Response('<meta name="description" content="GDP rose 0.3 percent in the September 2026 quarter">&quot;DateString&quot;:&quot;17 December 2026&quot;');
    if (url.endsWith("/sj/zxfb/")) return new Response('<a href="./202612/t20261215_1.html" title="11月份经济运行总体平稳">');
    if (url.endsWith("t20261215_1.html")) return new Response("2026/12/15 1—11月份，社会消费品零售总额460560亿元，同比增长1.0%。11月份，社会消费品零售总额44096亿元，同比增长0.5%。");
    if (url.endsWith("outlays-november-2026")) return new Response("December 23, 2026 Personal Income and Outlays, November 2026 From the preceding month, the PCE price index for November increased 0.1 percent. Excluding food and energy, the PCE price index increased 0.2 percent.");
    throw new Error(url);
  };
  assert.equal(await supplement(input, fetchReport, Date.parse("2026-12-28")), false);
  for (const row of input) assert.equal(row.value, row.expected, row.name);
});

test("fresh actuals remain current through a weekend, but future rows cannot heal an outage", async () => {
  const now = Date.parse("2026-12-28T00:00Z");
  const load = csv => refreshCalendar(async url => {
    if (url.endsWith(".csv")) return new Response("header\n" + csv);
    throw new Error("offline");
  }, now);
  assert.equal((await load("Fri Dec 25 2026,10:00,EUR,Low,A,2%")).stale, false);
  assert.equal((await load("Tue Dec 29 2026,10:00,EUR,Low,A,2%")).stale, true);
  assert.deepEqual((await load("")).rows, []);
});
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
