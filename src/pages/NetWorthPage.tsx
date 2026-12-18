import type { ReactNode } from 'react';
import type { AforroRow, AppData, ColorPair, DepositoRow, JurosRow } from '../types';
import { useState, useMemo } from 'react';
import { StaleDot } from '../components/StaleDot';
import { InfoTooltip, Shdr } from '../components/ui';
import { AFORRO_MATURITY_YEARS, aforroEndDate } from '../lib/aforro';
import { DATA_YEARS } from '../lib/constants';
import { cx, fn, fp } from '../lib/fifo';
import { priceFreshness } from '../lib/prices';
import { isBond } from '../lib/assets';
import { investmentLot, investmentsOf, investmentsSummary, wealthInvestments } from '../lib/wealth';

// Interest of one year in a juros row (the row also holds text fields).
const jurosYear = (r: JurosRow, y: string): number => {
  const v = r[y];
  return typeof v === "number" ? v : Number(v) || 0;
};
export function PatrimonioPage({ wealth, pos, cfg }: Pick<AppData, 'wealth' | 'pos' | 'cfg'>) {
  const [ownerFilter, setOwnerFilter] = useState("Todos");
  const ppr = wealth?.ppr || [];
  const aforro = wealth?.aforro || [];
  const depositos = wealth?.depositos || [];
  const depositosSorted = useMemo(
    () =>
      [...depositos].sort((a, b) => {
        const da = a.endDate || "9999",
          db = b.endDate || "9999";
        return da < db ? -1 : da > db ? 1 : 0;
      }),
    [depositos],
  );
  const juros = wealth?.juros || [];
  const empty =
    !ppr.length &&
    !aforro.length &&
    !depositos.length &&
    !wealthInvestments(wealth).length &&
    !(pos || []).some((p) => p.n > 0);
  if (empty)
    return (
      <div style={{ padding: 48, textAlign: "center", color: "var(--muted)", fontSize: 13 }}>
        Importa o wealth.json para ver o teu património.
      </div>
    );
  /* helpers */
  const fm = (v: number | string | null | undefined) =>
    v == null
      ? "—"
      : typeof v === "string"
        ? v
        : "€" + v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const TH = (...cols: string[]) => (
    <thead>
      <tr>
        {cols.map((c) => (
          <th key={c}>{c}</th>
        ))}
      </tr>
    </thead>
  );
  const owners: Record<string, ColorPair> = wealth?.owners || {};
  const ownerStyle = (o: string | undefined): ColorPair => (o && owners[o]) || { color: "#c084fc", bg: "#2a1a2a" };
  const ownerBadge = (o: string | undefined) => {
    const s = ownerStyle(o);
    return (
      <span
        style={{
          fontSize: 12,
          padding: "2px 7px",
          borderRadius: 10,
          background: s.bg,
          color: s.color,
          fontWeight: 600,
        }}
      >
        {o}
      </span>
    );
  };
  const statusStyle = (st: string) => {
    const sc: Record<string, ColorPair> = wealth?.statusColors || {};
    const s = sc[st] || sc["default"] || { bg: "#2a1a00", color: "var(--gold)" };
    return { background: s.bg, color: s.color };
  };
  // A deposit's End Date having already passed overrides whatever status was
  // stored (which is often stale/manually-set) — always show 'Terminado' in
  // red once the term is over, regardless of what 'status' says.
  const depDisplayStatus = (r: DepositoRow) => {
    if (r.endDate) {
      const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(r.endDate);
      if (m) {
        const end = new Date(+m[3], +m[2] - 1, +m[1]);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (end < today) return { label: "Terminado", style: { background: "#3b0a0a", color: "var(--red)" } };
      }
    }
    return r.status ? { label: r.status, style: statusStyle(r.status) } : null;
  };
  /* ── Owner filter ───────────────────────────────────────────────────────── */
  // Owner of the main portfolio (Config → Dono da carteira); interest without an owner goes to them too.
  const PORT_OWNER = (cfg?.portfolioOwner || "").trim() || "Eu";
  const ownerList = ["Todos", ...new Set([...Object.keys(owners), PORT_OWNER])];
  const matchOwner = (o: string | undefined) => ownerFilter === "Todos" || o === ownerFilter;
  const jurosFiltered = juros.filter((r) => matchOwner(r.investidor || r.owner || PORT_OWNER));
  /* ── Date helpers ────────────────────────────────────────────────────────── */
  const TODAY = new Date();
  function durLabel(isoDate: string | null | undefined) {
    if (!isoDate) return "—";
    const [y, m, d] = isoDate.split("-").map(Number);
    const ms = TODAY.getTime() - new Date(y, m - 1, d).getTime();
    const days = Math.floor(ms / 86400000);
    if (days < 0) return "—";
    if (days < 30) return days + "d";
    if (days < 365) return Math.floor(days / 30) + "m";
    const yrs = Math.floor(days / 365),
      rem = Math.floor((days % 365) / 30);
    return yrs + "a" + (rem ? " " + rem + "m" : "");
  }
  /* ── PPR ─────────────────────────────────────────────────────────────────── */
  const pprFiltered = ppr.filter((r) => matchOwner(r.owner));
  const pprInvested = pprFiltered.reduce((s, r) => s + (r.valorInvestido || 0), 0);
  const pprGains = pprFiltered.reduce((s, r) => s + (r.ganhosBrutos || 0), 0);
  const pprCurrentTotal = pprInvested + pprGains;
  /* ── Aforro ──────────────────────────────────────────────────────────────── */
  const aSum = (field: keyof AforroRow) =>
    aforro
      .filter((r) => matchOwner(r.owner))
      .reduce((s, r) => {
        const v = r[field];
        return s + (typeof v === "number" ? v : 0);
      }, 0);
  const allJuros = aforro.filter((r) => matchOwner(r.owner)).reduce((s, r) => s + (r.juros || 0), 0);
  const aforroInvested = aSum("investimento");
  const aforroTotal = aforroInvested + allJuros;
  /* ── Depósitos ───────────────────────────────────────────────────────────── */
  const depFiltered = depositos.filter((r) => matchOwner(r.investidor));
  const depTotal = depFiltered.reduce((s, r) => s + (r.valor || 0), 0);
  const depInterest = depFiltered.reduce((s, r) => {
    if (r.netProfit != null) return s + r.netProfit;
    if (r.valor && r.rate && r.dataInicio) {
      const days = (TODAY.getTime() - new Date(r.dataInicio).getTime()) / (1000 * 60 * 60 * 24);
      return s + r.valor * r.rate * (days / 365);
    }
    return s + (r.valor && r.rate ? r.valor * r.rate : 0);
  }, 0);
  /* ── Investimentos fora da carteira ───────────────────────────────────────────────── */
  // Investments outside the portfolio (one section per owner), respecting the owner filter.
  const invSum = wealthInvestments(wealth)
    .filter((w) => matchOwner(w.owner))
    .map((w) => investmentsSummary(investmentsOf(wealth, w.key), pos, cfg))
    .reduce((a, b) => ({ value: a.value + b.value, cost: a.cost + b.cost, pl: a.pl + b.pl }), {
      value: 0,
      cost: 0,
      pl: 0,
    });
  /* ── Portfolio (main owner) — Stocks, ETFs and Bonds, in EUR ───────────────── */
  const fxUsd = cfg?.fxEurUsd || 1.08;
  const portLines = [
    { key: "stocks", label: "Stocks", color: "var(--green)", val: 0, cost: 0, count: 0 },
    { key: "etfs", label: "ETFs", color: "var(--blue)", val: 0, cost: 0, count: 0 },
    { key: "bonds", label: "Bonds", color: "#f59e0b", val: 0, cost: 0, count: 0 },
  ];
  (pos || [])
    .filter((p) => p.n > 0)
    .forEach((p) => {
      const c = cx(p);
      const fx = p.cat === "USD" ? fxUsd : 1;
      const line = portLines[isBond(p) ? 2 : p.cat === "ETF" ? 1 : 0];
      line.val += c.val / fx;
      line.cost += c.cost / fx;
      line.count++;
    });
  const showPort = matchOwner(PORT_OWNER);
  const portTotal = showPort ? portLines.reduce((s, l) => s + l.val, 0) : 0;
  const portCost = showPort ? portLines.reduce((s, l) => s + l.cost, 0) : 0;
  const portPL = portTotal - portCost;
  /* ── Summary totals ──────────────────────────────────────────────────────── */
  const grandTotal = pprCurrentTotal + aforroTotal + depTotal + depInterest + invSum.value + portTotal;
  const grandGains = pprGains + allJuros + depInterest + invSum.pl + portPL;
  return (
    <div>
      <div className="nw-kpis mb-6">
        <div className="kpi kpi-bl">
          <div className="text-[10px] font-bold uppercase tracking-[.06em] text-slate-500 mb-1">
            Total Património
          </div>
          <div style={{ fontSize: 22, fontWeight: 800, color: "var(--text)" }}>{"€" + fn(grandTotal)}</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">
            Portfolio + PPR + Aforro + Depósitos + Investimentos
          </div>
        </div>
        <div className="kpi kpi-gr">
          <div className="text-[10px] font-bold uppercase tracking-[.06em] text-slate-500 mb-1">
            Ganhos Totais
          </div>
          <div
            style={{ fontSize: 22, fontWeight: 700, color: grandGains >= 0 ? "var(--green)" : "var(--red)" }}
          >
            {(grandGains >= 0 ? "+" : "") + fm(grandGains)}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-1">
            Portfolio + Juros + PPR + Depósitos + Investimentos
          </div>
        </div>
        <div className={"kpi " + (grandTotal - grandGains > 0 && grandGains >= 0 ? "kpi-gr" : "kpi-bl")}>
          <div className="text-[10px] font-bold uppercase tracking-[.06em] text-slate-500 mb-1">Retorno</div>
          {(() => {
            const invested = grandTotal - grandGains;
            const retPct = invested > 0 ? (grandGains / invested) * 100 : null;
            return (
              <div
                style={{
                  fontSize: 22,
                  fontWeight: 700,
                  color: retPct == null ? "var(--muted)" : retPct >= 0 ? "var(--green)" : "var(--red)",
                }}
              >
                {retPct != null ? (retPct >= 0 ? "+" : "") + retPct.toFixed(2) + "%" : "—"}
              </div>
            );
          })()}
          <div className="text-[11px] text-[var(--muted)] mt-1">Ganhos face ao capital investido</div>
        </div>
        <div className="kpi kpi-bl">
          <div className="text-[10px] font-bold uppercase tracking-[.06em] text-slate-500 mb-2">
            Por Investidor
          </div>
          {(() => {
            const wOwners: Record<string, ColorPair> = wealth?.owners || {};
            const vals: Record<string, number> = {};
            (wealth?.ppr || []).forEach((r) => {
              if (!r.owner) return;
              vals[r.owner] = (vals[r.owner] || 0) + (r.valorInvestido || 0) + (r.ganhosBrutos || 0);
            });
            (wealth?.aforro || []).forEach((r) => {
              if (!r.owner) return;
              vals[r.owner] = (vals[r.owner] || 0) + (Number(r.investimento) || 0) + (r.juros || 0);
            });
            (wealth?.depositos || []).forEach((r) => {
              if (!r.investidor) return;
              vals[r.investidor] = (vals[r.investidor] || 0) + (r.valor || 0);
            });
            (wealth?.juros || []).forEach((r) => {
              if (!r.investidor) return;
              vals[r.investidor] = (vals[r.investidor] || 0) + (r.valor || 0);
            });
            wealthInvestments(wealth).forEach((w) => {
              const val = investmentsSummary(investmentsOf(wealth, w.key), pos, cfg).value;
              if (val) vals[w.owner] = (vals[w.owner] || 0) + val;
            });
            const portAll = portLines.reduce((s, l) => s + l.val, 0);
            if (portAll > 0) vals[PORT_OWNER] = (vals[PORT_OWNER] || 0) + portAll;
            const entries = Object.entries(vals)
              .filter(([, v]) => v > 0)
              .sort((a, b) => b[1] - a[1]);
            const tot = entries.reduce((s, [, v]) => s + v, 0);
            // Two owners per row.
            return (
              <div
                style={{ display: "grid", gridTemplateColumns: "repeat(2,minmax(0,1fr))", gap: "8px 18px" }}
              >
                {entries.map(([owner, val]) => {
                  const s = wOwners[owner] || { color: "#c084fc", bg: "#2a1a2a" };
                  const pct = tot > 0 ? val / tot : 0;
                  return (
                    <div key={owner} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span
                        style={{
                          fontSize: 12,
                          padding: "1px 7px",
                          borderRadius: 10,
                          background: s.bg,
                          color: s.color,
                          fontWeight: 600,
                          minWidth: 56,
                          textAlign: "center",
                        }}
                      >
                        {owner}
                      </span>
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
                            width: (pct * 100).toFixed(1) + "%",
                            background: s.color,
                            borderRadius: 3,
                          }}
                        />
                      </div>
                      <span style={{ fontSize: 12, color: "var(--muted)", minWidth: 48, textAlign: "right" }}>
                        {"€" + Math.round(val / 1000) + "k"}
                      </span>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>
      </div>
      <div className="flex gap-2 flex-wrap mb-6">
        {ownerList.map((o) => {
          const s = o === "Todos" ? null : ownerStyle(o);
          const active = ownerFilter === o;
          return (
            <button
              key={o}
              onClick={() => setOwnerFilter(o)}
              style={{
                padding: "5px 14px",
                borderRadius: 20,
                fontSize: 13,
                fontWeight: 600,
                cursor: "pointer",
                border: "1px solid " + (active ? (s ? s.color : "var(--blue)") : "var(--border)"),
                background: active ? (s ? s.bg : "#1c1c1f") : "transparent",
                color: active ? (s ? s.color : "var(--blue)") : "var(--muted)",
              }}
            >
              {o}
            </button>
          );
        })}
      </div>
      {
        /* ── Distribuição de ativos por investidor ────────────────────────────── */
        (() => {
          // Same valuation rules as the "Por Investidor" KPI, split by asset class.
          const CATS = [
            { key: "dep", label: "Depósitos", color: "#2dd4bf" },
            { key: "ppr", label: "PPR", color: "#34d399" },
            { key: "aforro", label: "Cert. Aforro", color: "#10b981" },
            { key: "juros", label: "Juros", color: "#10b981" },
            { key: "inv", label: "Investimentos", color: "#c084fc" },
          ];
          const alloc: Record<string, Record<string, number>> = {};
          const add = (o: string | undefined, k: string, v: number) => {
            if (!o || !v) return;
            alloc[o] = alloc[o] || {};
            alloc[o][k] = (alloc[o][k] || 0) + v;
          };
          // The main portfolio's stocks and ETFs count as Investimentos, like the other owners' investment lots.
          portLines.forEach((l) => add(PORT_OWNER, "inv", l.val));
          depositos.forEach((r) => add(r.investidor, "dep", r.valor || 0));
          ppr.forEach((r) => add(r.owner, "ppr", (r.valorInvestido || 0) + (r.ganhosBrutos || 0)));
          aforro.forEach((r) => add(r.owner, "aforro", (Number(r.investimento) || 0) + (r.juros || 0)));
          juros.forEach((r) => add(r.investidor || r.owner || PORT_OWNER, "juros", r.valor || 0));
          wealthInvestments(wealth).forEach((w) =>
            (investmentsOf(wealth, w.key)).forEach((r) =>
              add(w.owner, "inv", investmentLot(r, pos, cfg).value),
            ),
          );
          const rows = Object.entries(alloc)
            .filter(([o]) => matchOwner(o))
            .map(([o, v]) => ({ owner: o, vals: v, total: CATS.reduce((s, c) => s + (v[c.key] || 0), 0) }))
            .filter((r) => r.total > 0)
            .sort((a, b) => b.total - a.total);
          if (!rows.length) return null;
          const cats = CATS.filter((c) => rows.some((r) => (r.vals[c.key] || 0) > 0));
          const showTotal = rows.length > 1;
          const sumAll: Record<string, number> = {};
          cats.forEach((c) => {
            sumAll[c.key] = rows.reduce((s, r) => s + (r.vals[c.key] || 0), 0);
          });
          const totAll = rows.reduce((s, r) => s + r.total, 0);
          const pctTxt = (v: number, t: number) => (t > 0 && v > 0 ? ((v / t) * 100).toFixed(1) + "%" : "—");
          const cell = (v: number, t: number, c: { key: string; label: string; color: string }) => (
            <td key={c.key}>
              {v > 0 ? (
                <div>
                  <div style={{ fontWeight: 700, color: c.color }}>{pctTxt(v, t)}</div>
                  <div className="text-[11px] text-[var(--muted)] font-mono">{fm(v)}</div>
                </div>
              ) : (
                <span style={{ color: "var(--muted)" }}>—</span>
              )}
            </td>
          );
          return (
            <div className="mb-8">
              <Shdr title="Distribuição de Ativos por Investidor" />
              <div className="flex gap-4 flex-wrap mb-2 text-[11px] text-[var(--muted)]">
                {cats.map((c) => (
                  <span key={c.key} style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 2,
                        background: c.color,
                        display: "inline-block",
                      }}
                    />
                    {c.label}
                  </span>
                ))}
              </div>
              <div className="card-table overflow-x-auto">
                <table>
                  {TH("Investidor", ...cats.map((c) => c.label), "Total")}
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.owner}>
                        <td>{ownerBadge(r.owner)}</td>
                        {cats.map((c) => cell(r.vals[c.key] || 0, r.total, c))}
                        <td className="font-mono font-bold">{fm(r.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                  {showTotal && (
                    <tfoot>
                      <tr className="tfoot-total">
                        <td className="text-muted font-semibold">TOTAL</td>
                        {cats.map((c) => cell(sumAll[c.key], totAll, c))}
                        <td className="font-mono font-bold">{fm(totAll)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>
          );
        })()
      }
      <Shdr title="Depósitos a Prazo" />
      {depositos.filter((r) => matchOwner(r.investidor)).length ? (
        <div className="card-table mb-8 overflow-x-auto">
          <table>
            {TH(
              "Investidor",
              "Valor",
              "Taxa",
              "Plataforma",
              "Rend. Anual",
              "Início",
              "Duração",
              "End Date",
              "Status",
            )}
            <tbody>
              {depositosSorted
                .filter((r) => matchOwner(r.investidor))
                .map((r, i) => (
                  <tr key={i}>
                    <td>{ownerBadge(r.investidor)}</td>
                    <td className="font-mono text-[13px] font-bold">{fm(r.valor)}</td>
                    <td className="text-[var(--gold)]">
                      {r.rate != null ? (r.rate * 100).toFixed(2) + "%" : "—"}
                    </td>
                    <td>{r.plataforma || "—"}</td>
                    <td style={{ color: "var(--green)", fontWeight: 600 }}>
                      {fm(r.netProfit != null ? r.netProfit : r.valor && r.rate ? r.valor * r.rate : null)}
                    </td>
                    <td className="text-[11px] text-[var(--muted)]">{r.dataInicio || "—"}</td>
                    <td className="mono-sm-gold">{durLabel(r.dataInicio)}</td>
                    <td className="text-[11px] text-[var(--muted)]">{r.endDate || "—"}</td>
                    <td>
                      {(() => {
                        const s = depDisplayStatus(r);
                        return s ? (
                          <span
                            style={{
                              fontSize: 12,
                              padding: "2px 7px",
                              borderRadius: 10,
                              fontWeight: 600,
                              ...s.style,
                            }}
                          >
                            {s.label}
                          </span>
                        ) : (
                          "—"
                        );
                      })()}
                    </td>
                  </tr>
                ))}
            </tbody>
            <tfoot>
              <tr className="tfoot-total">
                <td className="text-muted font-semibold">TOTAL</td>
                <td className="font-mono text-[13px]">{fm(depTotal)}</td>
                <td />
                <td />
                <td style={{ color: "var(--green)", fontWeight: 700 }}>{fm(depInterest)}</td>
                <td colSpan={4} />
              </tr>
            </tfoot>
          </table>
        </div>
      ) : null}
      <div style={{ marginTop: 20 }} />
      <Shdr title="PPR" />
      <div className="card-table mb-2 overflow-x-auto">
        <table>
          {TH("Owner", "Produto", "Contribuição", "Ganhos Brutos", "Retorno %")}
          <tbody>
            {pprFiltered.map((r, i) => (
              <tr key={i}>
                <td>{ownerBadge(r.owner)}</td>
                <td>{r.produto}</td>
                <td className="font-mono">{fm(r.valorInvestido)}</td>
                <td
                  style={{
                    color:
                      r.ganhosBrutos == null
                        ? "var(--muted)"
                        : r.ganhosBrutos >= 0
                          ? "var(--green)"
                          : "var(--red)",
                  }}
                >
                  {r.ganhosBrutos == null ? "—" : (r.ganhosBrutos >= 0 ? "+" : "") + fm(r.ganhosBrutos)}
                </td>
                <td
                  style={{
                    color:
                      r.ganhosBrutos == null || !r.valorInvestido
                        ? "var(--muted)"
                        : r.ganhosBrutos >= 0
                          ? "var(--green)"
                          : "var(--red)",
                    fontWeight: 600,
                  }}
                >
                  {r.ganhosBrutos != null && r.valorInvestido
                    ? (r.ganhosBrutos > 0 ? "+" : "") +
                      ((r.ganhosBrutos / r.valorInvestido) * 100).toFixed(2) +
                      "%"
                    : "—"}
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr className="tfoot-total">
              <td className="text-muted font-semibold">TOTAL</td>
              <td />
              <td>{fm(pprInvested)}</td>
              <td style={{ color: pprGains >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                {pprGains >= 0 ? "+" + fm(pprGains) : fm(pprGains)}
              </td>
              <td style={{ color: pprGains >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                {pprInvested > 0
                  ? (pprGains >= 0 ? "+" : "") + ((pprGains / pprInvested) * 100).toFixed(2) + "%"
                  : "—"}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      <div style={{ marginTop: 20 }} />
      <Shdr title="Certificados de Aforro" />
      <div className="card-table mb-2 overflow-x-auto">
        <table>
          {TH("Owner", "Investimento", "Série", "Juros", "Retorno %", "End Date")}
          <tbody>
            {aforro
              .filter((r) => matchOwner(r.owner))
              // ordenado por Série (A→Z); na mesma série, maior investimento primeiro
              .sort(
                (a, b) =>
                  String(a.serie || "").localeCompare(String(b.serie || ""), "pt", { numeric: true }) ||
                  (b.investimento || 0) - (a.investimento || 0),
              )
              .map((r, i) => {
                const pct =
                  r.investimento && r.juros != null
                    ? ((r.juros / r.investimento) * 100).toFixed(2) + "%"
                    : "—";
                const pctCol = r.juros > 0 ? "var(--green)" : r.juros < 0 ? "var(--red)" : "var(--muted)";
                return (
                  <tr key={i}>
                    <td>{ownerBadge(r.owner)}</td>
                    <td className="font-mono">{fm(r.investimento)}</td>
                    <td className="font-semibold text-[var(--gold)]">{r.serie}</td>
                    <td style={{ color: "var(--green)", fontWeight: 600 }}>{fm(r.juros)}</td>
                    <td style={{ color: pctCol }}>{r.juros > 0 ? "+" + pct : r.juros < 0 ? pct : "0.00%"}</td>
                    <td
                      className="text-[11px] text-[var(--muted)]"
                      title={
                        AFORRO_MATURITY_YEARS[
                          String(r.serie || "")
                            .trim()
                            .toUpperCase()
                        ]
                          ? "Série " +
                            r.serie +
                            ": " +
                            AFORRO_MATURITY_YEARS[String(r.serie).trim().toUpperCase()] +
                            " anos após a constituição"
                          : "Sem prazo definido para esta série"
                      }
                    >
                      {aforroEndDate(r) || "—"}
                    </td>
                  </tr>
                );
              })}
          </tbody>
          <tfoot>
            <tr style={{}}>
              <td colSpan={1} style={{ fontWeight: 600, color: "var(--muted)", fontSize: 13 }}>
                TOTAL
              </td>
              <td className="font-mono">{fm(aforroInvested)}</td>
              <td />
              <td style={{ color: "var(--green)", fontWeight: 700 }}>{fm(allJuros)}</td>
              <td style={{ color: "var(--green)", fontWeight: 700 }}>
                {aforroInvested > 0
                  ? (allJuros >= 0 ? "+" : "") + ((allJuros / aforroInvested) * 100).toFixed(2) + "%"
                  : "—"}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {
        /* ── Juros ──────────────────────────────────────────────────────────────── */
        jurosFiltered.length > 0 && <div style={{ marginTop: 20 }} />
      }
      {jurosFiltered.length > 0 && (
        <div>
          <Shdr title="Juros" />
          <div className="card-table mb-8 overflow-x-auto">
            <table>
              {(() => {
                const years = DATA_YEARS.filter((y) => jurosFiltered.some((r) => r[y] != null));
                return (
                  <thead>
                    <tr>
                      <th>Investidor</th>
                      <th>Plataforma</th>
                      <th>Return %</th>
                      <th>Valor</th>
                      {years.map((y) => (
                        <th key={y}>{y}</th>
                      ))}
                      <th>Total</th>
                    </tr>
                  </thead>
                );
              })()}
              <tbody>
                {jurosFiltered.map((r, i) => {
                  const years = DATA_YEARS.filter((y) => jurosFiltered.some((row) => row[y] != null));
                  const total = years.reduce((s, y) => s + jurosYear(r, y), 0);
                  const retPct = (r.valor || 0) > 0 && r.valor ? (total / r.valor) * 100 : null;
                  return (
                    <tr key={i}>
                      <td>{ownerBadge(r.investidor)}</td>
                      <td className="font-semibold">{r.plataforma}</td>
                      <td
                        style={{
                          color:
                            retPct == null ? "var(--muted)" : retPct >= 0 ? "var(--green)" : "var(--red)",
                          fontWeight: 600,
                        }}
                      >
                        {retPct != null ? (retPct >= 0 ? "+" : "") + retPct.toFixed(2) + "%" : "—"}
                      </td>
                      <td>
                        {r.valor != null
                          ? "€" +
                            r.valor.toLocaleString("pt-PT", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })
                          : "—"}
                      </td>
                      {years.map((y) => (
                        <td key={y} style={{ fontSize: 13 }}>
                          {r[y] != null
                            ? "€" +
                              r[y].toLocaleString("pt-PT", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })
                            : "—"}
                        </td>
                      ))}
                      <td className="font-bold text-[var(--gold)]">
                        {"€" +
                          total.toLocaleString("pt-PT", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="tfoot-total">
                  <td className="text-muted font-semibold">TOTAL</td>
                  <td />
                  {(() => {
                    const totalValor = jurosFiltered.reduce((s, r) => s + (r.valor || 0), 0);
                    const years0 = DATA_YEARS.filter((y) => jurosFiltered.some((r) => r[y] != null));
                    const totalJuros = jurosFiltered.reduce(
                      (s, r) => s + years0.reduce((t, y) => t + jurosYear(r, y), 0),
                      0,
                    );
                    const retPct = totalValor > 0 ? (totalJuros / totalValor) * 100 : null;
                    return (
                      <td
                        style={{
                          color:
                            retPct == null ? "var(--muted)" : retPct >= 0 ? "var(--green)" : "var(--red)",
                          fontWeight: 700,
                        }}
                      >
                        {retPct != null ? (retPct >= 0 ? "+" : "") + retPct.toFixed(2) + "%" : "—"}
                      </td>
                    );
                  })()}
                  <td className="font-bold text-[var(--gold)]">
                    {"€" +
                      jurosFiltered
                        .reduce((s, r) => s + (r.valor || 0), 0)
                        .toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </td>
                  {(() => {
                    const years = DATA_YEARS.filter((y) => jurosFiltered.some((r) => r[y] != null));
                    const grandTotal = jurosFiltered.reduce(
                      (s, r) => s + years.reduce((t, y) => t + jurosYear(r, y), 0),
                      0,
                    );
                    return [
                      ...years.map((y) => (
                        <td key={y} style={{ fontSize: 13, fontWeight: 700, color: "var(--green)" }}>
                          {"€" +
                            jurosFiltered
                              .reduce((s, r) => s + jurosYear(r, y), 0)
                              .toLocaleString("pt-PT", {
                                minimumFractionDigits: 2,
                                maximumFractionDigits: 2,
                              })}
                        </td>
                      )),
                      <td className="font-bold text-[var(--gold)]">
                        {"€" +
                          grandTotal.toLocaleString("pt-PT", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                      </td>,
                    ];
                  })()}
                </tr>
              </tfoot>
            </table>
          </div>
        </div>
      )}
      {wealthInvestments(wealth).map((w) => {
        const items = investmentsOf(wealth, w.key);
        if (!items.length || !matchOwner(w.owner)) return null;
        const sum = investmentsSummary(items, pos, cfg);
        const sumCol = sum.pl >= 0 ? "var(--green)" : "var(--red)";
        return (
          <div key={w.key}>
            <div className="mt-5" />
            <Shdr title={w.label} />
            <div className="card-table mb-8 overflow-x-auto">
              <table>
                {TH(
                  "Ticker",
                  "Data Compra",
                  "Duração",
                  "Investido",
                  "P.Compra",
                  "P.Atual",
                  "Unidades",
                  "Valor Atual",
                  "P&L €",
                  "P&L %",
                )}
                <tbody>
                  {items.map((r, i) => {
                    const lot = investmentLot(r, pos, cfg);
                    const plCol =
                      lot.pl == null ? "var(--muted)" : lot.pl >= 0 ? "var(--green)" : "var(--red)";
                    return (
                      <tr key={i}>
                        <td className="font-semibold">{r.ticker}</td>
                        <td className="text-[11px] text-[var(--muted)]">{r.dataCompra || "—"}</td>
                        <td className="mono-sm-gold">{durLabel(r.dataCompra)}</td>
                        <td className="font-mono">{fm(r.valorInvestido)}</td>
                        <td className="mono-sm-muted">
                          {r.precoCompra != null ? "€" + fn(r.precoCompra) : "—"}
                        </td>
                        <td className="font-mono" title={lot.ref ? priceFreshness(lot.ref).title : ""}>
                          {lot.cv != null ? "€" + fn(lot.cv) : "—"}
                          {lot.ref && <StaleDot p={lot.ref} />}
                        </td>
                        <td className="mono-sm-muted">{lot.units != null ? fn(lot.units, 2) : "—"}</td>
                        <td className="font-mono">{lot.currentVal != null ? fm(lot.currentVal) : "—"}</td>
                        <td style={{ color: plCol }}>
                          {lot.pl != null ? (lot.pl >= 0 ? "+" : "") + fm(lot.pl) : "—"}
                        </td>
                        <td style={{ color: plCol }}>{lot.plp != null ? fp(lot.plp) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
                {
                  // Same total row as the Carteira table (tfoot-total, muted TOTAL, bold value and P&L).
                  items.length > 1 && (
                    <tfoot>
                      <tr className="tfoot-total">
                        <td className="text-muted font-semibold" colSpan={3}>
                          TOTAL
                        </td>
                        <td className="font-mono">{fm(sum.cost)}</td>
                        <td />
                        <td />
                        <td className="mono-sm-muted">
                          {fn(
                            items.reduce((s, r) => s + (investmentLot(r, pos, cfg).units || 0), 0),
                            2,
                          )}
                        </td>
                        <td className="font-mono font-bold">{fm(sum.value)}</td>
                        <td style={{ color: sumCol, fontWeight: 700 }}>
                          {(sum.pl >= 0 ? "+" : "") + fm(sum.pl)}
                        </td>
                        <td style={{ color: sumCol, fontWeight: 700 }}>
                          {sum.cost ? fp(sum.pl / sum.cost) : "—"}
                        </td>
                      </tr>
                    </tfoot>
                  )
                }
              </table>
            </div>
          </div>
        );
      })}
      {
        /* ── Carteira (main portfolio) ─────────────────────────────────────────── */
        showPort && portTotal > 0 && (
          <div className="mt-5 mb-8">
            <Shdr title="Carteira — Acções e ETFs" />
            <div className="card-table overflow-x-auto">
              <table>
                {TH("Owner", "Tipo", "Posições", "Investido", "Valor Atual", "P&L €", "P&L %", "% Portfolio")}
                <tbody>
                  {portLines
                    .filter((l) => l.count > 0)
                    .map((l) => {
                      const pl = l.val - l.cost;
                      const plCol = pl >= 0 ? "var(--green)" : "var(--red)";
                      return (
                        <tr key={l.key}>
                          <td>{ownerBadge(PORT_OWNER)}</td>
                          <td className="font-semibold">
                            <span
                              style={{
                                display: "inline-block",
                                width: 8,
                                height: 8,
                                borderRadius: "50%",
                                background: l.color,
                                marginRight: 7,
                              }}
                            />
                            {l.label}
                          </td>
                          <td className="mono-sm-muted">{l.count}</td>
                          <td className="font-mono">{fm(l.cost)}</td>
                          <td className="font-mono font-bold">{fm(l.val)}</td>
                          <td style={{ color: plCol }}>{(pl >= 0 ? "+" : "") + fm(pl)}</td>
                          <td style={{ color: plCol, fontWeight: 600 }}>
                            {l.cost > 0 ? fp(pl / l.cost) : "—"}
                          </td>
                          <td className="mono-sm-muted">
                            {portTotal > 0 ? ((l.val / portTotal) * 100).toFixed(1) + "%" : "—"}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
                <tfoot>
                  <tr className="tfoot-total">
                    <td className="text-muted font-semibold">TOTAL</td>
                    <td />
                    <td className="mono-sm-muted">{portLines.reduce((s, l) => s + l.count, 0)}</td>
                    <td className="font-mono">{fm(portCost)}</td>
                    <td className="font-mono font-bold">{fm(portTotal)}</td>
                    <td style={{ color: portPL >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                      {(portPL >= 0 ? "+" : "") + fm(portPL)}
                    </td>
                    <td style={{ color: portPL >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                      {portCost > 0 ? fp(portPL / portCost) : "—"}
                    </td>
                    <td className="mono-sm-muted">100%</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        )
      }
    </div>
  );
}
/* ════════════════════════════════════════════
   TAX CALCULATOR PAGE
   ════════════════════════════════════════════ */
// KPI-style summary card used on the Tax page (6 instances: Reembolso Dupla
// Tributação, Imposto Líquido, Capital Gains Tax, Comissões, Dividend Tax, Juros
// Tax). Hoisted to top level — was previously defined inside TaxCalcPage's
// render body and used as a JSX component 6 times, forcing 6 full unmount/
// remounts on every re-render of the page.
export function SummaryCard({
  label,
  value,
  sub,
  icon,
  accent,
  tooltip,
}: {
  label: ReactNode;
  value: ReactNode;
  sub?: ReactNode;
  icon?: ReactNode;
  accent?: string;
  tooltip?: string;
}) {
  const col =
    accent === "red"
      ? "var(--red)"
      : accent === "green"
        ? "var(--green)"
        : accent === "blue"
          ? "var(--blue)"
          : "#e2e8f0";
  return (
    <div
      style={{
        background: "var(--surface)",
        border: "1px solid var(--border)",
        borderRadius: 10,
        padding: 16,
        minWidth: 0,
      }}
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
        <div
          style={{
            fontSize: 13,
            color: "var(--muted)",
            letterSpacing: ".06em",
            textTransform: "uppercase",
            display: "flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          {label}
          {tooltip && <InfoTooltip text={tooltip} />}
        </div>
        <span style={{ fontSize: 16, color: "var(--muted)" }}>{icon}</span>
      </div>
      <div style={{ fontSize: 26, fontWeight: 700, color: col, marginTop: 8 }}>{value}</div>
      <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{sub}</div>
    </div>
  );
}
