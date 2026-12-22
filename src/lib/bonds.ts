// Cash flows of a bond position: coupons on their dates and the redemption at maturity.
// Quantity is in lots of 100 face, so face value = n × 100 (BOND_FACE_UNIT).
// Zero-coupon bonds (T-bills) pay no coupons: their interest is the discount, face − cost,
// received at maturity. For coupon bonds the interest is the coupons; the difference between
// face and cost at maturity is a capital gain or loss, not interest.
import type { Position } from '../types';
import { BOND_FACE_UNIT, isBond } from './assets';
import { currencySymbol, getAv, sumYears } from './fifo';

export interface BondFlow {
  date: string;
  t: string;
  kind: 'coupon' | 'maturity';
  /** Interest in this flow (coupon, or the discount of a zero-coupon bond at maturity). */
  interest: number;
  /** Face value repaid (maturity only). */
  principal: number;
  /** Coupon bonds at maturity: face − cost (gain if positive). */
  gain?: number;
  cur: string;
}

export const bondFace = (p: Position) => (p.n || 0) * BOND_FACE_UNIT;
export const isZeroCoupon = (p: Position) => !(p.coupon && p.coupon > 0);
/** Coupon payments per year (1, 2, 4 or 12; default 1). */
export const couponsPerYear = (p: Position) => ([1, 2, 4, 12].includes(p.couponFreq || 0) ? (p.couponFreq as number) : 1);
/** One coupon payment for the whole position. */
export const couponAmount = (p: Position) => (bondFace(p) * (p.coupon || 0)) / couponsPerYear(p);
const pad = (n: number) => String(n).padStart(2, "0");

/** Coupon dates from `from` to `to` (inclusive, ISO days), never after maturity. */
export function couponDates(p: Position, from: string, to: string): string[] {
  if (!isBond(p) || isZeroCoupon(p) || !p.maturity) return [];
  const freq = couponsPerYear(p);
  const anchor = /^\d{2}-\d{2}$/.test(p.couponDate || "") ? (p.couponDate as string) : p.maturity.slice(5);
  const [am, ad] = anchor.split("-").map(Number);
  const end = to < p.maturity ? to : p.maturity;
  const out = new Set<string>();
  const step = 12 / freq;
  for (let y = Number(from.slice(0, 4)) - 1; y <= Number(end.slice(0, 4)); y++) {
    for (let k = 0; k < freq; k++) {
      const m0 = am - 1 + k * step;
      const yy = y + Math.floor(m0 / 12);
      const mm = (m0 % 12) + 1;
      const last = new Date(Date.UTC(yy, mm, 0)).getUTCDate();
      const d = `${yy}-${pad(mm)}-${pad(Math.min(ad, last))}`;
      if (d >= from && d <= end) out.add(d);
    }
  }
  return [...out].sort();
}

/** Flows of an open bond position between two ISO days (inclusive). */
export function bondFlows(p: Position, from: string, to: string): BondFlow[] {
  if (!isBond(p) || !(p.n > 0)) return [];
  const cur = currencySymbol(p.cat);
  const face = bondFace(p);
  const out: BondFlow[] = couponDates(p, from, to).map((date) => ({
    date,
    t: p.t,
    kind: "coupon",
    interest: couponAmount(p),
    principal: 0,
    cur,
  }));
  if (p.maturity && p.maturity >= from && p.maturity <= to) {
    const cost = (p.n || 0) * getAv(p);
    const diff = face - cost;
    out.push({
      date: p.maturity,
      t: p.t,
      kind: "maturity",
      interest: isZeroCoupon(p) ? diff : 0,
      principal: face,
      ...(isZeroCoupon(p) ? {} : { gain: diff }),
      cur,
    });
  }
  return out;
}

/** Open bonds past their maturity date: the redemption still has to be recorded. */
export const maturedOpenBonds = (pos: Position[] | null | undefined, today: string) =>
  (pos || []).filter((p) => isBond(p) && p.n > 0 && p.maturity && p.maturity <= today);

/** Interest still to come from today to maturity (coupons, or the discount). */
export const interestToMaturity = (p: Position, today: string) =>
  p.maturity ? bondFlows(p, today, p.maturity).reduce((s, f) => s + f.interest, 0) : 0;

/** Interest received per year (closed or open bonds), from `interestByYear`. */
export const interestReceivedTotal = (p: Position) => sumYears(p.interestByYear);

/** Coupons paid after `since` up to maturity, per year, for years not already in `interestByYear`
 *  (rounded to cents). Used when the redemption is recorded. Assumes the current quantity was held throughout. */
export function couponsByYearUntilMaturity(p: Position, since: string | undefined): Record<string, number> {
  if (!p.maturity || isZeroCoupon(p)) return {};
  const out: Record<string, number> = {};
  couponDates(p, since || p.maturity, p.maturity)
    .filter((d) => !since || d > since)
    .forEach((d) => {
      const y = d.slice(0, 4);
      if (p.interestByYear?.[y] != null) return;
      out[y] = Math.round(((out[y] || 0) + couponAmount(p)) * 100) / 100;
    });
  return out;
}
