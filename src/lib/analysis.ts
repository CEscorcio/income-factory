import { fn } from './fifo';
import { positionCurrency } from './prices';
import { requireJsonRecord } from './validation';
import type {
  AnalysisEntry,
  AnalysisInputs,
  AnalysisMap,
  AnalysisMethod,
  AnalysisRange,
  AnalysisType,
  Position,
  QualityItem,
  Thesis,
} from '../types';

// Inputs being edited on the Análise page: the numbers, the stock type and the methods on.
export type AnalysisState = AnalysisInputs & { type: AnalysisType; use: Record<AnalysisMethod, boolean> };
export interface AnalysisDcfResult {
  v: number;
  pv: number;
  tv: number;
}
export type MethodRange = AnalysisRange & { D?: AnalysisDcfResult };
// One projected year of the DCF (per share).
export interface DcfYear {
  t: number;
  g: number;
  f: number;
  df: number;
  pv: number;
}
// One projected year of the dividend model (per share).
export interface DivYear {
  t: number;
  g: number;
  d: number;
  pv: number;
}
// One projected year of the margin model (totals).
export interface MarginYear {
  t: number;
  sales: number;
  m: number;
  ebit: number;
  nopat: number;
  fcff: number;
  pv: number;
  mature: boolean;
}
export interface MarginResult {
  rows: MarginYear[];
  sumPv: number;
  tv: number;
  ev: number;
  perShare: number;
  v: number;
  nopatMature: number;
}
export interface DivResult {
  rows: DivYear[];
  sumPv: number;
  tvRaw: number;
  tv: number;
  v: number;
}
export interface AnalysisResult {
  m: Record<AnalysisMethod, MethodRange | null>;
  on: AnalysisMethod[];
  tot: AnalysisRange | null;
  impl: number | null;
}

// ── Análise: fair value of one stock with five methods ───────────────────────
// DCF (two stages), Gordon (dividends, two stages), Margens, forward P/E and Graham, each with a low–high range.
// A stock type turns on the methods that suit it; at least two stay on. The central value
// of the methods that are on is the forecast, saved per ticker in the data file's `analysis`
// section (localStorage if_fa) with the date. Money values are per share in the position's currency.
export const ANALYSIS_METHODS: Record<AnalysisMethod, string> = {
  dcf: "DCF",
  gordon: "Gordon",
  margens: "Margens",
  pe: "P/E previsto",
  graham: "Graham",
};
// `ex` is the short example in the type hint; `list` the stocks where these methods matter most
// (US by ticker, Europe by name), shown in the "Que métodos usar" table.
export const ANALYSIS_TYPES: Record<
  AnalysisType,
  { n: string; ex: string; list: string[]; use: AnalysisMethod[]; t: string }
> = {
  defensiva: {
    n: "Defensiva de dividendo",
    ex: "KO, PG, PEP, MCD",
    list: ["KO", "PEP", "PG", "JNJ", "MCD", "CL", "KMB", "PM", "MO", "GIS", "HSY", "MDLZ", "ABBV", "Nestlé", "Unilever", "Danone", "Diageo", "Reckitt", "L'Oréal", "Sanofi", "Jerónimo Martins"],
    use: ["dcf", "gordon", "pe"],
    t: "Lucros e dividendos estáveis e previsíveis: DCF, Gordon e P/E funcionam. O Graham não, porque o valor da marca não está no balanço.",
  },
  crescimento: {
    n: "Crescimento",
    ex: "dividendo pequeno ou nenhum",
    list: ["MSFT", "AAPL", "GOOGL", "AMZN", "META", "NVDA", "V", "MA", "ADBE", "COST", "ASML", "LVMH", "Hermès", "Novo Nordisk", "SAP"],
    use: ["dcf", "pe", "margens"],
    t: "O valor está nos fluxos de caixa futuros: DCF, P/E previsto e o modelo de margens (quando a margem ainda está a subir). O Gordon não serve com dividendos pequenos e o Graham penaliza quem reinveste.",
  },
  banco: {
    n: "Banco ou seguradora",
    ex: "JPM, NN",
    list: ["JPM", "BAC", "WFC", "USB", "PNC", "TRV", "CB", "ALL", "AFL", "MET", "PRU", "Santander", "BBVA", "ING", "BNP Paribas", "BCP", "Allianz", "AXA", "Zurich", "NN Group", "Legal & General"],
    use: ["pe", "gordon", "graham"],
    t: "Num banco o fluxo de caixa livre não tem significado (o dinheiro dos clientes passa pelas contas), por isso o DCF fica de fora. P/E, dividendo e valor contabilístico são as medidas certas.",
  },
  ciclica: {
    n: "Cíclica ou industrial",
    ex: "XOM, Corticeira",
    list: ["XOM", "CVX", "CAT", "DE", "HON", "MMM", "DOW", "LYB", "NUE", "FCX", "BHP", "Rio Tinto", "Shell", "TotalEnergies", "Galp", "BASF", "Siemens", "Corticeira Amorim", "Navigator", "Altri"],
    use: ["pe", "graham", "dcf", "margens"],
    t: "Os lucros sobem e descem com o ciclo: usa lucros e fluxos médios de 5 anos, não os do último ano; no modelo de margens, a margem madura é a média do ciclo. O Graham funciona porque os activos físicos estão no balanço. O Gordon engana quando o dividendo varia.",
  },
  rendimento: {
    n: "REIT ou utility",
    ex: "O, VICI, Iberdrola",
    list: ["O", "VICI", "PLD", "SPG", "AMT", "WPC", "NNN", "ADC", "STAG", "NEE", "DUK", "SO", "D", "ED", "Iberdrola", "EDP", "REN", "Enel", "National Grid"],
    use: ["gordon", "dcf"],
    t: "Pagam quase tudo em dividendos, que crescem devagar: Gordon e DCF. O P/E engana porque as amortizações deprimem o lucro contabilístico.",
  },
};
export const ANALYSIS_NUM_FIELDS: (keyof AnalysisInputs)[] = [
  "r",
  "nd",
  "fcf",
  "g1",
  "gt",
  "d0",
  "dg",
  "rd",
  "eps",
  "peL",
  "peM",
  "peH",
  "epsT",
  "bv",
  "dn",
  "dgt",
  "sb",
  "sh",
  "m0",
  "mm",
  "my",
  "gs",
  "tx",
  "da",
  "cx",
  "wc",
];
export const ANALYSIS_METHOD_KEYS = Object.keys(ANALYSIS_METHODS) as AnalysisMethod[];
export const analysisUseOf = (type: AnalysisType): Record<AnalysisMethod, boolean> =>
  Object.fromEntries(ANALYSIS_METHOD_KEYS.map((k) => [k, ANALYSIS_TYPES[type].use.includes(k)])) as Record<
    AnalysisMethod,
    boolean
  >;
export const clampNum = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
export function analysisTypeFor(q: QualityItem | null | undefined): AnalysisType {
  const sec = String(q?.sec || "");
  if (/financ/i.test(sec)) return "banco";
  if (/real estate|utilit/i.test(sec)) return "rendimento";
  if (/energy|materials|industrial/i.test(sec)) return "ciclica";
  if (q && isNum(q.dy) && q.dy < 0.015) return "crescimento";
  return "defensiva";
}
const pos = (v: number | null | undefined): v is number => isNum(v) && v > 0;
// Thesis financials are strings like "$10,20B" or "€0,680"; only the position's currency is read.
export function parseThesisMoney(raw: unknown, currency: string): number | null {
  const m = /^([$€])\s*(-?[\d.]*\d(?:,\d+)?)\s*([TBM])?$/i.exec(String(raw || "").trim());
  if (!m || m[1] !== (currency === "USD" ? "$" : "€")) return null;
  const v =
    parseFloat(m[2].replace(/\./g, "").replace(",", ".")) *
    (({ T: 1e12, B: 1e9, M: 1e6 } as Record<string, number>)[(m[3] || "").toUpperCase()] || 1);
  return Number.isFinite(v) ? v : null;
}
export function thesisMetric(thesis: Thesis | null | undefined, re: RegExp, currency: string): number | null {
  for (const row of thesis?.financials || []) {
    if (!re.test(String(row?.metric || "")) || !Array.isArray(row.values)) continue;
    const v = parseThesisMoney(row.values[row.values.length - 1], currency);
    if (v != null) return v;
  }
  return null;
}
// History of one per-share metric from the thesis, oldest first: [{ year, v }].
export interface HistPoint {
  year: number;
  v: number;
}
function thesisRow(thesis: Thesis | null | undefined, re: RegExp, currency: string): Map<number, number> {
  const out = new Map<number, number>();
  const years = (thesis?.financialsYears || []).map((y) => parseInt(String(y), 10));
  for (const row of thesis?.financials || []) {
    if (!re.test(String(row?.metric || "")) || !Array.isArray(row.values)) continue;
    row.values.forEach((raw, i) => {
      const v = parseThesisMoney(raw, currency);
      if (v != null && Number.isFinite(years[i]) && !out.has(years[i])) out.set(years[i], v);
    });
  }
  return out;
}
// Free cash flow per share by year: FFO/AFFO per share when the thesis has it, else
// free cash flow ÷ shares, with that year's shares = net income ÷ EPS.
export function thesisFcfHistory(thesis: Thesis | null | undefined, currency: string): HistPoint[] {
  const ffo = thesisRow(thesis, /^(affo por a|affo per share|ffo per share)/i, currency);
  if (ffo.size) return [...ffo].map(([year, v]) => ({ year, v })).sort((a, b) => a.year - b.year);
  const fcf = thesisRow(thesis, /^free cash flow/i, currency);
  const ni = thesisRow(thesis, /^(net income|adjusted net (profit|earnings)|net result)/i, currency);
  const eps = thesisRow(thesis, /^(adjusted diluted eps|eps ajustado|eps)\b/i, currency);
  const out: HistPoint[] = [];
  fcf.forEach((f, year) => {
    const n = ni.get(year),
      e = eps.get(year);
    if (n != null && e != null && n > 0 && e > 0) out.push({ year, v: f / (n / e) });
  });
  return out.sort((a, b) => a.year - b.year);
}
// Dividend per share by year from the thesis dividend history, only when it is in the position's
// currency (pence histories are left out). Partial years are skipped.
export function thesisDividendHistory(thesis: Thesis | null | undefined, currency: string): HistPoint[] {
  const d = thesis?.dividends;
  if (!d?.history || (d.currency && d.currency !== currency)) return [];
  return d.history
    .filter((h) => !h.partial && isNum(h.dps) && h.dps > 0 && isNum(h.year))
    .map((h) => ({ year: h.year, v: h.dps as number }))
    .sort((a, b) => a.year - b.year);
}
// The thesis' bull scenario line reads "EPS €1,20 × P/E 21x = valor justo €25,2".
export function thesisBullCase(thesis: Thesis | null | undefined, currency: string): { pe: number | null; eps: number | null } {
  const sym = currency === "USD" ? "$" : "€";
  for (const s of thesis?.bullCase || []) {
    const pe = /P\/E\s*(\d+(?:,\d+)?)\s*x/i.exec(String(s));
    if (!pe) continue;
    const eps = /EPS\s*([$€])\s*(\d+(?:,\d+)?)/i.exec(String(s));
    return {
      pe: parseFloat(pe[1].replace(",", ".")),
      eps: eps && eps[1] === sym ? parseFloat(eps[2].replace(",", ".")) : null,
    };
  }
  return { pe: null, eps: null };
}
export const round1 = (v: number): number => Math.round(v * 10) / 10;
// Suggested inputs from the quality data and the thesis (see app-guide.md 2.6f).
export function analysisDefaults(
  p: Position,
  q: QualityItem | null | undefined,
  thesis: Thesis | null | undefined,
): AnalysisState {
  const cur = positionCurrency(p);
  const price = p.cv > 0 ? p.cv : null;
  const eps =
    thesisMetric(thesis, /^(adjusted diluted eps|eps ajustado|eps)\b/i, cur) ??
    thesisMetric(thesis, /\beps\b/i, cur);
  const netIncome = thesisMetric(thesis, /^(net income|adjusted net (profit|earnings)|net result)/i, cur);
  const shares = pos(eps) && pos(netIncome) ? netIncome / eps : null;
  const fcfTotal = thesisMetric(thesis, /^free cash flow/i, cur);
  const ffo = thesisMetric(thesis, /^(affo por a|affo per share|ffo per share)/i, cur);
  const netDebt = thesisMetric(thesis, /^(adjusted )?net debt$/i, cur);
  const bull = thesisBullCase(thesis, cur);
  const sales = thesisMetric(thesis, /^(total revenue|revenue|net sales|receitas?|vendas)\b/i, cur);
  const opInc = thesisMetric(thesis, /^(operating income|ebit\b|resultado operacional)/i, cur);
  const m0 = pos(sales) && opInc != null ? round4(opInc / sales) : isNum(q?.opmar) ? q!.opmar : null;
  const type = analysisTypeFor(q);
  // Cyclical earnings get a lower growth cap; the dividend growth cap keeps Gordon at least 4 p.p. under the 8% return.
  const g1 = clampNum(isNum(q?.g5) ? q!.g5 : 0.04, 0, type === "ciclica" ? 0.04 : 0.07);
  const d0 = q && pos(q.dy) && price ? q.dy * price : null;
  const peM = bull.pe ?? (pos(eps) && price ? clampNum(round1(price / eps), 8, 30) : 15);
  const dg = clampNum(isNum(q?.g5) ? q!.g5 : 0.03, 0, 0.04);
  return {
    type,
    use: analysisUseOf(type),
    r: 0.08,
    nd: netDebt != null && shares ? netDebt / shares : null,
    fcf: ffo ?? (pos(fcfTotal) && shares ? fcfTotal / shares : null),
    g1,
    gt: 0.025,
    d0,
    dg,
    rd: 0.08,
    eps: pos(eps) ? eps * (1 + g1) : (bull.eps ?? (d0 && q && isNum(q.py) && q.py >= 0.15 ? d0 / q.py : null)),
    peL: round1(peM * 0.9),
    peM,
    peH: round1(peM * 1.1),
    epsT: pos(eps) ? eps : null,
    bv: thesisMetric(thesis, /(book value|valor contabil|NAV per share)/i, cur),
    // Two-stage Gordon: with the perpetual growth equal to dg it is the one-stage formula.
    dn: 10,
    dgt: dg,
    sb: pos(sales) ? sales : null,
    sh: shares,
    m0,
    mm: m0,
    my: 5,
    gs: clampNum(isNum(q?.revgr) ? q!.revgr : 0.04, -0.05, 0.15),
    tx: cur === "USD" ? 0.21 : 0.25,
    da: 0.04,
    cx: 0.05,
    wc: 0.1,
  };
}
export function analysisDcf(
  fcf: number | null,
  g1: number | null,
  gt: number | null,
  r: number | null,
  nd: number | null,
): AnalysisDcfResult | null {
  if (!pos(fcf) || !isNum(g1) || !isNum(gt) || !isNum(r) || r <= gt) return null;
  let pv = 0,
    f = fcf;
  for (let t = 1; t <= 10; t++) {
    f *= 1 + (t <= 5 ? g1 : g1 / 2);
    pv += f / Math.pow(1 + r, t);
  }
  const tv = (f * (1 + gt)) / (r - gt) / Math.pow(1 + r, 10);
  return { v: pv + tv - (nd || 0), pv, tv };
}
export function analysisGordon(d0: number | null, g: number | null, r: number | null): number | null {
  return pos(d0) && isNum(g) && isNum(r) && r - g > 0.002 ? (d0 * (1 + g)) / (r - g) : null;
}
// The DCF year by year (same numbers as analysisDcf), for the table and chart.
export function analysisDcfYears(S: Pick<AnalysisInputs, 'fcf' | 'g1' | 'r'>): DcfYear[] {
  if (!pos(S.fcf) || !isNum(S.g1) || !isNum(S.r)) return [];
  const rows: DcfYear[] = [];
  let f = S.fcf;
  for (let t = 1; t <= 10; t++) {
    const g = t <= 5 ? S.g1 : S.g1 / 2;
    f *= 1 + g;
    const df = 1 / Math.pow(1 + S.r, t);
    rows.push({ t, g, f, df, pv: f * df });
  }
  return rows;
}
// Dividend discount model in two stages: n years growing at g, then g2 for ever, at return r.
// With g2 = g it equals the one-stage Gordon formula.
export function analysisDividends(
  d0: number | null,
  g: number | null,
  n: number | null,
  g2: number | null,
  r: number | null,
): DivResult | null {
  if (!pos(d0) || !isNum(g) || !isNum(g2) || !isNum(r) || r - g2 <= 0.002) return null;
  const years = clampNum(Math.round(isNum(n) ? n : 0), 0, 30);
  const rows: DivYear[] = [];
  let d = d0,
    sumPv = 0;
  for (let t = 1; t <= years; t++) {
    d *= 1 + g;
    const pv = d / Math.pow(1 + r, t);
    sumPv += pv;
    rows.push({ t, g, d, pv });
  }
  const tvRaw = (d * (1 + g2)) / (r - g2);
  const tv = tvRaw / Math.pow(1 + r, years);
  return { rows, sumPv, tvRaw, tv, v: sumPv + tv };
}
// Margin model: sales grow at gs; the operating margin moves in a straight line from m0 to mm
// in my years and stays there. FCFF = NOPAT + D&A − CAPEX − working capital on the extra sales,
// for 10 years plus a terminal value, discounted at r. Per share = value ÷ shares − net debt per share.
export function analysisMargins(S: AnalysisInputs, r: number | null = S.r): MarginResult | null {
  const { sb, sh, m0, mm, my, gs, tx, da, cx, wc, gt, nd } = S;
  if (!pos(sb) || !pos(sh) || !isNum(m0) || !isNum(mm) || !isNum(gs) || !isNum(r) || !isNum(gt) || r <= gt) return null;
  const yrs = Math.max(1, Math.round(isNum(my) ? my : 1));
  const tax = isNum(tx) ? tx : 0,
    dA = isNum(da) ? da : 0,
    cX = isNum(cx) ? cx : 0,
    wC = isNum(wc) ? wc : 0;
  const rows: MarginYear[] = [];
  let prev = sb,
    sumPv = 0;
  for (let t = 1; t <= 10; t++) {
    const sales = sb * Math.pow(1 + gs, t);
    const m = m0 + (mm - m0) * Math.min(t / yrs, 1);
    const ebit = sales * m;
    const nopat = ebit * (1 - tax);
    const fcff = nopat + sales * (dA - cX) - wC * (sales - prev);
    const pv = fcff / Math.pow(1 + r, t);
    sumPv += pv;
    rows.push({ t, sales, m, ebit, nopat, fcff, pv, mature: t === Math.min(yrs, 10) });
    prev = sales;
  }
  const last = rows[rows.length - 1];
  const tv = (last.fcff * (1 + gt)) / (r - gt) / Math.pow(1 + r, 10);
  const ev = sumPv + tv;
  const perShare = ev / sh;
  const matureRow = rows[Math.min(yrs, 10) - 1];
  return { rows, sumPv, tv, ev, perShare, v: perShare - (nd || 0), nopatMature: matureRow.nopat };
}
// Growth in years 1–5 that makes the DCF equal today's price (reverse DCF).
export function analysisImpliedGrowth(S: AnalysisState, price: number | null | undefined): number | null {
  if (!pos(price) || !pos(S.fcf) || !isNum(S.r) || !isNum(S.gt) || !(S.r > S.gt)) return null;
  const f = (g: number) => analysisDcf(S.fcf, g, S.gt, S.r, S.nd)!.v - price;
  let lo = -0.3,
    hi = 0.6;
  if (f(lo) > 0 || f(hi) < 0) return null;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (f(m) > 0) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}
export function analysisCalc(S: AnalysisState, price: number | null | undefined): AnalysisResult {
  const range = (
    lo: number | null | undefined,
    c: number | null | undefined,
    hi: number | null | undefined,
    extra?: { D: AnalysisDcfResult },
  ): MethodRange | null => (pos(lo) && pos(c) && pos(hi) ? { lo, c, hi, ...extra } : null);
  const D = analysisDcf(S.fcf, S.g1, S.gt, S.r, S.nd);
  const dcfAt = (r: number) => analysisDcf(S.fcf, S.g1, S.gt, r, S.nd)?.v;
  const graham = pos(S.epsT) && pos(S.bv) ? Math.sqrt(22.5 * S.epsT * S.bv) : null;
  // Gordon range: both growth rates ± 0.5 p.p.
  const gordonAt = (d: number) =>
    analysisDividends(S.d0, isNum(S.dg) ? S.dg + d : null, S.dn, isNum(S.dgt) ? S.dgt + d : null, S.rd)?.v;
  const M = analysisMargins(S);
  const marginAt = (r: number) => analysisMargins(S, r)?.v;
  const m: Record<AnalysisMethod, MethodRange | null> = {
    dcf: D ? range(dcfAt(S.r! + 0.005), D.v, dcfAt(Math.max(S.r! - 0.005, S.gt! + 0.001)), { D }) : null,
    gordon: range(gordonAt(-0.005), gordonAt(0), gordonAt(0.005)),
    margens: M ? range(marginAt(S.r! + 0.005), M.v, marginAt(Math.max(S.r! - 0.005, S.gt! + 0.001))) : null,
    pe: pos(S.eps) ? range(S.eps * (S.peL ?? NaN), S.eps * (S.peM ?? NaN), S.eps * (S.peH ?? NaN)) : null,
    graham: graham ? range(graham * 0.9, graham, graham * 1.1) : null,
  };
  const on = ANALYSIS_METHOD_KEYS.filter((k) => S.use?.[k] && m[k]);
  const avg = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
  const tot = on.length
    ? { lo: avg(on.map((k) => m[k]!.lo)), c: avg(on.map((k) => m[k]!.c)), hi: avg(on.map((k) => m[k]!.hi)) }
    : null;
  return { m, on, tot, impl: analysisImpliedGrowth(S, price) };
}
export function analysisWarnings(S: AnalysisState, R: AnalysisResult): string[] {
  const w: string[] = [];
  const T = ANALYSIS_TYPES[S.type];
  const pct = (v: number) => fn(v * 100, 1) + "%";
  if (S.use.dcf && !pos(S.fcf)) w.push("O DCF não tem leitura: preenche o fluxo de caixa livre por acção.");
  if (S.use.dcf && pos(S.fcf) && S.nd == null) w.push("Sem dívida líquida por acção: o DCF assume zero.");
  if (isNum(S.r) && isNum(S.gt) && S.r - S.gt < 0.03)
    w.push(
      "A taxa de desconto está a menos de 3 p.p. do crescimento perpétuo: o valor terminal domina e o DCF fica muito sensível.",
    );
  const D = R.m.dcf?.D;
  if (D && D.tv / (D.pv + D.tv) > 0.75)
    w.push(
      `O valor terminal é ${Math.round((D.tv / (D.pv + D.tv)) * 100)}% do DCF: quase tudo depende do que acontece depois do ano 10.`,
    );
  if (S.use.gordon && isNum(S.rd) && isNum(S.dgt) && S.rd - S.dgt < 0.02)
    w.push(
      "No Gordon, o retorno exigido está a menos de 2 p.p. do crescimento perpétuo do dividendo: pequenas mudanças fazem o valor disparar.",
    );
  if (S.use.margens && !R.m.margens)
    w.push("O modelo de margens não tem leitura: faltam as vendas, o número de acções ou as margens.");
  if (S.use.margens && isNum(S.gs) && isNum(S.gt) && S.gs < S.gt)
    w.push("No modelo de margens, as vendas crescem menos do que o crescimento perpétuo: confirma as duas taxas.");
  const fora = ANALYSIS_METHOD_KEYS.filter((k) => S.use[k] && !T.use.includes(k));
  if (fora.length)
    w.push(
      `${fora.map((k) => ANALYSIS_METHODS[k]).join(" e ")} não ${fora.length > 1 ? "costumam" : "costuma"} servir para uma acção do tipo «${T.n}».`,
    );
  if (S.use.graham && !R.m.graham)
    w.push(
      "O Graham não tem leitura: falta o lucro ou o valor contabilístico por acção, ou um deles é negativo.",
    );
  if (R.on.length < 2)
    w.push(
      `Só ${R.on.length === 1 ? "um método dá" : "nenhum método dá"} valor com estes dados. Confirma as hipóteses: com menos de dois métodos não há com que comparar.`,
    );
  if (S.use.dcf && isNum(R.impl) && isNum(S.g1) && R.impl > S.g1 + 0.02)
    w.push(
      `Para justificar o preço, o fluxo de caixa teria de crescer ${pct(R.impl)} ao ano, acima dos ${pct(S.g1)} que assumes.`,
    );
  return w;
}
export const round4 = (v: number): number => Math.round(v * 1e4) / 1e4;
export const round6 = (v: unknown): number | null => (isNum(v) ? Math.round(v * 1e6) / 1e6 : null);
export const round2 = (v: unknown): number | null => (isNum(v) ? Math.round(v * 100) / 100 : null);
export function buildAnalysisEntry(p: Position, S: AnalysisState, today: string): AnalysisEntry {
  const R = analysisCalc(S, p.cv);
  // Only called when at least one method gives a value (R.tot is set).
  const tot = R.tot!;
  return {
    forecast: round2(tot.c) as number,
    low: round2(tot.lo),
    high: round2(tot.hi),
    currency: positionCurrency(p),
    date: today,
    priceAtAnalysis: p.cv > 0 ? p.cv : null,
    type: S.type,
    inputs: Object.fromEntries(ANALYSIS_NUM_FIELDS.map((k) => [k, round6(S[k])])),
    use: { ...S.use },
    values: Object.fromEntries(
      ANALYSIS_METHOD_KEYS.map((k) => {
        const v = R.m[k];
        return [k, v ? { lo: round2(v.lo) as number, c: round2(v.c) as number, hi: round2(v.hi) as number } : null];
      }),
    ),
  };
}
export function validateImportedAnalysis(value: any): AnalysisMap {
  requireJsonRecord(value, "analysis");
  Object.entries(value as Record<string, any>).forEach(([ticker, entry]) => {
    requireJsonRecord(entry, `análise de ${ticker}`);
    if (
      !Number.isFinite(entry.forecast) ||
      entry.forecast <= 0 ||
      typeof entry.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    ) {
      throw new Error(`A análise de ${ticker} tem dados inválidos (previsão e data).`);
    }
  });
  return value;
}
