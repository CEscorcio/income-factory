import type { ReactNode } from 'react';
import type { Config, Position } from '../types';
import type { QualMap } from '../lib/portfolio';
import { useState, useMemo } from 'react';
import { Shdr } from './ui';
import { computeDonutSlices } from '../lib/charts';
import { cx } from '../lib/fifo';
import { isBond } from '../lib/assets';
import { CHART_PALETTE, getQual } from '../lib/portfolio';

// ── Portfolio Distribution: layout partilhado (donut + legenda em lista) ──────────
export function fmtK(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
  if (a >= 1e4) return Math.round(v / 1000) + "k";
  if (a >= 1e3) return (v / 1000).toFixed(1).replace(/\.0$/, "") + "k";
  return String(Math.round(v));
}
// items: [{key,label,val,col,sub?,subCol?}]
export interface DistItem {
  key: string;
  label: string;
  val: number;
  col: string;
  sub?: string;
  subCol?: string;
}
export function DistPanel({
  items,
  totalLabel,
  footer,
  emptyText,
}: {
  items: DistItem[];
  totalLabel?: string;
  footer?: ReactNode;
  emptyText?: string;
}) {
  const [hov, setHov] = useState<string | null>(null);
  const CX = 100,
    CY = 100,
    R = 86,
    ri = 56;
  const slices = computeDonutSlices(
    items.filter((x) => x.val > 0),
    CX,
    CY,
    R,
    ri,
  );
  if (!slices.length)
    return (
      <div style={{ color: "var(--muted)", fontSize: 13, padding: 16, textAlign: "center" }}>
        {emptyText || "Sem dados."}
      </div>
    );
  const total = slices.reduce((a, x) => a + x.val, 0);
  const hi = hov != null ? slices.find((x) => x.key === hov) : null;
  const cut = (t: string, n: number) => (t.length > n ? t.slice(0, n - 1) + "…" : t);
  return (
    <div
      style={{ display: "flex", flexDirection: "column", justifyContent: "space-evenly", gap: 20, flex: 1 }}
    >
      <div style={{ display: "flex", justifyContent: "center" }}>
        <svg viewBox="0 0 200 200" style={{ width: "100%", maxWidth: 230, height: "auto" }}>
          {slices.map((sl) => (
            <path
              key={sl.key}
              d={sl.d}
              fill={sl.col}
              opacity={hov != null && hov !== sl.key ? 0.25 : 1}
              className="cursor-pointer transition-opacity duration-150"
              onMouseEnter={() => setHov(sl.key)}
              onMouseLeave={() => setHov(null)}
            />
          ))}
          <text x={CX} y={CY - 14} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--muted)">
            {hi ? cut(hi.label, 18) : totalLabel || "Total"}
          </text>
          <text
            x={CX}
            y={CY + 9}
            textAnchor="middle"
            fontSize={22}
            fontWeight={700}
            fill={hi ? hi.col : "var(--text)"}
          >
            {hi ? (hi.pct * 100).toFixed(1).replace(".", ",") + "%" : "€" + fmtK(total)}
          </text>
          <text x={CX} y={CY + 26} textAnchor="middle" fontSize={10} fill="var(--muted)">
            {hi ? "€" + fmtK(hi.val) : slices.length + (slices.length === 1 ? " categoria" : " categorias")}
          </text>
        </svg>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
        {slices.map((sl) => (
          <div
            key={sl.key}
            onMouseEnter={() => setHov(sl.key)}
            onMouseLeave={() => setHov(null)}
            style={{
              padding: "7px 8px 6px",
              borderRadius: 8,
              cursor: "pointer",
              background: hov === sl.key ? "var(--s2)" : "transparent",
              opacity: hov != null && hov !== sl.key ? 0.45 : 1,
              transition: "opacity .15s, background .15s",
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "10px minmax(0,1fr) auto auto",
                alignItems: "center",
                columnGap: 10,
              }}
            >
              <span style={{ width: 8, height: 8, borderRadius: "50%", background: sl.col }} />
              <div style={{ minWidth: 0 }}>
                <div
                  title={sl.label}
                  style={{
                    fontSize: 13,
                    fontWeight: 600,
                    color: "var(--text)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {sl.label}
                </div>
                {sl.sub && (
                  <div style={{ fontSize: 12, color: sl.subCol || "var(--muted)", marginTop: 1 }}>
                    {sl.sub}
                  </div>
                )}
              </div>
              <span
                style={{
                  fontSize: 13,
                  fontWeight: 700,
                  fontFamily: "var(--mono)",
                  color: sl.col,
                  minWidth: 46,
                  textAlign: "right",
                }}
              >
                {(sl.pct * 100).toFixed(1).replace(".", ",") + "%"}
              </span>
              <span
                style={{
                  fontSize: 12,
                  fontFamily: "var(--mono)",
                  color: "var(--muted)",
                  minWidth: 42,
                  textAlign: "right",
                }}
              >
                {"€" + fmtK(sl.val)}
              </span>
            </div>
            <div
              style={{
                height: 3,
                borderRadius: 2,
                background: "rgba(148,163,184,.15)",
                marginTop: 6,
                overflow: "hidden",
              }}
            >
              <div
                style={{
                  width: Math.max(2, sl.pct * 100) + "%",
                  height: "100%",
                  background: sl.col,
                  borderRadius: 2,
                }}
              />
            </div>
          </div>
        ))}
      </div>
      {footer || null}
    </div>
  );
}
export const plSub = (pl: number) => ({
  sub: (pl >= 0 ? "+" : "−") + "€" + fmtK(Math.abs(pl)) + " P&L",
  subCol: pl >= 0 ? "var(--green)" : "var(--red)",
});
export function AssetAllocationPie({ pos, qualMap }: { pos: Position[]; qualMap: QualMap; cfg?: Config | null }) {
  const a = pos.reduce(
    (acc, p) => {
      const c = cx(p, getQual(qualMap, p.t)?.dy);
      if (isBond(p)) {
        acc.valBond += c.val;
        acc.plBond += c.pl;
      } else if (p.cat === "USD") {
        acc.valUSD += c.val;
        acc.plUSD += c.pl;
      } else if (p.cat === "EUR") {
        acc.valEUR += c.val;
        acc.plEUR += c.pl;
      } else if (p.sec === "ETF - Equity") {
        acc.valEq += c.val;
        acc.plEq += c.pl;
      } else {
        acc.valBo += c.val;
        acc.plBo += c.pl;
      }
      return acc;
    },
    { valUSD: 0, valEUR: 0, valEq: 0, valBo: 0, valBond: 0, plUSD: 0, plEUR: 0, plEq: 0, plBo: 0, plBond: 0 },
  );
  const items = [
    { key: "usd", label: "Acções USD", val: a.valUSD, col: "var(--blue)", ...plSub(a.plUSD) },
    { key: "eur", label: "Acções EUR", val: a.valEUR, col: "var(--green)", ...plSub(a.plEUR) },
    { key: "eq", label: "ETF Equity", val: a.valEq, col: "#6366f1", ...plSub(a.plEq) },
    { key: "bo", label: "ETF Bonds", val: a.valBo, col: "#8b5cf6", ...plSub(a.plBo) },
    ...(a.valBond > 0 ? [{ key: "bond", label: "Bonds", val: a.valBond, col: "var(--tier-ok)", ...plSub(a.plBond) }] : []),
  ];
  return <DistPanel items={items} totalLabel="Carteira" />;
}
export function CurrencyAllocationPie({ pos, qualMap }: { pos: Position[]; qualMap: QualMap; cfg?: Config | null }) {
  const a = pos.reduce(
    (acc, p) => {
      const c = cx(p, getQual(qualMap, p.t)?.dy);
      if (p.cat === "USD") {
        acc.vUSD += c.val;
        acc.pUSD += c.pl;
      } else {
        acc.vEUR += c.val;
        acc.pEUR += c.pl;
      }
      return acc;
    },
    { vUSD: 0, vEUR: 0, pUSD: 0, pEUR: 0 },
  );
  const items = [
    { key: "USD", label: "USD", val: a.vUSD, col: "var(--blue)", ...plSub(a.pUSD) },
    { key: "EUR", label: "EUR", val: a.vEUR, col: "var(--green)", ...plSub(a.pEUR) },
  ];
  return <DistPanel items={items} totalLabel="Carteira" />;
}
export function CountryPie({ pos, cfg }: { pos: Position[]; cfg?: Config | null }) {
  const items = useMemo(() => {
    const NAMES: Record<string, string> = {
      "🇺🇸": "EUA",
      "🇬🇧": "Reino Unido",
      "🇳🇱": "Países Baixos",
      "🇵🇹": "Portugal",
      "🇫🇷": "França",
      "🇩🇪": "Alemanha",
      "🇩🇰": "Dinamarca",
      "🇪🇸": "Espanha",
      "🇮🇪": "Irlanda",
      "🇱🇺": "Luxemburgo",
      "🌐": "Outros",
    };
    const byC = pos.reduce<Record<string, number>>((acc, p) => {
      const f = p.country || (cfg?.posCountry || {})[p.t] || "🌐";
      acc[f] = (acc[f] || 0) + p.n * p.cv;
      return acc;
    }, {});
    return Object.entries(byC)
      .sort((x, y) => y[1] - x[1])
      .map(([flag, val], i) => ({
        key: flag,
        label: (flag + " " + (NAMES[flag] || "")).trim(),
        val,
        col: CHART_PALETTE[i % CHART_PALETTE.length],
      }));
  }, [pos, cfg]);
  return <DistPanel items={items} totalLabel="Carteira" />;
}
export function SectorPie({ pos, qualMap }: { pos: Position[]; qualMap: QualMap; cfg?: Config | null }) {
  const items = useMemo(() => {
    const SEC_COL: Record<string, string> = {
      "Consumer Staples": "var(--green)",
      Financials: "#2563eb",
      "Real Estate": "var(--tier-ok)",
      Healthcare: "#a855f7",
      Energy: "#f97316",
      Industrials: "#06b6d4",
      Utilities: "#8b5cf6",
      "ETF - Equity": "#14b8a6",
      "ETF - Bonds": "#84cc16",
      Materials: "#ec4899",
      Technology: "var(--blue)",
      Other: "var(--muted)",
    };
    const FALLBACK = ["#06b6d4", "#f97316", "#a855f7", "var(--red)", "#22c55e", "var(--tier-ok)"];
    const bySec = pos.reduce<Record<string, number>>((acc, p) => {
      const sec = p.sec || getQual(qualMap, p.t)?.sec || "Other";
      acc[sec] = (acc[sec] || 0) + p.n * p.cv;
      return acc;
    }, {});
    return Object.entries(bySec)
      .sort((x, y) => y[1] - x[1])
      .map(([sec, val], i) => ({
        key: sec,
        label: sec,
        val,
        col: SEC_COL[sec] || FALLBACK[i % FALLBACK.length],
      }));
  }, [pos, qualMap]);
  return <DistPanel items={items} totalLabel="Carteira" />;
}
export function StockEtfPie({ pos, qualMap }: { pos: Position[]; qualMap: QualMap; cfg?: Config | null }) {
  const a = pos.reduce(
    (acc, p) => {
      const c = cx(p, getQual(qualMap, p.t)?.dy);
      if (isBond(p)) {
        acc.vBond += c.val;
        acc.pBond += c.pl;
      } else if (p.cat === "ETF") {
        acc.vEtf += c.val;
        acc.pEtf += c.pl;
      } else {
        acc.vSt += c.val;
        acc.pSt += c.pl;
      }
      return acc;
    },
    { vSt: 0, vEtf: 0, vBond: 0, pSt: 0, pEtf: 0, pBond: 0 },
  );
  const items = [
    { key: "stocks", label: "Acções", val: a.vSt, col: "var(--blue)", ...plSub(a.pSt) },
    { key: "etfs", label: "ETFs", val: a.vEtf, col: "#8b5cf6", ...plSub(a.pEtf) },
    ...(a.vBond > 0 ? [{ key: "bonds", label: "Bonds", val: a.vBond, col: "var(--tier-ok)", ...plSub(a.pBond) }] : []),
  ];
  return <DistPanel items={items} totalLabel="Carteira" />;
}
export function DividendosEstPorPosicaoPie({
  pos,
  qualMap,
  cfg,
  standalone = false,
}: {
  pos: Position[];
  qualMap: QualMap;
  cfg?: Config | null;
  standalone?: boolean;
}) {
  const [hov, setHov] = useState<string | null>(null);
  const fx = cfg?.fxEurUsd || 1.08;
  const items = useMemo(() => {
    return (pos || [])
      .map((p) => {
        const dy = getQual(qualMap, p.t)?.dy || 0;
        const estAnnual = dy * (p.n || 0) * (p.cv || 0); // estimated annual dividend, position's own currency
        const eur = p.cat === "USD" ? estAnnual / fx : estAnnual;
        return { t: p.t, v: eur };
      })
      .filter((x) => x.v > 0)
      .sort((a, b) => b.v - a.v);
  }, [pos, qualMap, fx]);
  if (!items.length)
    return <div className="text-[11px] text-[var(--muted)] mt-4">Sem dados de dividendos estimados</div>;
  const COLS = CHART_PALETTE;
  const CX = 120,
    CY = 120,
    R = 90,
    ri = 54;
  const slices = computeDonutSlices(
    items.map((x, i) => ({ ...x, val: x.v, col: COLS[i % COLS.length] })),
    CX,
    CY,
    R,
    ri,
  );
  return (
    <div
      className={standalone ? "card" : "mt-5 pt-5"}
      style={standalone ? undefined : { borderTop: "1px solid var(--border)" }}
    >
      <Shdr
        title="Dividendos Estimados por Posição"
        hint={items.length + " posições · anual, yield actual × posição"}
      />
      <div className="donut-wrap">
        <svg width={240} height={240} className="shrink-0">
          {slices.map((sl) => (
            <path
              key={sl.t}
              d={sl.d}
              fill={sl.col}
              opacity={hov && hov !== sl.t ? 0.25 : 1}
              className="cursor-pointer transition-opacity duration-150"
              onMouseEnter={() => setHov(sl.t)}
              onMouseLeave={() => setHov(null)}
            />
          ))}
          <text
            x={CX}
            y={CY - 8}
            textAnchor="middle"
            fontSize={hov ? 11 : 14}
            fontWeight={700}
            fill="var(--text)"
          >
            {hov || "Dividendos"}
          </text>
          <text
            x={CX}
            y={CY + 12}
            textAnchor="middle"
            fontSize={hov ? 16 : 11}
            fontWeight={700}
            fill="var(--green)"
          >
            {hov ? ((slices.find((s) => s.t === hov)?.pct ?? 0) * 100 || 0).toFixed(1).replace(".", ",") + "%" : "estimado"}
          </text>
        </svg>
        <div className="donut-legend">
          {slices.map((sl) => (
            <div
              key={sl.t}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 5,
                cursor: "pointer",
                opacity: hov && hov !== sl.t ? 0.3 : 1,
              }}
              onMouseEnter={() => setHov(sl.t)}
              onMouseLeave={() => setHov(null)}
            >
              <div style={{ width: 8, height: 8, borderRadius: 6, background: sl.col, flexShrink: 0 }} />
              <span style={{ fontSize: 12, color: "var(--muted)", whiteSpace: "nowrap" }}>
                {sl.t}{" "}
                <span style={{ color: sl.col, fontWeight: 700 }}>{(sl.pct * 100).toFixed(1).replace(".", ",") + "%"}</span>
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
// ── Alocação por Corretora ───────────────────────────────────────────────
// Each transaction may carry an optional `broker` string. Net shares per broker =
// buys − sells booked on that broker; anything not attributable goes to NO_BROKER.
export const NO_BROKER = "Sem corretora";
export const BROKER_COL: Record<string, string> = {
  xtb: "#ef4444",
  "interactive brokers": "#22c55e",
  "trade republic": "#64748b",
  degiro: "#a16207",
  "trading 212": "#0ea5e9",
  amundi: "#a855f7",
};
export function brokerSharesOf(p: Pick<Position, 'transactions' | 'n'>): { broker: string; shares: number }[] {
  const net: Record<string, number> = {};
  (p.transactions || []).forEach((tx) => {
    const b = (typeof tx.broker === "string" && tx.broker.trim()) || NO_BROKER;
    net[b] = (net[b] || 0) + (tx.type === "buy" ? tx.n : -tx.n);
  });
  const out = Object.entries(net)
    .map(([broker, shares]) => ({ broker, shares: Math.max(0, shares) }))
    .filter((x) => x.shares > 1e-9);
  const assigned = out.reduce((a, x) => a + x.shares, 0);
  const rest = (p.n || 0) - assigned;
  if (rest > 1e-6) {
    const e = out.find((x) => x.broker === NO_BROKER);
    if (e) e.shares += rest;
    else out.push({ broker: NO_BROKER, shares: rest });
  }
  return out;
}
export function BrokerPie({ pos, qualMap }: { pos: Position[]; qualMap: QualMap }) {
  const items = useMemo(() => {
    const acc: Record<string, { broker: string; val: number; count: number }> = {};
    pos.forEach((p) => {
      if (!(p.n > 0)) return;
      const c = cx(p, getQual(qualMap, p.t)?.dy);
      brokerSharesOf(p).forEach(({ broker, shares }) => {
        const x = acc[broker] || (acc[broker] = { broker, val: 0, count: 0 });
        x.val += (c.val * shares) / p.n;
        x.count += 1;
      });
    });
    const colOf = (b: string, i: number) =>
      b === NO_BROKER
        ? "var(--muted)"
        : BROKER_COL[b.toLowerCase()] || CHART_PALETTE[i % CHART_PALETTE.length];
    return Object.values(acc)
      .filter((x) => x.val > 0)
      .sort((x, y) => Number(x.broker === NO_BROKER) - Number(y.broker === NO_BROKER) || y.val - x.val)
      .map((x, i) => ({
        key: x.broker,
        label: x.broker,
        val: x.val,
        col: colOf(x.broker, i),
        sub: x.count + (x.count === 1 ? " posição" : " posições"),
      }));
  }, [pos, qualMap]);
  return <DistPanel items={items} totalLabel="Carteira" emptyText="Sem posições activas." />;
}
export const PORT_DIST_VIEWS = [
  { id: "asset", short: "Classe", title: "Asset Allocation" },
  { id: "stocketf", short: "Tipo", title: "Acções vs ETFs" },
  { id: "currency", short: "Moeda", title: "Currency Allocation" },
  { id: "country", short: "País", title: "Exposição por País" },
  { id: "sector", short: "Sector", title: "Concentração por Sector" },
  { id: "broker", short: "Corretora", title: "Alocação por Corretora" },
];
export function PortDistTabs({ pos, qualMap, cfg }: { pos: Position[]; qualMap: QualMap; cfg: Config }) {
  const [tab, setTab] = useState("asset");
  const view = PORT_DIST_VIEWS.find((v) => v.id === tab) || PORT_DIST_VIEWS[0];
  const btn = (v: (typeof PORT_DIST_VIEWS)[number]) => (
    <button
      key={v.id}
      role="tab"
      aria-selected={tab === v.id}
      title={v.title}
      onClick={() => setTab(v.id)}
      style={{
        flex: "1 1 auto",
        padding: "7px 3px",
        borderRadius: 8,
        border: "1px solid",
        fontSize: 11.5,
        fontWeight: 600,
        cursor: "pointer",
        textAlign: "center",
        whiteSpace: "nowrap",
        lineHeight: 1.2,
        background: tab === v.id ? "var(--surface)" : "transparent",
        borderColor: tab === v.id ? "var(--border)" : "transparent",
        color: tab === v.id ? "var(--text)" : "var(--muted)",
      }}
    >
      {v.short}
    </button>
  );
  return (
    <div style={{ display: "flex", flexDirection: "column", flex: 1 }}>
      <div
        role="tablist"
        style={{
          // All views on one line; scrolls sideways if the card is too narrow.
          display: "flex",
          gap: 4,
          padding: 4,
          overflowX: "auto",
          scrollbarWidth: "none",
          background: "var(--s2)",
          border: "1px solid var(--border)",
          borderRadius: 10,
          marginBottom: 18,
        }}
      >
        {PORT_DIST_VIEWS.map(btn)}
      </div>
      <Shdr title={view.title} />
      {tab === "asset" && <AssetAllocationPie pos={pos} qualMap={qualMap} />}
      {tab === "stocketf" && <StockEtfPie pos={pos} qualMap={qualMap} />}
      {tab === "currency" && <CurrencyAllocationPie pos={pos} qualMap={qualMap} cfg={cfg} />}
      {tab === "country" && <CountryPie pos={pos} cfg={cfg} />}
      {tab === "sector" && <SectorPie pos={pos} qualMap={qualMap} />}
      {tab === "broker" && <BrokerPie pos={pos} qualMap={qualMap} />}
    </div>
  );
}
