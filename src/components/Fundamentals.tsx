import { useEffect, useState } from 'react';
import type { Config, Position, SetState, Thesis, Theses } from '../types';
import { fetchFinnhubEarnings, fetchFinnhubFundamentals, fetchFinnhubReported, finnhubSymbol, mergeFinnhubMetrics, mergeFinnhubReported } from '../lib/finnhubFundamentals';
import { readPriceKey } from '../lib/priceApi';
import { isoDay } from '../lib/dates';
import { errMessage } from '../lib/utils';
import { applyPasted, dpsDiffs, parsePastedTable } from '../lib/pasteTable';
import type { FundCard, FundChart, Tone } from '../lib/fundamentals';
import { fundamentalCards } from '../lib/fundamentals';
import { bigMoney, dec, money, pct } from '../lib/safety';
import { InfoTooltip } from './ui';

// Series colours: validated pair for the dark surface (CVD-safe); one series uses the first.
const SERIES = ["var(--green)", "#8b5cf6"];
const toneClass = (t: Tone) => (t ? " fd-" + t : "");

/** Stock page: fundamentals cards (template; numbers come from theses[t].fundamentals and .safety). */
export function Fundamentals({
  p,
  thesis,
  ticker,
  setTeses,
  cfg,
}: {
  p: Position;
  thesis?: Thesis;
  ticker?: string;
  setTeses?: SetState<Theses | null>;
  cfg?: Config | null;
}) {
  const cards = fundamentalCards(p, thesis);
  const [pasting, setPasting] = useState(false);
  const [fh, setFh] = useState<{ busy?: boolean; msg?: string; bad?: boolean }>({});
  const fhSymbol = finnhubSymbol(p, cfg);
  async function fromFinnhub() {
    if (!setTeses || !ticker) return;
    const key = readPriceKey("finnhub");
    if (!key) return setFh({ msg: "Falta a chave do Finnhub (Config → Cotações).", bad: true });
    if (!fhSymbol) return setFh({ msg: "O plano grátis do Finnhub só tem acções cotadas nos EUA.", bad: true });
    setFh({ busy: true, msg: "A pedir ao Finnhub…" });
    // Three free endpoints, one after the other; one failing does not stop the others.
    const today = isoDay(new Date());
    const errors: string[] = [];
    const get = async (fn: () => Promise<any>) => {
      try {
        return await fn();
      } catch (e) {
        errors.push(errMessage(e));
        return null;
      }
    };
    const metric = await get(() => fetchFinnhubFundamentals(fhSymbol, key));
    const reported = await get(() => fetchFinnhubReported(fhSymbol, key));
    const earnings = await get(() => fetchFinnhubEarnings(fhSymbol, key));
    let next = thesis;
    let count = 0;
    if (metric) {
      const r = mergeFinnhubMetrics(next, metric, today);
      next = r.thesis;
      count += r.filled.length;
    }
    if (reported || earnings) {
      const r = mergeFinnhubReported(next, reported, earnings, today);
      next = r.thesis;
      count += r.filled.length;
    }
    if (count && next) {
      const done = next;
      setTeses((prev) => ({ ...(prev || {}), [ticker]: done }));
    }
    const noReports = reported && !(Array.isArray(reported.data) && reported.data.some((r: any) => /^10-K/.test(String(r?.form || ""))));
    const msg =
      (count ? `Finnhub: ${count} campos preenchidos (só os que faltavam).` : "Finnhub: nada novo, a tese já tem estes dados.") +
      (noReports ? " Sem contas anuais 10-K na SEC para esta empresa." : "") +
      (errors.length ? " Falhou: " + errors[0] : "");
    setFh({ msg, bad: !count && errors.length > 0 });
  }
  const [charts, setCharts] = useState<FundChart[] | null>(null);
  const cur = thesis?.fundamentals?.currency || thesis?.safety?.currency;
  const counted = cards;
  const filled = counted.filter((c) => c.value != null || c.charts?.length).length;
  const meta = thesis?.fundamentals;
  return (
    <div className="card fd-card mb-4">
      <div className="fd-head" style={{ position: "relative", paddingRight: setTeses && ticker ? 230 : 0 }}>
        <div className="sf-title">Fundamentais</div>
        {setTeses && ticker && (
          <div className="fd-paste">
            <button
              className="fb"
              onClick={fromFinnhub}
              disabled={fh.busy || !fhSymbol}
              title={fhSymbol ? "Preencher só as métricas em falta com os dados grátis do Finnhub" : "O plano grátis do Finnhub só tem acções cotadas nos EUA"}
            >
              {fh.busy ? "A pedir…" : "Completar (Finnhub)"}
            </button>
            <button className="fb" onClick={() => setPasting(true)} title="Colar a tabela de métricas por ano copiada do teu site">
              Colar dados
            </button>
          </div>
        )}
        <div className="sf-sub">
          {filled
            ? `${filled} de ${counted.length} cartões com dados` + (meta?.asOf ? ` · ${meta.asOf}` : "") + (meta?.source ? ` · ${meta.source}` : "")
            : "Sem dados ainda: a preencher na tese, secções fundamentals e safety."}
        </div>
        {fh.msg && <div className="sf-sub" style={{ color: fh.bad ? "var(--red)" : "var(--muted)" }}>{fh.msg}</div>}
      </div>
      <div className="fd-grid">
        {cards.map((c) => (
          <CardView key={c.key} c={c} onChart={c.charts?.length ? () => setCharts(c.charts as FundChart[]) : undefined} />
        ))}
      </div>
      {pasting && setTeses && ticker && (
        <PasteDialog
          ticker={ticker}
          thesis={thesis}
          onClose={() => setPasting(false)}
          onSave={(next) => {
            setTeses((prev) => ({ ...(prev || {}), [ticker]: next }));
            setPasting(false);
          }}
        />
      )}
      {charts && <ChartModal charts={charts} cur={cur} onClose={() => setCharts(null)} />}
    </div>
  );
}

function CardView({ c, onChart }: { c: FundCard; onChart?: () => void }) {
  return (
    <div className={"fd-item" + (c.value == null ? " fd-empty" : "")}>
      <div className="fd-top">
        <span className="kpi-label" style={{ marginBottom: 0 }}>
          {c.title}
          {c.info && <InfoTooltip text={c.info} />}
        </span>
        {onChart && (
          <button className="fd-chart-btn" onClick={onChart} title="Ver evolução por ano" aria-label={"Gráfico: " + c.title}>
            <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
              <rect x="2" y="8" width="3" height="6" rx="1" />
              <rect x="6.5" y="4" width="3" height="10" rx="1" />
              <rect x="11" y="6" width="3" height="8" rx="1" />
            </svg>
          </button>
        )}
      </div>
      <div className="fd-main">
        <span className={"fd-val" + toneClass(c.tone)}>{c.value ?? "—"}</span>
        {c.caption && <span className="fd-cap">{c.caption}</span>}
        {c.badge && <span className="fd-badge">{c.badge}</span>}
      </div>
      {c.subs.length > 0 && (
        <div className="fd-subs" style={{ gridTemplateColumns: `repeat(${c.subs.length},minmax(0,1fr))` }}>
          {c.subs.map((s) => (
            <div key={s.label}>
              <div className="fd-sl">{s.label}</div>
              <div className={"fd-sv" + toneClass(s.tone)}>{s.value ?? "—"}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Bars per year (one or two series) on a single axis, with hover tooltip and a table view. */
function ChartModal({ charts, cur: amountCur, onClose }: { charts: FundChart[]; cur?: string; onClose: () => void }) {
  const [tab, setTab] = useState(0);
  const chart = charts[Math.min(tab, charts.length - 1)];
  const ratio = chart.unit === "pct" || chart.unit === "x";
  const cur = ratio ? undefined : amountCur;
  const [hover, setHover] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  useEffect(() => {
    // Capture phase: Escape closes the popup only, not the stock page behind it.
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  const fmt = (v: number) =>
    chart.unit === "big" ? bigMoney(v, cur) : chart.unit === "pct" ? pct(v, 2) : chart.unit === "x" ? dec(v, 2) + "x" : money(v, cur);
  const years = [...new Set(chart.series.flatMap((s) => Object.keys(s.data)))].sort();
  const vals = chart.series.flatMap((s) => Object.values(s.data));
  // Axis in a fixed scale named in the title ("mil milhões"), with round tick values.
  const absMax = Math.max(...vals.map(Math.abs), 0);
  const scale = chart.unit === "big" ? (absMax >= 1e9 ? 1e9 : absMax >= 1e6 ? 1e6 : 1) : chart.unit === "pct" ? 0.01 : 1;
  const scaleName = scale === 1e9 ? "mil milhões" : scale === 1e6 ? "milhões" : "";
  const raw = (Math.max(0, ...vals) - Math.min(0, ...vals)) / scale / 4 || 1;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * mag >= raw) || 10) * mag * scale;
  const max = Math.ceil(Math.max(0, ...vals) / step) * step;
  const min = Math.floor(Math.min(0, ...vals) / step) * step;
  const tickFmt = (v: number) =>
    (v / scale).toLocaleString("pt-PT", { maximumFractionDigits: chart.unit === "share" || chart.unit === "x" ? 2 : 1 }) +
    (chart.unit === "pct" ? "%" : chart.unit === "x" ? "x" : "");
  const W = 720,
    H = 300,
    PL = 44,
    PR = 8,
    PT = 8,
    PB = 28;
  const iw = W - PL - PR,
    ih = H - PT - PB;
  const y = (v: number) => PT + ((max - v) / (max - min || 1)) * ih;
  const slot = iw / Math.max(1, years.length);
  const ns = chart.series.length;
  const bw = Math.max(2, Math.min(18, (slot - 4 - (ns - 1) * 2) / ns));
  const ticks = Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);
  const labelEvery = Math.ceil(years.length / 12);
  return (
    <div className="fd-modal" onClick={onClose} role="dialog" aria-modal="true" aria-label={chart.title}>
      <div className="fd-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="fd-modal-head">
          <div className="sf-title">{chart.title + (cur || scaleName ? ` (${[cur, scaleName].filter(Boolean).join(", ")})` : "")}</div>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button className={"fb" + (table ? " on" : "")} onClick={() => setTable((t) => !t)}>
              {table ? "Gráfico" : "Tabela"}
            </button>
            <button className="fd-x" onClick={onClose} aria-label="Fechar">
              ×
            </button>
          </div>
        </div>
        {charts.length > 1 && (
          <div className="fd-tabs" role="tablist">
            {charts.map((c, i) => (
              <button key={c.title} role="tab" aria-selected={i === tab} className={"fb" + (i === tab ? " on" : "")} onClick={() => { setTab(i); setHover(null); }}>
                {c.title}
              </button>
            ))}
          </div>
        )}
        {ns > 1 && (
          <div className="fd-legend">
            {chart.series.map((s, i) => (
              <span key={s.name}>
                <i style={{ background: SERIES[i] }} />
                {s.name}
              </span>
            ))}
          </div>
        )}
        {table ? (
          <div className="card-table overflow-x-auto">
            <table>
              <thead>
                <tr>
                  <th style={{ textAlign: "left" }}>Ano</th>
                  {chart.series.map((s) => (
                    <th key={s.name}>{s.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {years.map((yr) => (
                  <tr key={yr}>
                    <td style={{ textAlign: "left" }}>{yr}</td>
                    {chart.series.map((s) => (
                      <td key={s.name}>{s.data[yr] != null ? fmt(s.data[yr]) : "—"}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div style={{ position: "relative" }}>
            <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: "block" }} onMouseLeave={() => setHover(null)}>
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={PL} x2={W - PR} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
                  <text x={PL - 6} y={y(t) + 3} textAnchor="end" fontSize={10} fill="var(--muted)">
                    {tickFmt(t)}
                  </text>
                </g>
              ))}
              {years.map((yr, i) => {
                const x0 = PL + i * slot + (slot - (ns * bw + (ns - 1) * 2)) / 2;
                return (
                  <g key={yr} onMouseEnter={() => setHover(i)}>
                    <rect x={PL + i * slot} y={PT} width={slot} height={ih} fill={hover === i ? "rgba(255,255,255,.04)" : "transparent"} />
                    {chart.series.map((s, k) => {
                      const v = s.data[yr];
                      if (v == null) return null;
                      const top = Math.min(y(v), y(0));
                      const h = Math.max(1, Math.abs(y(v) - y(0)));
                      return <rect key={s.name} x={x0 + k * (bw + 2)} y={top} width={bw} height={h} rx={Math.min(4, bw / 2)} fill={SERIES[k]} />;
                    })}
                    {i % labelEvery === 0 && (
                      <text x={PL + i * slot + slot / 2} y={H - 10} textAnchor="middle" fontSize={10} fill="var(--muted)">
                        {yr}
                      </text>
                    )}
                  </g>
                );
              })}
              <line x1={PL} x2={W - PR} y1={y(0)} y2={y(0)} stroke="var(--muted)" strokeWidth={1} />
            </svg>
            {hover != null && (
              <div className="fd-tip" style={((x) => ({ left: `${x}%`, transform: `translateX(-${x}%)` }))(((PL + hover * slot + slot / 2) / W) * 100)}>
                <b>{years[hover]}</b>
                {chart.series.map((s, i) => (
                  <div key={s.name}>
                    <i style={{ background: SERIES[i] }} />
                    {s.name + ": " + (s.data[years[hover]] != null ? fmt(s.data[years[hover]]) : "—")}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/** Paste a yearly metrics table, preview what was understood, and save it into the thesis on confirm. */
function PasteDialog({ ticker, thesis, onClose, onSave }: { ticker: string; thesis?: Thesis; onClose: () => void; onSave: (t: Thesis) => void }) {
  const [text, setText] = useState("");
  const [off, setOff] = useState<Record<string, boolean>>({});
  const [replaceDps, setReplaceDps] = useState(false);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);
  const parsed = parsePastedTable(text);
  const known = parsed.rows.filter((r) => r.key);
  const unknown = parsed.rows.filter((r) => !r.key);
  const chosen = known.filter((r) => !off[r.label]);
  const dpsRow = known.find((r) => r.key === "dps");
  const diffs = dpsRow ? dpsDiffs(thesis, dpsRow) : [];
  const divCur = thesis?.dividends?.currency;
  const fmtV = (r: { isPct: boolean }, v: number | null) => (v == null ? "—" : r.isPct ? pct(v, 2) : dec(v, 2));
  const today = new Date().toISOString().slice(0, 10);
  return (
    <div className="fd-modal" onClick={onClose} role="dialog" aria-modal="true" aria-label={"Colar dados: " + ticker}>
      <div className="fd-modal-box" onClick={(e) => e.stopPropagation()}>
        <div className="fd-modal-head">
          <div className="sf-title">{"Colar dados — " + ticker}</div>
          <button className="fd-x" onClick={onClose} aria-label="Fechar">
            ×
          </button>
        </div>
        <div className="kpi-sub" style={{ marginBottom: 8 }}>
          No teu site, selecciona a tabela (do título "Income Statement" à última linha), copia e cola aqui. Só anos completos vão para o histórico; o LTM fica guardado à parte.
        </div>
        <textarea
          className="fd-paste-in"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={"Income Statement\tLTM\tDec '25\tDec '24 …\nPayout Ratio\t58.67%\t59.73% …"}
          rows={6}
          autoFocus
        />
        {text.trim() && !known.length && (
          <div className="kpi-sub" style={{ color: "var(--red)", marginTop: 8 }}>
            Não reconheci nenhuma linha. Confirma que copiaste também a linha dos anos (LTM, Dec '25…).
          </div>
        )}
        {known.length > 0 && (
          <>
            <div className="kpi-sub" style={{ margin: "10px 0 6px" }}>
              {`Anos ${parsed.years[parsed.years.length - 1]}–${parsed.years[0]}` +
                (parsed.fyEnd && parsed.fyEnd !== 12 ? ` · ano fiscal termina em ${["", "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"][parsed.fyEnd]}` : "") +
                " · desmarca as linhas que não fazem sentido para esta empresa"}
            </div>
            <div className="card-table overflow-x-auto">
              <table>
                <thead>
                  <tr>
                    <th />
                    <th style={{ textAlign: "left" }}>Métrica</th>
                    <th>Anos</th>
                    <th>{"Último (" + parsed.years[0] + ")"}</th>
                    <th>LTM</th>
                  </tr>
                </thead>
                <tbody>
                  {known.map((r) => (
                    <tr key={r.label}>
                      <td>
                        <input type="checkbox" checked={!off[r.label]} onChange={(e) => setOff((o) => ({ ...o, [r.label]: !e.target.checked }))} aria-label={"Incluir " + r.title} />
                      </td>
                      <td style={{ textAlign: "left" }}>{r.title}</td>
                      <td>{Object.keys(r.years).length}</td>
                      <td>{fmtV(r, r.years[String(parsed.years[0])] ?? null)}</td>
                      <td>{fmtV(r, r.ltm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {unknown.length > 0 && <div className="kpi-sub" style={{ marginTop: 6 }}>{"Ignoradas (não reconhecidas): " + unknown.map((r) => r.label).join(", ")}</div>}
            {dpsRow && !off[dpsRow.label] && (
              <div className="kpi-sub" style={{ marginTop: 8 }}>
                {`Dividendo por acção: preenche os anos em falta na tese${divCur ? ` (moeda da tese: ${divCur}; confirma que a tabela está na mesma)` : ""}.`}
                {diffs.length > 0 && (
                  <label style={{ display: "block", marginTop: 4 }}>
                    <input type="checkbox" checked={replaceDps} onChange={(e) => setReplaceDps(e.target.checked)} />{" "}
                    {`Substituir também ${diffs.length} ano(s) diferentes: ` + diffs.map((d) => `${d.year} ${dec(d.old, 2)}→${dec(d.new, 2)}`).join(", ")}
                  </label>
                )}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 12 }}>
              <button className="fb" onClick={onClose}>
                Cancelar
              </button>
              <button className="fb on" disabled={!chosen.length} onClick={() => onSave(applyPasted(thesis, chosen, parsed.fyEnd, replaceDps, today))}>
                {`Gravar ${chosen.length} métrica(s)`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
