import type { Release } from "../../lib/economicCalendar.ts";

export const lookbackMs = 35 * 86_400_000;
// Each group refers to a single dated bulletin. The first field is the currency.
const reports = {
  empsit: ["USD", "Non-Farm Employment Change", "Average Hourly Earnings m/m", "Unemployment Rate"],
  cpi: ["USD", "CPI m/m", "CPI y/y", "Core CPI m/m", "Core CPI y/y"],
  ppi: ["USD", "PPI m/m", "Core PPI m/m"],
  fed: ["USD", "Federal Funds Rate"],
  usIncome: ["USD", "Personal Income m/m", "Personal Spending m/m", "Core PCE Price Index m/m"],
  boc: ["CAD", "Overnight Rate"],
  t001a: ["CAD", "CPI m/m", "GDP m/m", "Employment Change", "Unemployment Rate"],
  t004a: ["CAD", "Median CPI y/y", "Trimmed CPI y/y", "Core CPI m/m"],
  ukCpi: ["GBP", "CPI y/y", "Core CPI y/y"],
  ukJobs: ["GBP", "Unemployment Rate", "Average Earnings Index 3m/y"],
  ukOutput: ["GBP", "GDP m/m", "Industrial Production m/m", "Manufacturing Production m/m", "Construction Output m/m"],
  ukRetail: ["GBP", "Retail Sales m/m"],
  ukQuarter: ["GBP", "Final GDP q/q"],
  boe: ["GBP", "Official Bank Rate"],
  euFlash: ["EUR", "CPI Flash Estimate y/y", "Core CPI Flash Estimate y/y"],
  euCpi: ["EUR", "Final CPI y/y", "Final Core CPI y/y"],
  euOutput: ["EUR", "Revised GDP q/q", "Final Employment Change q/q"],
  euJobs: ["EUR", "Unemployment Rate"],
  euPpi: ["EUR", "PPI m/m"],
  euRetail: ["EUR", "Retail Sales m/m"],
  euIndustry: ["EUR", "Industrial Production m/m"],
  euTrade: ["EUR", "Trade Balance"],
  ecb: ["EUR", "Main Refinancing Rate"],
  nzOutput: ["NZD", "GDP q/q"],
  snb: ["CHF", "SNB Policy Rate"],
  rba: ["AUD", "Cash Rate"],
  jpJobs: ["JPY", "Unemployment Rate"],
  cnPrices: ["CNY", "CPI y/y", "PPI y/y"],
  cnActivity: ["CNY", "Industrial Production y/y", "Retail Sales y/y", "Fixed Asset Investment ytd/y", "Unemployment Rate"],
} satisfies Record<string, string[]>;
type Report = keyof typeof reports;

type Download = (url: string) => Promise<Response>;
const monthName = (date: Date) => date.toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
const dateLabel = (date: Date) => date.toLocaleDateString("en-GB", {
  day: "numeric", month: "long", year: "numeric", timeZone: "UTC",
});
function period(date: Date, offset: number) {
  const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - offset, 1));
  return monthName(month) + " " + month.getUTCFullYear();
}

async function reportSource(report: Report, date: Date, download: Download) {
  const iso = date.toISOString().slice(0, 10);
  const [year, month, day] = iso.split("-");
  const compact = year + month + day;
  const ons = "https://www.ons.gov.uk/";
  const last = period(date, 1).replace(" ", "").toLowerCase();
  const current = monthName(date).toLowerCase();
  switch (report) {
    case "cnPrices":
    case "cnActivity": {
      const base = "https://www.stats.gov.cn/sj/zxfb/";
      const titles = [];
      for (const page of ["", "index_1.html"]) {
        const index = await (await download(base + page)).text();
        for (const [, path, title] of index.matchAll(/href="\.\/(\d{6}\/t\d{8}_\d+\.html)"[^>]*title=['"]([^'"]+)['"]/g)) {
          if (!path.startsWith(year + month + "/t" + compact + "_")) continue;
          if (report === "cnActivity" && /月份.*经济运行/.test(title)) return base + path;
          if (report === "cnPrices" && /月份(居民消费价格|工业生产者出厂价格)/.test(title)) titles.push(title);
        }
        if (new Set(titles).size >= 2) break;
      }
      // NBS publishes the annual changes in its dated release titles.
      return titles.length ? { text: titles.join("\n") } : null;
    }
    case "jpJobs": return "https://www.stat.go.jp/data/roudou/sokuhou/tsuki/";
    case "snb": return "https://www.snb.ch/en/publications/communication/press-releases-restricted/pre_" + compact;
    case "boc": return "https://www.bankofcanada.ca/" + year + "/" + month + "/fad-press-release-" + iso + "/";
    case "rba": {
      const base = "https://www.rba.gov.au/media-releases/" + year + "/";
      const list = await (await download(base)).text();
      const entry = list.match(/<article\b[^>]*>[\s\S]*?<\/article>/gi)?.find(article =>
        article.includes('datetime="' + iso + "T") && article.includes("Monetary Policy Decision"));
      const id = entry?.match(/\/(mr-\d{2}-\d+\.html)"/)?.[1];
      return id ? base + id : null;
    }
    case "usIncome": return "https://www.bea.gov/news/" + year + "/personal-income-and-outlays-" + period(date, 1).toLowerCase().replace(" ", "-");
    case "ukQuarter": {
      const start = period(date, 5).split(" ")[0];
      return ons + "economy/grossdomesticproductgdp/bulletins/quarterlynationalaccounts/" + (start + "to" + period(date, 3)).replace(" ", "").toLowerCase();
    }
    case "ukCpi": return ons + "economy/inflationandpriceindices/bulletins/consumerpriceinflation/" + last;
    case "ukRetail": return ons + "businessindustryandtrade/retailindustry/bulletins/retailsales/" + last;
    case "ukJobs": return ons + "employmentandlabourmarket/peopleinwork/employmentandemployeetypes/bulletins/uklabourmarket/" + current + year;
    case "ukOutput": return ons + "economy/grossdomesticproductgdp/bulletins/gdpmonthlyestimateuk/" + period(date, 2).replace(" ", "").toLowerCase();
    case "boe": return "https://www.bankofengland.co.uk/monetary-policy-summary-and-minutes/" + year + "/" + current + "-" + year;
    case "fed": return "https://www.federalreserve.gov/newsevents/pressreleases/monetary" + compact + "a.htm";
    case "ecb": {
      const base = "https://www.ecb.europa.eu";
      const feed = await (await download(base + "/rss/press.html")).text();
      const prefix = "/press/pr/date/" + year + "/html/ecb.mp" + compact.slice(2) + "~";
      const hash = feed.split(prefix)[1]?.match(/^([a-f0-9]+)\.en\.html/)?.[1];
      return hash ? base + prefix + hash + ".en.html" : null;
    }
    case "nzOutput": return "https://www.stats.govt.nz/information-releases/gross-domestic-product-" + period(date, 3).replace(" ", "-").toLowerCase() + "-quarter/";
    case "t001a":
    case "t004a": return "https://www150.statcan.gc.ca/n1/daily-quotidien/" + compact.slice(2) + "/" + report + "-eng.htm";
    case "empsit":
    case "cpi":
    case "ppi": return "https://www.bls.gov/news.release/archives/" + report + "_" + month + day + year + ".htm";
    default: {
      const section = { euFlash: 2, euCpi: 2, euOutput: 2, euJobs: 3, euPpi: 4, euRetail: 4, euIndustry: 4, euTrade: 6 }[report];
      return "https://ec.europa.eu/eurostat/web/products-euro-indicators/w/" + section + "-" + day + month + year + "-ap";
    }
  }
}

function plain(html: string) {
  return html.replace(/<[^>]*>/g, " ").replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/g, "&").replace(/&minus;|&#8722;|−/g, "-").replace(/\s+/g, " ").trim();
}

// Only read the dated bulletin, never substitute a revised time series.
export function officialValues(report: Report, html: string, date?: Date) {
  const rows = Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), (m) =>
    Array.from(m[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi), (c) => plain(c[1])),
  );
  const values = new Map<string, string>();
  function line(label: RegExp) {
    return rows.find((r) => label.test(r[0] ?? "")) ?? [];
  }
  function put(name: string, raw?: string, unit = "%") {
    if (raw && /^[-+]?\d+(?:\.\d+)?$/.test(raw)) values.set(name, raw + unit);
  }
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
  if (report === "t001a") {
    put("CPI m/m", line(/^All-items$/)[4]);
    if (rows[1]?.[6] === "month-to-month % change") put("GDP m/m", line(/^All industries$/)[6]);
    if (rows[1]?.[4]?.startsWith("change in thousands") && rows[2]?.[0]?.startsWith("15 years and over, total")) {
      put("Employment Change", line(/^Employment$/)[4], "K");
      put("Unemployment Rate", line(/^Unemployment rate$/)[2]);
    }
  }
  if (!date) return values;
  const text = plain(html);
  const published = dateLabel(date);
  function signed(name: string, match?: RegExpMatchArray | null) {
    if (match) put(name, (/fell|fallen|decreased|下降|下跌/i.test(match[1]) ? "-" : "") + match[2]);
  }
  if (report === "cnPrices") {
    signed("CPI y/y", text.match(/月份居民消费价格同比(上涨|下降)([\d.]+)%/));
    signed("PPI y/y", text.match(/月份工业生产者出厂价格同比(上涨|下降)([\d.]+)%/));
  }
  if (report === "cnActivity") {
    const article = text.replace(/\s/g, "");
    if (!article.includes(date.toISOString().slice(0,10).replaceAll("-", "/"))) return values;
    signed("Industrial Production y/y", article.match(/(?:^|[^\d—])\d+月份，全国规模以上工业增加值同比(增长|下降)([\d.]+)%/));
    signed("Retail Sales y/y", article.match(/(?:^|[^\d—])\d+月份，社会消费品零售总额[\d.]+亿元，同比(增长|下降)([\d.]+)%/));
    signed("Fixed Asset Investment ytd/y", article.match(/1—\d+月份，全国固定资产投资（不含农户）[\d.]+亿元，同比(增长|下降)([\d.]+)%/));
    put("Unemployment Rate", article.match(/全国城镇调查失业率为([\d.]+)%/)?.[1]);
  }
  if (report === "jpJobs") {
    const day = date.toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" });
    const article = text.replace(/\s/g, "");
    if (article.includes(day + "公表")) put("Unemployment Rate", article.match(/完全失業率（季節調整値）は([\d.]+)％/)?.[1]);
  }
  if (report === "usIncome" && text.includes("Personal Income and Outlays, " + period(date, 1))
    && text.includes(monthName(date) + " " + date.getUTCDate() + ", " + date.getUTCFullYear())) {
    signed("Personal Income m/m", text.match(/Personal income (increased|decreased) [^(]{1,40}\(([\d.]+) percent at a monthly rate/i));
    signed("Personal Spending m/m", text.match(/personal consumption expenditures \(PCE\) (increased|decreased) [^(]{1,40}\(([\d.]+) percent/i));
    signed("Core PCE Price Index m/m", text.match(/From the preceding month,[^.]{1,90}[\d.]+ percent\s*\. Excluding food and energy, the PCE price index (increased|decreased) ([\d.]+) percent/i));
  }
  if (report.startsWith("eu")) {
    if (!text.includes("Euro indicators " + published)) return values;
    if (report === "euFlash" || report === "euCpi") {
      const flash = report === "euFlash";
      if (flash !== text.includes("Flash estimate -") || !rows.some(r => r.includes("Annual rate") && r.includes("Monthly rate"))) return values;
      // Penultimate column is y/y. Flash estimates have an "e" suffix.
      const annual = (label: RegExp) => line(label).at(-2)?.replace(/\s*e$/, "");
      put(flash ? "CPI Flash Estimate y/y" : "Final CPI y/y", annual(/^All-items HICP$/));
      put(flash ? "Core CPI Flash Estimate y/y" : "Final Core CPI y/y", annual(/^energy, food, alcohol & tobacco$/));
    }
    if (report === "euOutput") {
      for (const [heading, name] of [["Growth rates of GDP in volume", "Revised GDP q/q"],
        ["Growth rates of employment in persons", "Final Employment Change q/q"]]) {
        const i = rows.findIndex(r => r[0]?.startsWith(heading));
        if (i >= 0 && rows[i+1]?.[1]?.includes("previous quarter") && rows[i+3]?.[0] === "Euro area"
          && rows[i+3].length === 9) put(name, rows[i+3][4]);
      }
    }
    if (report === "euJobs" && rows[0]?.[0] === "Seasonally adjusted unemployment, totals"
      && rows[1]?.[1] === "Rates (%)" && line(/^Euro area$/).length === 11) {
      put("Unemployment Rate", line(/^Euro area$/)[5]);
    }
    const heading = rows[0]?.[0] ?? "";
    if (heading.includes("previous month") && rows[2]?.[0] === "Euro area") {
      if (report === "euPpi" && heading.startsWith("Industrial producer prices")) put("PPI m/m", line(/^Total industry$/).at(-1));
      if (report === "euIndustry" && heading.startsWith("Industrial production")) put("Industrial Production m/m", line(/^Total industry$/).at(-1));
      if (report === "euRetail" && heading.startsWith("Volume of retail trade")) put("Retail Sales m/m", line(/^Total retail trade$/).at(-1));
    }
    if (report === "euTrade") {
      const i = rows.findIndex(r => r[0]?.startsWith("EA and EU trade - seasonally adjusted data"));
      if (i >= 0 && rows[i+2]?.[0] === "Euro area" && rows[i+5]?.[0] === "Balance") put("Trade Balance", rows[i+5][2], "B");
    }
  }
  if (report.startsWith("uk")) {
    if (!text.includes("Release date: " + published)) return values;
    if (report === "ukQuarter") signed("Final GDP q/q", text.match(/UK gross domestic product \(GDP\) is estimated to have (grown|fallen|increased|decreased) by ([\d.]+)% in Quarter/i));
    if (report === "ukCpi") {
      const i = rows.findIndex(r => r[1] === "CPI 12-month rate (%)");
      if (i >= 0 && rows[i+1]?.[2] === period(date, 1)) {
        put("CPI y/y", line(/^CPI All items$/)[2]);
        put("Core CPI y/y", line(/\(core CPI\)$/)[2]);
      }
    }
    const reference = period(date, 2);
    if (report === "ukJobs") {
      put("Unemployment Rate", text.match(new RegExp("UK unemployment rate for people aged 16 years and over was estimated at ([\\d.]+)% in [A-Za-z]+ to " + reference))?.[1]);
      put("Average Earnings Index 3m/y", text.match(new RegExp("Annual growth in total earnings [(]including bonuses[)] was ([\\d.]+)% in [A-Za-z]+ to " + reference))?.[1]);
    }
    // Require both the monthly label and its reference month. A bulletin
    // also contains quarterly growth and revisions to earlier periods.
    function monthly(name: string, label: string, month: string) {
      const match = text.match(new RegExp(label + " (?:is estimated to have )?(?:(grew|grown|rose|risen|increased|fell|fallen|decreased) by ([\\d.]+)%|saw no growth|remained flat) in " + month, "i"));
      if (match && !match[1]) put(name, "0.0");
      else signed(name, match);
    }
    if (report === "ukOutput") {
      monthly("GDP m/m", "Monthly GDP", reference);
      monthly("Industrial Production m/m", "On the month, production output", reference);
      monthly("Manufacturing Production m/m", "Manufacturing output", reference);
      monthly("Construction Output m/m", "Monthly construction output", reference);
    }
    if (report === "ukRetail") monthly("Retail Sales m/m", "Retail sales volumes are estimated to have", period(date, 1));
  }
  if (report === "snb" && text.includes(published)) {
    const rate = text.match(/SNB policy rate (?:unchanged at|by [\d.]+ percentage points? to) ([\d.]+)%/i);
    if (rate) put("SNB Policy Rate", Number(rate[1]).toFixed(2));
  }
  if (report === "rba" && text.includes("Date " + published)) {
    put("Cash Rate", text.match(/cash rate target (?:unchanged at|by \d+ basis points to) ([\d.]+) per cent/)?.[1]);
  }
  if (report === "boc") {
    const rate = text.match(/target for the overnight rate (?:by \d+ basis points to|at) ([\d.]+)%/i);
    if (rate) put("Overnight Rate", Number(rate[1]).toFixed(2));
  }
  if (report === "boe" && text.includes("Published on " + published)) {
    const rate = plain(html.match(/<title>([^<]+)<\/title>/i)?.[1] ?? "").match(/Bank Rate (?:maintained at|increased to|reduced to) ([\d.]+)%/i);
    if (rate) put("Official Bank Rate", Number(rate[1]).toFixed(2));
  }
  if (report === "fed") {
    const target = text.match(/target range for the federal funds rate [^.]{0,60}?\d(?:-\d\/4)? to (\d)(?:-([123])\/4|-1\/2)? percent/i);
    if (target) put("Federal Funds Rate", (Number(target[1]) + (target[0].includes("-1/2 percent") ? 0.5 : Number(target[2] ?? 0) / 4)).toFixed(2));
  }
  if (report === "ecb" && text.includes("Monetary policy decisions " + published)) {
    put("Main Refinancing Rate", text.match(/the main refinancing operations and the marginal lending facility [^%]{1,80}%, ([\d.]+)% and [\d.]+% respectively/i)?.[1]);
  }
  if (report === "nzOutput") {
    const local = date.toLocaleDateString("en-GB", { timeZone: "Pacific/Auckland", day: "numeric", month: "long", year: "numeric" });
    const summary = html.match(/<meta name="description" content="GDP (rose|fell) ([\d.]+) percent in the ([A-Za-z]+ \d{4}) quarter/i);
    if (summary && summary[3] === period(date, 3) && html.includes("&quot;DateString&quot;:&quot;" + local + "&quot;")) {
      put("GDP q/q", (summary[1] === "fell" ? "-" : "") + summary[2]);
    }
  }
  return values;
}

export async function supplement(rows: Release[], download: Download, now = Date.now()) {
  const jobs: Array<() => Promise<boolean>> = [];
  for (const report of Object.keys(reports) as Report[]) {
    const [currency, ...fields] = reports[report];
    const groups = new Map<number, Release[]>();
    for (const row of rows) {
      if (row.currency !== currency || row.value || !fields.includes(row.name)
        || row.time > now || now - row.time >= lookbackMs) continue;
      const group = groups.get(row.time) ?? [];
      group.push(row);
      groups.set(row.time, group);
    }
    for (const [time, group] of groups) {
      jobs.push(async () => {
        const date = new Date(time);
        const source = await reportSource(report, date, download);
        if (!source) return true;
        let html: string;
        if (typeof source === "string") {
          const response = await download(source);
          html = report === "jpJobs" ? new TextDecoder("shift_jis").decode(await response.arrayBuffer()) : await response.text();
        } else html = source.text;
        const values = officialValues(report, html, date);
        for (const row of group) row.value = values.get(row.name) ?? "";
        return group.some(r => !r.value);
      });
    }
  }
  // Bound connections on cold starts. One blocked publisher must not prevent
  // another from completing, or delay the whole calendar indefinitely.
  let incomplete = false;
  const deadline = Date.now() + 24_000;
  async function run() {
    while (jobs.length && Date.now() < deadline) {
      const job = jobs.shift();
      if (job && await job().catch(() => true)) incomplete = true;
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, run));
  return incomplete || jobs.length > 0;
}
