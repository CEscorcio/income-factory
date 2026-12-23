import type { Config, Position, Thesis, ThesisFundamentals, ThesisSafety } from '../types';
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

// ── Annual reports filed with the SEC (/stock/financials-reported, 10-K only) ──
// Each year's report lists XBRL facts by statement (ic, bs, cf). The first concept found
// in each list wins. Companies filing 20-F (foreign issuers such as BTI) return nothing.
const C = {
  revenue: ["Revenues", "RevenueFromContractWithCustomerExcludingAssessedTax", "SalesRevenueNet", "RevenuesNetOfInterestExpense", "RevenueFromContractWithCustomerIncludingAssessedTax", "SalesRevenueGoodsNet", "SalesRevenueServicesNet", "RealEstateRevenueNet"],
  netIncome: ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
  opIncome: ["OperatingIncomeLoss"],
  da: ["DepreciationDepletionAndAmortization", "DepreciationAndAmortization", "DepreciationAmortizationAndAccretionNet"],
  ocf: ["NetCashProvidedByUsedInOperatingActivities", "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations"],
  capex: ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
  cash: ["CashAndCashEquivalentsAtCarryingValue", "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents"],
  ltDebtAll: ["LongTermDebt"],
  ltDebtNon: ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligations"],
  ltDebtCur: ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
  stDebt: ["ShortTermBorrowings", "CommercialPaper", "LoansAndNotesPayable", "NotesAndLoansPayable", "DebtCurrent"],
  equity: ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
  assets: ["Assets"],
  shares: ["WeightedAverageNumberOfDilutedSharesOutstanding", "WeightedAverageNumberOfSharesOutstandingBasic"],
  eps: ["EarningsPerShareDiluted", "EarningsPerShareBasic"],
  dividends: ["PaymentsOfDividends", "PaymentsOfDividendsCommonStock"],
};
type Facts = Record<string, number>;
const REPORT_YEARS = 16; // every 10-K year the free endpoint returns (from about 2010)

/** Year → facts (concept without its "us-gaap_" prefix → number), 10-K reports only. */
export function reportedYears(json: any): Record<string, Facts> {
  const out: Record<string, Facts> = {};
  for (const r of (json && Array.isArray(json.data) ? json.data : []) as any[]) {
    if (!r || !/^10-K/.test(String(r.form || "")) || !Number.isInteger(r.year)) continue;
    const y = String(r.year);
    if (out[y]) continue;
    const facts: Facts = {};
    for (const sec of ["ic", "bs", "cf"]) {
      for (const it of (r.report && Array.isArray(r.report[sec]) ? r.report[sec] : []) as any[]) {
        const name = String(it?.concept || "").replace(/^[a-z-]+_/i, "");
        const v = typeof it?.value === "number" ? it.value : Number(it?.value);
        if (name && Number.isFinite(v) && facts[name] == null) facts[name] = v;
      }
    }
    out[y] = facts;
    if (Object.keys(out).length >= REPORT_YEARS) break;
  }
  return out;
}
const first = (f: Facts | undefined, names: string[]) => {
  for (const n of names) if (f && Number.isFinite(f[n])) return f[n];
  return null;
};

/** Pure merge of financials-reported and /stock/earnings into a thesis; only gaps are filled. */
export function mergeFinnhubReported(th: Thesis | undefined, reported: any, earnings: any, today: string): FinnhubFill {
  const years = reportedYears(reported);
  const ys = Object.keys(years).sort();
  const f: ThesisFundamentals = { ...(th?.fundamentals || {}) };
  const sf: ThesisSafety = { ...(th?.safety || {}) };
  const filled: string[] = [];
  // Amounts are in USD; never mix them into a thesis kept in another currency.
  const cur = f.currency || sf.currency;
  const amountsOk = ys.length > 0 && (!cur || cur === "USD");
  const fillHist = (key: "revenueHistory" | "netIncomeHistory" | "ocfHistory" | "capexHistory", names: string[], abs = false) => {
    const own: Record<string, number> = { ...(f[key] || {}) };
    let added = 0;
    for (const y of ys) {
      const v = first(years[y], names);
      if (v == null || Number.isFinite(own[y])) continue;
      own[y] = abs ? Math.abs(v) : v;
      added++;
    }
    if (added) {
      f[key] = Object.fromEntries(Object.keys(own).sort().map((y) => [y, own[y]]));
      filled.push(key);
    }
  };
  const setF = (k: keyof ThesisFundamentals, v: number | null) => {
    if (v == null || !Number.isFinite(v) || Number.isFinite(f[k] as number)) return;
    (f as Record<string, unknown>)[k] = v;
    filled.push(k);
  };
  const setS = (k: keyof ThesisSafety, v: number | null) => {
    if (v == null || !Number.isFinite(v) || Number.isFinite(sf[k] as number)) return;
    (sf as Record<string, unknown>)[k] = v;
    filled.push("safety." + k);
  };
  if (amountsOk) {
    fillHist("revenueHistory", C.revenue);
    fillHist("netIncomeHistory", C.netIncome);
    fillHist("ocfHistory", C.ocf);
    fillHist("capexHistory", C.capex, true);
    const last = years[ys[ys.length - 1]];
    const ltAll = first(last, C.ltDebtAll);
    const lt = ltAll ?? ((first(last, C.ltDebtNon) ?? 0) + (first(last, C.ltDebtCur) ?? 0) || null);
    const st = first(last, C.stDebt);
    setF("totalDebt", lt == null && st == null ? null : (lt ?? 0) + (st ?? 0));
    setF("cash", first(last, C.cash));
    const op = first(last, C.opIncome), da = first(last, C.da);
    setF("ebitda", op != null && da != null ? op + da : null);
    const eq = first(last, C.equity), as = first(last, C.assets);
    setF("equityRatio", eq != null && as ? eq / as : null);
    setS("equity", eq);
    setS("longTermDebt", lt);
    const div = first(last, C.dividends);
    setS("dividendsPaid", div == null ? null : Math.abs(div));
    // Shares: latest diluted count and the change over the years reported.
    const sh = ys.map((y) => first(years[y], C.shares)).filter((v): v is number => v != null && v > 0);
    setF("sharesOutstanding", sh.length ? sh[sh.length - 1] : null);
    setF("sharesChange", sh.length >= 2 ? sh[sh.length - 1] / sh[0] - 1 : null);
    // EPS per year (safety.epsHistory) for the EPS chart and 5-year growth.
    if (!sf.epsHistory || !Object.keys(sf.epsHistory).length) {
      const eh = Object.fromEntries(ys.map((y) => [y, first(years[y], C.eps)]).filter((x): x is [string, number] => x[1] != null));
      // Some filings come through rounded to whole dollars (KO: 2, 3); those would draw a false chart.
      if (Object.keys(eh).length && Object.values(eh).some((v) => !Number.isInteger(v))) {
        sf.epsHistory = eh;
        filled.push("safety.epsHistory");
      }
    }
  }
  // Last quarter's EPS surprise (Finnhub gives a percentage).
  const q = Array.isArray(earnings) ? earnings.find((e: any) => Number.isFinite(e?.surprisePercent)) : null;
  setF("epsSurprise", q ? q.surprisePercent / 100 : null);
  if (!filled.length) return { thesis: th || {}, filled };
  if (amountsOk && !cur) f.currency = "USD";
  if (!f.source) f.source = "Finnhub";
  else if (!/finnhub/i.test(f.source)) f.source += " + Finnhub";
  if (!f.asOf) f.asOf = today;
  const next: Thesis = { ...(th || {}), fundamentals: f };
  if (filled.some((k) => k.startsWith("safety."))) next.safety = sf;
  return { thesis: next, filled };
}

export async function fetchFinnhubFundamentals(symbol: string, key: string): Promise<any> {
  return finnhubGet("stock/metric?symbol=" + enc(symbol) + "&metric=all", key);
}
export async function fetchFinnhubReported(symbol: string, key: string): Promise<any> {
  return finnhubGet("stock/financials-reported?symbol=" + enc(symbol) + "&freq=annual", key);
}
export async function fetchFinnhubEarnings(symbol: string, key: string): Promise<any> {
  return finnhubGet("stock/earnings?symbol=" + enc(symbol), key);
}
