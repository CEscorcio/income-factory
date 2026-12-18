import type { Config, Position } from '../types';
import { useFinnhubFeed } from '../lib/finnhub';

// "↻ Resultados": reloads the earnings dates of the US positions from Finnhub
// (cache if_fh), shown in Dashboard → Próximos eventos.
export function EarningsDatesButton({ pos, cfg }: { pos: Position[]; cfg: Config }) {
  const { status, hasKey, refresh } = useFinnhubFeed(pos, cfg);
  const msg = !hasKey
    ? "Falta a chave do Finnhub (Cotações online)."
    : status?.busy
      ? "A actualizar… " + status.done + "/" + status.total
      : status?.error || "";
  return (
    <>
      <button
        className="btn-secondary ml-0"
        style={{ fontSize: 12, padding: "5px 10px" }}
        disabled={!hasKey || !!status?.busy}
        onClick={() => refresh(true)}
        title="Actualizar as datas de resultados das acções dos EUA (Finnhub)"
      >
        {status?.busy ? "…" : "↻ Resultados"}
      </button>
      {msg && (
        // Shown on its own line under the row of buttons (see .btn-row in styles.css).
        <span className="btn-msg" style={{ color: status?.error ? "var(--red)" : "var(--muted)" }}>
          {msg}
        </span>
      )}
    </>
  );
}
