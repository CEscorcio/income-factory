// Stock page "Financeiros": small charts by year, one per metric, from the thesis numbers
// (theses[t].fundamentals, .safety and .dividends, with the fetched Finnhub numbers under them).
// Pure: only what the thesis has; a metric with under two years is left out.
import type { Thesis, ThesisFundamentals, ThesisSafety } from '../types';
import type { FundChart } from './fundamentals';
import { bigMoney, dec, money, num, pct } from './safety';

export interface FinTile {
  key: string;
  title: string;
  /** Latest year's value, formatted, and that year. */
  value: string;
  year: string;
  /** Change vs the year before: growth for amounts, points for ratios. Sign gives the tone. */
  change: { text: string; up: boolean } | null;
  kind: 'bar' | 'line';
  /** One colour per series (CSS variables). */
  colors: string[];
  chart: FundChart;
}

const clean = (h: Record<string, number> | undefined): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [y, v] of Object.entries(h || {})) if (/^\d{4}$/.test(y) && num(v) != null) out[y] = v;
  return out;
};
const years = (h: Record<string, number>) => Object.keys(h).sort();

export function financialTiles(th: Thesis | undefined): FinTile[] {
  const f: ThesisFundamentals = th?.fundamentals || {};
  const s: ThesisSafety = th?.safety || {};
  const cur = f.currency || s.currency;
  const H = f.history || {};
  const fcf = clean(s.fcfHistory);
  if (!Object.keys(fcf).length) {
    const ocf = clean(f.ocfHistory),
      capex = clean(f.capexHistory);
    for (const y of Object.keys(ocf)) if (capex[y] != null) fcf[y] = ocf[y] - Math.abs(capex[y]);
  }
  const capexAbs = Object.fromEntries(Object.entries(clean(f.capexHistory)).map(([y, v]) => [y, Math.abs(v)]));
  const dps = clean(
    Object.fromEntries((th?.dividends?.history || []).filter((r) => r && !r.partial).map((r) => [String(r.year), r.dps as number])),
  );

  const fmt = (unit: FundChart['unit'], v: number) =>
    unit === "big" ? bigMoney(v, cur) : unit === "share" ? money(v, cur) : unit === "pct" ? pct(v, 1) : dec(v, 1) + "x";
  const tiles: FinTile[] = [];
  const add = (
    key: string,
    title: string,
    unit: FundChart['unit'],
    kind: FinTile['kind'],
    colors: string[],
    series: { name: string; data: Record<string, number> }[],
    /** For ratios a higher value is worse (debt): the change's tone flips. */
    lowerIsBetter = false,
  ) => {
    const main = series[0];
    const ys = years(main.data);
    if (ys.length < 2) return;
    const last = ys[ys.length - 1];
    const prev = ys[ys.length - 2];
    const v1 = main.data[last],
      v0 = main.data[prev];
    let change: FinTile['change'] = null;
    if (Number(last) - Number(prev) === 1) {
      if (unit === "pct") {
        const d = v1 - v0;
        change = { text: (d >= 0 ? "+" : "−") + dec(Math.abs(d) * 100, 1) + " p.p.", up: lowerIsBetter ? d <= 0 : d >= 0 };
      } else if (unit === "x") {
        const d = v1 - v0;
        change = { text: (d >= 0 ? "+" : "−") + dec(Math.abs(d), 1) + "x", up: lowerIsBetter ? d <= 0 : d >= 0 };
      } else if (v0 > 0 && v1 > 0) {
        const g = v1 / v0 - 1;
        change = { text: (g >= 0 ? "+" : "−") + pct(Math.abs(g), 1), up: lowerIsBetter ? g <= 0 : g >= 0 };
      }
    }
    tiles.push({
      key,
      title,
      value: fmt(unit, v1),
      year: last,
      change,
      kind,
      colors,
      chart: { title, unit, series: series.filter((x) => Object.keys(x.data).length) },
    });
  };
  add("revenue", "Receita", "big", "bar", ["var(--cat-aforro)"], [{ name: "Receita", data: clean(f.revenueHistory) }]);
  add("fcf", "Fluxo de caixa livre", "big", "bar", ["var(--blue)"], [{ name: "Fluxo de caixa livre", data: fcf }]);
  add("eps", "EPS", "share", "bar", ["var(--own-2)"], [{ name: "EPS", data: clean(s.epsHistory) }]);
  const gross = clean(H.grossMargin),
    op = clean(H.operatingMargin),
    net = clean(H.netMargin);
  const margins = [
    { name: "Margem operacional", data: op },
    { name: "Margem bruta", data: gross },
    { name: "Margem líquida", data: net },
  ].filter((x) => Object.keys(x.data).length);
  if (margins.length) add("margins", margins[0].name, "pct", "line", ["var(--own-5)", "var(--proj)", "var(--cat-ppr)"], margins);
  add("dps", "Dividendo por acção", "share", "bar", ["var(--own-6)"], [{ name: "Dividendo por acção", data: dps }]);
  add("capex", "CAPEX", "big", "bar", ["var(--cat-inv)"], [{ name: "CAPEX", data: capexAbs }]);
  add("roic", "ROIC", "pct", "line", ["var(--own-3)"], [{ name: "ROIC", data: clean(H.roic) }]);
  add("netDebt", "Dívida líquida / EBITDA", "x", "bar", ["var(--muted)"], [{ name: "Dívida líquida / EBITDA", data: clean(H.netDebtEbitda) }], true);
  return tiles;
}
