// Quality Score inputs taken from the thesis data instead of typed by hand.
// fundamentals.history (latest full year; growth as a 5-year average) and dividends.history (DPS growth).
// The stored quality section keeps the hand-typed values; this layer replaces them where the data exists.
import type { QualityItem, Thesis, Theses } from '../types';
import { calcScore } from './scoring';
import { num } from './safety';

type Hist = Record<string, number> | undefined;
type AutoField = 'dy' | 'py' | 'buyback' | 'debt' | 'roic' | 'fcf' | 'opmar' | 'eps' | 'revgr' | 'g1' | 'g3' | 'g5' | 'g10' | 'str';

const years = (h: Hist) =>
  Object.keys(h || {})
    .filter((y) => num((h as Record<string, number>)[y]) != null)
    .sort((a, b) => Number(a) - Number(b));
const latest = (h: Hist) => {
  const ys = years(h);
  return ys.length ? (h as Record<string, number>)[ys[ys.length - 1]] : null;
};
/** Average yearly growth over the last up-to-5 years of a yearly growth-rate series (geometric); needs 3. */
export function avgGrowth(h: Hist, n = 5): number | null {
  const ys = years(h).slice(-n);
  if (ys.length < 3) return null;
  const prod = ys.reduce((a, y) => a * (1 + (h as Record<string, number>)[y]), 1);
  return prod > 0 ? Math.pow(prod, 1 / ys.length) - 1 : null;
}
/** Dividend per share by full year (partial years left out). */
function dpsByYear(th: Thesis | undefined): Map<number, number> {
  const m = new Map<number, number>();
  for (const h of th?.dividends?.history || []) if (!h.partial && num(h.dps) != null && (h.dps as number) > 0) m.set(h.year, h.dps as number);
  return m;
}
/** DPS growth per year over n years: latest full year vs n years before. */
export function dpsGrowth(m: Map<number, number>, n: number): number | null {
  if (!m.size) return null;
  const last = Math.max(...m.keys());
  const a = m.get(last - n);
  const b = m.get(last) as number;
  return a ? Math.pow(b / a, 1 / n) - 1 : null;
}
/** Consecutive years of DPS increases ending at the latest full year. */
export function dpsStreak(m: Map<number, number>): number {
  if (!m.size) return 0;
  let y = Math.max(...m.keys());
  let n = 0;
  while (m.has(y - 1) && (m.get(y) as number) > (m.get(y - 1) as number)) {
    n++;
    y--;
  }
  return n;
}

/** Quality item with the values derived from the thesis; `auto` lists the fields that came from it. */
export function autoQualityItem(q: QualityItem, th: Thesis | undefined): QualityItem {
  if (!th) return { ...q, sc: calcScore(q) };
  const H = th.fundamentals?.history || {};
  const out: QualityItem = { ...q };
  const auto: AutoField[] = [];
  const set = (k: AutoField, v: number | null) => {
    if (v == null || !Number.isFinite(v)) return;
    out[k] = v;
    auto.push(k);
  };
  set('dy', latest(H.dividendYield));
  // REITs: payout on accounting earnings is meaningless (depreciation); the hand-typed AFFO payout stays.
  if (q.sec !== 'Real Estate') set('py', latest(H.payout));
  set('buyback', latest(H.buybackYield));
  set('debt', latest(H.netDebtEbitda));
  set('roic', latest(H.roic));
  set('fcf', latest(H.fcfYield));
  set('opmar', latest(H.operatingMargin));
  set('eps', avgGrowth(H.epsGrowth));
  set('revgr', avgGrowth(H.revenueGrowth));
  const dps = dpsByYear(th);
  for (const [k, n] of [['g1', 1], ['g3', 3], ['g5', 5], ['g10', 10]] as const) set(k, dpsGrowth(dps, n));
  // The history is short; a longer hand-typed streak is kept.
  const streak = dpsStreak(dps);
  if (streak > (q.str ?? 0)) set('str', streak);
  out.auto = auto;
  out.sc = calcScore(out);
  return out;
}

export function applyAutoQuality(qual: QualityItem[], teses: Theses | null): QualityItem[] {
  return qual.map((q) => autoQualityItem(q, teses?.[q.t]));
}
