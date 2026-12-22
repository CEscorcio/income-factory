import type { AppData, Config, Position, QualityItem } from '../types';
import { useState, useEffect, useMemo, useCallback } from 'react';
import { DgIn, TableSection } from '../components/BarChart';
import { payoutMetricColor, scoreColor, yieldMetricColor } from '../components/metricColors';
import { Shdr, TickerLink } from '../components/ui';
import { CUR_YEAR, DCFG, YEARS } from '../lib/constants';
import { fn, getSoldDivTotal } from '../lib/fifo';
import { buildQualMap, getIncome, getIncomeYear, hasDividend, mkTotals, normTicker } from '../lib/portfolio';
import { calcScore } from '../lib/scoring';
import { HoldingsEdit } from './TransactionsPage';

export function Income({
  pos,
  setPos,
  income,
  qual,
  setQual,
  sold,
  cfg,
  initialTab,
}: Pick<AppData, 'pos' | 'setPos' | 'income' | 'qual' | 'setQual' | 'sold' | 'cfg'> & { initialTab?: string }) {
  const [sf, setSf] = useState(String(CUR_YEAR - 1)); // last full year
  const [sd, setSd] = useState("desc");
  const qualMap = useMemo(() => buildQualMap(qual || []), [qual]);
  // Years shown in "Rendimento por Ano" — derived from years that actually have
  // dividend data (not from the earliest buy transaction), so a position bought
  // years before its first dividend doesn't produce an empty column.
  const displayYears = useMemo(() => {
    const yearsWithData = new Set([CUR_YEAR]);
    Object.values(income || {}).forEach((yr) => {
      Object.entries(yr || {}).forEach(([y, v]: [string, number]) => {
        if (v > 0) yearsWithData.add(Number(y));
      });
    });
    [...(pos || []), ...(sold || [])].forEach((p) => {
      Object.entries(p.divByYear || {}).forEach(([y, v]) => {
        if (v > 0) yearsWithData.add(Number(y));
      });
    });
    return YEARS.filter((y) => yearsWithData.has(y));
  }, [pos, sold, income]);
  // when called from Conf the tab is driven externally via initialTab
  const [qtab, setQtab] = useState(initialTab || "income");
  // Fix: sync internal qtab whenever the parent changes initialTab prop
  useEffect(() => {
    if (initialTab && initialTab !== qtab) setQtab(initialTab);
  }, [initialTab]);
  const { stocksUSD, stocksEUR } = useMemo(
    () =>
      pos.reduce(
        (a, p) => {
          if (!hasDividend(p, qualMap, income)) return a;
          p.cat === "USD" ? a.stocksUSD.push(p) : a.stocksEUR.push(p);
          return a;
        },
        { stocksUSD: [] as Position[], stocksEUR: [] as Position[] },
      ),
    [pos, qualMap, income],
  );
  const ts = (f: string) => {
    if (sf === f) setSd((d) => (d === "desc" ? "asc" : "desc"));
    else {
      setSf(f);
      setSd("desc");
    }
  };
  const SA = (f: string) => (sf === f ? (sd === "desc" ? " ↓" : " ↑") : "");
  const sortGrp = useCallback(
    (grp: Position[]) =>
      [...grp].sort((a, b) => {
        const yk = parseInt(sf);
        if (!isNaN(yk)) {
          const va = getIncomeYear(income, a.t, yk),
            vb = getIncomeYear(income, b.t, yk);
          return sd === "desc" ? vb - va : va - vb;
        }
        if (sf === "ticker") return sd === "asc" ? a.t.localeCompare(b.t) : b.t.localeCompare(a.t);
        if (sf === "total") {
          const va = getIncome(income, a.t),
            vb = getIncome(income, b.t);
          return sd === "desc" ? vb - va : va - vb;
        }
        return 0;
      }),
    [sf, sd, income],
  );
  const sortedUSD = useMemo(() => sortGrp(stocksUSD), [stocksUSD, sf, sd, income]);
  const sortedEUR = useMemo(() => sortGrp(stocksEUR), [stocksEUR, sf, sd, income]);
  // Writes directly to the position's own divByYear (setPos), instead of a
  // separate income state — dividend history lives on the position itself.
  const upd = (ticker: string, year: number | string, v: string) => {
    const val = parseFloat(v) || 0;
    setPos((prev) =>
      prev.map((p) =>
        p.t !== ticker
          ? p
          : {
              ...p,
              divByYear: { ...(p.divByYear || {}), [year]: val },
            },
      ),
    );
  };
  const totUSD = useMemo(() => mkTotals(stocksUSD, income), [stocksUSD, income]);
  const totEUR = useMemo(() => mkTotals(stocksEUR, income), [stocksEUR, income]);
  const rowTotal = (t: string) => getIncome(income, t);
  /* Helper: sum divByYear across all years for a sold position */
  const getSoldDivByYear = (p: Position, y: number | string) => (p.divByYear && p.divByYear[y]) || 0;
  /* Sold positions split by currency (only those with div data) */
  const { soldUSD, soldEUR } = useMemo(() => {
    const exitDate = (p: Position): string =>
      p.exit ||
      p.transactions
        ?.slice()
        .sort((x, y) => y.date.localeCompare(x.date))
        .find((t) => t.type === "sell")?.date ||
      "";
    const byExit = (a: Position, b: Position) => exitDate(b).localeCompare(exitDate(a));
    const res = (sold || []).reduce(
      (a, p) => {
        const hasDivData = p.divByYear || (p.div || 0) > 0;
        if (!hasDivData) return a;
        p.cat === "USD" ? a.soldUSD.push(p) : a.soldEUR.push(p);
        return a;
      },
      { soldUSD: [] as Position[], soldEUR: [] as Position[] },
    );
    res.soldUSD.sort(byExit);
    res.soldEUR.sort(byExit);
    return res;
  }, [sold]);
  /* Totals per year for sold positions */
  const totSoldUSD = useMemo(
    () =>
      Object.fromEntries(
        [...YEARS, "total"].map((y) =>
          y === "total"
            ? ["total", soldUSD.reduce((s, p) => s + getSoldDivTotal(p), 0)]
            : [y, soldUSD.reduce((s, p) => s + getSoldDivByYear(p, y), 0)],
        ),
      ),
    [soldUSD],
  );
  const totSoldEUR = useMemo(
    () =>
      Object.fromEntries(
        [...YEARS, "total"].map((y) =>
          y === "total"
            ? ["total", soldEUR.reduce((s, p) => s + getSoldDivTotal(p), 0)]
            : [y, soldEUR.reduce((s, p) => s + getSoldDivByYear(p, y), 0)],
        ),
      ),
    [soldEUR],
  );
  /* Total dividends received since inception (open + sold positions) */
  // ── Qual editing (moved from Qualidade page) ─────────────────────────────
  // calcScore is global — defined at top level
  const [qualLastUpdate, setQualLastUpdate] = useState("");
  function updQ(ticker: string, field: string, raw: string | number | null) {
    const v = raw === "" || raw === null ? null : parseFloat(String(raw));
    const parsed = v == null || isNaN(v) ? null : v;
    setQual((prev) => {
      const next = prev.map((q) => {
        if (q.t !== ticker) return q;
        const updated: QualityItem = { ...q, [field]: parsed };
        updated.sc = calcScore(updated);
        return updated;
      });
      return next;
    });
    setQualLastUpdate(
      new Date().toLocaleString("pt-PT", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }),
    );
  }
  // Values taken from the thesis data are read-only here (lib/autoQuality).
  const autoIn = (q: QualityItem, field: string) =>
    q.auto?.includes(field)
      ? { className: "ed ed-auto", readOnly: true, title: "Automático: calculado a partir dos dados da tese" }
      : { className: "ed" };
  const qualSorted = useMemo(() => [...qual].sort((a, b) => (b.sc || 0) - (a.sc || 0)), [qual]);
  const activeTickers = useMemo(
    () => new Set((pos || []).filter((p) => p.n > 0).map((p) => normTicker(p.t))),
    [pos],
  );
  const TH = ({ f, label, align }: { f: string; label: string; align?: 'left' | 'right' | 'center' }) => (
    <th
      className="srt cursor-pointer hover:text-slate-200"
      style={align ? { textAlign: align } : {}}
      onClick={() => ts(f)}
    >
      {label + SA(f)}
    </th>
  );
  const tabBtn = (id: string, label: string) => (
    <button
      onClick={() => setQtab(id)}
      style={{
        padding: "6px 14px",
        borderRadius: 6,
        border: "1px solid",
        cursor: "pointer",
        fontSize: 13,
        fontWeight: 600,
        background: qtab === id ? "var(--surface)" : "transparent",
        borderColor: qtab === id ? "var(--border)" : "transparent",
        color: qtab === id ? "var(--text)" : "var(--muted)",
      }}
    >
      {label}
    </button>
  );
  return (
    <div>
      {!initialTab && (
        <div style={{ display: "flex", gap: 8, marginBottom: 16 }}>
          {tabBtn("metricas", "Quality Score")}
          {tabBtn("holdings", "Holdings")}
          {tabBtn("income", "Activas - Income")}
        </div>
      )}
      {qtab === "income" && (
        <div>
          <Shdr title="Rendimento por Ano (Valor Bruto)" />
          <div className="card-table overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <TH f="ticker" label="Ticker" align="left" />
                  <th
                    style={{ color: "var(--muted)", fontStyle: "italic", fontSize: 12, whiteSpace: "nowrap" }}
                  >
                    Est. Atual
                  </th>
                  {displayYears.map((y) => (
                    <TH key={y} f={String(y)} label={String(y)} />
                  ))}
                  <TH f="total" label="Total" />
                </tr>
              </thead>
              <TableSection
                grp={sortedUSD}
                tots={totUSD}
                sm="$"
                label="Acções USD"
                headerBg="var(--s2)"
                qualMap={qualMap}
                displayYears={displayYears}
                income={income}
                upd={upd}
                rowTotal={rowTotal}
              />
              <TableSection
                grp={sortedEUR}
                tots={totEUR}
                sm="€"
                label="Acções EUR + ETFs"
                headerBg="var(--bg-green)"
                qualMap={qualMap}
                displayYears={displayYears}
                income={income}
                upd={upd}
                rowTotal={rowTotal}
              />
            </table>
          </div>
          {
            /* ── Sold Positions Dividends — only in standalone Income page, not Config ── */
            !initialTab && (soldUSD.length > 0 || soldEUR.length > 0) && (
              <div className="mt-6">
                <Shdr
                  title="Dividendos — Posições Fechadas"
                  hint="Rendimento por ano durante o período de detenção · Edita divByYear no portfolio.json"
                />
                {
                  (() => {
                    const DIV_YEARS = YEARS.filter((y) => y >= 2023);
                    return (
                      <div className="card-table overflow-x-auto">
                        <table>
                          <thead>
                            <tr>
                              <th>Ticker</th>
                              <th className="text-[10px] text-[var(--muted)]">Entrada</th>
                              <th className="text-[10px] text-[var(--muted)]">Saída</th>
                              {DIV_YEARS.map((y) => (
                                <th
                                  key={y}
                                  style={{
                                    textAlign: "right",
                                    fontSize: 12,
                                    color: y === CUR_YEAR ? "var(--gold)" : "var(--muted)",
                                  }}
                                >
                                  {String(y)}
                                </th>
                              ))}
                              <th className="text-right">Total</th>
                              <th style={{ textAlign: "right", fontSize: 12, color: "var(--muted)" }}>
                                div (ref)
                              </th>
                            </tr>
                          </thead>
                          {
                            /* USD sold */
                            soldUSD.length > 0 && (
                              <tbody>
                                <tr style={{ background: "var(--s2)" }}>
                                  <td
                                    colSpan={DIV_YEARS.length + 5}
                                    style={{
                                      padding: "8px 12px",
                                      fontSize: 12,
                                      fontWeight: 700,
                                      letterSpacing: ".06em",
                                      textTransform: "uppercase",
                                      color: "var(--blue)",
                                    }}
                                  >
                                    [ VENDIDAS USD ]
                                  </td>
                                </tr>
                                {soldUSD.map((p) => {
                                  const tot = getSoldDivTotal(p);
                                  const sym = "$";
                                  return (
                                    <tr key={p.t} style={{ opacity: 0.85 }}>
                                      <td>
                                        <span className="font-semibold text-[var(--muted)]">
                                          {p.name || p.t}
                                        </span>
                                        <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 6 }}>
                                          {p.t}
                                        </span>
                                        <span
                                          style={{
                                            marginLeft: 6,
                                            fontSize: 11,
                                            padding: "1px 5px",
                                            borderRadius: 6,
                                            background: "var(--bg-ok)",
                                            color: "var(--gold)",
                                            fontWeight: 700,
                                          }}
                                        >
                                          VENDIDA
                                        </span>
                                      </td>
                                      <td className="text-[10px] text-[var(--muted)]">
                                        {(p.entry || "—").slice(0, 7)}
                                      </td>
                                      <td style={{ fontSize: 12, color: "var(--red)" }}>
                                        {(p.exit || "—").slice(0, 7)}
                                      </td>
                                      {DIV_YEARS.map((y) => {
                                        const v = getSoldDivByYear(p, y);
                                        const inPeriod = p.divByYear && y in p.divByYear;
                                        return (
                                          <td
                                            key={y}
                                            style={{
                                              textAlign: "right",
                                              color: inPeriod
                                                ? v > 0
                                                  ? "var(--green)"
                                                  : "var(--muted)"
                                                : "var(--s2)",
                                              fontSize: 13,
                                            }}
                                          >
                                            {inPeriod ? (v > 0 ? sym + fn(v) : "—") : "·"}
                                          </td>
                                        );
                                      })}
                                      <td
                                        style={{
                                          textAlign: "right",
                                          fontWeight: 700,
                                          color: tot > 0 ? "var(--green)" : "var(--muted)",
                                        }}
                                      >
                                        {tot > 0 ? sym + fn(tot) : "—"}
                                      </td>
                                      <td className="mono-sm-italic text-right">
                                        {(p.div || 0) > 0 ? sym + fn(p.div) : "—"}
                                      </td>
                                    </tr>
                                  );
                                })}
                                <tr className="bg-[var(--s2)]">
                                  <td colSpan={3}>
                                    <span style={{ fontWeight: 600, color: "var(--blue)", fontSize: 13 }}>
                                      $ TOTAL VENDIDAS
                                    </span>
                                  </td>
                                  {DIV_YEARS.map((y) => (
                                    <td
                                      key={y}
                                      style={{
                                        textAlign: "right",
                                        fontWeight: 600,
                                        fontSize: 13,
                                        color: y === CUR_YEAR ? "var(--gold)" : "var(--text)",
                                      }}
                                    >
                                      {totSoldUSD[y] > 0 ? "$" + fn(totSoldUSD[y]) : "—"}
                                    </td>
                                  ))}
                                  <td style={{ textAlign: "right", fontWeight: 700, color: "var(--green)" }}>
                                    {totSoldUSD.total > 0 ? "$" + fn(totSoldUSD.total) : "—"}
                                  </td>
                                  <td />
                                </tr>
                              </tbody>
                            )
                          }
                          {
                            /* EUR sold */
                            soldEUR.length > 0 && (
                              <tbody>
                                <tr style={{ background: "var(--bg-green)" }}>
                                  <td
                                    colSpan={DIV_YEARS.length + 5}
                                    style={{
                                      padding: "8px 12px",
                                      fontSize: 12,
                                      fontWeight: 700,
                                      letterSpacing: ".06em",
                                      textTransform: "uppercase",
                                      color: "var(--green)",
                                    }}
                                  >
                                    [ VENDIDAS EUR ]
                                  </td>
                                </tr>
                                {soldEUR.map((p) => {
                                  const tot = getSoldDivTotal(p);
                                  const sym = "€";
                                  return (
                                    <tr key={p.t} style={{ opacity: 0.85 }}>
                                      <td>
                                        <span className="font-semibold text-[var(--muted)]">
                                          {p.name || p.t}
                                        </span>
                                        <span style={{ fontSize: 11, color: "var(--muted)", marginLeft: 6 }}>
                                          {p.t}
                                        </span>
                                        <span
                                          style={{
                                            marginLeft: 6,
                                            fontSize: 11,
                                            padding: "1px 5px",
                                            borderRadius: 6,
                                            background: "var(--bg-ok)",
                                            color: "var(--gold)",
                                            fontWeight: 700,
                                          }}
                                        >
                                          VENDIDA
                                        </span>
                                      </td>
                                      <td className="text-[10px] text-[var(--muted)]">
                                        {(p.entry || "—").slice(0, 7)}
                                      </td>
                                      <td style={{ fontSize: 12, color: "var(--red)" }}>
                                        {(p.exit || "—").slice(0, 7)}
                                      </td>
                                      {DIV_YEARS.map((y) => {
                                        const v = getSoldDivByYear(p, y);
                                        const inPeriod = p.divByYear && y in p.divByYear;
                                        return (
                                          <td
                                            key={y}
                                            style={{
                                              textAlign: "right",
                                              color: inPeriod
                                                ? v > 0
                                                  ? "var(--green)"
                                                  : "var(--muted)"
                                                : "var(--s2)",
                                              fontSize: 13,
                                            }}
                                          >
                                            {inPeriod ? (v > 0 ? sym + fn(v) : "—") : "·"}
                                          </td>
                                        );
                                      })}
                                      <td
                                        style={{
                                          textAlign: "right",
                                          fontWeight: 700,
                                          color: tot > 0 ? "var(--green)" : "var(--muted)",
                                        }}
                                      >
                                        {tot > 0 ? sym + fn(tot) : "—"}
                                      </td>
                                      <td className="mono-sm-italic text-right">
                                        {(p.div || 0) > 0 ? sym + fn(p.div) : "—"}
                                      </td>
                                    </tr>
                                  );
                                })}
                                <tr className="bg-[var(--s2)]">
                                  <td colSpan={3}>
                                    <span style={{ fontWeight: 600, color: "var(--green)", fontSize: 13 }}>
                                      € TOTAL VENDIDAS
                                    </span>
                                  </td>
                                  {DIV_YEARS.map((y) => (
                                    <td
                                      key={y}
                                      style={{
                                        textAlign: "right",
                                        fontWeight: 600,
                                        fontSize: 13,
                                        color: y === CUR_YEAR ? "var(--gold)" : "var(--text)",
                                      }}
                                    >
                                      {totSoldEUR[y] > 0 ? "€" + fn(totSoldEUR[y]) : "—"}
                                    </td>
                                  ))}
                                  <td style={{ textAlign: "right", fontWeight: 700, color: "var(--green)" }}>
                                    {totSoldEUR.total > 0 ? "€" + fn(totSoldEUR.total) : "—"}
                                  </td>
                                  <td />
                                </tr>
                              </tbody>
                            )
                          }
                        </table>
                      </div>
                    );
                  })() // end DIV_YEARS IIFE
                }
              </div>
            )
          }
        </div>
      )}
      {
        qtab === "metricas" && (
          <div>
            <Shdr
              title="Quality Score"
              hint={qualLastUpdate ? "Última actualização: " + qualLastUpdate : ""}
            />
            <div className="kpi-sub" style={{ margin: "-4px 0 10px" }}>
              Caixas tracejadas: valores automáticos, calculados a partir dos dados da tese (último ano; crescimento do EPS e da receita: mediana dos últimos 5 anos; crescimento do dividendo pelo histórico). As restantes editam-se à mão.
            </div>
            <div className="card-table sticky-head">
              <table>
                <thead>
                  <tr>
                    {[
                      "Ticker",
                      "Score",
                      "DivGr 1A",
                      "DivGr 3A",
                      "DivGr 5A",
                      "DivGr 10A",
                      "Payout %",
                      "Yield %",
                      "Buyback %",
                      "EPS Gr%",
                      "Debt x",
                      "ROIC %",
                      "FCF %",
                      "Rev Gr%",
                      "Op Mar%",
                    ].map((x) => (
                      <th key={x}>{x}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {qualSorted
                    .filter((q) => activeTickers.has(normTicker(q.t)))
                    .map((q) => {
                      const s = scoreColor(q.sc);
                      const payoutColor = payoutMetricColor(q.py);
                      const yieldColor = yieldMetricColor(q.dy);
                      return (
                        <tr key={q.t + "|" + q.sc + "|" + (q.auto || []).join()}>
                          <td className="font-semibold">
                            <TickerLink t={q.t} className="font-mono" />
                          </td>
                          <td>
                            <span
                              className="badge"
                              style={{
                                background: s.bg,
                                color: s.fg,
                                fontFamily: "var(--mono)",
                                minWidth: 32,
                                textAlign: "center",
                              }}
                            >
                              {q.sc}
                            </span>
                          </td>
                          <DgIn q={q} field="g1" updQ={updQ} />
                          <DgIn q={q} field="g3" updQ={updQ} />
                          <DgIn q={q} field="g5" updQ={updQ} />
                          <DgIn q={q} field="g10" updQ={updQ} />
                          <td>
                            <input
                              {...autoIn(q, "py")}
                              style={{ width: 64, color: payoutColor.color, background: payoutColor.bg }}
                              defaultValue={q.py != null ? (q.py * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "py",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "dy")}
                              style={{ width: 64, color: yieldColor.color, background: yieldColor.bg }}
                              defaultValue={q.dy != null ? (q.dy * 100).toFixed(2) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "dy",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "buyback")}
                              style={{ width: 64, color: "var(--gold)" }}
                              defaultValue={q.buyback != null ? (q.buyback * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "buyback",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "eps")}
                              style={{
                                width: 64,
                                color:
                                  q.eps != null
                                    ? q.eps < 0
                                      ? "var(--red)"
                                      : q.eps < 0.05
                                        ? "var(--gold)"
                                        : "var(--green)"
                                    : "var(--muted)",
                              }}
                              defaultValue={q.eps != null ? (q.eps * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "eps",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "debt")}
                              style={{
                                width: 60,
                                color:
                                  q.debt != null
                                    ? q.debt < 1.5
                                      ? "var(--green)"
                                      : q.debt < 3.5
                                        ? "var(--gold)"
                                        : "var(--red)"
                                    : "var(--muted)",
                              }}
                              defaultValue={q.debt != null ? q.debt.toFixed(1) : ""}
                              placeholder="x"
                              onBlur={(e) =>
                                updQ(q.t, "debt", e.target.value === "" ? null : parseFloat(e.target.value))
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "roic")}
                              style={{
                                width: 64,
                                color:
                                  q.roic != null
                                    ? q.roic >= 0.2
                                      ? "var(--green)"
                                      : q.roic >= 0.09
                                        ? "var(--gold)"
                                        : q.roic >= 0.02
                                          ? "var(--tier-warn)"
                                          : "var(--red)"
                                    : "var(--muted)",
                              }}
                              defaultValue={q.roic != null ? (q.roic * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "roic",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "fcf")}
                              style={{
                                width: 64,
                                color:
                                  q.fcf != null
                                    ? q.fcf >= 0.08
                                      ? "var(--green)"
                                      : q.fcf >= 0.05
                                        ? "var(--gold)"
                                        : q.fcf >= 0.03
                                          ? "var(--tier-warn)"
                                          : "var(--red)"
                                    : "var(--muted)",
                              }}
                              defaultValue={q.fcf != null ? (q.fcf * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "fcf",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "revgr")}
                              style={{
                                width: 64,
                                color:
                                  q.revgr != null
                                    ? q.revgr >= 0.12
                                      ? "var(--green)"
                                      : q.revgr >= 0.05
                                        ? "var(--gold)"
                                        : q.revgr >= 0.02
                                          ? "var(--tier-warn)"
                                          : "var(--red)"
                                    : "var(--muted)",
                              }}
                              defaultValue={q.revgr != null ? (q.revgr * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "revgr",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                          <td>
                            <input
                              {...autoIn(q, "opmar")}
                              style={{
                                width: 64,
                                color:
                                  q.opmar != null
                                    ? q.opmar >= 0.3
                                      ? "var(--green)"
                                      : q.opmar >= 0.15
                                        ? "var(--gold)"
                                        : q.opmar >= 0.05
                                          ? "var(--tier-warn)"
                                          : "var(--red)"
                                    : "var(--muted)",
                              }}
                              defaultValue={q.opmar != null ? (q.opmar * 100).toFixed(1) : ""}
                              placeholder="—"
                              onBlur={(e) =>
                                updQ(q.t, "opmar",
                                  e.target.value === "" ? null : parseFloat(e.target.value) / 100,
                                )
                              }
                              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                            />
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          </div>
        ) /* end qtab==='metricas' */
      }
      {qtab === "metricas" && (
        <div className="card-sm flex flex-wrap gap-4 mt-2">
          <div
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: "var(--muted)",
              marginRight: 8,
              alignSelf: "center",
            }}
          >
            LEGENDA:
          </div>
          {[
            ["⭐", "83-103", "Manter / Reforçar", "var(--green)"],
            ["🟩", "62-82", "Acompanhar", "var(--blue)"],
            ["🟨", "42-61", "Reavaliar", "var(--tier-ok)"],
            ["🟧", "21-41", "Candidato a Saída", "var(--tier-warn)"],
            ["🟥", "0-20", "Vender", "var(--red)"],
          ].map(([e, r, label, col]) => (
            <div key={r} style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ fontSize: 13 }}>{e}</span>
              <span style={{ fontSize: 12, color: col, fontWeight: 700 }}>{r}</span>
              <span className="mono-xs-muted">{label}</span>
            </div>
          ))}
        </div>
      )}
      {qtab === "metricas" && (
        <div className="card-sm mt-3" style={{ fontSize: 13, lineHeight: 1.7 }}>
          {"Para preencher os dados, consulte "}
          <a
            href="https://fiscal.ai/company/NYSE-VICI/financials/income-statement/annual/"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--blue)", textDecoration: "underline" }}
          >
            Fiscal.ai
          </a>
          {" e carregue o template "}
          <strong>Scoring System</strong>
          {" em "}
          <strong>Template Metrics</strong>
          {". Para REITs, use "}
          <a
            href="https://alreits.com/dashboard"
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "var(--blue)", textDecoration: "underline" }}
          >
            Alreits
          </a>
          {" para consultar o payout ratio."}
        </div>
      )}
      {qtab === "holdings" && <HoldingsEdit pos={pos} setPos={setPos} cfg={cfg} qual={qual} />}
    </div>
  );
}
// Statutory (no-treaty) withholding rate for a country flag: cfg.whtByCountry[flag].domestic,
// else DCFG's table. null when unknown.
export function domesticWhtRate(cfg: Config | null | undefined, flag: string): number | null {
  const v = ((cfg && cfg.whtByCountry) || {})[flag]?.domestic ?? DCFG.whtByCountry[flag]?.domestic;
  return Number.isFinite(v) ? v : null;
}
