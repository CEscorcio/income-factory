import type { Config, InvestmentLotRow, InvestmentsSection, Position, Wealth } from '../types';
import { referencePrice } from './prices';

// Wealth sections holding lots bought outside the main portfolio, and their owner.
// Any wealth key ending in "Investimentos" (e.g. "anaInvestimentos") is one owner's
// section; the owner defaults to the capitalised prefix, or section.owner / section.label.
export const isInvestmentKey = (key: string): boolean => /^[a-z][A-Za-z0-9]*Investimentos$/.test(key);
export const INVESTMENT_COLORS = ["#f472b6", "#fbbf24", "#34d399", "#60a5fa", "#c084fc"];
export function wealthInvestments(
  wealth: Wealth | null | undefined,
): { key: string; owner: string; label: string; color: string }[] {
  const w: Wealth = wealth || {};
  return Object.keys(w)
    .filter((key) => isInvestmentKey(key) && w[key] && typeof w[key] === "object")
    .map((key, i) => {
      const section = w[key] as InvestmentsSection;
      const prefix = key.slice(0, -"Investimentos".length);
      const owner = section.owner || prefix.charAt(0).toUpperCase() + prefix.slice(1);
      return {
        key,
        owner,
        label: section.label || "Investimentos " + owner,
        color: (w.netWorthColors || {})[key] || INVESTMENT_COLORS[i % INVESTMENT_COLORS.length],
      };
    });
}
// Lots of one owner's section (wealth.<owner>Investimentos.investimentos).
export function investmentsOf(wealth: Wealth | null | undefined, key: string): InvestmentLotRow[] {
  const section = wealth?.[key] as InvestmentsSection | undefined;
  return Array.isArray(section?.investimentos) ? section.investimentos : [];
}
// One lot: units = invested / purchase price; current value needs a price
// (referencePrice). Without a price the value falls back to the amount invested.
export function investmentLot(r: InvestmentLotRow, pos: Position[] | null | undefined, cfg: Config | null | undefined) {
  const ref = referencePrice(r.ticker, pos, cfg);
  const cv = ref?.cv ?? null;
  const units = r.precoCompra && r.valorInvestido ? r.valorInvestido / r.precoCompra : null;
  const currentVal = units && cv ? units * cv : null;
  const pl = currentVal != null ? currentVal - r.valorInvestido : null;
  const plp = pl != null && r.valorInvestido ? pl / r.valorInvestido : null;
  return { ref, cv, units, currentVal, value: currentVal ?? (r.valorInvestido || 0), pl, plp };
}
export function investmentsSummary(
  items: InvestmentLotRow[] | null | undefined,
  pos: Position[] | null | undefined,
  cfg: Config | null | undefined,
) {
  return (items || []).reduce(
    (acc, r) => {
      const lot = investmentLot(r, pos, cfg);
      acc.value += lot.value;
      acc.cost += r.valorInvestido || 0;
      acc.pl = acc.value - acc.cost;
      return acc;
    },
    { value: 0, cost: 0, pl: 0 },
  );
}
