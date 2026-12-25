import type { CSSProperties } from 'react';
import { SCORE_MAX, SCORE_TIERS, scoreTier } from '../lib/scoring';
import type { AppData, Cat, Position, QualityItem } from '../types';

type MetricKey =
  | 'g1' | 'g3' | 'g5' | 'g10' | 'py' | 'dy' | 'chowder' | 'yoc' | 'buyback' | 'sy'
  | 'eps' | 'debt' | 'roic' | 'fcf' | 'revgr' | 'opmar';
type Metrics = Record<MetricKey, number | null | undefined>;
// A position with the values computed for the holdings table.
type PosRow = Position & {
  sc: number;
  _val: number;
  _cost: number;
  _pl: number;
  _plp: number;
  _peso: number;
  _inc: number;
  _yoc: number | null;
  _yld: number;
  _totalret: number;
  _irr: number | null;
};
import { useState, useMemo } from 'react';
import { StaleDot } from '../components/StaleDot';
import { DgCell } from '../components/metricColors';
import { MicroLabel, Shdr, TickerLink } from '../components/ui';
import { sy } from '../lib/charts';
import { closedInApp, cx, fn, fp, getAv, getSoldIncomeTotal, getSoldSummary, realizedSellsPL, sumYears } from '../lib/fifo';
import { buildPosMap, buildQualMap, getIncome, getQual, normTicker } from '../lib/portfolio';
import { priceFreshness } from '../lib/prices';
import { SoldPage } from './SoldPage';
import { TransactionsPage } from './TransactionsPage';
import { isBond, isStock } from '../lib/assets';
import { IRR_HELP, portfolioIrr, positionIrr } from '../lib/returns';
import { makeFxLookup } from '../lib/fx';

export function QualityScoreTable({ qual, pos }: Pick<AppData, 'qual' | 'pos'>) {
  const qualSorted = useMemo(() => [...qual].sort((a, b) => (b.sc || 0) - (a.sc || 0)), [qual]);
  const posMap = useMemo(() => buildPosMap(pos), [pos]);
  const sc2col = (sc: number) => scoreTier(sc).fg;
  const pct = (v: number | null | undefined) => (v != null ? (v >= 0 ? "+" : "") + (v * 100).toFixed(1).replace(".", ",") + "%" : "—");
  // Avg FCF Payout — only positions with active holdings and py data
  const activeTickers = new Set((pos || []).filter((p) => p.n > 0).map((p) => normTicker(p.t)));
  const pyVals = qualSorted
    .filter((q) => activeTickers.has(normTicker(q.t)) && q.py != null)
    .map((q) => q.py);
  const avgPy = pyVals.length > 0 ? pyVals.reduce((s: number, v) => s + (v ?? 0), 0) / pyVals.length : null;
  const pyCol =
    avgPy == null
      ? "var(--muted)"
      : avgPy > 1.0
        ? "var(--red)"
        : avgPy > 0.75
          ? "var(--tier-warn)"
          : avgPy > 0.5
            ? "var(--gold)"
            : "var(--green)";
  // Avg Score
  const scVals = qualSorted
    .filter((q) => activeTickers.has(normTicker(q.t)) && q.sc != null)
    .map((q) => q.sc);
  const avgSc = scVals.length > 0 ? scVals.reduce((s: number, v) => s + (v ?? 0), 0) / scVals.length : null;
  const scCol = avgSc == null ? "var(--muted)" : scoreTier(avgSc).fg;
  // Avg DivGr 1Y
  const g1Vals = qualSorted
    .filter((q) => activeTickers.has(normTicker(q.t)) && q.g1 != null)
    .map((q) => q.g1);
  const avgG1 = g1Vals.length > 0 ? g1Vals.reduce((s: number, v) => s + (v ?? 0), 0) / g1Vals.length : null;
  const g1Col =
    avgG1 == null
      ? "var(--muted)"
      : avgG1 >= 0.08
        ? "var(--green)"
        : avgG1 >= 0.04
          ? "var(--gold)"
          : avgG1 >= 0
            ? "var(--tier-warn)"
            : "var(--red)";
  // Avg DivGr 3Y
  const g3Vals = qualSorted
    .filter((q) => activeTickers.has(normTicker(q.t)) && q.g3 != null)
    .map((q) => q.g3);
  const avgG3 = g3Vals.length > 0 ? g3Vals.reduce((s: number, v) => s + (v ?? 0), 0) / g3Vals.length : null;
  const g3Col =
    avgG3 == null
      ? "var(--muted)"
      : avgG3 >= 0.08
        ? "var(--green)"
        : avgG3 >= 0.04
          ? "var(--gold)"
          : avgG3 >= 0
            ? "var(--tier-warn)"
            : "var(--red)";
  // Avg DivGr 5Y
  const g5Vals = qualSorted
    .filter((q) => activeTickers.has(normTicker(q.t)) && q.g5 != null)
    .map((q) => q.g5);
  const avgG5 = g5Vals.length > 0 ? g5Vals.reduce((s: number, v) => s + (v ?? 0), 0) / g5Vals.length : null;
  const g5Col =
    avgG5 == null
      ? "var(--muted)"
      : avgG5 >= 0.08
        ? "var(--green)"
        : avgG5 >= 0.04
          ? "var(--gold)"
          : avgG5 >= 0
            ? "var(--tier-warn)"
            : "var(--red)";
  // ── Table rows + per-column metrics (shared by body rows and the Média row) ──
  const tableRows = qualSorted.filter((q) => activeTickers.has(normTicker(q.t)));
  const yocOf = (q: QualityItem) => {
    const p = posMap[q.t] || posMap[normTicker(q.t)];
    const av = p ? getAv(p) : 0;
    return p && p.n > 0 && q.dy != null && q.dy > 0 && p.cv > 0 && av > 0 ? cx(p, q.dy).yoc : null;
  };
  const shYieldOf = (q: QualityItem) => (q.dy != null || q.buyback != null ? (q.dy || 0) + (q.buyback || 0) : null);
  // Chowder Rule = dividend yield + 5Y dividend growth (same definition used in the stock page / Analytics)
  const chowderOf = (q: QualityItem) => (q.dy != null && q.g5 != null ? q.dy + q.g5 : null);
  const METRIC_KEYS: MetricKey[] = [
    "g1",
    "g3",
    "g5",
    "g10",
    "py",
    "dy",
    "chowder",
    "yoc",
    "buyback",
    "sy",
    "eps",
    "debt",
    "roic",
    "fcf",
    "revgr",
    "opmar",
  ];
  const rowMetrics = (q: QualityItem): Metrics => ({
    g1: q.g1,
    g3: q.g3,
    g5: q.g5,
    g10: q.g10,
    py: q.py,
    dy: q.dy,
    chowder: chowderOf(q),
    yoc: yocOf(q),
    buyback: q.buyback,
    sy: shYieldOf(q),
    eps: q.eps,
    debt: q.debt,
    roic: q.roic,
    fcf: q.fcf,
    revgr: q.revgr,
    opmar: q.opmar,
  });
  const metricRows = tableRows.map((q) => ({ q, m: rowMetrics(q) }));
  const meanOf = (vals: (number | null | undefined)[]) => {
    const v = vals.filter((x): x is number => x != null && !isNaN(x));
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const avgM = Object.fromEntries<number | null>(METRIC_KEYS.map((k) => [k, meanOf(metricRows.map((r) => r.m[k]))]));
  const avgScore = meanOf(tableRows.map((q) => q.sc));
  // Chowder tiers mirror the score bands in calcScore: ≤8 / 8-10 / 10-12 / 12-15 / >15
  const chowderTier = (v: number | null | undefined) => {
    if (v == null) return { bg: "", fg: "var(--muted)" };
    if (v <= 0.08) return { bg: "var(--bg-red)", fg: "var(--red)" };
    if (v <= 0.1) return { bg: "var(--bg-warn)", fg: "var(--tier-warn)" };
    if (v <= 0.12) return { bg: "var(--bg-ok)", fg: "var(--tier-ok)" };
    if (v <= 0.15) return { bg: "var(--bg-green)", fg: "var(--green-soft)" };
    return { bg: "var(--bg-green)", fg: "var(--green)" };
  };
  const badgeCell = (key: string, tier: { bg: string; fg: string }, text: string, title?: string) => (
    <td key={key} title={title}>
      <span
        style={{
          display: "inline-block",
          width: 64,
          textAlign: "right",
          fontSize: 13,
          fontFamily: "var(--mono)",
          fontWeight: 700,
          padding: "2px 4px",
          borderRadius: 6,
          background: tier.bg || undefined,
          color: tier.fg,
        }}
      >
        {text}
      </span>
    </td>
  );
  const chowderCell = (v: number | null | undefined) =>
    badgeCell(
      "chowder",
      chowderTier(v),
      v != null ? (v * 100).toFixed(1).replace(".", ",") + "%" : "—",
      v == null
        ? "Dados insuficientes"
        : v > 0.12
          ? "Acima de 12% — cumpre a Chowder Rule"
          : "12% ou abaixo — não cumpre a Chowder Rule",
    );
  // Yield tiers mirror the Shareholder Yield score bands in calcScore (<0.5 / 0.5-1.5 / 1.5-2.5 / 2.5-3.5 / 3.5-4.5 / 4.5-8 / >8)
  const yieldTier = (v: number | null | undefined) => {
    if (v == null) return { bg: "", fg: "var(--muted)" };
    if (v > 0.08) return { bg: "var(--bg-red)", fg: "var(--red)" };
    if (v >= 0.045) return { bg: "var(--bg-green)", fg: "var(--green)" };
    if (v >= 0.035) return { bg: "var(--bg-green)", fg: "var(--green-soft)" };
    if (v >= 0.025) return { bg: "var(--bg-ok)", fg: "var(--tier-ok)" };
    if (v >= 0.015) return { bg: "var(--bg-warn)", fg: "var(--tier-warn)" };
    if (v >= 0.005) return { bg: "var(--bg-red)", fg: "var(--red)" };
    return { bg: "var(--bg-red)", fg: "var(--red)" };
  };
  const yieldCell = (v: number | null | undefined) =>
    badgeCell(
      "dy",
      yieldTier(v),
      v != null ? (v * 100).toFixed(2).replace(".", ",") + "%" : "—",
      v == null
        ? "Dados insuficientes"
        : v > 0.08
          ? "Acima de 8% — atenção a possível yield trap"
          : "Escala do Shareholder Yield (score)",
    );
  const numCell = (key: string, color: string, text: string, extra?: CSSProperties) => (
    <td key={key} style={{ textAlign: "right", color, ...(extra || {}) }}>
      {text}
    </td>
  );
  // Cells after the Score column, in header order. `m` is one row's metrics (or the averages).
  const metricCells = (m: Partial<Metrics>) => {
    const yocCol =
      m.yoc == null
        ? "var(--muted)"
        : m.yoc < 0.02
          ? "var(--red)"
          : m.yoc < 0.03
            ? "var(--tier-warn)"
            : m.yoc < 0.06
              ? "var(--gold)"
              : "var(--green)";
    return [
      <DgCell key="g1" q={m} field="g1" />,
      <DgCell key="g3" q={m} field="g3" />,
      <DgCell key="g5" q={m} field="g5" />,
      <DgCell key="g10" q={m} field="g10" />,
      numCell(
        "py",
        m.py != null
          ? m.py >= 0.5 && m.py <= 0.8
            ? "var(--green)"
            : m.py > 0.8
              ? "var(--red)"
              : "var(--tier-ok)"
          : "var(--muted)",
        m.py != null ? (m.py * 100).toFixed(1).replace(".", ",") + "%" : "—",
      ),
      chowderCell(m.chowder),
      yieldCell(m.dy),
      numCell("yoc", yocCol, m.yoc != null ? (m.yoc * 100).toFixed(2).replace(".", ",") + "%" : "—"),
      badgeCell(
        "buyback",
        yieldTier(m.buyback),
        m.buyback != null ? (m.buyback * 100).toFixed(1).replace(".", ",") + "%" : "—",
        m.buyback == null
          ? "Dados insuficientes"
          : m.buyback > 0.08
            ? "Acima de 8% — valor invulgarmente alto"
            : "Escala do Shareholder Yield (score)",
      ),
      badgeCell(
        "sy",
        yieldTier(m.sy),
        m.sy != null ? (m.sy * 100).toFixed(1).replace(".", ",") + "%" : "—",
        m.sy == null
          ? "Dados insuficientes"
          : m.sy > 0.08
            ? "Acima de 8% — atenção a possível yield trap"
            : "Escala do Shareholder Yield (score)",
      ),
      numCell(
        "eps",
        m.eps != null
          ? m.eps >= 0.07
            ? "var(--green)"
            : m.eps >= 0.05
              ? "var(--green-soft)"
              : m.eps >= 0.02
                ? "var(--tier-ok)"
                : m.eps >= 0
                  ? "var(--tier-warn)"
                  : "var(--red)"
          : "var(--muted)",
        m.eps != null ? pct(m.eps) : "—",
      ),
      numCell(
        "debt",
        m.debt != null
          ? m.debt <= 1
            ? "var(--green)"
            : m.debt <= 2
              ? "var(--green-soft)"
              : m.debt <= 3
                ? "var(--tier-ok)"
                : m.debt <= 5
                  ? "var(--tier-warn)"
                  : "var(--red)"
          : "var(--muted)",
        m.debt != null ? m.debt.toFixed(1) + "x" : "—",
      ),
      numCell(
        "roic",
        m.roic != null
          ? m.roic >= 0.2
            ? "var(--green)"
            : m.roic >= 0.09
              ? "var(--gold)"
              : m.roic >= 0.02
                ? "var(--tier-warn)"
                : "var(--red)"
          : "var(--muted)",
        m.roic != null ? (m.roic * 100).toFixed(1).replace(".", ",") + "%" : "—",
        { fontWeight: 600 },
      ),
      numCell(
        "fcf",
        m.fcf != null
          ? m.fcf >= 0.08
            ? "var(--green)"
            : m.fcf >= 0.05
              ? "var(--tier-ok)"
              : m.fcf >= 0.03
                ? "var(--tier-warn)"
                : "var(--red)"
          : "var(--muted)",
        m.fcf != null ? (m.fcf * 100).toFixed(1).replace(".", ",") + "%" : "—",
        { fontWeight: 600 },
      ),
      numCell(
        "revgr",
        m.revgr != null
          ? m.revgr >= 0.12
            ? "var(--green)"
            : m.revgr >= 0.05
              ? "var(--tier-ok)"
              : m.revgr >= 0.02
                ? "var(--tier-warn)"
                : "var(--red)"
          : "var(--muted)",
        m.revgr != null ? (m.revgr * 100).toFixed(1).replace(".", ",") + "%" : "—",
        { fontWeight: 600 },
      ),
      numCell(
        "opmar",
        m.opmar != null
          ? m.opmar >= 0.3
            ? "var(--green)"
            : m.opmar >= 0.15
              ? "var(--tier-ok)"
              : m.opmar >= 0.05
                ? "var(--tier-warn)"
                : "var(--red)"
          : "var(--muted)",
        m.opmar != null ? (m.opmar * 100).toFixed(1).replace(".", ",") + "%" : "—",
        { fontWeight: 600 },
      ),
    ];
  };
  return (
    <div style={{ padding: "16px 0" }}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5 mb-4">
        <div className="kpi">
          <div className="kpi-label">Payout FCF médio</div>
          <div className="kpi-val" style={{ color: pyCol }}>
            {avgPy != null ? (avgPy * 100).toFixed(1).replace(".", ",") + "%" : "—"}
          </div>
          <div className="kpi-sub">{"<75% saudável · >100% insustentável"}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">Score médio</div>
          <div className="kpi-val" style={{ color: scCol }}>
            {avgSc != null ? avgSc.toFixed(1) : "—"}
          </div>
          <div className="kpi-sub">
            {scVals.length + " posições · máx. " + SCORE_MAX + " · ≥" + SCORE_TIERS[1].min + " forte"}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">CAGR médio do dividendo 1A</div>
          <div className="kpi-val" style={{ color: g1Col }}>
            {avgG1 != null ? (avgG1 >= 0 ? "+" : "") + (avgG1 * 100).toFixed(1).replace(".", ",") + "%" : "—"}
          </div>
          <div className="kpi-sub">
            {g1Vals.length + " posições · ≥8% excelente · ≥4% bom"}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">CAGR médio do dividendo 3A</div>
          <div className="kpi-val" style={{ color: g3Col }}>
            {avgG3 != null ? (avgG3 >= 0 ? "+" : "") + (avgG3 * 100).toFixed(1).replace(".", ",") + "%" : "—"}
          </div>
          <div className="kpi-sub">
            {g3Vals.length + " posições · ≥8% excelente · ≥4% bom"}
          </div>
        </div>
        <div className="kpi">
          <div className="kpi-label">CAGR médio do dividendo 5A</div>
          <div className="kpi-val" style={{ color: g5Col }}>
            {avgG5 != null ? (avgG5 >= 0 ? "+" : "") + (avgG5 * 100).toFixed(1).replace(".", ",") + "%" : "—"}
          </div>
          <div className="kpi-sub">
            {g5Vals.length + " posições · ≥8% excelente · ≥4% bom"}
          </div>
        </div>
      </div>
      <div className="card-table overflow-x-auto">
        <table>
          <thead>
            <tr>
              {
                // Headers of the right-aligned number columns are right-aligned too.
                [
                  "Ticker",
                  "Score",
                  "DivGr 1A",
                  "DivGr 3A",
                  "DivGr 5A",
                  "DivGr 10A",
                  "Payout %",
                  "Chowder",
                  "Yield%",
                  "YoC%",
                  "Buyback %",
                  "Sh.Yield%",
                  "EPS Gr%",
                  "Debt x",
                  "ROIC %",
                  "FCF %",
                  "Rev Gr%",
                  "Op Mar%",
                ].map((x) => (
                  <th
                    key={x}
                    style={
                      [
                        "Payout %",
                        "YoC%",
                        "EPS Gr%",
                        "Debt x",
                        "ROIC %",
                        "FCF %",
                        "Rev Gr%",
                        "Op Mar%",
                      ].includes(x)
                        ? { textAlign: "right" }
                        : undefined
                    }
                    title={
                      x === "Sh.Yield%"
                        ? "Shareholder Yield"
                        : x === "Chowder"
                          ? "Chowder Rule: Yield + DivGr 5A (>12% cumpre)"
                          : undefined
                    }
                  >
                    {x}
                  </th>
                ))
              }
            </tr>
          </thead>
          <tbody>
            {metricRows.map(({ q, m }) => {
              const sc = q.sc || 0;
              return (
                <tr key={q.t}>
                  <td className="font-semibold">
                    <TickerLink t={q.t} className="font-mono" />
                  </td>
                  <td>
                    <span className="badge" style={{ background: "var(--s2)", color: sc2col(sc) }}>
                      {sc}
                    </span>
                  </td>
                  {metricCells(m)}
                </tr>
              );
            })}
          </tbody>
          {metricRows.length > 0 && (
            <tfoot>
              <tr className="tfoot-total">
                <td className="font-semibold" title="Média das posições ativas com dados em cada coluna">
                  Média
                </td>
                <td>
                  {avgScore != null ? (
                    <span className="badge" style={{ background: "var(--s2)", color: sc2col(avgScore) }}>
                      {avgScore.toFixed(1)}
                    </span>
                  ) : (
                    "—"
                  )}
                </td>
                {metricCells(avgM)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
export function IncomeRecovery({ pos, income, qual, cfg }: Pick<AppData, 'pos' | 'income' | 'qual' | 'cfg'>) {
  const THIS_YEAR = new Date().getFullYear();
  const qualMap = useMemo(() => buildQualMap(qual || []), [qual]);
  const rows = useMemo(() => {
    return (pos || [])
      .filter(
        (p) => isStock(p) && (getQual(qualMap, p.t)?.dy || 0) > 0 && p.n > 0 && p.cv > 0 && getAv(p) > 0,
      )
      .map((p) => {
        const cost = p.n * getAv(p);
        const received = getIncome(income, p.t); // total historical dividends
        const annual = (getQual(qualMap, p.t)?.dy || 0) * p.n * p.cv; // dy × n × cv
        const pct = cost > 0 ? received / cost : 0;
        const remaining = Math.max(cost - received, 0);
        const yrs = annual > 0 ? remaining / annual : Infinity;
        const year = isFinite(yrs) ? Math.round(THIS_YEAR + yrs) : null;
        const s = p.cat === "USD" ? "$" : "€";
        return {
          t: p.t,
          name: p.name || p.t,
          cat: p.cat,
          s,
          cost,
          received,
          annual,
          pct,
          yrs,
          year,
          country: p.country || "",
        };
      })
      .sort((a, b) => b.pct - a.pct);
  }, [pos, income, qualMap]);
  // C9 FIX: convert all USD amounts to EUR before summing — previously mixed currencies directly
  const fx = cfg?.fxEurUsd || 1.08;
  const toE = (cat: Cat, v: number) => (cat === "USD" ? v / fx : v);
  const totCostAll = rows.reduce((s, r) => s + toE(r.cat, r.cost), 0);
  const totRecAll = rows.reduce((s, r) => s + toE(r.cat, r.received), 0);
  const totAnnAll = rows.reduce((s, r) => s + toE(r.cat, r.annual), 0);
  // Keep separate buckets for display only
  const totCostUSD = rows.reduce((s, r) => s + (r.cat === "USD" ? r.cost : 0), 0);
  const totCostEUR = rows.reduce((s, r) => s + (r.cat !== "USD" ? r.cost : 0), 0);
  const totRecUSD = rows.reduce((s, r) => s + (r.cat === "USD" ? r.received : 0), 0);
  const totRecEUR = rows.reduce((s, r) => s + (r.cat !== "USD" ? r.received : 0), 0);
  const totAnnUSD = rows.reduce((s, r) => s + (r.cat === "USD" ? r.annual : 0), 0);
  const totAnnEUR = rows.reduce((s, r) => s + (r.cat !== "USD" ? r.annual : 0), 0);
  const totPct = totCostAll > 0 ? totRecAll / totCostAll : 0;
  const totYrs = totAnnAll > 0 ? Math.max(totCostAll - totRecAll, 0) / totAnnAll : Infinity;
  return (
    <div className="card-sm" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <Shdr title="Recuperação do investimento" noRule={true} />
          <div style={{ fontSize: 12, color: "var(--muted)", maxWidth: 180, lineHeight: 1.5, marginTop: -8 }}>
            <span style={{ whiteSpace: "nowrap" }}>
              Quanto do investimento já foi recuperado via dividendos?
            </span>
          </div>
        </div>
        <div className="text-right">
          <div className="kpi-val go" style={{ justifyContent: "flex-end" }}>
            {isFinite(totYrs) ? totYrs.toFixed(1) : "—"}
          </div>
          <div style={{ fontSize: 11, color: "var(--muted)" }}>anos a ritmo actual</div>
        </div>
      </div>
      <div>
        <div
          style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 4 }}
        >
          {MicroLabel("Capital recuperado", { tag: "span", weight: 400 })}
          <span style={{ fontSize: 13, fontWeight: 700, color: "var(--blue)" }}>
            {(totPct * 100).toFixed(1).replace(".", ",") + "%"}
          </span>
        </div>
        <div style={{ height: 8, background: "var(--s2)", borderRadius: 6, overflow: "hidden" }}>
          <div
            style={{
              height: "100%",
              width: Math.min(totPct, 1) * 100 + "%",
              background: "linear-gradient(90deg,#2563eb,var(--blue))",
              borderRadius: 6,
              transition: "width .6s",
            }}
          />
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {totCostUSD > 0 && (
          <div style={{ background: "var(--s2)", borderRadius: 6, padding: "8px 10px" }}>
            {MicroLabel("USD — Investido / Recebido / Ritmo", { weight: 400, mb: 2 })}
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--blue)" }}>
              {"$" + fn(totCostUSD) + " · $" + fn(totRecUSD) + " · $" + fn(totAnnUSD) + "/ano"}
            </div>
          </div>
        )}
        {totCostEUR > 0 && (
          <div style={{ background: "var(--s2)", borderRadius: 6, padding: "8px 10px" }}>
            {MicroLabel("EUR — Investido / Recebido / Ritmo", { weight: 400, mb: 2 })}
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--green)" }}>
              {"€" + fn(totCostEUR) + " · €" + fn(totRecEUR) + " · €" + fn(totAnnEUR) + "/ano"}
            </div>
          </div>
        )}
      </div>
      <div style={{ paddingTop: 8, overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr className="border-b border-[var(--border)]">
              {["Ticker", "Investido", "Recebido", "/ano", "", "Rec%", "~Ano"].map((x) => (
                <th
                  key={x}
                  style={{
                    padding: "3px 4px",
                    textAlign: x === "Ticker" || x === "" ? "left" : "right",
                    color: "var(--muted)",
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: ".06em",
                    textTransform: "uppercase",
                  }}
                >
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.t} className="border-b border-[var(--border)]">
                <td style={{ padding: "5px 4px", color: "var(--text)", whiteSpace: "nowrap" }}>
                  <TickerLink t={r.t} style={{ fontWeight: 600 }} />
                </td>
                <td style={{ padding: "5px 4px", textAlign: "right", color: "var(--muted)" }}>
                  {r.s + fn(r.cost, 0)}
                </td>
                <td style={{ padding: "5px 4px", textAlign: "right", color: "var(--green)" }}>
                  {r.received > 0 ? r.s + fn(r.received) : "—"}
                </td>
                <td style={{ padding: "5px 4px", textAlign: "right", color: "var(--blue)" }}>
                  {r.s + fn(r.annual, 0)}
                </td>
                <td style={{ padding: "5px 8px", width: 80 }}>
                  <div
                    style={{
                      height: 5,
                      background: "var(--s2)",
                      borderRadius: 6,
                      overflow: "hidden",
                      minWidth: 60,
                    }}
                  >
                    <div
                      style={{
                        height: "100%",
                        width: Math.min(r.pct, 1) * 100 + "%",
                        background:
                          r.pct >= 0.5 ? "var(--green)" : r.pct >= 0.2 ? "var(--gold)" : "var(--blue)",
                        borderRadius: 6,
                      }}
                    />
                  </div>
                </td>
                <td
                  style={{
                    padding: "5px 4px",
                    textAlign: "right",
                    fontWeight: 700,
                    color: r.pct >= 0.5 ? "var(--green)" : r.pct >= 0.2 ? "var(--gold)" : "var(--muted)",
                  }}
                >
                  {(r.pct * 100).toFixed(1).replace(".", ",") + "%"}
                </td>
                <td style={{ padding: "5px 4px", textAlign: "right", color: "var(--muted)" }}>
                  {r.year ? "~" + r.year : "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
export function Port({
  pos,
  setPos,
  income,
  qual,
  setQual,
  cfg,
  sold,
  setSold,
}: Pick<AppData, 'pos' | 'setPos' | 'income' | 'qual' | 'setQual' | 'cfg' | 'sold' | 'setSold'>) {
  const qualMap = useMemo(() => buildQualMap(qual || []), [qual]);
  // Total histórico recebido por ticker (soma de todos os anos no income tracker)
  const histIncome = useMemo(
    () => Object.fromEntries(pos.map((p) => [p.t, getIncome(income, p.t)])),
    [pos, income],
  );
  const [flt, setFlt] = useState("TODAS");
  const bondCount = pos.filter((p) => p.n > 0 && isBond(p)).length;
  // The Bonds card shows its positions' currency; with bonds in both currencies the sum is mixed, as for "all".
  const bondCat = pos.some((p) => isBond(p) && p.cat === "USD") ? "USD" : "EUR";
  const [sf, setSf] = useState("sc");
  const [sd, setSd] = useState("desc");
  const [portTab, setPortTab] = useState("posicoes");
  const tots = useMemo(() => {
    const r = pos.reduce(
      (
        a: {
          USD: { v: number; c: number };
          EUR: { v: number; c: number };
          ETF: { v: number; c: number };
          BOND: { v: number; c: number };
          all: number;
        },
        p,
      ) => {
        const x = cx(p);
        const k = isBond(p) ? "BOND" : p.cat;
        a[k].v += x.val;
        a[k].c += x.cost;
        a.all += x.val;
        return a;
      },
      { USD: { v: 0, c: 0 }, EUR: { v: 0, c: 0 }, ETF: { v: 0, c: 0 }, BOND: { v: 0, c: 0 }, all: 0 },
    );
    return r;
  }, [pos]);
  const filtered = useMemo(() => {
    let arr;
    if (flt === "TODAS") arr = pos;
    else if (flt === "BOND") arr = pos.filter((p) => isBond(p));
    else arr = pos.filter((p) => p.cat === flt && !isBond(p));
    // attach computed fields for sorting
    const fxl = makeFxLookup(cfg);
    const withCalc = arr.map((p): PosRow => {
      const q = getQual(qualMap, p.t);
      const c = cx(p, q?.dy);
      const hi = histIncome[normTicker(p.t)] || histIncome[p.t] || 0;
      const qsc = q?.sc ?? 0;
      const av = getAv(p);
      const autoYoc = (q?.dy ?? 0) > 0 && p.cv > 0 && av > 0 ? c.yoc : null;
      return {
        ...p,
        av,
        sc: qsc,
        _val: c.val,
        _cost: c.cost,
        _pl: c.pl,
        _plp: c.plp,
        _peso: c.val / tots.all,
        _inc: hi || c.inc,
        _yoc: autoYoc,
        _yld: q?.dy || c.yld,
        _totalret: c.pl + hi,
        _irr: positionIrr(p, cfg, p.n > 0, fxl),
      };
    });
    const keyMap: Record<string, string> = {
      ticker: "t",
      sector: "sec",
      qtd: "n",
      pmed: "av",
      patu: "cv",
      custo: "_cost",
      valor: "_val",
      pl: "_pl",
      plp: "_plp",
      sc: "sc",
      peso: "_peso",
      income: "_inc",
      yoc: "_yoc",
      yield: "_yld",
      yoc_sort: "_yoc",
      total_return: "_totalret",
      irr: "_irr",
    };
    const k = keyMap[sf] || "_peso";
    return withCalc.sort((a, b) => {
      const va = (a as unknown as Record<string, number | string | null>)[k] ?? -Infinity,
        vb = (b as unknown as Record<string, number | string | null>)[k] ?? -Infinity;
      if (typeof va === "string" || typeof vb === "string")
        return sd === "asc" ? String(va).localeCompare(String(vb)) : String(vb).localeCompare(String(va));
      return sd === "asc" ? va - vb : vb - va;
    });
  }, [pos, flt, sf, sd, tots, qualMap, histIncome, cfg]);
  /* -- Totals / averages row for the table below (follows the active filter) --
       Money columns are summed; with 'Todas'/'EUR'/'ETF' the USD positions are converted to EUR
       (cfg.fxEurUsd), with the 'USD' filter everything stays in $. Score, Yield and YoC are
       simple averages over the positions that have a value. */
  const holdTotals = useMemo(() => {
    const fx = cfg?.fxEurUsd || 1.08;
    const inUsd = flt === "USD";
    const conv = (p: Position, v: number) => (!inUsd && p.cat === "USD" ? v / fx : v);
    let cost = 0,
      val = 0,
      pl = 0,
      totRet = 0,
      peso = 0;
    const scs: number[] = [];
    // Yield and YoC weighted like the Dashboard: annual income ÷ value (yield) and ÷ cost (YoC), in EUR.
    let incV = 0,
      valY = 0,
      incC = 0,
      costY = 0;
    filtered.forEach((p) => {
      const q = getQual(qualMap, p.t);
      const c = cx(p, q?.dy);
      const dy = q?.dy || 0;
      const yld = dy > 0 && p.cv > 0 ? dy : c.yld;
      const yoc = dy > 0 && p.cv > 0 && (p.av || 0) > 0 ? c.yoc : null;
      cost += conv(p, c.cost);
      val += conv(p, c.val);
      pl += conv(p, c.pl);
      totRet += conv(p, p._totalret);
      peso += c.val / tots.all;
      if (q && q.sc != null) scs.push(q.sc);
      const fxW = cfg?.fxEurUsd || 1.08,
        w = (v: number) => (p.cat === "USD" ? v / fxW : v);
      if (yld > 0 && p.cv > 0 && p.n > 0) {
        incV += w(yld * p.cv * p.n);
        valY += w(p.cv * p.n);
      }
      if (yoc != null && yoc > 0 && (p.av || 0) > 0 && p.n > 0) {
        incC += w(yoc * (p.av || 0) * p.n);
        costY += w((p.av || 0) * p.n);
      }
    });
    const avg = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
    return {
      n: filtered.length,
      sym: inUsd ? "$" : "€",
      cost,
      val,
      pl,
      plp: cost > 0 ? pl / cost : null,
      peso,
      totRet,
      sc: avg(scs),
      yld: valY > 0 ? incV / valY : null,
      yoc: costY > 0 ? incC / costY : null,
      mixed: flt === "TODAS" && filtered.some((p) => p.cat === "USD"),
    };
  }, [filtered, flt, qualMap, tots, cfg]);
  /* ── P/L summary cards ── */
  const plSummary = useMemo(() => {
    const fx = cfg?.fxEurUsd || 1.08;
    const toE = (p: Position, v: number) => (p.cat === "USD" ? v / fx : v);
    // H2 FIX: convert USD P&L to EUR before summing — previously summed raw mixed currencies
    const unrealized = (tots.USD.v - tots.USD.c) / fx + (tots.EUR.v - tots.EUR.c) + (tots.ETF.v - tots.ETF.c);
    // H3 FIX: use fifoEngine realPL per sell — raw buy/sell totals bypassed FIFO and overstated cost for partial exits
    // Closed positions from the file (sold) plus every sell recorded on active positions
    // (partial exits and positions sold in full in the app), as on the Tax page.
    const realizedTrades =
      (sold || []).reduce((s, p) => s + toE(p, getSoldSummary(p).pl), 0) +
      (pos || []).reduce((s, p) => s + toE(p, realizedSellsPL(p)), 0);
    // Dividend income: closed positions (divByYear) + open positions (income tracker) — all cash already received
    const incomeClosed = (sold || []).reduce((s, p) => s + toE(p, getSoldIncomeTotal(p)), 0);
    // Bonds redeemed in the app stay in pos (n = 0); their coupons live in interestByYear.
    const incomeOpen = (pos || []).reduce((s, p) => s + toE(p, getIncome(income, p.t) + sumYears(p.interestByYear)), 0);
    const realizedIncome = incomeClosed + incomeOpen;
    const realized = realizedTrades + realizedIncome;
    return { unrealized, realized, total: unrealized + realized };
  }, [tots, sold, pos, income, cfg]);
  const ts = (f: string) => {
    if (sf === f) setSd((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSf(f);
      setSd("desc");
    }
  };
  const SA = (f: string) => (sf === f ? (sd === "desc" ? " ↓" : " ↑") : "");
  const TH = ({ f, label, align, title }: { f: string; label: string; align?: 'left' | 'right' | 'center'; title?: string }) => (
    <th
      className="srt cursor-pointer hover:text-slate-200"
      style={align ? { textAlign: align } : {}}
      onClick={() => ts(f)}
      title={title}
    >
      {label + SA(f)}
    </th>
  );
  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 mb-4">
        {[
          { label: "P&L total", value: plSummary.total, sub: "Desde o início", icon: null },
          { label: "P&L não realizado", value: plSummary.unrealized, sub: "Posições abertas", icon: null },
          {
            label: "Ganhos realizados",
            value: plSummary.realized,
            sub: "Vendas (FIFO) + dividendos e juros recebidos",
            icon: null,
          },
        ]
          .map(({ label, value, sub, icon }) => {
            const pos2 = value >= 0;
            const col = pos2 ? "var(--green)" : "var(--red)";
            const sign = pos2 ? "+" : "-";
            return (
              <div
                key={label}
                className="kpi kpi-gr"
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 6,
                  }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      letterSpacing: ".06em",
                      textTransform: "uppercase",
                      color: "var(--muted)",
                    }}
                  >
                    {label}
                  </span>
                  <span style={{ fontSize: 13 }}>{icon}</span>
                </div>
                <div className="kpi-val" style={{ color: col }}>
                  {sign +
                    "€" +
                    fn(Math.abs(value))}
                </div>
                <div className="kpi-sub">{sub}</div>
              </div>
            );
          })
          .concat([
            /* 4th card — position counter */
            (() => {
              const activeCount = (pos || []).filter((p) => p.n > 0).length;
              return (
                <div
                  key="positions"
                  className="kpi kpi-gr"
                >
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      marginBottom: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        letterSpacing: ".06em",
                        textTransform: "uppercase",
                        color: "var(--muted)",
                      }}
                    >
                      Posições
                    </span>
                    <span style={{ fontSize: 13 }}>{""}</span>
                  </div>
                  <div className="kpi-val" style={{ color: "var(--blue)" }}>{activeCount}</div>
                  <div className="kpi-sub">
                    {(pos || []).filter((p) => p.n > 0 && isStock(p) && !(p.sec || "").startsWith("ETF"))
                      .length +
                      " Stocks · " +
                      (pos || []).filter(
                        (p) => p.n > 0 && !isBond(p) && (p.cat === "ETF" || (p.sec || "").startsWith("ETF")),
                      ).length +
                      " ETFs" +
                      (bondCount ? " · " + bondCount + (bondCount === 1 ? " Bond" : " Bonds") : "")}
                  </div>
                </div>
              );
            })(),
          ])}
      </div>
      <div className="flex flex-wrap gap-2 mb-4 border-b border-[var(--border)] pb-3">
        {[
          ["posicoes", "Abertas", pos.filter((p) => p.n > 0).length],
          ["vendidas", "Fechadas", (sold || []).length + closedInApp(pos).length],
          ["operacoes", "Transacções", [...pos, ...(sold || [])].reduce((n, p) => n + (p.transactions?.length || 0), 0)],
          ["qualidade", "Quality Score", null],
        ].map(([id, label, n]) => (
          <button key={id as string} className={"fb" + (portTab === id ? " on" : "")} onClick={() => setPortTab(id as string)}>
            {label}
            {n != null && <span style={{ marginLeft: 6, opacity: 0.7 }}>{n}</span>}
          </button>
        ))}
      </div>
      {
        /* ── Posições tab ── */
        portTab === "posicoes" && (
          <div>
            <div className={"grid grid-cols-1 gap-3 mb-4 " + (bondCount ? "sm:grid-cols-5" : "sm:grid-cols-4")}>
              {(["USD", "EUR", "ETF", "BOND"] as const).filter((cat) => cat !== "BOND" || bondCount > 0).map((cat) => {
                const t = tots[cat];
                const pl = t.v - t.c;
                const plp = t.c > 0 ? pl / t.c : 0;
                const s = cat === "BOND" ? sy(bondCat) : sy(cat);
                const col = pl >= 0 ? "var(--green)" : "var(--red)";
                return (
                  <div
                    key={cat}
                    className="kpi kpi-gr"
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          letterSpacing: ".06em",
                          textTransform: "uppercase",
                          color: "var(--muted)",
                        }}
                      >
                        {cat === "ETF" ? "€ ETFs" : cat === "BOND" ? `${s} Bonds` : `${s} ${cat} Stocks`}
                      </span>
                      <span
                        title="Peso na carteira (mesma base da coluna Exposure)"
                        style={{ fontSize: 13, fontWeight: 700, color: "var(--muted)" }}
                      >
                        {tots.all > 0 ? ((t.v / tots.all) * 100).toFixed(1).replace(".", ",") + "%" : "—"}
                      </span>
                    </div>
                    <div className="kpi-val">{s + fn(t.v)}</div>
                    <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 4 }}>
                      <span style={{ fontSize: 14, fontWeight: 700, color: col }}>{fp(plp)}</span>
                      <span className="text-[10px] text-[var(--muted)]">
                        {(pl >= 0 ? "+" : "-") + s + fn(Math.abs(pl))}
                      </span>
                    </div>
                  </div>
                );
              })}
              {(() => {
                const etfTer = cfg?.etfTer || {};
                const etfPos = (pos || []).filter((p) => p.cat === "ETF" && p.n > 0 && p.cv > 0);
                const totalCost = etfPos.reduce((s, p) => s + p.n * p.cv * (etfTer[p.t] || 0), 0);
                const totalVal = etfPos.reduce((s, p) => s + p.n * p.cv, 0);
                const avgTer = totalVal > 0 ? totalCost / totalVal : 0;
                return (
                  <div
                    key="ter"
                    className="kpi kpi-gr"
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          letterSpacing: ".06em",
                          textTransform: "uppercase",
                          color: "var(--muted)",
                        }}
                      >
                        € Custo TER — ETFs / ano
                      </span>
                    </div>
                    <div style={{ fontSize: 22, fontWeight: 700, color: "var(--red)" }}>
                      {totalCost > 0 ? "-€" + fn(totalCost) : "—"}
                    </div>
                    <div className="kpi-sub">
                      {"TER médio " +
                        (avgTer * 100).toFixed(3).replace(".", ",") +
                        "%" +
                        "  ·  -€" +
                        fn(totalCost / 12) +
                        "/mês"}
                    </div>
                  </div>
                );
              })()}
            </div>
            <div className="flex gap-2 mb-3.5 flex-wrap items-center">
              {["TODAS", "USD", "EUR", "ETF", ...(bondCount ? ["BOND"] : [])].map((f) => (
                <button key={f} className={"fb" + (flt === f ? " on" : "")} onClick={() => setFlt(f)}>
                  {f === "TODAS" ? "Todas" : f === "BOND" ? "Bonds" : f}
                </button>
              ))}
            </div>
            <div className="card-table overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <TH f="ticker" label="Ticker" align="left" />
                    <TH f="sc" label="Score" />
                    <TH f="pmed" label="P.Médio" />
                    <TH f="patu" label="Preço Actual" />
                    <TH f="custo" label="Custo" />
                    <TH f="valor" label="Valor" />
                    <TH f="pl" label="P&L" />
                    <TH f="plp" label="P&L%" />
                    <TH f="total_return" label="P&L+Div" />
                    <TH f="irr" label="IRR" title={IRR_HELP} />
                    <TH f="yield" label="Yield" />
                    <TH f="yoc" label="YoC" />
                    <TH f="peso" label="Exposição" />
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((p) => {
                    const _q = getQual(qualMap, p.t);
                    const c = cx(p, _q?.dy);
                    const s = sy(p.cat);
                    const _sc = _q ? _q.sc : null;
                    const _tier = _sc != null ? scoreTier(_sc) : null;
                    // Auto-compute YoC and Yield from position data
                    const _dy = _q?.dy || 0;
                    const _yld = _dy > 0 && p.cv > 0 ? _dy : c.yld;
                    const _yoc = _dy > 0 && p.cv > 0 && (p.av || 0) > 0 ? c.yoc : null;
                    return (
                      <tr key={p.id || p.t}>
                        <td className="font-mono">
                          <TickerLink t={p.t} />
                        </td>
                        <td style={{ whiteSpace: "nowrap", color: _tier?.fg, fontWeight: 700 }} title={_tier ? _tier.label + " · " + _tier.action : undefined}>{_sc != null ? _sc : "—"}</td>
                        <td className="mono-sm-muted">{p.av != null ? s + fn(p.av) : "—"}</td>
                        <td className="mono-sm" title={priceFreshness(p).title}>
                          {p.cv != null ? s + fn(p.cv) : "—"}
                          <StaleDot p={p} />
                        </td>
                        <td className="text-muted">{s + fn(c.cost)}</td>
                        <td>{s + fn(c.val)}</td>
                        <td style={{ color: c.pl >= 0 ? "var(--green)" : "var(--red)" }}>
                          {(c.pl >= 0 ? "+" : "-") + s + fn(Math.abs(c.pl))}
                        </td>
                        <td style={{ color: c.plp >= 0 ? "var(--green)" : "var(--red)" }}>{fp(c.plp)}</td>
                        <td
                          style={{
                            color:
                              c.pl + (histIncome[normTicker(p.t)] || histIncome[p.t] || 0) >= 0
                                ? "var(--green)"
                                : "var(--red)",
                          }}
                        >
                          {(() => {
                            const total = c.pl + (histIncome[normTicker(p.t)] || histIncome[p.t] || 0);
                            return (total >= 0 ? "+" : "-") + s + fn(Math.abs(total));
                          })()}
                        </td>
                        <td style={{ color: p._irr == null ? "var(--muted)" : p._irr >= 0 ? "var(--green)" : "var(--red)" }}>
                          {p._irr != null ? fp(p._irr) : "—"}
                        </td>
                        <td className="text-muted">{_yld > 0 ? fp(_yld) : "—"}</td>
                        <td className="text-muted">{_yoc != null && _yoc > 0 ? fp(_yoc) : "—"}</td>
                        <td className="text-[var(--muted)]">{fp(c.val / tots.all)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {filtered.length > 0 && (
                  <tfoot>
                    <tr className="tfoot-total">
                      <td
                        className="font-mono"
                        title={
                          "Total / média das " +
                          holdTotals.n +
                          " posições mostradas" +
                          (holdTotals.mixed ? " (USD convertido a EUR)" : "")
                        }
                      >
                        {"Total "}
                        <span className="text-[var(--muted)]" style={{ fontWeight: 500 }}>
                          {"(" + holdTotals.n + ")"}
                        </span>
                      </td>
                      <td style={{ whiteSpace: "nowrap" }} title="Média do score">
                        {holdTotals.sc != null ? "Ø " + holdTotals.sc.toFixed(0) : "—"}
                      </td>
                      <td />
                      <td />
                      <td className="text-muted">{holdTotals.sym + fn(holdTotals.cost)}</td>
                      <td>{holdTotals.sym + fn(holdTotals.val)}</td>
                      <td style={{ color: holdTotals.pl >= 0 ? "var(--green)" : "var(--red)" }}>
                        {(holdTotals.pl >= 0 ? "+" : "-") + holdTotals.sym + fn(Math.abs(holdTotals.pl))}
                      </td>
                      <td
                        style={{ color: (holdTotals.plp || 0) >= 0 ? "var(--green)" : "var(--red)" }}
                        title="P&L total / custo total"
                      >
                        {holdTotals.plp != null ? fp(holdTotals.plp) : "—"}
                      </td>
                      <td style={{ color: holdTotals.totRet >= 0 ? "var(--green)" : "var(--red)" }}>
                        {(holdTotals.totRet >= 0 ? "+" : "-") +
                          holdTotals.sym +
                          fn(Math.abs(holdTotals.totRet))}
                      </td>
                      {(() => {
                        const g = portfolioIrr(filtered, [], cfg).irr;
                        return (
                          <td
                            style={{ color: g == null ? "var(--muted)" : g >= 0 ? "var(--green)" : "var(--red)" }}
                            title="IRR das posições mostradas, juntas"
                          >
                            {g != null ? fp(g) : "—"}
                          </td>
                        );
                      })()}
                      <td
                        className="text-muted"
                        title="Média ponderada pelo valor: rendimento anual ÷ valor (em EUR)"
                      >
                        {holdTotals.yld != null ? "Ø " + fp(holdTotals.yld) : "—"}
                      </td>
                      <td
                        className="text-muted"
                        title="Média ponderada pelo custo: rendimento anual ÷ custo (em EUR), como no Dashboard"
                      >
                        {holdTotals.yoc != null ? "Ø " + fp(holdTotals.yoc) : "—"}
                      </td>
                      <td className="text-[var(--muted)]">{fp(holdTotals.peso)}</td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        )
      }
      {
        /* ── Vendidas tab ── */
        portTab === "vendidas" && <SoldPage sold={[...(sold || []), ...closedInApp(pos)]} setSold={setSold} cfg={cfg} />
      }
      {portTab === "operacoes" && (
        <TransactionsPage cfg={cfg} pos={pos} setPos={setPos} sold={sold} setSold={setSold} income={income} qual={qual} setQual={setQual} />
      )}
      {portTab === "qualidade" && <QualityScoreTable qual={qual} pos={pos} />}
    </div>
  );
}
export function ResetButton({ onReset }: { onReset: () => void }) {
  const [confirm, setConfirm] = useState(false);
  if (!confirm)
    return (
      <button
        onClick={() => setConfirm(true)}
        style={{
          padding: "6px 12px",
          borderRadius: 6,
          border: "1px solid var(--red)",
          background: "transparent",
          color: "var(--red)",
          fontSize: 13,
          cursor: "pointer",
          width: "100%",
        }}
      >
        Limpar todos os dados
      </button>
    );
  return (
    <div className="flex gap-1.5" style={{ flexWrap: "wrap" }}>
      <button
        onClick={async () => {
          setConfirm(false);
          await onReset();
        }}
        style={{
          flex: 1,
          padding: "6px 12px",
          borderRadius: 6,
          border: "1px solid var(--red)",
          background: "var(--red)",
          color: "#fff",
          fontSize: 13,
          cursor: "pointer",
          fontWeight: 700,
        }}
      >
        Confirmar — apagar tudo
      </button>
      <button
        onClick={() => setConfirm(false)}
        style={{
          padding: "6px 12px",
          borderRadius: 6,
          border: "1px solid var(--border)",
          background: "transparent",
          color: "var(--muted)",
          fontSize: 13,
          cursor: "pointer",
        }}
      >
        Cancelar
      </button>
    </div>
  );
}
