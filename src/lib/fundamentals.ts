// Stock page "Fundamentais": one card per area (growth, margins, debt, cash flow, scores…).
// Pure: builds card models from the thesis numbers (theses[t].fundamentals and .safety) and the
// position's price. A missing number shows as "—"; nothing is estimated.
import type { Position, Thesis, ThesisFundamentals, ThesisSafety } from '../types';
import { bigMoney, dec, money, num, pct } from './safety';

export type Tone = 'pos' | 'neg' | 'warn' | undefined;
export interface FundSub {
  label: string;
  value: string | null;
  tone?: Tone;
}
export interface FundSeries {
  name: string;
  data: Record<string, number>;
}
export interface FundChart {
  title: string;
  /** "big": amounts like revenue (mil milhões); "share": per-share amounts; "pct": ratio shown as %; "x": multiple. */
  unit: 'big' | 'share' | 'pct' | 'x';
  series: FundSeries[];
}

/** Yearly metrics read from fundamentals.history: key → chart title, unit and the card that shows it. */
export const FUND_METRICS: Record<string, { title: string; unit: FundChart['unit']; card: string }> = {
  revenueGrowth: { title: "Crescimento da receita (1 ano)", unit: "pct", card: "revenue" },
  netIncomeGrowth: { title: "Crescimento do lucro (1 ano)", unit: "pct", card: "netIncome" },
  grossMargin: { title: "Margem bruta", unit: "pct", card: "margins" },
  operatingMargin: { title: "Margem operacional", unit: "pct", card: "margins" },
  netMargin: { title: "Margem líquida", unit: "pct", card: "margins" },
  roe: { title: "ROE", unit: "pct", card: "efficiency" },
  roa: { title: "ROA", unit: "pct", card: "efficiency" },
  roce: { title: "ROCE", unit: "pct", card: "efficiency" },
  roic: { title: "ROIC", unit: "pct", card: "efficiency" },
  netDebtEbitda: { title: "Dívida líquida / EBITDA", unit: "x", card: "leverage" },
  debtEquity: { title: "Dívida / Equity", unit: "x", card: "leverage" },
  interestCoverage: { title: "Cobertura de juros", unit: "x", card: "solvency" },
  currentRatio: { title: "Current ratio", unit: "x", card: "liquidity" },
  epsGrowth: { title: "Crescimento do EPS (1 ano)", unit: "pct", card: "eps" },
  buybackYield: { title: "Buyback yield", unit: "pct", card: "shares" },
  dividendYield: { title: "Dividend yield", unit: "pct", card: "dividends" },
  payout: { title: "Payout ratio", unit: "pct", card: "dividends" },
  pe: { title: "P/E", unit: "x", card: "multiples" },
  evEbitda: { title: "EV/EBITDA", unit: "x", card: "multiples" },
  fcfYield: { title: "FCF yield", unit: "pct", card: "multiples" },
};
export interface FundCard {
  key: string;
  title: string;
  value: string | null;
  caption?: string;
  badge?: 'LTM' | 'TTM';
  tone?: Tone;
  subs: FundSub[];
  /** Yearly charts (several open as tabs in the popup). */
  charts?: FundChart[];
  /** Short explanation shown in an (i) tooltip. */
  info?: string;
}

const signedPct = (v: number, d = 1) => (v > 0 ? "+" : v < 0 ? "−" : "") + pct(Math.abs(v), d);
const times = (v: number, d = 1) => dec(v, d) + "x";
const hasData = (r: Record<string, number> | undefined) => !!r && Object.values(r).some((v) => num(v) != null);

/** Growth per year over n years from a year → value record (latest year vs n years before). */
export function cagr(hist: Record<string, number> | undefined, n: number): number | null {
  if (!hist) return null;
  const years = Object.keys(hist)
    .map(Number)
    .filter((y) => num(hist[y]) != null)
    .sort((a, b) => a - b);
  const last = years[years.length - 1];
  if (last == null) return null;
  const v1 = hist[last];
  const v0 = hist[last - n];
  if (num(v0) == null || !(v0 > 0) || !(v1 > 0)) return null;
  return Math.pow(v1 / v0, 1 / n) - 1;
}

/** Growth per year over n years from yearly growth rates (year → rate): the last n years
 *  compounded. Needs n consecutive years ending at the latest one. */
export function compoundRates(rates: Record<string, number> | undefined, n: number): number | null {
  if (!rates) return null;
  const years = Object.keys(rates).map(Number).filter((y) => num(rates[y]) != null).sort((a, b) => a - b);
  const last = years[years.length - 1];
  if (last == null) return null;
  let prod = 1;
  for (let y = last - n + 1; y <= last; y++) {
    const g = rates[y];
    if (num(g) == null || g <= -1) return null;
    prod *= 1 + g;
  }
  return Math.pow(prod, 1 / n) - 1;
}

export function fundamentalCards(p: Position, th: Thesis | undefined): FundCard[] {
  const f: ThesisFundamentals = th?.fundamentals || {};
  const s: ThesisSafety = th?.safety || {};
  const cur = f.currency || s.currency;
  const posCur = p.cat === "USD" ? "USD" : "EUR";
  // Price-based ratios need the amounts in the quote's currency.
  const price = num(p.cv) != null && p.cv > 0 && (!cur || cur === posCur) ? p.cv : null;
  const big = (v: number | null | undefined) => (num(v) != null ? bigMoney(v as number, cur) : null);
  const share = (v: number | null | undefined) => (num(v) != null ? money(v as number, cur) : null);
  const P = (v: number | null | undefined, d = 1) => (num(v) != null ? pct(v as number, d) : null);
  const X = (v: number | null | undefined, d = 1) => (num(v) != null ? times(v as number, d) : null);
  const growthSubs = (hist: Record<string, number> | undefined): FundSub[] =>
    ([10, 5, 1] as const).map((n) => {
      const g = cagr(hist, n);
      return { label: n === 1 ? "1 Ano (YoY)" : n + " Anos", value: g == null ? null : signedPct(g), tone: g == null ? undefined : g >= 0 ? "pos" : "neg" };
    });
  const lastOf = (hist: Record<string, number> | undefined) => {
    const ys = Object.keys(hist || {}).filter((y) => num(hist?.[y]) != null).sort();
    return ys.length ? (hist as Record<string, number>)[ys[ys.length - 1]] : null;
  };

  const revenue = num(f.revenue) ?? lastOf(f.revenueHistory);
  const netIncome = num(f.netIncome) ?? lastOf(f.netIncomeHistory);
  const netMargin = revenue && netIncome != null ? netIncome / revenue : null;
  const totalDebt = num(f.totalDebt);
  const cash = num(f.cash);
  const netDebt = totalDebt != null && cash != null ? totalDebt - cash : null;
  const ebitda = num(f.ebitda);
  const equity = num(s.equity);
  const ocf = num(f.ocf);
  const capex = num(f.capex);
  const fcf = num(s.fcf) ?? (ocf != null && capex != null ? ocf - Math.abs(capex) : null);
  const mcap = num(s.marketCap);
  const eps = num(s.eps);
  const dps = num(s.dps);
  const fcfHist: Record<string, number> = hasData(s.fcfHistory)
    ? (s.fcfHistory as Record<string, number>)
    : Object.fromEntries(
        Object.keys(f.ocfHistory || {})
          .filter((y) => num(f.ocfHistory?.[y]) != null && num(f.capexHistory?.[y]) != null)
          .map((y) => [y, (f.ocfHistory as Record<string, number>)[y] - Math.abs((f.capexHistory as Record<string, number>)[y])]),
      );
  const dpsHist = Object.fromEntries(
    (th?.dividends?.history || []).filter((h) => !h.partial && num(h.dps) != null).map((h) => [String(h.year), h.dps as number]),
  );
  const beta = num(f.beta);
  const hi = num(f.week52High);
  const lo = num(f.week52Low);
  const shChg = num(f.sharesChange);
  const H = f.history || {};
  const metricHist = (k: string): Record<string, number> | undefined => {
    const own = H[k];
    if (hasData(own)) return own;
    return undefined;
  };
  const latest = (k: string) => lastOf(metricHist(k));
  // A value from the thesis's last-year fields, else the latest year of fundamentals.history.
  const pick = (v: number | null | undefined, k: string): number | null => num(v) ?? latest(k);
  // Growth subs from an amount history, else from the yearly growth rates.
  const growthOrRates = (hist: Record<string, number> | undefined, rateKey: string): FundSub[] => {
    if (hasData(hist)) return growthSubs(hist);
    const rates = metricHist(rateKey);
    return ([10, 5, 1] as const).map((n) => {
      const g = compoundRates(rates, n);
      return { label: n === 1 ? "1 Ano (YoY)" : n + " Anos", value: g == null ? null : signedPct(g), tone: g == null ? undefined : g >= 0 ? "pos" : "neg" };
    });
  };
  const netMarginV = netMargin ?? latest("netMargin");
  const opMargin = pick(f.operatingMargin, "operatingMargin");
  const roe = pick(f.roe, "roe");
  const roic = pick(f.roic, "roic");
  const epsG5 = cagr(s.epsHistory, 5) ?? compoundRates(metricHist("epsGrowth"), 5);
  const epsG1 = latest("epsGrowth");
  const buyback = latest("buybackYield");
  const dpsV = dps ?? lastOf(dpsHist);
  const fcfYield = fcf != null && mcap ? fcf / mcap : latest("fcfYield");

  const cards: FundCard[] = [
    {
      key: "revenue",
      title: "Receita total",
      value: big(revenue),
      badge: "LTM",
      subs: growthOrRates(f.revenueHistory, "revenueGrowth"),
      charts: hasData(f.revenueHistory) ? [{ title: "Evolução da receita", unit: "big", series: [{ name: "Receita", data: f.revenueHistory as Record<string, number> }] }] : [],
    },
    {
      key: "netIncome",
      title: "Lucro líquido",
      value: big(netIncome),
      badge: "LTM",
      tone: netIncome != null && netIncome < 0 ? "neg" : undefined,
      subs: growthOrRates(f.netIncomeHistory, "netIncomeGrowth"),
      charts: hasData(f.netIncomeHistory) ? [{ title: "Evolução do lucro líquido", unit: "big", series: [{ name: "Lucro líquido", data: f.netIncomeHistory as Record<string, number> }] }] : [],
    },
    {
      key: "margins",
      title: "Margens",
      value: P(netMarginV ?? opMargin),
      caption: netMarginV == null && opMargin != null ? "Margem operacional" : "Margem líquida",
      badge: "LTM",
      subs: [
        { label: "M. Bruta", value: P(pick(f.grossMargin, "grossMargin")) },
        { label: "M. Operacional", value: P(opMargin) },
        { label: "M. Líquida", value: P(netMarginV) },
      ],
    },
    {
      key: "efficiency",
      title: "Eficiência",
      value: P(roe ?? roic),
      caption: roe == null && roic != null ? "ROIC" : "ROE",
      subs: [
        { label: "ROA", value: P(pick(f.roa, "roa")) },
        { label: "ROCE", value: P(pick(f.roce, "roce")) },
        { label: roe == null && roic != null ? "ROE" : "ROIC", value: P(roe == null && roic != null ? null : roic) },
      ],
    },
    {
      key: "leverage",
      title: "Endividamento",
      value: netDebt != null && ebitda ? times(netDebt / ebitda) : X(latest("netDebtEbitda"), 2),
      caption: "Dívida líquida / EBITDA",
      badge: "LTM",
      subs: [
        { label: "Dívida / Equity", value: totalDebt != null && equity ? times(totalDebt / equity) : X(latest("debtEquity"), 2) },
        { label: "Dívida / FCF", value: totalDebt != null && fcf && fcf > 0 ? dec(totalDebt / fcf, 1) + " anos" : null },
      ],
    },
    {
      key: "solvency",
      title: "Solvabilidade",
      value: X(pick(f.interestCoverage, "interestCoverage")),
      caption: "Cobertura de juros",
      badge: "LTM",
      subs: [{ label: "Equity ratio", value: P(f.equityRatio) }],
    },
    {
      key: "liquidity",
      title: "Liquidez",
      value: X(pick(f.currentRatio, "currentRatio"), 2),
      caption: "Current ratio",
      badge: "LTM",
      tone: num(f.currentRatio) != null && (f.currentRatio as number) < 1 ? "warn" : undefined,
      subs: [
        { label: "Quick ratio", value: X(f.quickRatio, 2) },
        { label: "Caixa", value: big(cash) },
      ],
    },
    {
      key: "totalDebt",
      title: "Dívida total",
      value: big(totalDebt),
      badge: "LTM",
      subs: [
        { label: "Dívida / Equity", value: totalDebt != null && equity ? times(totalDebt / equity) : null },
        { label: "Dívida / EBITDA", value: totalDebt != null && ebitda ? times(totalDebt / ebitda) : null },
      ],
    },
    {
      key: "netDebt",
      title: "Dívida líquida",
      value: big(netDebt),
      badge: "LTM",
      tone: netDebt != null ? (netDebt > 0 ? "neg" : "pos") : undefined,
      subs: [
        { label: "Caixa", value: big(cash) },
        { label: "Dívida líq. / Capitalização", value: netDebt != null && mcap ? P(netDebt / mcap) : null },
      ],
    },
    {
      key: "cashFlow",
      title: "Fluxo de caixa",
      value: big(ocf),
      caption: "Cash flow operacional",
      badge: "LTM",
      subs: [
        { label: "CAPEX", value: capex != null ? big(Math.abs(capex)) : null },
        { label: "CAPEX / OCF", value: capex != null && ocf ? P(Math.abs(capex) / ocf) : null },
      ],
      charts:
        hasData(f.ocfHistory) || hasData(f.capexHistory)
          ? [{
              title: "Fluxo de caixa operacional vs. CAPEX",
              unit: "big",
              series: [
                { name: "Cash flow operacional (OCF)", data: f.ocfHistory || {} },
                { name: "Investimento em capital (CAPEX)", data: Object.fromEntries(Object.entries(f.capexHistory || {}).map(([y, v]) => [y, Math.abs(v)])) },
              ],
            }]
          : [],
    },
    {
      key: "fcf",
      title: "Free cash flow",
      value: fcf != null ? big(fcf) : P(fcfYield),
      caption: fcf == null && fcfYield != null ? "FCF yield" : "Fluxo de caixa livre",
      badge: "LTM",
      tone: fcf != null && fcf < 0 ? "neg" : undefined,
      subs: (() => {
        const sign = fcf ?? fcfYield;
        return [
          { label: "Estado FCF", value: sign == null ? null : sign > 0 ? "Gerador de caixa" : "Consome caixa", tone: sign == null ? undefined : sign > 0 ? "pos" : "neg" },
          { label: fcf == null && fcfYield != null ? "Métrica" : "FCF yield", value: fcf == null && fcfYield != null ? "FCF ÷ capitalização" : P(fcfYield, 1) },
        ];
      })(),
      charts: hasData(fcfHist) ? [{ title: "Evolução do free cash flow", unit: "big", series: [{ name: "Free cash flow", data: fcfHist }] }] : [],
    },
    {
      key: "eps",
      title: "EPS (lucro por acção)",
      value: eps != null ? share(eps) : epsG1 != null ? signedPct(epsG1) : null,
      caption: eps != null ? "EPS acumulado" : epsG1 != null ? "Crescimento do EPS (último ano)" : "EPS acumulado",
      tone: eps == null && epsG1 != null ? (epsG1 >= 0 ? "pos" : "neg") : undefined,
      badge: "TTM",
      subs: [
        { label: "Surpresa (últ. trim.)", value: num(f.epsSurprise) != null ? signedPct(f.epsSurprise as number, 2) : null, tone: num(f.epsSurprise) != null ? ((f.epsSurprise as number) >= 0 ? "pos" : "neg") : undefined },
        { label: "Crescimento 5 anos", value: epsG5 != null ? signedPct(epsG5) + "/ano" : null, tone: epsG5 != null ? (epsG5 >= 0 ? "pos" : "neg") : undefined },
      ],
      charts: hasData(s.epsHistory) ? [{ title: "Evolução do EPS", unit: "share", series: [{ name: "EPS", data: s.epsHistory as Record<string, number> }] }] : [],
    },
    {
      key: "shares",
      title: "Acções em circulação",
      value: num(f.sharesOutstanding) != null ? bigMoney(f.sharesOutstanding as number, "") : P(buyback),
      caption: num(f.sharesOutstanding) == null && buyback != null ? "Buyback yield" : "Total de acções",
      subs: (() => {
        // Share change: the stated one, else minus the buyback yield (buybacks shrink the count).
        const chg = shChg ?? (buyback != null ? -buyback : null);
        return [
          { label: "Variação histórica", value: shChg != null ? signedPct(shChg) : null, tone: shChg != null ? (shChg <= 0 ? "pos" : "neg") : undefined },
          { label: "Política", value: chg == null ? null : chg < -0.005 ? "Recompra (buyback)" : chg > 0.005 ? "Emissão (diluição)" : "Estável", tone: chg == null ? undefined : chg < -0.005 ? "pos" : chg > 0.005 ? "neg" : undefined },
        ];
      })(),
    },
    {
      key: "dividends",
      title: "Dividendos",
      value: share(dpsV),
      caption: "Por acção / ano",
      badge: "LTM",
      subs: (() => {
        const dy = dpsV != null && price ? dpsV / price : latest("dividendYield");
        const po = dps != null && eps && eps > 0 ? dps / eps : latest("payout");
        return [
          { label: "Dividend yield", value: P(dy, 2) },
          { label: "Payout ratio", value: P(po), tone: po != null && po > 0.75 ? "warn" : undefined },
        ];
      })(),
      charts: hasData(dpsHist) ? [{ title: "Dividendo por acção", unit: "share", series: [{ name: "Dividendo por acção", data: dpsHist }] }] : [],
    },
    {
      key: "multiples",
      title: "Múltiplos de valor",
      value: eps != null && price ? (eps > 0 ? times(price / eps, 2) : "n.d.") : X(latest("pe"), 2),
      caption: "P/E",
      badge: "TTM",
      subs: [
        { label: "EV/EBITDA", value: X(pick(f.evEbitda, "evEbitda"), 2) },
        { label: "PEG", value: X(f.peg, 2) },
        { label: "FCF yield", value: P(fcfYield, 2) },
      ],
    },
    {
      key: "holders",
      title: "Detenção accionista",
      value: P(f.institutionalPct),
      caption: "Institucional",
      subs: [{ label: "Insiders", value: P(f.insiderPct, 2) }],
    },
    {
      key: "market",
      title: "Perfil de mercado",
      value: beta != null ? dec(beta, 2) : null,
      caption: "Beta (risco)",
      info: "Quanto a acção se move com o mercado: 1 igual ao mercado, abaixo de 1 menos volátil, acima de 1 mais.",
      subs: [{ label: "Volatilidade", value: beta == null ? null : beta < 0.8 ? "Baixa" : beta <= 1.2 ? "Média" : "Alta", tone: beta == null ? undefined : beta < 0.8 ? "pos" : beta > 1.2 ? "warn" : undefined }],
    },
    {
      key: "price",
      title: "Avaliação de preço",
      value: num(p.cv) != null && p.cv > 0 ? money(p.cv, posCur) : null,
      caption: "Preço actual",
      subs: [
        { label: "Máx. 52 sem.", value: share(hi) },
        { label: "Mín. 52 sem.", value: share(lo) },
        { label: "Do máximo", value: hi && price ? signedPct(price / hi - 1) : null, tone: hi && price ? (price / hi - 1 < -0.2 ? "pos" : undefined) : undefined },
      ],
    },
  ];
  // Append the yearly metric charts to their cards.
  for (const [k, m] of Object.entries(FUND_METRICS)) {
    const data = metricHist(k);
    if (!hasData(data)) continue;
    const c = cards.find((x) => x.key === m.card);
    if (c) c.charts = [...(c.charts || []), { title: m.title, unit: m.unit, series: [{ name: m.title, data: data as Record<string, number> }] }];
  }
  return cards;
}
