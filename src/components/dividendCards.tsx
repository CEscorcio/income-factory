import type { ReactNode } from 'react';
import type { Config, DividendEvent, IncomeMap, Position, QualityItem, Theses } from '../types';
import type { QualMap } from '../lib/portfolio';

export interface NextDividend {
  pay: string;
  ex: string | null;
  amount: number | null;
  estimated: boolean;
  monthOnly?: boolean;
}
export interface DividendSummaryRow {
  t: string;
  name: string;
  country?: string;
  open: boolean;
  sym: string;
  net: number;
  yoc: number | null;
  dy: number | null;
  recup: number | null;
  perShare: number | null;
  perShareEst?: boolean;
  freq: number | null;
  g5: number | null;
  proj: number | null;
  nextAmt: number | null;
  next: NextDividend | null;
}
import { useState, useMemo, useContext } from 'react';
import { InfoTooltip, Shdr, TickerCtx, TickerLink } from './ui';
import { CUR_YEAR, YEARS } from '../lib/constants';
import { MONTH_ABBR_PT, addDays, isoDay } from '../lib/dates';
import { payDate, paymentMonthsFor } from '../lib/dividendEvents';
import { fifoEngine, fn, fp, getAv, getSoldSummary } from '../lib/fifo';
import { makeFxLookup } from '../lib/fx';
import { buildQualMap, getIncome, getIncomeYear, getQual, hasDividend, incomeByYear, normTicker } from '../lib/portfolio';
import { whtRateForCountry } from '../lib/tax';
import { isStock } from '../lib/assets';

// One ticker's income-by-year row in the Dividendos "Rendimento por Posição" table.
// Hoisted to top level — was previously defined inside DividendosPage's render
// body and used as a JSX component, forcing a full unmount/remount of every
// row on every re-render.
// Estimated annual dividend of an active position: yield × shares × current price
// (same as the current-year estimate in the annual bar charts). Null when unknown.
export function positionEstAnnual(p: Position, qualMap: QualMap): number | null {
  if (p._closed) return null; // sold position shown in the "Todas" tab
  const dy = getQual(qualMap, p.t)?.dy || 0;
  return dy > 0 && p.n > 0 && p.cv > 0 ? dy * p.n * p.cv : null;
}
export function IncRow({
  p,
  sm,
  qualMap,
  income,
  DISP_YEARS,
  GROWTH,
}: {
  p: Position;
  sm: string;
  qualMap: QualMap;
  income: IncomeMap | null | undefined;
  DISP_YEARS: number[];
  GROWTH: number;
}) {
  // Est. this year = yield × shares × price; Est. next year = that × (1 + divGrowth)
  const est = positionEstAnnual(p, qualMap);
  const estNext = est != null ? est * GROWTH : null;
  const estNext2 = estNext != null ? estNext * GROWTH : null; // two years ahead
  const vals = DISP_YEARS.map((y) => getIncomeYear(income, p.t, y));
  const total = getIncome(income, p.t);
  const hasAny = total > 0 || est;
  if (!hasAny) return null;
  return (
    <tr key={p.t}>
      <td>
        <TickerLink t={p.t} className="font-semibold" />
        {p._closed && (
          <span
            style={{
              fontSize: 11,
              color: "var(--muted)",
              marginLeft: 6,
              padding: "1px 5px",
              border: "1px solid var(--border)",
              borderRadius: 4,
            }}
          >
            vendida
          </span>
        )}
      </td>
      <td className="mono-sm-italic">{estNext2 ? sm + fn(estNext2) : "—"}</td>
      <td className="mono-sm-italic">{estNext ? sm + fn(estNext) : "—"}</td>
      <td className="mono-sm-italic">{est ? sm + fn(est) : "—"}</td>
      {DISP_YEARS.map((y, i) => (
        <td
          key={y}
          style={{
            color: y === CUR_YEAR ? "var(--gold)" : "var(--text)",
            fontWeight: y === CUR_YEAR ? 600 : 400,
          }}
        >
          {vals[i] > 0 ? sm + fn(vals[i]) : "—"}
        </td>
      ))}
      <td className="font-bold text-[var(--green)]">{total > 0 ? sm + fn(total) : "—"}</td>
    </tr>
  );
}
// Renders one currency-group section (USD/EUR+ETF) of the "Rendimento por
// Posição" table. Hoisted to top level for the same reason as IncRow above.
export function GroupSection({
  grp,
  sm,
  label,
  headerBg,
  labelColor,
  qualMap,
  income,
  DISP_YEARS,
  GROWTH,
  sortField,
  sortDir,
  sortVal,
}: {
  grp: Position[];
  sm: string;
  label: ReactNode;
  headerBg: string;
  labelColor: string;
  qualMap: QualMap;
  income: IncomeMap | null | undefined;
  DISP_YEARS: number[];
  GROWTH: number;
  sortField?: string | number | null;
  sortDir?: 'asc' | 'desc';
  sortVal?: ((p: Position, field: string | number) => number | string) | null;
}) {
  const sortedGrp = useMemo(() => {
    if (!sortField || !sortVal) return grp;
    const withVal = grp.map((p) => ({ p, v: sortVal(p, sortField) }));
    withVal.sort((a, b) => {
      if (typeof a.v === "string" || typeof b.v === "string")
        return sortDir === "asc" ? String(a.v).localeCompare(String(b.v)) : String(b.v).localeCompare(String(a.v));
      return sortDir === "asc" ? a.v - b.v : b.v - a.v;
    });
    return withVal.map((x) => x.p);
  }, [grp, sortField, sortDir, sortVal]);
  const rows = sortedGrp
    .map((p) => (
      <IncRow
        key={p.t}
        p={p}
        sm={sm}
        qualMap={qualMap}
        income={income}
        DISP_YEARS={DISP_YEARS}
        GROWTH={GROWTH}
      />
    ))
    .filter(Boolean);
  if (!rows.length) return null;
  const totals = Object.fromEntries(
    DISP_YEARS.map((y) => [y, grp.reduce((s, p) => s + getIncomeYear(income, p.t, y), 0)]),
  );
  const grandTotal = grp.reduce((s, p) => s + getIncome(income, p.t), 0);
  const estTotal = grp.reduce((s, p) => s + (positionEstAnnual(p, qualMap) || 0), 0);
  const estNextTotal = estTotal * GROWTH;
  const estNext2Total = estNextTotal * GROWTH;
  return (
    <tbody>
      <tr style={{ background: headerBg }}>
        <td
          colSpan={DISP_YEARS.length + 5}
          style={{
            padding: "8px 12px",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: ".06em",
            textTransform: "uppercase",
            color: labelColor,
          }}
        >
          {"[ " + label + " ]"}
        </td>
      </tr>
      {rows}
      <tr className="bg-[var(--s2)]">
        <td>
          <span style={{ fontWeight: 600, color: labelColor, fontSize: 13 }}>
            {sm === "$" ? "$ TOTAL" : "€ TOTAL"}
          </span>
        </td>
        <td className="mono-sm-italic">{estNext2Total > 0 ? sm + fn(estNext2Total) : "—"}</td>
        <td className="mono-sm-italic">{estNextTotal > 0 ? sm + fn(estNextTotal) : "—"}</td>
        <td className="mono-sm-italic">{estTotal > 0 ? sm + fn(estTotal) : "—"}</td>
        {DISP_YEARS.map((y) => (
          <td key={y} style={{ fontWeight: 600, color: y === CUR_YEAR ? "var(--gold)" : "var(--text)" }}>
            {totals[y] > 0 ? sm + fn(totals[y]) : "—"}
          </td>
        ))}
        <td className="font-bold text-[var(--green)]">{grandTotal > 0 ? sm + fn(grandTotal) : "—"}</td>
      </tr>
    </tbody>
  );
}
// ── Chowder Rule (dividend yield + 5Y dividend growth) — shown on the Dividends page ──
export function ChowderRuleCard({
  pos,
  qualMap,
  income,
}: {
  pos: Position[];
  qualMap: QualMap;
  income: IncomeMap | null | undefined;
}) {
  const chowderRows = useMemo(
    () =>
      pos
        .filter((p) => p.n > 0 && hasDividend(p, qualMap, income))
        .map((p) => {
          const q = getQual(qualMap, p.t);
          const yieldRate = q?.dy ?? null;
          const dividendGrowth5y = q?.g5 ?? null;
          const chowder = yieldRate != null && dividendGrowth5y != null ? yieldRate + dividendGrowth5y : null;
          return { t: p.t, name: p.name || p.t, yieldRate, dividendGrowth5y, chowder };
        })
        .sort((a, b) => {
          if (a.chowder == null) return b.chowder == null ? a.t.localeCompare(b.t) : 1;
          if (b.chowder == null) return -1;
          return b.chowder - a.chowder;
        }),
    [pos, qualMap, income],
  );
  return (
    <div className="card" style={{ height: "100%" }}>
      <Shdr title="Chowder Rule" hint={chowderRows.length + " dividend payers"} />
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 12, fontSize: 12 }}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            color: "var(--green)",
            fontWeight: 700,
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: "var(--green)",
              display: "inline-block",
            }}
          />
          {">12% · Golden Rule atingida"}
        </span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            color: "var(--gold)",
            fontWeight: 700,
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: "var(--gold)",
              display: "inline-block",
            }}
          />
          10–11.99% · Perto do limiar
        </span>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
            color: "var(--red)",
            fontWeight: 700,
          }}
        >
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: "var(--red)",
              display: "inline-block",
            }}
          />
          {"<10% · Abaixo do limiar"}
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--muted)" }}>
          <span
            style={{
              width: 9,
              height: 9,
              borderRadius: "50%",
              background: "var(--muted)",
              display: "inline-block",
            }}
          />
          Dados de yield ou crescimento 5Y em falta
        </span>
      </div>
      {chowderRows.length === 0 ? (
        <div style={{ padding: "12px 8px", fontSize: 13, color: "var(--muted)" }}>
          Não foram encontrados activos com dividendos.
        </div>
      ) : (
        <div className="card-table overflow-x-auto">
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr>
                <th className="text-left">Ticker</th>
                <th className="text-right">Yield %</th>
                <th className="text-right">DGR 5Y</th>
                <th className="text-right">Chowder Rule</th>
                <th className="text-left">Sinal</th>
              </tr>
            </thead>
            <tbody>
              {chowderRows.map((r) => {
                const meetsRule = r.chowder != null && r.chowder > 0.12;
                const nearRule = r.chowder != null && r.chowder >= 0.1 && r.chowder <= 0.12;
                const color =
                  r.chowder == null
                    ? "var(--muted)"
                    : meetsRule
                      ? "var(--green)"
                      : nearRule
                        ? "var(--gold)"
                        : "var(--red)";
                const background =
                  r.chowder == null
                    ? "transparent"
                    : meetsRule
                      ? "rgba(16,185,129,.06)"
                      : nearRule
                        ? "rgba(234,179,8,.07)"
                        : "rgba(239,68,68,.05)";
                return (
                  <tr key={r.t} style={{ borderBottom: "1px solid var(--s2)", background }}>
                    <td style={{ padding: "8px 10px", fontWeight: 700 }}>
                      <TickerLink t={r.t} />
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        textAlign: "right",
                        color: r.yieldRate != null ? "var(--blue)" : "var(--muted)",
                      }}
                    >
                      {r.yieldRate != null ? (r.yieldRate * 100).toFixed(2).replace(".", ",") + "%" : "—"}
                    </td>
                    <td
                      style={{
                        padding: "8px 10px",
                        textAlign: "right",
                        color: r.dividendGrowth5y != null ? "var(--text)" : "var(--muted)",
                      }}
                    >
                      {r.dividendGrowth5y != null ? (r.dividendGrowth5y * 100).toFixed(1).replace(".", ",") + "%" : "—"}
                    </td>
                    <td style={{ padding: "8px 10px", textAlign: "right", fontWeight: 800, color }}>
                      {r.chowder != null ? (r.chowder * 100).toFixed(1).replace(".", ",") + "%" : "—"}
                    </td>
                    <td style={{ padding: "8px 10px", color, fontWeight: 700, whiteSpace: "nowrap" }}>
                      {r.chowder == null
                        ? "Dados insuficientes"
                        : meetsRule
                          ? "✓ Acima de 12%"
                          : "↓ 12% ou abaixo"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
// ── Desaceleração — posições onde o crescimento do dividendo a 1 ano ficou abaixo do de 5 anos ──
// Shows every stock whose 1Y dividend growth is below its 5Y growth (decelerating),
// most decelerated first; free rows (up to DECEL_ROWS) go to the stocks closest to
// decelerating, shown in green as "a acelerar".
export const DECEL_ROWS = 19;
// Colour of the 1Y bar by how much growth slowed versus 5Y (ratio 1Y/5Y):
// accelerating green · mild slowdown yellow · marked orange · sharp red.
export function decelTone(g1: number | null | undefined, g5: number | null | undefined) {
  if (g1 == null || g5 == null) return "var(--muted)";
  if (g1 < 0) return "var(--red)";
  const r = g5 > 0 ? g1 / g5 : 1;
  return r >= 1
    ? "var(--green)"
    : r >= 0.66
      ? "var(--tier-ok)"
      : r >= 0.33
        ? "var(--tier-warn)"
        : "var(--red)";
}
export function DecelerationCard({ pos, qualMap }: { pos: Position[]; qualMap: QualMap }) {
  const all = pos
    .filter((p) => isStock(p) && p.n > 0)
    .map((p) => {
      const q = getQual(qualMap, p.t);
      return { t: p.t, name: p.name, g1: q?.g1, g5: q?.g5 };
    })
    .filter((x): x is { t: string; name: string | undefined; g1: number; g5: number } => x.g1 != null && x.g5 != null && x.g1 > 0 && x.g5 > 0)
    .sort((a, b) => a.g1 / a.g5 - b.g1 / b.g5);
  const slowing = all.filter((x) => x.g1 < x.g5);
  const rows = [
    ...slowing.slice(0, DECEL_ROWS),
    ...all.filter((x) => x.g1 >= x.g5).slice(0, Math.max(0, DECEL_ROWS - slowing.length)),
  ];
  if (!slowing.length) return null;
  const maxG = Math.max(...rows.map((x) => Math.max(x.g1, x.g5)), 0.01);
  return (
    <div className="card" style={{ height: "100%" }}>
      <Shdr title="Desaceleração" hint="1Y DGR abaixo do 5Y DGR" />
      <div
        style={{
          display: "flex",
          gap: 14,
          flexWrap: "wrap",
          fontSize: 11,
          color: "var(--muted)",
          marginBottom: 6,
        }}
      >
        <span>
          <span
            style={{
              display: "inline-block",
              width: 14,
              height: 6,
              borderRadius: 3,
              background: "var(--blue)",
              opacity: 0.45,
              marginRight: 5,
            }}
          />
          5Y (referência)
        </span>
        {[
          ["var(--red)", "1Y < ⅓ do 5Y"],
          ["var(--tier-warn)", "⅓–⅔"],
          ["var(--tier-ok)", "⅔–1×"],
          ["var(--green)", "a acelerar"],
        ].map(([c, l]) => (
          <span key={l}>
            <span
              style={{
                display: "inline-block",
                width: 14,
                height: 6,
                borderRadius: 3,
                background: c,
                marginRight: 5,
              }}
            />
            {l}
          </span>
        ))}
      </div>
      <div>
        {rows.map((x, i) => {
          const up = x.g1 >= x.g5;
          const col = decelTone(x.g1, x.g5);
          const barW1 = Math.min((x.g1 / maxG) * 100, 100);
          const barW5 = Math.min((x.g5 / maxG) * 100, 100);
          return (
            <div
              key={x.t}
              title={
                up
                  ? "A acelerar: crescimento a 1 ano acima do de 5 anos"
                  : "A desacelerar: crescimento a 1 ano abaixo do de 5 anos"
              }
              style={{
                display: "flex",
                alignItems: "center",
                gap: 10,
                padding: "8px 0",
                borderBottom: "1px solid var(--s2)",
                borderTop:
                  up && i > 0 && rows[i - 1].g1 < rows[i - 1].g5 ? "1px dashed var(--border)" : undefined,
              }}
            >
              <div style={{ width: 64, flexShrink: 0 }}>
                <TickerLink t={x.t} style={{ fontSize: 12, fontWeight: 700 }} />
                {up && <div style={{ fontSize: 11, color: "var(--green)", marginTop: 2 }}>a acelerar</div>}
              </div>
              <div style={{ flex: 1 }}>
                <div
                  style={{
                    position: "relative",
                    height: 7,
                    background: "var(--s2)",
                    borderRadius: 4,
                    overflow: "hidden",
                    marginBottom: 3,
                  }}
                >
                  <div
                    style={{
                      position: "absolute",
                      left: 0,
                      top: 0,
                      height: "100%",
                      width: barW5 + "%",
                      background: "var(--blue)",
                      opacity: 0.45,
                      borderRadius: 4,
                    }}
                  />
                </div>
                <div
                  style={{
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
                      width: barW1 + "%",
                      background: `linear-gradient(90deg,color-mix(in srgb,${col} 55%,transparent),${col})`,
                      borderRadius: 4,
                    }}
                  />
                </div>
              </div>
              <div style={{ textAlign: "right", flexShrink: 0, minWidth: 100 }}>
                <div style={{ fontSize: 12, color: col, fontWeight: 700 }}>{"1Y " + fp(x.g1)}</div>
                <div style={{ fontSize: 11, color: "var(--blue)", opacity: 0.8 }}>{"5Y " + fp(x.g5)}</div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
/** Two-thumb slider for a yield interval (in %), with a clear button while it filters. */
function YieldRange({
  max,
  value,
  active,
  onChange,
}: {
  max: number;
  value: [number, number];
  active: boolean;
  onChange: (v: [number, number] | null) => void;
}) {
  const [lo, hi] = value;
  const f = (v: number) => v.toFixed(1).replace(".", ",") + "%";
  const pc = (v: number) => (v / max) * 100;
  return (
    <div className="yr">
      <span className="yr-l">Yield</span>
      <div className="yr-track" style={{ ["--lo" as string]: pc(lo) + "%", ["--hi" as string]: pc(hi) + "%" }}>
        <input
          type="range"
          min={0}
          max={max}
          step={0.5}
          value={lo}
          aria-label="Yield mínimo"
          onChange={(e) => onChange([Math.min(parseFloat(e.target.value), hi), hi])}
        />
        <input
          type="range"
          min={0}
          max={max}
          step={0.5}
          value={hi}
          aria-label="Yield máximo"
          onChange={(e) => onChange([lo, Math.max(parseFloat(e.target.value), lo)])}
        />
      </div>
      <span className="yr-v">{f(lo) + " – " + f(hi)}</span>
      {active && (
        <button type="button" className="yr-x" onClick={() => onChange(null)} aria-label="Limpar filtro de yield">
          ×
        </button>
      )}
    </div>
  );
}
// ── Dividends page: Dividendos por Posição ─────────────────────────────────
// One row per ticker (open positions and tickers sold in full). Money columns are net of
// tax: each dividend loses max(WHT of the country, cfg.taxRate), as in the Avg Yield card.
export const DIV_FREQ_LABEL: Record<number, string> = { 12: "mensal", 4: "trimestral", 2: "semestral", 1: "anual" };
// Next payment of a position: a declared date from cfg.dividendEvents, else the last payment
// plus the usual gap (ex-date moved by the usual pay−ex gap), else the next divMonths month.
export function nextDividendOf(
  p: Pick<Position, 'divMonths'>,
  events: DividendEvent[] | undefined,
  today: string,
): NextDividend | null {
  const ev = events || [];
  const declared = ev
    .filter((e) => payDate(e) >= today)
    .sort((a, b) => payDate(a).localeCompare(payDate(b)))[0];
  if (declared) return { pay: payDate(declared), ex: declared.ex, amount: declared.amount, estimated: false };
  if (ev.length >= 2) {
    const last = ev.slice(-5),
      pays = last.map((e) => new Date(payDate(e)));
    const gaps = pays
      .slice(1)
      .map((d, i) => (d.getTime() - pays[i].getTime()) / 86400000)
      .sort((a, b) => a - b);
    const gap = gaps[Math.floor(gaps.length / 2)];
    if (gap >= 20) {
      let next = new Date(pays[pays.length - 1]);
      while (isoDay(next) < today) next = addDays(next, gap);
      const lags = last
        .filter((e) => e.pay)
        .map((e) => (new Date(e.pay as string).getTime() - new Date(e.ex).getTime()) / 86400000)
        .sort((a, b) => a - b);
      const lag = lags.length ? lags[Math.floor(lags.length / 2)] : null;
      return {
        pay: isoDay(next),
        ex: lag != null ? isoDay(addDays(next, -lag)) : null,
        amount: last[last.length - 1].amount,
        estimated: true,
      };
    }
  }
  const months = paymentMonthsFor(p, ev, today);
  if (!months.length) return null;
  const t0 = new Date(today);
  for (let k = 0; k <= 12; k++) {
    const y = t0.getUTCFullYear() + Math.floor((t0.getUTCMonth() + k) / 12),
      mo = ((t0.getUTCMonth() + k) % 12) + 1;
    if (months.includes(mo) && (k > 0 || t0.getUTCDate() <= 20))
      return {
        pay: y + "-" + String(mo).padStart(2, "0") + "-15",
        ex: null,
        amount: null,
        estimated: true,
        monthOnly: true,
      };
  }
  return null;
}
export function buildDividendSummaryRows({
  pos,
  sold,
  income,
  qualMap,
  cfg,
  teses,
}: {
  pos: Position[];
  sold: Position[];
  income: IncomeMap | null | undefined;
  qualMap: QualMap;
  cfg: Config | null | undefined;
  teses: Theses | null | undefined;
}): DividendSummaryRow[] {
  const today = isoDay(new Date());
  const fx = cfg?.fxEurUsd || 1.08;
  const fxL = makeFxLookup(cfg);
  const ptRate = cfg?.taxRate ?? 0.28;
  const effRate = (country: string | undefined) => Math.max(ptRate, whtRateForCountry(cfg, country || "🌐"));
  const nameOf = (p: Position): string => p.name || teses?.[p.t]?.name || teses?.[normTicker(p.t)]?.name || "";
  // Net dividends received, in the position's currency and in EUR (USD at each year's ECB average).
  const received = (t: string, cat: string, rate: number) => {
    const byYear = incomeByYear(income, t) || {};
    let local = 0,
      eur = 0;
    Object.entries(byYear).forEach(([y, v]) => {
      if (!(v > 0) || !YEARS.includes(parseInt(y))) return;
      const net = v * (1 - rate);
      local += net;
      eur += cat === "USD" ? net / fxL.avg(String(y)) : net;
    });
    return { local, eur };
  };
  const buyCost = (p: Position) => {
    if (!p.transactions || !p.transactions.length) return (p.n || 0) * (p.av || getAv(p));
    return fifoEngine(p.transactions).lots.reduce((s, l) => s + l.n * l.price, 0);
  };
  const rows: DividendSummaryRow[] = [];
  const held = new Set<string>();
  (pos || [])
    .filter((p) => p.t && p.n > 0 && hasDividend(p, qualMap, income))
    .forEach((p) => {
      held.add(p.t);
      const q: Partial<QualityItem> = getQual(qualMap, p.t) || {};
      const rate = effRate(p.country);
      const usd = p.cat === "USD",
        toEur = (v: number) => (usd ? v / fx : v);
      const rec = received(p.t, p.cat, rate);
      const cost = buyCost(p),
        av = getAv(p);
      const events = cfg?.dividendEvents?.[p.t]?.events;
      // Payments per year: the configured months, else those seen in the last 12 months of dates.
      const freq =
        [...new Set((p.divMonths || []).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].length ||
        paymentMonthsFor(p, events, today).length ||
        null;
      const next = nextDividendOf(p, events, today);
      const dy = q.dy != null && q.dy > 0 ? q.dy : null;
      // Per share: the declared/last paid amount, else the current yield split by frequency.
      const perShare = next?.amount ?? (dy && p.cv > 0 && freq ? (dy * p.cv) / freq : null);
      rows.push({
        t: p.t,
        name: nameOf(p),
        country: p.country,
        open: true,
        sym: usd ? "$" : "€",
        net: rec.eur,
        yoc: dy && av > 0 && p.cv > 0 ? (dy * p.cv) / av : null,
        dy,
        recup: cost > 0 ? rec.local / cost : null,
        perShare,
        perShareEst: next?.amount == null,
        freq,
        g5: q.g5 ?? null,
        proj: dy && p.cv > 0 ? toEur(dy * p.n * p.cv) * (1 - rate) : null,
        nextAmt: perShare != null ? toEur(perShare * p.n) * (1 - rate) : null,
        next,
      });
    });
  // Tickers no longer held: their dividends and buy cost, summed over every sold record.
  const closed: Record<string, { p: Position; cost: number }> = {};
  (sold || []).forEach((p) => {
    if (!p.t || held.has(p.t)) return;
    const c = closed[p.t] || (closed[p.t] = { p, cost: 0 });
    c.cost += p.transactions && p.transactions.length ? buyCost(p) : getSoldSummary(p).costBasis;
  });
  Object.values(closed).forEach(({ p, cost }) => {
    const rate = effRate(p.country);
    const rec = received(p.t, p.cat, rate);
    if (!(rec.local > 0)) return;
    rows.push({
      t: p.t,
      name: nameOf(p),
      country: p.country,
      open: false,
      sym: p.cat === "USD" ? "$" : "€",
      net: rec.eur,
      yoc: null,
      dy: null,
      recup: cost > 0 ? rec.local / cost : null,
      perShare: null,
      freq: null,
      g5: getQual(qualMap, p.t)?.g5 ?? null,
      proj: null,
      nextAmt: null,
      next: null,
    });
  });
  return rows;
}
export const DST_COLS = [
  {
    k: "net",
    label: "Líquido",
    tip: "Dividendos recebidos desde sempre, depois de impostos (retenção do país ou taxa PT, a maior), em €. USD ao câmbio médio BCE de cada ano.",
  },
  {
    k: "yoc",
    label: "Yield",
    sub: "sobre o custo",
    tip: "Yield on cost: dividendo anual actual (yield × preço) ÷ preço médio de compra. Bruto.",
  },
  { k: "dy", label: "Yield", tip: "Dividend yield actual (Quality Score). Bruto." },
  {
    k: "recup",
    label: "Recup.",
    tip: "Capital recuperado: dividendos líquidos recebidos ÷ total investido em compras, na moeda da posição.",
  },
  { k: "g5", label: "DGR 5Y", tip: "Crescimento anual do dividendo nos últimos 5 anos (Quality Score)." },
  {
    k: "perShare",
    label: "Dividendo",
    sub: "por acção",
    tip: "Último dividendo por acção declarado ou pago (datas do Alpha Vantage). Sem datas: yield × preço ÷ pagamentos por ano (~ = estimado).",
  },
  {
    k: "proj",
    label: "Proj.",
    tip: "Dividendo anual projectado em €, líquido: yield × acções × preço, menos impostos.",
  },
  {
    k: "nextAmt",
    label: "Próx. Pag.",
    tip: "Valor líquido do próximo pagamento em €: dividendo por acção × acções, menos impostos.",
  },
  {
    k: "nextDate",
    label: "Data Pag.",
    tip: "Data do próximo pagamento e data ex-dividendo. ~ = estimada pelo intervalo habitual ou pelos meses de pagamento.",
  },
];
export function DividendSummaryTable({
  pos,
  sold,
  income,
  qual,
  cfg,
  teses,
}: {
  pos: Position[];
  sold: Position[];
  income: IncomeMap | null | undefined;
  qual: QualityItem[];
  cfg: Config;
  teses: Theses | null;
}) {
  const [filter, setFilter] = useState("open");
  const [query, setQuery] = useState("");
  // Yield interval in % (null = no limit); the scale ends at the highest yield in the table.
  const [yRange, setYRange] = useState<[number, number] | null>(null);
  const [sort, setSort] = useState<{ k: string; dir: 'asc' | 'desc' }>({ k: "net", dir: "desc" });
  const openTicker = useContext(TickerCtx);
  const qualMap = useMemo(() => buildQualMap(qual), [qual]);
  const rows = useMemo(
    () => buildDividendSummaryRows({ pos, sold, income, qualMap, cfg, teses }),
    [pos, sold, income, qualMap, cfg, teses],
  );
  const ql = query.trim().toLowerCase();
  const yMax = Math.max(1, Math.ceil(Math.max(0, ...rows.map((r) => (r.dy ?? 0) * 100))));
  const yr: [number, number] = yRange ? [Math.min(yRange[0], yMax), Math.min(yRange[1], yMax)] : [0, yMax];
  const yActive = yr[0] > 0 || yr[1] < yMax;
  const val = (r: DividendSummaryRow, k: string): string | number | null =>
    k === "nextDate" ? r.next?.pay || null : k === "ticker" ? r.t : ((r as unknown as Record<string, number | null>)[k] ?? null);
  const shown = rows
    .filter((r) => filter === "all" || (filter === "open" ? r.open : !r.open))
    .filter((r) => !ql || r.t.toLowerCase().includes(ql) || r.name.toLowerCase().includes(ql))
    // With a yield interval set, rows without a yield (closed positions) are left out.
    .filter((r) => !yActive || (r.dy != null && r.dy * 100 >= yr[0] - 1e-9 && r.dy * 100 <= yr[1] + 1e-9))
    .sort((a, b) => {
      const va = val(a, sort.k),
        vb = val(b, sort.k);
      if (va == null && vb == null) return a.t.localeCompare(b.t);
      if (va == null) return 1;
      if (vb == null) return -1;
      const c = typeof va === "string" || typeof vb === "string" ? String(va).localeCompare(String(vb)) : (va as number) - (vb as number);
      return (sort.dir === "asc" ? c : -c) || a.t.localeCompare(b.t);
    });
  const clickSort = (k: string) =>
    setSort((s) =>
      s.k === k
        ? { k, dir: s.dir === "desc" ? "asc" : "desc" }
        : { k, dir: k === "ticker" || k === "nextDate" ? "asc" : "desc" },
    );
  const arrow = (k: string) => (
    <span className={"dst-arrow" + (sort.k === k ? " on" : "")}>
      {sort.k === k ? (sort.dir === "desc" ? "▼" : "▲") : "▲▼"}
    </span>
  );
  const pct = (v: number | null | undefined, d?: number) => (v == null ? "—" : fn(v * 100, d ?? 2) + "%");
  const ddmm = (iso: string | null | undefined) => (iso ? iso.slice(8, 10).replace(/^0/, "") + "/" + iso.slice(5, 7) : "");
  const g5Col = (v: number | null | undefined) =>
    v == null
      ? "var(--muted)"
      : v >= 0.08
        ? "var(--green)"
        : v >= 0.04
          ? "var(--tier-ok)"
          : v >= 0
            ? "var(--tier-warn)"
            : "var(--red)";
  const tot = (k: 'net' | 'proj' | 'nextAmt') => shown.reduce((s, r) => s + (r[k] || 0), 0);
  const counts = {
    all: rows.length,
    open: rows.filter((r) => r.open).length,
    closed: rows.filter((r) => !r.open).length,
  };
  return (
    <div className="mb-4">
      <div className="dst-bar">
        <Shdr title="Dividendos por Posição" noRule={true} />
        <div style={{ display: "flex", gap: 6 }}>
          {(
            [
              ["all", "Todas"],
              ["open", "Abertas"],
              ["closed", "Fechadas"],
            ] as const
          ).map(([k, l]) => (
            <button key={k} className={"fb" + (filter === k ? " on" : "")} onClick={() => setFilter(k)}>
              {l + " (" + counts[k] + ")"}
            </button>
          ))}
        </div>
        <YieldRange max={yMax} value={yr} active={yActive} onChange={setYRange} />
        <input
          className="dst-search"
          type="search"
          placeholder="Pesquisar…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Pesquisar ticker ou nome"
        />
      </div>
      <div className="card-table sticky-head dst-table">
        <table>
          <thead>
            <tr>
              <th className="dst-th" style={{ textAlign: "left" }} onClick={() => clickSort("ticker")}>
                <span className="dst-hl">Ticker{arrow("ticker")}</span>
              </th>
              {DST_COLS.map((c) => (
                <th key={c.k} className="dst-th" onClick={() => clickSort(c.k)}>
                  <span className="dst-hl">
                    <span onClick={(e) => e.stopPropagation()}>
                      <InfoTooltip text={c.tip} side="left" />
                    </span>
                    <span>
                      {c.label}
                      {c.sub && <span className="dst-sub">{c.sub}</span>}
                    </span>
                    {arrow(c.k)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td
                  colSpan={DST_COLS.length + 1}
                  style={{ textAlign: "center", color: "var(--muted)", padding: 16 }}
                >
                  Sem resultados.
                </td>
              </tr>
            )}
            {shown.map((r) => (
              <tr key={r.t} className="dst-row" onClick={() => openTicker(r.t)}>
                <td style={{ textAlign: "left" }}>
                  {/* No status badge: the filter above says open/closed; closed rows only show the ticker muted. */}
                  <span
                    style={{ fontWeight: 700, color: r.open ? "var(--text)" : "var(--muted)" }}
                    title={r.open ? undefined : "Posição fechada"}
                  >
                    {r.t}
                  </span>
                </td>
                <td style={{ color: "var(--green)", fontWeight: 700 }}>
                  {r.net > 0 ? "+€" + fn(r.net) : "—"}
                </td>
                <td>{pct(r.yoc)}</td>
                <td>{pct(r.dy)}</td>
                <td>{pct(r.recup)}</td>
                <td style={{ color: g5Col(r.g5), fontWeight: 600 }}>
                  {r.g5 == null ? "—" : (r.g5 >= 0 ? "+" : "") + pct(r.g5)}
                </td>
                <td>
                  {r.perShare == null ? (
                    "—"
                  ) : (
                    <>
                      <div style={{ fontWeight: 700, color: "var(--text)" }}>
                        {(r.perShareEst ? "~" : "") + r.sym + fn(r.perShare, 3)}
                      </div>
                      {r.freq && <div className="dst-sub">{DIV_FREQ_LABEL[r.freq] || r.freq + "×/ano"}</div>}
                    </>
                  )}
                </td>
                <td style={{ color: "var(--green)", fontWeight: 700 }}>
                  {r.proj != null ? "€" + fn(r.proj) : "—"}
                </td>
                <td style={{ color: "var(--green)", fontWeight: 700 }}>
                  {r.nextAmt != null ? "€" + fn(r.nextAmt) : "—"}
                </td>
                <td>
                  {!r.next ? (
                    "—"
                  ) : (
                    <>
                      <div
                        style={{ fontWeight: 700, color: "var(--text)" }}
                        title={r.next.estimated ? "Data estimada" : undefined}
                      >
                        {r.next.monthOnly
                          ? "~" + MONTH_ABBR_PT[parseInt(r.next.pay.slice(5, 7)) - 1]
                          : (r.next.estimated ? "~" : "") + ddmm(r.next.pay)}
                      </div>
                      {r.next.ex && (
                        <div className="dst-sub">
                          {"ex-div: " + (r.next.estimated ? "~" : "") + ddmm(r.next.ex)}
                        </div>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
          {shown.length > 0 && (
            <tfoot>
              <tr className="total-row">
                <td className="total-label" style={{ textAlign: "left" }}>
                  TOTAL
                </td>
                <td style={{ color: "var(--green)" }}>{"+€" + fn(tot("net"))}</td>
                <td />
                <td />
                <td />
                <td />
                <td />
                <td style={{ color: "var(--green)" }}>{"€" + fn(tot("proj"))}</td>
                <td />
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
