export const markets: Record<string, string> = {
  USD: "美国",
  EUR: "欧元区",
  GBP: "英国",
  JPY: "日本",
  CAD: "加拿大",
  AUD: "澳大利亚",
  CNY: "中国",
  NZD: "新西兰",
  CHF: "瑞士",
};
const regions: Record<string, string> = {
  German: "德国",
  French: "法国",
  Italian: "意大利",
  Spanish: "西班牙",
  Belgian: "比利时",
  Dutch: "荷兰",
  Greek: "希腊",
  Irish: "爱尔兰",
  Portuguese: "葡萄牙",
};
export type Release = { time: number; currency: string; name: string; score: number; value: string };
export function country(row: Release) {
  return (row.currency === "EUR" && regions[row.name.split(" ")[0]]) || markets[row.currency];
}

export function fromHistory(data: { names: string[]; rows: string[] }) {
  return data.rows.map((line) => {
    const [seconds, currency, score, id, ...value] = line.split("|");
    return {
      time: Number(seconds) * 1000,
      currency,
      score: Number(score),
      name: data.names[Number(id)],
      value: value.join("|"),
    };
  });
}

function release(time: number, currency: string, impact: string, name: string, value = ""): Release[] {
  const score = ["", "Low", "Medium", "High"].indexOf(impact);
  if (!Number.isFinite(time) || !Object.hasOwn(markets, currency) || score < 1 || !name || name.length > 160)
    return [];
  return [{ time, currency, score, name, value: value.slice(0, 64) }];
}

export function weekly(data: Record<string, string>[]) {
  return data.flatMap((r) => release(Date.parse(r.date), r.country, r.impact, r.title));
}
export function annual(csv: string) {
  return csv
    .split(/\r?\n/)
    .slice(1)
    .flatMap((line) => {
      const [date, time, currency, impact, name, value] = line
        .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((s) => s.replace(/^"|"$/g, "").replaceAll('""', '"'));
      if (!/^\d{1,2}:\d\d$/.test(time)) return [];
      return release(Date.parse(date + " " + time + " UTC"), currency, impact, name, value);
    });
}

export function mergeCalendar(...sets: Release[][]) {
  const map = new Map<string, Release>();
  for (const rows of sets)
    for (const row of rows) {
      const key = [row.time, row.currency, row.name].join("|");
      const old = map.get(key);
      map.set(key, !row.value && old?.value && old.time === row.time ? { ...row, value: old.value } : row);
    }
  return [...map.values()].sort((a, b) => a.time - b.time || b.score - a.score);
}

export function details(rows: Release[], index: number, clock: number) {
  const row = rows[index];
  let prior = "—";
  for (let i = index - 1; i >= 0; i--) {
    const last = rows[i];
    if (last.currency === row.currency && last.name === row.name) {
      if (last.time <= clock) prior = last.value || "—";
      break;
    }
  }
  // Statistics Canada discontinued CPI-common with the November 2026 release.
  const retired =
    row.currency === "CAD" && row.name === "Common CPI y/y" && row.time >= Date.UTC(2026, 11, 14, 13, 30);
  return { prior, actual: row.time > clock ? null : retired ? "已停发" : row.value || "—" };
}
export function lowerBound(rows: Release[], time: number) {
  let lo = 0,
    hi = rows.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (rows[mid].time < time) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export const names: Record<string, string> = {
  "Non-Farm Employment Change": "非农新增就业",
  "Unemployment Rate": "失业率",
  "CPI y/y": "CPI 同比",
  "CPI m/m": "CPI 环比",
  "Median CPI y/y": "CPI 中位数同比",
  "Trimmed CPI y/y": "CPI 截尾均值同比",
  "Common CPI y/y": "CPI 共同因子同比",
  "Core CPI m/m": "核心 CPI 环比",
  "Core CPI y/y": "核心 CPI 同比",
  "Unemployment Claims": "初请失业金人数",
  "Employment Change": "就业人数变化",
  "Retail Sales m/m": "零售销售环比",
  "Federal Funds Rate": "联邦基金利率",
  "Cash Rate": "现金利率",
  "Official Bank Rate": "银行利率",
  "GDP q/q": "GDP 季环比",
  "GDP y/y": "GDP 同比",
  "Trade Balance": "贸易差额",
  "Crude Oil Inventories": "原油库存",
  "ADP Non-Farm Employment Change": "ADP 非农就业变化",
  "Average Hourly Earnings m/m": "平均时薪环比",
};

export const flags: Record<string, string> = Object.fromEntries(
  [...Object.values(markets), ...Object.values(regions)].map((name, i) => [
    name,
    "us eu gb jp ca au cn nz ch de fr it es be nl gr ie pt".split(" ")[i],
  ]),
);
export type EconomicFilter = { enabled: boolean; scores: number[]; countries: string[]; keywords: string };
export const defaultEconomicFilter: EconomicFilter = {
  enabled: true,
  scores: [3, 2, 1],
  countries: Object.keys(flags),
  keywords: "",
};
export function normalizeEconomicFilter(value?: Partial<EconomicFilter> | null): EconomicFilter {
  return {
    enabled: value?.enabled !== false,
    scores: defaultEconomicFilter.scores.filter((n) => !Array.isArray(value?.scores) || value.scores.includes(n)),
    countries: Object.keys(flags).filter((c) => !Array.isArray(value?.countries) || value.countries.includes(c)),
    keywords: typeof value?.keywords === "string" ? value.keywords.slice(0, 200) : "",
  };
}
export function filterReleases(rows: Release[], filter: EconomicFilter) {
  if (!filter.enabled) return [];
  const terms = filter.keywords
    .toLowerCase()
    .split(/[,，、]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const allowed = new Set(filter.countries);
  return rows.filter(
    (row) =>
      filter.scores.includes(row.score) &&
      allowed.has(country(row)) &&
      (!terms.length ||
        terms.some((term) => (row.name + " " + (names[row.name] ?? "")).toLowerCase().includes(term))),
  );
}

// MT4 serializes broker wall time as epoch seconds. Round out tick latency
// so an offset of 7199 seconds cannot move a release into the preceding bar.
export function calendarOffsetMs(serverOffsetSeconds?: number) {
  return serverOffsetSeconds == null || !Number.isFinite(serverOffsetSeconds)
    ? 0
    : Math.round(serverOffsetSeconds / 900) * 900_000;
}
