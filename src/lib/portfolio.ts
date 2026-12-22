import type { DividendEventsEntry, IncomeMap, Position, QualityItem } from "../types";
import { YEARS } from './constants';
import { paymentMonthsFor } from './dividendEvents';

// ── Global helpers ───────────────────────────────────────────────────────────
// Shared chart color palette — single source of truth. Previously this exact
// (or a truncated/extended variant of it) was independently duplicated 7
// times across Analytics, with lengths ranging from 12 to 38 colors and
// inconsistent ordering. Using one canonical 38-color array everywhere means
// a given position/category gets a consistent color across every chart it
// appears in, and no chart runs out of distinct colors.
export const CHART_PALETTE = [
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#06b6d4",
  "#f97316",
  "#8b5cf6",
  "#84cc16",
  "#14b8a6",
  "#6366f1",
  "#a855f7",
  "var(--red)",
  "#0ea5e9",
  "#22c55e",
  "var(--tier-warn)",
  "#e879f9",
  "var(--green)",
  "var(--tier-ok)",
  "var(--blue)",
  "#f472b6",
  "#a78bfa",
  "var(--green)",
  "#facc15",
  "#38bdf8",
  "#c084fc",
  "#fb7185",
  "#86efac",
  "#fde68a",
  "#93c5fd",
  "#d8b4fe",
  "#fca5a5",
  "#6ee7b7",
  "#fcd34d",
  "#7dd3fc",
  "#e879f9",
  "#a5f3fc",
  "#bbf7d0",
  "#fef08a",
];
// Sum all years of income for a single ticker
// Normalise ticker: strip exchange suffix for income/qual lookups
// e.g. AD.AS → AD, COR.LS → COR, DG.PA → DG, SHELL.AS → SHELL
export const _normTickerCache = new Map<string, string>();
export function normTicker(ticker: string): string {
  if (!ticker) return ticker;
  const cached = _normTickerCache.get(ticker);
  if (cached !== undefined) return cached;
  // Strips common exchange suffixes from Yahoo Finance / broker tickers
  // EU: AS LS PA MC DE MI BE SW L OL ST HE CO
  // Americas: TO V CN MX SA BA
  // Asia-Pacific: AX HK T NS BO KS KQ TWO TW NZ
  // Other: JO SI ME IS
  const result = ticker.replace(
    /\.(AS|LS|PA|MC|DE|MI|BE|SW|L|OL|ST|HE|CO|TO|V|CN|MX|SA|BA|AX|HK|T|NS|BO|KS|KQ|TWO|TW|NZ|JO|SI|ME|IS)$/i,
    "",
  );
  _normTickerCache.set(ticker, result);
  return result;
}
// Normalise all keys of an income object (merges e.g. 'NOV.DE' + 'NOV' into one 'NOV' bucket)
export function normalizeIncomeKeys(income: IncomeMap | null | undefined): IncomeMap | null | undefined {
  if (!income) return income;
  const out: IncomeMap = Object.create(null);
  Object.entries(income).forEach(([t, years]) => {
    out[t] = Object.assign(Object.create(null), out[t] || {});
    Object.entries(years || {}).forEach(([y, v]) => {
      out[t][y] = (out[t][y] || 0) + (v || 0);
    });
  });
  attachIncomeTickerLookup(out);
  return out;
}
/** An income map with a hidden lookup from normalised ticker to its only key. */
export type IncomeWithLookup = IncomeMap & { __tickerLookup?: Record<string, string> };
export function attachIncomeTickerLookup(income: IncomeMap): IncomeMap {
  const candidates: Record<string, string[]> = Object.create(null);
  Object.keys(income).forEach((t) => {
    const key = normTicker(t).toUpperCase();
    candidates[key] = [...(candidates[key] || []), t];
  });
  const lookup: Record<string, string> = Object.create(null);
  Object.entries(candidates).forEach(([key, tickers]) => {
    if (tickers.length === 1) lookup[key] = tickers[0];
  });
  Object.defineProperty(income, "__tickerLookup", { value: lookup, configurable: true });
  return income;
}
export function incomeByYear(income: IncomeMap | null | undefined, ticker: string): Record<string, number> | null {
  if (!income) return null;
  if (Object.prototype.hasOwnProperty.call(income, ticker)) return income[ticker];
  const exactKey = (income as IncomeWithLookup).__tickerLookup?.[normTicker(ticker || "").toUpperCase()];
  return exactKey ? income[exactKey] : null;
}
export interface CalendarTicker {
  ticker: string;
  amountEUR: number;
  amountLocal: number;
  currency: 'USD' | 'EUR';
}
export interface CalendarMonth {
  name: string;
  tickers: CalendarTicker[];
  totalEUR: number;
  annualShare: number;
}
export function buildDividendCalendarData(
  positions: Position[],
  qualMap: QualMap,
  fxRate: number,
  dividendEvents: Record<string, DividendEventsEntry> | undefined,
) {
  const today = new Date().toISOString().slice(0, 10);
  const months: CalendarMonth[] = [
    { name: "Jan", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Fev", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Mar", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Abr", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Mai", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Jun", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Jul", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Ago", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Set", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Out", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Nov", tickers: [], totalEUR: 0, annualShare: 0 },
    { name: "Dez", tickers: [], totalEUR: 0, annualShare: 0 },
  ];
  let annualEUR = 0,
    scheduledEUR = 0;
  const unassigned: { ticker: string; annualEUR: number }[] = [];
  (positions || []).forEach((position) => {
    if (position.n <= 0 || position.cv <= 0) return;
    const yieldRate = getQual(qualMap, position.t)?.dy || 0;
    const annualLocal = yieldRate * position.n * position.cv;
    if (annualLocal <= 0) return;
    const isUSD = position.cat === "USD";
    const annualPositionEUR = isUSD ? annualLocal / (fxRate || 1.08) : annualLocal;
    annualEUR += annualPositionEUR;
    // Real payment months from the dividend dates when known, else divMonths.
    const paymentMonths = paymentMonthsFor(position, dividendEvents?.[position.t]?.events, today);
    if (!paymentMonths.length) {
      unassigned.push({ ticker: position.t, annualEUR: annualPositionEUR });
      return;
    }
    const localPayment = annualLocal / paymentMonths.length;
    const eurPayment = annualPositionEUR / paymentMonths.length;
    scheduledEUR += annualPositionEUR;
    paymentMonths.forEach((month) => {
      months[month - 1].tickers.push({
        ticker: position.t,
        amountEUR: eurPayment,
        amountLocal: localPayment,
        currency: isUSD ? "USD" : "EUR",
      });
    });
  });
  months.forEach((month) => {
    month.tickers.sort((a, b) => b.amountEUR - a.amountEUR || a.ticker.localeCompare(b.ticker));
    month.totalEUR = month.tickers.reduce((sum, item) => sum + item.amountEUR, 0);
    month.annualShare = annualEUR > 0 ? month.totalEUR / annualEUR : 0;
  });
  return {
    months,
    annualEUR,
    scheduledEUR,
    unassignedEUR: Math.max(0, annualEUR - scheduledEUR),
    unassigned,
  };
}
export function getIncome(income: IncomeMap | null | undefined, ticker: string): number {
  const byYear = incomeByYear(income, ticker);
  return YEARS.reduce((s, y) => s + ((byYear && byYear[y]) || 0), 0);
}
// Get income for a specific year
export function getIncomeYear(income: IncomeMap | null | undefined, ticker: string, year: number | string): number {
  return incomeByYear(income, ticker)?.[year] || 0;
}
// Build a Map<ticker, qualityObj> for O(1) lookup — indexes both raw and normalised ticker
export interface QualMap {
  exact: Record<string, QualityItem>;
  normalized: Record<string, QualityItem>;
}
export function buildQualMap(qual: QualityItem[] | null | undefined): QualMap {
  const exact: Record<string, QualityItem> = {},
    normalized: Record<string, QualityItem> = {},
    normalizedCandidates: Record<string, QualityItem[]> = {};
  (qual || []).forEach((q) => {
    exact[q.t.toUpperCase()] = q;
    const key = normTicker(q.t).toUpperCase();
    normalizedCandidates[key] = [...(normalizedCandidates[key] || []), q];
  });
  Object.entries(normalizedCandidates).forEach(([key, candidates]) => {
    if (candidates.length === 1) normalized[key] = candidates[0];
  });
  return { exact, normalized };
}
// Also build a reverse map: given a suffixed ticker, find the qual entry
export function getQual(qualMap: QualMap | null | undefined, ticker: string): QualityItem | undefined {
  const exact = qualMap?.exact || {};
  return exact[(ticker || "").toUpperCase()] || qualMap?.normalized?.[normTicker(ticker || "").toUpperCase()];
}
export function cleanQuality(q: QualityItem & { yoc?: unknown }): QualityItem {
  const quality = { ...q };
  delete quality.yoc;
  delete quality.sc;
  delete quality.auto;
  return quality;
}
// Build exact ticker keys and only unambiguous normalized aliases.
export function buildPosMap<P extends { t: string }>(pos: P[] | null | undefined): Record<string, P> {
  const map: Record<string, P> = Object.create(null);
  const candidates: Record<string, P[]> = {};
  (pos || []).forEach((p) => {
    map[p.t] = p;
    const key = normTicker(p.t).toUpperCase();
    candidates[key] = [...(candidates[key] || []), p];
  });
  Object.entries(candidates).forEach(([key, positions]) => {
    if (positions.length === 1 && !Object.prototype.hasOwnProperty.call(map, key)) map[key] = positions[0];
  });
  return map;
}
// Compute column totals for a group of positions — pure, no mutation
export function mkTotals(grp: Position[] | null | undefined, income: IncomeMap | null | undefined): Record<string, number> {
  const safeGrp = grp || [];
  const byYear = Object.fromEntries(
    YEARS.map((y) => [y, safeGrp.reduce((s, p) => s + getIncomeYear(income, p.t, y), 0)]),
  );
  return { ...byYear, total: YEARS.reduce((s, y) => s + (byYear[y] || 0), 0) };
}
// Filter positions with dividend data
// A position pays dividends if: explicit dv>0 OR qual has dy>0 OR income data exists
export function hasDividend(p: Position, qualMap: QualMap, income: IncomeMap | null | undefined): boolean {
  return (getQual(qualMap, p.t)?.dy || 0) > 0 || (!!income && getIncome(income, p.t) > 0);
}
