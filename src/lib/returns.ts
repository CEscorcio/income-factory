import type { Config, Position } from '../types';
import { makeFxLookup, type FxLookup } from './fx';

// ── Money-weighted return (IRR) ─────────────────────────────────────────────
// The yearly rate at which the money put in actually grew, counting when each
// buy, sale and dividend happened. Everything is in EUR: USD amounts at the ECB
// rate of their day (cfg.fxHistory), dividends and coupons at their year's
// average rate. Order fees are part of the flows.

export interface CashFlow {
  /** YYYY-MM-DD */
  date: string;
  /** EUR; negative = money in, positive = money out. */
  amount: number;
}

const DAY = 86400000;
const yearsBetween = (a: string, b: string) => (Date.parse(b) - Date.parse(a)) / DAY / 365.25;
export const isoDay = (d: Date): string =>
  d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");

/** Yearly rate r with Σ amount / (1+r)^years = 0, or null when there is none. */
export function xirr(flows: CashFlow[]): number | null {
  const cfs = flows.filter((f) => Number.isFinite(f.amount) && f.amount !== 0).sort((a, b) => a.date.localeCompare(b.date));
  if (cfs.length < 2 || !cfs.some((f) => f.amount < 0) || !cfs.some((f) => f.amount > 0)) return null;
  const t = cfs.map((f) => yearsBetween(cfs[0].date, f.date));
  const npv = (r: number) => cfs.reduce((s, f, i) => s + f.amount / Math.pow(1 + r, t[i]), 0);
  // Bisection on a wide bracket: slower than Newton but never jumps off.
  let lo = -0.9999,
    hi = 10;
  let flo = npv(lo),
    fhi = npv(hi);
  if (!Number.isFinite(flo) || !Number.isFinite(fhi) || flo * fhi > 0) return null;
  for (let i = 0; i < 200 && hi - lo > 1e-9; i++) {
    const mid = (lo + hi) / 2;
    const fm = npv(mid);
    if (fm * flo > 0) {
      lo = mid;
      flo = fm;
    } else {
      hi = mid;
      fhi = fm;
    }
  }
  return (lo + hi) / 2;
}

const toEur = (p: Pick<Position, 'cat'>, amount: number, rate: number) => (p.cat === "USD" ? amount / rate : amount);

// A year's dividends and coupons are posted halfway through the part of that year
// in which the position was held (only yearly totals are stored).
function incomeDate(year: number, from: string, to: string): string {
  const a = [String(year) + "-01-01", from].sort()[1];
  const b = [String(year) + "-12-31", to].sort()[0];
  if (a > b) return b;
  return isoDay(new Date((Date.parse(a) + Date.parse(b)) / 2));
}

export interface PositionFlows {
  flows: CashFlow[];
  first: string;
  last: string;
}

/** Cash flows of one position in EUR, with today's value as the last flow when still held. */
export function positionFlows(p: Position, fx: FxLookup, today: string, held: boolean): PositionFlows | null {
  const txs = (p.transactions || []).filter((tx) => tx.date && tx.n > 0).sort((a, b) => a.date.localeCompare(b.date));
  if (!txs.length) return null;
  const first = txs[0].date;
  const last = held ? today : txs[txs.length - 1].date;
  const flows: CashFlow[] = txs.map((tx) => {
    const gross = tx.n * tx.price;
    const fee = tx.fee || 0;
    const amount = tx.type === "buy" ? -(gross + fee) : gross - fee;
    return { date: tx.date, amount: toEur(p, amount, fx.on(tx.date)) };
  });
  const addIncome = (rec: Record<string, number> | undefined) =>
    Object.entries(rec || {}).forEach(([y, v]) => {
      if (v > 0 && /^\d{4}$/.test(y)) flows.push({ date: incomeDate(+y, first, last), amount: toEur(p, v, fx.avg(y)) });
    });
  addIncome(p.divByYear);
  addIncome(p.interestByYear);
  if (held && p.n > 0 && p.cv > 0) flows.push({ date: today, amount: toEur(p, p.n * p.cv, fx.fallback) });
  return { flows, first, last };
}

// Tooltip of the IRR columns (open and closed positions).
export const IRR_HELP =
  "IRR: retorno anual do dinheiro investido, contando a data de cada compra, venda e dividendo (comissões incluídas, em € ao câmbio do BCE de cada dia). Só aparece com pelo menos 1 ano entre a primeira compra e hoje (ou a venda).";

/** IRR shows only with at least a year between the first and the last flow. */
export const MIN_IRR_YEARS = 1;
const usable = (r: number | null) => (r != null && r > -0.9999 && r < 50 ? r : null);

export function positionIrr(p: Position, cfg: Config | null | undefined, held: boolean, fx?: FxLookup): number | null {
  const f = positionFlows(p, fx || makeFxLookup(cfg), isoDay(new Date()), held);
  if (!f || yearsBetween(f.first, f.last) < MIN_IRR_YEARS) return null;
  return usable(xirr(f.flows));
}

export interface PortfolioIrr {
  irr: number | null;
  since: string | null;
  /** Positions left out because they have no transactions (no dates). */
  skipped: number;
}

export function portfolioIrr(pos: Position[] | null | undefined, sold: Position[] | null | undefined, cfg: Config | null | undefined): PortfolioIrr {
  const fx = makeFxLookup(cfg);
  const today = isoDay(new Date());
  const flows: CashFlow[] = [];
  let skipped = 0;
  const add = (p: Position, held: boolean) => {
    const f = positionFlows(p, fx, today, held);
    if (f) flows.push(...f.flows);
    else if ((held && p.n > 0) || p.divByYear) skipped++;
  };
  (pos || []).forEach((p) => add(p, true));
  (sold || []).forEach((p) => add(p, false));
  if (!flows.length) return { irr: null, since: null, skipped };
  const since = flows.reduce((m, f) => (f.date < m ? f.date : m), flows[0].date);
  const irr = yearsBetween(since, today) >= MIN_IRR_YEARS ? usable(xirr(flows)) : null;
  return { irr, since, skipped };
}
