import type { Position } from '../types';

// Asset classes: Acções, ETFs and Bonds. `cat` holds the currency for stocks and bonds
// (USD or EUR) and "ETF" for ETFs; bonds are marked with `kind: "bond"`.
export type AssetClass = 'stock' | 'etf' | 'bond';
export const ASSET_CLASS_LABEL: Record<AssetClass, string> = { stock: "Acções", etf: "ETFs", bond: "Bonds" };
export const isBond = (p: Pick<Position, 'kind'> | null | undefined): boolean => p?.kind === "bond";
export const isEtf = (p: Pick<Position, 'cat'> | null | undefined): boolean => p?.cat === "ETF";
export const isStock = (p: Pick<Position, 'cat' | 'kind'> | null | undefined): boolean => !!p && !isEtf(p) && !isBond(p);
export const assetClass = (p: Pick<Position, 'cat' | 'kind'>): AssetClass =>
  isBond(p) ? "bond" : isEtf(p) ? "etf" : "stock";
// Bonds are quoted in % of face value (97.8036) and held in units of 100 of face value,
// so n × price is the market value like for shares.
export const BOND_FACE_UNIT = 100;

/** Bonds before schema 3 kept their interest in divByYear/div; move it to interestByYear. */
export function moveBondInterest<T>(p: T): T {
  const x = p as unknown as { kind?: string; divByYear?: Record<string, number>; div?: number; interestByYear?: Record<string, number> };
  if (!x || x.kind !== "bond" || !x.divByYear || !Object.keys(x.divByYear).length) return p;
  const interest = { ...(x.interestByYear || {}) };
  Object.entries(x.divByYear).forEach(([y, v]) => {
    interest[y] = (interest[y] || 0) + (v || 0);
  });
  const { divByYear: _d, div: _v, ...rest } = x;
  return { ...rest, interestByYear: interest } as unknown as T;
}
