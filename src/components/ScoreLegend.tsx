import { SCORE_CRITERIA, SCORE_GROUPS, SCORE_MAX, SCORE_TIERS, criterionMax, tierRange, type ScoreBand, type ScoreCriterion, type ScoreGroup } from '../lib/scoring';
import { fn } from '../lib/fifo';
import { Shdr } from './ui';

/** Config: how the Quality Score is built, drawn from SCORE_CRITERIA (no copy of the bands). */
export function ScoreLegend() {
  const groups = Object.keys(SCORE_GROUPS) as ScoreGroup[];
  return (
    <>
      <Shdr title="Sistema de Pontuação" hint={SCORE_MAX + " pts"} />
      <div className="flex flex-col gap-4">
        {groups.map((g) => {
          const cs = SCORE_CRITERIA.filter((c) => c.group === g);
          const max = cs.reduce((a, c) => a + criterionMax(c), 0);
          return (
            <div key={g} className="card-sm">
              <Shdr title={SCORE_GROUPS[g]} hint={max + " pts"} />
              <div className="score-cats">
                {cs.map((c) => (
                  <Criterion key={c.key} c={c} />
                ))}
              </div>
            </div>
          );
        })}
        <div style={{ padding: "10px 12px", background: "var(--s2)", borderRadius: 6 }}>
          <div className="mb-1.5">
            <span style={{ fontSize: 13, fontWeight: 700 }}>{SCORE_MAX + " pts no total"}</span>
            <span className="mono-xs-muted" style={{ marginLeft: 8 }}>
              {groups.map((g) => SCORE_GROUPS[g] + " " + SCORE_CRITERIA.filter((c) => c.group === g).reduce((a, c) => a + criterionMax(c), 0)).join(" · ")}
            </span>
          </div>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {SCORE_TIERS.map((t) => (
              <span key={t.min} style={{ fontSize: 12, background: t.bg, color: t.fg, padding: "2px 8px", borderRadius: 6, fontWeight: 600 }}>
                {tierRange(t) + " " + t.label}
              </span>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

const fmt = (c: ScoreCriterion, x: number) => (c.unit === "x" ? fn(x, 1) + "x" : fn(x * 100, x * 100 % 1 ? 1 : 0) + "%");
function rangeLabel(c: ScoreCriterion, i: number): string {
  const b = c.bands[i];
  const prev = i > 0 ? c.bands[i - 1].lt : undefined;
  if (prev == null && b.lt != null) return "< " + fmt(c, b.lt);
  if (b.lt == null) return "≥ " + fmt(c, prev as number);
  return fmt(c, prev as number) + " – " + fmt(c, b.lt);
}
function tone(b: ScoreBand, max: number) {
  const r = max ? b.pts / max : 0;
  if (r >= 0.8) return { fg: "var(--green)", bg: "var(--bg-green)" };
  if (r >= 0.55) return { fg: "var(--tier-ok)", bg: "var(--bg-ok)" };
  if (r >= 0.3) return { fg: "var(--tier-warn)", bg: "var(--bg-warn)" };
  return { fg: "var(--red)", bg: "var(--bg-red)" };
}
function Criterion({ c }: { c: ScoreCriterion }) {
  const max = criterionMax(c);
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <span className="micro-label" style={{ color: "var(--text)" }}>{c.label}</span>
        <span className="mono-xs-muted">{`máx ${max} pts`}</span>
      </div>
      <div className="flex flex-col gap-0.5">
        {c.bands.map((b, i) => {
          const t = tone(b, max);
          return (
            <div key={i} className="flex items-center gap-1.5">
              <span style={{ fontSize: 12, color: "var(--muted)", width: 92, flexShrink: 0 }}>{rangeLabel(c, i)}</span>
              <div style={{ flex: 1, height: 10, background: "var(--s2)", borderRadius: 5, overflow: "hidden" }}>
                {b.pts > 0 && <div style={{ width: (b.pts / max) * 100 + "%", height: "100%", background: t.fg, borderRadius: 5 }} />}
              </div>
              <span style={{ fontSize: 12, fontWeight: 700, color: t.fg, width: 44, textAlign: "right", flexShrink: 0 }}>{b.pts + (b.pts === 1 ? " pt" : " pts")}</span>
            </div>
          );
        })}
      </div>
      {c.note && <div className="kpi-sub">{c.note}</div>}
    </div>
  );
}
