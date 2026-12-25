import type { Config, Position, SetState } from '../types';
import { useState } from 'react';
import { Shdr } from '../components/ui';
import { isBond } from '../lib/assets';
import { calcHoldingYears } from '../lib/constants';
import { IRR_HELP, positionIrr } from '../lib/returns';
import { makeFxLookup } from '../lib/fx';
import { currencySymbol, fn, fp, getAv, getSoldDivTotal, getSoldIncomeTotal, getSoldSummary } from '../lib/fifo';

export function SoldPage({ sold, cfg }: { sold: Position[]; setSold?: SetState<Position[]>; cfg: Config }) {
  const SOLD = sold || [];
  const [soldFlt, setSoldFlt] = useState("TODAS");
  const fx = cfg?.fxEurUsd || 1.1; // 1 EUR = fx USD
  const toEur = (p: Position, val: number) => (p.cat === "USD" ? val / fx : val);
  // Delegate to shared top-level utility
  const holdingYears = (entry: string | null | undefined, exit: string | null | undefined) => calcHoldingYears(entry, exit);
  const isEtf = (p: Position) => !isBond(p) && (p.cat === "ETF" || (p.sec && p.sec.startsWith("ETF")));
  const soldAll = SOLD.filter(
    (p) => soldFlt === "TODAS" || (soldFlt === "Acções" && !isEtf(p) && !isBond(p)) ||
      (soldFlt === "ETFs" && isEtf(p)) ||
      (soldFlt === "Bonds" && isBond(p)),
  );
  const closedWithData = soldAll.filter((p) => {
    const s = getSoldSummary(p);
    return s.quantity > 0 && s.grossProceeds > 0 && s.costBasis > 0;
  });
  const closedPartial = soldAll.filter((p) => !closedWithData.includes(p));
  // All monetary totals in EUR (USD converted via fx rate)
  const { totCost, totReal, totDiv } = closedWithData.reduce(
    (acc, p) => ({
      totCost: acc.totCost + toEur(p, getSoldSummary(p).costBasis),
      totReal: acc.totReal + toEur(p, getSoldSummary(p).proceeds),
      totDiv: acc.totDiv + toEur(p, getSoldIncomeTotal(p)),
    }),
    { totCost: 0, totReal: 0, totDiv: 0 },
  );
  const totPl = totReal - totCost;
  const totTotal = totPl + totDiv;
  // read-only display helpers (editing happens in Config → 📁 Holdings - Sold)
  const noteTxt = (_t: string, p: Position) => <span className="text-[10px] text-[var(--muted)]">{p.note || "—"}</span>;
  const divIn = (_t: string, p: Position) => {
    // Non-distributive: EUR ETF with 0 div
    if (p && p.cat === "EUR" && getSoldIncomeTotal(p) === 0)
      return <span style={{ color: "var(--muted)", fontSize: 13 }}>-</span>;
    const divVal = getSoldIncomeTotal(p);
    return (
      <span
        style={{
          fontSize: 13,
          fontFamily: "var(--mono)",
          color: divVal > 0 ? "var(--green)" : "var(--muted)",
        }}
      >
        {divVal > 0 ? fn(divVal) : "—"}
      </span>
    );
  };
  return (
    <div>
      <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
        {["TODAS", "Acções", "ETFs", ...(SOLD.some(isBond) ? ["Bonds"] : [])].map((f) => (
          <button key={f} onClick={() => setSoldFlt(f)} className={"fb" + (soldFlt === f ? " on" : "")}>
            {f === "TODAS" ? "Todas" : f}
          </button>
        ))}
      </div>
      <Shdr title="Posições Fechadas" />
      {(() => {
        const byYear = closedWithData.reduce<Record<string, Position[]>>((a, p) => {
          const exitDate = getSoldSummary(p).exitDate;
          const y = exitDate ? exitDate.slice(0, 4) : "—";
          return { ...a, [y]: [...(a[y] || []), p] };
        }, {});
        const years = Object.keys(byYear).sort((a, b) => Number(b) - Number(a));
        const headers = [
          "Ticker",
          "Qtd",
          "Data Compra",
          "Valor Compra",
          "Data Venda",
          "Valor Venda",
          "Duração",
          "Realizado",
          "Div./Juros",
          "Total",
          "P&L%",
          "Total%",
          "IRR",
        ];
        const fxl = makeFxLookup(cfg);
        const renderRow = (p: Position) => {
          const sym = currencySymbol(p.cat);
          const summary = getSoldSummary(p);
          const av = summary.quantity > 0 ? summary.costBasis / summary.quantity : getAv(p);
          const cost = summary.costBasis,
            pl = summary.pl,
            plp = cost > 0 ? pl / cost : null;
          const div = getSoldIncomeTotal(p);
          const total = pl + div;
          const totalp = cost > 0 ? total / cost : null;
          const yrs = holdingYears(summary.entryDate, summary.exitDate);
          const irr = positionIrr(p, cfg, false, fxl);
          const yrsLabel =
            yrs != null ? (yrs < 1 ? (yrs * 12).toFixed(0) + "m" : yrs.toFixed(1) + "y") : null;
          return (
            <tr key={(p.id || p.t) + "|" + (p.exit || getSoldSummary(p).exitDate)}>
              <td className="font-semibold">{p.t.replace(/_[12]$/, "")}</td>
              <td
                style={{ textAlign: "right", color: "var(--muted)", fontFamily: "var(--mono)", fontSize: 12 }}
              >
                {fn(summary.quantity, summary.quantity % 1 === 0 ? 0 : 2)}
              </td>
              <td>{summary.entryDate || "—"}</td>
              <td className="text-muted">{sym + fn(av)}</td>
              <td>{summary.exitDate || "—"}</td>
              <td>{sym + fn(summary.averageSellPrice)}</td>
              <td className="mono-sm-muted">{yrsLabel || "—"}</td>
              <td className={pl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}>
                {(pl >= 0 ? "+" : "-") + sym + fn(Math.abs(pl))}
              </td>
              <td>{divIn(p.t, p)}</td>
              <td className={"font-bold " + (total >= 0 ? "text-[var(--green)]" : "text-[var(--red)]")}>
                {(total >= 0 ? "+" : "-") + sym + fn(Math.abs(total))}
              </td>
              <td
                className={
                  "font-bold " + (plp != null ? (plp >= 0 ? "text-[var(--green)]" : "text-[var(--red)]") : "")
                }
              >
                {plp != null ? fp(plp) : "—"}
              </td>
              <td
                className={
                  "font-bold " +
                  (totalp != null ? (totalp >= 0 ? "text-[var(--green)]" : "text-[var(--red)]") : "")
                }
              >
                {totalp != null ? fp(totalp) : "—"}
              </td>
              <td
                className={irr != null ? (irr >= 0 ? "text-[var(--green)]" : "text-[var(--red)]") : "text-muted"}
                title={irr == null ? "Menos de 1 ano entre a compra e a venda, ou sem transacções" : undefined}
              >
                {irr != null ? fp(irr) : "—"}
              </td>
            </tr>
          );
        };
        return (
          <div>
            {years.map((y) => {
              const rows = byYear[y];
              const yTotCost = rows.reduce((s, p) => s + toEur(p, getSoldSummary(p).costBasis), 0);
              const yTotReal = rows.reduce((s, p) => s + toEur(p, getSoldSummary(p).proceeds), 0);
              const yTotPl = rows.reduce((s, p) => s + toEur(p, getSoldSummary(p).pl), 0);
              const yTotDiv = rows.reduce((s, p) => s + toEur(p, getSoldDivTotal(p)), 0);
              const yTotTotal = yTotPl + yTotDiv;
              return (
                <div key={y} style={{ marginTop: 24, marginBottom: 20 }}>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: "var(--gold)",
                      marginBottom: 6,
                      letterSpacing: ".06em",
                    }}
                  >
                    {y}
                  </div>
                  <div className="card-table overflow-x-auto">
                    <table>
                      <thead>
                        <tr>
                          {headers.map((x) => (
                            <th key={x} title={x === "IRR" ? IRR_HELP : undefined}>{x}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map(renderRow)}
                        <tr className="bg-[var(--s2)]">
                          <td className="font-semibold text-[var(--gold)]">{y + " TOTAL"}</td>
                          <td />
                          <td />
                          <td className="text-muted">{"€" + fn(yTotCost)}</td>
                          <td />
                          <td className="text-muted">{"€" + fn(yTotReal)}</td>
                          <td />
                          <td className={yTotPl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}>
                            {(yTotPl >= 0 ? "+" : "-") + "€" + fn(Math.abs(yTotPl))}
                          </td>
                          <td className="text-[var(--green)]">{yTotDiv > 0 ? "€" + fn(yTotDiv) : "—"}</td>
                          <td
                            className={
                              "font-bold " + (yTotTotal >= 0 ? "text-[var(--green)]" : "text-[var(--red)]")
                            }
                          >
                            {(yTotTotal >= 0 ? "+" : "-") + "€" + fn(Math.abs(yTotTotal))}
                          </td>
                          <td colSpan={3} />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
            {closedPartial.length > 0 && (
              <div style={{ marginTop: 12, opacity: 0.7 }}>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: "var(--muted)",
                    marginBottom: 6,
                    textTransform: "uppercase",
                    letterSpacing: ".06em",
                  }}
                >
                  Sem dados suficientes
                </div>
                {closedPartial.map((p) => (
                  <div
                    key={p.t}
                    style={{
                      fontSize: 13,
                      padding: "4px 0",
                      borderBottom: "1px solid var(--border)",
                      color: "var(--muted)",
                      display: "flex",
                      gap: 12,
                    }}
                  >
                    <span className="font-semibold">{p.t}</span>
                    <span>{noteTxt(p.t, p)}</span>
                  </div>
                ))}
              </div>
            )}
            <div
              style={{
                marginTop: 12,
                padding: "8px 12px",
                background: "var(--s2)",
                borderRadius: 6,
                display: "flex",
                gap: 24,
                fontSize: 13,
                flexWrap: "wrap",
              }}
            >
              <span className="font-bold text-[var(--gold)]">TOTAL GERAL</span>
              <span className="text-muted">{"Compra: €" + fn(totCost)}</span>
              <span className="text-muted">{"Venda: €" + fn(totReal)}</span>
              <span className={totPl >= 0 ? "text-[var(--green)]" : "text-[var(--red)]"}>
                {"P&L: " + (totPl >= 0 ? "+" : "-") + "€" + fn(Math.abs(totPl))}
              </span>
              {totDiv > 0 && <span className="text-[var(--green)]">{"Div: €" + fn(totDiv)}</span>}
              <span className={"font-bold " + (totTotal >= 0 ? "text-[var(--green)]" : "text-[var(--red)]")}>
                {"Total: " + (totTotal >= 0 ? "+" : "-") + "€" + fn(Math.abs(totTotal))}
              </span>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
