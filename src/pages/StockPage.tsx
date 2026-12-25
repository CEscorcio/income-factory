import { effectiveThesis } from '../lib/fetchedFundamentals';
import { FinancialsGrid } from '../components/FinancialsGrid';
import { readFhCache } from '../lib/finnhub';
import { MONTH_ABBR_PT, whenLabel } from '../lib/dates';
import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { scoreTier } from '../lib/scoring';
import type { Config, IncomeMap, Position, QualityItem, SetState, Theses, WhtCountry } from '../types';
import type { FifoSale } from '../lib/fifo';
import { isBond, isStock } from '../lib/assets';
import { SafetyChecks } from '../components/SafetyChecks';
import { Fundamentals } from '../components/Fundamentals';
import { ScoreBreakdown } from '../components/ScoreBreakdown';
import { bondFlows, interestReceivedTotal, interestToMaturity } from '../lib/bonds';
import { useEffect, useState } from 'react';
import { decelTone } from '../components/dividendCards';
import { MicroLabel, SectionHead } from '../components/ui';
import { calcHoldingYears } from '../lib/constants';
import { currencySymbol, estimateBuyLotHoldingYears, estimateDividendsByBuy, fifoEngine, fn, fp, getAv, getSoldIncomeTotal, holdingTierLabel, positionTotalReturn } from '../lib/fifo';
import { buildQualMap, getIncome, getIncomeYear, getQual, incomeByYear } from '../lib/portfolio';
import { cgRateForHoldingBase } from '../lib/tax';

// A row counts as "sem info" when its value is empty or a dash placeholder (-, –, —).
export const smNoInfo = (v: unknown): boolean => v == null || (typeof v === "string" && /^\s*[-\u2013\u2014]?\s*$/.test(v));
// Drops whole blocks (SectionHead + its rows) where every row is "sem info" and there is no other content.
// Items before the first SectionHead (TER, nota, ...) are always kept.
type Block = ReactElement<Record<string, unknown>> | false | null | undefined | '' | 0;
export function pruneEmptySections(items: Block[]): Block[] {
  const out: Block[] = [];
  let head: Block | null = null,
    body: Block[] = [];
  const flush = () => {
    if (head === null) {
      out.push(...body);
    } else {
      const rows = body.filter((e): e is ReactElement<Record<string, unknown>> => !!e && !!e.props && e.props["data-kind"] === "row");
      const other = body.filter((e) => e && !(e.props && e.props["data-kind"] === "row"));
      if (rows.some((e) => !e.props["data-empty"]) || other.length > 0) out.push(head, ...body);
    }
    head = null;
    body = [];
  };
  items.forEach((e) => {
    if (e && e.props && e.props["data-kind"] === "sec") {
      flush();
      head = e;
    } else body.push(e);
  });
  flush();
  return out;
}
export function SMRow(label: ReactNode, value: ReactNode, color?: string) {
  return (
    <div
      data-kind="row"
      data-empty={smNoInfo(value) ? "1" : undefined}
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        padding: "3px 0",
        fontSize: 13,
      }}
    >
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <span style={{ fontFamily: "var(--mono)", fontWeight: 600, color: color || "var(--text)" }}>
        {value}
      </span>
    </div>
  );
}
/** Transactions grouped by year: a clickable header row per year (latest open), its rows below. */
function TxYearGroups({
  groups,
  cols,
}: {
  groups: { year: string; summary: string; pl: number | null; plText: string; rows: ReactNode[] }[];
  cols: number;
}) {
  const [open, setOpen] = useState<Set<string>>(() => new Set(groups.length ? [groups[0].year] : []));
  const toggle = (y: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(y)) next.delete(y);
      else next.add(y);
      return next;
    });
  return (
    <>
      {groups.map((g) => {
        const isOpen = open.has(g.year);
        return (
          <tbody key={g.year} className="tx-year">
            <tr className="tx-year-head">
              <td colSpan={cols}>
                <button type="button" className="tx-year-btn" aria-expanded={isOpen} onClick={() => toggle(g.year)}>
                  <span className="tx-year-chev" aria-hidden="true">{isOpen ? "▼" : "▶"}</span>
                  <span className="tx-year-y">{g.year}</span>
                  <span className="tx-year-sum">{g.summary}</span>
                  {g.pl != null && <span className="tx-year-pl" style={{ color: pnlColor(g.pl) }}>{"P&L " + g.plText}</span>}
                </button>
              </td>
            </tr>
            {isOpen && g.rows}
          </tbody>
        );
      })}
    </>
  );
}
export function pnlColor(v: number | null | undefined): string {
  return v == null ? "var(--muted)" : v >= 0 ? "var(--green)" : "var(--red)";
}
// Tier colors for the visual "Factores" cards — green/amber/red bands, same
// spirit as scoreColor() but reused for metrics that aren't quality scores
// (yield, payout, growth, debt, streak). higherIsBetter flips the direction.
export function factorTier(val: number | null | undefined, goodAt: number, okAt: number, higherIsBetter = true) {
  if (val == null) return { bg: "var(--s2)", fg: "var(--faint)" };
  const pass = higherIsBetter ? val >= goodAt : val <= goodAt;
  const mid = higherIsBetter ? val >= okAt : val <= okAt;
  if (pass) return { bg: "var(--bg-green)", fg: "var(--green)" };
  if (mid) return { bg: "var(--bg-ok)", fg: "var(--tier-ok)" };
  return { bg: "var(--bg-red)", fg: "var(--red)" };
}
export function FactorCard({
  icon,
  label,
  value,
  tier,
}: {
  icon: ReactNode;
  label: ReactNode;
  value: ReactNode;
  tier: { bg: string; fg: string };
}) {
  return (
    <div
      style={{
        background: tier.bg,
        borderRadius: 10,
        padding: "10px 12px",
        display: "flex",
        alignItems: "center",
        gap: 10,
        minWidth: 0,
      }}
    >
      <span style={{ fontSize: 16, flexShrink: 0 }}>{icon}</span>
      <div style={{ minWidth: 0 }}>
        <div
          style={{
            fontSize: 11,
            color: tier.fg,
            opacity: 0.85,
            fontWeight: 600,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {label}
        </div>
        <div style={{ fontSize: 13, fontWeight: 800, color: tier.fg, lineHeight: 1.3 }}>{value}</div>
      </div>
    </div>
  );
}
// Bloco "Factores": 6 indicadores-chave (yield, growth 5Y, chowder, payout, streak, dívida/EBITDA).
// Usado na página Teses (já não aparece na modal das posições).
export function StockFactors({ q }: { q: Partial<QualityItem> }) {
  const dy = q.dy;
  const chowder = dy != null && q.g5 != null ? dy + q.g5 : null;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(170px,1fr))", gap: 8 }}>
      <FactorCard
        icon="💰"
        label="Dividend Yield"
        value={dy != null ? fp(dy) : "—"}
        tier={factorTier(dy, 0.03, 0.015, true)}
      />
      <FactorCard
        icon="📈"
        label="Growth (DGR 5Y)"
        value={q.g5 != null ? fp(q.g5) : "—"}
        tier={factorTier(q.g5, 0.05, 0, true)}
      />
      <FactorCard
        icon="🌟"
        label="Chowder Rule"
        value={chowder != null ? fp(chowder) : "—"}
        tier={factorTier(chowder, 0.12, 0.1, true)}
      />
      <FactorCard
        icon="⚖️"
        label="Payout Ratio"
        value={q.py != null ? fp(q.py) : "—"}
        tier={factorTier(q.py, 0.6, 0.92, false)}
      />
      <FactorCard
        icon="🔥"
        label="Streak"
        value={q.str != null ? q.str + " anos" : "—"}
        tier={factorTier(q.str, 10, 1, true)}
      />
      <FactorCard
        icon="🏦"
        label="Dívida/EBITDA"
        value={q.debt != null ? q.debt.toFixed(1) + "x" : "—"}
        tier={factorTier(q.debt, 3, 5, false)}
      />
    </div>
  );
}
// Bloco "Sinais": sinal de crescimento do dividendo (1Y vs 5Y) + barras 10Y e 3Y (quando existem), 5Y e 1Y. Usado na página Teses.
export function StockSignals({ q }: { q: Partial<QualityItem> }) {
  const g1 = q.g1,
    g3 = q.g3,
    g5 = q.g5,
    g10 = q.g10;
  let signal = null;
  if (g1 != null && g1 <= 0) signal = { icon: "⚠️", label: "Corte / Congelamento", color: "var(--red)" };
  else if (g1 != null && g5 != null && g1 > 0 && g5 > 0 && g1 < g5 * 0.5)
    signal = { icon: "📉", label: "Desaceleração", color: "var(--tier-warn)" };
  else if (g1 != null) signal = { icon: "✅", label: "Crescimento saudável", color: "var(--green)" };
  if (!signal) return null;
  const bars =
    g1 != null &&
    g5 != null &&
    (() => {
      const maxG = Math.max(g1, g5, g3 ?? 0, g10 ?? 0, 0.01);
      const barW10 = g10 != null ? Math.min((Math.abs(g10) / maxG) * 100, 100) : 0;
      const barW1 = Math.min((Math.abs(g1) / maxG) * 100, 100);
      const barW3 = g3 != null ? Math.min((Math.abs(g3) / maxG) * 100, 100) : 0;
      const barW5 = Math.min((Math.abs(g5) / maxG) * 100, 100);
      // One line per period: label · bar · value.
      const row = (
        label: string,
        w: number,
        val: string,
        col: string,
        bar: CSSProperties,
        bold: boolean,
        last: boolean,
      ) => (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 10,
            fontSize: 12,
            color: col,
            marginBottom: last ? 0 : 10,
          }}
        >
          <span style={{ width: 28, flexShrink: 0 }}>{label}</span>
          <div
            style={{
              flex: 1,
              position: "relative",
              height: 7,
              background: "var(--s2)",
              borderRadius: 4,
              overflow: "hidden",
            }}
          >
            <div
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                height: "100%",
                width: w + "%",
                ...bar,
                borderRadius: 4,
              }}
            />
          </div>
          <span style={{ width: 52, flexShrink: 0, textAlign: "right", fontWeight: bold ? 700 : 400 }}>
            {val}
          </span>
        </div>
      );
      return (
        <div style={{ padding: "4px 0 8px" }}>
          {g10 != null &&
            row("10Y", barW10, fp(g10), "var(--muted)", { background: "var(--blue)", opacity: 0.3 }, false, false)}
          {row(
            "5Y",
            barW5,
            fp(g5),
            "var(--muted)",
            { background: "var(--blue)", opacity: 0.45 },
            false,
            false,
          )}
          {g3 != null &&
            row("3Y", barW3, fp(g3), "var(--muted)", { background: "var(--blue)", opacity: 0.7 }, false, false)}
          {row("1Y", barW1, fp(g1), decelTone(g1, g5), { background: decelTone(g1, g5) }, true, true)}
        </div>
      );
    })();
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 0" }}>
        <span>{signal.icon}</span>
        <span style={{ fontSize: 13, fontWeight: 600, color: signal.color }}>{signal.label}</span>
      </div>
      {bars || null}
    </div>
  );
}
// Blocos "Qualidade do Dividendo" e "Fundamentais" (métricas por empresa). Usados na página Teses.
export function StockDividendQuality({ q }: { q: Partial<QualityItem> }) {
  return (
    <div>
      {SMRow("DGR 1Y", q.g1 != null ? fp(q.g1) : "—", pnlColor(q.g1))}
      {SMRow("DGR 3Y", q.g3 != null ? fp(q.g3) : "—", pnlColor(q.g3))}
      {SMRow("DGR 5Y", q.g5 != null ? fp(q.g5) : "—", pnlColor(q.g5))}
      {SMRow("DGR 10Y", q.g10 != null ? fp(q.g10) : "—", pnlColor(q.g10))}
      {SMRow(
        "Payout Ratio",
        q.py != null ? fp(q.py) : "—",
        q.py == null ? undefined : q.py > 1 ? "var(--red)" : q.py > 0.92 ? "var(--gold)" : "var(--green)",
      )}
      {SMRow("FCF Payout", q.fcf != null ? fp(q.fcf) : "—")}
    </div>
  );
}
export function StockFundamentals({ q }: { q: Partial<QualityItem> }) {
  const dy = q.dy;
  return (
    <div>
      {SMRow("EPS Growth", q.eps != null ? fp(q.eps) : "—", pnlColor(q.eps))}
      {SMRow("Revenue Growth", q.revgr != null ? fp(q.revgr) : "—", pnlColor(q.revgr))}
      {SMRow("Margem Operacional", q.opmar != null ? fp(q.opmar) : "—")}
      {SMRow("Dívida/EBITDA", q.debt != null ? q.debt.toFixed(2) + "x" : "—")}
      {SMRow("ROIC", q.roic != null ? fp(q.roic) : "—")}
      {SMRow("Buyback Yield", q.buyback != null ? fp(q.buyback) : "—", pnlColor(q.buyback))}
      {SMRow("Shareholder Yield", dy != null || q.buyback != null ? fp((dy || 0) + (q.buyback || 0)) : "—")}
    </div>
  );
}
export function StockPage({
  ticker,
  pos,
  sold,
  income,
  qual,
  cfg,
  teses,
  setTeses,
  setCfg,
  onBack,
}: {
  setCfg?: SetState<Config>;
  ticker: string | null;
  pos: Position[];
  sold: Position[];
  income: IncomeMap | null | undefined;
  qual: QualityItem[];
  cfg: Config;
  teses?: Theses | null;
  setTeses?: SetState<Theses | null>;
  onBack: () => void;
}) {
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [ticker]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onBack();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onBack]);
  const backBtn = (
    <button className="btn-secondary stock-back" onClick={onBack}>
      ← Voltar
    </button>
  );
  if (!ticker) return null;
  const activeP = (pos || []).find((x) => x.t === ticker);
  const soldP = (sold || []).find((x) => x.t === ticker);
  const p = activeP || soldP;
  if (!p) {
    return (
      <div className="stock-page">
        {backBtn}
        <div className="card" style={{ padding: 24, marginTop: 12 }}>
          <div style={{ fontSize: 14, color: "var(--muted)" }}>{"Posição não encontrada: " + ticker}</div>
        </div>
      </div>
    );
  }
  const isSold = !activeP || p.n === 0;
  // Next earnings date from the Finnhub cache the Dashboard keeps (if_fh); no request here.
  const nextEarnings = (() => {
    const today = new Date().toISOString().slice(0, 10);
    const it = (readFhCache().earnings[p.t]?.items || []).find((e) => e.date >= today);
    return it ? { date: it.date, today } : null;
  })();
  const isEtf = p.cat === "ETF";
  const sym = currencySymbol(p.cat);
  const qm = buildQualMap(qual || []);
  const q: Partial<QualityItem> = getQual(qm, p.t) || {};
  const fifo = fifoEngine(p.transactions || []);
  const country = p.country || (cfg?.posCountry || {})[p.t] || "🌐";
  const whtInfo: Partial<WhtCountry> = (cfg?.whtByCountry || {})[country] || {};
  const whtRate = whtInfo.treaty ?? whtInfo.domestic ?? 0;
  const taxRate = cfg?.taxRate || 0.28;
  // ── Section 2: Position & Cost Basis ──
  const shares = p.transactions?.length ? fifo.n : p.n || 0;
  const avCost = getAv(p); // FIFO remaining-lot avg (active) or all-buys avg (fully closed)
  const curPrice = p.cv || 0;
  const curValue = shares * curPrice;
  const costBasis = shares * avCost;
  const totalPortVal = (pos || []).reduce((s, x) => s + (x.n || 0) * (x.cv || 0), 0);
  const weight = totalPortVal > 0 ? curValue / totalPortVal : 0;
  const entryDate = p.transactions?.[0]?.date || p.entry;
  const todayStr = new Date().toISOString().slice(0, 10);
  const holdingYears = calcHoldingYears(entryDate, isSold ? p.exit || todayStr : todayStr);
  // ── Section 3: P&L ──
  const unrealizedPL = (curPrice - avCost) * shares;
  const unrealizedPLp = avCost > 0 ? (curPrice - avCost) / avCost : 0;
  const realizedPL = fifo.sells.reduce((s, sl) => s + sl.realPL, 0);
  const cumDiv = isSold ? getSoldIncomeTotal(p) : getIncome(income, p.t);
  // Open positions: shares held + shares already sold + dividends, over the cost of every buy.
  const openTR = isSold ? null : positionTotalReturn(p, income);
  const totalReturn = isSold || !openTR ? realizedPL + cumDiv : openTR.total;
  // for sold, p.n now 0, use original avg cost × original qty via transactions
  const soldQty = p.transactions?.filter((t) => t.type === "buy").reduce((s, t) => s + t.n, 0) || p.n || 0;
  const soldCostBasis = soldQty * avCost;
  const totalReturnPct = isSold || !openTR ? (soldCostBasis > 0 ? totalReturn / soldCostBasis : 0) : openTR.pct;
  // ── Section 4: Income & Dividends ──
  const dy = q.dy ?? null;
  const curYear = new Date().getFullYear();
  const annualIncomeEst = dy != null && dy > 0 ? dy * shares * curPrice : getIncomeYear(income, p.t, curYear - 1) || 0;
  const yoc = avCost > 0 && dy != null && dy > 0 ? (dy * curPrice) / avCost : 0;
  const whtEst = annualIncomeEst * whtRate;
  const netAfterWht = annualIncomeEst * (1 - whtRate);
  const costRecoveryPct =
    (isSold ? soldCostBasis : costBasis) > 0 ? cumDiv / (isSold ? soldCostBasis : costBasis) : 0;
  const remainingToRecover = Math.max(0, (isSold ? soldCostBasis : costBasis) - cumDiv);
  const yearsToRecovery = annualIncomeEst > 0 ? remainingToRecover / annualIncomeEst : null;
  const incByYear = incomeByYear(income, p.t) || p.divByYear || {};
  const incYears = Object.keys(incByYear)
    .map(Number)
    .sort((a, b) => a - b);
  const dividendByBuy = estimateDividendsByBuy(
    p.transactions || [],
    incByYear,
    isSold ? p.exit || todayStr : todayStr,
  );
  const holdingYearsByBuy = estimateBuyLotHoldingYears(p.transactions || [], todayStr);
  // ── Section 7: Tax ──
  const cgRate = cgRateForHoldingBase(holdingYears || 0, taxRate);
  const estCgTax = Math.max(0, isSold ? realizedPL : 0) * cgRate;
  const estDivTaxPT = cumDiv * (1 - whtRate) * taxRate;
  const tierLabel =
    holdingYears == null
      ? "—"
      : holdingYears < 2
        ? "< 2 anos (28%)"
        : holdingYears < 5
          ? "2–5 anos (25.2%)"
          : holdingYears < 8
            ? "5–8 anos (22.4%)"
            : "> 8 anos (19.6%)";
  // Open position: shares still held per holding-period tier (FIFO lots), each with its own
  // capital-gains rate. A single tier from the first purchase would be misleading when lots
  // were bought at different times.
  const sharesByTier = (() => {
    if (isSold) return [];
    const today = new Date(todayStr + "T00:00:00");
    const out: Record<string, { label: string; n: number; rate: number }> = {};
    (fifoEngine(p.transactions || []).lots || [])
      .filter((l) => l.remaining > 1e-9 && l.date)
      .forEach((l) => {
        const yrs = (today.getTime() - new Date(l.date + "T00:00:00").getTime()) / (365.25 * 86400000);
        const k = holdingTierLabel(yrs);
        out[k] = out[k] || { label: k, n: 0, rate: cgRateForHoldingBase(yrs, taxRate) };
        out[k].n += l.remaining;
      });
    return ["< 2 anos", "2–5 anos", "5–8 anos", "> 8 anos"].filter((k) => out[k]).map((k) => out[k]);
  })();
  // ── Section 8: Signals ──
  const sortedTx = (p.transactions || [])
    .map((tx, index) => ({ tx, index }))
    .sort((a, b) => b.tx.date.localeCompare(a.tx.date) || a.index - b.index);
  const sellsByDate: Record<string, FifoSale> = {};
  fifo.sells.forEach((s) => {
    sellsByDate[s.date] = s;
  });
  return (
    <div className="stock-page">
      {backBtn}
      <div className="card" style={{ padding: 0, marginTop: 12 }}>
        <div
          style={{
            borderBottom: "1px solid var(--border)",
            padding: "16px 20px",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            flexWrap: "wrap",
            gap: 16,
          }}
        >
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 20 }}>{country}</span>
              <span style={{ fontSize: 18, fontWeight: 700 }}>{p.t}</span>
              {isSold && (
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: "2px 8px",
                    borderRadius: 10,
                    background: "var(--s2)",
                    color: "var(--muted)",
                    textTransform: "uppercase",
                    letterSpacing: ".06em",
                  }}
                >
                  Fechada
                </span>
              )}
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
              {(p.name && p.name !== p.t ? p.name + " · " : "") + (p.sec || q.sec || "—") + " · " + p.cat}
            </div>
            {nextEarnings && (
              <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>
                {"Resultados · "}
                <span style={{ color: "var(--text)", fontWeight: 600 }}>
                  {Number(nextEarnings.date.slice(8)) + " " + MONTH_ABBR_PT[Number(nextEarnings.date.slice(5, 7)) - 1]}
                </span>
                {" · " + whenLabel(nextEarnings.date, nextEarnings.today)}
              </div>
            )}
          </div>
          <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
            {!isEtf && q.sc != null && (
              <div style={{ textAlign: "center" }}>
                {MicroLabel("Quality Score")}
                <div
                  style={{
                    fontSize: 32,
                    fontWeight: 800,
                    lineHeight: 1,
                    color: scoreTier(q.sc).fg,
                  }}
                >
                  {q.sc}
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5" style={{ padding: 20 }}>
          <div>
            {((cols) => (isSold ? pruneEmptySections(cols) : cols))([
              isEtf && SMRow("TER", pct2((cfg?.etfTer || {})[p.t])),
              isBond(p) && SMRow("Vencimento", p.maturity || "—"),
              isBond(p) && SMRow("Yield na compra", p.ytm != null ? pct2(p.ytm) : "—"),
              isBond(p) && SMRow("Cupão", p.coupon ? pct2(p.coupon) + " · " + (p.couponFreq || 1) + "×/ano" : "Sem cupão (desconto)"),
              isBond(p) && !isSold && (() => {
                const next = bondFlows(p, todayStr, p.maturity || todayStr).find((f) => f.interest > 0);
                return SMRow("Próximos juros", next ? next.date + " · " + sym + fn(next.interest) : "—");
              })(),
              isBond(p) && !isSold && SMRow("Juros até ao vencimento", sym + fn(interestToMaturity(p, todayStr))),
              isBond(p) && SMRow("Juros recebidos", sym + fn(interestReceivedTotal(p))),
              p.f === "🔴" && SMRow("Flag", "🔴 marcado para revisão"),
              p.note && SMRow("Nota", p.note),
              SectionHead("Posição & Custo"),
              !isSold && SMRow(isBond(p) ? "Lotes (100 nominal)" : "Acções", fn(shares, 2)),
              !isSold && SMRow("Preço médio (FIFO)", sym + fn(avCost)),
              !isSold && SMRow("Preço actual", sym + fn(curPrice)),
              !isSold && SMRow("Valor actual", sym + fn(curValue)),
              !isSold && SMRow("Custo total", sym + fn(costBasis)),
              !isSold && SMRow("Peso na carteira", fp(weight)),
              SMRow("Data de entrada", entryDate || "—"),
              SMRow("Período de detenção", holdingYears != null ? holdingYears.toFixed(2) + " anos" : "—"),
              SectionHead("P&L"),
              !isSold && SMRow("P&L não-realizado", sym + fn(unrealizedPL), pnlColor(unrealizedPL)),
              !isSold && SMRow("P&L não-realizado %", fp(unrealizedPLp), pnlColor(unrealizedPLp)),
              isSold && SMRow("P&L realizado (FIFO)", sym + fn(realizedPL), pnlColor(realizedPL)),
              SMRow("Retorno total", sym + fn(totalReturn), pnlColor(totalReturn)),
              SMRow("Retorno total %", fp(totalReturnPct), pnlColor(totalReturnPct)),
            ])}
          </div>
          <div>
            {((cols) => (isSold ? pruneEmptySections(cols) : cols))([
              SectionHead("Fiscalidade (IRS)"),
              SMRow("WHT tratado (" + country + ")", fp(whtRate)),
              isSold && SMRow("Tempo de detenção", tierLabel),
              isSold && SMRow("Taxa Mais-Valias PT", fp(cgRate)),
              ...sharesByTier.map((t) =>
                SMRow("Acções " + t.label + " · mais-valias " + fp(t.rate), fn(t.n, 2)),
              ),
              isSold && SMRow("P&L realizado total", sym + fn(realizedPL), pnlColor(realizedPL)),
              isSold &&
                SMRow(
                  "Imposto Mais-Valias (est.)",
                  estCgTax > 0 ? "-" + sym + fn(estCgTax) : "—",
                  estCgTax > 0 ? "var(--red)" : undefined,
                ),
              SMRow(
                "WHT retido (acumulado)",
                whtRate > 0 ? "-" + sym + fn(cumDiv * whtRate) : "—",
                cumDiv * whtRate > 0 ? "var(--red)" : undefined,
              ),
              SMRow(
                "Imposto Dividendos PT (est.)",
                estDivTaxPT > 0 ? "-" + sym + fn(estDivTaxPT) : "—",
                estDivTaxPT > 0 ? "var(--red)" : undefined,
              ),
              SectionHead("Rendimento & Dividendos"),
              SMRow("Est. rendimento anual", annualIncomeEst > 0 ? sym + fn(annualIncomeEst) : "—"),
              SMRow("Dividend Yield", dy != null ? fp(dy) : "—"),
              SMRow("Yield on Cost", yoc > 0 ? fp(yoc) : "—"),
              SMRow(
                "WHT estimado",
                whtEst > 0 ? "-" + sym + fn(whtEst) : "—",
                whtEst > 0 ? "var(--red)" : undefined,
              ),
              SMRow("Líquido após WHT", netAfterWht > 0 ? sym + fn(netAfterWht) : "—"),
              SMRow("Total recebido (acumulado)", sym + fn(cumDiv), "var(--green)"),
              SMRow("% custo recuperado", fp(costRecoveryPct)),
              SMRow(
                "Anos até recuperação total",
                yearsToRecovery == null
                  ? "—"
                  : yearsToRecovery <= 0
                    ? "Recuperado"
                    : yearsToRecovery.toFixed(1) + " anos",
              ),
              incYears.length > 0 && (
                <div style={{ marginTop: 8, display: "flex", gap: 6, flexWrap: "wrap" }}>
                  {incYears.map((y) => (
                    <div
                      key={y}
                      style={{ background: "var(--s2)", borderRadius: 6, padding: "4px 8px", fontSize: 12 }}
                    >
                      <div style={{ color: "var(--muted)" }}>{y}</div>
                      <div
                        style={{
                          fontFamily: "var(--mono)",
                          fontWeight: 600,
                          color: y === curYear ? "var(--gold)" : "var(--text)",
                        }}
                      >
                        {sym + fn(incByYear[y], 2)}
                      </div>
                    </div>
                  ))}
                </div>
              ),
              isSold && SectionHead("Posição Fechada"),
              isSold && SMRow("Data de saída", p.exit || "—"),
              isSold && SMRow("Preço de venda", p.sv != null ? sym + fn(p.sv) : "—"),
              isSold &&
                SMRow("Duração total", holdingYears != null ? holdingYears.toFixed(2) + " anos" : "—"),
              isSold && SMRow("Custo original", soldCostBasis > 0 ? sym + fn(soldCostBasis) : "—"),
            ])}
          </div>
        </div>
        <div style={{ padding: "0 20px 20px" }}>
          {SectionHead("Histórico de Transacções")}
          {sortedTx.length === 0 ? (
            <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>
              Sem transacções registadas.
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
                <thead>
                  <tr>
                    <th className="text-left">Data</th>
                    <th>Tipo</th>
                    <th className="text-right">Qtd</th>
                    <th className="text-right">Preço</th>
                    <th className="text-right">Valor</th>
                    <th className="text-right">Fee</th>
                    <th className="text-right">Tempo de detenção</th>
                    <th className="text-right">Divs (est.)</th>
                    <th className="text-right">{"P&L Realizado"}</th>
                  </tr>
                </thead>

                  {(() => {
                    // FIFO gives one realized P&L per sell date: show it on that day's first sell only.
                    const plShown = new Set<string>();
                    const row = ({ tx, index }: { tx: (typeof sortedTx)[number]["tx"]; index: number }) => {
                    const sl = tx.type === "sell" && !plShown.has(tx.date) ? sellsByDate[tx.date] : null;
                    if (sl) plShown.add(tx.date);
                    return (
                      <tr key={index} style={{ borderBottom: "1px solid var(--s2)" }}>
                        <td style={{ padding: "6px 8px", fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>{tx.date}</td>
                        <td style={{ textAlign: "center" }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: "2px 6px",
                              borderRadius: 8,
                              background:
                                tx.type === "buy" ? "rgba(52,211,153,.15)" : "rgba(248,113,113,.15)",
                              color: tx.type === "buy" ? "var(--green)" : "var(--red)",
                            }}
                          >
                            {tx.type === "buy" ? "COMPRA" : "VENDA"}
                          </span>
                        </td>
                        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>{fn(tx.n, 2)}</td>
                        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
                          {sym + fn(tx.price)}
                        </td>
                        <td style={{ textAlign: "right", fontFamily: "var(--mono)" }}>
                          {sym + fn(tx.n * tx.price)}
                        </td>
                        <td style={{ textAlign: "right", fontFamily: "var(--mono)", color: "var(--muted)" }}>
                          {tx.fee ? sym + fn(tx.fee) : "—"}
                        </td>
                        <td style={{ textAlign: "right", fontFamily: "var(--mono)", whiteSpace: "nowrap" }}>
                          {tx.type === "buy" && holdingYearsByBuy[index] != null
                            ? fn(holdingYearsByBuy[index], 2) +
                              " anos " +
                              holdingTierLabel(holdingYearsByBuy[index])
                            : "—"}
                        </td>
                        <td style={{ textAlign: "right", fontFamily: "var(--mono)", color: "var(--gold)" }}>
                          {tx.type === "buy" && dividendByBuy[index] != null
                            ? sym + fn(dividendByBuy[index])
                            : "—"}
                        </td>
                        <td
                          style={{
                            textAlign: "right",
                            fontFamily: "var(--mono)",
                            fontWeight: 600,
                            color: pnlColor(sl?.realPL),
                          }}
                        >
                          {sl ? (sl.realPL < 0 ? "−" : "+") + sym + fn(Math.abs(sl.realPL)) : "—"}
                        </td>
                      </tr>
                    );
                    };
                    const years = [...new Set(sortedTx.map((x) => x.tx.date.slice(0, 4)))];
                    return (
                      <TxYearGroups
                        cols={9}
                        groups={years.map((y) => {
                          const list = sortedTx.filter((x) => x.tx.date.slice(0, 4) === y);
                          const buys = list.filter((x) => x.tx.type === "buy").reduce((t, x) => t + x.tx.n * x.tx.price, 0);
                          const sells = list.filter((x) => x.tx.type === "sell").reduce((t, x) => t + x.tx.n * x.tx.price, 0);
                          const pl = [...new Set(list.filter((x) => x.tx.type === "sell").map((x) => x.tx.date))]
                            .reduce((t, d) => t + (sellsByDate[d]?.realPL || 0), 0);
                          const hasSell = sells > 0;
                          return {
                            year: y,
                            summary: [
                              list.length + (list.length === 1 ? " transacção" : " transacções"),
                              buys > 0 ? "compras " + sym + fn(buys) : null,
                              hasSell ? "vendas " + sym + fn(sells) : null,
                            ].filter(Boolean).join(" · "),
                            pl: hasSell ? pl : null,
                            plText: hasSell ? (pl < 0 ? "−" : "+") + sym + fn(Math.abs(pl)) : "",
                            rows: list.map(row),
                          };
                        })}
                      />
                    );
                  })()}

              </table>
            </div>
          )}
        </div>
      </div>
      {isStock(p) && <FinancialsGrid thesis={effectiveThesis((teses || {})[p.t], cfg?.fetchedFundamentals?.[p.t])} />}
      {isStock(p) && <SafetyChecks p={p} q={q} thesis={effectiveThesis((teses || {})[p.t], cfg?.fetchedFundamentals?.[p.t])} />}
      {isStock(p) && q.t && <ScoreBreakdown q={q as QualityItem} />}
      {isStock(p) && <Fundamentals p={p} thesis={(teses || {})[p.t]} ticker={p.t} setTeses={setTeses} cfg={cfg} setCfg={setCfg} autoFetch />}
    </div>
  );
}
export function pct2(v: number | null | undefined): string {
  return v != null ? (v * 100).toFixed(2).replace(".", ",") + "%" : "—";
}
