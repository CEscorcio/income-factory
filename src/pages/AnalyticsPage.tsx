import type { AppData, Config, SetState } from '../types';
import { TaxPaidByYear } from './TaxPage';
import { useState, useMemo } from 'react';
import { DonutChart } from '../components/DonutChart';
import { PortDistTabs } from '../components/distribution';
import { MicroLabel, Shdr, Slider } from '../components/ui';
import { computeDonutSlices } from '../lib/charts';
import { CUR_YEAR } from '../lib/constants';
import { cx, fn, getSoldDivByYear } from '../lib/fifo';
import { CHART_PALETTE, buildQualMap, getQual } from '../lib/portfolio';
import { investmentLot, investmentsOf, wealthInvestments } from '../lib/wealth';
import { isStock } from '../lib/assets';

export function AnalyticsPage({
  pos,
  qual,
  income,
  sold,
  cfg,
  wealth,
  setCfg,
}: Pick<AppData, 'pos' | 'qual' | 'income' | 'sold' | 'cfg' | 'wealth'> & { setCfg?: SetState<Config> }) {
  const [snowDivGr, setSnowDivGr] = useState(4.0);
  const [snowStkGr, setSnowStkGr] = useState(3.0);
  const [snowInfl, setSnowInfl] = useState(3.0);
  // Saved defaults (Config snowGoal/snowMonthly) win over the generic monthly capital.
  const [snowGoal, setSnowGoal] = useState(() => cfg?.snowGoal || 1200);
  const [snowMonthly, setSnowMonthly] = useState(() => cfg?.snowMonthly ?? (cfg?.monthlyCapital || 1200));
  const [portMonthlySav, setPortMonthlySav] = useState(500);
  const [portAnnRet, setPortAnnRet] = useState(7.0);
  const [portInfl, setPortInfl] = useState(3.0);
  const [portGoal, setPortGoal] = useState(() => cfg?.portfolioGoal || 100000);
  const qualMap = useMemo(() => buildQualMap(qual), [qual]);
  // Portfolio metrics — use ALL positions (incl. ETFs) to match homepage
  const allCalcs = useMemo(
    () => pos.map((p) => ({ p, c: cx(p, getQual(qualMap, p.t)?.dy) })),
    [pos, qualMap],
  );
  const tv = useMemo(() => allCalcs.reduce((s, { c }) => s + c.val, 0), [allCalcs]);
  // Monthly dividend estimate (same dy×n×cv formula used on the homepage PADI card)
  const monthlyEUR = useMemo(() => {
    const fx = cfg?.fxEurUsd || 1.08;
    const annual = pos.reduce((s, p) => {
      const dy = getQual(qualMap, p.t)?.dy || 0;
      if (dy <= 0 || p.n <= 0 || p.cv <= 0) return s;
      const est = dy * p.n * p.cv;
      return s + (p.cat === "USD" ? est / fx : est);
    }, 0);
    return annual / 12;
  }, [pos, qualMap, cfg]);
  return (
    <div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <Shdr title="Custo TER — ETFs" />
          {(() => {
            const etfTer = cfg?.etfTer || {};
            const etfPos = pos.filter((p) => p.cat === "ETF" && p.n > 0 && p.cv > 0);
            const mkRow = (t: string, val: number, note?: string) => {
              const ter = etfTer[t] || 0;
              const costAnnual = val * ter;
              return { key: t + (note || ""), t, note, val, ter, costAnnual, costMonthly: costAnnual / 12 };
            };
            // ETFs held outside the portfolio (wealth <owner>Investimentos sections), one line per ticker.
            const outside: Record<string, { val: number; owners: Set<string> }> = {};
            wealthInvestments(wealth).forEach((w) =>
              investmentsOf(wealth, w.key).forEach((r) => {
                if (!r?.ticker) return;
                const o = (outside[r.ticker] = outside[r.ticker] || { val: 0, owners: new Set() });
                o.val += investmentLot(r, pos, cfg).value;
                o.owners.add(w.owner);
              }),
            );
            const rows = [
              ...etfPos.map((p) => mkRow(p.t, p.n * p.cv)),
              ...Object.entries(outside)
                .filter(([, o]) => o.val > 0)
                .map(([t, o]) => mkRow(t, o.val, [...o.owners].join(" + "))),
            ].sort((a, b) => b.costAnnual - a.costAnnual);
            const totalVal = rows.reduce((s, r) => s + r.val, 0);
            const totalCost = rows.reduce((s, r) => s + r.costAnnual, 0);
            const avgTer = totalVal > 0 ? totalCost / totalVal : 0;
            if (!rows.length)
              return (
                <div style={{ color: "var(--muted)", fontSize: 13, padding: 16 }}>Sem ETFs activos.</div>
              );
            return (
              <div>
                <div className="card-table overflow-x-auto">
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr>
                        <th className="text-left">ETF</th>
                        <th className="text-right">Valor Actual</th>
                        <th className="text-right">TER</th>
                        <th className="text-right">Custo/Ano</th>
                        <th className="text-right">Custo/Mês</th>
                        <th style={{ width: 140 }}>Peso no custo total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.key} style={{ borderBottom: "1px solid var(--s2)" }}>
                          <td style={{ padding: "8px 12px", fontWeight: 600 }}>
                            {r.t}
                            {
                              // Owners of ETFs held outside the portfolio, as a tooltip next to the ticker.
                              r.note && (
                                <span className="info-tip" tabIndex={0} data-tip={r.note} aria-label={r.note}>
                                  ⓘ
                                </span>
                              )
                            }
                            {r.ter === 0 && (
                              <div style={{ fontSize: 11, fontWeight: 400, color: "var(--gold)" }}>
                                TER em falta (Config)
                              </div>
                            )}
                          </td>
                          <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--muted)" }}>
                            {"€" + fn(r.val)}
                          </td>
                          <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--muted)" }}>
                            {(r.ter * 100).toFixed(2).replace(".", ",") + "%"}
                          </td>
                          <td
                            style={{
                              padding: "8px 10px",
                              textAlign: "right",
                              color: "var(--red)",
                              fontWeight: 600,
                            }}
                          >
                            {r.costAnnual > 0 ? "-€" + fn(r.costAnnual) : "—"}
                          </td>
                          <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--muted)" }}>
                            {r.costAnnual > 0 ? "-€" + fn(r.costMonthly) : "—"}
                          </td>
                          <td className="py-2 px-2.5">
                            {totalCost > 0 && (
                              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                                <div
                                  style={{
                                    flex: 1,
                                    height: 6,
                                    background: "var(--s2)",
                                    borderRadius: 3,
                                    overflow: "hidden",
                                  }}
                                >
                                  <div
                                    style={{
                                      height: "100%",
                                      width: ((r.costAnnual / totalCost) * 100).toFixed(1) + "%",
                                      background: "var(--red)",
                                      borderRadius: 3,
                                      opacity: 0.7,
                                    }}
                                  />
                                </div>
                                <span
                                  style={{
                                    fontSize: 12,
                                    color: "var(--muted)",
                                    minWidth: 32,
                                    textAlign: "right",
                                  }}
                                >
                                  {((r.costAnnual / totalCost) * 100).toFixed(0).replace(".", ",") + "%"}
                                </span>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                      <tr className="total-row">
                        <td className="total-label" style={{ padding: "8px 12px" }}>
                          TOTAL
                        </td>
                        <td style={{ padding: "8px 10px", textAlign: "right" }}>{"€" + fn(totalVal)}</td>
                        <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--muted)" }}>
                          {(avgTer * 100).toFixed(3).replace(".", ",") + "%"}
                        </td>
                        <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--red)" }}>
                          {" -€" + fn(totalCost)}
                        </td>
                        <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--muted)" }}>
                          {" -€" + fn(totalCost / 12)}
                        </td>
                        <td />
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            );
          })()}
        </div>
        {(() => {
          // Order follows cfg.despesasItems as declared (no longer auto-sorted by amount),
          // so the person controls priority order directly via the JSON.
          const items = Array.isArray(cfg?.despesasItems) ? cfg.despesasItems : [];
          if (!items.length) return <div />;
          let cum = 0;
          const rows = items.map((it) => {
            const before = cum;
            const amount = Number(it.amount);
            cum += Number.isFinite(amount) && amount > 0 ? amount : 0;
            const covered = monthlyEUR >= cum;
            const partial = !covered && monthlyEUR > before && amount > 0;
            const partialPct = partial
              ? Math.max(0, Math.min(100, ((monthlyEUR - before) / amount) * 100))
              : 0;
            return {
              ...it,
              amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
              covered,
              partial,
              partialPct,
            };
          });
          return (
            <div>
              <Shdr title="Despesas Cobertas pelos Dividendos" />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {rows.map((it, i) => {
                  const fillPct = it.covered ? 100 : it.partial ? it.partialPct : 0;
                  // Covered green; in progress by how much is covered (orange < ⅓, yellow < ⅔, turquoise above);
                  // not yet covered stays grey.
                  const coverageColor = it.covered
                    ? "var(--green)"
                    : it.partial
                      ? it.partialPct < 33
                        ? "var(--tier-warn)"
                        : it.partialPct < 66
                          ? "var(--tier-ok)"
                          : "var(--blue)"
                      : "var(--muted)";
                  return (
                    <div
                      key={i}
                      style={{
                        minWidth: 0,
                        padding: 10,
                        background: "var(--surface)",
                        border:
                          "1px solid " +
                          (it.partial
                            ? `color-mix(in srgb,${coverageColor} 45%,var(--border))`
                            : "var(--border)"),
                        borderRadius: 8,
                      }}
                    >
                      <div style={{ display: "flex", alignItems: "flex-start", gap: 7 }}>
                        <span style={{ fontSize: 13 }}>{it.icon}</span>
                        <span
                          style={{
                            fontSize: 12,
                            color: "var(--text)",
                            fontWeight: 600,
                            flex: 1,
                            minWidth: 0,
                          }}
                        >
                          {it.label}
                        </span>
                        <span
                          style={{
                            fontSize: 12,
                            color: "var(--text)",
                            fontWeight: 700,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {"€" + fn(it.amount) + "/mês"}
                        </span>
                      </div>
                      <div
                        style={{
                          height: 5,
                          marginTop: 9,
                          background: "var(--s2)",
                          borderRadius: 4,
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            height: "100%",
                            width: fillPct + "%",
                            background: it.partial
                              ? `linear-gradient(90deg,color-mix(in srgb,${coverageColor} 50%,transparent),${coverageColor})`
                              : coverageColor,
                            borderRadius: 4,
                            transition: "width .4s ease",
                          }}
                        />
                      </div>
                      <div style={{ fontSize: 11, color: coverageColor, marginTop: 5, fontWeight: 600 }}>
                        {it.covered
                          ? "Coberto por dividendos"
                          : it.partial
                            ? it.partialPct.toFixed(0) + "% coberto"
                            : "Por cobrir"}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  padding: "8px 8px 2px",
                  marginTop: 6,
                  borderTop: "1px solid var(--border)",
                }}
              >
                <span
                  style={{
                    fontSize: 12,
                    color: "var(--muted)",
                    flex: 1,
                    fontWeight: 700,
                    textTransform: "uppercase",
                    letterSpacing: ".06em",
                  }}
                >
                  Total / mês
                </span>
                <span style={{ fontSize: 13, color: "var(--text)", fontWeight: 700 }}>
                  {"€" + cum.toFixed(2)}
                </span>
              </div>
            </div>
          );
        })()}
      </div>
      <div className="portdist-grid mt-4">
        <div
          className="card"
          style={{ gridColumn: "span 4", gridRow: "span 2", display: "flex", flexDirection: "column" }}
        >
          <Shdr title="Distribuição da carteira" />
          <PortDistTabs pos={pos} qualMap={qualMap} cfg={cfg} />
        </div>
        <div className="card donut-card" style={{ gridColumn: "span 8" }}>
          <Shdr title="Alocação por Posição" />
          <DonutChart pos={pos} cfg={cfg} compact={true} />
        </div>
        {
          /* Exposição por Stock — 8/12 cols */
          (() => {
            const [hov, setHov] = useState<string | null>(null);
            const stocks = pos
              .filter((p) => isStock(p))
              .map((p) => ({ t: p.t, name: p.name || p.t, country: p.country || "", val: p.n * (p.cv || 0) }))
              .filter((x) => x.val > 0)
              .sort((a, b) => b.val - a.val);
            if (!stocks.length) return null;
            const COLS = CHART_PALETTE;
            const CX = 110,
              CY = 110,
              R = 84,
              ri = 52; // same ring as the compact DonutChart (Alocação por Posição)
            const slices = computeDonutSlices(
              stocks.map((x, i) => ({ ...x, col: COLS[i % COLS.length] })),
              CX,
              CY,
              R,
              ri,
            );
            const hovSlice = slices.find((s) => s.t === hov);
            // Legend item styled like the compact DonutChart legend (Alocação por Posição).
            const LegRow = ({ sl }: { sl: (typeof slices)[number] }) => (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  cursor: "pointer",
                  opacity: hov && hov !== sl.t ? 0.4 : 1,
                  transition: "opacity .15s",
                }}
                onMouseEnter={() => setHov(sl.t)}
                onMouseLeave={() => setHov(null)}
              >
                <div style={{ width: 10, height: 10, borderRadius: 6, background: sl.col, flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: "var(--muted)", whiteSpace: "nowrap" }}>
                  {sl.t}{" "}
                  <span style={{ color: sl.col, fontWeight: 700 }}>{(sl.pct * 100).toFixed(1).replace(".", ",") + "%"}</span>
                </span>
              </div>
            );
            return (
              <div className="card donut-card" style={{ gridColumn: "span 8" }}>
                <Shdr title="Exposição por Stock" hint={stocks.length + " posições"} />
                <div style={{ display: "flex", gap: 32, alignItems: "center", flexWrap: "wrap", flex: 1 }}>
                  <div style={{ flexShrink: 0 }}>
                    <svg
                      width={220}
                      height={220}
                      style={{ filter: "drop-shadow(0 4px 24px rgba(0,0,0,.4))" }}
                    >
                      {slices.map((sl) => (
                        <path
                          key={sl.t}
                          d={sl.d}
                          fill={sl.col}
                          opacity={hov && hov !== sl.t ? 0.2 : 1}
                          style={{ cursor: "pointer", transition: "opacity .15s" }}
                          onMouseEnter={() => setHov(sl.t)}
                          onMouseLeave={() => setHov(null)}
                        />
                      ))}
                      <text
                        x={CX}
                        y={CY - 4}
                        textAnchor="middle"
                        fontSize={hovSlice ? 22 : 28}
                        fontFamily="var(--sans)"
                        fontWeight={800}
                        fill={hovSlice ? hovSlice.col : "var(--text)"}
                      >
                        {hovSlice ? (hovSlice.pct * 100).toFixed(1).replace(".", ",") + "%" : stocks.length}
                      </text>
                      <text x={CX} y={CY + 18} textAnchor="middle" fontSize={10} fill="var(--muted)">
                        {hovSlice ? hovSlice.t : "acções"}
                      </text>
                    </svg>
                  </div>
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "repeat(auto-fill,minmax(140px,1fr))",
                      gap: "12px 20px",
                      flex: "1 1 260px",
                      minWidth: 0,
                      alignContent: "center",
                    }}
                  >
                    {slices.map((sl) => (
                      <LegRow key={sl.t} sl={sl} />
                    ))}
                  </div>
                </div>
              </div>
            );
          })()
        }
      </div>
      {
        /* ── Dividend Snowball Projection ── */
        (() => {
          const CFG_MONTHLY = cfg?.snowMonthly ?? (cfg?.monthlyCapital || 1200);
          const savedGoal = cfg?.snowGoal || 1200;
          const isSaved = snowGoal === savedGoal && snowMonthly === CFG_MONTHLY;
          const ANNUAL_INJECTION = snowMonthly * 12; // simulated via the slider; starts at cfg.monthlyCapital
          const YIELD = cfg?.targetYield || 0.045; // yield on new capital at purchase
          const GOAL_ANN = snowGoal;
          const HORIZON = 30;
          const MILESTONES = [5, 10, 15, 20, 25, 30];
          // M8 FIX: renamed from base2025 — reads CUR_YEAR-1 data, name was a stale hardcoded label
          // Also C11 FIX: include sold positions' dividends in base income
          const refYear = CUR_YEAR - 1;
          const baseIncomeRefYear =
            Object.values(income || {}).reduce((s, yr) => s + (yr[refYear] || 0), 0) +
            (sold || []).reduce((s, p) => s + (getSoldDivByYear(p, refYear) || 0), 0);
          const baseEst = pos.reduce((s, p) => {
            if (baseIncomeRefYear > 0) return s;
            const dy = getQual(qualMap, p.t)?.dy || 0;
            return s + (dy > 0 && p.n > 0 && p.cv > 0 ? dy * p.n * p.cv : 0);
          }, 0);
          const baseInc =
            baseIncomeRefYear > 0 ? baseIncomeRefYear : baseEst > 0 ? baseEst : ANNUAL_INJECTION;
          const dg = snowDivGr / 100; // dividend growth rate
          const sg = snowStkGr / 100; // stock price growth rate
          const ig = snowInfl / 100; // inflation rate
          // Correct model:
          // existing income at year y = baseInc × (1+dg)^y
          //
          // Injection made at year j buys shares at price P₀×(1+sg)^j
          // shares bought = ANNUAL_INJECTION / (P₀×(1+sg)^j)
          // each share pays D₀×(1+dg)^y at year y
          // → injection j income at year y = ANNUAL_INJECTION × (D₀/P₀) × (1+dg)^y / (1+sg)^j
          //                                = ANNUAL_INJECTION × YIELD × (1+dg)^y / (1+sg)^j
          //
          // Total injection income at year y = ANNUAL_INJECTION × YIELD × (1+dg)^y × Σⱼ₌₀ʸ⁻¹ 1/(1+sg)^j
          // If sg>0: geometric sum = [(1+sg)^y - 1] / [(1+sg)^y × (sg/(1+sg))]
          //        = [(1+sg)((1+sg)^y-1)] / [sg×(1+sg)^y]
          // If sg=0: sum = y
          const injectionSum = (y: number) => {
            if (y === 0) return 0;
            if (Math.abs(sg) < 0.0001) return y;
            return ((1 + sg) * (Math.pow(1 + sg, y) - 1)) / (sg * Math.pow(1 + sg, y));
          };
          const nominalInc = (y: number) =>
            baseInc * Math.pow(1 + dg, y) + ANNUAL_INJECTION * YIELD * Math.pow(1 + dg, y) * injectionSum(y);
          const realInc = (y: number) => nominalInc(y) / Math.pow(1 + ig, y);
          const pts = Array.from({ length: HORIZON + 1 }, (_, i) => ({
            y: i,
            nom: nominalInc(i),
            real: realInc(i),
          }));
          const maxV = Math.max(...pts.map((p) => p.nom), GOAL_ANN * 1.1);
          const W = 900,
            H = 300,
            PL = 48,
            PR = 8,
            iw = W - PL - PR;
          const xp = (i: number) => PL + i * (iw / HORIZON);
          const yp = (v: number) => H - Math.max(0, Math.round((v / maxV) * H * 0.95));
          const nomLine = pts
            .map((p, i) => `${i === 0 ? "M" : "L"}${xp(i).toFixed(1)},${yp(p.nom)}`)
            .join(" ");
          const realLine = pts
            .map((p, i) => `${i === 0 ? "M" : "L"}${xp(i).toFixed(1)},${yp(p.real)}`)
            .join(" ");
          // When does nominal cross GOAL?
          const crossYear = pts.find((p) => p.y > 0 && p.nom >= GOAL_ANN)?.y;
          return (
            <div className="card mt-4">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 14,
                }}
              >
                <Shdr title="Projecção dos dividendos (bola de neve)" />
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  {crossYear && (
                    <span style={{ fontSize: 12, color: "var(--green)", fontWeight: 700 }}>
                      {"meta em " + crossYear + " anos (" + (new Date().getFullYear() + crossYear) + ")"}
                    </span>
                  )}
                  {setCfg && !isSaved && (
                    <button
                      className="btn-secondary"
                      title="Guarda a meta anual e o aporte mensal como valores iniciais desta projecção"
                      onClick={() => setCfg((c) => ({ ...c, snowGoal, snowMonthly }))}
                    >
                      Guardar como predefinição
                    </button>
                  )}
                </div>
              </div>
              <div
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                style={{
                  padding: 16,
                  background: "var(--s2)",
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  marginBottom: 12,
                }}
              >
                <Slider
                  label="Crescimento do dividendo"
                  value={snowDivGr}
                  set={setSnowDivGr}
                  min={0}
                  max={12}
                  step={0.5}
                  color="var(--gold)"
                />
                <Slider
                  label="Valorização das acções"
                  value={snowStkGr}
                  set={setSnowStkGr}
                  min={0}
                  max={12}
                  step={0.5}
                  color="var(--blue)"
                />
                <Slider
                  label="Inflação"
                  value={snowInfl}
                  set={setSnowInfl}
                  min={0}
                  max={8}
                  step={0.5}
                  color="var(--red)"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2" style={{ marginBottom: 14 }}>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 14px",
                    minWidth: 0,
                    flexWrap: "wrap",
                    background: "var(--s2)",
                    borderRadius: 6,
                    border: "1px solid var(--gold)",
                  }}
                >
                  <span style={{ fontSize: 12, color: "var(--gold)", fontWeight: 700, flexShrink: 0 }}>
                    Meta anual (bruto):
                  </span>
                  <input
                    type="range"
                    min={500}
                    max={5000}
                    step={100}
                    value={snowGoal}
                    style={{ flex: 1, minWidth: 90, accentColor: "var(--gold)" }}
                    onInput={(e) => setSnowGoal(parseInt(e.currentTarget.value))}
                  />
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: "var(--gold)",
                      minWidth: 64,
                      textAlign: "right",
                    }}
                  >
                    {"€" + snowGoal.toLocaleString()}
                  </span>
                  <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 4 }}>
                    {
                      "→ €" + (snowGoal * (1 - (cfg?.taxRate || 0.28))).toFixed(0) + " líq." // M4 FIX: cfg.taxRate not hardcoded 0.72
                    }
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 14px",
                    minWidth: 0,
                    flexWrap: "wrap",
                    background: "var(--s2)",
                    borderRadius: 6,
                    border: "1px solid var(--blue)",
                  }}
                >
                  <span style={{ fontSize: 12, color: "var(--blue)", fontWeight: 700, flexShrink: 0 }}>
                    Aporte mensal:
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={Math.max(5000, Math.ceil(CFG_MONTHLY / 500) * 500)}
                    step={50}
                    value={snowMonthly}
                    style={{ flex: 1, minWidth: 90, accentColor: "var(--blue)" }}
                    onInput={(e) => setSnowMonthly(parseInt(e.currentTarget.value))}
                  />
                  <span
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: "var(--blue)",
                      minWidth: 64,
                      textAlign: "right",
                    }}
                  >
                    {"€" + snowMonthly.toLocaleString() + "/mês"}
                  </span>
                  <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 4 }}>
                    {"→ €" + ANNUAL_INJECTION.toLocaleString() + "/ano"}
                  </span>
                  {snowMonthly !== CFG_MONTHLY && (
                    <button
                      title={"Repor o valor guardado (€" + CFG_MONTHLY + "/mês)"}
                      onClick={() => setSnowMonthly(CFG_MONTHLY)}
                      style={{
                        background: "none",
                        border: "1px solid var(--border)",
                        borderRadius: 6,
                        color: "var(--muted)",
                        cursor: "pointer",
                        fontSize: 12,
                        padding: "2px 8px",
                        flexShrink: 0,
                      }}
                    >
                      {"↺ €" + CFG_MONTHLY}
                    </button>
                  )}
                </div>
              </div>
              <div
                style={{
                  display: "flex",
                  gap: 16,
                  marginBottom: 14,
                  fontSize: 11,
                  color: "var(--muted)",
                  flexWrap: "wrap",
                }}
              >
                <span>
                  {"Base: "}
                  <span className="font-semibold text-[var(--gold)]">
                    {"€" + baseInc.toFixed(0) + "/ano"}
                  </span>
                </span>
                <span>
                  {"Reforço: "}
                  <span style={{ fontWeight: 600, color: "var(--blue)" }}>
                    {"€" + snowMonthly + "/mês · €" + ANNUAL_INJECTION + "/ano"}
                  </span>
                </span>
                <span>
                  {"Yield: "}
                  <span style={{ fontWeight: 600, color: "var(--blue)" }}>{YIELD * 100 + "%"}</span>
                </span>
                <span>
                  {"Div growth: "}
                  <span className="font-semibold text-[var(--gold)]">{(dg * 100).toFixed(1).replace(".", ",") + "%"}</span>
                </span>
                <span>
                  {"Stock growth: "}
                  <span style={{ fontWeight: 600, color: "var(--blue)" }}>{(sg * 100).toFixed(1).replace(".", ",") + "%"}</span>
                </span>
                <span>
                  {"Inflação: "}
                  <span className="font-semibold text-[var(--red)]">{(ig * 100).toFixed(1).replace(".", ",") + "%"}</span>
                </span>
              </div>
              <div className="sim-split mb-4">
                <div className="sim-cards">
                  {MILESTONES.map((yr) => {
                    const nom = nominalInc(yr);
                    const real = realInc(yr);
                    const mult = baseInc > 0 ? nom / baseInc : 0;
                    const isGoal = nom >= GOAL_ANN;
                    return (
                      <div
                        key={yr}
                        style={{
                          background: "var(--s2)",
                          borderRadius: 6,
                          padding: "8px 6px",
                          textAlign: "center",
                          border: "1px solid " + (isGoal ? "var(--green)" : "var(--border)"),
                        }}
                      >
                        <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 3 }}>
                          {yr + "a · " + (new Date().getFullYear() + yr)}
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--gold)" }}>
                          {"€" + nom.toFixed(0)}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--red)", marginTop: 1 }}>
                          {"€" + real.toFixed(0) + " real"}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: isGoal ? "var(--green)" : "var(--muted)",
                            marginTop: 1,
                          }}
                        >
                          {isGoal ? "✅ meta" : "×" + mult.toFixed(1)}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="sim-chart">
                  <svg
                    viewBox={`0 0 ${W} ${H + 36}`}
                    style={{ width: "100%", height: "auto", overflow: "visible" }}
                  >
                    {
                      /* grid lines */
                      [0.25, 0.5, 0.75, 1].map((f) => (
                        <g key={f}>
                          <line
                            x1={PL}
                            y1={Math.round(H * (1 - f) * 0.95)}
                            x2={W - PR}
                            y2={Math.round(H * (1 - f) * 0.95)}
                            stroke="var(--border)"
                            strokeDasharray="3 4"
                            strokeWidth={0.7}
                          />
                          <text
                            x={PL - 4}
                            y={Math.round(H * (1 - f) * 0.95) + 4}
                            fontSize={9}
                            fill="var(--muted)"
                            textAnchor="end"
                          >
                            {"€" + ((maxV * f) / 1000).toFixed(0) + "k"}
                          </text>
                        </g>
                      ))
                    }
                    {
                      /* goal line */
                      GOAL_ANN <= maxV && (
                        <g>
                          <line
                            x1={PL}
                            y1={yp(GOAL_ANN)}
                            x2={W - PR}
                            y2={yp(GOAL_ANN)}
                            stroke="var(--green)"
                            strokeDasharray="4 3"
                            strokeWidth={1.2}
                            opacity={0.8}
                          />
                          <text
                            x={W - PR - 2}
                            y={yp(GOAL_ANN) - 4}
                            fontSize={9}
                            fill="var(--green)"
                            textAnchor="end"
                          >
                            {"€" + GOAL_ANN + "/ano"}
                          </text>
                        </g>
                      )
                    }
                    <line
                      x1={PL}
                      y1={yp(baseInc)}
                      x2={W - PR}
                      y2={yp(baseInc)}
                      stroke="var(--muted)"
                      strokeDasharray="2 4"
                      strokeWidth={0.6}
                      opacity={0.5}
                    />
                    <path
                      d={nomLine + ` L${xp(HORIZON).toFixed(1)},${H} L${xp(0).toFixed(1)},${H}Z`}
                      fill="var(--tier-ok)"
                      opacity={0.07}
                    />
                    <path
                      d={nomLine}
                      fill="none"
                      stroke="var(--tier-ok)"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <path
                      d={realLine}
                      fill="none"
                      stroke="var(--red)"
                      strokeWidth={1.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray="5 3"
                    />
                    {
                      /* milestone dots */
                      MILESTONES.map((yr) => {
                        const cx2 = xp(yr),
                          cy2 = yp(pts[yr].nom);
                        const isGoal = pts[yr].nom >= GOAL_ANN;
                        return (
                          <g key={yr}>
                            <circle
                              cx={cx2}
                              cy={cy2}
                              r={4}
                              fill={isGoal ? "var(--green)" : "var(--gold)"}
                              stroke="var(--surface)"
                              strokeWidth={2}
                            />
                            <text x={cx2} y={H + 20} textAnchor="middle" fontSize={9} fill="var(--muted)">
                              {yr + "a"}
                            </text>
                          </g>
                        );
                      })
                    }
                    <text x={xp(0)} y={H + 20} textAnchor="middle" fontSize={9} fill="var(--muted)">
                      hoje
                    </text>
                    <g>
                      <line x1={PL} y1={H + 32} x2={PL + 16} y2={H + 32} stroke="var(--tier-ok)" strokeWidth={2} />
                      <text x={PL + 20} y={H + 36} fontSize={9} fill="var(--muted)">
                        nominal
                      </text>
                      <line
                        x1={PL + 68}
                        y1={H + 32}
                        x2={PL + 84}
                        y2={H + 32}
                        stroke="var(--red)"
                        strokeWidth={1.5}
                        strokeDasharray="5 3"
                      />
                      <text x={PL + 88} y={H + 36} fontSize={9} fill="var(--muted)">
                        {"real (−" + snowInfl + "% inflação)"}
                      </text>
                    </g>
                  </svg>
                </div>
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
                {"€" + ANNUAL_INJECTION + "/ano novo capital · nominal "}
                <span className="text-gold">{"€" + nominalInc(30).toFixed(0)}</span>
                {" · real "}
                <span className="text-[var(--red)]">{"€" + realInc(30).toFixed(0)}</span>
                {" em 30 anos"}
              </div>
            </div>
          );
        })()
      }
      {
        /* ── Portfolio Value Goal 💼 ── */
        (() => {
          const HORIZON = 30;
          const MILESTONES = [3, 5, 10, 15, 20, 25, 30];
          const monthlySav = portMonthlySav;
          const annRet = portAnnRet / 100;
          const ig = portInfl / 100;
          const GOAL = portGoal;
          // Current portfolio value
          const currentVal = tv;
          // M7 FIX: monthly compounding FV formula — previous formula used annual contributions
          // which underestimates by ~€20k over 20yr at €500/mo at 7%
          const nomVal = (y: number) => {
            if (y === 0) return currentVal;
            const r12 = annRet / 12;
            const n = y * 12;
            if (Math.abs(annRet) < 0.0001) return currentVal + monthlySav * n;
            return currentVal * Math.pow(1 + r12, n) + monthlySav * ((Math.pow(1 + r12, n) - 1) / r12);
          };
          const realVal = (y: number) => nomVal(y) / Math.pow(1 + ig, y);
          const pts = Array.from({ length: HORIZON + 1 }, (_, i) => ({
            y: i,
            nom: nomVal(i),
            real: realVal(i),
          }));
          const maxV = Math.max(...pts.map((p) => p.nom), GOAL * 1.15);
          const W = 900,
            H = 300,
            PL = 54,
            PR = 8,
            iw = W - PL - PR;
          const xp = (i: number) => PL + i * (iw / HORIZON);
          const yp = (v: number) => H - Math.max(0, Math.round((v / maxV) * H * 0.95));
          const nomLine = pts
            .map((p, i) => `${i === 0 ? "M" : "L"}${xp(i).toFixed(1)},${yp(p.nom)}`)
            .join(" ");
          const realLine = pts
            .map((p, i) => `${i === 0 ? "M" : "L"}${xp(i).toFixed(1)},${yp(p.real)}`)
            .join(" ");
          const crossYear = pts.find((p) => p.y > 0 && p.nom >= GOAL)?.y;
          const pct = Math.min(currentVal / GOAL, 1);
          const pctLabel = (pct * 100).toFixed(1).replace(".", ",") + "%";
          return (
            <div className="card mt-4">
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 14,
                }}
              >
                <Shdr title="Objectivo de valor da carteira" />
                {crossYear ? (
                  <span style={{ fontSize: 12, color: "var(--green)", fontWeight: 700 }}>
                    {"meta em " + crossYear + " anos (" + (new Date().getFullYear() + crossYear) + ")"}
                  </span>
                ) : (
                  <span style={{ fontSize: 12, color: "var(--gold)", fontWeight: 700 }}>
                    {"meta: €" + GOAL.toLocaleString()}
                  </span>
                )}
              </div>
              <div className="mb-4">
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: 6,
                  }}
                >
                  {MicroLabel("Progresso actual", { tag: "span", weight: 400 })}
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: "var(--blue)" }}>
                      {"€" + fn(currentVal, 0) + " / €" + fn(GOAL, 0)}
                    </span>
                    <span
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: pct >= 1 ? "var(--green)" : "var(--gold)",
                      }}
                    >
                      {pctLabel}
                    </span>
                  </div>
                </div>
                <div
                  style={{
                    height: 12,
                    background: "var(--s2)",
                    borderRadius: 6,
                    overflow: "hidden",
                    border: "1px solid var(--border)",
                  }}
                >
                  <div
                    style={{
                      height: "100%",
                      width: pct * 100 + "%",
                      background:
                        pct >= 1 ? "var(--green)" : "linear-gradient(90deg,#1d4ed8,#3b82f6,var(--blue))",
                      borderRadius: 6,
                      transition: "width .6s",
                      position: "relative",
                    }}
                  >
                    {pct > 0.12 && (
                      <span
                        style={{
                          position: "absolute",
                          right: 6,
                          top: "50%",
                          transform: "translateY(-50%)",
                          fontSize: 11,
                          fontWeight: 700,
                          color: "#fff",
                        }}
                      >
                        {pctLabel}
                      </span>
                    )}
                  </div>
                </div>
              </div>
              <div
                className="grid grid-cols-1 gap-3 sm:grid-cols-3"
                style={{
                  padding: 16,
                  background: "var(--s2)",
                  borderRadius: 6,
                  border: "1px solid var(--border)",
                  marginBottom: 12,
                }}
              >
                <Slider
                  label="Poupança/mês"
                  value={portMonthlySav}
                  set={setPortMonthlySav}
                  min={0}
                  max={3000}
                  step={50}
                  color="var(--blue)"
                  fmt={(v) => "€" + v}
                />
                <Slider
                  label="Retorno anual"
                  value={portAnnRet}
                  set={setPortAnnRet}
                  min={0}
                  max={15}
                  step={0.5}
                  color="var(--gold)"
                />
                <Slider
                  label="Inflação"
                  value={portInfl}
                  set={setPortInfl}
                  min={0}
                  max={8}
                  step={0.5}
                  color="var(--red)"
                />
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 10,
                  marginBottom: 14,
                  padding: "10px 14px",
                  background: "var(--s2)",
                  borderRadius: 6,
                  border: "1px solid var(--blue)",
                }}
              >
                <span style={{ fontSize: 12, color: "var(--blue)", fontWeight: 700, flexShrink: 0 }}>
                  Objectivo Portfolio:
                </span>
                <input
                  type="range"
                  min={10000}
                  max={500000}
                  step={5000}
                  value={portGoal}
                  style={{ flex: 1, accentColor: "var(--blue)" }}
                  onInput={(e) => setPortGoal(parseInt(e.currentTarget.value))}
                />
                <span
                  style={{
                    fontSize: 13,
                    fontWeight: 700,
                    color: "var(--blue)",
                    minWidth: 80,
                    textAlign: "right",
                  }}
                >
                  {"€" + portGoal.toLocaleString()}
                </span>
              </div>
              <div className="sim-split mb-4">
                <div className="sim-cards">
                  {MILESTONES.map((yr) => {
                    const nom = nomVal(yr);
                    const real = realVal(yr);
                    const isGoal = nom >= GOAL;
                    return (
                      <div
                        key={yr}
                        style={{
                          background: "var(--s2)",
                          borderRadius: 6,
                          padding: "8px 4px",
                          textAlign: "center",
                          border: "1px solid " + (isGoal ? "var(--blue)" : "var(--border)"),
                        }}
                      >
                        <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 3 }}>
                          {yr + "a · " + (new Date().getFullYear() + yr)}
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--blue)" }}>
                          {"€" + Math.round(nom / 1000) + "k"}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--red)", marginTop: 1 }}>
                          {"€" + Math.round(real / 1000) + "k real"}
                        </div>
                        <div
                          style={{
                            fontSize: 11,
                            color: isGoal ? "var(--blue)" : "var(--muted)",
                            marginTop: 1,
                          }}
                        >
                          {isGoal ? "✅ meta" : ((nom / GOAL) * 100).toFixed(0).replace(".", ",") + "%"}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="sim-chart">
                  <svg
                    viewBox={`0 0 ${W} ${H + 36}`}
                    style={{ width: "100%", height: "auto", overflow: "visible" }}
                  >
                    {[0.25, 0.5, 0.75, 1].map((f) => (
                      <g key={f}>
                        <line
                          x1={PL}
                          y1={Math.round(H * (1 - f) * 0.95)}
                          x2={W - PR}
                          y2={Math.round(H * (1 - f) * 0.95)}
                          stroke="var(--border)"
                          strokeDasharray="3 4"
                          strokeWidth={0.7}
                        />
                        <text
                          x={PL - 4}
                          y={Math.round(H * (1 - f) * 0.95) + 4}
                          fontSize={9}
                          fill="var(--muted)"
                          textAnchor="end"
                        >
                          {"€" + ((maxV * f) / 1000).toFixed(0) + "k"}
                        </text>
                      </g>
                    ))}
                    {
                      /* goal line */
                      GOAL <= maxV && (
                        <g>
                          <line
                            x1={PL}
                            y1={yp(GOAL)}
                            x2={W - PR}
                            y2={yp(GOAL)}
                            stroke="var(--blue)"
                            strokeDasharray="4 3"
                            strokeWidth={1.2}
                            opacity={0.8}
                          />
                          <text
                            x={W - PR - 2}
                            y={yp(GOAL) - 4}
                            fontSize={9}
                            fill="var(--blue)"
                            textAnchor="end"
                          >
                            {"€" + Math.round(GOAL / 1000) + "k"}
                          </text>
                        </g>
                      )
                    }
                    <line
                      x1={PL}
                      y1={yp(currentVal)}
                      x2={W - PR}
                      y2={yp(currentVal)}
                      stroke="var(--muted)"
                      strokeDasharray="2 4"
                      strokeWidth={0.6}
                      opacity={0.5}
                    />
                    <path
                      d={nomLine + ` L${xp(HORIZON).toFixed(1)},${H} L${xp(0).toFixed(1)},${H}Z`}
                      fill="var(--blue)"
                      opacity={0.07}
                    />
                    <path
                      d={nomLine}
                      fill="none"
                      stroke="var(--blue)"
                      strokeWidth={2.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                    />
                    <path
                      d={realLine}
                      fill="none"
                      stroke="var(--red)"
                      strokeWidth={1.5}
                      strokeLinejoin="round"
                      strokeLinecap="round"
                      strokeDasharray="5 3"
                    />
                    {
                      /* milestone dots */
                      MILESTONES.map((yr) => {
                        const cx2 = xp(yr),
                          cy2 = yp(pts[yr].nom);
                        const isGoal = pts[yr].nom >= GOAL;
                        return (
                          <g key={yr}>
                            <circle
                              cx={cx2}
                              cy={cy2}
                              r={4}
                              fill={isGoal ? "var(--blue)" : "var(--blue)"}
                              stroke="var(--surface)"
                              strokeWidth={2}
                            />
                            <text x={cx2} y={H + 20} textAnchor="middle" fontSize={9} fill="var(--muted)">
                              {yr + "a"}
                            </text>
                          </g>
                        );
                      })
                    }
                    <text x={xp(0)} y={H + 20} textAnchor="middle" fontSize={9} fill="var(--muted)">
                      hoje
                    </text>
                    <g>
                      <line
                        x1={PL}
                        y1={H + 32}
                        x2={PL + 16}
                        y2={H + 32}
                        stroke="var(--blue)"
                        strokeWidth={2}
                      />
                      <text x={PL + 20} y={H + 36} fontSize={9} fill="var(--muted)">
                        nominal
                      </text>
                      <line
                        x1={PL + 68}
                        y1={H + 32}
                        x2={PL + 84}
                        y2={H + 32}
                        stroke="var(--red)"
                        strokeWidth={1.5}
                        strokeDasharray="5 3"
                      />
                      <text x={PL + 88} y={H + 36} fontSize={9} fill="var(--muted)">
                        {"real (−" + portInfl + "% inflação)"}
                      </text>
                    </g>
                  </svg>
                </div>
              </div>
              <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8 }}>
                {"€" +
                  fn(currentVal, 0) +
                  " actual · +€" +
                  (monthlySav * 12).toLocaleString() +
                  "/ano · retorno "}
                <span className="text-[var(--blue)]">{portAnnRet + "%"}</span>
                {" · nominal "}
                <span className="text-[var(--blue)]">{"€" + Math.round(nomVal(30) / 1000) + "k"}</span>
                {" · real "}
                <span className="text-[var(--red)]">{"€" + Math.round(realVal(30) / 1000) + "k"}</span>
                {" em 30 anos"}
              </div>
            </div>
          );
        })()
      }
      <div className="mt-4">
        <TaxPaidByYear pos={pos} sold={sold} income={income} wealth={wealth} cfg={cfg} />
      </div>
    </div>
  );
}
