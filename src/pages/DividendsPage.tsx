import type { CSSProperties } from 'react';
import type { AppData, Position } from '../types';
import { useState, useMemo } from 'react';
import { BarChart } from '../components/BarChart';
import { DividendDatesButton } from '../components/DividendDatesButton';
import { DividendosEstPorPosicaoPie } from '../components/distribution';
import { ChowderRuleCard, DecelerationCard, DividendSummaryTable, GroupSection, positionEstAnnual } from '../components/dividendCards';
import { scoreTone } from '../components/teses';
import { Kpi, Shdr, TickerLink } from '../components/ui';
import { buildSoldByYear, computeDonutSlices } from '../lib/charts';
import { CUR_YEAR, YEARS } from '../lib/constants';
import { currencySymbol, fn, fp, getAv, getSoldDivTotal } from '../lib/fifo';
import { CHART_PALETTE, buildDividendCalendarData, buildQualMap, getIncome, getIncomeYear, getQual, hasDividend, mkTotals, normTicker } from '../lib/portfolio';
import { whtRateForCountry } from '../lib/tax';
import { IncomeRecovery } from './HoldingsPage';

export function DividendosPage({
  pos,
  income,
  qual,
  sold,
  cfg,
  setCfg,
  teses,
}: Pick<AppData, 'pos' | 'income' | 'qual' | 'sold' | 'cfg' | 'setCfg' | 'teses'>) {
  const [incTab, setIncTab] = useState("posicoes");
  const [incSortField, setIncSortField] = useState<string | number>("total");
  const [incSortDir, setIncSortDir] = useState<'asc' | 'desc'>("desc");
  // Per-ticker annual income (2025 = current year)
  // ── Qualidade state (moved from Qual page) ─────────────────────────────
  const qualMap = useMemo(() => buildQualMap(qual), [qual]);
  const stocks = useMemo(() => pos.filter((p) => hasDividend(p, qualMap, income)), [pos, qualMap, income]);
  // Precomputed USD/EUR splits used in KPIs and Row 0
  const stocksUSD_div = useMemo(() => stocks.filter((p) => p.cat === "USD"), [stocks]);
  const stocksEUR_div = useMemo(() => stocks.filter((p) => p.cat !== "USD"), [stocks]);
  // "Todas": active positions plus sold tickers no longer held, in one table.
  const allWithDiv = useMemo(() => {
    const held = new Set(stocks.map((p) => p.t));
    const closed: Position[] = [];
    const seen = new Set<string>();
    (sold || []).forEach((p) => {
      if (held.has(p.t) || seen.has(p.t)) return;
      if (!(getIncome(income, p.t) > 0)) return;
      seen.add(p.t);
      closed.push({ ...p, _closed: true });
    });
    return [...stocks, ...closed];
  }, [stocks, sold, income]);
  const allUSD_div = useMemo(() => allWithDiv.filter((p) => p.cat === "USD"), [allWithDiv]);
  const allEUR_div = useMemo(() => allWithDiv.filter((p) => p.cat !== "USD"), [allWithDiv]);
  // Per-ticker 2025 income for diversification donut + bars
  // Yield/Payout bars per ticker (USD stocks with quality data)
  const yieldBars = useMemo(() => {
    return stocks
      .map((p) => {
        const q = getQual(qualMap, p.t);
        const dy = q?.dy || 0;
        const yld = dy; // dy is already yield ratio
        const av = getAv(p);
        const yoc = av > 0 && p.cv > 0 && dy > 0 ? (dy * p.cv) / av : null; // YoC = yield × current price ÷ average cost
        const py = q?.py || null;
        return { t: p.t, yld, yoc, py, cat: p.cat };
      })
      .filter((x) => x.yld > 0)
      .sort((a, b) => b.yld - a.yld)
      .slice(0, 25);
  }, [stocks, qualMap]);
  // Colour palette for donut
  const [hov, setHov] = useState<string | null>(null);
  // Uses shared top-level svgArc utility
  /* Grand totals for the inception card — using divByYear for sold positions */
  const { grandTotalUSD, grandTotalEUR } = useMemo(() => {
    const tU = mkTotals(stocksUSD_div, income);
    const tE = mkTotals(stocksEUR_div, income);
    const soldDivUSD = (sold || [])
      .filter((p) => p.cat === "USD")
      .reduce(
        (s, p) =>
          s + (p.divByYear ? Object.values(p.divByYear).reduce((a, v) => a + (v || 0), 0) : p.div || 0),
        0,
      );
    const soldDivEUR = (sold || [])
      .filter((p) => p.cat !== "USD")
      .reduce(
        (s, p) =>
          s + (p.divByYear ? Object.values(p.divByYear).reduce((a, v) => a + (v || 0), 0) : p.div || 0),
        0,
      );
    const totalUSD = YEARS.reduce((s, y) => s + (tU[y] || 0), 0) + soldDivUSD;
    const totalEUR = YEARS.reduce((s, y) => s + (tE[y] || 0), 0) + soldDivEUR;
    return { grandTotalUSD: totalUSD, grandTotalEUR: totalEUR };
  }, [stocksUSD_div, stocksEUR_div, income, sold]);
  /* Sold positions split by currency for the dividend table */
  const soldWithDivUSD = useMemo(
    () => (sold || []).filter((p) => p.cat === "USD" && (p.divByYear || (p.div || 0) > 0)),
    [sold],
  );
  const soldWithDivEUR = useMemo(
    () => (sold || []).filter((p) => p.cat !== "USD" && (p.divByYear || (p.div || 0) > 0)),
    [sold],
  );
  const getSoldDivByYear_dp = (p: Position, y: number | string) => (p.divByYear && p.divByYear[y]) || 0;
  // Years to show as columns — derived from years that actually have dividend
  // data (income for active positions, divByYear for sold ones), not from the
  // earliest buy transaction. A position bought in 2022 but first paying a
  // dividend in 2023 no longer produces an empty, all-dashes 2022 column.
  // The current year is always included so the in-progress year stays visible.
  const yearsWithData = new Set([CUR_YEAR]);
  Object.values(income || {}).forEach((yr) => {
    Object.entries(yr || {}).forEach(([y, v]) => {
      if (v > 0) yearsWithData.add(Number(y));
    });
  });
  [...(pos || []), ...(sold || [])].forEach((p) => {
    Object.entries(p.divByYear || {}).forEach(([y, v]) => {
      if (v > 0) yearsWithData.add(Number(y));
    });
  });
  const DISP_YEARS = YEARS.filter((y) => yearsWithData.has(y));
  const GROWTH = 1 + (cfg?.divGrowth ?? 0.03); // same dividend-growth assumption used app-wide (cfg.divGrowth)
  const totSoldUSD_dp = useMemo(
    () =>
      Object.fromEntries(
        [...DISP_YEARS, "total"].map((y) =>
          y === "total"
            ? ["total", soldWithDivUSD.reduce((s, p) => s + getSoldDivTotal(p), 0)]
            : [y, soldWithDivUSD.reduce((s, p) => s + getSoldDivByYear_dp(p, y), 0)],
        ),
      ),
    [soldWithDivUSD, DISP_YEARS],
  );
  const totSoldEUR_dp = useMemo(
    () =>
      Object.fromEntries(
        [...DISP_YEARS, "total"].map((y) =>
          y === "total"
            ? ["total", soldWithDivEUR.reduce((s, p) => s + getSoldDivTotal(p), 0)]
            : [y, soldWithDivEUR.reduce((s, p) => s + getSoldDivByYear_dp(p, y), 0)],
        ),
      ),
    [soldWithDivEUR, DISP_YEARS],
  );
  return (
    <div>
      {
        /* ── Top cards: Total Dividends · Avg Yield · Div CAGR 1Y / 3Y / 5Y ── */
        (() => {
          const divStocks2 = stocks.filter(
            (p) => (getQual(qualMap, p.t)?.dy ?? 0) > 0 && p.n > 0 && p.cv > 0 && getAv(p) > 0,
          );
          const totDiv2 = divStocks2.reduce((s, p) => s + (getQual(qualMap, p.t)?.dy || 0) * p.cv * p.n, 0);
          const totVal2 = divStocks2.reduce((s, p) => s + p.cv * p.n, 0);
          const totCost2 = divStocks2.reduce((s, p) => s + getAv(p) * p.n, 0);
          const avgYld2 = totVal2 > 0 ? totDiv2 / totVal2 : 0;
          const avgYoc2 = totCost2 > 0 ? totDiv2 / totCost2 : 0;
          /* After tax (PT): foreign withholding is credited against the PT rate (cfg.taxRate),
           so each position loses max(WHT, PT rate) of its dividend. Same WHT source as Fiscalidade. */
          const ptRate = cfg?.taxRate ?? 0.28;
          const posCountry = cfg?.posCountry || {};
          const effRate = (p: Position) =>
            Math.max(
              ptRate,
              whtRateForCountry(cfg, p.country || posCountry[p.t] || posCountry[normTicker(p.t)] || "🌐"),
            );
          const totDivNet2 = divStocks2.reduce(
            (s, p) => s + (getQual(qualMap, p.t)?.dy || 0) * p.cv * p.n * (1 - effRate(p)),
            0,
          );
          const avgYldNet2 = totVal2 > 0 ? totDivNet2 / totVal2 : 0;
          const avgYocNet2 = totCost2 > 0 ? totDivNet2 / totCost2 : 0;
          /* CAGR calculations using yearly income totals */
          const sBy2 = buildSoldByYear(sold || []);
          const tU2 = mkTotals(stocksUSD_div, income);
          const tE2 = mkTotals(stocksEUR_div, income);
          const addS2 = (t: Record<string, number>, sb: Record<string, number>) => Object.fromEntries(YEARS.map((y) => [y, (t[y] || 0) + (sb[y] || 0)]));
          const tUf2 = addS2(tU2, sBy2.USD);
          const tEf2 = addS2(tE2, sBy2.EUR);
          const totByY = (y: string | number) => (tUf2[y] || 0) + (tEf2[y] || 0);
          /* use last COMPLETED year as baseline — skip current year if <80% of prev */
          const prevYearTotal = totByY(String(CUR_YEAR - 1));
          const curYearTotal = totByY(String(CUR_YEAR));
          const curYearComplete = prevYearTotal > 0 && curYearTotal >= prevYearTotal * 0.8;
          const latestY = curYearComplete
            ? YEARS.find((y) => totByY(y) > 0) || YEARS[0]
            : YEARS.find((y) => y < CUR_YEAR && totByY(y) > 0) || CUR_YEAR - 1; // M5 FIX: explicit year not YEARS[1] array index
          const prev1Y = YEARS[YEARS.indexOf(latestY) + 1] || null;
          const prev3YIdx = YEARS.indexOf(latestY) + 3;
          const prev3Yr = YEARS[prev3YIdx] || null;
          const latestV = totByY(latestY);
          const cagr1 = prev1Y && totByY(prev1Y) > 0 ? latestV / totByY(prev1Y) - 1 : null;
          const cagr3 =
            prev3Yr && totByY(prev3Yr) > 0 ? Math.pow(latestV / totByY(prev3Yr), 1 / 3) - 1 : null;
          const prev5Yr = YEARS[YEARS.indexOf(latestY) + 5] || null;
          const cagr5 =
            prev5Yr && totByY(prev5Yr) > 0 ? Math.pow(latestV / totByY(prev5Yr), 1 / 5) - 1 : null;
          return (
            <div className="grid-1-6 mb-4">
              <div
                className="gcol-span-2"
                style={{
                  background: "var(--surface)",
                  border: "1px solid var(--border)",
                  borderLeft: "3px solid var(--gold)",
                  borderRadius: 6,
                  padding: 16,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      letterSpacing: ".07em",
                      textTransform: "uppercase",
                      color: "var(--muted)",
                      marginBottom: 8,
                    }}
                  >
                    Total Dividends Received
                  </div>
                  <div style={{ display: "flex", gap: 20, alignItems: "baseline", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 26, fontWeight: 800, color: "var(--gold)" }}>
                      {"$" + fn(grandTotalUSD)}
                    </span>
                    <span style={{ fontSize: 26, fontWeight: 800, color: "var(--gold)" }}>
                      {"€" + fn(grandTotalEUR)}
                    </span>
                  </div>
                </div>
              </div>
              <Kpi
                label="Avg Yield"
                value={fp(avgYld2)}
                accent="bl"
                sub={[
                  <div key="yoc">{"Yield on Cost: " + fp(avgYoc2)}</div>,
                  <div
                    key="net"
                    title={
                      "Depois da retenção na fonte e do IRS em Portugal (" +
                      (ptRate * 100).toFixed(0) +
                      "%, com crédito da retenção)"
                    }
                  >
                    {"Yield After Tax: " + fp(avgYldNet2) + " · YoC: " + fp(avgYocNet2)}
                  </div>,
                ]}
              />
              {(
                [
                  ["1Y", cagr1, prev1Y],
                  ["3Y", cagr3, prev3Yr],
                  ["5Y", cagr5, prev5Yr],
                ] as const
              ).map(([k, v, base]) => (
                <Kpi
                  key={k}
                  label={k + " Div CAGR"}
                  value={v != null ? fp(v) : "—"}
                  accent="bl"
                  sub={
                    !base
                      ? "Dados insuficientes"
                      : v != null
                        ? latestY + " vs " + base
                        : "Sem dividendos registados em " + base
                  }
                />
              ))}
            </div>
          );
        })()
      }
      {
        /* ── Row 0: Bars, KPIs, CAGR from Income ── */
        (() => {
          const tU = mkTotals(stocksUSD_div, income);
          const tE = mkTotals(stocksEUR_div, income);
          // Add SOLD dividends per year using shared buildSoldByYear
          const sBy = buildSoldByYear(sold);
          const addSold = (tot: Record<string, number>, soldByYear: Record<string, number>) =>
            Object.fromEntries(YEARS.map((y) => [y, (tot[y] || 0) + (soldByYear[y] || 0)]));
          const tUf = {
            ...addSold(tU, sBy.USD),
            total: YEARS.reduce((s, y) => s + (tU[y] || 0) + (sBy.USD[y] || 0), 0),
          };
          const tEf = {
            ...addSold(tE, sBy.EUR),
            total: YEARS.reduce((s, y) => s + (tE[y] || 0) + (sBy.EUR[y] || 0), 0),
          };
          // Current-year full estimate (same formula as homepage PADI card) — used to
          // show a light "projected remainder" segment on top of the current year's bar
          const estUSD = (pos || [])
            .filter((p) => p.cat === "USD" && p.n > 0 && p.cv > 0)
            .reduce((s, p) => {
              const dy = getQual(qualMap, p.t)?.dy || 0;
              return s + (dy > 0 ? dy * p.n * p.cv : 0);
            }, 0);
          const estEUR = (pos || [])
            .filter((p) => p.cat !== "USD" && p.n > 0 && p.cv > 0)
            .reduce((s, p) => {
              const dy = getQual(qualMap, p.t)?.dy || 0;
              return s + (dy > 0 ? dy * p.n * p.cv : 0);
            }, 0);
          return (
            <div className="mb-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-3">
                <div className="card-sm px-5">
                  <BarChart
                    tots={tUf}
                    color="var(--blue)"
                    label={
                      "USD — Evolução Anual (incl. posições fechadas) · Total recebido $" + fn(tUf.total, 0)
                    }
                    sm="$"
                    estTotal={estUSD}
                    growth={1 + (cfg?.divGrowth ?? 0.03)}
                  />
                </div>
                <div className="card-sm px-5">
                  <BarChart
                    tots={tEf}
                    color="var(--green)"
                    label={
                      "EUR — Evolução Anual (incl. posições fechadas) · Total recebido €" + fn(tEf.total, 0)
                    }
                    sm="€"
                    estTotal={estEUR}
                    growth={1 + (cfg?.divGrowth ?? 0.03)}
                  />
                </div>
              </div>
            </div>
          );
        })()
      }
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
        <div className="card">
          <Shdr title="Yield por Ticker" />
          {(() => {
            const items = yieldBars.slice(0, 20).filter((x) => x.yld > 0);
            if (!items.length) return null;
            const CX = 120,
              CY = 120,
              R = 90,
              ri = 54;
            const slices = computeDonutSlices(
              items.map((x, i) => ({ ...x, val: x.yld, col: CHART_PALETTE[i % CHART_PALETTE.length] })),
              CX,
              CY,
              R,
              ri,
            );
            return (
              <div className="donut-wrap">
                <svg width={240} height={240} viewBox="0 0 240 240">
                  {slices.map((sl) => {
                    const isH = hov === sl.t;
                    return (
                      <path
                        key={sl.t}
                        d={sl.d}
                        fill={sl.col}
                        opacity={hov && !isH ? 0.35 : 1}
                        style={{
                          cursor: "pointer",
                          transition: "opacity .15s",
                          transform: isH
                            ? `translate(${Math.cos(sl.mid) * 4}px,${Math.sin(sl.mid) * 4}px)`
                            : "",
                          transformOrigin: "120px 120px",
                        }}
                        onMouseEnter={() => setHov(sl.t)}
                        onMouseLeave={() => setHov(null)}
                      />
                    );
                  })}
                  <text
                    x={CX}
                    y={CY - 8}
                    textAnchor="middle"
                    fontSize={hov ? 11 : 14}
                    fontWeight={700}
                    fill="#e2e8f0"
                  >
                    {hov ? hov : "Yield"}
                  </text>
                  <text
                    x={CX}
                    y={CY + 12}
                    textAnchor="middle"
                    fontSize={hov ? 16 : 11}
                    fontWeight={700}
                    fill="var(--blue)"
                  >
                    {hov ? ((items.find((x) => x.t === hov)?.yld ?? 0) * 100 || 0).toFixed(1) + "%" : "por Ticker"}
                  </text>
                </svg>
                <div className="donut-legend">
                  {slices.map((sl) => (
                    <div
                      key={sl.t}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 5,
                        cursor: "pointer",
                        opacity: hov && hov !== sl.t ? 0.4 : 1,
                      }}
                      onMouseEnter={() => setHov(sl.t)}
                      onMouseLeave={() => setHov(null)}
                    >
                      <div
                        style={{ width: 8, height: 8, borderRadius: 6, background: sl.col, flexShrink: 0 }}
                      />
                      <span style={{ fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>
                        {sl.t}{" "}
                        <span style={{ color: sl.col, fontWeight: 700 }}>
                          {(sl.pct * 100).toFixed(1) + "%"}
                        </span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()}
        </div>
        <DividendosEstPorPosicaoPie pos={pos} qualMap={qualMap} cfg={cfg} standalone={true} />
      </div>
      <DividendSummaryTable pos={pos} sold={sold} income={income} qual={qual} cfg={cfg} teses={teses} />
      <div
        style={{
          display: "flex",
          gap: 6,
          marginBottom: 16,
          borderBottom: "1px solid var(--border)",
          paddingBottom: 8,
        }}
      >
        <button className={"fb" + (incTab === "todas" ? " on" : "")} onClick={() => setIncTab("todas")}>
          Todas
        </button>
        <button className={"fb" + (incTab === "posicoes" ? " on" : "")} onClick={() => setIncTab("posicoes")}>
          Posições Activas
        </button>
        <button className={"fb" + (incTab === "fechadas" ? " on" : "")} onClick={() => setIncTab("fechadas")}>
          Posições Vendidas
        </button>
      </div>
      {
        /* ── Tab: Rendimento por Posição ── */
        (incTab === "posicoes" || incTab === "todas") &&
          (() => {
            const all = incTab === "todas";
            const grpUSD = all ? allUSD_div : stocksUSD_div,
              grpEUR = all ? allEUR_div : stocksEUR_div;
            const sortVal = (p: Position, field: string | number): number | string => {
              if (field === "ticker") return p.t;
              if (field === "est") return positionEstAnnual(p, qualMap) || 0;
              if (field === "estNext") return (positionEstAnnual(p, qualMap) || 0) * GROWTH;
              if (field === "total") return getIncome(income, p.t);
              return getIncomeYear(income, p.t, field); // field is a year number
            };
            const sortIcon = (field: string | number) => (incSortField === field ? (incSortDir === "desc" ? " ↓" : " ↑") : "");
            const thSort = (field: string | number, label: string | number, extraStyle?: CSSProperties) => (
              <th
                key={field}
                style={{ cursor: "pointer", userSelect: "none", ...extraStyle }}
                onClick={() => {
                  if (incSortField === field) setIncSortDir((d) => (d === "desc" ? "asc" : "desc"));
                  else {
                    setIncSortField(field);
                    setIncSortDir("desc");
                  }
                }}
              >
                {label + sortIcon(field)}
              </th>
            );
            return (
              <div className="mb-4">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 10,
                  }}
                >
                  <Shdr
                    title={all ? "Rendimento por Posição — activas e vendidas" : "Rendimento por Posição"}
                  />
                  <span style={{ fontSize: 11, color: "var(--muted)", fontStyle: "italic" }}>
                    {"Est. ano actual = yield × acções × preço · Est. próximo ano = Est. ano actual × " +
                      GROWTH.toFixed(3)}
                  </span>
                </div>
                <div className="card-table sticky-head">
                  <table>
                    <thead>
                      <tr>
                        {thSort("ticker", "Ticker", { textAlign: "left" })}
                        {thSort("estNext", "Est. " + (CUR_YEAR + 1), {
                          color: "var(--muted)",
                          fontStyle: "italic",
                          fontSize: 12,
                          whiteSpace: "nowrap",
                        })}
                        {thSort("est", "Est. " + CUR_YEAR, {
                          color: "var(--muted)",
                          fontStyle: "italic",
                          fontSize: 12,
                          whiteSpace: "nowrap",
                        })}
                        {DISP_YEARS.map((y) =>
                          thSort(y, y, { color: y === CUR_YEAR ? "var(--gold)" : "inherit" }),
                        )}
                        {thSort("total", "Total")}
                      </tr>
                    </thead>
                    <GroupSection
                      grp={grpUSD}
                      sm="$"
                      label="Acções USD"
                      headerBg="#18181b"
                      labelColor="var(--blue)"
                      qualMap={qualMap}
                      income={income}
                      DISP_YEARS={DISP_YEARS}
                      GROWTH={GROWTH}
                      sortField={incSortField}
                      sortDir={incSortDir}
                      sortVal={sortVal}
                    />
                    <GroupSection
                      grp={grpEUR}
                      sm="€"
                      label="Acções EUR + ETFs"
                      headerBg="#0a1f16"
                      labelColor="var(--green)"
                      qualMap={qualMap}
                      income={income}
                      DISP_YEARS={DISP_YEARS}
                      GROWTH={GROWTH}
                      sortField={incSortField}
                      sortDir={incSortDir}
                      sortVal={sortVal}
                    />
                  </table>
                </div>
              </div>
            );
          })()
      }
      {
        /* ── Tab: Posições Fechadas ── */
        incTab === "fechadas" && (soldWithDivUSD.length > 0 || soldWithDivEUR.length > 0) && (
          <div className="mb-4">
            <Shdr
              title="Dividendos — Posições Fechadas"
              hint="Rendimento por ano durante o período de detenção"
            />
            {(() => {
              return (
                <div className="card-table sticky-head">
                  <table>
                    <thead>
                      <tr>
                        <th className="text-left">Ticker</th>
                        {DISP_YEARS.map((y) => (
                          <th key={y} style={{ color: y === CUR_YEAR ? "var(--gold)" : "inherit" }}>
                            {y}
                          </th>
                        ))}
                        <th>Total</th>
                      </tr>
                    </thead>
                    {
                      /* USD sold */
                      soldWithDivUSD.length > 0 && (
                        <tbody>
                          <tr style={{ background: "#18181b" }}>
                            <td
                              colSpan={DISP_YEARS.length + 2}
                              style={{
                                fontSize: 12,
                                fontWeight: 700,
                                letterSpacing: ".08em",
                                textTransform: "uppercase",
                                color: "var(--blue)",
                              }}
                            >
                              [ VENDIDAS USD ]
                            </td>
                          </tr>
                          {soldWithDivUSD.map((p) => {
                            const tot = getSoldDivTotal(p);
                            return (
                              <tr key={p.t}>
                                <td>
                                  <TickerLink t={p.t} className="font-semibold" />
                                </td>
                                {DISP_YEARS.map((y) => {
                                  const inPeriod = p.divByYear && y in p.divByYear;
                                  const v = getSoldDivByYear_dp(p, y);
                                  return (
                                    <td
                                      key={y}
                                      style={{
                                        color: inPeriod
                                          ? v > 0
                                            ? "var(--green)"
                                            : "var(--muted)"
                                          : "var(--s2)",
                                      }}
                                    >
                                      {inPeriod ? (v > 0 ? "$" + fn(v) : "—") : "·"}
                                    </td>
                                  );
                                })}
                                <td className="font-bold text-[var(--green)]">
                                  {tot > 0 ? "$" + fn(tot) : "—"}
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="bg-[var(--s2)]">
                            <td>
                              <span style={{ fontWeight: 600, color: "var(--blue)", fontSize: 13 }}>
                                $ TOTAL
                              </span>
                            </td>
                            {DISP_YEARS.map((y) => (
                              <td
                                key={y}
                                style={{
                                  fontWeight: 600,
                                  color: y === CUR_YEAR ? "var(--gold)" : "var(--text)",
                                }}
                              >
                                {totSoldUSD_dp[y] > 0 ? "$" + fn(totSoldUSD_dp[y]) : "—"}
                              </td>
                            ))}
                            <td className="font-bold text-[var(--green)]">
                              {totSoldUSD_dp.total > 0 ? "$" + fn(totSoldUSD_dp.total) : "—"}
                            </td>
                          </tr>
                        </tbody>
                      )
                    }
                    {
                      /* EUR sold */
                      soldWithDivEUR.length > 0 && (
                        <tbody>
                          <tr style={{ background: "#0a1f16" }}>
                            <td
                              colSpan={DISP_YEARS.length + 2}
                              style={{
                                fontSize: 12,
                                fontWeight: 700,
                                letterSpacing: ".08em",
                                textTransform: "uppercase",
                                color: "var(--green)",
                              }}
                            >
                              [ VENDIDAS EUR ]
                            </td>
                          </tr>
                          {soldWithDivEUR.map((p) => {
                            const tot = getSoldDivTotal(p);
                            return (
                              <tr key={p.t}>
                                <td>
                                  <TickerLink t={p.t} className="font-semibold" />
                                </td>
                                {DISP_YEARS.map((y) => {
                                  const inPeriod = p.divByYear && y in p.divByYear;
                                  const v = getSoldDivByYear_dp(p, y);
                                  return (
                                    <td
                                      key={y}
                                      style={{
                                        color: inPeriod
                                          ? v > 0
                                            ? "var(--green)"
                                            : "var(--muted)"
                                          : "var(--s2)",
                                      }}
                                    >
                                      {inPeriod ? (v > 0 ? "€" + fn(v) : "—") : "·"}
                                    </td>
                                  );
                                })}
                                <td className="font-bold text-[var(--green)]">
                                  {tot > 0 ? "€" + fn(tot) : "—"}
                                </td>
                              </tr>
                            );
                          })}
                          <tr className="bg-[var(--s2)]">
                            <td>
                              <span style={{ fontWeight: 600, color: "var(--green)", fontSize: 13 }}>
                                € TOTAL
                              </span>
                            </td>
                            {DISP_YEARS.map((y) => (
                              <td
                                key={y}
                                style={{
                                  fontWeight: 600,
                                  color: y === CUR_YEAR ? "var(--gold)" : "var(--text)",
                                }}
                              >
                                {totSoldEUR_dp[y] > 0 ? "€" + fn(totSoldEUR_dp[y]) : "—"}
                              </td>
                            ))}
                            <td className="font-bold text-[var(--green)]">
                              {totSoldEUR_dp.total > 0 ? "€" + fn(totSoldEUR_dp.total) : "—"}
                            </td>
                          </tr>
                        </tbody>
                      )
                    }
                  </table>
                </div>
              );
            })()}
          </div>
        )
      }
      {
        /* ── Row 3b: Dividendos de Posições Vendidas (por ano) ── */
        incTab === "fechadas" &&
          (() => {
            const soldWithDiv = (sold || []).filter((p) => (p.div || 0) > 0);
            if (soldWithDiv.length === 0) return null;
            const byYear = soldWithDiv.reduce<Record<string, { USD: number; EUR: number; items: Position[] }>>((a, p) => {
              const y = p.exit ? p.exit.slice(0, 4) : "—";
              const prev = a[y] || { USD: 0, EUR: 0, items: [] };
              return {
                ...a,
                [y]: {
                  USD: prev.USD + (p.cat === "USD" ? p.div || 0 : 0),
                  EUR: prev.EUR + (p.cat !== "USD" ? p.div || 0 : 0),
                  items: [...prev.items, p],
                },
              };
            }, {});
            const years = Object.keys(byYear).sort((a, b) => Number(b) - Number(a));
            return (
              <div className="card my-4">
                <Shdr title="Dividendos de Posições Vendidas" />
                <div
                  style={{
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill,minmax(200px,1fr))",
                    gap: 12,
                  }}
                >
                  {years.map((y) => (
                    <div
                      key={y}
                      style={{
                        background: "var(--s2)",
                        borderRadius: 6,
                        padding: 16,
                        border: "1px solid var(--border)",
                      }}
                    >
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--gold)", marginBottom: 8 }}>
                        {y}
                      </div>
                      {byYear[y].items.map((p) => (
                        <div
                          key={p.t}
                          style={{
                            display: "flex",
                            justifyContent: "space-between",
                            padding: "2px 0",
                            fontSize: 13,
                          }}
                        >
                          <span className="text-[var(--text)]">{p.t}</span>
                          <span className="text-gold">{(p.cat === "USD" ? "+$" : "+€") + fn(p.div)}</span>
                        </div>
                      ))}
                      <div
                        style={{
                          marginTop: 6,
                          paddingTop: 6,
                          display: "flex",
                          justifyContent: "space-between",
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                      >
                        <span className="text-muted">Total</span>
                        <span className="text-gold">
                          {[
                            byYear[y].USD > 0 ? "+$" + fn(byYear[y].USD) : null,
                            byYear[y].EUR > 0 ? "+€" + fn(byYear[y].EUR) : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })()
      }
      <div className="split-8-4 mt-4" style={{ alignItems: "start" }}>
        {
          /* ── Dividend calendar projection, allocated across each position's known
       payment months using current yield × shares × price. ── */
          (() => {
            const calendar = buildDividendCalendarData(
              pos || [],
              qualMap,
              cfg?.fxEurUsd || 1.08,
              cfg?.dividendEvents,
            );
            const maxMonth = Math.max(...calendar.months.map((month) => month.totalEUR), 1);
            const averageMonth = calendar.annualEUR / 12;
            return (
              <div className="card split-8">
                <Shdr
                  title="Calendário de Dividendos"
                  hint="Projeção anual distribuída pelos meses de pagamento"
                />
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 16,
                    flexWrap: "wrap",
                    margin: "4px 0 12px",
                  }}
                >
                  <DividendDatesButton pos={pos} cfg={cfg} setCfg={setCfg} />
                  {calendar.annualEUR > 0 && (
                    <div
                      style={{
                        display: "flex",
                        gap: 24,
                        flexWrap: "wrap",
                        alignItems: "baseline",
                        textAlign: "right",
                        marginLeft: "auto",
                      }}
                    >
                      {calendar.unassignedEUR > 0 && (
                        <div title="Posições sem meses de pagamento configurados">
                          <div
                            style={{
                              fontSize: 11,
                              color: "var(--muted)",
                              fontWeight: 700,
                              textTransform: "uppercase",
                            }}
                          >
                            Sem mês definido
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 700, color: "var(--tier-warn)" }}>
                            {"€" + fn(calendar.unassignedEUR)}
                          </div>
                        </div>
                      )}
                      <div>
                        <div
                          style={{
                            fontSize: 11,
                            color: "var(--muted)",
                            fontWeight: 700,
                            textTransform: "uppercase",
                          }}
                        >
                          Média mensal
                        </div>
                        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--text)" }}>
                          {"€" + fn(averageMonth)}
                        </div>
                      </div>
                      <div>
                        <div
                          style={{
                            fontSize: 11,
                            color: "var(--muted)",
                            fontWeight: 700,
                            textTransform: "uppercase",
                          }}
                        >
                          Total anual estimado
                        </div>
                        <div style={{ fontSize: 21, fontWeight: 800, color: "var(--gold)" }}>
                          {"€" + fn(calendar.annualEUR)}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
                {calendar.annualEUR <= 0 ? (
                  <div
                    style={{ padding: "16px 0", textAlign: "center", color: "var(--muted)", fontSize: 13 }}
                  >
                    Sem projeção disponível. Preenche o Yield % e os meses de pagamento das posições.
                  </div>
                ) : (
                  <div className="cal-grid">
                    {[
                      ...calendar.months.map((month) => (
                        <div
                          key={month.name}
                          style={{
                            background: "var(--s2)",
                            border: "1px solid var(--border)",
                            borderRadius: 8,
                            padding: "10px 12px",
                            minHeight: 118,
                          }}
                        >
                          <div
                            style={{
                              display: "flex",
                              justifyContent: "space-between",
                              alignItems: "baseline",
                              gap: 4,
                            }}
                          >
                            <div
                              style={{
                                fontSize: 12,
                                fontWeight: 700,
                                letterSpacing: ".06em",
                                textTransform: "uppercase",
                                color: "var(--muted)",
                              }}
                            >
                              {month.name}
                            </div>
                            <div style={{ fontSize: 11, fontFamily: "var(--mono)", color: "var(--muted)" }}>
                              {(month.annualShare * 100).toFixed(1) + "%"}
                            </div>
                          </div>
                          <div
                            style={{
                              fontSize: 14,
                              fontWeight: 800,
                              color: month.totalEUR > 0 ? "var(--green)" : "var(--muted)",
                              marginTop: 3,
                            }}
                          >
                            {month.totalEUR > 0 ? "€" + fn(month.totalEUR) : "—"}
                          </div>
                          <div
                            style={{
                              height: 4,
                              background: "var(--surface)",
                              borderRadius: 4,
                              overflow: "hidden",
                              margin: "6px 0 8px",
                            }}
                          >
                            <div
                              style={{
                                height: "100%",
                                width: (month.totalEUR / maxMonth) * 100 + "%",
                                background: "var(--green)",
                                borderRadius: 4,
                              }}
                            />
                          </div>
                          {month.tickers.length ? (
                            <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
                              {month.tickers.map((item) => (
                                <span
                                  key={item.ticker}
                                  title={"€" + fn(item.amountEUR) + " estimados neste mês"}
                                  style={{
                                    fontSize: 11,
                                    fontWeight: 600,
                                    padding: "2px 5px",
                                    borderRadius: 5,
                                    background: "var(--surface)",
                                    border: "1px solid var(--border)",
                                    color: "var(--text)",
                                  }}
                                >
                                  {item.ticker +
                                    " " +
                                    (item.currency === "USD" ? "$" : "€") +
                                    fn(item.amountLocal)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>
                              Sem pagamentos previstos
                            </div>
                          )}
                        </div>
                      )),
                    ]}
                  </div>
                )}
                {calendar.unassigned.length > 0 && (
                  <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 8 }}>
                    {"Sem meses configurados: " + calendar.unassigned.map((item) => item.ticker).join(", ")}
                  </div>
                )}
                {
                  // Footer: when the data behind the calendar was last refreshed (prices and payment dates).
                  (() => {
                    const pad = (n: number) => String(n).padStart(2, "0");
                    const dt = (iso: string) => {
                      const d = new Date(iso);
                      return isNaN(d.getTime())
                        ? null
                        : `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}` +
                            (String(iso).length > 10 ? ` ${pad(d.getHours())}:${pad(d.getMinutes())}` : "");
                    };
                    const prices = cfg?.quotesImportedAt ? dt(cfg.quotesImportedAt) : null;
                    const ev = Object.values(cfg?.dividendEvents || {})
                      .map((e) => e && e.fetchedAt)
                      .filter(Boolean)
                      .sort();
                    const dates = ev.length ? dt(ev[ev.length - 1]) : null;
                    return (
                      <div
                        style={{
                          fontSize: 12,
                          color: "var(--muted)",
                          marginTop: 12,
                          paddingTop: 10,
                          borderTop: "1px solid var(--s2)",
                        }}
                      >
                        {"Actualizado: cotações " +
                          (prices || "ainda não actualizadas") +
                          " · datas de pagamento " +
                          (dates
                            ? dates + " (" + ev.length + " acções dos EUA)"
                            : "ainda não obtidas (botão Actualizar datas)")}
                      </div>
                    );
                  })()
                }
              </div>
            );
          })()
        }
        {
          /* ── DRIP Calculator ── */
          (() => {
            // Use qual.dy × n × cv as the estimated annual dividend for each position
            const dripRows = pos
              .filter((p) => p.n > 0 && p.cv > 0)
              .map((p) => {
                const dy = getQual(qualMap, p.t)?.dy || 0;
                const div = dy * p.n * p.cv; // estimated annual dividend
                const units = div > 0 ? div / p.cv : 0;
                return {
                  t: p.t,
                  cat: p.cat,
                  price: p.cv,
                  div,
                  units,
                  whole: Math.floor(units),
                  frac: units - Math.floor(units),
                };
              })
              .filter((r) => r.div > 0)
              .sort((a, b) => b.units - a.units);
            return (
              <div className="card split-4">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "flex-start",
                    marginBottom: 14,
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <Shdr title="DRIP — Reinvestimento de Dividendos" />
                </div>
                {dripRows.length === 0 ? (
                  <div style={{ padding: 32, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
                    Sem dados de yield disponíveis
                  </div>
                ) : (
                  // Same look as Desaceleração: no table box, airy rows with a faint divider.
                  <div className="drip-body">
                    <div
                      className="drip-grid"
                      style={{
                        display: "grid",
                        alignItems: "center",
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: ".06em",
                        textTransform: "uppercase",
                        color: "var(--muted)",
                        paddingBottom: 6,
                      }}
                    >
                      <span>Ticker</span>
                      <span style={{ textAlign: "right" }}>Div./ano</span>
                      <span style={{ textAlign: "right" }}>Unid. DRIP</span>
                      <span title="Progresso para a próxima unidade">Próx. unidade</span>
                    </div>
                    {dripRows.map((r) => {
                      const sym = currencySymbol(r.cat);
                      const tone = scoreTone(r.frac);
                      return (
                        <div
                          key={r.t}
                          className="drip-grid"
                          style={{
                            display: "grid",
                            alignItems: "center",
                            padding: "10px 0",
                            borderBottom: "1px solid var(--s2)",
                            fontSize: 13,
                          }}
                        >
                          <TickerLink t={r.t} style={{ fontSize: 12, fontWeight: 700 }} />
                          <span style={{ textAlign: "right", color: "var(--green)" }}>{sym + fn(r.div)}</span>
                          <span
                            style={{
                              textAlign: "right",
                              fontWeight: 700,
                              color: "var(--gold)",
                              fontFamily: "var(--mono)",
                            }}
                          >
                            {r.units.toFixed(3)}
                          </span>
                          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                            <div
                              style={{
                                flex: 1,
                                height: 7,
                                background: "var(--s2)",
                                borderRadius: 4,
                                overflow: "hidden",
                              }}
                            >
                              <div
                                style={{
                                  height: "100%",
                                  width: r.frac * 100 + "%",
                                  background: `linear-gradient(90deg,color-mix(in srgb,${tone} 45%,transparent),${tone})`,
                                  borderRadius: 4,
                                }}
                              />
                            </div>
                            <span
                              style={{
                                fontSize: 12,
                                color: tone,
                                fontWeight: 700,
                                fontFamily: "var(--mono)",
                                minWidth: 32,
                                textAlign: "right",
                              }}
                            >
                              {(r.frac * 100).toFixed(0) + "%"}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })()
        }
      </div>
      <div className="div-row3 mt-4">
        <ChowderRuleCard pos={pos} qualMap={qualMap} income={income} />
        <DecelerationCard pos={pos} qualMap={qualMap} />
        <IncomeRecovery pos={pos} income={income} qual={qual} cfg={cfg} />
      </div>
    </div>
  );
}
