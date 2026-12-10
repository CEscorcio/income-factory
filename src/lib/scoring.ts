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
  return (
    sPy(q.py) +
    sShrYield((q.dy || 0) + (q.buyback || 0)) +
    sChowder(q.dy, q.g5) +
    sG3(q.g3) +
    sG5(q.g5) +
    sG10(q.g10) +
    sEps(q.eps) +
    sDebt(q.debt) +
    sRoic(q.roic) +
    sFcf(q.fcf) +
    sRevGr(q.revgr) +
    sOpMar(q.opmar)
  );
}
