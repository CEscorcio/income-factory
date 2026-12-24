import { useState } from 'react';
import type { Thesis } from '../types';
import type { FinTile } from '../lib/financials';
import { financialTiles } from '../lib/financials';
import { ChartModal } from './Fundamentals';
import { Shdr } from './ui';

/** Stock page: one small chart per metric, all years at a glance; a click opens the full chart. */
export function FinancialsGrid({ thesis }: { thesis?: Thesis }) {
  const tiles = financialTiles(thesis);
  const [open, setOpen] = useState<FinTile | null>(null);
  if (!tiles.length) return null;
  const cur = thesis?.fundamentals?.currency || thesis?.safety?.currency;
  return (
    <div className="card mb-4">
      <Shdr title="Financeiros" hint="Anual · clica num gráfico para ver os valores" noRule />
      <div className="fin-grid">
        {tiles.map((t) => (
          <button key={t.key} type="button" className="fin-tile" onClick={() => setOpen(t)} aria-label={"Gráfico: " + t.title}>
            <div className="fin-title">{t.title}</div>
            <div className="fin-val">
              <span>{t.value}</span>
              {t.change && <span className={"fin-chg " + (t.change.up ? "up" : "down")}>{t.change.text}</span>}
            </div>
            {t.chart.series.length > 1 && (
              <div className="fin-legend">
                {t.chart.series.map((s, i) => (
                  <span key={s.name}>
                    <i style={{ background: t.colors[i] }} />
                    {s.name.replace(/^Margem /, "")}
                  </span>
                ))}
              </div>
            )}
            <MiniChart tile={t} />
            <div className="fin-axis">
              <span>{Object.keys(t.chart.series[0].data).sort()[0]}</span>
              <span>{t.year}</span>
            </div>
          </button>
        ))}
      </div>
      {open && <ChartModal charts={[open.chart]} cur={cur} colors={open.colors} onClose={() => setOpen(null)} />}
    </div>
  );
}

function MiniChart({ tile }: { tile: FinTile }) {
  const W = 300,
    H = 96;
  const years = [...new Set(tile.chart.series.flatMap((s) => Object.keys(s.data)))].sort();
  const vals = tile.chart.series.flatMap((s) => Object.values(s.data));
  const max = Math.max(0, ...vals),
    min = Math.min(0, ...vals);
  const span = max - min || 1;
  const y = (v: number) => 2 + ((max - v) / span) * (H - 4);
  if (tile.kind === "line") {
    // Lines use their own range (margins rarely start at 0), padded a little.
    const lo = Math.min(...vals),
      hi = Math.max(...vals);
    const pad = (hi - lo) * 0.15 || Math.abs(hi) * 0.1 || 1;
    const ly = (v: number) => 4 + ((hi + pad - v) / (hi - lo + 2 * pad)) * (H - 8);
    const x = (i: number) => (years.length < 2 ? W / 2 : 4 + (i / (years.length - 1)) * (W - 8));
    return (
      <svg className="fin-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
        {tile.chart.series.map((s, k) => {
          const pts = years.map((yr, i) => (s.data[yr] != null ? `${x(i).toFixed(1)},${ly(s.data[yr]).toFixed(1)}` : null)).filter(Boolean);
          const lastI = years.map((yr) => s.data[yr] != null).lastIndexOf(true);
          return (
            <g key={s.name}>
              <polyline points={pts.join(" ")} fill="none" stroke={tile.colors[k]} strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
              {lastI >= 0 && <circle cx={x(lastI)} cy={ly(s.data[years[lastI]])} r={3} fill={tile.colors[k]} vectorEffect="non-scaling-stroke" />}
            </g>
          );
        })}
      </svg>
    );
  }
  const data = tile.chart.series[0].data;
  const slot = W / Math.max(1, years.length);
  const bw = Math.max(2, Math.min(22, slot * 0.68));
  return (
    <svg className="fin-chart" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden="true">
      {years.map((yr, i) => {
        const v = data[yr];
        if (v == null) return null;
        const top = Math.min(y(v), y(0));
        const h = Math.max(1, Math.abs(y(v) - y(0)));
        return (
          <rect key={yr} x={i * slot + (slot - bw) / 2} y={top} width={bw} height={h} rx={Math.min(3, bw / 3)} fill={tile.colors[0]} opacity={v < 0 ? 0.45 : 1}>
            <title>{yr}</title>
          </rect>
        );
      })}
      {min < 0 && <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--border)" strokeWidth={1} vectorEffect="non-scaling-stroke" />}
    </svg>
  );
}
