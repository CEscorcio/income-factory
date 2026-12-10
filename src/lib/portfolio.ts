// @ts-nocheck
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
export const _normTickerCache = new Map();
export function normTicker(ticker) {
  if (!ticker) return ticker;
  if (_normTickerCache.has(ticker)) return _normTickerCache.get(ticker);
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
export function normalizeIncomeKeys(income) {
  if (!income) return income;
  const out = Object.create(null);
  Object.entries(income).forEach(([t, years]) => {
    out[t] = Object.assign(Object.create(null), out[t] || {});
    Object.entries(years || {}).forEach(([y, v]) => {
      out[t][y] = (out[t][y] || 0) + (v || 0);
    });
  });
  attachIncomeTickerLookup(out);
  return out;
}
export function attachIncomeTickerLookup(income) {
  const candidates = Object.create(null);
  Object.keys(income).forEach((t) => {
    const key = normTicker(t).toUpperCase();
    candidates[key] = [...(candidates[key] || []), t];
  });
  const lookup = Object.create(null);
  Object.entries(candidates).forEach(([key, tickers]) => {
    if (tickers.length === 1) lookup[key] = tickers[0];
  });
  Object.defineProperty(income, "__tickerLookup", { value: lookup, configurable: true });
  return income;
}
export function incomeByYear(income, ticker) {
  if (!income) return null;
  if (Object.prototype.hasOwnProperty.call(income, ticker)) return income[ticker];
  const exactKey = income.__tickerLookup?.[normTicker(ticker || "").toUpperCase()];
  return exactKey ? income[exactKey] : null;
}
export function buildDividendCalendarData(positions, qualMap, fxRate, dividendEvents) {
  const today = new Date().toISOString().slice(0, 10);
  const months = [
    { name: "Jan", tickers: [] },
    { name: "Fev", tickers: [] },
    { name: "Mar", tickers: [] },
    { name: "Abr", tickers: [] },
    { name: "Mai", tickers: [] },
    { name: "Jun", tickers: [] },
    { name: "Jul", tickers: [] },
    { name: "Ago", tickers: [] },
    { name: "Set", tickers: [] },
    { name: "Out", tickers: [] },
    { name: "Nov", tickers: [] },
    { name: "Dez", tickers: [] },
  ];
  let annualEUR = 0,
    scheduledEUR = 0;
  const unassigned = [];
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
export function getIncome(income, ticker) {
  const byYear = incomeByYear(income, ticker);
  return YEARS.reduce((s, y) => s + ((byYear && byYear[y]) || 0), 0);
}
// Get income for a specific year
export function getIncomeYear(income, ticker, year) {
  return incomeByYear(income, ticker)?.[year] || 0;
}
// Build a Map<ticker, qualityObj> for O(1) lookup — indexes both raw and normalised ticker
export function buildQualMap(qual) {
  const exact = {},
    normalized = {},
    normalizedCandidates = {};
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
export function getQual(qualMap, ticker) {
  const exact = qualMap?.exact || {};
  return exact[(ticker || "").toUpperCase()] || qualMap?.normalized?.[normTicker(ticker || "").toUpperCase()];
}
export function cleanQuality(q) {
  const quality = { ...q };
  delete quality.yoc;
  delete quality.sc;
  return quality;
}
// Build exact ticker keys and only unambiguous normalized aliases.
export function buildPosMap(pos) {
  const map = Object.create(null);
  const candidates = {};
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
export function mkTotals(grp, income) {
  const safeGrp = grp || [];
  const byYear = Object.fromEntries(
    YEARS.map((y) => [y, safeGrp.reduce((s, p) => s + getIncomeYear(income, p.t, y), 0)]),
  );
  return { ...byYear, total: YEARS.reduce((s, y) => s + (byYear[y] || 0), 0) };
}
// Filter positions with dividend data
// A position pays dividends if: explicit dv>0 OR qual has dy>0 OR income data exists
export function hasDividend(p, qualMap, income) {
  return (getQual(qualMap, p.t)?.dy || 0) > 0 || (income && getIncome(income, p.t) > 0);
}
