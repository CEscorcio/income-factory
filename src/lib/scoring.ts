import type { QualityItem } from "../types";

// ── Quality Score: 100 points, one table ─────────────────────────────────────
// Every criterion is a list of bands. A band applies while the value is below its
// upper bound `lt` (the last band has no bound). This table is the only definition:
// calcScore, the per-criterion breakdown and the Config legend all read it.

export type ScoreGroup = "dividend" | "growth" | "quality";
export const SCORE_GROUPS: Record<ScoreGroup, string> = {
  dividend: "Dividendo e retorno ao accionista",
  growth: "Crescimento",
  quality: "Qualidade",
};
export interface ScoreBand {
  /** Upper bound, exclusive. Omitted on the last band. */
  lt?: number;
  pts: number;
}
export interface ScoreCriterion {
  key: string;
  label: string;
  group: ScoreGroup;
  /** Quality fields this criterion reads (for the "auto" marker). */
  fields: (keyof QualityItem)[];
  unit: "pct" | "x";
  value: (q: QualityItem) => number | null;
  bands: ScoreBand[];
  /** Short reason shown under the criterion in Config. */
  note?: string;
}

const v = (x: number | null | undefined) => (x == null ? null : x);

export const SCORE_CRITERIA: ScoreCriterion[] = [
  // Dividend and shareholder return: 25
  {
    key: "py", label: "Payout", group: "dividend", fields: ["py"], unit: "pct", value: (q) => v(q.py),
    note: "Payout negativo (prejuízo) não pontua.",
    bands: [{ lt: 0, pts: 0 }, { lt: 0.5, pts: 10 }, { lt: 0.6, pts: 8 }, { lt: 0.75, pts: 6 }, { lt: 0.92, pts: 3 }, { pts: 0 }],
  },
  {
    key: "shy", label: "Shareholder yield (yield + buyback)", group: "dividend", fields: ["dy", "buyback"], unit: "pct",
    value: (q) => (q.dy == null && q.buyback == null ? null : (q.dy || 0) + (q.buyback || 0)),
    note: "Acima de 8% costuma ser sinal de risco (preço a cair), por isso pontua pouco.",
    bands: [{ lt: 0.005, pts: 0 }, { lt: 0.015, pts: 1 }, { lt: 0.025, pts: 2 }, { lt: 0.035, pts: 4 }, { lt: 0.045, pts: 6 }, { lt: 0.08, pts: 8 }, { pts: 2 }],
  },
  {
    key: "chowder", label: "Chowder (yield + DGR 5A)", group: "dividend", fields: ["dy", "g5"], unit: "pct",
    value: (q) => (q.dy == null || q.g5 == null ? null : q.dy + q.g5),
    bands: [{ lt: 0.08, pts: 0 }, { lt: 0.1, pts: 2 }, { lt: 0.12, pts: 4 }, { lt: 0.15, pts: 6 }, { pts: 7 }],
  },
  // Growth: 35
  {
    key: "g3", label: "Crescimento do dividendo 3A", group: "growth", fields: ["g3"], unit: "pct", value: (q) => v(q.g3),
    bands: [{ lt: 0, pts: 0 }, { lt: 0.02, pts: 1 }, { lt: 0.05, pts: 3 }, { lt: 0.08, pts: 5 }, { lt: 0.12, pts: 7 }, { pts: 8 }],
  },
  {
    key: "g5", label: "Crescimento do dividendo 5A", group: "growth", fields: ["g5"], unit: "pct", value: (q) => v(q.g5),
    bands: [{ lt: 0.01, pts: 0 }, { lt: 0.02, pts: 1 }, { lt: 0.04, pts: 3 }, { lt: 0.08, pts: 6 }, { lt: 0.1, pts: 8 }, { pts: 10 }],
  },
  {
    key: "g10", label: "Crescimento do dividendo 10A", group: "growth", fields: ["g10"], unit: "pct", value: (q) => v(q.g10),
    bands: [{ lt: 0, pts: 0 }, { lt: 0.03, pts: 1 }, { lt: 0.06, pts: 3 }, { pts: 4 }],
  },
  {
    key: "eps", label: "Crescimento do EPS", group: "growth", fields: ["eps"], unit: "pct", value: (q) => v(q.eps),
    bands: [{ lt: 0, pts: 0 }, { lt: 0.02, pts: 1 }, { lt: 0.05, pts: 3 }, { lt: 0.1, pts: 5 }, { pts: 7 }],
  },
  {
    key: "revgr", label: "Crescimento da receita", group: "growth", fields: ["revgr"], unit: "pct", value: (q) => v(q.revgr),
    bands: [{ lt: 0, pts: 0 }, { lt: 0.02, pts: 1 }, { lt: 0.05, pts: 2 }, { lt: 0.08, pts: 3 }, { lt: 0.12, pts: 4 }, { lt: 0.18, pts: 5 }, { pts: 6 }],
  },
  // Quality: 40
  {
    key: "roic", label: "ROIC", group: "quality", fields: ["roic"], unit: "pct", value: (q) => v(q.roic),
    bands: [{ lt: 0.02, pts: 0 }, { lt: 0.06, pts: 2 }, { lt: 0.09, pts: 4 }, { lt: 0.12, pts: 6 }, { lt: 0.15, pts: 8 }, { lt: 0.2, pts: 10 }, { pts: 12 }],
  },
  {
    key: "fcf", label: "FCF yield", group: "quality", fields: ["fcf"], unit: "pct", value: (q) => v(q.fcf),
    bands: [{ lt: 0, pts: 0 }, { lt: 0.03, pts: 1 }, { lt: 0.05, pts: 3 }, { lt: 0.08, pts: 6 }, { pts: 10 }],
  },
  {
    key: "debt", label: "Dívida líquida / EBITDA", group: "quality", fields: ["debt"], unit: "x", value: (q) => v(q.debt),
    note: "Caixa líquida (valor negativo) conta como dívida baixa.",
    bands: [{ lt: 1.5, pts: 10 }, { lt: 2.5, pts: 8 }, { lt: 3.5, pts: 6 }, { lt: 5, pts: 2 }, { pts: 0 }],
  },
  {
    key: "opmar", label: "Margem operacional", group: "quality", fields: ["opmar"], unit: "pct", value: (q) => v(q.opmar),
    bands: [{ lt: 0.05, pts: 0 }, { lt: 0.1, pts: 1 }, { lt: 0.15, pts: 3 }, { lt: 0.2, pts: 5 }, { lt: 0.3, pts: 7 }, { pts: 8 }],
  },
];

export const criterionMax = (c: ScoreCriterion) => Math.max(...c.bands.map((b) => b.pts));
export const SCORE_MAX = SCORE_CRITERIA.reduce((a, c) => a + criterionMax(c), 0);

export function bandPoints(c: ScoreCriterion, x: number | null): number {
  if (x == null || !Number.isFinite(x)) return 0;
  for (const b of c.bands) if (b.lt == null || x < b.lt) return b.pts;
  return 0;
}

export interface ScorePart {
  label: string;
  fields: string[];
  value: number | null;
  unit: "pct" | "x";
  pts: number;
  max: number;
}
/** Points per criterion. */
export function calcScoreParts(q: QualityItem): ScorePart[] {
  return SCORE_CRITERIA.map((c) => {
    const value = c.value(q);
    return { label: c.label, fields: c.fields as string[], value, unit: c.unit, pts: bandPoints(c, value), max: criterionMax(c) };
  });
}
export function calcScore(q: QualityItem): number {
  return calcScoreParts(q).reduce((a, x) => a + x.pts, 0);
}

// ── What a total means: five levels of 20 points ────────────────────────────
export interface ScoreTier {
  min: number;
  label: string;
  action: string;
  fg: string;
  bg: string;
}
/** Highest first. */
export const SCORE_TIERS: ScoreTier[] = [
  { min: 80, label: "Excelente", action: "Manter / Reforçar", fg: "var(--green)", bg: "var(--bg-green)" },
  { min: 60, label: "Forte", action: "Acompanhar", fg: "var(--green-soft)", bg: "var(--bg-green)" },
  { min: 40, label: "Médio", action: "Reavaliar", fg: "var(--tier-ok)", bg: "var(--bg-ok)" },
  { min: 20, label: "Fraco", action: "Candidato a saída", fg: "var(--tier-warn)", bg: "var(--bg-warn)" },
  { min: 0, label: "Mau", action: "Vender", fg: "var(--red)", bg: "var(--bg-red)" },
];
export function scoreTier(sc: number): ScoreTier {
  return SCORE_TIERS.find((t) => sc >= t.min) || SCORE_TIERS[SCORE_TIERS.length - 1];
}
/** "80–100", "60–79"… for legends. */
export function tierRange(t: ScoreTier): string {
  const i = SCORE_TIERS.indexOf(t);
  const hi = i === 0 ? SCORE_MAX : SCORE_TIERS[i - 1].min - 1;
  return t.min + "–" + hi;
}
