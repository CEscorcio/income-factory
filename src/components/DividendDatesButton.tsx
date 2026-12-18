import type { Config, Position, SetState } from '../types';
import { useState, useEffect, useRef } from 'react';
import { dividendEventsToFetch, fetchDividendEventsBatch } from '../lib/dividendEvents';
import { readPriceKey } from '../lib/priceApi';

// "↻ Dividendos": real dividend dates and amounts per share for the active US
// positions (Alpha Vantage), stored in cfg.dividendEvents and used by the dividend calendar.
export function DividendDatesButton({
  pos,
  cfg,
  setCfg,
}: {
  pos: Position[];
  cfg: Config;
  setCfg: SetState<Config>;
}) {
  const [status, setStatus] = useState<{ error?: boolean; loading?: boolean; text: string } | null>(null);
  const cancel = useRef(false);
  useEffect(
    () => () => {
      cancel.current = true;
    },
    [],
  );
  const refresh = async () => {
    const key = readPriceKey("alphavantage");
    if (!key) {
      setStatus({ error: true, text: "Falta a chave do Alpha Vantage (Config → Cotações online)." });
      return;
    }
    const all = dividendEventsToFetch(pos, cfg);
    const list = all.slice(0, 20);
    if (!list.length) {
      setStatus({ text: "Datas já actualizadas." });
      return;
    }
    cancel.current = false;
    const r = await fetchDividendEventsBatch(list, key, setCfg, {
      cancelled: () => cancel.current,
      onProgress: (t, i, n) => setStatus({ loading: true, text: `A obter datas de ${t} (${i + 1}/${n})…` }),
    });
    if (cancel.current) return;
    const left = Math.max(0, all.length - r.done);
    setStatus({
      error: !!r.errorMsg && !r.done,
      text:
        `${r.done} tickers actualizados.` +
        (left > 0
          ? r.limited
            ? ` Faltam ${left}: o Alpha Vantage atingiu o limite diário (25 pedidos, partilhados com as cotações), tenta amanhã.`
            : ` Faltam ${left}: carrega outra vez (máx. 20 por vez; o plano grátis permite 25 pedidos por dia).`
          : "") +
        (r.errorMsg && !r.limited ? " " + r.errorMsg : ""),
    });
  };
  return (
    <>
      <button
        className="btn-secondary ml-0"
        style={{ fontSize: 12, padding: "5px 10px" }}
        disabled={!!status?.loading}
        onClick={refresh}
        title="Actualizar as datas de pagamento e os valores por acção das acções dos EUA (Alpha Vantage, até 20 tickers por vez)"
      >
        {status && status.loading ? "…" : "↻ Dividendos"}
      </button>
      {status?.text && (
        // Shown on its own line under the row of buttons (see .btn-row in styles.css).
        <span className="btn-msg" style={{ color: status.error ? "var(--red)" : "var(--muted)" }}>
          {status.text}
        </span>
      )}
    </>
  );
}
