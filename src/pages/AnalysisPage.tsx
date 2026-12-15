import type { AnalysisInputs, AnalysisMethod, AnalysisRange, AnalysisType, AppData } from '../types';
import type { AnalysisResult, AnalysisState } from '../lib/analysis';
import { useState, useEffect, useMemo, type ReactNode } from 'react';
import { Shdr } from '../components/ui';
import {
  ANALYSIS_METHODS,
  ANALYSIS_METHOD_KEYS,
  ANALYSIS_TYPES,
  analysisCalc,
  analysisDcf,
  analysisDcfYears,
  analysisDefaults,
  analysisDividends,
  analysisMargins,
  analysisUseOf,
  analysisWarnings,
  buildAnalysisEntry,
  clampNum,
  isNum,
  thesisDividendHistory,
  thesisFcfHistory,
} from '../lib/analysis';
import type { HistPoint } from '../lib/analysis';
import { positionCurrency } from '../lib/prices';
import { fn } from '../lib/fifo';
import { buildQualMap, getQual } from '../lib/portfolio';

// pct: shown as 4,5 for 0.045; mil: totals shown in millions; yrs: whole years.
type FieldKind = 'pct' | 'money' | 'num' | 'x' | 'mil' | 'yrs';
const KIND_SCALE: Record<FieldKind, number> = { pct: 100, money: 1, num: 1, x: 1, mil: 1e-6, yrs: 1 };
const KIND_UNIT: Record<FieldKind, string> = { pct: "%", money: "", num: "", x: "x", mil: "M", yrs: "anos" };

// A number field that accepts a comma or a dot, in the unit of its kind.
export function AnalysisField({
  id,
  kind,
  value,
  onChange,
}: {
  id: string;
  kind: FieldKind;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const sc = KIND_SCALE[kind];
  const show = (v: number | null) =>
    v == null || !Number.isFinite(v)
      ? ""
      : String(Math.round(v * sc * (kind === "yrs" ? 1 : 100)) / (kind === "yrs" ? 1 : 100)).replace(".", ",");
  const parse = (t: string) => {
    const v = parseFloat(String(t).replace(/\s/g, "").replace(",", "."));
    return Number.isFinite(v) ? v / sc : null;
  };
  const [text, setText] = useState(show(value));
  // Follow outside changes (another ticker, steppers, suggested values) without rewriting what is being typed.
  useEffect(() => {
    const cur = parse(text);
    const same = cur == null ? value == null : value != null && Math.abs(cur - value) < 1e-9 * Math.max(1, Math.abs(value));
    if (!same) setText(show(value));
  }, [value]);
  return (
    <span className="an-field">
      <input
        id={id}
        className="ed"
        inputMode="decimal"
        value={text}
        placeholder="—"
        onChange={(e) => {
          setText(e.target.value);
          onChange(parse(e.target.value));
        }}
      />
      <span className="an-unit">{KIND_UNIT[kind]}</span>
    </span>
  );
}
// Slider range for a field. Rates, multiples and years have fixed ranges; money values follow
// the suggested value (and, per share, the share price). Net debt can be negative.
const FIELD_RANGE: Partial<Record<keyof AnalysisInputs, [number, number, number]>> = {
  g1: [-0.1, 0.25, 0.005],
  gt: [0, 0.05, 0.0025],
  r: [0.04, 0.15, 0.0025],
  dg: [0, 0.12, 0.0025],
  dgt: [0, 0.05, 0.0025],
  dn: [0, 30, 1],
  rd: [0.04, 0.15, 0.0025],
  peL: [1, 60, 0.5],
  peM: [1, 60, 0.5],
  peH: [1, 60, 0.5],
  m0: [-0.2, 0.6, 0.005],
  mm: [-0.2, 0.6, 0.005],
  my: [1, 10, 1],
  gs: [-0.05, 0.25, 0.005],
  tx: [0, 0.4, 0.01],
  da: [0, 0.2, 0.005],
  cx: [0, 0.2, 0.005],
  wc: [0, 0.5, 0.01],
};
const TOTAL_FIELDS: (keyof AnalysisInputs)[] = ["sb", "sh"];
const niceStep = (span: number) => {
  const raw = span / 200;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
};
export function fieldRange(
  k: keyof AnalysisInputs,
  value: number | null,
  suggested: number | null | undefined,
  price: number | null,
): [number, number, number] {
  const fixed = FIELD_RANGE[k];
  if (fixed) {
    const [lo, hi, step] = fixed;
    return [Math.min(lo, value ?? lo), Math.max(hi, value ?? hi), step];
  }
  const perShare = !TOTAL_FIELDS.includes(k);
  const top = Math.max(2 * Math.abs(suggested ?? 0), perShare ? 0.25 * (price ?? 0) : 0, Math.abs(value ?? 0), 1);
  const step = niceStep(top);
  const hi = Math.ceil(top / step) * step;
  return [k === "nd" ? -hi : 0, hi, step];
}
// Margin of safety: steps of 5% from 0 to 50%.
export const MOS_STEPS = Array.from({ length: 11 }, (_, i) => (i * 5) / 100);
export const MOS_DEFAULT = 0.2;
export function analysisUpside(value: number | null | undefined, price: number | null | undefined): number | null {
  return value != null && price != null && value > 0 && price > 0 ? value / price - 1 : null;
}
export function UpsideTag({ value, price }: { value: number | null | undefined; price: number | null | undefined }) {
  const up = analysisUpside(value, price);
  if (up == null) return null;
  return (
    <span
      style={{
        fontSize: 12,
        fontWeight: 600,
        fontFamily: "var(--mono)",
        color: up >= 0 ? "var(--green)" : "var(--red)",
      }}
    >
      {(up >= 0 ? "+" : "") + fn(up * 100, 1) + "%"}
    </span>
  );
}
// "Subavaliada em X%" when the value is above the price (value ÷ price − 1),
// "Sobreavaliada em X%" when the price is above the value (price ÷ value − 1).
export function ValueBadge({ value, price }: { value: number | null | undefined; price: number | null | undefined }) {
  if (value == null || price == null || !(value > 0) || !(price > 0)) return null;
  const under = value >= price;
  const x = under ? value / price - 1 : price / value - 1;
  return (
    <span
      className={"an-badge " + (under ? "up" : "down")}
      title={under ? "O valor está acima do preço de hoje" : "O preço de hoje está acima do valor"}
    >
      {(under ? "Subavaliada em " : "Sobreavaliada em ") + fn(x * 100, 0) + "%"}
    </span>
  );
}
// Margin of safety gauge: a half circle from "Subavaliada" (price at half the value or less, left)
// to "Sobreavaliada" (price at 1.5 × the value or more, right); fair value is the top. The arc fills
// up to today's price ÷ value and the tick marks the margin asked for (buy price = value × (1 − target)).
// Green when today's margin reaches the target, amber when positive but short of it, red when negative.
export function MosGauge({
  value,
  price,
  target,
  sym,
  small,
}: {
  value: number | null | undefined;
  price: number | null | undefined;
  target: number;
  sym: string;
  small?: boolean;
}) {
  const ok = value != null && price != null && value > 0 && price > 0;
  const margin = ok ? 1 - price! / value! : null;
  const cx = 110,
    cy = 104,
    r = 84;
  const at = (ratio: number) => clampNum(ratio - 0.5, 0, 1);
  const pt = (t: number) => [cx - r * Math.cos(Math.PI * t), cy - r * Math.sin(Math.PI * t)];
  const arc = (t: number) => {
    const [x0, y0] = pt(0),
      [x1, y1] = pt(Math.max(t, 0.001));
    return `M ${x0} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y1}`;
  };
  const t = ok ? at(price! / value!) : 0;
  const cls = margin == null ? "" : margin >= target - 1e-9 ? "ok" : margin >= 0 ? "mid" : "bad";
  const tt = at(1 - target);
  const [ix, iy] = [cx - (r - 13) * Math.cos(Math.PI * tt), cy - (r - 13) * Math.sin(Math.PI * tt)];
  const [ox, oy] = [cx - (r + 13) * Math.cos(Math.PI * tt), cy - (r + 13) * Math.sin(Math.PI * tt)];
  return (
    <div className={"an-gauge" + (small ? " sm" : "")}>
      <svg viewBox="0 0 220 118" role="img" aria-label={"Margem de segurança " + (margin == null ? "sem leitura" : fn(margin * 100, 2) + "%")}>
        <path d={arc(1)} className="an-g-trk" />
        {ok && <path d={arc(t)} className={"an-g-fill " + cls} />}
        <line x1={ix} y1={iy} x2={ox} y2={oy} className="an-g-tick">
          <title>{"Margem pedida: " + fn(target * 100, 0) + "%"}</title>
        </line>
        <text x={cx} y={cy - 22} textAnchor="middle" className={"an-g-val " + cls}>
          {margin == null ? "—" : fn(margin * 100, 2) + "%"}
        </text>
        <text x={cx} y={cy - 2} textAnchor="middle" className="an-g-lbl">
          Margem de segurança
        </text>
      </svg>
      <div className="an-g-ends">
        <span>Subavaliada</span>
        <span>Sobreavaliada</span>
      </div>
      {!small && (
        <div className="an-g-foot">
          {"Preço actual: "}
          <b className="an-num">{price ? sym + fn(price) : "—"}</b>
          {" | Valor: "}
          <b className="an-num">{value ? sym + fn(value) : "—"}</b>
        </div>
      )}
    </div>
  );
}
// "Football field": one range bar per method on a common price scale, today's price as a line.
export function AnalysisRanges({
  S,
  R,
  price,
  sym,
}: {
  S: AnalysisState;
  R: AnalysisResult;
  price: number | null;
  sym: string;
}) {
  const vals = [price].filter((v): v is number => v != null && v > 0);
  ANALYSIS_METHOD_KEYS.forEach((k) => {
    const m = R.m[k];
    if (S.use[k] && m) vals.push(m.lo, m.hi);
  });
  if (!vals.length) return null;
  let mn = Math.min(...vals) * 0.85,
    mx = Math.max(...vals) * 1.08;
  const span = mx - mn;
  const step =
    span > 600
      ? 200
      : span > 250
        ? 100
        : span > 120
          ? 50
          : span > 50
            ? 20
            : span > 20
              ? 10
              : span > 8
                ? 2
                : span > 3
                  ? 1
                  : 0.5;
  mn = Math.max(0, Math.floor(mn / step) * step);
  mx = Math.ceil(mx / step) * step;
  const X = (v: number) => clampNum(((v - mn) / (mx - mn)) * 100, 0, 100);
  const d = step < 1 ? 2 : 0;
  const money = (v: number) => sym + fn(v, d);
  const sub: Record<AnalysisMethod, string> = {
    dcf: "taxa ± 0,5 p.p.",
    gordon: "crescimento ± 0,5 p.p.",
    margens: "taxa ± 0,5 p.p.",
    pe: "P/E baixo a alto",
    graham: "± 10%",
  };
  const row = (key: string, name: string, note: string, x: AnalysisRange | null, cls: string) => (
    <div key={key} className={"an-fr " + cls}>
      <div className="an-nm">
        {name}
        <span>{note}</span>
      </div>
      <div className="an-trk">
        {x && (
          <div
            className="an-bar"
            style={{ left: X(x.lo) + "%", width: Math.max(0.6, X(x.hi) - X(x.lo)) + "%" }}
          />
        )}
        {x && <div className="an-dot" style={{ left: X(x.c) + "%" }} />}
        {price != null && price > 0 && <div className="an-pl" style={{ left: X(price) + "%" }} />}
      </div>
      <div className="an-v">
        {x
          ? [<b key="c">{money(x.c)}</b>, <small key="r">{money(x.lo) + "–" + money(x.hi)}</small>]
          : "sem leitura"}
      </div>
    </div>
  );
  const ticks: number[] = [];
  for (let v = mn; v <= mx + 1e-9; v += step) ticks.push(v);
  return (
    <div>
      <div className="an-ff">
        {ANALYSIS_METHOD_KEYS.map((k) =>
          row(k, ANALYSIS_METHODS[k], sub[k], R.m[k], S.use[k] ? "" : "an-off"),
        )}
        {R.tot && row("tot", "Total", "média dos métodos ligados", R.tot, "an-tot")}
      </div>
      <div className="an-axis">
        <div />
        <div className="an-ticks">
          {ticks.map((v) => (
            <span key={v} style={{ left: X(v) + "%" }}>
              {money(v)}
            </span>
          ))}
          {price != null && price > 0 && (
            <span className="an-pt" style={{ left: X(price) + "%" }}>
              hoje
            </span>
          )}
        </div>
        <div />
      </div>
    </div>
  );
}
// Small SVG chart: bars (light = nominal, solid = present value) and/or lines, one point per label.
interface ChartSeries {
  name: string;
  v: number[];
  kind: 'bar' | 'pv' | 'line' | 'ref';
}
export function AnChart({
  labels,
  series,
  fmt,
  zero = true,
}: {
  labels: string[];
  series: ChartSeries[];
  fmt: (v: number) => string;
  zero?: boolean;
}) {
  const W = 640,
    H = 200,
    L = 72,
    B = 22,
    T = 12,
    Rp = 8;
  const all = series.flatMap((s) => s.v).filter(isNum);
  if (!labels.length || !all.length) return null;
  let lo = Math.min(...all),
    hi = Math.max(...all);
  if (zero) {
    lo = Math.min(0, lo);
    hi = Math.max(0, hi);
  } else {
    const pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1;
    lo -= pad;
    hi += pad;
  }
  if (hi === lo) hi = lo + 1;
  const Y = (v: number) => T + ((hi - v) / (hi - lo)) * (H - T - B);
  const n = labels.length;
  const cw = (W - L - Rp) / n;
  const X = (i: number) => L + cw * (i + 0.5);
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <div className="an-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={series.map((s) => s.name).join(", ")}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={L} x2={W - Rp} y1={Y(t)} y2={Y(t)} className="an-grid" />
            <text x={L - 6} y={Y(t) + 4} textAnchor="end" className="an-axt">
              {fmt(t)}
            </text>
          </g>
        ))}
        {zero && lo < 0 && <line x1={L} x2={W - Rp} y1={Y(0)} y2={Y(0)} className="an-zero" />}
        {series.map((s, si) =>
          s.kind === "bar" || s.kind === "pv" ? (
            <g key={si} className={"an-s-" + s.kind}>
              {s.v.map((v, i) => {
                const w = cw * (s.kind === "bar" ? 0.7 : 0.4);
                const y0 = Y(0),
                  y1 = Y(v);
                return <rect key={i} x={X(i) - w / 2} y={Math.min(y0, y1)} width={w} height={Math.abs(y1 - y0)} rx={2} />;
              })}
            </g>
          ) : (
            <polyline
              key={si}
              className={"an-s-" + s.kind}
              fill="none"
              points={s.v.map((v, i) => X(i) + "," + Y(v)).join(" ")}
            />
          ),
        )}
        {series
          .filter((s) => s.kind === "line")
          .map((s, si) => (
            <g key={"p" + si} className="an-s-line">
              {s.v.map((v, i) => (
                <circle key={i} cx={X(i)} cy={Y(v)} r={3} />
              ))}
            </g>
          ))}
        {labels.map((l, i) => (
          <text key={i} x={X(i)} y={H - 6} textAnchor="middle" className="an-axt">
            {l}
          </text>
        ))}
      </svg>
      <div className="an-legend">
        {series.map((s) => (
          <span key={s.name}>
            <i className={"an-k-" + s.kind} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  );
}
// "Pressupostos" chart: the past values as bars, today's as a darker bar, then the projected path
// as a line over a shaded area, with a bracket over each growth phase and the end value labelled.
export function PathChart({
  hist,
  today,
  proj,
  phases,
  name,
  endLabel,
  endSub,
  fmt,
}: {
  hist: HistPoint[];
  today: number;
  proj: number[];
  phases: { n: number; label: string }[];
  name: string;
  endLabel: string;
  endSub: string;
  fmt: (v: number) => string;
}) {
  const year = new Date().getFullYear();
  const past = hist.filter((h) => h.year < year).slice(-10);
  const W = 760,
    H = 270,
    L = 48,
    Rp = 120,
    T = 44,
    B = 26;
  const n = past.length + 1 + proj.length;
  const cw = (W - L - Rp) / n;
  const X = (i: number) => L + cw * (i + 0.5);
  const hi = Math.max(today, ...past.map((h) => h.v), ...proj) * 1.1;
  const Y = (v: number) => T + (1 - Math.max(0, v) / hi) * (H - T - B);
  const step = niceTick(hi);
  const ticks: number[] = [];
  for (let v = 0; v <= hi + 1e-9; v += step) ticks.push(v);
  const i0 = past.length; // index of "Hoje"
  const labels = [...past.map((h) => String(h.year)), "Hoje", ...proj.map((_, t) => String(year + 1 + t))];
  const every = n > 16 ? 2 : 1;
  let at = i0;
  const brackets = phases
    .filter((ph) => ph.n > 0)
    .map((ph) => {
      const a = at,
        b = Math.min(at + ph.n, n - 1);
      at = b;
      return { x0: X(a) + 4, x1: X(b) - 4, label: ph.label };
    })
    .filter((br) => br.x1 > br.x0);
  const last = proj.length ? proj[proj.length - 1] : today;
  const bw = cw * 0.62;
  return (
    <div className="an-chart an-path">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={name}>
        <rect x={X(i0)} y={T - 8} width={X(n - 1) - X(i0) + cw / 2} height={H - B - T + 8} className="an-p-area" />
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - Rp + 10} y1={Y(t)} y2={Y(t)} className="an-grid" />
            <text x={L - 6} y={Y(t) + 4} textAnchor="end" className="an-axt">
              {fn(t, step < 1 ? 1 : 0)}
            </text>
          </g>
        ))}
        {past.map((h, i) => (
          <rect key={h.year} x={X(i) - bw / 2} y={Y(h.v)} width={bw} height={Y(0) - Y(h.v)} rx={2} className="an-p-hist">
            <title>{h.year + ": " + fmt(h.v)}</title>
          </rect>
        ))}
        <rect x={X(i0) - bw / 2} y={Y(today)} width={bw} height={Y(0) - Y(today)} rx={2} className="an-p-now" />
        <line x1={X(i0)} x2={X(i0)} y1={T - 8} y2={Y(today)} className="an-p-div" />
        <text x={X(i0) - 6} y={Y(today) - 24} textAnchor="end" className="an-p-cap">
          Ponto de partida
        </text>
        <text x={X(i0) - 6} y={Y(today) - 8} textAnchor="end" className="an-p-start">
          {fmt(today)}
        </text>
        {brackets.map((br, i) => (
          <g key={i} className="an-p-br">
            <path d={`M ${br.x0} ${T - 2} V ${T - 8} H ${br.x1} V ${T - 2}`} />
            <text x={(br.x0 + br.x1) / 2} y={T - 14} textAnchor="middle">
              {br.label}
            </text>
          </g>
        ))}
        <polyline
          className="an-p-line"
          fill="none"
          points={[today, ...proj].map((v, i) => X(i0 + i) + "," + Y(v)).join(" ")}
        />
        {[today, ...proj].map((v, i) => (
          <circle key={i} cx={X(i0 + i)} cy={Y(v)} r={i === 0 ? 5 : 3.5} className="an-p-dot">
            <title>{labels[i0 + i] + ": " + fmt(v)}</title>
          </circle>
        ))}
        <text x={X(n - 1) + 12} y={Y(last) - 2} className="an-p-end">
          {endLabel}
        </text>
        <text x={X(n - 1) + 12} y={Y(last) + 16} className="an-p-endsub">
          {endSub}
        </text>
        {labels.map((l, i) =>
          (i - i0) % every === 0 ? (
            <text key={i} x={X(i)} y={H - 6} textAnchor="middle" className={"an-axt" + (i === i0 ? " an-p-today" : "")}>
              {l}
            </text>
          ) : null,
        )}
      </svg>
      <div className="an-legend">
        <span>
          <i className="an-k-hist" />
          {name + " de cada ano"}
        </span>
        <span>
          <i className="an-k-path" />
          Crescimento assumido
        </span>
        {!past.length && <span>Sem histórico na tese</span>}
      </div>
    </div>
  );
}
function niceTick(hi: number): number {
  const raw = hi / 5;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((s) => s >= raw) ?? raw;
}
type Tab = 'resumo' | AnalysisMethod;
const TAB_NAME: Record<AnalysisMethod, string> = {
  dcf: "DCF",
  gordon: "Dividendos",
  margens: "Margens",
  pe: "P/E previsto",
  graham: "Graham",
};
const METHOD_GROUPS: { n: string; ks: AnalysisMethod[] }[] = [
  { n: "Fluxo de caixa", ks: ["dcf", "gordon", "margens"] },
  { n: "Lucro e balanço", ks: ["pe", "graham"] },
];
const METHOD_DESC: Record<AnalysisMethod, string> = {
  dcf: "Fluxo de caixa livre dos próximos 10 anos e valor terminal, descontados à taxa exigida.",
  gordon: "Dividendos descontados em duas fases: anos a crescer ao ritmo de hoje e depois para sempre.",
  margens: "Vendas a crescer e margem operacional a caminhar até à de maturidade: do NOPAT ao valor.",
  pe: "Lucro por acção previsto vezes o P/E habitual da acção.",
  graham: "√(22,5 × lucro × valor contabilístico): para bancos e empresas com activos físicos.",
};
export function AnalysisPage({
  pos,
  qual,
  teses,
  analysis,
  setAnalysis,
}: Pick<AppData, 'pos' | 'qual' | 'teses' | 'analysis' | 'setAnalysis'>) {
  const stocks = useMemo(
    () => (pos || []).filter((p) => p.n > 0 && p.t && p.cat !== "ETF").sort((a, b) => a.t.localeCompare(b.t)),
    [pos],
  );
  const [ticker, setTicker] = useState(stocks[0]?.t || "");
  useEffect(() => {
    if (!stocks.some((p) => p.t === ticker)) setTicker(stocks[0]?.t || "");
  }, [stocks, ticker]);
  const p = stocks.find((x) => x.t === ticker);
  const qualMap = useMemo(() => buildQualMap(qual || []), [qual]);
  const saved = (analysis || {})[ticker] || null;
  const defaults = useMemo(
    () => (p ? analysisDefaults(p, getQual(qualMap, ticker), (teses || {})[ticker]) : null),
    [p, qualMap, ticker, teses],
  );
  // Saved inputs win over the suggestions; entries without a type come from an older layout and are ignored.
  // Entries saved before the two-stage Gordon and the margin model keep their values: the perpetual
  // dividend growth is the one growth rate they had, and the margin model stays off.
  const fromSaved = (): AnalysisState | null => {
    if (!defaults || !saved?.type || !ANALYSIS_TYPES[saved.type]) return defaults;
    const inp = (saved.inputs || {}) as Partial<AnalysisInputs>;
    const old: Partial<AnalysisInputs> = "dgt" in inp ? {} : { dgt: inp.dg ?? defaults.dgt };
    const use = saved.use || {};
    return {
      ...defaults,
      ...inp,
      ...old,
      type: saved.type,
      use: { ...defaults.use, ...(saved.use && !("margens" in use) ? { margens: false } : {}), ...use },
    };
  };
  const [S, setS] = useState(fromSaved);
  const [msg, setMsg] = useState("");
  const [mos, setMos] = useState(saved?.mos ?? MOS_DEFAULT);
  const [tab, setTab] = useState<Tab>("resumo");
  useEffect(() => {
    setS(fromSaved());
    setMos(saved?.mos ?? MOS_DEFAULT);
    setMsg("");
  }, [ticker, defaults]);
  const select = (
    <select
      value={ticker}
      onChange={(e) => setTicker(e.target.value)}
      aria-label="Acção a analisar"
      style={{
        background: "var(--s2)",
        border: "1px solid var(--border)",
        borderRadius: 8,
        color: "var(--text)",
        padding: "8px 14px",
        fontSize: 14,
        fontWeight: 600,
        cursor: "pointer",
      }}
    >
      {stocks.length ? (
        stocks.map((x) => (
          <option key={x.t} value={x.t}>
            {x.t}
          </option>
        ))
      ) : (
        <option value="">Sem acções</option>
      )}
    </select>
  );
  const topBar = (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        flexWrap: "wrap",
        gap: 12,
        marginBottom: 20,
      }}
    >
      <Shdr title="Calculadoras" />
      {select}
    </div>
  );
  if (!p || !S)
    return (
      <div style={{ padding: "0 0 40px" }}>
        {topBar}
        <div className="card" style={{ textAlign: "center", padding: 60, color: "var(--muted)" }}>
          Sem acções activas na carteira para analisar.
        </div>
      </div>
    );
  const sym = p.cat === "USD" ? "$" : "€";
  const price = p.cv > 0 ? p.cv : null;
  const R = analysisCalc(S, price);
  const T = ANALYSIS_TYPES[S.type];
  const money = (v: number | null | undefined, d?: number) => (v == null || !isNum(v) ? "—" : sym + fn(v, d));
  const pct = (v: number | null | undefined, d = 1) => (isNum(v) ? fn(v * 100, d) + "%" : "—");
  const mil = (v: number | null | undefined) => (isNum(v) ? fn(v / 1e6, 0) : "—");
  const fmtKind = (kind: FieldKind, v: number) =>
    kind === "pct"
      ? pct(v, 2)
      : kind === "money"
        ? money(v)
        : kind === "x"
          ? fn(v, 1) + "x"
          : kind === "mil"
            ? fn(v / 1e6, 0) + " M"
            : kind === "yrs"
              ? fn(v, 0) + " anos"
              : fn(v);
  const set = (k: keyof AnalysisInputs, v: number | null) => setS((cur) => (cur ? { ...cur, [k]: v } : cur));
  const toggle = (k: AnalysisMethod) => {
    const n = Object.values(S.use).filter(Boolean).length;
    if (S.use[k] && n <= 2) {
      setMsg("Não dá para desligar: ficam sempre pelo menos dois métodos ligados.");
      return;
    }
    setMsg("");
    setS((cur) => (cur ? { ...cur, use: { ...cur.use, [k]: !cur.use[k] } } : cur));
  };
  const today = new Date().toISOString().slice(0, 10);
  const save = () => {
    setAnalysis((prev) => ({ ...(prev || {}), [ticker]: { ...buildAnalysisEntry(p, S, today), mos } }));
    setMsg(
      "Previsão guardada a " +
        today.split("-").reverse().join("/") +
        ". Exporta os dados para a guardar no ficheiro.",
    );
  };
  const remove = () => {
    setAnalysis((prev) => {
      const next = { ...(prev || {}) };
      delete next[ticker];
      return next;
    });
    setMsg("Previsão apagada.");
  };
  // One input: −/+ steppers, the typed value, a slider and the suggested value (click to use it).
  const field = (k: keyof AnalysisInputs, label: string, kind: FieldKind) => {
    const sug = defaults?.[k] as number | null | undefined;
    const [lo, hi, step] = fieldRange(k, S[k], sug, price);
    const v = S[k];
    const bump = (dir: number) => {
      const base = v ?? sug ?? Math.max(0, lo);
      let x = Math.round((base + dir * step) / step) * step;
      x = parseFloat(x.toPrecision(12));
      if (kind === "yrs") x = Math.max(lo, x);
      set(k, x);
    };
    const same = isNum(sug) && isNum(v) && Math.abs(sug - v) < 1e-9 * Math.max(1, Math.abs(sug));
    return (
      <div className="an-row an-row-sl" key={k}>
        <label htmlFor={"an-" + k}>{label + (kind === "money" ? " (" + sym + ")" : "")}</label>
        <span className="an-stepper">
          <button type="button" aria-label={"Diminuir " + label} onClick={() => bump(-1)}>
            −
          </button>
          <AnalysisField id={"an-" + k} kind={kind} value={v} onChange={(x) => set(k, x)} />
          <button type="button" aria-label={"Aumentar " + label} onClick={() => bump(1)}>
            +
          </button>
        </span>
        <input
          type="range"
          className="an-slider"
          aria-label={label}
          min={lo}
          max={hi}
          step={step}
          value={v ?? Math.min(Math.max(0, lo), hi)}
          onChange={(e) => set(k, parseFloat((Math.round(parseFloat(e.currentTarget.value) / step) * step).toPrecision(12)))}
        />
        {isNum(sug) && (
          <button
            type="button"
            className={"an-sug" + (same ? " same" : "")}
            disabled={same}
            onClick={() => set(k, sug)}
            title="Valor sugerido a partir da qualidade e da tese"
          >
            {(same ? "Valor sugerido: " : "Usar sugerido: ") + fmtKind(kind, sug)}
          </button>
        )}
      </div>
    );
  };
  const where =
    R.tot && price
      ? price > R.tot.hi
        ? "acima do intervalo"
        : price < R.tot.lo
          ? "abaixo do intervalo"
          : "dentro do intervalo"
      : null;
  const name = (teses || {})[ticker]?.name || (p.name !== ticker && p.name) || ticker;
  const warns = analysisWarnings(S, R);
  const thesis = (teses || {})[ticker];
  const cur = positionCurrency(p);

  // ── Method tabs: the year-by-year detail on one side, the inputs on the other ──
  const methodHead = (k: AnalysisMethod, extra?: ReactNode) => {
    const x = R.m[k];
    return (
      <div className="an-mh">
        <div>
          <div className="an-lbl">{"Valor por acção · " + TAB_NAME[k]}</div>
          <div className="an-big an-num">{x ? money(x.c) : "sem leitura"}</div>
          <ValueBadge value={x?.c} price={price} />
        </div>
        <MosGauge value={x?.c} price={price} target={mos} sym={sym} small />
        <div className="an-mh-r">
          <div>
            <span className="an-lbl">{"Intervalo "}</span>
            <b className="an-num">{x ? money(x.lo) + " – " + money(x.hi) : "—"}</b>
          </div>
          <div>
            <span className="an-lbl">{"Preço de hoje "}</span>
            <b className="an-num an-price">{money(price)}</b>
          </div>
          {extra}
          <button
            type="button"
            className={"an-pill" + (S.use[k] ? " on" : "")}
            aria-pressed={!!S.use[k]}
            onClick={() => toggle(k)}
          >
            {S.use[k] ? "Conta no total" : "Fora do total"}
          </button>
        </div>
      </div>
    );
  };
  const sumRow = (label: string, value: ReactNode, cls = "") => (
    <tr className={cls}>
      <td>{label}</td>
      <td>{value}</td>
    </tr>
  );
  const layout = (detail: ReactNode, inputs: ReactNode) => (
    <div className="an-main an-main-m">
      <div className="an-res">{detail}</div>
      <div className="card an-panel">
        <div className="an-grp">
          <h3>Hipóteses</h3>
          {inputs}
        </div>
      </div>
    </div>
  );

  const dcfTab = () => {
    const D = R.m.dcf?.D;
    const rows = analysisDcfYears(S);
    const w = D ? D.tv / (D.pv + D.tv) : null;
    // Sensitivity: discount rate ± 1 p.p. against growth in years 1–5 ± 2 p.p.
    const rs = [-0.01, -0.005, 0, 0.005, 0.01].map((d) => (S.r ?? 0) + d),
      gs = [-0.02, -0.01, 0, 0.01, 0.02].map((d) => (S.g1 ?? 0) + d);
    const sensOk = (S.fcf ?? 0) > 0 && isNum(S.r) && isNum(S.g1) && isNum(S.gt);
    return layout(
      <>
        <div className="card mb-4">
          {methodHead(
            "dcf",
            <div>
              <span className="an-lbl">{"O preço pede "}</span>
              <b className="an-num">{pct(R.impl)}</b>
              <span className="an-lbl">{" nos anos 1–5"}</span>
            </div>,
          )}
          {rows.length > 0 && D && (
            <>
              <div className="an-lbl">Pressupostos do valor</div>
              <PathChart
                hist={thesisFcfHistory(thesis, cur)}
                today={S.fcf ?? 0}
                proj={rows.map((r) => r.f)}
                phases={[
                  { n: 5, label: (S.g1! >= 0 ? "+" : "") + pct(S.g1) + " por ano" },
                  { n: 5, label: (S.g1! >= 0 ? "+" : "") + pct(S.g1! / 2) + " por ano" },
                ]}
                name="Fluxo de caixa por acção"
                endLabel={"FCF " + money(rows[rows.length - 1].f)}
                endSub={"Valor " + money(D.v)}
                fmt={(v) => money(v)}
              />
            </>
          )}
          {rows.length ? (
            <div style={{ overflowX: "auto" }}>
              <table className="an-tbl an-yr">
                <thead>
                  <tr>
                    <th>Ano</th>
                    <th>Cresc.</th>
                    <th>Fluxo de caixa</th>
                    <th>Factor de desconto</th>
                    <th>Valor presente</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="an-base">
                    <td>Hoje</td>
                    <td>—</td>
                    <td>{money(S.fcf)}</td>
                    <td>—</td>
                    <td>—</td>
                  </tr>
                  {rows.map((r) => (
                    <tr key={r.t}>
                      <td>{r.t}</td>
                      <td>{pct(r.g)}</td>
                      <td>{money(r.f)}</td>
                      <td>{fn(r.df, 3)}</td>
                      <td>{money(r.pv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="an-hint">Preenche o fluxo de caixa livre por acção para ver a conta ano a ano.</p>
          )}
          {D && (
            <table className="an-tbl an-sum">
              <tbody>
                {sumRow("Σ valor presente dos 10 anos", money(D.pv))}
                {sumRow(
                  "Valor terminal no ano 10: FCF₁₀ × (1 + " + pct(S.gt) + ") ÷ (" + pct(S.r) + " − " + pct(S.gt) + ")",
                  money(D.tv * Math.pow(1 + (S.r ?? 0), 10)),
                )}
                {sumRow("Valor presente do terminal", money(D.tv))}
                {sumRow("− Dívida líquida por acção", money(S.nd || 0))}
                {sumRow("= Valor por acção", <b>{money(D.v)}</b>, "an-tot-row")}
                {sumRow("Peso do valor terminal", pct(w, 0))}
              </tbody>
            </table>
          )}
        </div>
        <div className="card mb-4">
          <Shdr title="Taxa de desconto × crescimento" />
          <p className="an-hint" style={{ margin: "-6px 0 10px" }}>
            Valor por acção para cada par de hipóteses. A célula destacada são as tuas hipóteses; a verde, as que
            dão um valor acima do preço de hoje.
          </p>
          {sensOk ? (
            <div style={{ overflowX: "auto" }}>
              <table className="an-tbl">
                <thead>
                  <tr>
                    <th>Cresc. \ taxa</th>
                    {rs.map((r) => (
                      <th key={r}>{pct(r)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {gs.map((g) => (
                    <tr key={g}>
                      <th>{pct(g)}</th>
                      {rs.map((r) => {
                        const v = analysisDcf(S.fcf, g, S.gt, r, S.nd)?.v;
                        const me = Math.abs(g - (S.g1 ?? 0)) < 1e-9 && Math.abs(r - (S.r ?? 0)) < 1e-9;
                        return (
                          <td key={r} className={me ? "me" : v != null && price != null && v > price ? "hi" : ""}>
                            {v == null ? "—" : money(v, 0)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="an-hint">Preenche o fluxo de caixa livre por acção para ver a tabela.</div>
          )}
        </div>
      </>,
      <>
        {field("fcf", "Fluxo de caixa livre por acção", "money")}
        {field("g1", "Crescimento anos 1–5", "pct")}
        <p className="an-hint">Nos anos 6–10 cresce metade disto.</p>
        {field("gt", "Crescimento perpétuo", "pct")}
        {field("r", "Taxa de desconto", "pct")}
        {field("nd", "Dívida líquida por acção", "money")}
        <p className="an-hint">A taxa, o crescimento perpétuo e a dívida também entram no modelo de margens.</p>
      </>,
    );
  };

  const gordonTab = () => {
    const G = analysisDividends(S.d0, S.dg, S.dn, S.dgt, S.rd);
    const n = G?.rows.length ?? 0;
    const last = G ? (n ? G.rows[n - 1].d : S.d0 ?? 0) : 0;
    return layout(
      <div className="card mb-4">
        {methodHead(
          "gordon",
          <div>
            <span className="an-lbl">{"Rendimento hoje "}</span>
            <b className="an-num">{S.d0 != null && S.d0 > 0 && price ? pct(S.d0 / price, 2) : "—"}</b>
          </div>,
        )}
        {G && (
          <>
            <div className="an-lbl">Pressupostos do valor</div>
            <PathChart
              hist={thesisDividendHistory(thesis, cur)}
              today={S.d0 ?? 0}
              proj={[...G.rows.map((r) => r.d), ...Array.from({ length: 5 }, (_, i) => last * Math.pow(1 + (S.dgt ?? 0), i + 1))]}
              phases={[
                { n, label: (S.dg! >= 0 ? "+" : "") + pct(S.dg) + " por ano" },
                { n: 5, label: (S.dgt! >= 0 ? "+" : "") + pct(S.dgt) + " para sempre" },
              ]}
              name="Dividendo por acção"
              endLabel={"Div. " + money(last * Math.pow(1 + (S.dgt ?? 0), 5), 2)}
              endSub={"Valor " + money(G.v)}
              fmt={(v) => money(v, 2)}
            />
          </>
        )}
        {G ? (
          <>
            <div style={{ overflowX: "auto" }}>
              <table className="an-tbl an-yr">
                <thead>
                  <tr>
                    <th>Ano</th>
                    <th>Cresc.</th>
                    <th>Dividendo</th>
                    <th>Valor presente</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="an-base">
                    <td>Hoje</td>
                    <td>—</td>
                    <td>{money(S.d0, 2)}</td>
                    <td>—</td>
                  </tr>
                  {G.rows.map((r) => (
                    <tr key={r.t}>
                      <td>{r.t}</td>
                      <td>{pct(r.g)}</td>
                      <td>{money(r.d, 2)}</td>
                      <td>{money(r.pv, 2)}</td>
                    </tr>
                  ))}
                  <tr className="an-perp">
                    <td>{n + 1 + "+"}</td>
                    <td>{pct(S.dgt)}</td>
                    <td>{money(last * (1 + (S.dgt ?? 0)), 2)}</td>
                    <td>{money(G.tv, 2)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <table className="an-tbl an-sum">
              <tbody>
                {sumRow("Σ valor presente dos dividendos (" + n + " anos)", money(G.sumPv))}
                {sumRow(
                  "Perpetuidade no ano " + n + ": D" + (n + 1) + " ÷ (" + pct(S.rd) + " − " + pct(S.dgt) + ")",
                  money(G.tvRaw),
                )}
                {sumRow("Valor presente da perpetuidade", money(G.tv))}
                {sumRow("= Valor justo por acção", <b>{money(G.v)}</b>, "an-tot-row")}
                {sumRow("Peso da perpetuidade", pct(G.tv / G.v, 0))}
              </tbody>
            </table>
          </>
        ) : (
          <p className="an-hint">
            Sem leitura: preenche o dividendo e confirma que o retorno exigido fica acima do crescimento perpétuo.
          </p>
        )}
        <p className="an-hint">
          Com o crescimento perpétuo igual ao dos primeiros anos, é a fórmula de Gordon de uma fase: D₁ ÷ (r − g).
        </p>
      </div>,
      <>
        {field("d0", "Dividendo anual por acção", "money")}
        {field("dg", "Crescimento nos primeiros anos", "pct")}
        {field("dn", "Anos a esse ritmo", "yrs")}
        {field("dgt", "Crescimento perpétuo", "pct")}
        {field("rd", "Retorno exigido", "pct")}
      </>,
    );
  };

  const margensTab = () => {
    const M = analysisMargins(S);
    const implied = M && price && M.nopatMature > 0 && S.sh ? ((price + (S.nd || 0)) * S.sh) / M.nopatMature : null;
    const yrs = M?.rows ?? [];
    return layout(
      <div className="card mb-4">
        {methodHead(
          "margens",
          <div>
            <span className="an-lbl">{"Múltiplo implícito "}</span>
            <b className="an-num">{implied ? fn(implied, 1) + "x" : "—"}</b>
            <span className="an-lbl">{" NOPAT maduro"}</span>
          </div>,
        )}
        {M ? (
          <>
            <div className="an-2ch">
              <div>
                <div className="an-lbl">Trajectória da margem</div>
                <AnChart
                  labels={["Hoje", ...yrs.map((r) => "A" + r.t)]}
                  series={[
                    { name: "Margem operacional", v: [S.m0 ?? 0, ...yrs.map((r) => r.m)].map((v) => v * 100), kind: "line" },
                    { name: "Margem de maturidade", v: [S.mm ?? 0, ...yrs.map(() => S.mm ?? 0)].map((v) => v * 100), kind: "ref" },
                  ]}
                  fmt={(v) => fn(v, 1) + "%"}
                  zero={false}
                />
              </div>
              <div>
                <div className="an-lbl">NOPAT e fluxo de caixa (milhões)</div>
                <AnChart
                  labels={yrs.map((r) => "A" + r.t)}
                  series={[
                    { name: "NOPAT", v: yrs.map((r) => r.nopat / 1e6), kind: "bar" },
                    { name: "Fluxo de caixa (FCFF)", v: yrs.map((r) => r.fcff / 1e6), kind: "pv" },
                  ]}
                  fmt={(v) => fn(v, 0)}
                />
              </div>
            </div>
            <div className="an-lbl" style={{ marginTop: 8 }}>
              Do NOPAT ao valor (milhões de {sym})
            </div>
            <div style={{ overflowX: "auto" }}>
              <table className="an-tbl an-yr">
                <thead>
                  <tr>
                    <th>Ano</th>
                    <th>Vendas</th>
                    <th>Margem</th>
                    <th>EBIT</th>
                    <th>NOPAT</th>
                    <th>FCFF</th>
                    <th>Valor presente</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="an-base">
                    <td>Hoje</td>
                    <td>{mil(S.sb)}</td>
                    <td>{pct(S.m0)}</td>
                    <td>{isNum(S.sb) && isNum(S.m0) ? mil(S.sb * S.m0) : "—"}</td>
                    <td>—</td>
                    <td>—</td>
                    <td>—</td>
                  </tr>
                  {yrs.map((r) => (
                    <tr key={r.t} className={r.mature ? "an-mature" : ""}>
                      <td>
                        {r.t}
                        {r.mature && <span className="an-tag">maduro</span>}
                      </td>
                      <td>{mil(r.sales)}</td>
                      <td>{pct(r.m)}</td>
                      <td>{mil(r.ebit)}</td>
                      <td>{mil(r.nopat)}</td>
                      <td>{mil(r.fcff)}</td>
                      <td>{mil(r.pv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <table className="an-tbl an-sum">
              <tbody>
                {sumRow("Σ valor presente dos 10 anos", mil(M.sumPv) + " M")}
                {sumRow("Valor presente do terminal", mil(M.tv) + " M")}
                {sumRow("= Valor da empresa", mil(M.ev) + " M")}
                {sumRow("÷ Número de acções", mil(S.sh) + " M")}
                {sumRow("= Valor da empresa por acção", money(M.perShare))}
                {sumRow("− Dívida líquida por acção", money(S.nd || 0))}
                {sumRow("= Valor por acção", <b>{money(M.v)}</b>, "an-tot-row")}
                {sumRow("NOPAT maduro (ano " + Math.min(Math.max(1, Math.round(S.my ?? 1)), 10) + ")", mil(M.nopatMature) + " M")}
                {sumRow("Peso do valor terminal", pct(M.tv / M.ev, 0))}
              </tbody>
            </table>
            <p className="an-hint">
              FCFF = NOPAT + amortizações − CAPEX − fundo de maneio sobre as vendas novas. O múltiplo implícito é o
              valor da empresa ao preço de hoje (capitalização + dívida) a dividir pelo NOPAT maduro: quanto mais
              alto, mais o preço já conta com a margem a subir.
            </p>
          </>
        ) : (
          <p className="an-hint">
            Sem leitura: preenche as vendas dos últimos 12 meses, o número de acções e as duas margens. Confirma
            também que a taxa de desconto fica acima do crescimento perpétuo.
          </p>
        )}
      </div>,
      <>
        {field("sb", "Vendas, últimos 12 meses", "mil")}
        {field("sh", "Número de acções", "mil")}
        {field("m0", "Margem operacional hoje", "pct")}
        {field("mm", "Margem de maturidade", "pct")}
        {field("my", "Anos até lá chegar", "yrs")}
        {field("gs", "Crescimento das vendas", "pct")}
        {field("tx", "Imposto sobre o lucro", "pct")}
        {field("da", "Amortizações ÷ vendas", "pct")}
        {field("cx", "CAPEX ÷ vendas", "pct")}
        {field("wc", "Fundo de maneio ÷ vendas novas", "pct")}
        {field("r", "Taxa de desconto", "pct")}
        {field("gt", "Crescimento perpétuo", "pct")}
        {field("nd", "Dívida líquida por acção", "money")}
        <p className="an-hint">As vendas e o número de acções estão em milhões.</p>
      </>,
    );
  };

  const peTab = () => {
    const rows: [string, number | null][] = [
      ["Baixo (quartil)", S.peL],
      ["Habitual (mediana)", S.peM],
      ["Alto (quartil)", S.peH],
    ];
    return layout(
      <div className="card mb-4">
        {methodHead(
          "pe",
          <div>
            <span className="an-lbl">{"P/E ao preço de hoje "}</span>
            <b className="an-num">{price && S.eps && S.eps > 0 ? fn(price / S.eps, 1) + "x" : "—"}</b>
          </div>,
        )}
        <div style={{ overflowX: "auto" }}>
          <table className="an-tbl an-yr">
            <thead>
              <tr>
                <th>Cenário</th>
                <th>P/E</th>
                <th>Lucro previsto</th>
                <th>Valor</th>
                <th>Face ao preço</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([n, pe]) => {
                const v = isNum(S.eps) && isNum(pe) ? S.eps * pe : null;
                return (
                  <tr key={n}>
                    <td>{n}</td>
                    <td>{isNum(pe) ? fn(pe, 1) + "x" : "—"}</td>
                    <td>{money(S.eps)}</td>
                    <td>{money(v)}</td>
                    <td>
                      <UpsideTag value={v} price={price} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <table className="an-tbl an-sum">
          <tbody>
            {sumRow("Rendimento do lucro (lucro ÷ preço)", price && isNum(S.eps) ? pct(S.eps / price) : "—")}
          </tbody>
        </table>
        <p className="an-hint">Usa a história do P/E previsto, não a do P/E dos últimos 12 meses.</p>
      </div>,
      <>
        {field("eps", "Lucro por acção previsto", "money")}
        {field("peL", "P/E baixo (quartil)", "x")}
        {field("peM", "P/E habitual (mediana)", "x")}
        {field("peH", "P/E alto (quartil)", "x")}
      </>,
    );
  };

  const grahamTab = () => {
    const peT = price && S.epsT && S.epsT > 0 ? price / S.epsT : null;
    const pb = price && S.bv && S.bv > 0 ? price / S.bv : null;
    const prod = peT && pb ? peT * pb : null;
    return layout(
      <div className="card mb-4">
        {methodHead("graham")}
        <div className="an-sums">
          <p>
            {R.m.graham
              ? [
                  "√(22,5 × ",
                  <code key={0}>{money(S.epsT)}</code>,
                  " × ",
                  <code key={1}>{money(S.bv)}</code>,
                  ") = ",
                  <code key={2}>{money(R.m.graham.c)}</code>,
                ]
              : "Sem leitura: falta o lucro ou o valor contabilístico por acção, ou um deles é negativo."}
          </p>
        </div>
        <table className="an-tbl an-sum">
          <tbody>
            {sumRow("P/E dos últimos 12 meses", peT ? fn(peT, 1) + "x" : "—")}
            {sumRow("Preço ÷ valor contabilístico", pb ? fn(pb, 2) + "x" : "—")}
            {sumRow(
              "P/E × P/VC (Graham pede até 22,5)",
              prod ? <b style={{ color: prod <= 22.5 ? "var(--green)" : "var(--red)" }}>{fn(prod, 1)}</b> : "—",
              "an-tot-row",
            )}
          </tbody>
        </table>
        <p className="an-hint">
          22,5 = P/E de 15 × P/VC de 1,5, os limites de Graham. Foi pensado para bancos e empresas com activos
          físicos: numa marca o valor da marca não está no balanço e as recompras encolhem o capital próprio. Com
          capital próprio negativo não tem leitura.
        </p>
      </div>,
      <>
        {field("epsT", "Lucro por acção, 12 meses", "money")}
        {field("bv", "Valor contabilístico por acção", "money")}
      </>,
    );
  };

  const resumo = () => (
    <>
      <div className="card mb-4">
        <div className="an-sumtop">
          <div className="an-grp" style={{ margin: 0 }}>
            <h3>Tipo de acção</h3>
            <select
              className="an-sel"
              value={S.type}
              aria-label="Tipo de acção"
              onChange={(e) => {
                const t = e.target.value as AnalysisType;
                setMsg("");
                setS((cur) => (cur ? { ...cur, type: t, use: analysisUseOf(t) } : cur));
              }}
            >
              {Object.entries(ANALYSIS_TYPES).map(([k, t]) => (
                <option key={k} value={k}>
                  {t.n}
                </option>
              ))}
            </select>
          </div>
          <p className="an-hint" style={{ margin: 0 }}>
            {"Ex.: " + T.ex + ". Melhor aqui: " + T.use.map((k) => ANALYSIS_METHODS[k]).join(", ") + ". " + T.t}
          </p>
        </div>
        {METHOD_GROUPS.map((g) => (
          <div key={g.n} className="an-hub-g">
            <div className="an-lbl">{g.n}</div>
            <div className="an-hub">
              {g.ks.map((k) => {
                const x = R.m[k];
                return (
                  <div key={k} className={"an-mc" + (S.use[k] ? " on" : "")}>
                    <button type="button" className="an-mc-open" onClick={() => setTab(k)}>
                      <span className="an-mc-n">{TAB_NAME[k]}</span>
                      <span className="an-mc-d">{METHOD_DESC[k]}</span>
                      <span className="an-mc-v">
                        <b className="an-num">{x ? money(x.c) : "sem leitura"}</b> <UpsideTag value={x?.c} price={price} />
                      </span>
                    </button>
                    <button
                      type="button"
                      className={"an-pill" + (S.use[k] ? " on" : "")}
                      aria-pressed={!!S.use[k]}
                      aria-label={(S.use[k] ? "Tirar do total: " : "Contar no total: ") + TAB_NAME[k]}
                      onClick={() => toggle(k)}
                    >
                      {S.use[k] ? "No total" : "Fora"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
        <p className="an-hint">Clica num método para ver a conta e mudar as hipóteses. Ficam sempre pelo menos dois ligados.</p>
      </div>
      <div className="card mb-4">
        <AnalysisRanges S={S} R={R} price={price} sym={sym} />
        {warns.length > 0 && (
          <div className="an-warns">
            {warns.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </div>
        )}
        <div
          style={{
            display: "flex",
            gap: 8,
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "flex-end",
            marginTop: 16,
          }}
        >
          <button
            className="btn-secondary"
            onClick={() => {
              setS(defaults);
              setMsg("Valores sugeridos repostos (ainda não guardados).");
            }}
          >
            Repor sugeridos
          </button>
          {saved && (
            <button className="btn-secondary" onClick={remove}>
              Apagar previsão
            </button>
          )}
          <button className="btn-primary" disabled={!R.tot} onClick={save}>
            Guardar previsão
          </button>
        </div>
        {msg && (
          <div role="status" style={{ fontSize: 12, color: "var(--muted)", marginTop: 10, textAlign: "right" }}>
            {msg}
          </div>
        )}
        <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 10 }}>
          É uma ferramenta de cálculo com as hipóteses acima, não uma recomendação de investimento.
        </div>
      </div>
      <div className="card mb-4">
        <Shdr title="Margem de segurança" />
        <p className="an-hint" style={{ marginTop: 0 }}>
          Desconto pedido sobre o valor central antes de comprar, para cobrir erros nas hipóteses. Escolhe a margem
          no slider ou num dos passos de 5%.
        </p>
        <div className="an-mos-ctl">
          <label htmlFor="an-mos" className="an-lbl">
            Margem
          </label>
          <input
            id="an-mos"
            type="range"
            className="an-slider"
            min={0}
            max={0.5}
            step={0.05}
            value={mos}
            onChange={(e) => setMos(Math.round(parseFloat(e.currentTarget.value) * 20) / 20)}
          />
          <b className="an-num" style={{ minWidth: 44, textAlign: "right" }}>
            {fn(mos * 100, 0) + "%"}
          </b>
        </div>
        {R.tot ? (
          (() => {
            const c = R.tot.c;
            const buy = c * (1 - mos);
            const actual = price ? 1 - price / c : null;
            const ok = price != null && price <= buy;
            return (
              <>
                <div className="an-mos-stats">
                  <div>
                    <div className="an-lbl">Preço de compra</div>
                    <div className="an-num" style={{ fontSize: 22, fontWeight: 800 }}>
                      {money(buy)}
                    </div>
                    <div className="an-lbl">{money(c) + " − " + fn(mos * 100, 0) + "%"}</div>
                  </div>
                  <div>
                    <div className="an-lbl">Preço de hoje</div>
                    <div className="an-num an-price" style={{ fontSize: 22, fontWeight: 800 }}>
                      {money(price)}
                    </div>
                    <div className="an-lbl" style={{ color: ok ? "var(--green)" : "var(--red)" }}>
                      {price == null
                        ? "Sem preço"
                        : ok
                          ? "Abaixo do preço de compra"
                          : "Acima do preço de compra (" + pct(price / buy - 1) + ")"}
                    </div>
                  </div>
                  <div>
                    <div className="an-lbl">Margem ao preço de hoje</div>
                    <div
                      className="an-num"
                      style={{
                        fontSize: 22,
                        fontWeight: 800,
                        color: actual == null ? undefined : actual >= mos ? "var(--green)" : "var(--red)",
                      }}
                    >
                      {actual == null ? "—" : pct(actual)}
                    </div>
                    <div className="an-lbl">1 − preço ÷ valor central</div>
                  </div>
                </div>
                <div className="an-mos-steps" role="group" aria-label="Margem de segurança em passos de 5%">
                  {MOS_STEPS.map((m) => {
                    const b = c * (1 - m);
                    const under = price != null && price <= b;
                    const sel = Math.abs(m - mos) < 1e-9;
                    return (
                      <button
                        key={m}
                        type="button"
                        className={"an-mos-step" + (sel ? " on" : "") + (under ? " ok" : "")}
                        aria-pressed={sel}
                        onClick={() => setMos(m)}
                        title={
                          under
                            ? "O preço de hoje está abaixo deste preço de compra"
                            : "O preço de hoje está acima deste preço de compra"
                        }
                      >
                        <span>{fn(m * 100, 0) + "%"}</span>
                        <b>{money(b)}</b>
                      </button>
                    );
                  })}
                </div>
                <p className="an-hint">
                  A verde, os passos em que o preço de hoje já está abaixo do preço de compra. A margem é guardada com
                  a previsão.
                </p>
              </>
            );
          })()
        ) : (
          <p className="an-hint">Sem valor central: liga pelo menos um método com hipóteses válidas.</p>
        )}
      </div>
      <div className="card">
        <Shdr title="Que métodos usar em cada tipo de acção" />
        <p className="an-hint" style={{ margin: "-6px 0 10px" }}>
          Usa sempre pelo menos dois: quando concordam, o resultado é mais fiável; quando discordam muito, alguma
          hipótese está errada.
        </p>
        <div style={{ overflowX: "auto" }}>
          <table className="an-tbl an-types">
            <thead>
              <tr>
                <th>Tipo de acção</th>
                {Object.values(ANALYSIS_METHODS).map((n) => (
                  <th key={n}>{n}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {Object.entries(ANALYSIS_TYPES).map(([k, t]) => (
                <tr key={k} className={k === S.type ? "cur" : ""}>
                  <td>
                    <b>{t.n}</b>
                    <br />
                    <span style={{ color: "var(--muted)" }}>{t.list.join(", ")}</span>
                  </td>
                  {ANALYSIS_METHOD_KEYS.map((mk) =>
                    t.use.includes(mk) ? (
                      <td key={mk} className="y">
                        ✓
                      </td>
                    ) : (
                      <td key={mk} className="n">
                        –
                      </td>
                    ),
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
  const body =
    tab === "dcf"
      ? dcfTab()
      : tab === "gordon"
        ? gordonTab()
        : tab === "margens"
          ? margensTab()
          : tab === "pe"
            ? peTab()
            : tab === "graham"
              ? grahamTab()
              : resumo();
  return (
    <div style={{ padding: "0 0 40px" }}>
      {topBar}
      <div className="card mb-4">
        <div className="an-head">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>{"Quanto vale " + name + " (" + ticker + ")?"}</div>
            <div style={{ fontSize: 14, marginTop: 6, maxWidth: "62ch" }}>
              {R.tot && price
                ? [
                    "Com estas hipóteses, o valor fica entre ",
                    <b key="a" className="an-num">
                      {money(R.tot.lo, 0)}
                    </b>,
                    " e ",
                    <b key="b" className="an-num">
                      {money(R.tot.hi, 0)}
                    </b>,
                    ". O preço de hoje, ",
                    <b key="c" className="an-num">
                      {money(price)}
                    </b>,
                    ", fica ",
                    <b key="d">{where}</b>,
                    ".",
                  ]
                : "Liga pelo menos um método com hipóteses válidas."}
            </div>
            <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>
              {saved
                ? "Última análise guardada: " +
                  saved.date.split("-").reverse().join("/") +
                  " · previsão " +
                  money(saved.forecast) +
                  (saved.priceAtAnalysis ? " com o preço a " + money(saved.priceAtAnalysis) : "")
                : "Ainda sem previsão guardada"}
            </div>
          </div>
          <div className="an-stats">
            <div>
              <div className="an-lbl">Valor central</div>
              <div style={{ fontSize: 30, fontWeight: 800, fontFamily: "var(--mono)" }}>
                {R.tot ? money(R.tot.c) : "—"}
              </div>
              <ValueBadge value={R.tot?.c} price={price} />
            </div>
            <div style={{ fontSize: 13, display: "grid", gap: 4 }}>
              <div>
                <span className="an-lbl">{"Intervalo "}</span>
                <b className="an-num">{R.tot ? money(R.tot.lo, 0) + " – " + money(R.tot.hi, 0) : "—"}</b>
              </div>
              <div>
                <span className="an-lbl">{"Preço de hoje "}</span>
                <b className="an-num an-price">{money(price)}</b>
              </div>
              <div>
                <span className="an-lbl">{"Métodos no total "}</span>
                <b className="an-num">{R.on.length ? R.on.map((k) => TAB_NAME[k]).join(", ") : "—"}</b>
              </div>
            </div>
          </div>
          <div className="an-g-box">
            <MosGauge value={R.tot?.c} price={price} target={mos} sym={sym} />
            <div className="an-mos-ctl an-g-ctl">
              <label htmlFor="an-mos-top" className="an-lbl">
                Margem pedida
              </label>
              <input
                id="an-mos-top"
                type="range"
                className="an-slider"
                min={0}
                max={0.5}
                step={0.05}
                value={mos}
                onChange={(e) => setMos(Math.round(parseFloat(e.currentTarget.value) * 20) / 20)}
              />
              <b className="an-num">{fn(mos * 100, 0) + "%"}</b>
            </div>
            <div className="an-lbl" style={{ textAlign: "center" }}>
              {"Preço de compra " + (R.tot ? money(R.tot.c * (1 - mos)) : "—")}
            </div>
          </div>
        </div>
      </div>
      <div className="an-tabs" role="tablist" aria-label="Calculadoras">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "resumo"}
          className={"an-tab" + (tab === "resumo" ? " on" : "")}
          onClick={() => setTab("resumo")}
        >
          Resumo
          <small>{R.tot ? money(R.tot.c, 0) : "—"}</small>
        </button>
        {METHOD_GROUPS.map((g) => (
          <div key={g.n} className="an-tgrp">
            <span className="an-tgl">{g.n}</span>
            <div>
              {g.ks.map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={tab === k}
                  className={"an-tab" + (tab === k ? " on" : "") + (S.use[k] ? "" : " off")}
                  onClick={() => setTab(k)}
                >
                  {TAB_NAME[k]}
                  <small>{R.m[k] ? money(R.m[k]!.c, 0) : "—"}</small>
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
      {body}
    </div>
  );
}
