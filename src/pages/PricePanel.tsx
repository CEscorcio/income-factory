import type { CSSProperties, ReactNode } from 'react';
import type { AppData, Position, RefPrice } from '../types';
import { errMessage } from '../lib/utils';

// One ticker in the price review table.
interface PriceRow {
  t: string;
  ref: boolean;
  symbol: string;
  target: string;
  current: number | null;
  status: 'pending' | 'loading' | 'ok' | 'error' | 'applied';
  via?: string;
  raw?: number;
  rawCurrency?: string | null;
  price?: number;
  date?: string;
  diff?: number | null;
  warn?: boolean;
  apply?: boolean;
  error?: string | null;
}
type PricedItem = Pick<Position, 't' | 'cat' | 'country'> & { cv: number | null; ref?: boolean };
import { useState, useEffect, useRef } from 'react';
import { MicroLabel } from '../components/ui';
import { dividendEventsToFetch, fetchDividendEventsBatch } from '../lib/dividendEvents';
import { fetchEcbRates } from '../lib/fx';
import { AV_DAILY_LIMIT, RATE_LIMIT_MESSAGE, avUsedToday, fetchQuote, readPriceKey, writePriceKey } from '../lib/priceApi';
import { PRICE_EXCHANGES, PRICE_PROVIDERS, convertPrice, defaultPriceSymbol, positionCurrency, providerCovers, referenceTickers } from '../lib/prices';
import { isBond } from '../lib/assets';

// ── Cotações online: test every ticker against a provider (plus an optional fallback
// for the tickers it can't price), then apply the ones you confirm ──
export function PricePanel({
  cfg,
  setCfg,
  pos,
  setPos,
  wealth,
}: Pick<AppData, 'cfg' | 'setCfg' | 'pos' | 'setPos' | 'wealth'>) {
  const [provider, setProvider] = useState<string>(
    cfg?.priceProvider && PRICE_PROVIDERS[cfg.priceProvider] ? cfg.priceProvider : "twelvedata",
  );
  const [fallback, setFallback] = useState<string>(
    cfg?.priceFallback === ""
      ? ""
      : cfg?.priceFallback && PRICE_PROVIDERS[cfg.priceFallback]
        ? cfg.priceFallback
        : "alphavantage",
  );
  const [fallback2, setFallback2] = useState<string>(
    cfg?.priceFallback2 === ""
      ? ""
      : cfg?.priceFallback2 && PRICE_PROVIDERS[cfg.priceFallback2]
        ? cfg.priceFallback2
        : "finnhub",
  );
  const [keys, setKeys] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.keys(PRICE_PROVIDERS).map((id) => [id, readPriceKey(id)])),
  );
  const [rows, setRows] = useState<PriceRow[]>([]);
  const [running, setRunning] = useState(false);
  const [message, setMessage] = useState("");
  const [divMessage, setDivMessage] = useState("");
  const cancel = useRef(false);
  const readAllKeys = () =>
    Object.fromEntries(Object.keys(PRICE_PROVIDERS).map((id) => [id, readPriceKey(id)]));
  // 1. Leaving Config stops a running test (it would keep spending the daily quota).
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );
  // 2. "↻ Cotações" in the top bar: start a run (on mount if it opened Config, or by event).
  const panelRef = useRef<HTMLDivElement | null>(null);
  const runRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    const go = () => {
      if (!window.__priceRunRequested) return;
      window.__priceRunRequested = false;
      if (panelRef.current) panelRef.current.scrollIntoView({ behavior: "smooth", block: "start" });
      if (runRef.current) runRef.current();
    };
    go();
    window.addEventListener("price-run-request", go);
    return () => window.removeEventListener("price-run-request", go);
  }, []);
  // 3. Keys restored by an import while Config is open.
  useEffect(() => {
    const refresh = () => setKeys(readAllKeys());
    window.addEventListener("price-keys-changed", refresh);
    return () => window.removeEventListener("price-keys-changed", refresh);
  }, []);
  const fb = fallback && fallback !== provider ? fallback : "";
  const fb2 = fallback2 && fallback2 !== provider && fallback2 !== fb ? fallback2 : "";
  const fallbacks = [fb, fb2].filter(Boolean);
  // Active positions plus reference tickers (e.g. an ETF held in a wealth <owner>Investimentos section),
  // whose price is stored in cfg.refPrices instead of a position. They are in EUR.
  const active: PricedItem[] = [
    // Bonds have no quote on these providers: their price is typed by hand.
    ...(pos || []).filter((p) => (p.n == null || p.n > 0) && p.t && !isBond(p)),
    ...referenceTickers(wealth, pos, cfg).map((t) => ({
      t,
      cat: "EUR" as const,
      cv: cfg?.refPrices?.[t]?.cv || null,
      ref: true,
    })),
  ];
  const symbolFor = (p: PricedItem) => (cfg?.priceSymbols && cfg.priceSymbols[p.t]) || defaultPriceSymbol(p);
  const setKey = (id: string, value: string) => {
    const v = value.trim();
    setKeys((k) => ({ ...k, [id]: v }));
    writePriceKey(id, v);
  };
  const changeProvider = (id: string) => {
    setProvider(id);
    setRows([]);
    setMessage("");
    setCfg((c) => ({ ...c, priceProvider: id }));
  };
  const changeFallback = (id: string) => {
    setFallback(id);
    setRows([]);
    setMessage("");
    setCfg((c) => ({ ...c, priceFallback: id }));
  };
  const changeFallback2 = (id: string) => {
    setFallback2(id);
    setRows([]);
    setMessage("");
    setCfg((c) => ({ ...c, priceFallback2: id }));
  };
  const changeSymbol = (p: PricedItem, value: string) => {
    const symbol = value.trim().toUpperCase();
    setCfg((c) => {
      const symbols = { ...(c?.priceSymbols || {}) };
      if (!symbol || symbol === defaultPriceSymbol(p)) delete symbols[p.t];
      else symbols[p.t] = symbol;
      return { ...c, priceSymbols: symbols };
    });
  };
  const run = async () => {
    if (!keys[provider]) {
      setMessage("Falta a chave da API de " + PRICE_PROVIDERS[provider].name + ".");
      return;
    }
    cancel.current = false;
    setRunning(true);
    setMessage("A obter taxas de câmbio do BCE…");
    const next: PriceRow[] = active.map((p): PriceRow => ({
      t: p.t,
      ref: !!p.ref,
      symbol: symbolFor(p),
      target: positionCurrency(p),
      current: p.cv,
      status: "pending",
    }));
    setRows([...next]);
    let rates: Record<string, number> | null = null;
    try {
      rates = (await fetchEcbRates()).rates;
    } catch (e) {
      setMessage(errMessage(e) + " Só as cotações já na moeda da posição podem ser aplicadas.");
    }
    const ask = async (i: number, id: string): Promise<Partial<PriceRow>> => {
      const q = await fetchQuote(id, next[i].symbol, keys[id]);
      const price = convertPrice(q.price, q.currency, next[i].target, rates);
      const cur = next[i].current;
      const diff = cur != null && cur > 0 ? price / cur - 1 : null;
      const warn = diff !== null && Math.abs(diff) > 0.25;
      return {
        status: "ok",
        via: id,
        raw: q.price,
        rawCurrency: q.currency,
        price,
        date: q.date,
        diff,
        warn,
        apply: !warn,
        error: null,
      };
    };
    // Pass 1: main provider for every ticker. Pass 2: fallback for the ones that failed and it covers.
    const passes: { id: string; pick: () => number[] }[] = [{ id: provider, pick: () => next.map((_, i) => i) }];
    fallbacks
      .filter((id) => keys[id])
      .forEach((id) =>
        passes.push({
          id,
          pick: () =>
            next
              .map((_r, i) => i)
              .filter((i) => next[i].status === "error" && providerCovers(id, next[i].symbol)),
        }),
      );
    for (const pass of passes) {
      const info = PRICE_PROVIDERS[pass.id];
      const idx = pass.pick();
      let limited = false,
        asked = 0;
      for (let k = 0; k < idx.length; k++) {
        if (cancel.current) break;
        const i = idx[k];
        if (limited) {
          next[i] = {
            ...next[i],
            status: "error",
            error: info.name + ": " + RATE_LIMIT_MESSAGE + " Tenta amanhã.",
            apply: false,
          };
          continue;
        }
        // Exchanges the provider doesn't cover: no request and no wait.
        if (!providerCovers(pass.id, next[i].symbol)) {
          next[i] = {
            ...next[i],
            status: "error",
            error: info.name + " não cobre esta bolsa.",
            apply: false,
          };
          setRows([...next]);
          continue;
        }
        if (asked++ > 0) await new Promise((r) => setTimeout(r, info.delayMs));
        if (cancel.current) break;
        setMessage(`${info.name}: ${next[i].symbol} (${k + 1}/${idx.length})…`);
        const prevError = next[i].error;
        next[i] = { ...next[i], status: "loading" };
        setRows([...next]);
        {
          try {
            next[i] = { ...next[i], ...(await ask(i, pass.id)) };
          } catch (error) {
            next[i] = {
              ...next[i],
              status: "error",
              error:
                (prevError && pass.id !== provider ? prevError + " / " : "") +
                info.name +
                ": " +
                errMessage(error),
              apply: false,
            };
            if (errMessage(error) === RATE_LIMIT_MESSAGE) limited = true;
          }
        }
        setRows([...next]);
      }
    }
    if (!cancel.current)
      fallbacks
        .filter((id) => keys[id])
        .forEach((id) => {
          next.forEach((r, i) => {
            if (r.status === "error" && !providerCovers(id, r.symbol))
              next[i] = { ...r, error: r.error + " " + PRICE_PROVIDERS[id].name + " não cobre esta bolsa." };
          });
          setRows([...next]);
        });
    const ok = next.filter((r) => r.status === "ok").length;
    const note = fallbacks
      .filter((id) => !keys[id])
      .map((id) => " Sem chave para " + PRICE_PROVIDERS[id].name + ": não usado.")
      .join("");
    setMessage(
      cancel.current ? "Cancelado." : `${ok} de ${next.length} tickers com cotação. Revê e aplica.` + note,
    );
    setRunning(false);
    if (!cancel.current) refreshDividendDates();
  };
  // After the quotes: dividend dates of the US positions (Alpha Vantage), using only the
  // requests left today, so the quotes keep priority. Runs while the quotes are reviewed.
  const refreshDividendDates = async () => {
    const key = keys.alphavantage;
    if (!key) return;
    const all = dividendEventsToFetch(pos, cfg);
    if (!all.length) {
      setDivMessage("");
      return;
    }
    const budget = Math.max(0, AV_DAILY_LIMIT - avUsedToday());
    if (!budget) {
      setDivMessage(
        `Datas de dividendos: faltam ${all.length} tickers, mas o Alpha Vantage já não tem pedidos hoje. Ficam para a próxima actualização.`,
      );
      return;
    }
    const list = all.slice(0, budget);
    const r = await fetchDividendEventsBatch(list, key, setCfg, {
      cancelled: () => cancel.current,
      onProgress: (t, i, n) => setDivMessage(`Datas de dividendos (Alpha Vantage): ${t} (${i + 1}/${n})…`),
    });
    if (cancel.current) return;
    const left = all.length - r.done;
    setDivMessage(
      `Datas de dividendos: ${r.done} ticker${r.done === 1 ? "" : "s"} actualizado${r.done === 1 ? "" : "s"}.` +
        (left > 0
          ? ` Faltam ${left}, ficam para a próxima actualização (limite diário do Alpha Vantage).`
          : "") +
        (r.errorMsg && !r.limited ? " " + r.errorMsg : ""),
    );
  };
  runRef.current = () => {
    if (!running) run();
  };
  const toApply = rows.filter((r) => r.status === "ok" && r.apply);
  const apply = () => {
    const byTicker = new Map(toApply.filter((r) => !r.ref).map((r) => [r.t, r]));
    const today = new Date().toISOString().slice(0, 10);
    setPos((prev) =>
      prev.map((p) => {
        const r = byTicker.get(p.t);
        return r
          ? {
              ...p,
              cv: Math.round((r.price as number) * 10000) / 10000,
              cvAsOf: r.date || today,
              cvSource: PRICE_PROVIDERS[r.via as string].name,
            }
          : p;
      }),
    );
    const sources = [...new Set(toApply.map((r) => PRICE_PROVIDERS[r.via as string].name))].join(" + ");
    setCfg((c) => {
      const refPrices: Record<string, RefPrice> = { ...(c?.refPrices || {}) };
      toApply
        .filter((r) => r.ref)
        .forEach((r) => {
          refPrices[r.t] = {
            cv: Math.round((r.price as number) * 10000) / 10000,
            asOf: r.date || today,
            source: PRICE_PROVIDERS[r.via as string].name,
          };
        });
      return {
        ...c,
        refPrices,
        priceProvider: provider,
        priceFallback: fallback,
        priceFallback2: fallback2,
        quotesImportedAt: new Date().toISOString(),
        quotesSource: sources,
      };
    });
    setMessage(`${toApply.length} cotações aplicadas.`);
    setRows(rows.map((r) => (r.status === "ok" && r.apply ? { ...r, status: "applied", apply: false } : r)));
  };
  const fmt = (v: number | null | undefined, d = 2) => (v != null && Number.isFinite(v) ? v.toFixed(d) : "—");
  const cell: CSSProperties = {
    padding: "4px 6px",
    fontSize: 12,
    borderBottom: "1px solid var(--border)",
    whiteSpace: "nowrap",
  };
  const short: Record<string, string> = { twelvedata: "TD", alphavantage: "AV", finnhub: "FH" };
  const providerRow = (label: string, id: string, onChange: (id: string) => void, options: ReactNode) => (
    <div style={{ marginBottom: 6 }}>
      <div style={{ fontSize: 11, color: "var(--muted)", marginBottom: 3 }}>{label}</div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <select
          className="ed"
          style={{
            flex: "1 1 130px",
            minWidth: 0,
            fontSize: 12,
            textAlign: "left",
            fontFamily: "inherit",
            color: "var(--text)",
          }}
          value={id}
          disabled={running}
          onChange={(e) => onChange(e.target.value)}
        >
          {options}
        </select>
        {id && (
          <input
            className="ed"
            type="password"
            autoComplete="off"
            placeholder={"Chave API " + PRICE_PROVIDERS[id].name}
            style={{ flex: "2 1 160px", minWidth: 0, fontSize: 12 }}
            value={keys[id] || ""}
            disabled={running}
            onChange={(e) => setKey(id, e.target.value)}
          />
        )}
      </div>
      {id && (
        <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 3, lineHeight: 1.5 }}>
          {PRICE_PROVIDERS[id].note}
        </div>
      )}
    </div>
  );
  const opts = (exclude?: string) =>
    Object.entries(PRICE_PROVIDERS)
      .filter(([id]) => id !== exclude)
      .map(([id, p]) => (
        <option key={id} value={id}>
          {p.name}
        </option>
      ));
  return (
    <div className="input-row" ref={panelRef} style={{ scrollMarginTop: 64 }}>
      {MicroLabel("Cotações online — API", { mb: 8 })}
      <div style={{ fontSize: 12, color: "var(--muted)", marginBottom: 8, lineHeight: 1.5 }}>
        Pede as cotações das posições activas, converte para a moeda de cada posição com as taxas do BCE e
        mostra tudo antes de aplicar. As chaves ficam guardadas neste browser.
      </div>
      <label
        style={{
          display: "flex",
          gap: 6,
          alignItems: "flex-start",
          fontSize: 12,
          color: "var(--muted)",
          marginBottom: 8,
          lineHeight: 1.5,
          cursor: "pointer",
        }}
      >
        <input
          type="checkbox"
          checked={!!cfg?.exportPriceKeys}
          onChange={(e) => {
            const checked = e.target.checked;
            setCfg((c) => ({ ...c, exportPriceKeys: checked }));
          }}
          style={{ marginTop: 2, width: "auto", flex: "none" }}
        />
        <span>
          {"Incluir as chaves no income-factory.json ao exportar, para as levar para outro dispositivo. "}
          <span style={{ color: cfg?.exportPriceKeys ? "var(--gold)" : "var(--muted)" }}>
            Quem tiver o ficheiro fica com as chaves: nunca o ponhas no GitHub nem o partilhes.
          </span>
        </span>
      </label>
      <div className="prov-grid">
        {providerRow("Fornecedor principal", provider, changeProvider, opts())}
        {providerRow("Se falhar, tentar", fb, changeFallback, [
          <option key="" value="">
            Nenhum
          </option>,
          ...opts(provider),
        ])}
        {providerRow("Por último, tentar", fb2, changeFallback2, [
          <option key="" value="">
            Nenhum
          </option>,
          ...Object.entries(PRICE_PROVIDERS)
            .filter(([id]) => id !== provider && id !== fb)
            .map(([id, p]) => (
              <option key={id} value={id}>
                {p.name}
              </option>
            )),
        ])}
      </div>
      <div className="flex gap-1.5" style={{ marginTop: 4 }}>
        {running ? (
          <button
            className="btn-secondary ml-0 flex-1"
            onClick={() => {
              cancel.current = true;
            }}
          >
            Cancelar
          </button>
        ) : (
          <button className="btn-primary ml-0 flex-1" onClick={run} disabled={!active.length}>
            {"Testar cotações (" + active.length + ")"}
          </button>
        )}
        <button className="btn-secondary ml-0 flex-1" onClick={apply} disabled={running || !toApply.length}>
          {"Aplicar (" + toApply.length + ")"}
        </button>
      </div>
      {message && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 6 }}>{message}</div>}
      {divMessage && <div style={{ fontSize: 12, color: "var(--muted)", marginTop: 4 }}>{divMessage}</div>}
      {rows.length > 0 && (
        <div style={{ overflowX: "auto", marginTop: 8 }}>
          <table style={{ width: "100%", borderCollapse: "collapse" }}>
            <thead>
              <tr>
                {["", "Ticker", "Fornecedor", "Novo", "Actual", "Δ", "Estado"].map((x) => (
                  <th key={x} style={{ ...cell, color: "var(--muted)", textAlign: "left", fontWeight: 700 }}>
                    {x}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, i) => {
                const p = active.find((x) => x.t === r.t);
                return (
                  <tr key={r.t}>
                    <td style={cell}>
                      <input
                        type="checkbox"
                        checked={!!r.apply}
                        disabled={r.status !== "ok" || running}
                        onChange={(e) =>
                          setRows(rows.map((x, j) => (j === i ? { ...x, apply: e.target.checked } : x)))
                        }
                      />
                    </td>
                    <td
                      style={{ ...cell, fontWeight: 700 }}
                      title={
                        r.ref
                          ? "Fora da carteira (secção Investimentos do Património): o preço é guardado em refPrices"
                          : ""
                      }
                    >
                      {r.t}
                      {r.ref && (
                        <span style={{ fontWeight: 400, color: "var(--muted)", marginLeft: 4 }}>(ref.)</span>
                      )}
                      {(r.symbol !== r.t || r.status === "error") && (
                        <div style={{ marginTop: 4 }}>
                          <input
                            className="ed"
                            style={{ width: 96, fontSize: 12 }}
                            defaultValue={r.symbol}
                            disabled={running}
                            key={r.t + r.symbol}
                            title={
                              "Formato: TICKER ou TICKER.BOLSA (" +
                              Object.keys(PRICE_EXCHANGES)
                                .filter((k) => k !== "US")
                                .join(", ") +
                              ")"
                            }
                            onBlur={(e) => {
                              if (p && e.target.value.trim().toUpperCase() !== r.symbol) {
                                changeSymbol(p, e.target.value);
                                setRows(
                                  rows.map((x, j) =>
                                    j === i
                                      ? {
                                          ...x,
                                          symbol:
                                            e.target.value.trim().toUpperCase() || defaultPriceSymbol(p),
                                          status: "pending",
                                          apply: false,
                                        }
                                      : x,
                                  ),
                                );
                              }
                            }}
                          />
                        </div>
                      )}
                    </td>
                    <td style={cell}>
                      {r.raw != null
                        ? fmt(r.raw, r.raw < 10 ? 4 : 2) + " " + r.rawCurrency + " · " + short[r.via || ""]
                        : ""}
                    </td>
                    <td style={{ ...cell, color: "var(--gold)" }}>
                      {r.price != null ? fmt(r.price, r.price < 10 ? 4 : 2) + " " + r.target : ""}
                    </td>
                    <td style={cell}>{fmt(r.current, (r.current ?? 0) < 10 ? 4 : 2)}</td>
                    <td style={{ ...cell, color: r.warn ? "var(--red)" : "var(--muted)" }}>
                      {r.diff != null ? (r.diff * 100).toFixed(1).replace(".", ",") + "%" : ""}
                    </td>
                    <td
                      title={
                        r.status === "error"
                          ? r.error || undefined
                          : r.date
                            ? "Cotação de " + r.date + " (" + PRICE_PROVIDERS[r.via || ""]?.name + ")"
                            : ""
                      }
                      style={{
                        ...cell,
                        whiteSpace: "normal",
                        minWidth: 70,
                        color:
                          r.status === "error" || r.warn
                            ? "var(--red)"
                            : r.status === "ok" || r.status === "applied"
                              ? "var(--green)"
                              : "var(--muted)",
                      }}
                    >
                      {r.status === "pending"
                        ? "—"
                        : r.status === "loading"
                          ? "…"
                          : r.status === "applied"
                            ? "Aplicada"
                            : r.status === "error"
                              ? r.error
                              : (r.warn ? "⚠ Verifica" : "OK") + (r.date ? " " + r.date.slice(5) : "")}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {rows.some((r) => r.warn) && (
            <div style={{ fontSize: 11, color: "var(--muted)", marginTop: 6, lineHeight: 1.5 }}>
              ⚠ Verifica = mais de 25% de diferença para o preço actual. Confirma o símbolo e a moeda antes de
              marcar. Edita o símbolo (ex.: LGEN.L, NOV.CO) e testa de novo.
            </div>
          )}
        </div>
      )}
    </div>
  );
}
