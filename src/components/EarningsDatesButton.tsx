import type { Config, Position } from '../types';
import { useFinnhubFeed } from '../lib/finnhub';

// "Actualizar resultados": reloads the earnings dates of the US positions from Finnhub
// (cache if_fh), shown in Dashboard → Próximos eventos.
export function EarningsDatesButton({ pos, cfg }: { pos: Position[]; cfg: Config }) {
  const { status, hasKey, refresh } = useFinnhubFeed(pos, cfg);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <button
        className="btn-secondary ml-0"
        style={{ fontSize: 12, padding: "5px 10px" }}
        disabled={!hasKey || !!status?.busy}
        onClick={() => refresh(true)}
        title="Datas de resultados das acções dos EUA (Finnhub)"
      >
        {status?.busy ? "…" : "Actualizar resultados"}
      </button>
      <span style={{ fontSize: 12, color: status?.error ? "var(--red)" : "var(--muted)" }}>
        {!hasKey
          ? "Falta a chave do Finnhub (Cotações online)."
          : status?.busy
            ? "A actualizar… " + status.done + "/" + status.total
            : status?.error || ""}
      </span>
    </div>
  );
}
