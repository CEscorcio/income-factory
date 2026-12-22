import type { ReactNode } from 'react';
import type { IncomeMap, Position, QualityItem } from '../types';
import type { QualMap } from '../lib/portfolio';
import { memo } from 'react';
import { TickerLink } from './ui';
import { gc } from '../lib/charts';
import { CUR_YEAR, YEARS } from '../lib/constants';
import { fn } from '../lib/fifo';
import { getIncomeYear, getQual } from '../lib/portfolio';

// ── Shared BarChart (used in Income + DividendosPage) ───────────────────────
export const BarChart = memo(function BarChart({
  tots,
  color,
  label,
  sm,
  estTotal,
  growth,
}: {
  tots: Record<string, number>;
  color: string;
  label: ReactNode;
  sm: string;
  estTotal?: number;
  growth: number;
}) {
  const CHART_YEARS = YEARS.filter((y) => y >= 2023);
  const est = estTotal || 0;
  // Next-year projection: this year's full estimate grown by cfg.divGrowth
  // (same formula as "Est. next year" in the income table).
  const nextEst = est > 0 && growth > 0 ? est * growth : 0;
  const maxV = Math.max(...CHART_YEARS.map((y) => tots[y] || 0), est, nextEst, 1);
  const hatch = (c: string) =>
    "repeating-linear-gradient(45deg," + c + " 0," + c + " 3px,transparent 3px,transparent 6px)";
  return (
    <div className="flex-1">
      <div className="card-title" style={{ marginBottom: 10 }}>
        {label}
      </div>
      <div style={{ display: "flex", gap: 6, alignItems: "flex-end", height: 176 }}>
        {nextEst > 0 && (
          <div
            key="next"
            title={
              "Previsão: estimativa de " +
              CUR_YEAR +
              " × (1 + crescimento do dividendo de " +
              ((growth - 1) * 100).toFixed(1).replace(".", ",") +
              "%, em Config)"
            }
            style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}
          >
            <div style={{ fontSize: 11, fontWeight: 700, color: "var(--proj)" }}>
              {"+" + ((growth - 1) * 100).toFixed(0).replace(".", ",") + "%"}
            </div>
            <div style={{ fontSize: 11, color: "var(--proj)" }}>{"est. " + sm + fn(nextEst, 0)}</div>
            <div
              style={{
                width: "100%",
                height: Math.max((nextEst / maxV) * 100 * 0.92, 2) + "px",
                borderRadius: "3px 3px 0 0",
                background: hatch("rgba(167,139,250,.55)"),
                border: "1px dashed var(--proj)",
                boxSizing: "border-box",
              }}
            />
            <div style={{ fontSize: 11, color: "var(--proj)", fontWeight: 600 }}>
              {CUR_YEAR + 1 + " (prev.)"}
            </div>
          </div>
        )}
        {CHART_YEARS.map((y, i) => {
          const val = tots[y] || 0;
          const prev = i < CHART_YEARS.length - 1 ? tots[CHART_YEARS[i + 1]] || 0 : null;
          const chg = prev != null && prev > 0 ? (val - prev) / prev : null;
          const pct = (val / maxV) * 100;
          const isLast = y === CUR_YEAR;
          // Projected remainder for the current year: how much more we expect to
          // receive by year-end, on top of what's already been received (est - val)
          const remaining = isLast ? Math.max(0, est - val) : 0;
          const remPct = (remaining / maxV) * 100;
          return (
            <div
              key={y}
              style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", gap: 5 }}
            >
              {chg != null ? (
                <div
                  style={{ fontSize: 11, fontWeight: 700, color: chg >= 0 ? "var(--green)" : "var(--red)" }}
                >
                  {(chg >= 0 ? "+" : "") + (chg * 100).toFixed(0).replace(".", ",") + "%"}
                </div>
              ) : (
                <div style={{ height: 14 }} />
              )}
              {isLast && remaining > 0 ? (
                <div style={{ fontSize: 11, color: "var(--muted)" }}>
                  {sm + fn(val, 0) + " · est. " + sm + fn(est, 0)}
                </div>
              ) : (
                val > 0 && (
                  <div style={{ fontSize: 11, color: isLast ? "var(--gold)" : "var(--muted)" }}>
                    {sm + fn(val, 0)}
                  </div>
                )
              )}
              <div
                style={{
                  width: "100%",
                  display: "flex",
                  flexDirection: "column",
                  borderRadius: "3px 3px 0 0",
                  overflow: "hidden",
                }}
              >
                {isLast && remaining > 0 && (
                  <div
                    style={{
                      width: "100%",
                      height: Math.max(remPct * 0.92, 2) + "px",
                      background: hatch(isLast ? "var(--gold)" : color),
                      opacity: 0.35,
                    }}
                  />
                )}
                <div
                  style={{
                    width: "100%",
                    height: Math.max(pct * 0.92, val > 0 ? 2 : 0) + "px",
                    background: isLast ? "var(--gold)" : color,
                    opacity: 0.85,
                  }}
                />
              </div>
              <div style={{ fontSize: 11, color: isLast ? "var(--gold)" : "var(--muted)" }}>{y}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
});
// Editable dividend-growth-rate input cell (Quality Score table, Income page).
// Hoisted to top level — was previously defined inside Income's render body and
// used as a JSX component, forcing a full unmount/remount (and losing focus
// mid-edit) on every re-render of the parent.
export function DgIn({
  q,
  field,
  updQ,
}: {
  q: QualityItem;
  field: 'g1' | 'g3' | 'g5' | 'g10';
  updQ: (t: string, field: string, v: number | null) => void;
}) {
  const DIVGR_THR = [0, 0.03, 0.05, 0.08];
  const v = q[field];
  const { bg, fg } = gc(v, DIVGR_THR);
  return (
    <td>
      <input
        className={"ed" + (q.auto?.includes(field) ? " ed-auto" : "")}
        readOnly={q.auto?.includes(field)}
        disabled={q.auto?.includes(field)}
        tabIndex={q.auto?.includes(field) ? -1 : undefined}
        title={q.auto?.includes(field) ? "Automático: calculado a partir dos dados da tese" : undefined}
        style={{
          width: 64,
          background: v != null ? bg : undefined,
          color: v != null ? fg : undefined,
          borderColor: v != null ? `color-mix(in srgb, ${fg} 27%, transparent)` : undefined,
        }}
        defaultValue={v != null ? (v * 100).toFixed(2) : ""}
        placeholder="—"
        onBlur={(e) => updQ(q.t, field, e.target.value === "" ? null : parseFloat(e.target.value) / 100)}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
      />
    </td>
  );
}
// Renders one currency-group section (USD/EUR+ETF) of the "Rendimento por Ano" table.
// Hoisted to top level for the same reason as DgIn above.
export function TableSection({
  grp,
  tots,
  sm,
  label,
  headerBg,
  qualMap: qm,
  displayYears,
  income,
  upd,
  rowTotal,
}: {
  grp: Position[];
  tots: Record<string, number>;
  sm: string;
  label: string;
  headerBg: string;
  qualMap: QualMap;
  displayYears: number[];
  income: IncomeMap | null | undefined;
  upd: (t: string, y: number, v: string) => void;
  rowTotal: (t: string) => number;
}) {
  const sorted = grp; // pre-sorted by caller via useMemo
  const labelColor = sm === "$" ? "var(--blue)" : "var(--green)";
  return (
    <tbody>
      <tr style={{ background: headerBg }}>
        <td
          colSpan={displayYears.length + 3}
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
      {sorted.map((p) => {
        const rt = rowTotal(p.t);
        return (
          <tr key={p.t}>
            <td>
              <TickerLink t={p.t} className="font-semibold" />
            </td>
            {(() => {
              const q = getQual(qm, p.t);
              const dy = q?.dy || 0;
              const est = dy > 0 ? dy * p.n * p.cv : 0;
              if (!est) return <td className="text-[var(--muted)]">—</td>;
              return <td className="mono-sm-italic">{sm + fn(est)}</td>;
            })()}
            {displayYears.map((y) => {
              const val = getIncomeYear(income, p.t, y);
              return (
                <td key={y}>
                  <input
                    className="ed"
                    style={{ color: y === CUR_YEAR ? "var(--gold)" : "var(--text)", width: 68 }}
                    defaultValue={val > 0 ? val.toFixed(2) : ""}
                    placeholder="—"
                    onBlur={(e) => upd(p.t, y, e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  />
                </td>
              );
            })}
            <td className="font-bold text-[var(--green)]">{rt > 0 ? sm + fn(rt) : "—"}</td>
          </tr>
        );
      })}
      <tr className="bg-[var(--s2)]">
        <td>
          <span style={{ fontWeight: 600, color: labelColor, fontSize: 13 }}>
            {sm === "$" ? "$ TOTAL" : "€ TOTAL"}
          </span>
        </td>
        {(() => {
          const est = grp.reduce((s, p) => {
            const q = getQual(qm, p.t);
            const dy = q?.dy || 0;
            return s + dy * p.n * p.cv;
          }, 0);
          return <td className="mono-sm-italic">{est > 0 ? sm + fn(est) : "—"}</td>;
        })()}
        {displayYears.map((y) => (
          <td
            key={y}
            style={{ fontWeight: 600, fontSize: 13, color: y === CUR_YEAR ? "var(--gold)" : "var(--text)" }}
          >
            {tots[y] > 0 ? sm + fn(tots[y]) : "—"}
          </td>
        ))}
        <td className="font-bold text-[var(--green)]">{sm + fn(tots.total)}</td>
      </tr>
    </tbody>
  );
}
