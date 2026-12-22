import type { AppData, Cat, JurosRow, Position, Transaction } from '../types';
import { MONEY2 } from '../lib/fifo';

const notNull = <T,>(v: T | null | undefined): v is T => v != null;
// Per-year amount from a year-keyed record (income byYear, divByYear or a juros row).
type YearRecord = Record<string, unknown>;
const yearNum = (r: YearRecord | null | undefined, y: string): number => Number(r?.[y]) || 0;
import { useState, useMemo, Fragment } from 'react';
import { InfoTooltip, Kpi, MicroLabel, Shdr, TickerLink } from '../components/ui';
import { CUR_YEAR, YEARS } from '../lib/constants';
import { currencySymbol, fifoEngine, fn, getAv, getSoldDivByYear } from '../lib/fifo';
import { makeFxLookup } from '../lib/fx';
import { buildPosMap, getIncomeYear, normTicker } from '../lib/portfolio';
import { applyAnnualCapitalGainsTax, buildCapitalGainsEvents, whtRateForCountry } from '../lib/tax';
import { domesticWhtRate } from './IncomeTab';
import { SummaryCard } from './NetWorthPage';

// ── Imposto Pago por Ano (dividendos + juros + mais-valias), shown on the Analytics page ──
export function TaxPaidByYear({ pos, sold, income, wealth, cfg }: Pick<AppData, 'pos' | 'sold' | 'income' | 'wealth' | 'cfg'>) {
  const pc = cfg?.posCountry || {};
  // M2 FIX: derive start year from actual data, not hardcoded >= 2023
  const dataStartYear = Math.min(
    ...[...(pos || []), ...(sold || [])].flatMap((p) =>
      (p.transactions || []).map((t: Transaction) => parseInt(t.date?.slice(0, 4) || "9999")),
    ),
    ...Object.values(income || {}).flatMap((yr) => Object.keys(yr).map(Number)),
    CUR_YEAR,
  );
  const TAX_YEARS = YEARS.filter((y) => y >= Math.max(2020, dataStartYear));
  const fxL = makeFxLookup(cfg);
  const TAX_RATE = cfg?.taxRate || 0.28;
  const capitalGains = applyAnnualCapitalGainsTax(buildCapitalGainsEvents(pos, sold, fxL.on, TAX_RATE));
  const taxRows = TAX_YEARS.map((y) => {
    let whtPaid = 0,
      irsDiv = 0,
      totalDiv = 0;
    let totalJuros = 0,
      irsJuros = 0;
    let totalGains = 0,
      irsGains = 0;
    // ── Dividendos: activas ──
    pos.forEach((p) => {
      const div = getIncomeYear(income, p.t, y);
      if (!div) return;
      const divEur = p.cat === "USD" ? div / fxL.avg(String(y)) : div;
      totalDiv += divEur;
      const flag = p.country || pc[p.t] || "🌐";
      const whtRate = whtRateForCountry(cfg, flag);
      const whtAmt = divEur * whtRate;
      whtPaid += whtAmt;
      irsDiv += Math.max(0, divEur * TAX_RATE - whtAmt);
    });
    // ── Dividendos: vendidas ──
    (sold || []).forEach((p) => {
      const div = getSoldDivByYear(p, y);
      if (!div) return;
      const divEur = p.cat === "USD" ? div / fxL.avg(String(y)) : div;
      totalDiv += divEur;
      const flag = p.country || pc[p.t] || "🌐";
      const whtRate = whtRateForCountry(cfg, flag);
      const whtAmt = divEur * whtRate;
      whtPaid += whtAmt;
      irsDiv += Math.max(0, divEur * TAX_RATE - whtAmt);
    });
    // ── Juros (Certificados de Aforro + Depósitos) ──
    const ys = String(y);
    (wealth?.juros || []).forEach((r) => {
      const j = yearNum(r, ys);
      if (!j) return;
      totalJuros += j;
      irsJuros += j * TAX_RATE; // sem WHT, tributa 28% directamente
    });
    (wealth?.aforro || []).forEach((r) => {
      // aforro stores total juros not per-year — skip to avoid double-count
      // only use if r has per-year breakdown
      const j = yearNum(r as unknown as YearRecord, ys);
      if (!j) return;
      totalJuros += j;
      irsJuros += j * TAX_RATE;
    });
    const yearGains = capitalGains.events.filter((event) => event.date.startsWith(ys));
    totalGains = yearGains.reduce((sum, event) => sum + Math.max(0, event.plEur), 0);
    const totalLosses = yearGains.reduce((sum, event) => sum + Math.max(0, -event.plEur), 0); // menos-valias realizadas no ano
    irsGains = capitalGains.taxByYear[ys] || 0;
    const totalIrs = irsDiv + irsJuros + irsGains;
    const totalTax = whtPaid + totalIrs;
    const totalIncome = totalDiv + totalJuros + totalGains;
    const taxDiv = whtPaid + irsDiv; // dividendos: WHT retido + complemento IRS
    const taxJuros = irsJuros; // juros: IRS directo (sem WHT)
    const taxGains = irsGains; // mais-valias: IRS directo
    return {
      y,
      totalDiv,
      totalJuros,
      totalGains,
      totalLosses,
      whtPaid,
      irsDiv,
      irsJuros,
      irsGains,
      totalIrs,
      totalTax,
      totalIncome,
      taxDiv,
      taxJuros,
      taxGains,
    };
  });
  const G = (k: Exclude<keyof (typeof taxRows)[number], 'y'>) => taxRows.reduce((s, r) => s + r[k], 0);
  const grandDiv = G("totalDiv"),
    grandJuros = G("totalJuros"),
    grandGains = G("totalGains"),
    grandLosses = G("totalLosses");
  const grandWht = G("whtPaid"),
    grandIrs = G("totalIrs"),
    grandTax = G("totalTax");
  const grandIncome = G("totalIncome");
  // Only show years that actually had tax due (or income), so years like 2022 with
  // nothing to tax don't clutter the chart/table. Current year always stays visible.
  const visibleTaxRows = taxRows.filter(
    (r) => r.totalTax > 0 || r.totalIncome > 0 || r.totalLosses > 0 || r.y === CUR_YEAR,
  );
  /* ── Stacked bar chart: composição do IRS por ano ── */
  const COL_DIV = "#ef4444",
    COL_JUROS = "#7f1d1d",
    COL_GAINS = "#fca5a5";
  const maxBar = Math.max(...visibleTaxRows.map((r) => r.taxDiv + r.taxJuros + r.taxGains), 1);
  const niceMax = Math.ceil(maxBar / 150) * 150 || 150;
  const gridLines = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));
  const barChart = (
    <div className="card mt-4">
      <div className="flex items-center gap-2.5 mb-3.5">
        <h3 className="font-bold text-[13px] tracking-[.06em] uppercase whitespace-nowrap text-slate-200">
          Composição do IRS por Ano
        </h3>
        <InfoTooltip
          text="Cada barra representa o imposto pago no ano (WHT + IRS), dividido por origem: Dividendos, Juros e Mais-valias."
          side="right"
        />
        <div className="flex-1 h-px bg-[var(--border)]" />
      </div>
      <div style={{ position: "relative", height: 200, display: "flex" }}>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
            paddingRight: 8,
            paddingBottom: 24,
          }}
        >
          {[...gridLines].reverse().map((v, i) => (
            <div key={i} style={{ fontSize: 11, color: "var(--muted)", textAlign: "right", minWidth: 36 }}>
              {"€" + v}
            </div>
          ))}
        </div>
        <div
          style={{
            flex: 1,
            position: "relative",
            display: "flex",
            alignItems: "flex-end",
            gap: 8,
            paddingBottom: 24,
            borderLeft: "1px solid var(--border)",
          }}
        >
          {
            // horizontal grid lines
            gridLines.map((v, i) => (
              <div
                key={i}
                style={{
                  position: "absolute",
                  left: 0,
                  right: 0,
                  bottom: 24 + (v / niceMax) * 176 + "px",
                  borderTop: "1px dashed var(--border)",
                  opacity: 0.4,
                }}
              />
            ))
          }
          {visibleTaxRows.map((r) => {
            const total = r.taxDiv + r.taxJuros + r.taxGains;
            const hDiv = total > 0 ? (r.taxDiv / niceMax) * 176 : 0;
            const hJuros = total > 0 ? (r.taxJuros / niceMax) * 176 : 0;
            const hGains = total > 0 ? (r.taxGains / niceMax) * 176 : 0;
            return (
              <div
                key={r.y}
                style={{
                  flex: 1,
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  position: "relative",
                  height: "100%",
                  justifyContent: "flex-end",
                }}
              >
                <div
                  style={{
                    width: "70%",
                    display: "flex",
                    flexDirection: "column-reverse",
                    borderRadius: "3px 3px 0 0",
                    overflow: "hidden",
                    minHeight: total > 0 ? 2 : 0,
                  }}
                >
                  <div
                    style={{ height: hDiv + "px", background: COL_DIV, transition: "height .3s" }}
                    title={"Imposto Dividendos: €" + fn(r.taxDiv)}
                  />
                  <div
                    style={{ height: hJuros + "px", background: COL_JUROS, transition: "height .3s" }}
                    title={"Imposto Juros: €" + fn(r.taxJuros)}
                  />
                  <div
                    style={{ height: hGains + "px", background: COL_GAINS, transition: "height .3s" }}
                    title={"Imposto Mais-valias: €" + fn(r.taxGains)}
                  />
                </div>
                <div
                  style={{
                    position: "absolute",
                    bottom: -22,
                    fontSize: 12,
                    fontWeight: r.y === CUR_YEAR ? 700 : 400,
                    color: r.y === CUR_YEAR ? "var(--gold)" : "var(--muted)",
                  }}
                >
                  {String(r.y)}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="flex gap-4 mt-2" style={{ justifyContent: "center" }}>
        {[
          ["Dividendos", COL_DIV],
          ["Juros", COL_JUROS],
          ["Mais-valias", COL_GAINS],
        ].map(([label, col]) => (
          <div key={label} className="flex items-center gap-1.5">
            <span
              style={{ width: 10, height: 10, borderRadius: 2, background: col, display: "inline-block" }}
            />
            <span style={{ fontSize: 12, color: "var(--muted)" }}>{label}</span>
          </div>
        ))}
      </div>
    </div>
  );
  return (
    <div>
      <Shdr title="Imposto Pago por Ano" hint="Dividendos + Juros + Mais-valias · estimativa indicativa" />
      {barChart}
      <div className="flex flex-wrap gap-6 mb-3 mt-4">
        <div>
          <div className="text-[9px] text-[var(--muted)] uppercase tracking-widest">WHT retido</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--red)" }}>{"-€" + fn(grandWht)}</div>
        </div>
        <div>
          <div className="text-[9px] text-[var(--muted)] uppercase tracking-widest">IRS estimado</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--tier-warn)" }}>
            {"-€" + fn(grandIrs)}
          </div>
        </div>
        <div>
          <div className="text-[9px] text-[var(--muted)] uppercase tracking-widest">Imposto total</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--red)" }}>{"-€" + fn(grandTax)}</div>
        </div>
        <div>
          <div className="text-[9px] text-[var(--muted)] uppercase tracking-widest">Rendimento total</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "var(--green)" }}>{"+€" + fn(grandIncome)}</div>
        </div>
      </div>
      <div className="card-table overflow-x-auto">
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <thead>
            <tr>
              <th className="text-left">Ano</th>
              <th className="text-right">Dividendos</th>
              <th className="text-right">Juros</th>
              <th className="text-right">Mais-valias</th>
              <th className="text-right">Menos-valias</th>
              <th className="text-right">WHT retido</th>
              <th className="text-right">IRS total (est.)</th>
              <th className="text-right">Total Imposto</th>
            </tr>
          </thead>
          <tbody>
            {visibleTaxRows.map((r) => (
              <tr
                key={r.y}
                style={{
                  borderBottom: "1px solid var(--s2)",
                  background: r.y === CUR_YEAR ? "rgba(251,146,60,.06)" : "",
                }}
              >
                <td
                  style={{
                    padding: "8px 12px",
                    fontWeight: 600,
                    color: r.y === CUR_YEAR ? "var(--gold)" : "var(--text)",
                  }}
                >
                  {String(r.y)}
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--green)" }}>
                  {r.totalDiv > 0 ? "+€" + fn(r.totalDiv) : "—"}
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--green)" }}>
                  {r.totalJuros > 0 ? "+€" + fn(r.totalJuros) : "—"}
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--green)" }}>
                  {r.totalGains > 0 ? (
                    "+€" + fn(r.totalGains)
                  ) : r.totalGains < 0 ? (
                    <span style={{ color: "var(--muted)" }}>perda</span>
                  ) : (
                    "—"
                  )}
                </td>
                <td
                  title="Perdas realizadas nas vendas do ano (compensam as mais-valias do mesmo ano)"
                  style={{ padding: "8px 10px", textAlign: "right", color: "var(--red)" }}
                >
                  {r.totalLosses > 0 ? "-€" + fn(r.totalLosses) : "—"}
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--red)" }}>
                  {r.whtPaid > 0 ? "-€" + fn(r.whtPaid) : "—"}
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--tier-warn)" }}>
                  {r.totalIrs > 0 ? "-€" + fn(r.totalIrs) : "—"}
                </td>
                <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 700, color: "var(--red)" }}>
                  {r.totalTax > 0 ? "-€" + fn(r.totalTax) : "—"}
                </td>
              </tr>
            ))}
            <tr className="total-row">
              <td className="total-label" style={{ padding: "8px 12px" }}>
                TOTAL
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--green)" }}>
                {"+€" + fn(grandDiv)}
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--green)" }}>
                {grandJuros > 0 ? "+€" + fn(grandJuros) : "—"}
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--green)" }}>
                {grandGains > 0 ? "+€" + fn(grandGains) : "—"}
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--red)" }}>
                {grandLosses > 0 ? "-€" + fn(grandLosses) : "—"}
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--red)" }}>
                {" -€" + fn(grandWht)}
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--tier-warn)" }}>
                {" -€" + fn(grandIrs)}
              </td>
              <td style={{ padding: "8px 10px", textAlign: "right", color: "var(--red)", fontWeight: 800 }}>
                {" -€" + fn(grandTax)}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6 }}>{""}</div>
    </div>
  );
}
export function TaxCalcPage({ pos, income, sold, cfg, wealth }: Pick<AppData, 'pos' | 'income' | 'qual' | 'sold' | 'cfg' | 'wealth'>) {
  const wealthJuros = wealth?.juros || [];
  const YEARS = useMemo(() => {
    const s = new Set<string>();
    (sold || []).forEach((p) => {
      if (p.exit) s.add(p.exit.slice(0, 4));
      (p.transactions || [])
        .filter((tx) => tx.type === "sell" && tx.date)
        .forEach((tx) => s.add(tx.date!.slice(0, 4)));
      // Also add years where sold position had dividends
      Object.entries(p.divByYear || {}).forEach(([y, v]) => {
        if (v > 0) s.add(y);
      });
    });
    (pos || []).forEach((p) =>
      (p.transactions || [])
        .filter((tx) => tx.type === "sell" && tx.date)
        .forEach((tx) => s.add(tx.date!.slice(0, 4))),
    );
    Object.values(income || {}).forEach((byTicker) =>
      Object.keys(byTicker).forEach((y) => {
        if (byTicker[y] > 0) s.add(y);
      }),
    );
    const arr = [...s].sort((a, b) => Number(b) - Number(a));
    return arr.length ? arr : [String(new Date().getFullYear())];
  }, [sold, pos, income]);
  const [year, setYear] = useState(String(CUR_YEAR));
  const [ctryFlt, setCtryFlt] = useState("ALL");
  /* ── Tax Rules ── */
  const divTaxRate = (cfg?.taxRate || 0.28) * 100;
  const TAX_RATE = divTaxRate / 100;
  /* Compute CG rate based on holding period (tiered, Portuguese IRS) —
       wraps the shared top-level cgRateForHoldingBase (single source of truth). */
  // Use shared top-level calcHoldingYears; default to 0 if null (no dates available)
  /* Withholding tax rates by country flag — wraps the shared top-level
       whtRateForCountry, which reads cfg.whtByCountry (the same source of truth
       shown in the "Reembolso Dupla Tributação — por país" table and used by Analytics). */
  const whtRateFor = (country: string) => whtRateForCountry(cfg, country);
  /* Build ticker -> country map: p.country takes priority, then cfg.posCountry */
  const tickerCountry = useMemo(() => {
    const pc = cfg?.posCountry || {};
    const m: Record<string, string> = {};
    // seed from cfg.posCountry (keyed by raw ticker), normalise keys
    Object.entries(pc).forEach(([t, c]) => {
      m[normTicker(t)] = c;
      m[t] = c;
    });
    // override with per-position p.country, store both raw and normalised
    [...(pos || []), ...(sold || [])].forEach((p) => {
      if (p.country) {
        m[p.t] = p.country;
        m[normTicker(p.t)] = p.country;
      }
    });
    return m;
  }, [pos, sold, cfg]);
  /* Capital Gains: FIFO per-transaction for selected year
       Sources:
       1. sold[] positions — use transactions if present, fallback to flat n/av/sv
       2. active pos[] with sell transactions in selected year                    */
  const fxL = useMemo(() => makeFxLookup(cfg), [cfg]);
  const cgRows = useMemo(() => {
    const events = buildCapitalGainsEvents(pos, sold, fxL.on, TAX_RATE);
    // Everything shown on this page is in EUR: tax = the event's share of the year's tax.
    return applyAnnualCapitalGainsTax(events)
      .events.map((event) => ({ ...event, tax: event.taxEur || 0 }))
      .filter((event) => year === "ALL" || event.date.startsWith(year))
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [sold, pos, year, TAX_RATE, fxL]);
  const cgTotals = useMemo(
    () =>
      cgRows.reduce(
        (a, r) => ({
          proceeds: a.proceeds + (r.proceedsEur || 0),
          cost: a.cost + (r.costEur || 0),
          pl: a.pl + (r.plEur || 0),
          tax: a.tax + (r.taxEur || 0),
          fee: a.fee + (r.feeEur || 0),
        }),
        { proceeds: 0, cost: 0, pl: 0, tax: 0, fee: 0 },
      ),
    [cgRows],
  );
  // Dividends: USD converted at the average ECB rate of each year.
  const divToEur = (byYear: YearRecord | null | undefined, cat: Cat) => {
    if (cat !== "USD") return yearVal(byYear, year);
    if (year !== "ALL") return yearNum(byYear, year) / fxL.avg(String(year));
    return Object.keys(byYear || {})
      .filter((k) => YEARS.includes(k))
      .reduce((s, k) => s + yearNum(byYear, k) / fxL.avg(String(k)), 0);
  };
  const yearVal = (byYear: YearRecord | null | undefined, y: string): number => {
    if (y === "ALL")
      return Object.keys(byYear || {})
        .filter((k) => YEARS.includes(k))
        .reduce((s, k) => s + yearNum(byYear, k), 0);
    return yearNum(byYear, y);
  };
  /* Dividend Tax: income entries + sold divByYear for selected year, WHT driven by country */
  const divRows = useMemo(() => {
    if (!income && !(sold || []).length) return [];
    const posMap = buildPosMap<Position>(pos || []);
    // Open positions from income object
    const openRows = Object.entries(income || {})
      .map(([ticker, byYear]) => {
        const gross = yearVal(byYear, year);
        if (gross <= 0) return null;
        const country = tickerCountry[ticker] || "🌐";
        const p = posMap[ticker] || posMap[normTicker(ticker)];
        const cat: Cat = p?.cat || "EUR";
        const grossEUR = divToEur(byYear, cat); // tax is owed/paid in EUR
        const whtRate = whtRateFor(country);
        const netTaxRate = Math.max(0, TAX_RATE - whtRate);
        const withheld = grossEUR * whtRate;
        const taxLocal = grossEUR * netTaxRate;
        const sym = currencySymbol(cat);
        return {
          ticker,
          gross,
          grossEUR,
          withheld,
          whtRate,
          netTaxRate,
          taxLocal,
          country,
          source: "open",
          cat,
          sym,
          name: undefined as string | undefined,
        };
      })
      .filter(notNull);
    // Sold positions that had dividends in selected year (via divByYear)
    const soldRows = (sold || [])
      .map((p) => {
        const gross = yearVal(p.divByYear, year);
        if (gross <= 0) return null;
        const country = tickerCountry[p.t] || p.country || "🌐";
        const cat: Cat = p.cat || "EUR";
        const grossEUR = divToEur(p.divByYear, cat);
        const whtRate = whtRateFor(country);
        const netTaxRate = Math.max(0, TAX_RATE - whtRate);
        const withheld = grossEUR * whtRate;
        const taxLocal = grossEUR * netTaxRate;
        const sym = currencySymbol(cat);
        return {
          ticker: p.t,
          name: p.name,
          gross,
          grossEUR,
          withheld,
          whtRate,
          netTaxRate,
          taxLocal,
          country,
          source: "sold",
          cat,
          sym,
        };
      })
      .filter(notNull);
    return [...openRows, ...soldRows].sort((a, b) => b.gross - a.gross);
  }, [income, sold, pos, year, TAX_RATE, tickerCountry, cfg, fxL]);
  const divTotal = useMemo(
    () =>
      divRows.reduce(
        (a, r) => ({
          gross: a.gross + r.gross,
          grossEUR: a.grossEUR + r.grossEUR,
          withheld: a.withheld + r.withheld,
          taxLocal: a.taxLocal + r.taxLocal,
        }),
        { gross: 0, grossEUR: 0, withheld: 0, taxLocal: 0 },
      ),
    [divRows],
  );
  const jurosTaxTotal = useMemo(
    () =>
      (wealthJuros || []).reduce((s, r) => {
        const bruto = yearVal(r, year);
        if (!bruto) return s;
        const flag = r.country || "🇵🇹";
        const whtRate = whtRateFor(flag);
        const whtAmt = bruto * whtRate;
        const irs = Math.max(0, bruto * TAX_RATE - whtAmt);
        return s + whtAmt + irs;
      }, 0),
    [wealthJuros, year, cfg, TAX_RATE],
  );
  const fe = (v: number) => "\u20ac" + Math.abs(v).toLocaleString("pt-PT", MONEY2);
  const fp = (v: number) => {
    const s = v >= 0 ? "+" : "-";
    return s + "\u20ac" + Math.abs(v).toLocaleString("pt-PT", MONEY2);
  };
  const fpc = (v: number) => (v * 100).toFixed(1).replace(".", ",") + "%";
  const plCol = (v: number) => (v >= 0 ? "var(--green)" : "var(--red)");
  // Groups divRows (already filtered by the selected Tax Year, same source as
  // the 'Reembolso Dupla Tributação' summary card) by country of origin, so
  // the explanation card below always matches whatever year is picked.
  const reembolsoByCountry = useMemo(() => {
    const byC: Record<string, { grossEUR: number; withheld: number; rate: number; tickers: Set<string> }> = {};
    divRows.forEach((r) => {
      const c =
        byC[r.country] ||
        (byC[r.country] = { grossEUR: 0, withheld: 0, rate: r.whtRate, tickers: new Set() });
      c.grossEUR += r.grossEUR;
      c.withheld += r.withheld;
      c.tickers.add(r.ticker);
    });
    return Object.entries(byC)
      .map(([flag, v]) => ({
        flag,
        name: (cfg?.whtByCountry || {})[flag]?.name || flag,
        domestic: domesticWhtRate(cfg, flag),
        ...v,
        tickers: [...v.tickers].sort(),
      }))
      .sort((a, b) => b.withheld - a.withheld);
  }, [divRows, cfg]);
  return (
    <div style={{ padding: "0 0 40px" }}>
      <div
        style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span className="text-xs text-[var(--muted)]">Tax Year:</span>
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            style={{
              background: "var(--surface)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              color: "var(--text)",
              fontSize: 13,
              padding: "4px 10px",
              cursor: "pointer",
            }}
          >
            {
              // Next year is always listed (ready for the coming tax year); the current year stays the default.
              [...new Set([String(CUR_YEAR + 1), String(CUR_YEAR), ...YEARS])]
                .sort((a, b) => Number(b) - Number(a))
                .map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))
            }
            <option value="ALL">Todos os Anos</option>
          </select>
        </div>
      </div>
      <div className="summary-grid-6" style={{ marginBottom: 28 }}>
        <SummaryCard
          label="Reembolso dupla tributação"
          icon={null}
          accent="green"
          value={"+\u20ac" + divTotal.withheld.toLocaleString("pt-PT", MONEY2)}
          sub="Imposto retido no estrangeiro"
        />
        <SummaryCard
          label="Imposto líquido a pagar"
          icon={null}
          accent="red"
          value={"-\u20ac" + Math.max(0, cgTotals.tax + divTotal.taxLocal).toLocaleString("pt-PT", MONEY2)}
          sub={"já retido no estrangeiro: \u20ac" + divTotal.withheld.toLocaleString("pt-PT", MONEY2)}
        />
        <SummaryCard
          label="Imposto sobre mais-valias"
          icon={null}
          accent="red"
          tooltip={
            'Usa a escala de redução por tempo de detenção (Lei 31/2024): 28% até 2 anos, 25,2% dos 2-5, 22,4% dos 5-8, 19,6% acima de 8 anos. Diferente da taxa fixa 28% usada no card "Tax Harvesting" abaixo. Valores em USD convertidos à taxa de referência do BCE do dia de cada venda (receita) e de cada compra (custo), por isso o resultado inclui o ganho ou perda cambial. Actualiza o histórico com o botão BCE em Config.'
          }
          value={"-\u20ac" + cgTotals.tax.toLocaleString("pt-PT", MONEY2)}
          sub={
            cgRows.length +
            " venda" +
            (cgRows.length !== 1 ? "s" : "") +
            " · total €" +
            cgTotals.pl.toLocaleString("pt-PT", MONEY2)
          }
        />
        <SummaryCard
          label="Comissões Pagas"
          icon={null}
          accent="red"
          value={"-\u20ac" + cgTotals.fee.toLocaleString("pt-PT", MONEY2)}
          sub={
            cgRows.filter((r) => r.fee > 0).length +
            " venda" +
            (cgRows.filter((r) => r.fee > 0).length !== 1 ? "s" : "") +
            " com comissão · já incluída no P&L"
          }
        />
        <SummaryCard
          label="Imposto sobre dividendos"
          icon={null}
          accent="red"
          value={"-\u20ac" + divTotal.taxLocal.toLocaleString("pt-PT", MONEY2)}
          sub={
            divRows.length +
            " dividendo" +
            (divRows.length !== 1 ? "s" : "") +
            " · total €" +
            divTotal.gross.toLocaleString("pt-PT", MONEY2) +
            " · retido: €" +
            divTotal.withheld.toLocaleString("pt-PT", MONEY2)
          }
        />
        <SummaryCard
          label="Imposto sobre juros"
          icon={null}
          accent="red"
          value={"-\u20ac" + jurosTaxTotal.toLocaleString("pt-PT", MONEY2)}
          sub={(() => {
            const jr = (wealthJuros || []).filter((r) => yearVal(r, year) > 0);
            const jg = jr.reduce((s, r) => s + yearVal(r, year), 0);
            const jw = jr.reduce((s, r) => {
              const wht = whtRateFor(r.country || "\uD83C\uDF10");
              return s + yearVal(r, year) * wht;
            }, 0);
            return (
              jr.length +
              (jr.length !== 1 ? " pagamentos" : " pagamento") +
              " de juros" +
              " · total €" +
              jg.toLocaleString("pt-PT", MONEY2) +
              " · retido: €" +
              jw.toLocaleString("pt-PT", MONEY2)
            );
          })()}
        />
      </div>
      {(() => {
        const wins = cgRows.filter((r) => r.plEur > 0);
        const losses = cgRows.filter((r) => r.plEur < 0);
        const maisValias = wins.reduce((s, r) => s + r.plEur, 0);
        const menosValias = Math.abs(losses.reduce((s, r) => s + r.plEur, 0));
        const dividendos = divTotal.gross;
        const juros = (wealthJuros || []).reduce((s, r) => s + yearVal(r, year), 0);
        const withheld = divTotal.withheld;
        return (
          <div style={{ marginBottom: 28 }}>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 gap-3 mb-3">
              <Kpi
                label="Mais-Valias"
                accent="gr"
                value={"\u20ac" + maisValias.toLocaleString("pt-PT", MONEY2)}
                sub={wins.length + " operações"}
              />
              <Kpi
                label="Menos-Valias"
                accent="re"
                value={"\u20ac" + menosValias.toLocaleString("pt-PT", MONEY2)}
                sub={losses.length + " operações"}
              />
              <Kpi
                label="Dividendos"
                accent="gr"
                value={"\u20ac" + dividendos.toLocaleString("pt-PT", MONEY2)}
                sub={"retido: \u20ac" + withheld.toLocaleString("pt-PT", MONEY2)}
              />
              <Kpi label="Juros" accent="gr" value={"\u20ac" + juros.toLocaleString("pt-PT", MONEY2)} sub="retido: €0,00" />
            </div>
          </div>
        );
      })()}
      <div>
        <div style={{ marginBottom: 20, overflowX: "auto" }}>
          <Shdr title="Mais-valias" hint="FIFO · por transacção de venda" />
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
            <thead>
              <tr className="border-b border-[var(--border)]">
                <th className="text-left">Ticker</th>
                <th className="text-left">Data Compra</th>
                <th className="text-left">Data Venda</th>
                <th className="text-right">Duração</th>
                <th className="text-right">Qtd</th>
                <th className="text-right">Preço Compra</th>
                <th className="text-right">Preço Venda</th>
                <th className="text-right">Proceeds</th>
                <th className="text-right">Cost Basis (FIFO)</th>
                <th className="text-right">Fee</th>
                <th className="text-right">{"P&L"}</th>
              </tr>
            </thead>
            <tbody>
              {cgRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={11}
                    style={{ padding: "32px 0", textAlign: "center", color: "var(--muted)", fontSize: 13 }}
                  >
                    {"Sem vendas registadas em " + year}
                  </td>
                </tr>
              ) : (
                cgRows.map((r, i) => (
                  <Fragment key={i}>
                    <tr
                      style={{
                        borderBottom: r.fifoLots ? "none" : "1px solid var(--border)",
                        background: "var(--surface)",
                      }}
                    >
                      <td>
                        <TickerLink t={r.ticker} />
                        {r.source === "active" && (
                          <span
                            style={{
                              marginLeft: 6,
                              fontSize: 11,
                              padding: "1px 5px",
                              borderRadius: 6,
                              background: "var(--bg-green)",
                              color: "var(--green)",
                              fontWeight: 700,
                            }}
                          >
                            ACTIVA
                          </span>
                        )}
                      </td>
                      <td className="text-[var(--muted)]">{r.buyDate || "—"}</td>
                      <td className="text-[var(--muted)]">{r.date}</td>
                      <td style={{ textAlign: "right", color: "var(--muted)", fontFamily: "var(--mono)" }}>
                        {r.yrs != null
                          ? r.yrs < 1
                            ? (r.yrs * 12).toFixed(0) + "m"
                            : r.yrs.toFixed(1) + "y"
                          : "—"}
                      </td>
                      <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>{r.n}</td>
                      <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
                        {r.sym + fn(r.avgBuyPrice)}
                      </td>
                      <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
                        {r.sym + fn(r.sellPrice)}
                      </td>
                      <td
                        className="text-right"
                        title={
                          r.sym === "$"
                            ? "$" +
                              fn(r.proceeds) +
                              " ÷ " +
                              (r.fxSale || 0).toFixed(4) +
                              " (BCE, " +
                              r.date +
                              ")"
                            : undefined
                        }
                      >
                        {fe(r.proceedsEur)}
                      </td>
                      <td
                        className="text-right"
                        title={
                          r.sym === "$"
                            ? "$" + fn(r.costBasis) + " convertido ao câmbio BCE da data de cada compra"
                            : undefined
                        }
                      >
                        {fe(r.costEur)}
                      </td>
                      <td className="text-right text-[var(--muted)]">{r.feeEur > 0 ? fe(r.feeEur) : "—"}</td>
                      <td
                        style={{ textAlign: "right", color: plCol(r.plEur) }}
                        title={
                          r.sym === "$"
                            ? "Em USD: " +
                              (r.pl >= 0 ? "+$" : "-$") +
                              fn(Math.abs(r.pl)) +
                              " · a diferença é o efeito cambial"
                            : undefined
                        }
                      >
                        {fp(r.plEur)}
                      </td>
                    </tr>
                    {
                      /* FIFO lot detail row */
                      r.fifoLots && r.fifoLots.length > 0 && (
                        <tr style={{ borderBottom: "1px solid var(--border)", background: "var(--s2)" }}>
                          <td
                            colSpan={11}
                            style={{ padding: "4px 16px 8px", fontSize: 12, color: "var(--muted)" }}
                          >
                            {"Lotes FIFO: "}
                            {r.fifoLots.map((l, li) => (
                              <span
                                key={li}
                                style={{
                                  marginRight: 10,
                                  padding: "2px 8px",
                                  borderRadius: 6,
                                  background: "var(--surface)",
                                  border: "1px solid var(--border)",
                                  fontFamily: "var(--mono)",
                                  fontSize: 12,
                                  color: "var(--text)",
                                }}
                              >
                                {(l.date ? l.date + " · " : "") + l.n + "×" + r.sym + l.price.toLocaleString("pt-PT", MONEY2)}
                              </span>
                            ))}
                          </td>
                        </tr>
                      )
                    }
                  </Fragment>
                ))
              )}
            </tbody>
            {cgRows.length > 0 && (
              <tfoot>
                <tr className="total-row">
                  <td className="total-label" style={{ padding: "8px 10px" }}>
                    TOTAL
                  </td>
                  <td colSpan={6} />
                  <td className="text-right" style={{ padding: "8px 8px" }}>
                    {cgTotals.proceeds > 0 ? fe(cgTotals.proceeds) : "—"}
                  </td>
                  <td className="text-right" style={{ padding: "8px 8px" }}>
                    {cgTotals.cost > 0 ? fe(cgTotals.cost) : "—"}
                  </td>
                  <td className="text-right text-[var(--muted)]" style={{ padding: "8px 8px" }}>
                    {cgTotals.fee > 0 ? fe(cgTotals.fee) : "—"}
                  </td>
                  <td
                    style={{
                      padding: "8px 8px",
                      textAlign: "right",
                      fontWeight: 800,
                      color: plCol(cgTotals.pl),
                    }}
                  >
                    {fp(cgTotals.pl)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mb-6">
          <div className="card">
            <Shdr title="Imposto sobre dividendos" />
            {(() => {
              const countryTotals: Record<string, number> = {};
              divRows.forEach((r) => {
                const c = r.country || "🌐";
                countryTotals[c] = (countryTotals[c] || 0) + r.grossEUR;
              });
              const countries = Object.keys(countryTotals).sort(
                (a, b) => countryTotals[b] - countryTotals[a],
              );
              const filteredRows =
                ctryFlt === "ALL" ? divRows : divRows.filter((r) => (r.country || "🌐") === ctryFlt);
              return (
                <div style={{ overflowX: "auto" }}>
                  {countries.length > 1 && (
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 14 }}>
                      <button
                        className={"fb" + (ctryFlt === "ALL" ? " on" : "")}
                        onClick={() => setCtryFlt("ALL")}
                      >
                        Todos
                      </button>
                      {countries.map((c) => (
                        <button
                          key={c}
                          className={"fb" + (ctryFlt === c ? " on" : "")}
                          onClick={() => setCtryFlt(c)}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  )}
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                      <tr className="border-b border-[var(--border)]">
                        <th className="text-left">Company</th>
                        <th className="text-right">Gross Dividend</th>
                        <th className="text-right">Withheld ⓘ</th>
                        <th className="text-right">Tax (Local)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={4}
                            style={{
                              padding: "32px 0",
                              textAlign: "center",
                              color: "var(--muted)",
                              fontSize: 13,
                            }}
                          >
                            {"No dividend income for " + year}
                          </td>
                        </tr>
                      ) : (
                        [...filteredRows]
                          .sort((a, b) => (a.country || "").localeCompare(b.country || ""))
                          .map((r, i) => (
                            <tr key={i} className="border-b border-[var(--border)]">
                              <td style={{ color: "var(--text)", fontWeight: 400 }}>
                                <TickerLink t={r.ticker} />
                                <span style={{ marginLeft: 6, fontSize: 13 }}>{r.country || ""}</span>
                                {r.source === "sold" && (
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
                                )}
                              </td>
                              <td className="text-right">{r.sym + r.gross.toLocaleString("pt-PT", MONEY2)}</td>
                              <td className="text-right text-[var(--red)]">
                                {"-" + r.sym + r.withheld.toLocaleString("pt-PT", MONEY2) + " "}
                                <span style={{ color: "var(--muted)", fontSize: 12 }}>
                                  {"(" + fpc(r.whtRate) + ")"}
                                </span>
                              </td>
                              <td className="text-right text-[var(--red)]">
                                {r.sym + r.taxLocal.toLocaleString("pt-PT", MONEY2)}
                              </td>
                            </tr>
                          ))
                      )}
                    </tbody>
                    {filteredRows.length > 0 && (
                      <tfoot>
                        <tr className="total-row">
                          <td className="total-label">TOTAL</td>
                          <td className="text-right text-[var(--muted)]">
                            {["$", "€"]
                              .filter((sym) => filteredRows.some((r) => r.sym === sym))
                              .map((sym) => {
                                const t = filteredRows
                                  .filter((r) => r.sym === sym)
                                  .reduce((s, r) => s + r.gross, 0);
                                return <div key={sym}>{sym + t.toLocaleString("pt-PT", MONEY2)}</div>;
                              })}
                          </td>
                          <td className="text-right text-[var(--red)]">
                            {["$", "€"]
                              .filter((sym) => filteredRows.some((r) => r.sym === sym))
                              .map((sym) => {
                                const t = filteredRows
                                  .filter((r) => r.sym === sym)
                                  .reduce((s, r) => s + r.withheld, 0);
                                return <div key={sym}>{"-" + sym + t.toLocaleString("pt-PT", MONEY2)}</div>;
                              })}
                          </td>
                          <td className="text-right text-[var(--red)]">
                            {["$", "€"]
                              .filter((sym) => filteredRows.some((r) => r.sym === sym))
                              .map((sym) => {
                                const t = filteredRows
                                  .filter((r) => r.sym === sym)
                                  .reduce((s, r) => s + r.taxLocal, 0);
                                return <div key={sym}>{sym + t.toLocaleString("pt-PT", MONEY2)}</div>;
                              })}
                          </td>
                        </tr>
                      </tfoot>
                    )}
                  </table>
                </div>
              );
            })()}
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
            <div className="card">
              <Shdr title="Juros" />
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr className="border-b border-[var(--border)]">
                      {[
                        "Plataforma",
                        "País",
                        "Bruto (EUR)",
                        "Retido (EUR)",
                        "IRS 28%",
                        "Tax Total",
                        "Líquido (EUR)",
                      ].map((x) => (
                        <th
                          key={x}
                          className={x === "Plataforma" || x === "País" ? "text-left" : "text-right"}
                        >
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const whtObj = cfg?.whtByCountry || {};
                      const rows = (wealthJuros || []).filter((r) => yearVal(r, year) > 0);
                      if (!rows.length)
                        return (
                          <tr>
                            <td
                              colSpan={7}
                              style={{
                                padding: "32px 0",
                                textAlign: "center",
                                color: "var(--muted)",
                                fontSize: 13,
                              }}
                            >
                              {"Sem registos para " + year + "."}
                            </td>
                          </tr>
                        );
                      const calcRow = (r: JurosRow) => {
                        const bruto = yearVal(r, year);
                        const flag = r.country || "🇵🇹";
                        const whtRate = whtObj[flag]?.treaty ?? whtObj[flag]?.domestic ?? 0;
                        const retido = bruto * whtRate;
                        // IRS 28% on gross, credit WHT already withheld
                        const irs = Math.max(0, bruto * TAX_RATE - retido);
                        const taxTotal = retido + irs;
                        const liq = bruto - taxTotal;
                        return { bruto, retido, irs, taxTotal, liq, flag };
                      };
                      const calcs = rows.map(calcRow);
                      const tot = (k: 'bruto' | 'retido' | 'irs' | 'taxTotal' | 'liq') => calcs.reduce((s, r) => s + r[k], 0);
                      return [
                        ...rows.map((r, i) => {
                          const { bruto, retido, irs, taxTotal, liq, flag } = calcs[i];
                          return (
                            <tr key={i} className="border-b border-[var(--border)]">
                              <td style={{ color: "var(--text)", fontWeight: 400, padding: "8px 8px" }}>
                                {r.plataforma || r.investidor || "—"}
                              </td>
                              <td style={{ padding: "8px 8px", color: "var(--muted)" }}>{flag}</td>
                              <td className="text-right" style={{ padding: "8px 8px" }}>
                                {"€" + bruto.toLocaleString("pt-PT", MONEY2)}
                              </td>
                              <td
                                style={{
                                  textAlign: "right",
                                  padding: "8px 8px",
                                  color: retido > 0 ? "var(--red)" : "var(--muted)",
                                }}
                              >
                                {retido > 0 ? "-€" + retido.toLocaleString("pt-PT", MONEY2) : "—"}
                              </td>
                              <td
                                style={{ textAlign: "right", padding: "8px 8px", color: "var(--tier-warn)" }}
                              >
                                {irs > 0 ? "-€" + irs.toLocaleString("pt-PT", MONEY2) : "—"}
                              </td>
                              <td
                                style={{
                                  textAlign: "right",
                                  padding: "8px 8px",
                                  fontWeight: 600,
                                  color: "var(--red)",
                                }}
                              >
                                {taxTotal > 0 ? "-€" + taxTotal.toLocaleString("pt-PT", MONEY2) : "—"}
                              </td>
                              <td
                                style={{
                                  textAlign: "right",
                                  padding: "8px 8px",
                                  color: "var(--green)",
                                  fontWeight: 600,
                                }}
                              >
                                {"€" + liq.toLocaleString("pt-PT", MONEY2)}
                              </td>
                            </tr>
                          );
                        }),
                        <tr key="total" className="total-row">
                          <td className="total-label" style={{ padding: "8px 8px" }}>
                            TOTAL
                          </td>
                          <td />
                          <td style={{ textAlign: "right", padding: "8px 8px" }}>
                            {"€" + tot("bruto").toLocaleString("pt-PT", MONEY2)}
                          </td>
                          <td style={{ textAlign: "right", padding: "8px 8px", color: "var(--red)" }}>
                            {tot("retido") > 0 ? "-€" + tot("retido").toLocaleString("pt-PT", MONEY2) : "—"}
                          </td>
                          <td style={{ textAlign: "right", padding: "8px 8px", color: "var(--tier-warn)" }}>
                            {tot("irs") > 0 ? "-€" + tot("irs").toLocaleString("pt-PT", MONEY2) : "—"}
                          </td>
                          <td
                            style={{
                              textAlign: "right",
                              padding: "8px 8px",
                              fontWeight: 800,
                              color: "var(--red)",
                            }}
                          >
                            {"-€" + tot("taxTotal").toLocaleString("pt-PT", MONEY2)}
                          </td>
                          <td
                            style={{
                              textAlign: "right",
                              padding: "8px 8px",
                              color: "var(--green)",
                              fontWeight: 700,
                            }}
                          >
                            {"€" + tot("liq").toLocaleString("pt-PT", MONEY2)}
                          </td>
                        </tr>,
                      ];
                    })()}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="card">
              <Shdr
                title={"Tax Harvesting " + (year === "ALL" ? "" : year)}
                hint="Vendas realizadas no ano · ganho/perda por FIFO"
              />
              {(() => {
                const fx = cfg?.fxEurUsd || 1.08;
                const toE = (p: Position, v: number) => (p.cat === "USD" ? v / fx : v);
                // ── Fully closed positions (sold array) ──
                // Uses the same fifoEngine as partialRows below — single source of truth for
                // realized P&L. Previously this used a separate naive n×price calc that
                // silently ignored the fee field (undercounting cost basis and overstating
                // gains whenever a commission was recorded on a buy or sell) — caught when
                // SHELL.AS showed +€9.61 here instead of the correct +€5.36 once its 3€ buy
                // fee and 1.25€ sell fee were recorded.
                const closedRows = (sold || [])
                  .filter((p) => {
                    const exitY = p.exit
                      ? p.exit.slice(0, 4)
                      : [...(p.transactions || [])]
                          .sort((a, b) => (b.date || "").localeCompare(a.date || ""))
                          .find((t) => t.type === "sell")
                          ?.date?.slice(0, 4);
                    return year === "ALL" || String(exitY) === year;
                  })
                  .map((p) => {
                    let pl: number;
                    if (p.transactions && p.transactions.length) {
                      const { sells } = fifoEngine(p.transactions);
                      pl = sells.reduce((s, s2) => s + s2.realPL, 0);
                    } else {
                      pl = p.n * ((p.sv ?? 0) - getAv(p)); // legacy positions with no transaction log — no fee data available either way
                    }
                    return { ticker: p.t, name: p.name || p.t, pl: toE(p, pl), status: "closed" };
                  });
                // ── Partial sells from still-open positions (pos array) ──
                const partialRows = (pos || []).flatMap((p) => {
                  const sells = (p.transactions || []).filter(
                    (t) => t.type === "sell" && (year === "ALL" || t.date?.slice(0, 4) === String(year)),
                  );
                  if (!sells.length) return [];
                  // Use FIFO engine to get realized P&L for each sell
                  const fi = fifoEngine(p.transactions || []);
                  const yearSells = fi.sells.filter(
                    (s) => year === "ALL" || s.date?.slice(0, 4) === String(year),
                  );
                  const pl = yearSells.reduce((s, s2) => s + s2.realPL, 0);
                  if (Math.abs(pl) < 0.001) return [];
                  return [{ ticker: p.t, name: p.name || p.t, pl: toE(p, pl), status: "partial" }];
                });
                const soldInYear = [...closedRows, ...partialRows];
                const gains = soldInYear.filter((x) => x.pl > 0).sort((a, b) => b.pl - a.pl);
                const losses = soldInYear.filter((x) => x.pl < 0).sort((a, b) => a.pl - b.pl);
                const totalGains = gains.reduce((s, x) => s + x.pl, 0);
                const totalLosses = losses.reduce((s, x) => s + x.pl, 0);
                const net = totalGains + totalLosses;
                const balanced = Math.abs(net) < Math.abs(totalGains) * 0.1;
                return (
                  <div>
                    <div className="grid grid-cols-1 sm:grid-cols-2" style={{ marginBottom: 14, gap: 48 }}>
                      <div>
                        <div className="flex items-center gap-1.5 mb-2">
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: "var(--green)",
                              textTransform: "uppercase",
                              letterSpacing: ".06em",
                            }}
                          >
                            Mais-valias
                          </span>
                        </div>
                        <div
                          style={{ fontSize: 20, fontWeight: 800, color: "var(--green)", marginBottom: 8 }}
                        >
                          {"+€" + fn(totalGains)}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          {gains.map(({ ticker, pl, status }) => (
                            <div
                              key={ticker + status}
                              style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}
                            >
                              <span style={{ color: "var(--muted)" }}>
                                <TickerLink t={ticker} />
                                {status === "partial" && (
                                  <span style={{ fontSize: 11, color: "var(--blue)", marginLeft: 4 }}>
                                    parcial
                                  </span>
                                )}
                              </span>
                              <span style={{ color: "var(--green)", fontWeight: 600 }}>{"+€" + fn(pl)}</span>
                            </div>
                          ))}
                          {gains.length === 0 && (
                            <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>
                              Sem vendas com ganho
                            </div>
                          )}
                        </div>
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5 mb-2">
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: "var(--red)",
                              textTransform: "uppercase",
                              letterSpacing: ".06em",
                            }}
                          >
                            Menos-valias
                          </span>
                        </div>
                        <div style={{ fontSize: 20, fontWeight: 800, color: "var(--red)", marginBottom: 8 }}>
                          {"-€" + fn(Math.abs(totalLosses))}
                        </div>
                        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                          {losses.map(({ ticker, pl, status }) => (
                            <div
                              key={ticker + status}
                              style={{ display: "flex", justifyContent: "space-between", fontSize: 12 }}
                            >
                              <span style={{ color: "var(--muted)" }}>
                                {ticker}
                                {status === "partial" && (
                                  <span style={{ fontSize: 11, color: "var(--blue)", marginLeft: 4 }}>
                                    parcial
                                  </span>
                                )}
                              </span>
                              <span style={{ color: "var(--red)", fontWeight: 600 }}>
                                {"-€" + fn(Math.abs(pl))}
                              </span>
                            </div>
                          ))}
                          {losses.length === 0 && (
                            <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>
                              Sem vendas com perda
                            </div>
                          )}
                        </div>
                      </div>
                    </div>
                    {soldInYear.length > 0 && (
                      <div
                        style={{
                          padding: "10px 14px",
                          background: balanced ? "rgba(16,185,129,.08)" : "rgba(251,146,60,.08)",
                          border: "1px solid " + (balanced ? "var(--green)" : "var(--tier-warn)"),
                          borderRadius: 8,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span style={{ fontSize: 12, color: "var(--muted)" }}>
                          {balanced ? "✅ Equilibrado" : "⚠️ Desequilibrado"}
                        </span>
                        <span
                          style={{
                            fontSize: 14,
                            fontWeight: 700,
                            color: net >= 0 ? "var(--green)" : "var(--red)",
                          }}
                        >
                          {(net >= 0 ? "+" : "") + "€" + fn(net) + " líquido"}
                        </span>
                      </div>
                    )}
                    {soldInYear.length > 0 && (
                      <div
                        style={{
                          padding: "8px 14px",
                          marginTop: 8,
                          background: "var(--s2)",
                          border: "1px solid var(--border)",
                          borderRadius: 8,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <span
                          style={{
                            fontSize: 12,
                            color: "var(--muted)",
                            display: "flex",
                            alignItems: "center",
                            gap: 5,
                          }}
                        >
                          Imposto estimado (taxa autónoma 28% s/ saldo positivo)
                          <InfoTooltip
                            text={
                              'Estimativa simplificada a 28% fixo, para decidires rapidamente se compensa realizar mais perdas/ganhos. O valor real de imposto (que já usa a escala por tempo de detenção) está no card "Capital Gains Tax" no topo da página.'
                            }
                            side="left"
                          />
                        </span>
                        <span
                          style={{
                            fontSize: 14,
                            fontWeight: 700,
                            color: net > 0 ? "var(--red)" : "var(--muted)",
                          }}
                        >
                          {net > 0 ? "-€" + fn(net * 0.28) : "€0,00"}
                        </span>
                      </div>
                    )}
                    {soldInYear.length === 0 && (
                      <div
                        style={{ padding: "16px", textAlign: "center", color: "var(--muted)", fontSize: 13 }}
                      >
                        {"Sem posições vendidas em " + (year === "ALL" ? "nenhum ano" : year)}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>
      {
        /* ── Resumo Fiscal Anual por País — Anexo J ─────────────────────────────
       Portugal's Modelo 3 Anexo J (foreign-sourced income) is filed per
       country of origin — Quadro 9 for Mais-Valias, Quadro 8 for Dividendos.
       This groups both by country in one place so the numbers can be read
       straight off instead of re-deriving them from the per-ticker tables. */
        (() => {
          const cgByCountry: Record<string, { gain: number; loss: number; tax: number; count: number }> = {};
          cgRows.forEach((r) => {
            const country = tickerCountry[r.ticker] || tickerCountry[normTicker(r.ticker)] || "🌐";
            if (!cgByCountry[country]) cgByCountry[country] = { gain: 0, loss: 0, tax: 0, count: 0 };
            if (r.plEur > 0) cgByCountry[country].gain += r.plEur;
            else cgByCountry[country].loss += r.plEur;
            cgByCountry[country].tax += r.tax || 0;
            cgByCountry[country].count++;
          });
          const cgCountries = Object.keys(cgByCountry).sort(
            (a, b) => cgByCountry[b].gain + cgByCountry[b].loss - (cgByCountry[a].gain + cgByCountry[a].loss),
          );
          const divByCountry: Record<string, { gross: number; withheld: number; taxLocal: number; count: number }> = {};
          divRows.forEach((r) => {
            const country = r.country || "🌐";
            if (!divByCountry[country])
              divByCountry[country] = { gross: 0, withheld: 0, taxLocal: 0, count: 0 };
            divByCountry[country].gross += r.grossEUR;
            divByCountry[country].withheld += r.withheld;
            divByCountry[country].taxLocal += r.taxLocal;
            divByCountry[country].count++;
          });
          const divCountries = Object.keys(divByCountry).sort(
            (a, b) => divByCountry[b].gross - divByCountry[a].gross,
          );
          if (cgCountries.length === 0 && divCountries.length === 0) return null;
          const cgGrandGain = cgCountries.reduce((s, c) => s + cgByCountry[c].gain, 0);
          const cgGrandLoss = cgCountries.reduce((s, c) => s + cgByCountry[c].loss, 0);
          const cgGrandTax = cgCountries.reduce((s, c) => s + cgByCountry[c].tax, 0);
          const divGrandGross = divCountries.reduce((s, c) => s + divByCountry[c].gross, 0);
          const divGrandWithheld = divCountries.reduce((s, c) => s + divByCountry[c].withheld, 0);
          const divGrandTaxLocal = divCountries.reduce((s, c) => s + divByCountry[c].taxLocal, 0);
          return (
            <div className="card" style={{ marginBottom: 20 }}>
              <div className="flex items-center gap-2.5 mb-3.5">
                <h3 className="font-bold text-[13px] tracking-[.06em] uppercase whitespace-nowrap text-slate-200">
                  Resumo Fiscal Anual — Anexo J
                </h3>
                <InfoTooltip
                  text="Agrupado por país de origem para preenchimento do Anexo J da Modelo 3 (rendimentos obtidos no estrangeiro). Mais-Valias → Quadro 9. Dividendos → Quadro 8. Valores em EUR, já convertidos quando aplicável."
                  side="right"
                />
                <div className="flex-1 h-px bg-[var(--border)]" />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                {cgCountries.length > 0 && (
                  <div>
                    {MicroLabel("Mais-Valias por País (Quadro 9)", { mb: 8 })}
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                        <thead>
                          <tr className="border-b border-[var(--border)]">
                            {["País", "Ganho Bruto", "Perda", "Saldo Líquido", "Imposto"].map((x) => (
                              <th key={x} className={x === "País" ? "text-left" : "text-right"}>
                                {x}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {cgCountries.map((c) => {
                            const d = cgByCountry[c];
                            const net = d.gain + d.loss;
                            return (
                              <tr key={c} className="border-b border-[var(--border)]">
                                <td>
                                  <span style={{ fontSize: 20, marginRight: 6 }}>{c}</span>
                                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                                    {d.count + " op."}
                                  </span>
                                </td>
                                <td className="text-right" style={{ color: "var(--green)" }}>
                                  {d.gain > 0 ? "€" + d.gain.toLocaleString("pt-PT", MONEY2) : "—"}
                                </td>
                                <td className="text-right" style={{ color: "var(--red)" }}>
                                  {d.loss < 0 ? "-€" + Math.abs(d.loss).toLocaleString("pt-PT", MONEY2) : "—"}
                                </td>
                                <td
                                  className="text-right"
                                  style={{ fontWeight: 700, color: net >= 0 ? "var(--green)" : "var(--red)" }}
                                >
                                  {(net >= 0 ? "€" : "-€") + Math.abs(net).toLocaleString("pt-PT", MONEY2)}
                                </td>
                                <td
                                  className="text-right"
                                  style={{ color: d.tax > 0.005 ? "var(--red)" : "var(--muted)" }}
                                >
                                  {d.tax > 0.005 ? "-€" + d.tax.toLocaleString("pt-PT", MONEY2) : "—"}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="total-row">
                            <td className="total-label">TOTAL</td>
                            <td className="text-right" style={{ color: "var(--green)" }}>
                              {"€" + cgGrandGain.toLocaleString("pt-PT", MONEY2)}
                            </td>
                            <td className="text-right" style={{ color: "var(--red)" }}>
                              {"-€" + Math.abs(cgGrandLoss).toLocaleString("pt-PT", MONEY2)}
                            </td>
                            <td className="text-right">
                              {(cgGrandGain + cgGrandLoss >= 0 ? "€" : "-€") +
                                Math.abs(cgGrandGain + cgGrandLoss).toLocaleString("pt-PT", MONEY2)}
                            </td>
                            <td
                              className="text-right"
                              style={{ color: cgGrandTax > 0.005 ? "var(--red)" : "var(--muted)" }}
                            >
                              {cgGrandTax > 0.005 ? "-€" + cgGrandTax.toLocaleString("pt-PT", MONEY2) : "—"}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
                {divCountries.length > 0 && (
                  <div>
                    {MicroLabel("Dividendos por País (Quadro 8)", { mb: 8 })}
                    <div style={{ overflowX: "auto" }}>
                      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                        <thead>
                          <tr className="border-b border-[var(--border)]">
                            {[
                              "País",
                              "Rendimento Bruto",
                              "Retido na Fonte",
                              "Imposto Adicional PT",
                              "Total Imposto",
                            ].map((x) => (
                              <th key={x} className={x === "País" ? "text-left" : "text-right"}>
                                {x}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {divCountries.map((c) => {
                            const d = divByCountry[c];
                            return (
                              <tr key={c} className="border-b border-[var(--border)]">
                                <td>
                                  <span style={{ fontSize: 20, marginRight: 6 }}>{c}</span>
                                  <span style={{ fontSize: 12, color: "var(--muted)" }}>
                                    {d.count + " evento" + (d.count !== 1 ? "s" : "")}
                                  </span>
                                </td>
                                <td className="text-right">{"€" + d.gross.toLocaleString("pt-PT", MONEY2)}</td>
                                <td className="text-right" style={{ color: "var(--red)" }}>
                                  {"-€" + d.withheld.toLocaleString("pt-PT", MONEY2)}
                                </td>
                                <td className="text-right" style={{ color: "var(--red)" }}>
                                  {"-€" + d.taxLocal.toLocaleString("pt-PT", MONEY2)}
                                </td>
                                <td className="text-right" style={{ fontWeight: 700, color: "var(--red)" }}>
                                  {"-€" + (d.withheld + d.taxLocal).toLocaleString("pt-PT", MONEY2)}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                        <tfoot>
                          <tr className="total-row">
                            <td className="total-label">TOTAL</td>
                            <td className="text-right">{"€" + divGrandGross.toLocaleString("pt-PT", MONEY2)}</td>
                            <td className="text-right" style={{ color: "var(--red)" }}>
                              {"-€" + divGrandWithheld.toLocaleString("pt-PT", MONEY2)}
                            </td>
                            <td className="text-right" style={{ color: "var(--red)" }}>
                              {"-€" + divGrandTaxLocal.toLocaleString("pt-PT", MONEY2)}
                            </td>
                            <td className="text-right" style={{ color: "var(--red)" }}>
                              {"-€" + (divGrandWithheld + divGrandTaxLocal).toLocaleString("pt-PT", MONEY2)}
                            </td>
                          </tr>
                        </tfoot>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })()
      }
      <div className="tax-split mb-6">
        <div className="tax-split-main">
          {reembolsoByCountry.length > 0 && (
            <div className="card" style={{ height: "100%" }}>
              <Shdr
                title="Reembolso Dupla Tributação — por país"
                hint={
                  (year === "ALL" ? "Todos os anos" : year) +
                  " · dividendo bruto × taxa do tratado = retido no estrangeiro"
                }
              />
              <div style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead>
                    <tr className="border-b border-[var(--border)]">
                      {[
                        "País",
                        "Ticker(s)",
                        "Taxa original",
                        "Taxa tratado",
                        "Dividendo bruto",
                        "Retido (reembolso)",
                      ].map((x) => (
                        <th
                          key={x}
                          className={x === "País" || x === "Ticker(s)" ? "text-left" : "text-right"}
                          style={{
                            padding: "6px 8px",
                            color: "var(--muted)",
                            fontWeight: 600,
                            fontSize: 12,
                            textTransform: "uppercase",
                          }}
                        >
                          {x}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {reembolsoByCountry.map((c) => (
                      <tr key={c.flag} className="border-b" style={{ borderColor: "var(--s2)" }}>
                        <td style={{ padding: "8px 8px", fontWeight: 600 }} title={c.flag}>
                          {c.name}
                        </td>
                        <td style={{ padding: "8px 8px", fontSize: 12, color: "var(--muted)" }}>
                          {c.tickers.join(" · ")}
                        </td>
                        <td
                          style={{ padding: "8px 8px", textAlign: "right", color: "var(--muted)" }}
                          title="Taxa de retenção na fonte sem tratado (lei do país)"
                        >
                          {c.domestic != null ? fpc(c.domestic) : "—"}
                        </td>
                        <td style={{ padding: "8px 8px", textAlign: "right" }}>{fpc(c.rate)}</td>
                        <td style={{ padding: "8px 8px", textAlign: "right", fontFamily: "var(--mono)" }}>
                          {fe(c.grossEUR)}
                        </td>
                        <td
                          style={{
                            padding: "8px 8px",
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            fontWeight: 700,
                            color: c.withheld > 0 ? "var(--green)" : "var(--muted)",
                          }}
                        >
                          {c.withheld > 0 ? "+" + fe(c.withheld) : "—"}
                        </td>
                      </tr>
                    ))}
                    <tr className="total-row">
                      <td className="total-label" style={{ padding: "8px 8px" }} colSpan={2}>
                        TOTAL
                      </td>
                      <td />
                      <td />
                      <td
                        style={{
                          padding: "8px 8px",
                          textAlign: "right",
                          fontFamily: "var(--mono)",
                          fontWeight: 700,
                        }}
                      >
                        {fe(divTotal.grossEUR)}
                      </td>
                      <td
                        style={{
                          padding: "8px 8px",
                          textAlign: "right",
                          fontFamily: "var(--mono)",
                          fontWeight: 700,
                          color: "var(--green)",
                        }}
                      >
                        {"+" + fe(divTotal.withheld)}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
        <div className="tax-split-side">
          <div className="card-sm" style={{ height: "100%" }}>
            <Shdr title="Redução por Período de Detenção" />
            {(() => {
              const tiers = [
                { from: 0, to: 2, label: "< 2 anos", excl: 0 },
                { from: 2, to: 5, label: "2-5 anos", excl: 0.1 },
                { from: 5, to: 8, label: "5-8 anos", excl: 0.2 },
                { from: 8, to: null, label: "> 8 anos", excl: 0.3 },
              ].map((t) => ({ ...t, rate: TAX_RATE * (1 - t.excl) }));
              // Group cgRows by tier based on holding years
              const tierData = tiers.map((tier) => {
                const rows = cgRows.filter((r) => {
                  const y = r.yrs || 0;
                  const inTier = y >= tier.from && (tier.to === null || y < tier.to);
                  return inTier && r.plEur > 0; // only gains, not losses
                });
                const totalGain = rows.reduce((s, r) => s + r.plEur, 0);
                const taxPaid = rows.reduce((s, r) => s + (r.tax || 0), 0);
                const taxFull = totalGain * TAX_RATE;
                const saved = taxFull - taxPaid;
                return { ...tier, count: rows.length, totalGain, taxPaid, saved };
              });
              const totalSaved = tierData.reduce((s, t) => s + t.saved, 0);
              const hasData = cgRows.some((r) => r.plEur > 0);
              return (
                <div>
                  <div className="grid grid-cols-2 gap-3" style={{ marginBottom: 12 }}>
                    {tierData.map((tier, i) => {
                      const active = tier.count > 0;
                      return (
                        <div
                          key={i}
                          style={{
                            background: active ? "rgba(251,191,36,.08)" : "var(--s2)",
                            border: "1px solid " + (active ? "var(--gold)" : "var(--border)"),
                            borderRadius: 8,
                            padding: "12px 14px",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: active ? "var(--gold)" : "var(--muted)",
                              marginBottom: 2,
                            }}
                          >
                            {tier.label}
                          </div>
                          <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8 }}>
                            {tier.excl === 0
                              ? "sem exclusão · 28%"
                              : "exclusão " +
                                (tier.excl * 100).toFixed(0) +
                                "% → " +
                                (tier.rate * 100).toFixed(1).replace(".", ",") +
                                "%"}
                          </div>
                          {active ? (
                            <div>
                              <div style={{ fontWeight: 700, color: "var(--text)", fontSize: 14 }}>
                                {tier.count + " pos."}
                              </div>
                              <div style={{ fontSize: 12, color: "var(--green)", marginTop: 2 }}>
                                {fn(tier.totalGain) + " €"}
                              </div>
                              {tier.saved > 0 && (
                                <div style={{ fontSize: 12, color: "var(--blue)", marginTop: 4 }}>
                                  {"poupança: €" + fn(tier.saved)}
                                </div>
                              )}
                            </div>
                          ) : (
                            <div style={{ color: "var(--muted)", fontSize: 13 }}>—</div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  {hasData && totalSaved > 0 && (
                    <div
                      style={{
                        background: "rgba(59,130,246,.08)",
                        border: "1px solid var(--blue)",
                        borderRadius: 6,
                        padding: "8px 12px",
                        fontSize: 12,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <span style={{ color: "var(--muted)" }}>Poupança total vs taxa plena 28%</span>
                      <span style={{ fontWeight: 700, color: "var(--blue)" }}>
                        {"+€" + fn(totalSaved) + " poupados"}
                      </span>
                    </div>
                  )}
                  <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 8, fontStyle: "italic" }}>
                    {""}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </div>
    </div>
  );
}
