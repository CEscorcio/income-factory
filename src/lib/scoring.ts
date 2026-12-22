import type { QualityItem } from "../types";

// ── Global scoring function (single source of truth) ─────────────────────────
export function calcScore(q: QualityItem): number {
  // 103 pts total: Payout(10)+ShrYield(8)+Chowder(6)+G3(10)+G5(10)+G10(3)+EPS(8)+Debt(6)+ROIC(14)+FCF(10)+RevGr(10)+OpMar(8)
  function sPy(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v > 0.92) return 0;
    if (v > 0.75) return 3;
    if (v > 0.6) return 6;
    if (v > 0.5) return 8;
    return 10;
  }
  function sShrYield(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0.005) return 0;
    if (v < 0.015) return 1;
    if (v < 0.025) return 2;
    if (v < 0.035) return 4;
    if (v < 0.045) return 6;
    return 8;
  }
  function sChowder(dy: number | null | undefined, g5: number | null | undefined): number {
    if (dy == null || g5 == null) return 0;
    const v = dy + g5;
    if (v <= 0.08) return 0;
    if (v <= 0.1) return 2;
    if (v <= 0.12) return 4;
    if (v <= 0.15) return 5;
    return 6;
  }
  function sG3(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0) return 0;
    if (v < 0.02) return 2;
    if (v < 0.05) return 4;
    if (v < 0.08) return 6;
    if (v < 0.12) return 8;
    return 10;
  }
  function sG5(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0) return 0;
    if (v < 0.01) return 0;
    if (v < 0.02) return 1;
    if (v < 0.04) return 3;
    if (v < 0.08) return 6;
    if (v < 0.1) return 8;
    return 10;
  }
  function sG10(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0) return 0;
    if (v < 0.03) return 1;
    if (v < 0.06) return 2;
    return 3;
  }
  function sEps(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0) return 0;
    if (v < 0.02) return 1;
    if (v < 0.05) return 3;
    if (v < 0.1) return 6;
    return 8;
  }
  function sDebt(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 1.5) return 6;
    if (v < 2.5) return 5;
    if (v < 3.5) return 4;
    if (v < 5.0) return 1;
    return 0;
  }
  function sRoic(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0.02) return 1;
    if (v < 0.06) return 3;
    if (v < 0.09) return 5;
    if (v < 0.12) return 7;
    if (v < 0.15) return 9;
    if (v < 0.2) return 11;
    if (v < 0.25) return 13;
    return 14;
  }
  function sRevGr(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0) return 0;
    if (v < 0.02) return 1;
    if (v < 0.05) return 3;
    if (v < 0.08) return 5;
    if (v < 0.12) return 7;
    if (v < 0.18) return 9;
    return 10;
  }
  function sOpMar(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0.05) return 0;
    if (v < 0.1) return 1;
    if (v < 0.15) return 3;
    if (v < 0.2) return 5;
    if (v < 0.3) return 7;
    return 8;
  }
  function sFcf(v: number | null | undefined): number {
    if (v == null) return 0;
    if (v < 0.03) return 1;
    if (v < 0.05) return 3;
    if (v < 0.08) return 6;
    return 10;
  }
  return scoreParts(q, { sPy, sShrYield, sChowder, sG3, sG5, sG10, sEps, sDebt, sRoic, sFcf, sRevGr, sOpMar }).reduce((a, x) => a + x.pts, 0);
}

type Band = (v: number | null | undefined) => number;
interface Bands {
  sPy: Band; sShrYield: Band; sChowder: (dy: number | null | undefined, g5: number | null | undefined) => number;
  sG3: Band; sG5: Band; sG10: Band; sEps: Band; sDebt: Band; sRoic: Band; sFcf: Band; sRevGr: Band; sOpMar: Band;
}
export interface ScorePart {
  label: string;
  /** Quality fields this criterion reads (for the "auto" marker). */
  fields: string[];
  value: number | null;
  unit: 'pct' | 'x';
  pts: number;
  max: number;
}
let bandsRef: Bands | null = null;
function scoreParts(q: QualityItem, b: Bands): ScorePart[] {
  bandsRef = b;
  const sy = q.dy == null && q.buyback == null ? null : (q.dy || 0) + (q.buyback || 0);
  const ch = q.dy == null || q.g5 == null ? null : q.dy + q.g5;
  return [
    { label: "Payout", fields: ["py"], value: q.py ?? null, unit: "pct", pts: b.sPy(q.py), max: 10 },
    { label: "Shareholder yield (yield + buyback)", fields: ["dy", "buyback"], value: sy, unit: "pct", pts: b.sShrYield(sy), max: 8 },
    { label: "Chowder (yield + DGR 5A)", fields: ["dy", "g5"], value: ch, unit: "pct", pts: b.sChowder(q.dy, q.g5), max: 6 },
    { label: "Crescimento do dividendo 3A", fields: ["g3"], value: q.g3 ?? null, unit: "pct", pts: b.sG3(q.g3), max: 10 },
    { label: "Crescimento do dividendo 5A", fields: ["g5"], value: q.g5 ?? null, unit: "pct", pts: b.sG5(q.g5), max: 10 },
    { label: "Crescimento do dividendo 10A", fields: ["g10"], value: q.g10 ?? null, unit: "pct", pts: b.sG10(q.g10), max: 3 },
    { label: "Crescimento do EPS", fields: ["eps"], value: q.eps ?? null, unit: "pct", pts: b.sEps(q.eps), max: 8 },
    { label: "Dívida líquida / EBITDA", fields: ["debt"], value: q.debt ?? null, unit: "x", pts: b.sDebt(q.debt), max: 6 },
    { label: "ROIC", fields: ["roic"], value: q.roic ?? null, unit: "pct", pts: b.sRoic(q.roic), max: 14 },
    { label: "FCF yield", fields: ["fcf"], value: q.fcf ?? null, unit: "pct", pts: b.sFcf(q.fcf), max: 10 },
    { label: "Crescimento da receita", fields: ["revgr"], value: q.revgr ?? null, unit: "pct", pts: b.sRevGr(q.revgr), max: 10 },
    { label: "Margem operacional", fields: ["opmar"], value: q.opmar ?? null, unit: "pct", pts: b.sOpMar(q.opmar), max: 8 },
  ];
}
/** Points per criterion (same bands as calcScore). */
export function calcScoreParts(q: QualityItem): ScorePart[] {
  if (!bandsRef) calcScore(q);
  return scoreParts(q, bandsRef as Bands);
}
