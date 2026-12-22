
// Threshold/color lookup + cell renderer for dividend-growth-rate table cells
// (Quality Score table). Hoisted to top level — was previously defined inside
// QualityScoreTable's render body and used as a JSX component, which forced a
// full unmount/remount of the whole table on every re-render.
export const DIVGR_THR: { min: number; bg: string; fg: string }[] = [
  { min: 0.12, bg: "var(--bg-green)", fg: "var(--green)" },
  { min: 0.08, bg: "var(--bg-green)", fg: "var(--green-soft)" },
  { min: 0.05, bg: "var(--bg-green)", fg: "var(--green-soft)" },
  { min: 0.02, bg: "var(--bg-ok)", fg: "var(--tier-ok)" },
  { min: 0, bg: "var(--bg-warn)", fg: "var(--tier-warn)" },
  { min: -999, bg: "var(--bg-red)", fg: "var(--red)" },
];
export function gcDivGrowth(v: number | null | undefined, thr: { min: number; bg: string; fg: string }[]) {
  if (v == null) return { bg: "", fg: "" };
  for (const t of thr) if (v >= t.min) return { bg: t.bg, fg: t.fg };
  return { bg: "", fg: "" };
}
export function DgCell({
  q,
  field,
}: {
  q: Partial<Record<'g1' | 'g3' | 'g5' | 'g10', number | null>>;
  field: 'g1' | 'g3' | 'g5' | 'g10';
}) {
  const v = q[field];
  const { bg, fg } = gcDivGrowth(v, DIVGR_THR);
  return (
    <td>
      <span
        style={{
          display: "inline-block",
          width: 64,
          textAlign: "right",
          fontSize: 13,
          fontFamily: "var(--mono)",
          padding: "2px 4px",
          borderRadius: 6,
          background: v != null ? bg : undefined,
          color: v != null ? fg : "var(--muted)",
        }}
      >
        {v != null ? (v * 100).toFixed(2).replace(".", ",") + "%" : "—"}
      </span>
    </td>
  );
}
export function scoreColor(s: number | null | undefined) {
  // calcScore returns 0-103; color bands are proportional to the maximum.
  if (!s && s !== 0) return { bg: "var(--s2)", fg: "var(--faint)" };
  if (s == null) return { bg: "var(--s2)", fg: "var(--faint)" };
  if (s < 21) return { bg: "var(--bg-red)", fg: "var(--red)" };
  if (s < 42) return { bg: "var(--bg-warn)", fg: "var(--tier-warn)" };
  if (s < 62) return { bg: "var(--bg-ok)", fg: "var(--tier-ok)" };
  if (s < 83) return { bg: "var(--bg-green)", fg: "var(--green)" };
  return { bg: "var(--bg-green)", fg: "var(--green)" };
}
export function payoutMetricColor(value: number | null | undefined) {
  if (value == null) return { bg: "var(--s2)", color: "var(--muted)" };
  if (value > 0.92) return { bg: "var(--bg-red)", color: "var(--red)" };
  if (value > 0.75) return { bg: "var(--bg-warn)", color: "var(--tier-warn)" };
  if (value > 0.6) return { bg: "var(--bg-ok)", color: "var(--tier-ok)" };
  if (value > 0.5) return { bg: "var(--bg-green)", color: "var(--green)" };
  return { bg: "var(--bg-green)", color: "var(--green)" };
}
export function yieldMetricColor(value: number | null | undefined) {
  if (value == null) return { bg: "var(--s2)", color: "var(--muted)" };
  if (value < 0.01) return { bg: "var(--bg-red)", color: "var(--red)" };
  if (value < 0.02) return { bg: "var(--bg-warn)", color: "var(--tier-warn)" };
  if (value < 0.035) return { bg: "var(--bg-ok)", color: "var(--tier-ok)" };
  return { bg: "var(--bg-green)", color: "var(--green)" };
}
