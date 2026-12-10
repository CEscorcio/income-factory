// @ts-nocheck
import { referencePrice } from './prices';

// Wealth sections holding lots bought outside the main portfolio, and their owner.
// Any wealth key ending in "Investimentos" (e.g. "anaInvestimentos") is one owner's
// section; the owner defaults to the capitalised prefix, or section.owner / section.label.
export const isInvestmentKey = (key) => /^[a-z][A-Za-z0-9]*Investimentos$/.test(key);
export const INVESTMENT_COLORS = ["#f472b6", "#fbbf24", "#34d399", "#60a5fa", "#c084fc"];
export function wealthInvestments(wealth) {
  return Object.keys(wealth || {})
    .filter((key) => isInvestmentKey(key) && wealth[key] && typeof wealth[key] === "object")
    .map((key, i) => {
      const prefix = key.slice(0, -"Investimentos".length);
      const owner = wealth[key].owner || prefix.charAt(0).toUpperCase() + prefix.slice(1);
      return {
        key,
        owner,
        label: wealth[key].label || "Investimentos " + owner,
        color: (wealth.netWorthColors || {})[key] || INVESTMENT_COLORS[i % INVESTMENT_COLORS.length],
      };
    });
}
// One lot: units = invested / purchase price; current value needs a price
// (referencePrice). Without a price the value falls back to the amount invested.
export function investmentLot(r, pos, cfg) {
  const ref = referencePrice(r.ticker, pos, cfg);
  const cv = ref?.cv ?? null;
  const units = r.precoCompra && r.valorInvestido ? r.valorInvestido / r.precoCompra : null;
  const currentVal = units && cv ? units * cv : null;
  const pl = currentVal != null ? currentVal - r.valorInvestido : null;
  const plp = pl != null && r.valorInvestido ? pl / r.valorInvestido : null;
  return { ref, cv, units, currentVal, value: currentVal ?? (r.valorInvestido || 0), pl, plp };
}
export function investmentsSummary(items, pos, cfg) {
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
