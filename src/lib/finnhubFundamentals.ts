import type { Config, Position, Thesis, ThesisFundamentals } from '../types';
import { finnhubGet } from './finnhub';
import { defaultPriceSymbol, enc, parsePriceSymbol } from './prices';

// Finnhub "basic financials" (/stock/metric, free plan, US listings only) fill the gaps
// in a thesis's fundamentals. Only empty fields and missing years are written; numbers
// already in the thesis are never replaced. Finnhub gives TTM percentages as 28.6 and
// the yearly series as decimals (0.286); everything is stored as decimals.

/** Finnhub's symbol for a position, or null when it is not listed in the US. */
export function finnhubSymbol(p: Position, cfg?: Config | null): string | null {
  const s = parsePriceSymbol((cfg?.priceSymbols || {})[p.t] || defaultPriceSymbol(p));
  return s.code === "US" ? s.base : null;
}

// TTM / latest values → fundamentals fields. `pct`: Finnhub gives a percentage.
const TTM: { field: keyof ThesisFundamentals; keys: string[]; pct?: boolean }[] = [
  { field: "grossMargin", keys: ["grossMarginTTM", "grossMarginAnnual"], pct: true },
  { field: "operatingMargin", keys: ["operatingMarginTTM", "operatingMarginAnnual"], pct: true },
  { field: "roe", keys: ["roeTTM", "roeRfy"], pct: true },
  { field: "roa", keys: ["roaTTM", "roaRfy"], pct: true },
  { field: "roic", keys: ["roiTTM", "roiAnnual"], pct: true },
  { field: "interestCoverage", keys: ["netInterestCoverageTTM", "netInterestCoverageAnnual"] },
  { field: "currentRatio", keys: ["currentRatioQuarterly", "currentRatioAnnual"] },
  { field: "quickRatio", keys: ["quickRatioQuarterly", "quickRatioAnnual"] },
  { field: "evEbitda", keys: ["evEbitdaTTM"] },
  { field: "peg", keys: ["pegTTM"] },
  { field: "beta", keys: ["beta"] },
  { field: "week52High", keys: ["52WeekHigh"] },
  { field: "week52Low", keys: ["52WeekLow"] },
];
// Yearly series → fundamentals.history metric (names as in FUND_METRICS).
const SERIES: Record<string, string> = {
  grossMargin: "grossMargin",
  operatingMargin: "operatingMargin",
  netMargin: "netMargin",
  roe: "roe",
  roa: "roa",
  roic: "roic",
  currentRatio: "currentRatio",
  totalDebtToEquity: "debtEquity",
  payoutRatio: "payout",
  pe: "pe",
  evEbitda: "evEbitda",
};
const YEARS = 15;

export interface FinnhubFill {
  thesis: Thesis;
  /** Fields and history metrics that got at least one number. */
  filled: string[];
}

/** Pure merge of a /stock/metric response into a thesis (exported for checks). */
export function mergeFinnhubMetrics(th: Thesis | undefined, json: any, today: string): FinnhubFill {
  const m = (json && json.metric) || {};
  const annual = (json && json.series && json.series.annual) || {};
  const f: ThesisFundamentals = { ...(th?.fundamentals || {}) };
  const filled: string[] = [];
  for (const t of TTM) {
    if (Number.isFinite(f[t.field] as number)) continue;
    const raw = t.keys.map((k) => m[k]).find((v) => Number.isFinite(v));
    if (raw == null) continue;
    (f as Record<string, unknown>)[t.field] = t.pct ? raw / 100 : raw;
    filled.push(t.field);
  }
  const hist: Record<string, Record<string, number>> = { ...(f.history || {}) };
  for (const [src, dst] of Object.entries(SERIES)) {
    const rows = Array.isArray(annual[src]) ? annual[src] : [];
    const own = { ...(hist[dst] || {}) };
    let added = 0;
    for (const r of rows.slice(0, YEARS)) {
      const y = typeof r?.period === "string" ? r.period.slice(0, 4) : "";
      if (!/^\d{4}$/.test(y) || !Number.isFinite(r.v) || Number.isFinite(own[y])) continue;
      own[y] = r.v;
      added++;
    }
    if (added) {
      hist[dst] = Object.fromEntries(Object.keys(own).sort().map((y) => [y, own[y]]));
      filled.push("history." + dst);
    }
  }
  if (!filled.length) return { thesis: th || {}, filled };
  f.history = hist;
  if (!f.source) f.source = "Finnhub";
  else if (!/finnhub/i.test(f.source)) f.source += " + Finnhub";
  if (!f.asOf) f.asOf = today;
  return { thesis: { ...(th || {}), fundamentals: f }, filled };
}

export async function fetchFinnhubFundamentals(symbol: string, key: string): Promise<any> {
  return finnhubGet("stock/metric?symbol=" + enc(symbol) + "&metric=all", key);
}
