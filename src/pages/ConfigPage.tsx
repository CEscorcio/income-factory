import type { ReactElement } from 'react';
import type { AppData, Config, StatusMsg } from '../types';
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
}: Pick<AppData, 'wealth' | 'cfg' | 'setCfg' | 'pos' | 'setPos' | 'sold' | 'setSold' | 'income' | 'qual' | 'setQual'> & {
  onReset: () => void;
  exportCSV: () => void;
  importData: () => void;
  exportData: () => void;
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
                  {MicroLabel("income-factory.json — Todos os dados", { size: 9, mb: 8 })}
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
                <div className="input-row">
                  {MicroLabel("Cotações, datas de dividendos e resultados", { size: 9, mb: 8 })}
                  <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
                    Cotações online para rever e aplicar no painel de preços, datas e valores de dividendos (Alpha
                    Vantage) para o calendário de dividendos, e datas de resultados (Finnhub) para os Próximos
                    eventos do Dashboard.
                  </div>
                  <div style={{ display: "grid", gap: 8 }}>
                    <button
                      className="btn-secondary ml-0"
                      style={{ justifySelf: "start", fontSize: 12, padding: "5px 10px" }}
                      title="Pedir cotações online: revês e aplicas no painel de preços abaixo"
                      onClick={() => {
                        // Same request as the top bar's Cotações button: the price panel fetches and shows the review.
                        window.__priceRunRequested = true;
                        window.dispatchEvent(new Event("price-run-request"));
                      }}
                    >
                      Actualizar cotações
                    </button>
                    <DividendDatesButton pos={pos} cfg={cfg} setCfg={setCfg} />
                    <EarningsDatesButton pos={pos} cfg={cfg} />
                  </div>
                </div>
                <PricePanel cfg={cfg} setCfg={setCfg} pos={pos} setPos={setPos} wealth={wealth} />
                <div className="cfg-pair">
                  <div className="input-row cfg-pair-cell">
                    {MicroLabel("Export CSV Completo", { size: 9, mb: 4 })}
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
                        fontSize: 9,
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
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 12px",
                      background: "var(--surface)",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                    }}
                  >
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
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 12px",
                      background: "var(--surface)",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                    }}
                  >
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
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 12px",
                      background: "var(--surface)",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div>
                      <div
                        style={{ fontSize: 13, fontWeight: 700, color: "var(--text)", whiteSpace: "nowrap" }}
                      >
                        Dono da carteira
                      </div>
                      <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 2 }}>
                        Nome usado em Net Worth para a carteira principal
                      </div>
                    </div>
                    <input
                      className="ed"
                      style={{
                        width: 110,
                        textAlign: "right",
                        color: "var(--text)",
                        fontSize: 13,
                        fontWeight: 700,
                        fontFamily: "inherit",
                      }}
                      defaultValue={cfg?.portfolioOwner || "Eu"}
                      maxLength={24}
                      onBlur={(e) => {
                        const v = e.target.value.trim();
                        if (v) setCfg((c) => ({ ...c, portfolioOwner: v }));
                        else e.target.value = cfg?.portfolioOwner || "Eu";
                      }}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                    />
                  </div>
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      alignItems: "center",
                      padding: "10px 12px",
                      background: "var(--surface)",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                    }}
                  >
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
                  <div
                    style={{
                      padding: "10px 12px",
                      background: "var(--surface)",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: "var(--text)",
                        whiteSpace: "nowrap",
                        marginBottom: 6,
                      }}
                    >
                      {"S&P 500 — retorno por ano"}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {Object.entries(cfg?.benchmarkCache?.sp500?.byYear || {}).map(([y, r]) => (
                        <span
                          key={y}
                          style={{
                            fontSize: 12,
                            padding: "2px 7px",
                            borderRadius: 5,
                            background: "var(--s2)",
                            color: "var(--muted)",
                          }}
                        >
                          {y + ": "}
                          <span style={{ color: r >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                            {(r >= 0 ? "+" : "") + (r * 100).toFixed(2) + "%"}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
                  <div
                    style={{
                      padding: "10px 12px",
                      background: "var(--surface)",
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                    }}
                  >
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 700,
                        color: "var(--text)",
                        whiteSpace: "nowrap",
                        marginBottom: 6,
                      }}
                    >
                      MSCI World — retorno por ano
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {Object.entries(cfg?.benchmarkCache?.msciWorld?.byYear || {}).map(([y, r]) => (
                        <span
                          key={y}
                          style={{
                            fontSize: 12,
                            padding: "2px 7px",
                            borderRadius: 5,
                            background: "var(--s2)",
                            color: "var(--muted)",
                          }}
                        >
                          {y + ": "}
                          <span style={{ color: r >= 0 ? "var(--green)" : "var(--red)", fontWeight: 700 }}>
                            {(r >= 0 ? "+" : "") + (r * 100).toFixed(2) + "%"}
                          </span>
                        </span>
                      ))}
                    </div>
                  </div>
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
                      {"Última actualização: " +
                        (cfg?.benchmarkCache?.asOf || "—") +
                        (cfg?.benchmarkCache?.sp500?.source
                          ? " · " + cfg.benchmarkCache.sp500.source.split(" · ").slice(1).join(" · ")
                          : "")}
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
              <Shdr title="Sistema de Pontuação" hint="103 pts" />
              <div className="flex flex-col gap-4">
                {(() => {
                  function ST(title: string, rows: [string, number, string, string][]) {
                    const maxPts = Math.max(...rows.map((r) => r[1]));
                    return (
                      <div key={title} data-tiers={rows.length}>
                        <div className="flex justify-between items-center mb-1">
                          <span
                            style={{
                              fontSize: 12,
                              fontWeight: 700,
                              color: "var(--gold)",
                              textTransform: "uppercase",
                              letterSpacing: ".05em",
                            }}
                          >
                            {title}
                          </span>
                          <span className="mono-xs-muted">{`máx ${maxPts} pts`}</span>
                        </div>
                        <div className="flex flex-col gap-0.5">
                          {rows.map(([range, pts, bg, fg]) => (
                            <div key={range} className="flex items-center gap-1.5">
                              <span style={{ fontSize: 12, color: "var(--muted)", width: 80, flexShrink: 0 }}>
                                {range}
                              </span>
                              <div
                                style={{
                                  flex: 1,
                                  height: 14,
                                  background: bg,
                                  borderRadius: 6,
                                  position: "relative",
                                  overflow: "hidden",
                                }}
                              >
                                {pts > 0 && (
                                  <div
                                    style={{
                                      position: "absolute",
                                      left: 0,
                                      top: 0,
                                      bottom: 0,
                                      width: (pts / maxPts) * 100 + "%",
                                      background: fg,
                                      opacity: 0.7,
                                      borderRadius: 6,
                                    }}
                                  />
                                )}
                              </div>
                              <span
                                style={{
                                  fontSize: 12,
                                  fontWeight: 700,
                                  color: fg,
                                  width: 40,
                                  textAlign: "right",
                                  flexShrink: 0,
                                }}
                              >
                                {pts + " pts"}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  }
                  // Most tiers first, so metrics with a similar number of rows share a grid row.
                  const byTiers = (...items: ReactElement<{ "data-tiers": number }>[]) =>
                    items
                      .map((el, i) => [el, i] as const)
                      .sort((a, b) => b[0].props["data-tiers"] - a[0].props["data-tiers"] || a[1] - b[1])
                      .map((x) => x[0]);
                  return [
                    <div className="grid grid-cols-1 gap-4">
                      <div className="card-sm">
                        <Shdr title="Dividend / Shareholder Return" hint="24 pts" />
                        <div className="score-cats">
                          {ST("Payout %", [
                            ["> 92%", 0, "#1a0a0a", "var(--red)"],
                            ["75-92%", 3, "#3a1c08", "var(--tier-warn)"],
                            ["60-75%", 6, "#3a2810", "var(--tier-ok)"],
                            ["50-60%", 8, "#0f3320", "var(--green)"],
                            ["< 50%", 10, "#052e16", "var(--green)"],
                          ])}
                          {ST("Shareholder Yield — Div+Buyback", [
                            ["< 0.5%", 0, "#1a0a0a", "var(--red)"],
                            ["0.5-1.5%", 1, "#2a1010", "var(--red)"],
                            ["1.5-2.5%", 2, "#3a1c08", "var(--tier-warn)"],
                            ["2.5-3.5%", 4, "#3a2810", "var(--tier-ok)"],
                            ["3.5-4.5%", 6, "#0f3320", "var(--green)"],
                            ["4.5-8%", 8, "#052e16", "var(--green)"],
                            ["> 8%", 1, "#2a1010", "var(--red)"],
                          ])}
                          {ST("Chowder Rule — Yield + DivGr 5A", [
                            ["≤ 8%", 0, "#1a0a0a", "var(--red)"],
                            ["> 8-10%", 2, "#2a1010", "var(--red)"],
                            ["> 10-12%", 4, "#3a1c08", "var(--tier-warn)"],
                            ["> 12-15%", 5, "#0f3320", "var(--green)"],
                            ["> 15%", 6, "#052e16", "var(--green)"],
                          ])}
                        </div>
                      </div>
                      <div className="card-sm">
                        <Shdr title="Growth" hint="41 pts" />
                        <div className="score-cats">
                          {byTiers(
                            ST("DivGr 3A", [
                              ["< 0%", 0, "#1a0a0a", "var(--red)"],
                              ["0-2%", 2, "#2a1010", "var(--red)"],
                              ["2-5%", 4, "#3a1c08", "var(--tier-warn)"],
                              ["5-8%", 6, "#3a2810", "var(--tier-ok)"],
                              ["8-12%", 8, "#1a3010", "var(--green)"],
                              ["> 12%", 10, "#052e16", "var(--green)"],
                            ]),
                            ST("DivGr 5A", [
                              ["< 0%", 0, "#1a0a0a", "var(--red)"],
                              ["0-2%", 1, "#2a1010", "var(--red)"],
                              ["2-4%", 3, "#3a1c08", "var(--tier-warn)"],
                              ["4-8%", 6, "#3a2810", "var(--tier-ok)"],
                              ["8-10%", 8, "#1a3010", "var(--green)"],
                              ["> 10%", 10, "#052e16", "var(--green)"],
                            ]),
                            ST("DivGr 10A", [
                              ["< 0%", 0, "#1a0a0a", "var(--red)"],
                              ["0-3%", 1, "#2a1010", "var(--red)"],
                              ["3-6%", 2, "#3a1c08", "var(--tier-warn)"],
                              ["> 6%", 3, "#052e16", "var(--green)"],
                            ]),
                            ST("Revenue Growth", [
                              ["< 0%", 0, "#1a0a0a", "var(--red)"],
                              ["0-2%", 1, "#2a1010", "var(--red)"],
                              ["2-5%", 3, "#3a1c08", "var(--tier-warn)"],
                              ["5-8%", 5, "#3a2810", "var(--tier-ok)"],
                              ["8-12%", 7, "#1a3010", "var(--green)"],
                              ["12-18%", 9, "#042a14", "var(--green)"],
                              ["> 18%", 10, "#052e16", "var(--green)"],
                            ]),
                            ST("EPS Growth", [
                              ["< 0%", 0, "#1a0a0a", "var(--red)"],
                              ["0-2%", 1, "#2a1010", "var(--red)"],
                              ["2-5%", 3, "#3a1c08", "var(--tier-warn)"],
                              ["5-10%", 6, "#1a3010", "var(--green)"],
                              ["> 10%", 8, "#052e16", "var(--green)"],
                            ]),
                          )}
                        </div>
                      </div>
                      <div className="card-sm">
                        <Shdr title="Quality" hint="38 pts" />
                        <div className="score-cats">
                          {byTiers(
                            ST("ROIC", [
                              ["< 2%", 1, "#1a0a0a", "var(--red)"],
                              ["2-6%", 3, "#2a1010", "var(--red)"],
                              ["6-9%", 5, "#3a1c08", "var(--tier-warn)"],
                              ["9-12%", 7, "#3a2810", "var(--tier-ok)"],
                              ["12-15%", 9, "#1a3010", "var(--green)"],
                              ["15-20%", 11, "#1a3010", "var(--green)"],
                              ["20-25%", 13, "#042a14", "var(--green)"],
                              ["> 25%", 14, "#052e16", "var(--green)"],
                            ]),
                            ST("FCF Yield", [
                              ["< 3%", 1, "#1a0a0a", "var(--red)"],
                              ["3-4.9%", 3, "#3a1c08", "var(--tier-warn)"],
                              ["5-7.9%", 6, "#1a3010", "var(--green)"],
                              ["≥ 8%", 10, "#052e16", "var(--green)"],
                            ]),
                            ST("Operating Margin", [
                              ["< 5%", 0, "#1a0a0a", "var(--red)"],
                              ["5-10%", 1, "#2a1010", "var(--red)"],
                              ["10-15%", 3, "#3a1c08", "var(--tier-warn)"],
                              ["15-20%", 5, "#3a2810", "var(--tier-ok)"],
                              ["20-30%", 7, "#1a3010", "var(--green)"],
                              ["> 30%", 8, "#052e16", "var(--green)"],
                            ]),
                            ST("Debt — Net Debt/EBITDA", [
                              ["> 5.0x", 0, "#1a0a0a", "var(--red)"],
                              ["3.5-5.0x", 1, "#3a1c08", "var(--tier-warn)"],
                              ["2.5-3.5x", 4, "#3a2810", "var(--tier-ok)"],
                              ["1.5-2.5x", 5, "#1a3010", "var(--green)"],
                              ["< 1.5x", 6, "#052e16", "var(--green)"],
                            ]),
                          )}
                        </div>
                      </div>
                    </div>,
                  ];
                })()}
                <div style={{ padding: "10px 12px", background: "var(--s2)", borderRadius: 6 }}>
                  <div className="mb-1.5">
                    <span style={{ fontSize: 13, fontWeight: 700, color: "var(--gold)" }}>
                      {"103 pts total  "}
                    </span>
                    <span className="mono-xs-muted">10+8+6+10+10+3+8+6+14+10+10+8</span>
                  </div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    {[
                      ["0-20", "🟥"],
                      ["21-41", "🟧"],
                      ["42-61", "🟨"],
                      ["62-82", "🟩"],
                      ["83-103", "⭐"],
                    ].map(([r, e]) => (
                      <span
                        key={r}
                        style={{ fontSize: 12, background: "var(--bg)", padding: "2px 6px", borderRadius: 6 }}
                      >
                        {e + " " + r}
                      </span>
                    ))}
                  </div>
                </div>
              </div>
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
