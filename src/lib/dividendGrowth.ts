import type { Config, DividendEvent, Position, Transaction } from '../types';
import { makeFxLookup } from './fx';
import { isBond } from './assets';
import { payDate } from './dividendEvents';

// ── Where the growth of the dividends came from ────────────────────────────
// Splits the change of the dividends received from one complete year to the next
// (in EUR) into three parts:
//   empresas  – the companies paid more or less per share (in their own currency);
//   câmbio    – the USD/EUR rate moved (USD positions, year-average ECB rates);
//   carteira  – shares bought or sold.
// Only yearly totals per position are stored (divByYear, in the position's currency),
// so a year's "shares held" is the average over the year, or, for US positions with
// dividend dates (cfg.dividendEvents), the shares held before each ex-date, weighted by
// that payment. A position splits three ways only when it was held for the whole of
// both years and paid in the first one; any other change (new, sold, a year with a gap)
// counts as carteira.

export interface GrowthYear {
  year: number;
  /** Dividends received in EUR the year before and this year. */
  prev: number;
  total: number;
  empresas: number;
  cambio: number;
  carteira: number;
}

export interface CompanyChange {
  t: string;
  cat: Position['cat'];
  /** Change of the dividend per share received, in the company's currency. */
  changePct: number;
  /** Effect on this year's dividends, in EUR (the empresas part). */
  impact: number;
}

export interface DividendGrowth {
  years: GrowthYear[];
  /** Per year: companies that raised or cut, biggest effect first. */
  companies: Record<number, { up: CompanyChange[]; down: CompanyChange[] }>;
  /** Positions with dividends but without transactions (left in carteira). */
  noHistory: number;
}

const iso = (y: number, md: string) => String(y) + "-" + md;

function sortedTx(p: Position): Transaction[] {
  return (p.transactions || []).filter((tx) => tx.date && tx.n > 0).sort((a, b) => a.date.localeCompare(b.date));
}
/** Shares held at the end of `date` (strictly before when `before`). */
function sharesOn(txs: Transaction[], date: string, before = false): number {
  let n = 0;
  for (const tx of txs) {
    if (before ? tx.date >= date : tx.date > date) break;
    n += tx.type === "buy" ? tx.n : -tx.n;
  }
  return Math.max(0, n);
}
/** Average shares held over the year, by days. */
function averageShares(txs: Transaction[], year: number): number {
  const start = Date.parse(iso(year, "01-01"));
  const end = Date.parse(iso(year + 1, "01-01"));
  let n = sharesOn(txs, iso(year, "01-01"), true);
  let t = start;
  let acc = 0;
  for (const tx of txs) {
    const d = Date.parse(tx.date);
    if (d < start) continue;
    if (d >= end) break;
    acc += n * (d - t);
    t = d;
    n = Math.max(0, n + (tx.type === "buy" ? tx.n : -tx.n));
  }
  acc += n * (end - t);
  return acc / (end - start);
}
/** Held (shares > 0) every day of the year. */
function heldAllYear(txs: Transaction[], year: number): boolean {
  if (sharesOn(txs, iso(year, "01-01"), true) <= 0) return false;
  let n = sharesOn(txs, iso(year, "01-01"), true);
  for (const tx of txs) {
    if (tx.date < iso(year, "01-01")) continue;
    if (tx.date > iso(year, "12-31")) break;
    n += tx.type === "buy" ? tx.n : -tx.n;
    if (n <= 1e-9) return false;
  }
  return true;
}
/** Shares that earned the year's dividends. */
function earningShares(txs: Transaction[], year: number, events: DividendEvent[] | undefined): number {
  const inYear = (events || []).filter((e) => payDate(e).startsWith(String(year)));
  const w = inYear.reduce((s, e) => s + e.amount, 0);
  if (w > 0) {
    const s = inYear.reduce((acc, e) => acc + sharesOn(txs, e.ex, true) * e.amount, 0) / w;
    if (s > 0) return s;
  }
  return averageShares(txs, year);
}

export function dividendGrowth(
  pos: Position[] | null | undefined,
  sold: Position[] | null | undefined,
  cfg: Config | null | undefined,
  currentYear = new Date().getFullYear(),
): DividendGrowth {
  const fx = makeFxLookup(cfg);
  const rate = (p: Position, y: number) => (p.cat === "USD" ? fx.avg(String(y)) : 1);
  const all = [...(pos || []), ...(sold || [])].filter((p) => !isBond(p));
  const yearsWithDiv = all.flatMap((p) => Object.keys(p.divByYear || {}).filter((y) => /^\d{4}$/.test(y) && (p.divByYear![y] || 0) > 0).map(Number));
  const noHistory = all.filter((p) => !sortedTx(p).length && Object.values(p.divByYear || {}).some((v) => v > 0)).length;
  const empty = { years: [], companies: {}, noHistory };
  if (!yearsWithDiv.length) return empty;
  const firstYear = Math.min(...yearsWithDiv);
  const years: GrowthYear[] = [];
  const companies: DividendGrowth['companies'] = {};
  for (let y = firstYear + 1; y <= currentYear - 1; y++) {
    const row: GrowthYear = { year: y, prev: 0, total: 0, empresas: 0, cambio: 0, carteira: 0 };
    const up: CompanyChange[] = [];
    const down: CompanyChange[] = [];
    for (const p of all) {
      const i0 = p.divByYear?.[String(y - 1)] || 0;
      const i1 = p.divByYear?.[String(y)] || 0;
      const r0 = rate(p, y - 1);
      const r1 = rate(p, y);
      row.prev += i0 / r0;
      row.total += i1 / r1;
      if (!i0 && !i1) continue;
      const txs = sortedTx(p);
      if (txs.length && i0 > 0 && heldAllYear(txs, y - 1)) {
        const events = cfg?.dividendEvents?.[p.t]?.events;
        const s0 = earningShares(txs, y - 1, events);
        // A year with nothing received counts as a company cut only if still held all year.
        const keptAll = heldAllYear(txs, y);
        const s1 = i1 > 0 ? earningShares(txs, y, events) : keptAll ? averageShares(txs, y) : 0;
        if (s0 > 0 && s1 > 0) {
          const d0 = i0 / s0;
          const d1 = i1 / s1;
          const emp = (s0 * (d1 - d0)) / r1;
          row.empresas += emp;
          row.cambio += s0 * d0 * (1 / r1 - 1 / r0);
          row.carteira += ((s1 - s0) * d1) / r1;
          if (keptAll) {
            const changePct = d1 / d0 - 1;
            if (changePct > 0.01) up.push({ t: p.t, cat: p.cat, changePct, impact: emp });
            else if (changePct < -0.01) down.push({ t: p.t, cat: p.cat, changePct, impact: emp });
          }
          continue;
        }
      }
      row.carteira += i1 / r1 - i0 / r0;
    }
    years.push(row);
    companies[y] = {
      up: up.sort((a, b) => b.impact - a.impact),
      down: down.sort((a, b) => a.impact - b.impact),
    };
  }
  return { years: years.filter((r) => r.prev > 0 || r.total > 0), companies, noHistory };
}

