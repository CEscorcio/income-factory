import type { AnalysisEntry, Position } from '../types';
import { ANALYSIS_METHODS, ANALYSIS_METHOD_KEYS, ANALYSIS_TYPES, isNum } from '../lib/analysis';
import { fn } from '../lib/fifo';
import { Shdr } from './ui';

/** Teses page: the forecast saved in Calculadoras for this stock, if there is one. */
export function SavedSimulation({ entry, p }: { entry: AnalysisEntry | undefined; p: Position | undefined }) {
  if (!entry || !isNum(entry.forecast)) return null;
  const sym = entry.currency === "USD" ? "$" : "€";
  const m = (v: number | null | undefined) => (v == null || !isNum(v) ? "—" : sym + fn(v));
  const price = p && p.n > 0 && p.cv > 0 ? p.cv : null;
  const up = price ? entry.forecast / price - 1 : null;
  const methods = ANALYSIS_METHOD_KEYS.filter((k) => entry.values?.[k]);
  const tiles: { l: string; v: string; s?: string; tone?: string }[] = [
    { l: "Previsão", v: m(entry.forecast), s: isNum(entry.low) && isNum(entry.high) ? m(entry.low) + " – " + m(entry.high) : undefined },
    { l: "Preço na altura", v: m(entry.priceAtAnalysis) },
    { l: "Preço actual", v: m(price) },
    {
      l: "Potencial",
      v: up == null ? "—" : (up >= 0 ? "+" : "") + fn(up * 100, 1) + "%",
      tone: up == null ? undefined : up >= 0 ? "var(--green)" : "var(--red)",
      s: entry.mos != null && isNum(entry.mos) ? "Margem de segurança " + fn(entry.mos * 100, 0) + "%" : undefined,
    },
  ];
  return (
    <div className="card mb-4">
      <Shdr
        title="Simulação guardada"
        hint={[entry.date, entry.type && ANALYSIS_TYPES[entry.type]?.n].filter(Boolean).join(" · ")}
      />
      <div className="sim-tiles">
        {tiles.map((t) => (
          <div key={t.l} className="tile">
            <div className="micro-label">{t.l}</div>
            <div className="tile-v" style={t.tone ? { color: t.tone } : undefined}>
              {t.v}
            </div>
            {t.s && <div className="kpi-sub" style={{ marginTop: 0 }}>{t.s}</div>}
          </div>
        ))}
      </div>
      {methods.length > 0 && (
        <div className="card-table overflow-x-auto" style={{ marginTop: 12 }}>
          <table>
            <thead>
              <tr>
                <th>Método</th>
                <th className="text-right">Mínimo</th>
                <th className="text-right">Central</th>
                <th className="text-right">Máximo</th>
              </tr>
            </thead>
            <tbody>
              {methods.map((k) => {
                const r = entry.values?.[k];
                const used = !entry.use || entry.use[k] !== false;
                return (
                  <tr key={k} style={used ? undefined : { color: "var(--muted)" }}>
                    <td>{ANALYSIS_METHODS[k] + (used ? "" : " (não usado)")}</td>
                    <td className="text-right">{m(r?.lo)}</td>
                    <td className="text-right" style={{ fontWeight: 700 }}>{m(r?.c)}</td>
                    <td className="text-right">{m(r?.hi)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
