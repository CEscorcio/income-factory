import type { IncomeMap, Position, Transaction } from '../types';
import { calcHoldingYears } from './constants';
import { getIncome } from './portfolio';

export interface FifoLot {
  date: string;
  n: number;
  price: number;
  remaining: number;
}
export interface FifoUsedLot {
  date: string;
  n: number;
  price: number;
}
export interface FifoSale {
  date: string;
  n: number;
  price: number;
  fee: number;
  proceeds: number;
  costBasis: number;
  realPL: number;
  lots: FifoUsedLot[];
}
export interface FifoResult {
  lots: FifoLot[];
  sells: FifoSale[];
  n: number;
  av: number;
}
export interface LotSegment {
  index: number;
  shares: number;
  start: string;
  end: string;
}

// ── FIFO Engine ──────────────────────────────────────────────────────────────
// Returns lots remaining, realised P&L per sell tx, and derived n/av
export function fifoEngine(transactions: Transaction[] | null | undefined): FifoResult {
  if (!transactions || !transactions.length) return { lots: [], sells: [], n: 0, av: 0 };
  const txs = [...transactions].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());
  const lots: FifoLot[] = []; // {date, n, price, remaining} — price already includes any buy fee, folded in per-share
  const sells: FifoSale[] = []; // {date, n, price, fee, proceeds, costBasis, realPL, lots:[{date,n,price}]}
  txs.forEach((tx) => {
    if (tx.type === "buy") {
      const fee = tx.fee || 0;
      const effPrice = tx.n > 0 ? tx.price + fee / tx.n : tx.price;
      // L1 FIX: create fresh lot object — never mutate input data
      lots.push({ date: tx.date, n: tx.n, price: effPrice, remaining: tx.n });
    } else if (tx.type === "sell") {
      let toSell = tx.n;
      let costBasis = 0;
      const usedLots: FifoUsedLot[] = [];
      for (const lot of lots) {
        if (toSell <= 0) break;
        if (lot.remaining <= 0) continue;
        const used = Math.min(lot.remaining, toSell);
        lot.remaining -= used;
        toSell -= used;
        costBasis += used * lot.price;
        usedLots.push({ date: lot.date, n: used, price: lot.price });
      }
      const fee = tx.fee || 0;
      const proceeds = tx.n * tx.price - fee; // sell fee reduces net proceeds
      sells.push({
        date: tx.date,
        n: tx.n,
        price: tx.price,
        fee,
        proceeds,
        costBasis,
        realPL: proceeds - costBasis,
        lots: usedLots,
      });
    }
  });
  // Derive n and av from remaining lots
  let remShares = 0,
    remCost = 0;
  lots.forEach((l) => {
    remShares += l.remaining;
    remCost += l.remaining * l.price;
  });
  const av = remShares > 0 ? remCost / remShares : 0;
  return { lots, sells, n: parseFloat(remShares.toFixed(6)), av: parseFloat(av.toFixed(6)) };
}
// Return of an open position over its whole history, with dividends:
//   (unrealized P&L of the shares held + realized P&L of the shares sold + dividends) ÷ cost of every buy.
// Comparing all-time dividends with the cost of only the shares still held overstated it
// after a sale or a sell-and-buy-back (tax-loss harvesting), which restarts the average cost.
export function positionTotalReturn(p: Position, income: IncomeMap | null | undefined) {
  const div = getIncome(income, p.t);
  const val = (p.n || 0) * (p.cv || 0);
  const cost = (p.n || 0) * getAv(p);
  if (!p.transactions || !p.transactions.length) {
    const total = val - cost + div;
    return { total, pct: cost > 0 ? total / cost : 0, base: cost, realized: 0, div };
  }
  const f = fifoEngine(p.transactions);
  const realized = f.sells.reduce((s, x) => s + x.realPL, 0);
  const base = f.lots.reduce((s, l) => s + l.n * l.price, 0);
  const total = val - cost + realized + div;
  return { total, pct: base > 0 ? total / base : 0, base, realized, div };
}
export function getBuyLotSegments(transactions: Transaction[] | null | undefined, throughDate: string): LotSegment[] {
  const txs = (transactions || [])
    .map((tx, index) => ({ tx, index }))
    .sort((a, b) => a.tx.date.localeCompare(b.tx.date) || a.index - b.index);
  const lots: { index: number; start: string; remaining: number }[] = [];
  const segments: LotSegment[] = [];
  txs.forEach(({ tx, index }) => {
    if (tx.type === "buy") {
      lots.push({ index, start: tx.date, remaining: tx.n });
      return;
    }
    if (tx.type !== "sell") return;
    let toSell = tx.n;
    for (const lot of lots) {
      if (toSell <= 0) break;
      if (lot.remaining <= 0) continue;
      const sold = Math.min(lot.remaining, toSell);
      segments.push({ index: lot.index, shares: sold, start: lot.start, end: tx.date });
      lot.remaining -= sold;
      toSell -= sold;
    }
  });
  lots.forEach((lot) => {
    if (lot.remaining > 0)
      segments.push({ index: lot.index, shares: lot.remaining, start: lot.start, end: throughDate });
  });
  return segments;
}
export function estimateBuyLotHoldingYears(
  transactions: Transaction[] | null | undefined,
  throughDate: string,
): (number | null)[] {
  const segments = getBuyLotSegments(transactions, throughDate);
  const years: (number | null)[] = (transactions || []).map(() => null);
  const weighted: Record<number, number> = {};
  const shares: Record<number, number> = {};
  segments.forEach((segment) => {
    const duration = calcHoldingYears(segment.start, segment.end);
    if (duration == null || duration < 0) return;
    weighted[segment.index] = (weighted[segment.index] || 0) + duration * segment.shares;
    shares[segment.index] = (shares[segment.index] || 0) + segment.shares;
  });
  Object.keys(weighted).forEach((index) => {
    years[+index] = weighted[+index] / shares[+index];
  });
  return years;
}
export function holdingTierLabel(years: number | null | undefined): string {
  if (years == null) return "—";
  if (years < 2) return "< 2 anos";
  if (years < 5) return "2–5 anos";
  if (years < 8) return "5–8 anos";
  return "> 8 anos";
}
export function estimateDividendsByBuy(
  transactions: Transaction[] | null | undefined,
  divByYear: Record<string, number> | null | undefined,
  throughDate: string,
): (number | null)[] {
  const estimates: (number | null)[] = (transactions || []).map(() => null);
  const segments = getBuyLotSegments(transactions, throughDate);
  const weightsByYear: Record<number, [number, number][]> = {};
  Object.entries(divByYear || {}).forEach(([yearText, dividends]) => {
    const year = Number(yearText);
    if (!Number.isInteger(year) || !Number.isFinite(dividends)) return;
    const yearStart = new Date(year, 0, 1);
    const yearEnd = new Date(year + 1, 0, 1);
    const weights: Record<number, number> = {};
    segments.forEach((segment) => {
      const start = new Date(Math.max(new Date(segment.start + "T00:00:00").getTime(), yearStart.getTime()));
      const end = new Date(Math.min(new Date(segment.end + "T00:00:00").getTime(), yearEnd.getTime()));
      const days = Math.max(0, (end.getTime() - start.getTime()) / 86400000);
      if (days > 0) weights[segment.index] = (weights[segment.index] || 0) + segment.shares * days;
    });
    const totalWeight = Object.values(weights).reduce((sum, weight) => sum + weight, 0);
    if (totalWeight > 0)
      weightsByYear[year] = Object.entries(weights).map(([index, weight]): [number, number] => [
        Number(index),
        (dividends * weight) / totalWeight,
      ]);
  });
  Object.values(weightsByYear).forEach((allocations) => {
    allocations.forEach(([index, amount]) => {
      estimates[index] = (estimates[index] || 0) + amount;
    });
  });
  return estimates;
}
// Average cost, computed on the fly from the transaction log (FIFO) — replaces
// the old stored `av` field so cost basis can never drift out of sync with
// `transactions`. Active positions: weighted avg price of remaining lots.
// Fully-closed positions (0 remaining): weighted avg of every buy, which is
// mathematically identical to the FIFO cost of what was sold (100% of it was).
// Cache keyed by position object reference — auto-invalidates whenever data
// reloads/edits produce a new object (React/JSON always creates a fresh
// object on edit), so it never goes stale without any manual bookkeeping.
export const _avCache = new WeakMap<object, number>();
export function getAv(p: Pick<Position, 'transactions' | 'av'> | null | undefined): number {
  if (!p) return 0;
  const cached = _avCache.get(p);
  if (cached !== undefined) return cached;
  const fifo = fifoEngine(p?.transactions);
  let result: number;
  if (fifo.n > 0) result = fifo.av;
  else {
    const buys = (p?.transactions || []).filter((t) => t.type === "buy");
    if (!buys.length) result = p?.av || 0;
    else {
      const totN = buys.reduce((s, t) => s + t.n, 0);
      const totCost = buys.reduce((s, t) => {
        const fee = t.fee || 0;
        const eff = t.n > 0 ? t.price + fee / t.n : t.price;
        return s + t.n * eff;
      }, 0);
      result = totN > 0 ? totCost / totN : 0;
    }
  }
  _avCache.set(p, result);
  return result;
}
export function cx(p: Position, dy?: number | null) {
  // dvps: dividend per share. Uses qual dy×current price; falls back to 0 (p.dv stripped on import)
  const dvps = dy != null ? dy * (p.cv || 0) : 0;
  const av = getAv(p);
  const cost = p.n * av,
    val = p.n * p.cv,
    pl = val - cost,
    plp = cost > 0 ? pl / cost : 0;
  const inc = p.n * dvps,
    yoc = av > 0 ? dvps / av : 0,
    yld = p.cv > 0 ? dvps / p.cv : 0;
  return { cost, val, pl, plp, inc, yoc, yld };
}
// Options for money amounts written inline with toLocaleString("pt-PT", MONEY2).
export const MONEY2 = { minimumFractionDigits: 2, maximumFractionDigits: 2 } as const;
export function fn(v: number | null | undefined, d?: number): string {
  if (v == null || isNaN(v)) return "—";
  const digits = d ?? 2;
  return v.toLocaleString("pt-PT", { minimumFractionDigits: digits, maximumFractionDigits: digits });
}
export function getSoldDivByYear(p: Pick<Position, 'divByYear'>, y: number | string): number {
  return (p.divByYear && p.divByYear[y]) || 0;
}
// Single source of truth for a sold position's total dividends received.
// Distinguishes "divByYear was never entered" (falls back to legacy p.div)
// from "divByYear was entered and totals to zero" (respects that explicit
// record rather than silently reviving a stale p.div value). Previously
// duplicated 3x across the app with two different, both-subtly-wrong,
// behaviors for these edge cases — consolidated here.
/** Sum of a year → amount record (divByYear, interestByYear). */
export const sumYears = (rec: Record<string, number> | null | undefined): number =>
  Object.values(rec || {}).reduce((s, v) => s + (v || 0), 0);
export function getSoldDivTotal(p: Pick<Position, 'divByYear' | 'div'>): number {
  return p.divByYear && Object.keys(p.divByYear).length > 0 ? sumYears(p.divByYear) : p.div || 0;
}
// Everything a closed position paid while held: dividends plus a bond's interest (coupons).
export function getSoldIncomeTotal(p: Pick<Position, 'divByYear' | 'div' | 'interestByYear'>): number {
  return getSoldDivTotal(p) + sumYears(p.interestByYear);
}
// Realized P&L of the sells recorded on a position (FIFO, fees included); 0 without transactions.
// Active positions count here too: partial exits, and positions sold in full in the app (n = 0).
export const realizedSellsPL = (p: Position): number => (p.transactions?.length ? getSoldSummary(p).pl : 0);
/** Positions closed in the app: still in `pos`, quantity 0, with at least one sell. */
export const closedInApp = (pos: Position[] | null | undefined): Position[] =>
  (pos || []).filter((p) => p.n <= 1e-9 && (p.transactions || []).some((t) => t.type === "sell"));
export function getSoldSummary(p: Position | null | undefined) {
  if (p?.transactions?.length) {
    const sells = fifoEngine(p.transactions).sells;
    const quantity = sells.reduce((sum, sale) => sum + sale.n, 0);
    const grossProceeds = sells.reduce((sum, sale) => sum + sale.n * sale.price, 0);
    const proceeds = sells.reduce((sum, sale) => sum + sale.proceeds, 0);
    const costBasis = sells.reduce((sum, sale) => sum + sale.costBasis, 0);
    const buyDates = (p.transactions || [])
      .filter((tx) => tx.type === "buy")
      .map((tx) => tx.date)
      .filter(Boolean)
      .sort();
    const sellDates = sells
      .map((sale) => sale.date)
      .filter(Boolean)
      .sort();
    return {
      quantity,
      grossProceeds,
      proceeds,
      costBasis,
      fees: grossProceeds - proceeds,
      pl: proceeds - costBasis,
      averageSellPrice: quantity > 0 ? grossProceeds / quantity : 0,
      entryDate: buyDates[0] || p.entry || "",
      exitDate: sellDates[sellDates.length - 1] || p.exit || "",
    };
  }
  const quantity = p?.n || 0;
  const averageCost = p?.transactions?.length ? getAv(p) : p?.av || 0;
  const grossProceeds = quantity * (p?.sv || 0);
  const costBasis = quantity * averageCost;
  return {
    quantity,
    grossProceeds,
    proceeds: grossProceeds,
    costBasis,
    fees: 0,
    pl: grossProceeds - costBasis,
    averageSellPrice: p?.sv || 0,
    entryDate: p?.entry || "",
    exitDate: p?.exit || "",
  };
}
export function enrich<P extends Position>(p: P): P {
  if (!p.transactions || !p.transactions.length) return p;
  const { n, av } = fifoEngine(p.transactions);
  return { ...p, n, av };
}
export function fp(v: number | null | undefined): string {
  if (v == null) return "—";
  // Portuguese decimal comma, like the money amounts (fn).
  return (v >= 0 ? "+" : "") + (v * 100).toFixed(1).replace(".", ",") + "%";
}
// Single source of truth for currency symbol — accepts a category string ('USD'/'EUR'/'ETF'),
// or a boolean isUSD flag. Anything not explicitly USD defaults to €, since EUR and ETF
// positions in this app are always EUR-denominated.
export function currencySymbol(catOrIsUSD: string | boolean | null | undefined): '$' | '€' {
  return catOrIsUSD === true || catOrIsUSD === "USD" ? "$" : "€";
}
