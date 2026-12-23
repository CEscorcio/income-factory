import type { BenchmarkCache } from '../types';
import { CUR_YEAR } from './constants';
import { avCheck, avCount } from './priceApi';
import { enc } from './prices';

// ── Benchmarks from Alpha Vantage monthly adjusted closes (dividends reinvested) ──
// S&P 500 ≈ SPY, MSCI World ≈ URTH (both US-listed ETFs, so after their small fees).
export const BENCHMARKS = [
  { key: "sp500", symbol: "SPY", label: "S&P 500" },
  { key: "msciWorld", symbol: "URTH", label: "MSCI World" },
];
export async function fetchMonthlyAdjusted(symbol: string, key: string): Promise<{ date: string; adj: number }[]> {
  avCount();
  const res = await fetch(
    `https://www.alphavantage.co/query?function=TIME_SERIES_MONTHLY_ADJUSTED&symbol=${enc(symbol)}&apikey=${enc(key)}`,
  );
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  avCheck(json, key);
  const ts = json["Monthly Adjusted Time Series"];
  if (!ts) throw new Error("Resposta sem série mensal para " + symbol + ".");
  return Object.entries(ts as Record<string, Record<string, string>>)
    .map(([date, v]) => ({ date, adj: parseFloat(v["5. adjusted close"]) }))
    .filter((x) => Number.isFinite(x.adj) && x.adj > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}
// Calendar-year total returns from month-end adjusted closes; the current year is "YYYY YTD".
export function yearlyReturns(
  series: { date: string; adj: number }[],
  startYear: number,
): { byYear: Record<string, number>; asOf: string } {
  const lastOf = (y: number) => {
    const pts = series.filter((x) => x.date.startsWith(String(y)));
    return pts.length ? pts[pts.length - 1] : null;
  };
  const last = series[series.length - 1];
  const lastYear = parseInt(last.date.slice(0, 4));
  const out: Record<string, number> = {};
  for (let y = startYear; y <= lastYear; y++) {
    const prev = lastOf(y - 1),
      cur = lastOf(y);
    if (!prev || !cur) continue;
    out[y === CUR_YEAR ? y + " YTD" : String(y)] = Math.round((cur.adj / prev.adj - 1) * 10000) / 10000;
  }
  return { byYear: out, asOf: last.date };
}
// Fetches both benchmarks (2 Alpha Vantage requests, 13 s apart) and returns the new
// cfg.benchmarkCache. onStep(text) reports progress.
export async function fetchBenchmarkCache(
  cache: BenchmarkCache | null | undefined,
  key: string,
  onStep?: (text: string) => void,
): Promise<BenchmarkCache> {
  const startYear = Math.min(
    2023,
    ...Object.keys(cache?.sp500?.byYear || {})
      .map((k) => parseInt(k))
      .filter(Number.isFinite),
  );
  const next: BenchmarkCache = { ...(cache || {}) };
  let asOf = null as string | null;
  for (let i = 0; i < BENCHMARKS.length; i++) {
    const b = BENCHMARKS[i];
    if (i > 0) await new Promise((r) => setTimeout(r, 13000));
    if (onStep) onStep(`A obter ${b.label} (${b.symbol})…`);
    const r = yearlyReturns(await fetchMonthlyAdjusted(b.symbol, key), startYear);
    next[b.key as 'sp500' | 'msciWorld'] = {
      byYear: r.byYear,
      source: b.symbol + " · Alpha Vantage, fecho mensal ajustado (dividendos reinvestidos)",
    };
    asOf = asOf && asOf < r.asOf ? asOf : r.asOf;
  }
  next.asOf = asOf ?? undefined;
  return next;
}
// Monthly data: refresh once the data no longer reaches the current month (a month has closed since).
export function benchmarksStale(cache: BenchmarkCache | null | undefined, today: string): boolean {
  return !cache?.asOf || cache.asOf.slice(0, 7) < today.slice(0, 7);
}
