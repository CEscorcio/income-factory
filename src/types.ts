// Domain types for the app's data (see data-schema.md for the file format).

/** Listing currency group: USD stocks, EUR stocks, or ETFs (priced in EUR). */
export type Cat = 'USD' | 'EUR' | 'ETF';
/** Currency of a position's prices and amounts. */
export type PosCurrency = 'USD' | 'EUR';

export interface Transaction {
  date: string;
  type: 'buy' | 'sell';
  n: number;
  price: number;
  fee?: number;
  broker?: string;
  note?: string;
}

/** An active or closed position. Closed ones carry status 'sold' only in the data file. */
/** Asset type beyond the currency in `cat`: only bonds so far (stocks and ETFs have none). */
export type AssetKind = 'bond';
export interface Position {
  t: string;
  cat: Cat;
  /** 'bond' for bonds and T-bills: `cat` is then their currency (USD or EUR). */
  kind?: AssetKind;
  /** Bonds: maturity date (YYYY-MM-DD). */
  maturity?: string;
  /** Bonds: yield to maturity at purchase (decimal, 0.0451 = 4.51%). */
  ytm?: number;
  /** Bonds: annual coupon rate (decimal, 0.034 = 3.4%); none or 0 = zero-coupon (T-bills). */
  coupon?: number;
  /** Bonds: coupon payments per year (1, 2, 4 or 12). */
  couponFreq?: number;
  /** Bonds: one coupon date as MM-DD (default: the maturity's day and month). */
  couponDate?: string;
  /** Bonds: interest received per year (coupons), kept apart from dividends (`divByYear`). */
  interestByYear?: Record<string, number>;
  cv: number;
  n: number;
  id?: string;
  name?: string;
  sec?: string;
  country?: string;
  transactions?: Transaction[];
  divByYear?: Record<string, number>;
  div?: number;
  divMonths?: number[] | null;
  av?: number;
  cvAsOf?: string;
  cvSource?: string;
  status?: 'sold';
  note?: string;
  f?: string;
  // Closed positions
  /** Set on sold positions listed together with active ones ("Todas" tabs). */
  _closed?: boolean;
  sv?: number;
  entry?: string;
  exit?: string;
}

export interface QualityItem {
  t: string;
  sec?: string | null;
  dy?: number | null;
  buyback?: number | null;
  g1?: number | null;
  g3?: number | null;
  g5?: number | null;
  g10?: number | null;
  py?: number | null;
  str?: number | null;
  eps?: number | null;
  debt?: number | null;
  roic?: number | null;
  fcf?: number | null;
  revgr?: number | null;
  opmar?: number | null;
  /** Computed by the app. */
  sc?: number | null;
  /** Computed: fields taken from the thesis data (lib/autoQuality), not stored. */
  auto?: string[];
}

export interface WhtCountry {
  name: string;
  domestic: number;
  treaty: number;
  note?: string;
}

export interface BenchmarkSeries {
  byYear: Record<string, number>;
  source?: string;
}
/** Fundamentals fetched from an API for one ticker (cfg.fetchedFundamentals; file: cache). */
export interface FetchedFundamentals {
  fundamentals?: ThesisFundamentals;
  safety?: ThesisSafety;
  /** ISO day each Finnhub endpoint was last read successfully (even when it had nothing). */
  checked: { metric?: string; reported?: string; earnings?: string };
}
export interface BenchmarkCache {
  sp500?: BenchmarkSeries;
  msciWorld?: BenchmarkSeries;
  asOf?: string;
}

export interface FxHistory {
  unit?: string;
  source?: string;
  asOf?: string;
  rates: Record<string, number>;
}

export interface DividendEvent {
  ex: string;
  pay: string | null;
  amount: number;
}
export interface DividendEventsEntry {
  fetchedAt: string;
  events: DividendEvent[];
}

export interface RefPrice {
  cv: number;
  asOf: string;
  source: string;
}

export interface ExpenseItem {
  id?: string;
  label?: string;
  icon?: string;
  amount: number | string;
}

export type PriceProviderId = 'twelvedata' | 'alphavantage' | 'finnhub';

export interface Config {
  taxRate: number;
  monthlyCapital: number;
  targetYield: number;
  divGrowth: number;
  portfolioGoal: number;
  /** Owner the stock portfolio belongs to in Net Worth (e.g. "Ana"); empty → "Carteira Principal". Set in the data file only. */
  portfolioOwner?: string;
  fxEurUsd: number;
  fxEurUsdAsOf?: string;
  despesasItems: ExpenseItem[];
  benchmarkCache: BenchmarkCache;
  benchmarkCheckedAt?: string;
  /** Fundamentals fetched from Finnhub per ticker, under the thesis numbers (lib/fetchedFundamentals). */
  fetchedFundamentals?: Record<string, FetchedFundamentals>;
  whtByCountry: Record<string, WhtCountry>;
  posCountry?: Record<string, string>;
  etfTer?: Record<string, number>;
  fxHistory?: FxHistory;
  refPrices?: Record<string, RefPrice>;
  priceSymbols?: Record<string, string>;
  exportPriceKeys?: boolean;
  priceProvider?: PriceProviderId | string;
  priceFallback?: PriceProviderId | '' | string;
  priceFallback2?: PriceProviderId | '' | string;
  quotesImportedAt?: string;
  quotesSource?: string;
  dividendEvents?: Record<string, DividendEventsEntry>;
  brokers?: string[];
  /** Analytics → Dividend Snowball Projection defaults: annual goal (gross €) and monthly contribution (€). */
  snowGoal?: number;
  snowMonthly?: number;
}

export type SetState<T> = (value: T | ((prev: T) => T)) => void;

// ── Wealth (Net Worth page) ──
export interface PprRow {
  produto: string;
  valorInvestido: number;
  ganhosBrutos: number;
  owner?: string;
}
export interface AforroRow {
  investimento: number;
  serie: string;
  juros: number;
  owner?: string;
  dataConstituicao?: string | null;
  endDate?: string | null;
}
export interface DepositoRow {
  investidor?: string;
  valor: number;
  rate: number;
  plataforma?: string;
  dataInicio?: string;
  endDate?: string | null;
  status?: string;
  netProfit?: number | null;
}
export interface JurosRow {
  plataforma?: string;
  country?: string;
  valor?: number;
  rate?: number;
  investidor?: string;
  owner?: string;
  [year: string]: string | number | null | undefined;
}
export interface InvestmentLotRow {
  ticker: string;
  valorInvestido: number;
  precoCompra: number;
  dataCompra?: string;
  broker?: string;
}
export interface InvestmentsSection {
  owner?: string;
  label?: string;
  investimentos: InvestmentLotRow[];
}
export interface ColorPair {
  bg?: string;
  color?: string;
}
export interface Wealth {
  ppr?: PprRow[];
  aforro?: AforroRow[];
  depositos?: DepositoRow[];
  juros?: JurosRow[];
  owners?: Record<string, ColorPair>;
  statusColors?: Record<string, ColorPair>;
  netWorthColors?: Record<string, string>;
  pprValoresAtuais?: Record<string, number>;
  [key: string]: unknown;
}

// ── Theses ──
export interface ThesisMeta {
  date?: string;
  price?: number;
  yield?: number;
  annualDividend?: number;
  score?: number;
  currency?: string;
}
export interface ThesisDividendYear {
  year: number;
  dps?: number | null;
  /** Display only (filled by dividendRows from fundamentals.history.dividendYield); not stored since schema 4. */
  yield?: number | null;
  /** Display only (from fundamentals.history.payout); not stored since schema 4. */
  payout?: number | null;
  partial?: boolean;
}
export interface ThesisFinancialRow {
  metric: string;
  values: string[];
}
export interface ThesisSwotItem {
  title?: string;
  note?: string;
}
export interface ThesisScoreItem {
  metric?: string;
  score?: string;
  note?: string;
  [key: string]: unknown;
}
export interface ThesisMoatItem {
  label?: string;
  text?: string;
  [key: string]: unknown;
}
/** Numbers for the checks before buying (stock page). All optional; amounts in `currency`. */
export interface ThesisSafety {
  asOf?: string;
  source?: string;
  /** Currency of the amounts: EUR, USD, GBP… (the price test needs it to match the position's). */
  currency?: string;
  /** Annual dividend per share. */
  dps?: number;
  /** Earnings per share, trailing 12 months. */
  eps?: number;
  /** Free cash flow of the last full year, and that year. */
  fcf?: number;
  fcfYear?: number;
  /** Dividends paid in the same year as `fcf`. */
  dividendsPaid?: number;
  longTermDebt?: number;
  equity?: number;
  marketCap?: number;
  /** Year → value, at least the last 5 years. */
  fcfHistory?: Record<string, number>;
  epsHistory?: Record<string, number>;
}
/** Fundamentals for the stock page cards. All optional; amounts in `currency` (default: safety.currency).
 *  Ratios and percentages as decimals (0.287 = 28.7%). The cards also use safety's dps, eps, fcf,
 *  equity, marketCap, epsHistory and fcfHistory. */
export interface ThesisFundamentals {
  asOf?: string;
  source?: string;
  currency?: string;
  /** Last twelve months. */
  revenue?: number;
  netIncome?: number;
  /** Year → value, ideally the last 10+ years (growth and charts). */
  revenueHistory?: Record<string, number>;
  netIncomeHistory?: Record<string, number>;
  grossMargin?: number;
  operatingMargin?: number;
  roe?: number;
  roa?: number;
  roce?: number;
  roic?: number;
  ebitda?: number;
  totalDebt?: number;
  cash?: number;
  /** EBIT ÷ interest expense. */
  interestCoverage?: number;
  /** Equity ÷ total assets. */
  equityRatio?: number;
  currentRatio?: number;
  quickRatio?: number;
  /** Operating cash flow and capital expenditure (positive number), LTM, and per year. */
  ocf?: number;
  capex?: number;
  ocfHistory?: Record<string, number>;
  capexHistory?: Record<string, number>;
  /** Last quarter's EPS vs the estimate (0.046 = +4.6%). */
  epsSurprise?: number;
  sharesOutstanding?: number;
  /** Change in shares outstanding over the history (−0.082 = −8.2%: buybacks). */
  sharesChange?: number;
  altmanZ?: number;
  /** 0 to 9. */
  piotroski?: number;
  evEbitda?: number;
  peg?: number;
  analystTarget?: number;
  analystRatings?: { strongBuy?: number; buy?: number; hold?: number; sell?: number; strongSell?: number };
  /** Year → value per metric, for the card charts. Ratios as decimals (0.2029 = 20.29%), multiples as numbers.
   *  Known keys: see FUND_METRICS in lib/fundamentals.ts. */
  history?: Record<string, Record<string, number>>;
  /** Last-twelve-months value per metric (same keys as history), from the pasted table. */
  ltm?: Record<string, number>;
  /** Month (1–12) the fiscal year ends; a year ending in the first days of January counts as the previous year. */
  fyEnd?: number;
}
export interface Thesis {
  name?: string;
  meta?: ThesisMeta;
  thesis?: string | string[];
  business?: string;
  moat?: { rating?: number; points?: string[]; [key: string]: unknown };
  dividends?: {
    currency?: string;
    source?: string;
    periodLabel?: string;
    /** How years are counted: by fiscal year the dividend belongs to, or by the year it was paid. */
    basis?: 'fiscal' | 'payment';
    history?: ThesisDividendYear[];
  };
  financialsYears?: string[];
  financials?: ThesisFinancialRow[];
  bullCase?: string[];
  bearCase?: string[];
  scorecard?: ThesisScoreItem[];
  scorecardTotal?: string | number;
  keyPhrase?: string;
  finalDecision?: string;
  swot?: Record<string, ThesisSwotItem[] | undefined>;
  safety?: ThesisSafety;
  fundamentals?: ThesisFundamentals;
  /** Free-text notes, edited on the Teses page. */
  notes?: string;
  [key: string]: unknown;
}
export type Theses = Record<string, Thesis>;

// ── Análise ──
export type AnalysisMethod = 'dcf' | 'gordon' | 'pe' | 'graham';
export type AnalysisType = 'defensiva' | 'crescimento' | 'banco' | 'ciclica' | 'rendimento';
export interface AnalysisRange {
  lo: number;
  c: number;
  hi: number;
}
export interface AnalysisInputs {
  r: number | null;
  nd: number | null;
  fcf: number | null;
  g1: number | null;
  gt: number | null;
  d0: number | null;
  dg: number | null;
  rd: number | null;
  eps: number | null;
  peL: number | null;
  peM: number | null;
  peH: number | null;
  epsT: number | null;
  bv: number | null;
  // Gordon in two stages: years at dg, then perpetual growth dgt.
  dn: number | null;
  dgt: number | null;
}
export interface AnalysisEntry {
  forecast: number;
  low?: number | null;
  high?: number | null;
  date: string;
  currency?: PosCurrency;
  priceAtAnalysis?: number | null;
  type?: AnalysisType;
  inputs?: Partial<AnalysisInputs>;
  use?: Partial<Record<AnalysisMethod, boolean>>;
  values?: Partial<Record<AnalysisMethod, AnalysisRange | null>>;
  // Margin of safety chosen on the Análise page (0–0.5, steps of 0.05).
  mos?: number;
}
export type AnalysisMap = Record<string, AnalysisEntry>;

export interface ValuationSnapshot {
  date: string;
  totalValueEUR: number;
  fxEurUsd: number;
  [key: string]: unknown;
}

/** Legacy income table: ticker → { year → amount }. */
export type IncomeMap = Record<string, Record<string, number>>;

// Short status line under a button (loading / error / result).
export interface StatusMsg {
  loading?: boolean;
  error?: boolean;
  text: string;
}

// App state handed down to the pages; each page picks the parts it uses.
/** Link to the data file on disk (lib/fileSync): on = writing, paused = needs a click to allow again. */
export interface FileLink {
  name: string;
  state: "on" | "paused" | "error";
  savedAt?: string;
  error?: string;
}
export interface AppData {
  pos: Position[];
  setPos: SetState<Position[]>;
  sold: Position[];
  setSold: SetState<Position[]>;
  income: IncomeMap;
  qual: QualityItem[];
  setQual: SetState<QualityItem[]>;
  cfg: Config;
  setCfg: SetState<Config>;
  wealth: Wealth | null;
  teses: Theses | null;
  analysis: AnalysisMap | null;
  setAnalysis: SetState<AnalysisMap | null>;
}
