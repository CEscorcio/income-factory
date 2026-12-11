
// Threshold/color lookup + cell renderer for dividend-growth-rate table cells
// (Quality Score table). Hoisted to top level — was previously defined inside
// QualityScoreTable's render body and used as a JSX component, which forced a
// full unmount/remount of the whole table on every re-render.
export const DIVGR_THR: { min: number; bg: string; fg: string }[] = [
  { min: 0.12, bg: "#052e16", fg: "var(--green)" },
  { min: 0.08, bg: "#14532d", fg: "#86efac" },
  { min: 0.05, bg: "#1e3a1e", fg: "#bbf7d0" },
  { min: 0.02, bg: "#292401", fg: "#fde68a" },
  { min: 0, bg: "#3b1a00", fg: "#fdba74" },
  { min: -999, bg: "#3b0a0a", fg: "var(--red)" },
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
        {v != null ? (v * 100).toFixed(2) + "%" : "—"}
      </span>
    </td>
  );
}
export function scoreColor(s: number | null | undefined) {
  // calcScore returns 0-103; color bands are proportional to the maximum.
  if (!s && s !== 0) return { bg: "#1c1c1f", fg: "#4b5563" };
  if (s == null) return { bg: "#1c1c1f", fg: "#4b5563" };
  if (s < 21) return { bg: "#3b0a0a", fg: "var(--red)" };
  if (s < 42) return { bg: "#431407", fg: "var(--tier-warn)" };
  if (s < 62) return { bg: "#3d3108", fg: "var(--tier-ok)" };
  if (s < 83) return { bg: "#14532d", fg: "var(--green)" };
  return { bg: "#052e16", fg: "var(--green)" };
}
export function payoutMetricColor(value: number | null | undefined) {
  if (value == null) return { bg: "#1c1c1f", color: "var(--muted)" };
  if (value > 0.92) return { bg: "#3b0a0a", color: "var(--red)" };
  if (value > 0.75) return { bg: "#431407", color: "var(--tier-warn)" };
  if (value > 0.6) return { bg: "#3d3108", color: "var(--tier-ok)" };
  if (value > 0.5) return { bg: "#14532d", color: "var(--green)" };
  return { bg: "#052e16", color: "var(--green)" };
}
export function yieldMetricColor(value: number | null | undefined) {
  if (value == null) return { bg: "#1c1c1f", color: "var(--muted)" };
  if (value < 0.01) return { bg: "#3b0a0a", color: "var(--red)" };
  if (value < 0.02) return { bg: "#431407", color: "var(--tier-warn)" };
  if (value < 0.035) return { bg: "#3d3108", color: "var(--tier-ok)" };
  return { bg: "#052e16", color: "var(--green)" };
}
