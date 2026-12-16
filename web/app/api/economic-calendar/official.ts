import type { Release } from "../../lib/economicCalendar.ts";

const reports = {
  empsit: ["Non-Farm Employment Change", "Average Hourly Earnings m/m", "Unemployment Rate"],
  cpi: ["CPI m/m", "CPI y/y", "Core CPI m/m", "Core CPI y/y"],
  ppi: ["PPI m/m", "Core PPI m/m"],
  t001a: ["CPI m/m"],
  t004a: ["Median CPI y/y", "Trimmed CPI y/y", "Core CPI m/m"],
};
type Report = keyof typeof reports;

// Only read tables in the dated release, never the current revised time series.
export function officialValues(report: Report, html: string) {
  const rows = Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), (m) =>
    Array.from(m[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi), (c) =>
      c[1]
        .replace(/<[^>]*>/g, " ")
        .replace(/&nbsp;|&#160;/gi, " ")
        .replace(/&minus;|&#8722;|−/g, "-")
        .replace(/\s+/g, " ")
        .trim(),
    ),
  );
  const values = new Map<string, string>();
  function line(label: RegExp) {
    return rows.find((r) => label.test(r[0] ?? "")) ?? [];
  }
  function put(name: string, raw?: string, unit = "%") {
    if (raw && /^[-+]?\d+(?:\.\d+)?$/.test(raw)) values.set(name, raw + unit);
  }
  if (report === "t001a") put("CPI m/m", line(/^All-items$/)[4]);
  if (report === "t004a") {
    put("Median CPI y/y", line(/CPI-median/)[5]);
    put("Trimmed CPI y/y", line(/CPI-trim/)[5]);
    put("Core CPI m/m", line(/excluding eight of the most volatile/)[4]);
  }
  if (report === "empsit") {
    put("Non-Farm Employment Change", line(/^Total nonfarm$/)[4]?.replaceAll(",", ""), "K");
    put("Unemployment Rate", line(/^Unemployment rate$/i)[4]);
    const wages = line(/^Average hourly earnings$/);
    const a = Number(wages[3]?.replace("$", "")),
      b = Number(wages[4]?.replace("$", ""));
    if (a > 0 && b > 0) put("Average Hourly Earnings m/m", ((b / a - 1) * 100).toFixed(1));
  }
  if (report === "cpi") {
    for (const [label, prefix] of [
      [/^All items$/, ""],
      [/^All items less food and energy$/, "Core "],
    ] as const) {
      const r = line(label);
      if (r.length === 9) {
        put(prefix + "CPI m/m", r[7]);
        put(prefix + "CPI y/y", r[8]);
      }
    }
  }
  if (report === "ppi") {
    put("PPI m/m", line(/^Final demand$/).at(-1));
    put("Core PPI m/m", line(/^Final demand less foods and energy\b/).at(-1));
  }
  return values;
}

export async function supplement(rows: Release[], download: (url: string) => Promise<Response>, now = Date.now()) {
  const tasks = Object.entries(reports).map(async ([key, fields]) => {
    const report = key as Report;
    const canada = report.startsWith("t00");
    const currency = canada ? "CAD" : "USD";
    const target = rows.filter(
      (r) =>
        r.currency === currency &&
        fields.includes(r.name) &&
        !r.value &&
        r.time <= now &&
        now - r.time < 35 * 86400000,
    );
    const time = target.at(-1)?.time;
    if (!time) return;
    const [year, month, day] = new Date(time).toISOString().slice(0, 10).split("-");
    const url = canada
      ? "https://www150.statcan.gc.ca/n1/daily-quotidien/" +
        year.slice(2) +
        month +
        day +
        "/" +
        report +
        "-eng.htm"
      : "https://www.bls.gov/news.release/archives/" + report + "_" + month + day + year + ".htm";
    const values = officialValues(report, await (await download(url)).text());
    for (const row of target) if (row.time === time) row.value = values.get(row.name) ?? "";
    return target.some((r) => r.time === time && !r.value);
  });
  return (await Promise.allSettled(tasks)).some((t) => t.status === "rejected" || t.value === true);
}
