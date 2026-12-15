import type { AnalysisInputs, AnalysisMethod, AnalysisRange, AnalysisType, AppData } from '../types';
import type { AnalysisResult, AnalysisState } from '../lib/analysis';

type FieldKind = 'pct' | 'money' | 'num' | 'x';
import { useState, useEffect, useMemo } from 'react';
import { Shdr } from '../components/ui';
import { ANALYSIS_METHODS, ANALYSIS_METHOD_KEYS, ANALYSIS_TYPES, analysisCalc, analysisDcf, analysisDefaults, analysisUseOf, analysisWarnings, buildAnalysisEntry, clampNum, isNum } from '../lib/analysis';
import { fn } from '../lib/fifo';
import { buildQualMap, getQual } from '../lib/portfolio';

// A number field that shows percentages as 4,5 (for 0.045) and accepts a comma or a dot.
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
  const show = (v: number | null) =>
    v == null || !Number.isFinite(v)
      ? ""
      : String(Math.round((kind === "pct" ? v * 100 : v) * 100) / 100).replace(".", ",");
  const parse = (t: string) => {
    const v = parseFloat(String(t).replace(",", "."));
    return Number.isFinite(v) ? (kind === "pct" ? v / 100 : v) : null;
  };
  const [text, setText] = useState(show(value));
  // Follow outside changes (another ticker, suggested values) without rewriting what is being typed.
  useEffect(() => {
    const cur = parse(text);
    const same = cur == null ? value == null : value != null && Math.abs(cur - value) < 1e-9;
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
      <span className="an-unit">{kind === "pct" ? "%" : kind === "x" ? "x" : ""}</span>
    </span>
  );
}
// Slider range for a field. Rates and multiples have fixed ranges; money values are per share,
// so their range follows the suggested value and the share price (net debt can be negative).
const FIELD_RANGE: Partial<Record<keyof AnalysisInputs, [number, number, number]>> = {
  g1: [-0.1, 0.25, 0.005],
  gt: [0, 0.05, 0.0025],
  r: [0.04, 0.15, 0.0025],
  dg: [0, 0.12, 0.0025],
  rd: [0.04, 0.15, 0.0025],
  peL: [1, 60, 0.5],
  peM: [1, 60, 0.5],
  peH: [1, 60, 0.5],
};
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
  const top = Math.max(2 * Math.abs(suggested ?? 0), 0.25 * (price ?? 0), Math.abs(value ?? 0), 1);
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
  const fromSaved = (): AnalysisState | null => {
    if (!defaults || !saved?.type || !ANALYSIS_TYPES[saved.type]) return defaults;
    return {
      ...defaults,
      ...(saved.inputs as Partial<AnalysisInputs>),
      type: saved.type,
      use: { ...defaults.use, ...saved.use },
    };
  };
  const [S, setS] = useState(fromSaved);
  const [msg, setMsg] = useState("");
  const [mos, setMos] = useState(saved?.mos ?? MOS_DEFAULT);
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
  const pct = (v: number | null | undefined) => (isNum(v) ? fn(v * 100, 1) + "%" : "—");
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
  const field = (k: keyof AnalysisInputs, label: string, kind: FieldKind) => {
    const [lo, hi, step] = fieldRange(k, S[k], defaults?.[k], price);
    const v = S[k];
    return (
      <div className="an-row an-row-sl" key={k}>
        <label htmlFor={"an-" + k}>{label + (kind === "money" ? " (" + sym + ")" : "")}</label>
        <AnalysisField id={"an-" + k} kind={kind} value={v} onChange={(x) => set(k, x)} />
        <input
          type="range"
          className="an-slider"
          aria-label={label}
          min={lo}
          max={hi}
          step={step}
          value={v ?? Math.min(Math.max(0, lo), hi)}
          onChange={(e) => set(k, Math.round(parseFloat(e.currentTarget.value) / step) * step)}
        />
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
  const D = R.m.dcf?.D;
  // DCF sensitivity: discount rate ± 1 p.p. against growth in years 1–5 ± 2 p.p.
  const rs = [-0.01, -0.005, 0, 0.005, 0.01].map((d) => (S.r ?? 0) + d),
    gs = [-0.02, -0.01, 0, 0.01, 0.02].map((d) => (S.g1 ?? 0) + d);
  const sensOk = (S.fcf ?? 0) > 0 && isNum(S.r) && isNum(S.g1) && isNum(S.gt);
  return (
    <div style={{ padding: "0 0 40px" }}>
      {topBar}
      <div className="card mb-4">
        <div className="an-head">
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: 22, fontWeight: 800 }}>
              {"Quanto vale " + name + " (" + ticker + ")?"}
            </div>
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
              <UpsideTag value={R.tot?.c} price={price} />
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
                <span className="an-lbl">{"O preço pede "}</span>
                <b className="an-num">{S.use.dcf ? pct(R.impl) : "—"}</b>
                <span className="an-lbl">{" de crescimento nos anos 1–5"}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
      <div className="an-main">
        <div className="card an-panel">
          <div className="an-grp">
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
            <p className="an-hint">
              {"Ex.: " +
                T.ex +
                ". Melhor aqui: " +
                T.use.map((k) => ANALYSIS_METHODS[k]).join(", ") +
                ". " +
                T.t}
            </p>
          </div>
          <div className="an-grp">
            <h3>DCF</h3>
            {field("fcf", "Fluxo de caixa livre por acção", "money")}
            {field("nd", "Dívida líquida por acção", "money")}
            {field("g1", "Crescimento anos 1–5", "pct")}
            <p className="an-hint">Nos anos 6–10 cresce metade disto.</p>
            {field("gt", "Crescimento perpétuo", "pct")}
            {field("r", "Taxa de desconto", "pct")}
          </div>
          <div className="an-grp">
            <h3>Gordon (dividendos)</h3>
            {field("d0", "Dividendo anual por acção", "money")}
            {field("dg", "Crescimento do dividendo", "pct")}
            {field("rd", "Retorno exigido", "pct")}
          </div>
          <div className="an-grp">
            <h3>P/E previsto</h3>
            {field("eps", "Lucro por acção previsto", "money")}
            {field("peL", "P/E baixo (quartil)", "x")}
            {field("peM", "P/E habitual (mediana)", "x")}
            {field("peH", "P/E alto (quartil)", "x")}
            <p className="an-hint">Usa a história do P/E previsto, não a do P/E dos últimos 12 meses.</p>
          </div>
          <div className="an-grp">
            <h3>Graham</h3>
            {field("epsT", "Lucro por acção, 12 meses", "money")}
            {field("bv", "Valor contabilístico por acção", "money")}
          </div>
          <div className="an-grp">
            <h3>Métodos a contar no total</h3>
            <div className="an-pills">
              {(Object.entries(ANALYSIS_METHODS) as [AnalysisMethod, string][]).map(([k, n]) => (
                <button
                  key={k}
                  type="button"
                  className={"an-pill" + (S.use[k] ? " on" : "")}
                  aria-pressed={!!S.use[k]}
                  onClick={() => toggle(k)}
                >
                  {n}
                </button>
              ))}
            </div>
            <p className="an-hint">Ficam sempre pelo menos dois métodos ligados.</p>
          </div>
        </div>
        <div className="an-res">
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
              <div
                role="status"
                style={{ fontSize: 12, color: "var(--muted)", marginTop: 10, textAlign: "right" }}
              >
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
              Desconto pedido sobre o valor central antes de comprar, para cobrir erros nas hipóteses. Escolhe a
              margem no slider ou num dos passos de 5%.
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
                      A verde, os passos em que o preço de hoje já está abaixo do preço de compra. A margem é
                      guardada com a previsão.
                    </p>
                  </>
                );
              })()
            ) : (
              <p className="an-hint">Sem valor central: liga pelo menos um método com hipóteses válidas.</p>
            )}
          </div>
          <div className="card mb-4">
            <Shdr title="A conta de cada método" />
            <div className="an-sums">
              <p>
                <b>{"DCF. "}</b>
                {D
                  ? [
                      "Fluxo de ",
                      money(S.fcf),
                      " a crescer ",
                      pct(S.g1),
                      " (anos 1–5) e ",
                      pct((S.g1 ?? 0) / 2),
                      " (6–10), a ",
                      pct(S.r),
                      ": ",
                      <code key={1}>{money(D.pv)}</code>,
                      " dos 10 anos + ",
                      <code key={2}>{money(D.tv)}</code>,
                      " de valor terminal − ",
                      <code key={3}>{money(S.nd || 0)}</code>,
                      " de dívida = ",
                      <code key={4}>{money(D.v)}</code>,
                      ".",
                    ]
                  : "sem leitura."}
              </p>
              <p>
                <b>{"Gordon. "}</b>
                {R.m.gordon
                  ? [
                      "Próximo dividendo ",
                      money((S.d0 ?? 0) * (1 + (S.dg ?? 0))),
                      " ÷ (",
                      pct(S.rd),
                      " − ",
                      pct(S.dg),
                      ") = ",
                      <code key={1}>{money(R.m.gordon.c)}</code>,
                      ".",
                    ]
                  : "sem leitura."}
              </p>
              <p>
                <b>{"P/E previsto. "}</b>
                {R.m.pe
                  ? [
                      money(S.eps),
                      " × ",
                      fn(S.peM, 1),
                      " = ",
                      <code key={1}>{money(R.m.pe.c)}</code>,
                      " (de ",
                      money(R.m.pe.lo),
                      " a ",
                      money(R.m.pe.hi),
                      " com ",
                      fn(S.peL, 1),
                      " e ",
                      fn(S.peH, 1),
                      ").",
                    ]
                  : "sem leitura."}
              </p>
              <p>
                <b>{"Graham. "}</b>
                {R.m.graham
                  ? [
                      "√(22,5 × ",
                      money(S.epsT),
                      " × ",
                      money(S.bv),
                      ") = ",
                      <code key={1}>{money(R.m.graham.c)}</code>,
                      ".",
                    ]
                  : "sem leitura."}
              </p>
              <p>
                <b>{"Rendimento do dividendo hoje: "}</b>
                {S.d0 != null && S.d0 > 0 && price ? pct(S.d0 / price) : "—"}.
              </p>
              <p className="an-hint">
                Graham (√(22,5 × lucro × valor contabilístico)) foi pensado para bancos e empresas com activos
                físicos: numa marca o valor da marca não está no balanço e as recompras encolhem o capital
                próprio. Com capital próprio negativo não tem leitura.
              </p>
            </div>
          </div>
          <div className="card mb-4">
            <Shdr title="DCF: taxa de desconto × crescimento" />
            <p className="an-hint" style={{ margin: "-6px 0 10px" }}>
              Valor por acção para cada par de hipóteses. A célula destacada são as tuas hipóteses; a verde,
              as que dão um valor acima do preço de hoje.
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
          <div className="card">
            <Shdr title="Que métodos usar em cada tipo de acção" />
            <p className="an-hint" style={{ margin: "-6px 0 10px" }}>
              Usa sempre pelo menos dois: quando concordam, o resultado é mais fiável; quando discordam muito,
              alguma hipótese está errada.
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
        </div>
      </div>
    </div>
  );
}
