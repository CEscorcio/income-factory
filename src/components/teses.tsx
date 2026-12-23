import { dividendRows } from '../lib/thesisData';
import { useState } from 'react';
import type { CSSProperties, ReactNode } from 'react';
import type { Thesis, ThesisDividendYear, ThesisFinancialRow, ThesisScoreItem, ThesisSwotItem } from '../types';
import { Shdr } from './ui';

// ── Teses de Investimento ──────────────────────────────────────────────────
// Thesis scorecard ("x / max" strings), coloured like the Quality Score legend:
// ≥80% green · ≥60% blue · ≥40% yellow · ≥20% orange · below red.
export function parseScore(text: unknown): { v: number; max: number; r: number } | null {
  const m = /^\s*(-?[\d.,]+)\s*\/\s*([\d.,]+)/.exec(String(text || ""));
  if (!m) return null;
  const v = parseFloat(m[1].replace(",", ".")),
    max = parseFloat(m[2].replace(",", "."));
  return Number.isFinite(v) && max > 0 ? { v, max, r: Math.max(0, Math.min(1, v / max)) } : null;
}
export function scoreTone(r: number): string {
  return r >= 0.8
    ? "var(--green)"
    : r >= 0.6
      ? "var(--blue)"
      : r >= 0.4
        ? "var(--tier-ok)"
        : r >= 0.2
          ? "var(--tier-warn)"
          : "var(--red)";
}
// Financial Quality rows, laid out like the Scorecard: muted metric names, mono values,
// thin row dividers; the latest year is in bold.
export function TesesFinancials({
  years,
  rows,
}: {
  years?: string[] | null;
  rows?: ThesisFinancialRow[] | null;
}) {
  if (!rows || !rows.length) return null;
  const n = Math.max(...rows.map((r) => (r.values || []).length), (years || []).length, 1);
  const cols = Array.from({ length: n }, (_, i) => (years || [])[i] || "—");
  const grid = {
    display: "grid",
    gridTemplateColumns: "minmax(0,1fr) " + cols.map(() => "minmax(64px,auto)").join(" "),
    gap: 12,
    alignItems: "center",
  };
  const small = {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: ".08em",
    textTransform: "uppercase",
    color: "var(--muted)",
  };
  return (
    // Many year columns scroll inside the card instead of widening the page.
    <div style={{ marginTop: 8, overflowX: "auto" }}>
      <div style={{ ...grid, paddingBottom: 6, borderBottom: "1px dashed var(--border)" }}>
        <span style={small}>Métrica</span>
        {cols.map((y, i) => (
          <span key={i} style={{ ...small, fontFamily: "var(--mono)", textAlign: "right" }}>
            {y}
          </span>
        ))}
      </div>
      {rows.map((r, i) => (
        <div key={i} style={{ ...grid, padding: "4px 0", borderBottom: "1px solid var(--s2)", fontSize: 13 }}>
          <span
            style={{
              color: "var(--muted)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
            title={r.metric}
          >
            {r.metric}
          </span>
          {cols.map((_, j) => (
            <span
              key={j}
              style={{
                textAlign: "right",
                fontFamily: "var(--mono)",
                fontWeight: j === n - 1 ? 700 : 400,
                color: j === n - 1 ? "var(--text)" : "var(--muted)",
                whiteSpace: "nowrap",
              }}
            >
              {(r.values || [])[j] ?? "—"}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}
export function TesesScorecard({
  items,
  total,
}: {
  items?: ThesisScoreItem[] | null;
  total?: string | number | null;
}) {
  if (!items || !items.length) return null;
  const tot = parseScore(total);
  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px dashed var(--border)" }}>
      <div
        style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 6 }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: ".06em",
            textTransform: "uppercase",
            color: "var(--muted)",
          }}
        >
          Scorecard
        </span>
        {total && (
          <span
            style={{
              fontSize: 14,
              fontWeight: 800,
              fontFamily: "var(--mono)",
              color: tot ? scoreTone(tot.r) : "var(--text)",
            }}
          >
            {total}
          </span>
        )}
      </div>
      {items.map((it, i) => {
        const sc = parseScore(it.score);
        const col = sc ? scoreTone(sc.r) : "var(--muted)";
        return (
          <div
            key={i}
            style={{
              display: "grid",
              gridTemplateColumns: "minmax(0,1fr) 70px 72px",
              gap: 8,
              alignItems: "center",
              padding: "4px 0",
              borderBottom: "1px solid var(--s2)",
              fontSize: 13,
            }}
          >
            <span
              style={{
                color: "var(--muted)",
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
              title={it.metric}
            >
              {it.metric}
            </span>
            <div style={{ height: 5, background: "var(--s2)", borderRadius: 3, overflow: "hidden" }}>
              {sc && (
                <div style={{ height: "100%", width: sc.r * 100 + "%", background: col, borderRadius: 3 }} />
              )}
            </div>
            <span
              style={{
                textAlign: "right",
                fontWeight: 700,
                fontFamily: "var(--mono)",
                color: col,
                whiteSpace: "nowrap",
              }}
            >
              {it.score || "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}
// ── SWOT (thesis.swot = { strengths, weaknesses, opportunities, threats }: 4 × {title, note}) ──
export type SwotKey = 'strengths' | 'weaknesses' | 'opportunities' | 'threats';
export const SWOT_Q: Record<SwotKey, { label: string; letter: string; col: string; sub: string }> = {
  strengths: { label: "Forças", letter: "S", col: "var(--green)", sub: "Interna · útil" },
  weaknesses: { label: "Fraquezas", letter: "W", col: "var(--tier-warn)", sub: "Interna · prejudicial" },
  opportunities: { label: "Oportunidades", letter: "O", col: "var(--proj)", sub: "Externa · útil" },
  threats: { label: "Ameaças", letter: "T", col: "var(--red)", sub: "Externa · prejudicial" },
};
export function TesesSwot({ swot }: { swot?: Partial<Record<string, (ThesisSwotItem | string)[] | undefined>> | null }) {
  if (
    !swot ||
    !["strengths", "weaknesses", "opportunities", "threats"].some((k) => (swot[k] || []).length)
  )
    return null;
  const item = (it: ThesisSwotItem | string, i: number) => {
    const title = typeof it === "string" ? it : it?.title;
    const note = typeof it === "string" ? null : it?.note;
    return (
      <div key={i} className="swot-item">
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.3, color: "var(--text)" }}>{title}</div>
          {note && (
            <div style={{ fontSize: 12, lineHeight: 1.4, marginTop: 2, color: "var(--muted)" }}>{note}</div>
          )}
        </div>
      </div>
    );
  };
  const quad = (k: SwotKey) => {
    const q = SWOT_Q[k];
    const items = (swot[k] || []).slice(0, 4);
    return (
      <div key={k} className="swot-q" style={{ "--q": q.col } as CSSProperties}>
        <div className="swot-q-head">
          <span className="swot-badge">{q.letter}</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div
              style={{
                fontSize: 13,
                fontWeight: 700,
                letterSpacing: ".06em",
                textTransform: "uppercase",
                color: q.col,
              }}
            >
              {q.label}
            </div>
            <div style={{ fontSize: 11, color: "var(--muted)" }}>{q.sub}</div>
          </div>
          <span className="mono-xs-muted">{items.length}</span>
        </div>
        {items.length ? (
          <div className="swot-items">{items.map(item)}</div>
        ) : (
          <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic" }}>Sem dados</div>
        )}
      </div>
    );
  };
  return (
    <div className="card mb-4">
      <Shdr title="Análise SWOT" hint="Forças e fraquezas: internas · oportunidades e ameaças: externas" />
      <div className="swot" style={{ marginTop: 4 }}>
        {quad("strengths")}
        {quad("weaknesses")}
        {quad("opportunities")}
        {quad("threats")}
      </div>
    </div>
  );
}
// Thesis text as bullet points: an array is used as is; a string is split into paragraphs,
// then into sentences (a full stop, ! or ? followed by a space and a capital letter).
export function thesisPoints(text: unknown): string[] {
  if (Array.isArray(text)) return text.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim());
  if (typeof text !== "string") return [];
  // A piece ending in an initial ("T.") or a common abbreviation is joined to the next one.
  const noBreak = /(?:^|\s)(?:[A-Z]|p\.ex|ex|aprox|vs|Inc|Co|Corp|Sr|Sra|Dr|n\.º|nº)\.$/i;
  return text
    .split(/\n+/)
    .flatMap((par) =>
      par.split(/(?<=[.!?])\s+(?=[A-ZÀ-Ý"“(])/).reduce<string[]>((acc, piece) => {
        if (acc.length && noBreak.test(acc[acc.length - 1])) acc[acc.length - 1] += " " + piece;
        else acc.push(piece);
        return acc;
      }, []),
    )
    .map((x) => x.trim())
    .filter(Boolean);
}
// Bullet list for the thesis sections. A point that starts with "Label: " shows the label in bold.
export function TesesList(items: unknown[] | null | undefined, color?: string) {
  if (!items || !items.length)
    return (
      <div style={{ fontSize: 12, color: "var(--muted)", fontStyle: "italic", padding: "4px 0" }}>
        Sem dados
      </div>
    );
  return (
    <ul className="tese-list">
      {items.map((it, i) => {
        const m = typeof it === "string" && /^([^:.]{3,60}):\s+(.+)$/s.exec(it);
        return (
          <li key={i} style={{ color: color || "var(--text)" }}>
            <span className="tese-dot" style={{ background: color || "var(--accent)" }} />
            <span>
              {m ? (
                <>
                  <strong>{m[1] + ":"}</strong>
                  {" " + m[2]}
                </>
              ) : (
                (it as ReactNode)
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
// ── Teses: cartão "Dividends" (histórico anual FY: DPS, yield, payout) ──────────────
// Data: <TICKER>.dividends.history gives DPS; yield and payout come from fundamentals.history (the page merges them with dividendRows).
type DivKey = 'dps' | 'yield' | 'payout';
export function TesesDividends({
  data,
}: {
  data?: { currency?: string; periodLabel?: string; basis?: 'fiscal' | 'payment'; source?: string; history?: ThesisDividendYear[] } | null;
}) {
  // All three series side by side per year. Each one is scaled to its own maximum,
  // since DPS (currency) and yield/payout (%) have different units.
  const [hidden, setHidden] = useState<Partial<Record<DivKey, boolean>>>({});
  const hist = (Array.isArray(data?.history) ? data.history : [])
    .filter((r: ThesisDividendYear) => r && Number.isFinite(r.year))
    .sort((a: ThesisDividendYear, b: ThesisDividendYear) => a.year - b.year);
  if (!hist.length) return null;
  const dd = data!;
  const cur =
    !dd.currency || dd.currency === "USD" ? "$" : dd.currency === "EUR" ? "€" : dd.currency + " ";
  const per = dd.periodLabel || "FY"; // 'FY' (exercício) por defeito; ex.: 'Ano de pagamento'
  const M: Record<DivKey, { label: string; short: string; col: string; fmt: (v: number) => string }> = {
    dps: {
      label: "Dividendo por acção",
      short: "DPS",
      col: "var(--green)",
      fmt: (v: number) => cur + (Math.abs(v * 100 - Math.round(v * 100)) > 1e-6 ? v.toFixed(3) : v.toFixed(2)),
    },
    yield: {
      label: "Dividend yield",
      short: "Yield",
      col: "#60a5fa",
      fmt: (v) => (v * 100).toFixed(2).replace(".", ",") + "%",
    },
    payout: {
      label: "Payout ratio",
      short: "Payout",
      col: "var(--tier-ok)",
      fmt: (v) => (v * 100).toFixed(2).replace(".", ",") + "%",
    },
  };
  const KEYS: DivKey[] = ["dps", "yield", "payout"];
  const val = (r: ThesisDividendYear, k: DivKey): number | null => {
    const v = r[k];
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  const shown = KEYS.filter((k) => !hidden[k] && hist.some((r) => val(r, k) != null));
  const maxOf = Object.fromEntries(
    KEYS.map((k) => [k, Math.max(0, ...hist.map((r) => val(r, k) ?? 0)) || 1]),
  );
  const CH = 140;
  const fm = (k: DivKey, r: ThesisDividendYear) => {
    const v = val(r, k);
    return v != null ? M[k].fmt(v) : "—";
  };
  const tip = (r: ThesisDividendYear, i: number) => {
    const prev = hist[i - 1];
    const g =
      i > 0 && typeof r.dps === "number" && Number.isFinite(r.dps) && prev && prev.dps != null && prev.dps > 0
        ? " (" +
          (r.dps / prev.dps - 1 >= 0 ? "+" : "") +
          ((r.dps / prev.dps - 1) * 100).toFixed(1).replace(".", ",") +
          "% vs " +
          prev.year +
          ")"
        : "";
    return (
      per +
      " " +
      r.year +
      " · DPS " +
      fm("dps", r) +
      g +
      " · Yield " +
      fm("yield", r) +
      " · Payout " +
      fm("payout", r)
    );
  };
  const dot = (col: string) => (
    <span
      style={{
        display: "inline-block",
        width: 9,
        height: 9,
        borderRadius: 3,
        background: col,
        marginRight: 6,
        flexShrink: 0,
      }}
    />
  );
  const legend = (k: DivKey) => (
    <button
      key={k}
      onClick={() => setHidden((x) => ({ ...x, [k]: !x[k] }))}
      title={hidden[k] ? "Mostrar" : "Esconder"}
      style={{
        display: "flex",
        alignItems: "center",
        padding: "5px 10px",
        borderRadius: 8,
        border: "1px solid var(--border)",
        fontSize: 12,
        fontWeight: 600,
        cursor: "pointer",
        background: hidden[k] ? "transparent" : "var(--surface)",
        color: hidden[k] ? "var(--muted)" : "var(--text)",
        opacity: hidden[k] ? 0.55 : 1,
      }}
    >
      {dot(M[k].col)}
      {M[k].short}
    </button>
  );
  return (
    <div className="card mb-4">
      <Shdr
        title="Dividends"
        hint={
          per +
          " · " +
          (dd.currency || "USD") +
          (dd.basis === "fiscal" ? " · por ano fiscal" : dd.basis === "payment" ? " · por ano de pagamento" : "") +
          (dd.source ? " · " + dd.source : "")
        }
      />
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          margin: "10px 0 6px",
        }}
      >
        <div style={{ fontSize: 12, color: "var(--muted)" }}>
          {"DPS, yield e payout · " +
            hist[0].year +
            "–" +
            hist[hist.length - 1].year +
            " · cada métrica na sua escala"}
        </div>
        <div
          style={{
            display: "flex",
            gap: 4,
            padding: 3,
            background: "var(--s2)",
            border: "1px solid var(--border)",
            borderRadius: 10,
          }}
        >
          {KEYS.map(legend)}
        </div>
      </div>
      <div style={{ overflowX: "auto" }}>
        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            gap: 10,
            height: CH + 44,
            minWidth: hist.length * Math.max(36, shown.length * 16 + 12),
            paddingTop: 4,
          }}
        >
          {hist.map((r, i) => {
            const last = i === hist.length - 1;
            return (
              <div
                key={r.year}
                title={tip(r, i)}
                style={{
                  flex: 1,
                  minWidth: Math.max(30, shown.length * 14),
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  justifyContent: "flex-end",
                  gap: 4,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    alignItems: "flex-end",
                    justifyContent: "center",
                    gap: 2,
                    width: "100%",
                    height: CH + 16,
                  }}
                >
                  {shown.map((k) => {
                    const v = Number.isFinite(r[k]) ? r[k] : null;
                    return (
                      <div
                        key={k}
                        title={M[k].label + " " + r.year + ": " + fm(k, r)}
                        style={{
                          flex: 1,
                          maxWidth: 16,
                          display: "flex",
                          flexDirection: "column",
                          alignItems: "center",
                          justifyContent: "flex-end",
                          height: "100%",
                        }}
                      >
                        <div
                          style={{
                            width: "100%",
                            height: v == null ? 0 : Math.max(3, Math.round((v / maxOf[k]) * CH)),
                            background: M[k].col,
                            opacity: last ? 1 : 0.75,
                            borderRadius: "3px 3px 0 0",
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
                <div
                  style={{
                    fontSize: 12,
                    color: last ? "var(--text)" : "var(--muted)",
                    fontWeight: last ? 700 : 400,
                  }}
                >
                  {r.year}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <div className="card-table overflow-x-auto" style={{ marginTop: 14 }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr>
              <th className="text-left">{per}</th>
              {hist.map((r) => (
                <th key={r.year} className="text-right">
                  {r.year}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {KEYS.map((k) => (
              <tr key={k}>
                <td className="text-left" style={{ whiteSpace: "nowrap", color: "var(--muted)" }}>
                  <span style={{ display: "inline-flex", alignItems: "center" }}>
                    {dot(M[k].col)}
                    {M[k].label}
                  </span>
                </td>
                {hist.map((r) => (
                  <td
                    key={r.year}
                    className="text-right"
                    style={{
                      fontFamily: "var(--mono)",
                      color: Number.isFinite(r[k]) ? M[k].col : "var(--muted)",
                    }}
                  >
                    {fm(k, r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
// Teses for a distributing ETF: amount paid per year, yield and growth versus the previous year.
// Data: theses.<TICKER>.dividends = {currency, source, history:[{year,dps,partial?}]}; yield from fundamentals.history.dividendYield.
export function TesesEtf({ t, ticker }: { t: Thesis; ticker: string }) {
  const d: NonNullable<Thesis['dividends']> = t.dividends || {};
  const cur = d.currency === "USD" ? "$" : d.currency === "GBp" ? "p" : "€";
  const hist = dividendRows(t).filter((r): r is ThesisDividendYear & { dps: number } => typeof r.dps === 'number' && Number.isFinite(r.dps)).sort((a, b) => a.year - b.year);
  const rows = hist
    .map((r, i) => {
      const prev = hist[i - 1];
      const g = prev && !prev.partial && !r.partial && prev.dps > 0 ? r.dps / prev.dps - 1 : null;
      return { ...r, g };
    })
    .reverse();
  const full = hist.filter((r) => !r.partial);
  const cagr = (n: number) => {
    if (full.length < n + 1) return null;
    const a = full[full.length - 1 - n],
      b = full[full.length - 1];
    return a.dps > 0 ? Math.pow(b.dps / a.dps, 1 / n) - 1 : null;
  };
  const pct = (v: number | null | undefined) => (v == null ? "—" : (v >= 0 ? "+" : "") + (v * 100).toFixed(1).replace(".", ",") + "%");
  const col = (v: number | null | undefined) => (v == null ? "var(--muted)" : v >= 0 ? "var(--green)" : "var(--red)");
  const th = {
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: ".06em",
    textTransform: "uppercase",
    color: "var(--muted)",
    padding: "0 0 8px",
    borderBottom: "1px solid var(--border)",
  };
  const td = {
    padding: "8px 0",
    borderBottom: "1px solid var(--s2)",
    fontFamily: "var(--mono)",
    fontSize: 13,
  };
  return (
    <div className="card">
      <Shdr title={(t.name ? t.name + " — " : "") + ticker} hint={d.source || null} />
      {!rows.length ? (
        <div style={{ color: "var(--muted)", fontSize: 13 }}>Sem distribuições registadas.</div>
      ) : (
        <div>
          <div
            style={{
              display: "flex",
              gap: 24,
              flexWrap: "wrap",
              margin: "4px 0 14px",
              fontSize: 13,
              color: "var(--muted)",
            }}
          >
            {(
              [
                [3, "3 anos"],
                [5, "5 anos"],
              ] as const
            ).map(([n, l]) => (
              <span key={n}>
                {"Crescimento médio " + l + ": "}
                <b style={{ color: col(cagr(n)) }}>{pct(cagr(n))}</b>
              </span>
            ))}
          </div>
          <div
            style={{ display: "grid", gridTemplateColumns: "auto 1fr 1fr 1fr", columnGap: 24, maxWidth: 640 }}
          >
            <div style={th}>Ano</div>
            <div style={{ ...th, textAlign: "right" }}>Valor pago</div>
            <div style={{ ...th, textAlign: "right" }}>Yield</div>
            <div style={{ ...th, textAlign: "right" }}>Crescimento</div>
            {rows.flatMap((r) => [
              <div key={r.year + "y"} style={{ ...td, fontFamily: "inherit", fontWeight: 700 }}>
                {r.year}
                {r.partial && (
                  <span style={{ fontWeight: 400, color: "var(--muted)", marginLeft: 6, fontSize: 12 }}>
                    (parcial)
                  </span>
                )}
              </div>,
              <div key={r.year + "d"} style={{ ...td, textAlign: "right", color: "var(--text)" }}>
                {cur + r.dps.toFixed(2)}
              </div>,
              <div key={r.year + "r"} style={{ ...td, textAlign: "right", color: "var(--muted)" }}>
                {r.yield != null && Number.isFinite(r.yield) ? (r.yield * 100).toFixed(2).replace(".", ",") + "%" : "—"}
              </div>,
              <div key={r.year + "g"} style={{ ...td, textAlign: "right", fontWeight: 700, color: col(r.g) }}>
                {pct(r.g)}
              </div>,
            ])}
          </div>
        </div>
      )}
    </div>
  );
}
