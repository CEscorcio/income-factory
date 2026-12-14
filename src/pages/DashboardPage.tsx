import type { CSSProperties } from 'react';
import type { AppData, Cat, Config, Position, Transaction } from '../types';
import type { QualMap } from '../lib/portfolio';

// One row of the upcoming-events feed: a dividend (ex/pay) or an earnings date.
export interface FeedEvent {
  date: string;
  t: string;
  kind: 'ex' | 'pay' | 'earn';
  amount?: number | null;
  cur?: string;
  estimated?: boolean;
  monthOnly?: boolean;
  hour?: string;
  eps?: number | null;
  q?: number | null;
  y?: number | null;
}
type Feed = ReturnType<typeof useFinnhubFeed>;
import { useState, useEffect, useMemo } from 'react';
import { DividendDatesButton } from '../components/DividendDatesButton';
import { StaleDot } from '../components/StaleDot';
import { nextDividendOf } from '../components/dividendCards';
import { InfoTooltip, Kpi, MicroLabel, Shdr, Slider, TickerLink } from '../components/ui';
import { CUR_YEAR, monthlyExpensesTotal } from '../lib/constants';
import { MONTH_ABBR_PT, addDays, isoDay, whenLabel } from '../lib/dates';
import { paymentMonthsFor } from '../lib/dividendEvents';
import { cx, fn, fp, getAv, getSoldDivTotal, positionTotalReturn } from '../lib/fifo';
import { FEED_HORIZON_DAYS, useFinnhubFeed } from '../lib/finnhub';
import { buildQualMap, getIncome, getIncomeYear, getQual, hasDividend, normTicker } from '../lib/portfolio';
import { positionCurrency } from '../lib/prices';
import { investmentsOf, investmentsSummary, wealthInvestments } from '../lib/wealth';
import { analysisUpside } from './AnalysisPage';

// Dividend events in the next `days`: the dates declared in cfg.dividendEvents (Alpha
// Vantage); otherwise the next payment estimated from the usual gap between the last
// payments; otherwise the next payment month from divMonths. Amounts are for the shares held.
export function upcomingDividendEvents(
  pos: Position[] | null | undefined,
  cfg: Config | null | undefined,
  qualMap: QualMap,
  today: string,
  days: number,
): FeedEvent[] {
  const end = isoDay(addDays(new Date(today), days));
  const out: FeedEvent[] = [];
  (pos || [])
    .filter((p) => p.t && p.n > 0)
    .forEach((p) => {
      const cur = p.cat === "USD" ? "$" : "€";
      const ev = cfg?.dividendEvents?.[p.t]?.events || [];
      const declared = ev.filter((e) => e.ex >= today || (e.pay && e.pay >= today));
      if (declared.length) {
        declared.forEach((e) => {
          if (e.ex >= today && e.ex <= end)
            out.push({ date: e.ex, t: p.t, kind: "ex", amount: e.amount * p.n, cur });
          if (e.pay && e.pay >= today && e.pay <= end)
            out.push({ date: e.pay, t: p.t, kind: "pay", amount: e.amount * p.n, cur });
        });
        return;
      }
      if (ev.length >= 2) {
        // Estimated from the usual gap between payments; the ex-date from the usual pay − ex gap.
        const nx = nextDividendOf(p, ev, today);
        if (nx && !nx.monthOnly) {
          const amount = nx.amount != null ? nx.amount * p.n : null;
          if (nx.ex && nx.ex >= today && nx.ex <= end)
            out.push({ date: nx.ex, t: p.t, kind: "ex", amount, cur, estimated: true });
          if (nx.pay <= end) out.push({ date: nx.pay, t: p.t, kind: "pay", amount, cur, estimated: true });
        }
        return;
      }
      const months = paymentMonthsFor(p, ev, today);
      if (!months.length) return;
      const dy = getQual(qualMap, p.t)?.dy || 0;
      const per = dy > 0 && p.cv > 0 ? (dy * p.n * p.cv) / months.length : null;
      const t0 = new Date(today);
      for (let k = 0; k * 30 <= days; k++) {
        const y = t0.getUTCFullYear() + Math.floor((t0.getUTCMonth() + k) / 12),
          mo = ((t0.getUTCMonth() + k) % 12) + 1;
        if (!months.includes(mo)) continue;
        let iso = y + "-" + String(mo).padStart(2, "0") + "-15";
        if (iso < today) iso = today;
        if (iso <= end)
          out.push({ date: iso, t: p.t, kind: "pay", amount: per, cur, estimated: true, monthOnly: true });
        break;
      }
    });
  return out;
}
export const FEED_KINDS: Record<FeedEvent['kind'], { label: string; color: string }> = {
  ex: { label: "Ex-dividendo", color: "var(--blue)" },
  pay: { label: "Pagamento", color: "var(--green)" },
  earn: { label: "Resultados", color: "var(--proj)" },
};
export const EARN_HOUR: Record<string, string> = { bmo: "antes da abertura", amc: "após o fecho", dmh: "durante a sessão" };
export function FeedStatus({ feed, label }: { feed: Feed; label: string }) {
  const { status, hasKey, refresh } = feed;
  if (!hasKey)
    return (
      <div className="feed-note">
        {"Para ver " + label + ", adicione a chave gratuita do Finnhub em Config → Cotações online."}
      </div>
    );
  return (
    <div className="feed-note feed-status">
      <span style={status?.error ? { color: "var(--red)" } : undefined}>
        {status?.busy
          ? "A actualizar… " + status.done + "/" + status.total
          : status?.error
            ? status.error
            : ""}
      </span>
      {!status?.busy && (
        <button className="feed-btn" title="Datas de resultados (Finnhub)" onClick={() => refresh(true)}>
          Actualizar resultados
        </button>
      )}
    </div>
  );
}
export function UpcomingEventsCard({
  pos,
  cfg,
  setCfg,
  qual,
  feed,
}: Pick<AppData, 'pos' | 'cfg' | 'setCfg' | 'qual'> & { feed: Feed }) {
  const [filter, setFilter] = useState("all");
  const today = isoDay(new Date());
  const events = useMemo(() => {
    const qm = buildQualMap(qual || []);
    const end = isoDay(addDays(new Date(today), FEED_HORIZON_DAYS));
    const div = upcomingDividendEvents(pos, cfg, qm, today, FEED_HORIZON_DAYS);
    const earn: FeedEvent[] = [];
    feed.tickers.forEach((x) =>
      (feed.cache.earnings[x.t]?.items || []).forEach((e) => {
        if (e.date >= today && e.date <= end)
          earn.push({ date: e.date, t: x.t, kind: "earn", hour: e.hour, eps: e.eps, q: e.q, y: e.y });
      }),
    );
    const order = { earn: 0, ex: 1, pay: 2 };
    return [...div, ...earn].sort(
      (a, b) => a.date.localeCompare(b.date) || order[a.kind] - order[b.kind] || a.t.localeCompare(b.t),
    );
  }, [pos, cfg, qual, feed.cache, feed.tickers, today]);
  const rows = events.filter(
    (e) => filter === "all" || (filter === "earn" ? e.kind === "earn" : e.kind !== "earn"),
  );
  return (
    <div className="card feed-card">
      <Shdr title="Próximos eventos" hint={"próximos " + FEED_HORIZON_DAYS + " dias"} />
      <div className="feed-chips">
        {[
          ["all", "Todos"],
          ["div", "Dividendos"],
          ["earn", "Resultados"],
        ].map(([k, l]) => (
          <button key={k} className={"feed-chip" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>
            {l}
          </button>
        ))}
      </div>
      <div className="feed-fill">
        {rows.length === 0 ? (
          <div className="feed-empty">
            {filter === "earn" && !feed.hasKey
              ? "Sem chave do Finnhub."
              : "Sem eventos nos próximos " + FEED_HORIZON_DAYS + " dias."}
          </div>
        ) : (
          <div className="feed-list">
            {rows.map((e, i) => {
              const k = FEED_KINDS[e.kind];
              const d = new Date(e.date + "T00:00:00Z");
              const detail =
                e.kind === "earn"
                  ? [
                      e.q && e.y ? "T" + e.q + " " + e.y : null,
                      (e.hour && EARN_HOUR[e.hour]) || null,
                      e.eps != null ? "EPS est. " + fn(e.eps) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")
                  : e.amount != null
                    ? "≈ " + e.cur + fn(e.amount)
                    : "";
              return (
                <div key={e.t + e.kind + e.date + i} className="feed-ev">
                  <div className="feed-date">
                    <div className="feed-day">{e.monthOnly ? "—" : d.getUTCDate()}</div>
                    <div className="feed-mon">{MONTH_ABBR_PT[d.getUTCMonth()]}</div>
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                      <TickerLink t={e.t} style={{ fontWeight: 700 }} />
                      <span className="feed-badge" style={{ color: k.color, borderColor: k.color }}>
                        {k.label}
                      </span>
                      {e.estimated && (
                        <span
                          className="feed-est"
                          title={
                            e.monthOnly
                              ? "Mês habitual de pagamento; sem data conhecida"
                              : "Estimado a partir do intervalo entre os últimos pagamentos"
                          }
                        >
                          estimado
                        </span>
                      )}
                    </div>
                    {detail && <div className="feed-detail">{detail}</div>}
                  </div>
                  <div className="feed-when">
                    {e.monthOnly
                      ? e.date.slice(0, 7) === today.slice(0, 7)
                        ? "este mês"
                        : "em " + MONTH_ABBR_PT[d.getUTCMonth()]
                      : whenLabel(e.date, today)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="feed-foot">
        {setCfg && <DividendDatesButton pos={pos} cfg={cfg} setCfg={setCfg} />}
        <FeedStatus feed={feed} label="as datas de resultados" />
      </div>
    </div>
  );
}
// Dashboard watchlist: every active position with current price, average price and the
// difference between them, in the position's currency. Sorted worst to best (Δ vs average).
export function PriceWatchlist({
  pos,
  cfg,
  analysis,
}: Pick<AppData, 'pos' | 'cfg' | 'analysis'>) {
  const fx = cfg?.fxEurUsd || 1.08;
  const rows = (pos || [])
    .filter((p) => p.n > 0 && p.t)
    .map((p) => {
      const av = getAv(p);
      return {
        p,
        av,
        cv: p.cv,
        diff: av > 0 && p.cv > 0 ? p.cv / av - 1 : null,
        valEur: (p.n * (p.cv || 0)) / (p.cat === "USD" ? fx : 1),
      };
    })
    .sort((a, b) => (a.diff ?? Infinity) - (b.diff ?? Infinity));
  if (!rows.length) return null;
  // Last price update: when prices were last applied (Config), else the newest price date.
  const lastIso = cfg?.quotesImportedAt || null;
  const newest =
    (pos || [])
      .filter((p) => p.n > 0 && p.cvAsOf)
      .map((p) => p.cvAsOf)
      .sort()
      .pop() || null;
  const pad = (n: number) => String(n).padStart(2, "0");
  const updated =
    lastIso && !isNaN(new Date(lastIso).getTime())
      ? ((d) =>
          `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`)(
          new Date(lastIso),
        )
      : newest
        ? newest.split("-").reverse().join("/")
        : null;
  const num: CSSProperties = { fontFamily: "var(--mono)", textAlign: "right", whiteSpace: "nowrap" };
  return (
    <div className="card">
      <Shdr title="Cotações da carteira" hint={rows.length + " posições"} />
      <div style={{ fontSize: 12, color: "var(--muted)", margin: "-6px 0 12px" }}>
        {updated ? "Última actualização dos preços: " + updated : "Preços ainda não actualizados online"}
      </div>
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "minmax(88px,1fr) auto auto auto auto",
          columnGap: 12,
          rowGap: 0,
          fontSize: 13,
        }}
      >
        {["Ticker", "Preço", "P.Médio", "Δ", "Previsão"].map((x, i) => (
          <div
            key={x}
            style={{
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: ".06em",
              textTransform: "uppercase",
              color: "var(--muted)",
              padding: "0 0 8px",
              borderBottom: "1px solid var(--border)",
              textAlign: i ? "right" : "left",
            }}
          >
            {x}
          </div>
        ))}
        {rows.flatMap(({ p, av, cv, diff }) => {
          const s = p.cat === "USD" ? "$" : "€";
          const col = diff == null ? "var(--muted)" : diff >= 0 ? "var(--green)" : "var(--red)";
          const cell = { padding: "7px 0", borderBottom: "1px solid var(--s2)" };
          // Forecast saved on the Análise page, in the position's currency.
          const fc = (analysis || {})[p.t];
          const fcOk = fc && fc.forecast > 0 && (!fc.currency || fc.currency === positionCurrency(p));
          const up = fcOk ? analysisUpside(fc.forecast, cv) : null;
          return [
            <div
              key={p.t + "t"}
              style={{ ...cell, display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}
            >
              <TickerLink t={p.t} style={{ fontWeight: 700 }} />
              <StaleDot p={p} />
            </div>,
            <div key={p.t + "c"} style={{ ...cell, ...num, fontWeight: 700, color: "var(--text)" }}>
              {cv > 0 ? s + fn(cv) : "—"}
            </div>,
            <div key={p.t + "a"} style={{ ...cell, ...num, color: "var(--muted)" }}>
              {av > 0 ? s + fn(av) : "—"}
            </div>,
            <div key={p.t + "d"} style={{ ...cell, ...num, color: col, fontWeight: 600 }}>
              {diff == null ? "—" : (diff >= 0 ? "+" : "") + (diff * 100).toFixed(2) + "%"}
            </div>,
            <div
              key={p.t + "f"}
              style={{
                ...cell,
                ...num,
                fontWeight: 600,
                color: up == null ? "var(--muted)" : up >= 0 ? "var(--green)" : "var(--red)",
              }}
              title={
                fcOk
                  ? "Análise de " +
                    fc.date.split("-").reverse().join("/") +
                    (fc.low != null && fc.high != null && fc.low > 0 && fc.high > 0
                      ? " · intervalo " + s + fn(fc.low) + " – " + s + fn(fc.high)
                      : "") +
                    (up == null
                      ? ""
                      : " · " + (up >= 0 ? "+" : "") + (up * 100).toFixed(1) + "% face ao preço actual")
                  : "Sem previsão: faz a análise na página Análise"
              }
            >
              {fcOk ? s + fn(fc.forecast) : "—"}
            </div>,
          ];
        })}
      </div>
    </div>
  );
}
export function Dash({
  pos,
  qual,
  income,
  sold,
  cfg,
  setCfg,
  wealth,
  analysis,
}: Pick<AppData, 'pos' | 'qual' | 'income' | 'sold' | 'cfg' | 'setCfg' | 'wealth' | 'analysis'>) {
  // The main portfolio is named after its owner (Config → portfolioOwner), like the other owners' investments.
  const portLabel = "Investimentos " + ((cfg?.portfolioOwner || "").trim() || "Eu");
  /* ── Valuation snapshot history ──────────────────────────────────────────
       Blocker documented in the Performance Metrics tooltip: a true chain-linked
       TWR and historical-rate FX conversion both need a time series of portfolio
       valuations / FX rates that this app has never recorded — only today's
       price (cv) and today's FX rate (cfg.fxEurUsd) exist. That data can't be
       reconstructed after the fact. Starting now: once per day, record
       {date, totalValueEUR, fxEurUsd} to localStorage under 'if_vh'. After a
       few months this becomes real sub-period data a proper TWR calc can use,
       and a real per-date FX rate log, instead of today's single-point
       approximations. This has no effect on any currently displayed number. */
  useEffect(() => {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const hist = JSON.parse(localStorage.getItem("if_vh") || "[]");
      if (hist.length && hist[hist.length - 1].date === today) return; // already recorded today
      const fx = cfg?.fxEurUsd || 1.08;
      const totalValueEUR = (pos || []).reduce(
        (s, p) => s + ((p.n || 0) * (p.cv || 0)) / (p.cat === "USD" ? fx : 1),
        0,
      );
      hist.push({ date: today, totalValueEUR: +totalValueEUR.toFixed(2), fxEurUsd: fx });
      localStorage.setItem("if_vh", JSON.stringify(hist.slice(-3650))); // cap ~10y of daily snapshots
    } catch (e) {
      /* localStorage unavailable — snapshot skipped, no functional impact */
    }
  }, [pos, cfg]);
  const feed = useFinnhubFeed(pos, cfg);
  // PADI projection: simulated with sliders, starting from the Config values (not saved).
  const cfgPadi = {
    dgr: (cfg?.divGrowth || 0.03) * 100,
    cap: cfg?.monthlyCapital || 1200,
    yld: (cfg?.targetYield || 0.045) * 100,
  };
  const [padiDgr, setPadiDgr] = useState(cfgPadi.dgr);
  const [padiCap, setPadiCap] = useState(cfgPadi.cap);
  const [padiYld, setPadiYld] = useState(cfgPadi.yld);
  useEffect(() => {
    setPadiDgr(cfgPadi.dgr);
    setPadiCap(cfgPadi.cap);
    setPadiYld(cfgPadi.yld);
  }, [cfgPadi.dgr, cfgPadi.cap, cfgPadi.yld]);
  const padiChanged = padiDgr !== cfgPadi.dgr || padiCap !== cfgPadi.cap || padiYld !== cfgPadi.yld;
  const m = useMemo(() => {
    const qm = buildQualMap(qual || []);
    const calcs = pos.map((p) => ({ p, c: cx(p, getQual(qm, p.t)?.dy) }));
    // Single pass over all positions for all aggregates
    const agg = calcs.reduce(
      (a, { p, c }) => {
        a.tv += c.val;
        a.tc += c.cost;
        const dy = getQual(qm, p.t)?.dy || 0;
        const fwd = dy > 0 ? dy * p.n * p.cv : 0;
        if (p.cat === "USD") {
          a.iu += fwd;
          a.valUSD += c.val;
          a.costUSD += c.cost;
          a.plUSD += c.pl;
        } else if (p.cat === "ETF") {
          a.ietf += fwd;
          a.costETF += c.cost;
          if (p.sec === "ETF - Equity") {
            a.valEtfEq += c.val;
            a.plEtfEq += c.pl;
          } else {
            a.valEtfBo += c.val;
            a.plEtfBo += c.pl;
          }
        } else {
          a.ie += fwd;
          a.valEUR += c.val;
          a.costEUR += c.cost;
          a.plEUR += c.pl;
        }
        const sk = String(p.sec); // a position without a sector counts under "undefined", as before
        a.sm[sk] = (a.sm[sk] || 0) + c.val;
        a.smPL[sk] = (a.smPL[sk] || 0) + c.pl;
        return a;
      },
      {
        tv: 0,
        tc: 0,
        iu: 0,
        ie: 0,
        ietf: 0,
        valUSD: 0,
        valEUR: 0,
        valEtfEq: 0,
        valEtfBo: 0,
        costUSD: 0,
        costEUR: 0,
        costETF: 0,
        plUSD: 0,
        plEUR: 0,
        plEtfEq: 0,
        plEtfBo: 0,
        sm: {} as Record<string, number>,
        smPL: {} as Record<string, number>,
      },
    );
    const {
      tv,
      tc,
      iu,
      ie,
      ietf,
      valUSD,
      valEUR,
      valEtfEq,
      valEtfBo,
      costUSD,
      costEUR,
      costETF,
      plUSD,
      plEUR,
      plEtfEq,
      plEtfBo,
      sm,
      smPL,
    } = agg;
    const pl = tv - tc,
      plp = tc > 0 ? pl / tc : 0;
    const sectors = Object.entries(sm).sort((a, b) => b[1] - a[1]);
    const top10 = calcs
      .map(({ p, c }) => ({
        ...p,
        ...c,
        histInc: getIncome(income, p.t),
        totalReturn: positionTotalReturn(p, income).total,
        trp: positionTotalReturn(p, income).pct,
      }))
      .sort((a, b) => b.val - a.val)
      .slice(0, 10);
    // Weighted yield uses cx() which already applies dy from qualMap
    // H1 FIX: compute avgYield from actual received/estimated income across ALL positions
    // Previously only positions with qualMap dy > 0 were included — understated yield
    // H2 FIX: the H1 fix overcorrected by putting ALL positions' value in the denominator,
    // including zero-income accumulating ETFs (VUAA, VWCE, FWRA, XEON, ...). Their large
    // value with zero income dragged the average yield down to ~half its real value.
    // Correct approach: only positions that actually generate income go in either the
    // numerator OR the denominator — non-paying holdings are excluded from both.
    // Everything in EUR: USD positions are converted before summing (mixing $ and € skewed the weights).
    const fxY = cfg?.fxEurUsd || 1.08;
    const eur = (p: Position, v: number) => (p.cat === "USD" ? v / fxY : v);
    const incomeGen = (pos || [])
      .filter((p) => p.n > 0 && p.cv > 0)
      .map((p) => {
        const dy = getQual(qm, p.t)?.dy || 0;
        // fallback: last year actual income
        const hist =
          getIncomeYear(income, p.t, CUR_YEAR - 1) || getIncomeYear(income, p.t, CUR_YEAR - 2) || 0;
        return { p, inc: eur(p, dy > 0 ? dy * p.n * p.cv : hist) };
      })
      .filter((x) => x.inc > 0);
    const totalPortVal = incomeGen.reduce((s, { p }) => s + eur(p, p.n * p.cv), 0);
    const totalAnnualIncAll = incomeGen.reduce((s, { inc }) => s + inc, 0);
    const avgYield = totalPortVal > 0 ? totalAnnualIncAll / totalPortVal : 0;
    const incomeGenCost = incomeGen.filter(({ p }) => getAv(p) > 0);
    const totalPortCost = incomeGenCost.reduce((s, { p }) => s + eur(p, p.n * getAv(p)), 0);
    const totalAnnualIncForYoc = incomeGenCost.reduce((s, { inc }) => s + inc, 0);
    const avgYoc = totalPortCost > 0 ? totalAnnualIncForYoc / totalPortCost : 0;
    const soldDivUSD = (sold || [])
      .filter((p) => p.cat === "USD")
      .reduce((s, p) => s + getSoldDivTotal(p), 0);
    const soldDivEUR = (sold || [])
      .filter((p) => p.cat !== "USD")
      .reduce((s, p) => s + getSoldDivTotal(p), 0);
    const totDivUSD = pos
      .filter((p) => hasDividend(p, qm, income) && p.cat === "USD")
      .reduce((s, p) => s + getIncome(income, p.t), 0);
    const totDivEUR = pos
      .filter((p) => hasDividend(p, qm, income) && p.cat !== "USD")
      .reduce((s, p) => s + getIncome(income, p.t), 0);
    return {
      tv,
      tc,
      pl,
      plp,
      iu,
      ie,
      ietf,
      sectors,
      top10,
      avgYoc,
      avgYield,
      valUSD,
      valEUR,
      valEtfEq,
      valEtfBo,
      costUSD,
      costEUR,
      costETF,
      plUSD,
      plEUR,
      plEtfEq,
      plEtfBo,
      sectorPL: smPL,
      grandDivUSD: totDivUSD + soldDivUSD,
      grandDivEUR: totDivEUR + soldDivEUR,
      totDivUSD,
      soldDivUSD,
      totDivEUR,
      soldDivEUR,
    };
  }, [pos, qual, income, sold, cfg]);
  /* ── Performance Metrics: trailing CAGR ─────────────────────────────────
       Fixes applied per audit (Critical #4, #8):
       - Dividends (income{} + sold[].divByYear) are included as positive
         cash flows in trailing CAGR calculations. income{} only
         stores annual totals per ticker (no exact payment dates), so each
         year's total is posted on June 30 of that year — a documented
         approximation. Fixing this properly requires recording exact
         dividend payment dates going forward.
       - Trailing CAGR uses cash-flow IRR with net cash flows before the
         selected cutoff as the synthetic opening balance. Historical portfolio
         valuations are not available, so this is an approximation.
       Not fixed (documented, not silently patched):
       - Historical USD→EUR conversion still uses today's static FX rate for
         all past transactions (High severity, needs a historical FX data
         source to fix properly).
    ── */
  const perfMetrics = useMemo(() => {
    const FX = cfg?.fxEurUsd || 1.08;
    const toEUR = (p: Pick<Position, 'cat'>, val: number) => (p.cat === "USD" ? val / FX : val);
    const today = new Date();
    // Buy/sell transactions across active + sold positions
    const allTx = [...(pos || []), ...(sold || [])].flatMap((p) =>
      (p.transactions || []).map((tx: Transaction) => ({
        date: new Date(tx.date as string),
        cf: toEUR(p, tx.type === "buy" ? -(tx.n * tx.price) : tx.n * tx.price),
        type: tx.type,
        cat: p.cat,
      })),
    );
    // Dividend cash flows (previously entirely missing — Critical #4)
    const catByNormTicker: Record<string, Cat> = {};
    [...(pos || []), ...(sold || [])].forEach((p) => {
      catByNormTicker[normTicker(p.t)] = p.cat;
    });
    const divTx: { date: Date; cf: number; type: string; cat: Cat }[] = [];
    Object.entries(income || {}).forEach(([t, years]) => {
      const cat = catByNormTicker[normTicker(t)] || "EUR";
      Object.entries(years || {}).forEach(([y, v]) => {
        if (v > 0)
          divTx.push({ date: new Date(parseInt(y), 5, 30), cf: toEUR({ cat }, v), type: "dividend", cat });
      });
    });
    (sold || []).forEach((p) => {
      Object.entries(p.divByYear || {}).forEach(([y, v]) => {
        if (v > 0)
          divTx.push({ date: new Date(parseInt(y), 5, 30), cf: toEUR(p, v), type: "dividend", cat: p.cat });
      });
    });
    const allCF = [...allTx, ...divTx].sort((a, b) => a.date.getTime() - b.date.getTime());
    if (!allCF.length) return null;
    const currentVal = (pos || []).reduce((s, p) => s + toEUR(p, (p.n || 0) * (p.cv || 0)), 0);
    const firstDate = allCF[0].date;
    const totalDays = (today.getTime() - firstDate.getTime()) / (1000 * 60 * 60 * 24);
    const totalYears = totalDays / 365.25;
    if (totalYears <= 0) return null;
    // ── XIRR (Newton-Raphson) for trailing periods ────────────────────────
    function xirr(cfs: { date: Date; amount: number }[]) {
      const t0 = cfs[0].date;
      const years = cfs.map((c) => (c.date.getTime() - t0.getTime()) / (365.25 * 24 * 60 * 60 * 1000));
      let r = 0.1;
      for (let i = 0; i < 200; i++) {
        let f = 0,
          df = 0;
        for (let j = 0; j < cfs.length; j++) {
          const v = cfs[j].amount,
            t = years[j];
          if (1 + r <= 0) continue; // guard against invalid base — replaces Math.abs which was corrupting sign
          const base = Math.pow(1 + r, t);
          f += v / base;
          df -= (t * v) / (base * (1 + r));
        }
        if (Math.abs(df) < 1e-14) break;
        const nr = r - f / df;
        if (Math.abs(nr - r) < 1e-9) {
          r = nr;
          break;
        }
        r = Math.max(nr, -0.9999);
      }
      return isFinite(r) ? r : null;
    }
    // Without historic portfolio valuations, approximate each trailing CAGR
    // using net cash flows before the cutoff as the synthetic opening balance.
    const trailingCagr = (years: number) => {
      const cutoff = new Date(today.getFullYear() - years, today.getMonth(), today.getDate());
      if (cutoff < firstDate) return null;
      const before = allCF.filter((t) => t.date < cutoff);
      const within = allCF.filter((t) => t.date >= cutoff);
      const cfs = [
        { date: cutoff, amount: before.reduce((s, t) => s + t.cf, 0) },
        ...within.map((t) => ({ date: t.date, amount: t.cf })),
        { date: today, amount: currentVal },
      ];
      try {
        const r = xirr(cfs);
        return r != null && r > -0.9999 && r < 50 ? r : null;
      } catch (e) {
        return null;
      }
    };
    const cagr1y = trailingCagr(1);
    const cagr3y = trailingCagr(3);
    const cagr5y = trailingCagr(5);
    return { cagr1y, cagr3y, cagr5y, firstDate, totalYears };
  }, [pos, sold, income, cfg]);
  /* ── Benchmark returns (S&P 500 / MSCI World) since portfolio inception ──
       Originally attempted a live browser fetch from Stooq — confirmed blocked
       by CORS in practice, so this was dropped in favour of a manually-
       researched, year-by-year breakdown cached in cfg.benchmarkCache. Storing
       the actual per-year returns (rather than one opaque pre-computed %)
       means the annualised figure shown here is derived and checkable, not a
       black box — chain the years exactly like a real total-return index
       would: (1+r2023)×(1+r2024)×...−1, then annualise over the same
       years-elapsed as the portfolio's own IRR/CAGR, so all 5 tiles are
       directly comparable. To refresh: ask Claude to re-research current
       returns and add/update a year entry in cfg.benchmarkCache — no live
       network call, no CORS risk. */
  const chainReturn = (byYear: Record<string, number> | null | undefined) => {
    const vals = Object.values(byYear || {});
    if (!vals.length) return null;
    return vals.reduce((acc, r) => acc * (1 + r), 1) - 1;
  };
  const bench = (() => {
    const years = perfMetrics?.totalYears ?? 0;
    const spxCum = chainReturn(cfg?.benchmarkCache?.sp500?.byYear);
    const worldCum = chainReturn(cfg?.benchmarkCache?.msciWorld?.byYear);
    return {
      spx: spxCum != null && years > 0 ? Math.pow(1 + spxCum, 1 / years) - 1 : null,
      world: worldCum != null && years > 0 ? Math.pow(1 + worldCum, 1 / years) - 1 : null,
      spxCum,
      worldCum,
      asOf: cfg?.benchmarkCache?.asOf ?? null,
    };
  })();
  return (
    <div>
      <div className="dash-main mb-4">
        <div className="dash-left">
          <div className="kpi-grid dash-kpis">
            <Kpi
              label={portLabel}
              value={"$" + fn(m.valUSD) + " · €" + fn(m.valEUR + m.valEtfEq + m.valEtfBo)}
              accent="bl"
              sub={"Investido: $" + fn(m.costUSD) + "  ·  €" + fn(m.costEUR + m.costETF)}
            />
            <Kpi
              label="Total P&L"
              value={(m.pl >= 0 ? "+€" : "-€") + fn(Math.abs(m.pl))}
              accent="bl"
              sub={(() => {
                const eurTotal = m.plEUR + m.plEtfEq + m.plEtfBo;
                return (
                  "P&L: " +
                  (m.plUSD >= 0 ? "+" : "-") +
                  "$" +
                  fn(Math.abs(m.plUSD)) +
                  " · " +
                  (eurTotal >= 0 ? "+" : "-") +
                  "€" +
                  fn(Math.abs(eurTotal))
                );
              })()}
            />
            <Kpi
              label="Average Yield"
              value={fp(m.avgYield)}
              accent="bl"
              sub={"Yield on Cost " + fp(m.avgYoc)}
            />
            <Kpi
              label="Dividendos Totais"
              value={"$" + fn(m.grandDivUSD) + " · €" + fn(m.grandDivEUR)}
              accent="bl"
              sub={(() => {
                const fx = cfg?.fxEurUsd || 1.08;
                const months = (perfMetrics?.totalYears || 0) * 12;
                const totalEUR = m.grandDivEUR + m.grandDivUSD / fx;
                const mly = months > 0 ? totalEUR / months : 0;
                return "Média: €" + fn(mly) + "/mês";
              })()}
            />
            {wealthInvestments(wealth).map((w) => {
              const lots = investmentsOf(wealth, w.key);
              const sum = investmentsSummary(lots, pos, cfg);
              const plp = sum.cost > 0 ? sum.pl / sum.cost : 0;
              return (
                <Kpi
                  key={w.key}
                  label={w.label}
                  value={"€" + fn(sum.value)}
                  accent="bl"
                  sub={
                    "P&L: " + (sum.pl >= 0 ? "+" : "-") + "€" + fn(Math.abs(sum.pl)) + " (" + fp(plp) + ")"
                  }
                />
              );
            })}
          </div>
          {
            /* ── Performance Metrics ── */
            (() => {
              const pm = perfMetrics;
              const fmt = (v: number | null | undefined) => (v == null ? "—" : (v >= 0 ? "+" : "") + (v * 100).toFixed(2) + "%");
              const col = (v: number | null | undefined) => (v == null ? "var(--muted)" : v >= 0 ? "var(--green)" : "var(--red)");
              return (
                <div className="card-sm">
                  <div className="flex items-center gap-2.5 mb-3.5">
                    <h3 className="font-bold text-[13px] tracking-[.06em] uppercase whitespace-nowrap text-slate-200">
                      Performance Metrics
                    </h3>
                    <InfoTooltip
                      text="Dividendos incluídos a partir de totais anuais (data aproximada: 30 Jun de cada ano) · Câmbio USD→EUR usa taxa actual para todo o histórico"
                      side="right"
                    />
                    <div className="flex-1 h-px bg-[var(--border)]" />
                    <span className="font-mono text-[10px] text-slate-500">
                      {"Desde " + (pm?.firstDate?.toISOString().slice(0, 10) || "—")}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    {[
                      {
                        key: "CAGR1Y",
                        label: "CAGR 1Y",
                        full: "CAGR Anualizado — 1 Ano",
                        val: pm?.cagr1y,
                        desc: "CAGR anualizado dos últimos 12 meses. Só é calculado quando existem cash flows desde há pelo menos 1 ano; sem dados suficientes aparece —. Como não há valorizações históricas do portfolio no início do período, o saldo inicial é aproximado pelo capital líquido investido antes do corte. Inclui dividendos e usa o câmbio actual para valores históricos em USD.",
                      },
                      {
                        key: "CAGR3Y",
                        label: "CAGR 3Y",
                        full: "CAGR Anualizado — 3 Anos",
                        val: pm?.cagr3y,
                        desc: 'Taxa anualizada dos últimos 3 anos. Como não há histórico de valorizações do portfolio a essa data, usa-se o capital líquido já investido antes do corte de 3 anos como "saldo inicial" sintético, e calcula-se o IRR a partir daí. Aproximação: ganhos/perdas não realizados acumulados antes desse corte ficam implícitos no valor actual em vez de correctamente distribuídos no tempo — dado o portfolio ter só ~3.5 anos, a diferença face a um valor exacto deverá ser pequena.',
                      },
                      {
                        key: "CAGR5Y",
                        label: "CAGR 5Y",
                        full: "CAGR Anualizado — 5 Anos",
                        val: pm?.cagr5y,
                        desc: "CAGR anualizado dos últimos 5 anos. Só é calculado quando existem cash flows desde há pelo menos 5 anos; sem dados suficientes aparece —. Como não há valorizações históricas do portfolio no início do período, o saldo inicial é aproximado pelo capital líquido investido antes do corte. Inclui dividendos e usa o câmbio actual para valores históricos em USD.",
                      },
                      {
                        key: "SPX",
                        label: "S&P 500",
                        full: "S&P 500 Total Return (anualizado)",
                        val: bench.spx,
                        desc:
                          "Retorno total anualizado do S&P 500 (preço + dividendos reinvestidos) desde " +
                          (pm?.firstDate?.toISOString().slice(0, 10) || "—") +
                          ", fonte slickcharts.com/sp500/returns. Calculado a partir do detalhe ano-a-ano em Config → Preferências (cumulativo: " +
                          (bench.spxCum != null
                            ? (bench.spxCum >= 0 ? "+" : "") + (bench.spxCum * 100).toFixed(2) + "%"
                            : "—") +
                          ") — não é ao vivo. Actualizado em " +
                          (bench.asOf || "—") +
                          ".",
                      },
                      {
                        key: "MSCI",
                        label: "MSCI World",
                        full: "MSCI World Net Total Return (anualizado)",
                        val: bench.world,
                        desc:
                          "Retorno total anualizado do MSCI World Net Total Return USD (inclui dividendos reinvestidos) desde " +
                          (pm?.firstDate?.toISOString().slice(0, 10) || "—") +
                          ", fonte MSCI factsheet oficial. Calculado a partir do detalhe ano-a-ano em Config → Preferências (cumulativo: " +
                          (bench.worldCum != null
                            ? (bench.worldCum >= 0 ? "+" : "") + (bench.worldCum * 100).toFixed(2) + "%"
                            : "—") +
                          ") — não é ao vivo. Actualizado em " +
                          (bench.asOf || "—") +
                          ".",
                      },
                    ].map((m) => (
                      <div
                        key={m.key}
                        style={{
                          background: "var(--s2)",
                          border: "1px solid var(--border)",
                          borderRadius: 10,
                          padding: "16px 14px",
                          textAlign: "center",
                        }}
                      >
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            gap: 5,
                            marginBottom: 6,
                          }}
                        >
                          <InfoTooltip text={m.desc} side="right" />
                          {MicroLabel(m.label, { tag: "span", spacing: ".08em" })}
                        </div>
                        <div
                          style={{
                            fontSize: 24,
                            fontWeight: 800,
                            color: col(m.val),
                            fontFamily: "var(--mono)",
                            letterSpacing: "-1px",
                          }}
                        >
                          {fmt(m.val)}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()
          }
          <div className="card-sm">
            {(() => {
              const FX_EUR_USD = cfg?.fxEurUsd || 1.08;
              // The "goal" for projected annual income IS covering monthly expenses —
              // no separate arbitrary income target.
              const totalExpMensal = monthlyExpensesTotal(cfg);
              const GOAL = totalExpMensal * 12;
              const MONTHLY_CAP = padiCap;
              const YIELD = padiYld / 100;
              const DIV_GROWTH = padiDgr / 100;
              // Single source of truth for projected income — used for BOTH the annual
              // figure and the monthly coverage bar below, so the two numbers can never
              // silently disagree (previously each had its own slightly different formula:
              // one with a historical-income fallback, one without).
              const qm2 = buildQualMap(qual || []);
              const lastYearIncome = (ticker: string) => {
                const t = normTicker(ticker);
                for (let y = CUR_YEAR; y >= CUR_YEAR - 2; y--) {
                  const v = getIncomeYear(income, t, y);
                  if (v > 0) return v;
                }
                return 0;
              };
              const posIncome = (p: Position) => {
                const dy = getQual(qm2, p.t)?.dy || 0;
                if (dy > 0 && p.cv > 0) return { annual: dy * p.n * (p.cv || 0), source: "dy", dy };
                const hist = lastYearIncome(p.t);
                if (hist > 0)
                  return { annual: hist, source: "hist", dy: p.cv > 0 && p.n > 0 ? hist / (p.n * p.cv) : 0 };
                return { annual: 0, source: "none", dy: 0 };
              };
              const padiUSD = pos.filter((p) => p.cat === "USD").reduce((s, p) => s + posIncome(p).annual, 0);
              const padiEUR = pos.filter((p) => p.cat !== "USD").reduce((s, p) => s + posIncome(p).annual, 0);
              const cur = padiUSD / FX_EUR_USD + padiEUR;
              const monthlyEUR = cur / 12;
              const pctAnnual = GOAL > 0 ? Math.min(cur / GOAL, 1) * 100 : 0;
              const pctMonthly = totalExpMensal > 0 ? Math.min(monthlyEUR / totalExpMensal, 1) * 100 : 0;
              const incomeAt = (y: number) => {
                let v = cur;
                // A year of contributions (12 months) earns the target yield, as in the Analytics snowball.
                for (let i = 0; i < y; i++) v = v * (1 + DIV_GROWTH) + 12 * MONTHLY_CAP * YIELD;
                return v;
              };
              const color =
                pctAnnual >= 100 ? "var(--green)" : pctAnnual >= 70 ? "var(--gold)" : "var(--blue)";
              const colExp =
                pctMonthly >= 100
                  ? "var(--green)"
                  : pctMonthly >= 75
                    ? "var(--gold)"
                    : pctMonthly >= 50
                      ? "var(--blue)"
                      : "var(--red)";
              return (
                <div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "flex-start",
                      marginBottom: 10,
                    }}
                  >
                    <div>
                      <div style={{ display: "flex", alignItems: "center", gap: 5, marginBottom: 4 }}>
                        <InfoTooltip
                          text={
                            "Fórmula: divAnterior × (1 + " +
                            (DIV_GROWTH * 100).toFixed(0) +
                            "% DGR) + 12 × €" +
                            MONTHLY_CAP +
                            " × " +
                            (YIELD * 100).toFixed(1) +
                            "% yield · DGR = dividend growth rate · " +
                            (YIELD * 100).toFixed(1) +
                            "% = yield alvo sobre novos reforços"
                          }
                          side="right"
                        />
                        {MicroLabel("PADI", { size: 9, tag: "span", spacing: ".08em" })}
                      </div>
                      <div style={{ fontSize: 22, fontWeight: 700, color: "var(--gold)" }}>
                        {"€" + fn(cur) + "/ano"}
                      </div>
                    </div>
                    <div className="text-right">
                      {MicroLabel("Meta · Despesas Anuais", { size: 9, spacing: ".08em", mb: 4 })}
                      <div style={{ fontSize: 13, fontWeight: 700, color }}>{"€" + GOAL + "/ano"}</div>
                    </div>
                  </div>
                  <div
                    style={{
                      position: "relative",
                      height: 24,
                      background: "var(--s2)",
                      borderRadius: 6,
                      overflow: "hidden",
                      marginBottom: 12,
                    }}
                  >
                    <div
                      style={{
                        position: "absolute",
                        left: 0,
                        top: 0,
                        bottom: 0,
                        width: pctMonthly.toFixed(1) + "%",
                        background: "linear-gradient(90deg,#2563eb," + colExp + ")",
                        borderRadius: 6,
                        transition: "width .6s ease",
                      }}
                    />
                    <div
                      style={{
                        position: "absolute",
                        inset: 0,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "0 10px",
                      }}
                    >
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#fff",
                          textShadow: "0 1px 3px rgba(0,0,0,.8)",
                        }}
                      >
                        {"€" + fn(monthlyEUR, 2) + " / €" + totalExpMensal + " por mês"}
                      </span>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#fff",
                          textShadow: "0 1px 3px rgba(0,0,0,.8)",
                        }}
                      >
                        {pctMonthly.toFixed(1) + "%"}
                      </span>
                    </div>
                  </div>
                  <div className="padi-sliders">
                    <Slider
                      label="Crescimento div."
                      value={padiDgr}
                      set={setPadiDgr}
                      min={0}
                      max={12}
                      step={0.5}
                      color="var(--gold)"
                    />
                    <Slider
                      label="Aporte mensal"
                      value={padiCap}
                      set={setPadiCap}
                      min={0}
                      max={Math.max(5000, Math.ceil(cfgPadi.cap / 500) * 500)}
                      step={50}
                      color="var(--blue)"
                      fmt={(v) => "€" + v}
                    />
                    <Slider
                      label="Yield alvo"
                      value={padiYld}
                      set={setPadiYld}
                      min={0}
                      max={10}
                      step={0.25}
                      color="var(--green)"
                    />
                    {padiChanged && (
                      <button
                        className="feed-btn"
                        title="Repor os valores da Config"
                        onClick={() => {
                          setPadiDgr(cfgPadi.dgr);
                          setPadiCap(cfgPadi.cap);
                          setPadiYld(cfgPadi.yld);
                        }}
                      >
                        Repor Config
                      </button>
                    )}
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {[1, 3, 5, 10, 15].map((y) => {
                      const fv = incomeAt(y); // already EUR-equivalent total (USD converted @ cfg.fxEurUsd)
                      const col =
                        fv >= GOAL ? "var(--green)" : fv >= GOAL * 0.7 ? "var(--gold)" : "var(--blue)";
                      return (
                        <div
                          key={y}
                          style={{
                            flex: 1,
                            minWidth: 70,
                            background: "var(--s2)",
                            borderRadius: 6,
                            padding: "8px 10px",
                            border: "1px solid var(--border)",
                            textAlign: "center",
                          }}
                        >
                          <div
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: "var(--muted)",
                              letterSpacing: ".06em",
                              marginBottom: 4,
                            }}
                          >
                            {"Y+" + y}
                          </div>
                          <div style={{ fontSize: 12, fontWeight: 700, color: col }}>{"€" + fn(fv, 0)}</div>
                          <div style={{ fontSize: 10, color: "var(--muted)", marginTop: 2 }}>
                            {"~€" + fn(fv / 12, 0) + "/mês"}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()}
          </div>
          <div className="dash-pair">
            <UpcomingEventsCard pos={pos} cfg={cfg} setCfg={setCfg} qual={qual} feed={feed} />
            {
              /* ── Net Worth Overview ── */
              (() => {
                // PPR: latest non-null valorInvestido per product
                const pprRows = wealth?.ppr || [];
                const pprLatest = pprRows.reduce((acc: Record<string, number>, r) => {
                  if (r.valorInvestido != null) acc[r.produto] = r.valorInvestido;
                  return acc;
                }, {});
                const pprTotal = Object.values(pprLatest).reduce((s, v) => s + v, 0);
                // Aforro: sum of v2025 across all series
                const aferroTotal = (wealth?.aforro || []).reduce(
                  (s, r) => s + (Number((r as unknown as Record<string, unknown>).v2025) || Number(r.investimento) || 0),
                  0,
                );
                // Depósitos a Prazo
                const depositosTotal = (wealth?.depositos || []).reduce((s, r) => s + (r.valor || 0), 0);
                // Investments outside the portfolio, one line per owner section
                const invItems = wealthInvestments(wealth).map((w) => ({
                  label: w.label,
                  val: investmentsSummary(investmentsOf(wealth, w.key), pos, cfg).value,
                  col: w.color,
                }));
                const invTotal = invItems.reduce((s, x) => s + x.val, 0);
                // Portfolio: total market value (EUR)
                const portTotal = m.tv || 0;
                const jurosCapital = (wealth?.juros || []).reduce((s, r) => s + (r.valor || 0), 0);
                const grandTotal =
                  portTotal + pprTotal + aferroTotal + depositosTotal + invTotal + jurosCapital;
                if (!grandTotal) return null;
                const nwc = wealth?.netWorthColors || {};
                const items = [
                  { label: portLabel, val: portTotal, col: nwc.portfolio || "var(--green)" },
                  { label: "PPR", val: pprTotal, col: nwc.ppr || "var(--gold)" },
                  { label: "Certificados de Aforro", val: aferroTotal, col: nwc.aforro || "var(--blue)" },
                  { label: "Depósitos a Prazo", val: depositosTotal, col: nwc.depositos || "#a78bfa" },
                  ...invItems,
                  { label: "Juros / Cash", val: jurosCapital, col: "var(--green)" },
                ]
                  .filter((x) => x.val > 0)
                  .sort((a, b) => b.val - a.val);
                return (
                  <div className="card">
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "baseline",
                        marginBottom: 12,
                        paddingBottom: 12,
                        borderBottom: "1px dashed var(--border)",
                      }}
                    >
                      <span className="font-bold text-[13px] tracking-[.06em] uppercase text-slate-200">
                        Net Worth
                      </span>
                      <span style={{ fontSize: 22, fontWeight: 700, color: "var(--green)" }}>
                        {"€" +
                          grandTotal.toLocaleString("pt-PT", {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                      </span>
                    </div>
                    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                      {items.map(({ label, val, col }) => {
                        const pct = grandTotal > 0 ? val / grandTotal : 0;
                        return (
                          <div key={label}>
                            <div
                              style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: 6,
                              }}
                            >
                              <div style={{ display: "flex", alignItems: "center", gap: 7 }}>
                                <span
                                  style={{
                                    width: 7,
                                    height: 7,
                                    borderRadius: "50%",
                                    background: col,
                                    flexShrink: 0,
                                  }}
                                />
                                <span style={{ fontSize: 13, color: "var(--muted)", fontWeight: 400 }}>
                                  {label}
                                </span>
                              </div>
                              <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                                <span className="mono-sm-muted">{(pct * 100).toFixed(1) + "%"}</span>
                                <span className="font-mono text-sm font-bold text-slate-50">
                                  {"€" +
                                    val.toLocaleString("pt-PT", {
                                      minimumFractionDigits: 2,
                                      maximumFractionDigits: 2,
                                    })}
                                </span>
                              </div>
                            </div>
                            <div className="h-1 bg-[var(--s2)] rounded overflow-hidden">
                              <div
                                style={{
                                  height: "100%",
                                  width: pct * 100 + "%",
                                  background: col,
                                  borderRadius: 6,
                                  transition: "width .4s ease",
                                }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })()
            }
          </div>
        </div>
        <PriceWatchlist pos={pos} cfg={cfg} analysis={analysis} />
      </div>
    </div>
  );
}
