import type { QualityItem } from '../types';
import { SCORE_MAX, calcScoreParts, scoreTier } from '../lib/scoring';
import { dec, pct } from '../lib/safety';
import { scoreColor } from './metricColors';

/** Quality Score of one stock, criterion by criterion: value, points and whether it came from the thesis data. */
export function ScoreBreakdown({ q }: { q: QualityItem }) {
  const parts = calcScoreParts(q);
  const total = parts.reduce((a, x) => a + x.pts, 0);
  const s = scoreColor(total);
  const auto = new Set(q.auto || []);
  return (
    <div className="card mb-4">
      <div className="fd-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: 12, flexWrap: "wrap" }}>
        <div>
          <div className="sf-title">Quality Score</div>
          <div className="sf-sub">{scoreTier(total).label + " · " + scoreTier(total).action + ". "}Pontos por critério. "Auto" vem dos dados da tese; "Manual" é o valor escrito em Config → Quality Score.</div>
        </div>
        <span className="badge" style={{ background: s.bg, color: s.fg, fontFamily: "var(--mono)", fontSize: 16, padding: "4px 12px" }}>
          {total + " / " + SCORE_MAX}
        </span>
      </div>
      <div className="sb-grid">
        {parts.map((x) => {
          const isAuto = x.fields.some((f) => auto.has(f));
          return (
            <div key={x.label} className="sb-row">
              <div className="sb-l">{x.label}</div>
              <div className="sb-v">{x.value == null ? "—" : x.unit === "x" ? dec(x.value, 2) + "x" : pct(x.value, 1)}</div>
              <div className="sb-bar" aria-hidden="true">
                <span style={{ width: (x.max ? (x.pts / x.max) * 100 : 0) + "%" }} />
              </div>
              <div className="sb-p">{x.pts + "/" + x.max}</div>
              <span className={"sb-src" + (isAuto ? " on" : "")}>{x.value == null ? "Sem dados" : isAuto ? "Auto" : "Manual"}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
