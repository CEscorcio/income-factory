import { ScoreLegend } from '../components/ScoreLegend';
import type { AppData, BenchmarkSeries, Config, FileLink, StatusMsg } from '../types';
import { fileSyncSupported } from '../lib/fileSync';
import { isoDay } from '../lib/dates';
import { errMessage } from '../lib/utils';
import { useState } from 'react';
import { DividendDatesButton } from '../components/DividendDatesButton';
import { EarningsDatesButton } from '../components/EarningsDatesButton';
import { MicroLabel, Shdr } from '../components/ui';
import { fetchBenchmarkCache } from '../lib/benchmarks';
import { earliestDataDate, fetchEcbHistory, fetchEcbRates } from '../lib/fx';
import { readPriceKey } from '../lib/priceApi';
import { ResetButton } from './HoldingsPage';
import { Income } from './IncomeTab';
import { PricePanel } from './PricePanel';

export function Conf({
  wealth,
  cfg,
  setCfg,
  pos,
  setPos,
  sold,
  income,
  qual,
  setQual,
  onReset,
  exportCSV,
  importData,
  exportData,
  fileLink,
  onLinkFile,
  onResumeFile,
  onUnlinkFile,
}: Pick<AppData, 'wealth' | 'cfg' | 'setCfg' | 'pos' | 'setPos' | 'sold' | 'setSold' | 'income' | 'qual' | 'setQual'> & {
  onReset: () => void;
  exportCSV: () => void;
  importData: () => void;
  exportData: () => void;
  fileLink?: FileLink | null;
  onLinkFile?: () => void;
  onResumeFile?: () => void;
  onUnlinkFile?: () => void;
}) {
  const [confTab, setConfTab] = useState("config");
  const [fxStatus, setFxStatus] = useState<StatusMsg | null>(null);
  const updateFxFromEcb = async () => {
    setFxStatus({ loading: true, text: "A obter taxa do BCE…" });
    try {
      const { date, rates } = await fetchEcbRates();
      const usd = Math.round(rates.USD * 10000) / 10000;
      const next: Partial<Config> = { fxEurUsd: usd, fxEurUsdAsOf: date };
      // Daily history used by the Tax page: fill everything from the first
      // transaction (or the last stored day) up to today with ECB reference rates.
      const old = cfg?.fxHistory && typeof cfg.fxHistory.rates === "object" ? cfg.fxHistory : null;
      const need = earliestDataDate(pos, sold);
      const known = Object.keys(old?.rates || {}).sort();
      const start = known.length && known[0] <= need ? known[known.length - 1] : need;
      setFxStatus({ loading: true, text: "A obter histórico do BCE desde " + start + "…" });
      const hist = await fetchEcbHistory(start);
      const merged = { ...(old?.rates || {}), ...hist, [date]: usd };
      const days = Object.keys(merged).sort();
      next.fxHistory = {
        ...(old || {}),
        unit: "USD por 1 EUR",
        source:
          "BCE · taxas de referência diárias do euro (via Frankfurter)" +
          (old?.source && !/BCE/.test(old.source) ? " · antes: " + old.source : ""),
        asOf: days[days.length - 1],
        rates: merged,
      };
      setCfg((c) => ({ ...c, ...next }));
      setFxStatus({
        text: `Actualizado: ${usd.toFixed(4)} (BCE, ${date}) · histórico ${days[0]} → ${days[days.length - 1]} (${Object.keys(hist).length} dias novos)`,
      });
    } catch (error) {
      setFxStatus({ error: true, text: errMessage(error) });
    }
  };
  const [benchStatus, setBenchStatus] = useState<StatusMsg | null>(null);
  const updateBenchmarks = async () => {
    const key = readPriceKey("alphavantage");
    if (!key) {
      setBenchStatus({ error: true, text: "Falta a chave do Alpha Vantage (Config → Cotações online)." });
      return;
    }
    try {
      const next = await fetchBenchmarkCache(cfg?.benchmarkCache, key, (text) =>
        setBenchStatus({ loading: true, text }),
      );
      // The loop takes ~13 s per benchmark: apply to the latest config, not the one captured at click time.
      setCfg((c) => ({
        ...c,
        benchmarkCache: next,
        benchmarkCheckedAt: new Date().toISOString().slice(0, 10),
      }));
      setBenchStatus({ text: "Actualizado com dados até " + next.asOf + "." });
    } catch (error) {
      setBenchStatus({ error: true, text: errMessage(error) });
    }
  };
  const tabBtn = (id: string, label: string) => (
    <button key={id} className={"fb" + (confTab === id ? " on" : "")} onClick={() => setConfTab(id)}>
      {label}
    </button>
  );
  return (
    <div>
      <div className="flex gap-2 mb-4 border-b border-[var(--border)] pb-3">
        {tabBtn("config", "Configurações")}
        {tabBtn("metricas", "Quality Score")}
      </div>
      {
        /* ── Config tab (original Conf layout) ── */
        confTab === "config" && (
          <div className="conf-split">
            <div className="flex flex-col gap-4">
              <div className="card-sm">
                <Shdr title="Dados" />
                <p style={{ fontSize: 13, color: "var(--muted)", marginBottom: 14, lineHeight: 1.6 }}>{""}</p>
                <div className="input-row">
                  {MicroLabel("income-factory.json — Todos os dados", { mb: 8 })}
                  <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
                    Posições, transacções, métricas, configuração, património, teses e histórico num só
                    ficheiro. Importar substitui os dados actuais. Guarda o ficheiro exportado fora do
                    browser.
                  </div>
                  <div className="flex gap-1.5">
                    <button className="btn-primary ml-0 flex-1" onClick={importData}>
                      Importar
                    </button>
                    <button className="btn-secondary ml-0 flex-1" onClick={exportData}>
                      Exportar
                    </button>
                  </div>
                </div>
                {fileSyncSupported() && onLinkFile && (
                  <div className="input-row">
                    {MicroLabel("Gravar sempre no ficheiro", { mb: 8 })}
                    <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
                      {!fileLink
                        ? "Escolhe o ficheiro (ou cria um novo) e cada alteração passa a ser gravada lá, sem exportar. Só neste browser, no computador; no telemóvel continua a exportar."
                        : fileLink.state === "on"
                          ? "A gravar em " + fileLink.name + (fileLink.savedAt ? " · última gravação às " + fileLink.savedAt : "") + "."
                          : fileLink.state === "paused"
                            ? "Ligado a " + fileLink.name + ", em pausa: o browser pede outra vez autorização para escrever no ficheiro."
                            : "Falhou a gravação em " + fileLink.name + ": " + (fileLink.error || "erro desconhecido") + "."}
                    </div>
                    <div className="flex gap-1.5">
                      {!fileLink && (
                        <button className="btn-secondary ml-0 flex-1" onClick={onLinkFile}>
                          Escolher ficheiro…
                        </button>
                      )}
                      {fileLink && fileLink.state !== "on" && (
                        <button className="btn-primary ml-0 flex-1" onClick={onResumeFile}>
                          Retomar gravação
                        </button>
                      )}
                      {fileLink && (
                        <button className="btn-secondary ml-0 flex-1" onClick={onUnlinkFile}>
                          Desligar
                        </button>
                      )}
                    </div>
                  </div>
                )}
                <div className="input-row">
                  {MicroLabel("Cotações, datas de dividendos e resultados", { mb: 8 })}
                  <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
                    Cotações online para rever e aplicar no painel de preços, datas e valores de dividendos (Alpha
                    Vantage) para o calendário de dividendos, e datas de resultados (Finnhub) para os Próximos
                    eventos do Dashboard.
                  </div>
                  <div className="btn-row">
                    <button
                      className="btn-secondary ml-0"
                      style={{ fontSize: 12, padding: "5px 10px" }}
                      title="Actualizar as cotações online: revês e aplicas no painel de preços abaixo"
                      onClick={() => {
                        // Same request as the top bar's Cotações button: the price panel fetches and shows the review.
                        window.__priceRunRequested = true;
                        window.dispatchEvent(new Event("price-run-request"));
                      }}
                    >
                      ↻ Cotações
                    </button>
                    <DividendDatesButton pos={pos} cfg={cfg} setCfg={setCfg} />
                    <EarningsDatesButton pos={pos} cfg={cfg} />
                  </div>
                </div>
                <PricePanel cfg={cfg} setCfg={setCfg} pos={pos} setPos={setPos} wealth={wealth} />
                <div className="cfg-pair">
                  <div className="input-row cfg-pair-cell">
                    {MicroLabel("Export CSV Completo", { mb: 4 })}
                    <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
                      Exporta todos os dados da aplicação para um ficheiro.
                    </div>
                    <button className="btn-tertiary ml-0 w-full" onClick={exportCSV}>
                      Exportar CSV
                    </button>
                  </div>
                  <div className="input-row cfg-pair-cell">
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: "var(--red)",
                        textTransform: "uppercase",
                        letterSpacing: ".06em",
                        marginBottom: 4,
                      }}
                    >
                      Reset
                    </div>
                    <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
                      Apaga todos os dados guardados neste dispositivo.
                    </div>
                    <ResetButton onReset={onReset} />
                  </div>
                </div>
              </div>
              <div className="card-sm">
                <Shdr title="Preferências" />
                <div className="pref-grid">
                  <div className="pref-cell">
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>EUR / USD</div>
                      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                        {"Taxa de câmbio" + (cfg?.fxEurUsdAsOf ? " · " + cfg.fxEurUsdAsOf : "")}
                      </div>
                      {fxStatus && (
                        <div
                          style={{
                            fontSize: 11,
                            color: fxStatus.error ? "var(--red)" : "var(--green)",
                            marginTop: 2,
                          }}
                        >
                          {fxStatus.text}
                        </div>
                      )}
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <button
                        className="btn-secondary ml-0"
                        style={{ fontSize: 12, padding: "4px 8px" }}
                        disabled={!!fxStatus?.loading}
                        onClick={updateFxFromEcb}
                        title="Taxa de referência do Banco Central Europeu"
                      >
                        {fxStatus && fxStatus.loading ? "…" : "BCE"}
                      </button>
                      <input
                        className="ed"
                        key={"fx_" + (cfg?.fxEurUsd || 1.08)}
                        style={{
                          width: 72,
                          textAlign: "right",
                          color: "var(--gold)",
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                        defaultValue={(cfg?.fxEurUsd || 1.08).toFixed(4)}
                        onBlur={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!isNaN(v) && v > 0) {
                            setCfg((c) => ({ ...c, fxEurUsd: v }));
                          } else {
                            e.target.value = (cfg?.fxEurUsd || 1.08).toFixed(4);
                          }
                        }}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      />
                      <span className="text-xs text-[var(--muted)]">USD/€</span>
                    </div>
                  </div>
                  <div className="pref-cell">
                    <div>
                      <div
                        style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap" }}
                      >
                        Objectivo Portfolio
                      </div>
                      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                        Valor total do portfolio alvo (€)
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        className="ed"
                        style={{
                          width: 80,
                          textAlign: "right",
                          color: "var(--blue)",
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                        defaultValue={cfg?.portfolioGoal || 100000}
                        onBlur={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!isNaN(v) && v > 0) {
                            setCfg((c) => ({ ...c, portfolioGoal: v }));
                          } else {
                            e.target.value = String(cfg?.portfolioGoal || 100000);
                          }
                        }}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      />
                      <span className="text-xs text-[var(--muted)]">€</span>
                    </div>
                  </div>
                  <div className="pref-cell">
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: "var(--text)" }}>
                        Taxa de Imposto
                      </div>
                      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                        Taxa marginal sobre dividendos e mais-valias (%)
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        className="ed"
                        style={{
                          width: 56,
                          textAlign: "right",
                          color: "var(--red)",
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                        defaultValue={((cfg?.taxRate || 0.28) * 100).toFixed(1)}
                        onBlur={(e) => {
                          const v = parseFloat(e.target.value);
                          if (!isNaN(v) && v > 0 && v <= 100) {
                            setCfg((c) => ({ ...c, taxRate: v / 100 }));
                          } else {
                            e.target.value = ((cfg?.taxRate || 0.28) * 100).toFixed(1);
                          }
                        }}
                        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      />
                      <span className="text-xs text-[var(--muted)]">%</span>
                    </div>
                  </div>
                  <BenchmarkYears title="S&P 500 — retorno por ano" series={cfg?.benchmarkCache?.sp500} asOf={cfg?.benchmarkCache?.asOf} />
                  <BenchmarkYears title="MSCI World — retorno por ano" series={cfg?.benchmarkCache?.msciWorld} asOf={cfg?.benchmarkCache?.asOf} />
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "2px 2px 0",
                      flexWrap: "wrap",
                    }}
                  >
                    <div style={{ fontSize: 11, color: "var(--muted)" }}>
                      {cfg?.benchmarkCache?.sp500?.source
                        ? "Fonte: " + cfg.benchmarkCache.sp500.source.split(" · ").slice(1).join(" · ")
                        : "Sem dados: actualiza com a chave do Alpha Vantage."}
                    </div>
                    <button
                      className="btn-secondary ml-0"
                      style={{ fontSize: 12, padding: "4px 8px" }}
                      disabled={!!benchStatus?.loading}
                      onClick={updateBenchmarks}
                      title="Retorno total anual do SPY (S&P 500) e URTH (MSCI World) — 2 pedidos ao Alpha Vantage"
                    >
                      {benchStatus && benchStatus.loading ? "…" : "Actualizar (SPY, URTH)"}
                    </button>
                  </div>
                  {benchStatus && (
                    <div
                      style={{
                        fontSize: 11,
                        color: benchStatus.error ? "var(--red)" : "var(--green)",
                        padding: "0 2px",
                      }}
                    >
                      {benchStatus.text}
                    </div>
                  )}
                </div>
              </div>
            </div>
            <div className="card-sm">
              <ScoreLegend />
            </div>
          </div>
        )
      }
      <div style={{ display: confTab === "config" ? "none" : "block" }}>
        <Income
          pos={pos}
          setPos={setPos}
          income={income}
          qual={qual}
          setQual={setQual}
          sold={sold}
          cfg={cfg}
          initialTab={confTab}
        />
      </div>
    </div>
  );
}

/** One benchmark's yearly total returns, with the date of the last monthly close in the header. */
function BenchmarkYears({ title, series, asOf }: { title: string; series?: BenchmarkSeries; asOf?: string }) {
  const years = Object.entries(series?.byYear || {});
  const days = asOf ? Math.round((Date.parse(isoDay(new Date())) - Date.parse(asOf)) / 86400000) : null;
  const ago = days == null ? "" : days <= 0 ? "hoje" : days === 1 ? "há 1 dia" : "há " + days + " dias";
  return (
    <div style={{ padding: "10px 12px", background: "var(--surface)", borderRadius: 6, border: "1px solid var(--border)" }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
        <span style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap" }}>{title}</span>
        <span style={{ fontSize: 11, color: "var(--muted)", whiteSpace: "nowrap" }} title="Data do último fecho mensal usado nos retornos">
          {asOf ? "Dados até " + asOf + " · " + ago : "Ainda não actualizado"}
        </span>
      </div>
      {years.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {years.map(([y, r]) => (
            <span key={y} style={{ fontSize: 12, padding: "2px 7px", borderRadius: 5, background: "var(--s2)", color: "var(--muted)" }}>
              {y + ": "}
              <span style={{ color: r >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                {(r >= 0 ? "+" : "") + (r * 100).toFixed(2).replace(".", ",") + "%"}
              </span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
