import type { Config, Position } from '../types';
import { calcHoldingYears } from './constants';
import { currencySymbol, fifoEngine } from './fifo';
import type { FifoSale, FifoUsedLot } from './fifo';

export interface CapitalGainsEvent {
  ticker: string;
  name: string;
  date: string;
  buyDate: string;
  n: number;
  sellPrice: number;
  avgBuyPrice: number;
  proceeds: number;
  costBasis: number;
  pl: number;
  proceedsEur: number;
  costEur: number;
  feeEur: number;
  fxSale: number;
  plEur: number;
  positiveGainEur: number;
  taxPotentialEur: number;
  taxEur: number;
  rate: number;
  yrs: number;
  sym: string;
  fee: number;
  fifoLots: FifoUsedLot[];
  source: 'sold' | 'sold-legacy' | 'active';
}

// Portuguese capital-gains tax tiers by holding period (years) — single source of truth.
// Previously reimplemented independently in TaxCalcPage, the Analytics "Imposto Pago por
// Ano" card, and the CSV export, with two different scaling conventions (0-100 vs 0-1) —
// exactly the kind of drift that let a currency-conversion bug slip through undetected.
export const PT_CG_TAX_TIERS = [
  { from: 0, rate: 0.28 },
  { from: 2, rate: 0.252 },
  { from: 5, rate: 0.224 },
  { from: 8, rate: 0.196 },
];
export function cgRateForHoldingBase(years: number, fallbackRate?: number | null): number {
  for (let i = PT_CG_TAX_TIERS.length - 1; i >= 0; i--) {
    if (years >= PT_CG_TAX_TIERS[i].from) return PT_CG_TAX_TIERS[i].rate;
  }
  return fallbackRate ?? 0.28;
}
// fxRate: a number (one rate for everything) or a function date→rate (USD per EUR).
// With a function, each USD amount is converted at its own date, as the Portuguese
// IRS requires: proceeds at the sale date, each lot's cost at its purchase date.
export function buildCapitalGainsEvents(
  pos: Position[] | null | undefined,
  sold: Position[] | null | undefined,
  fxRate: number | ((date: string) => number) | null | undefined,
  taxRate?: number | null,
): CapitalGainsEvent[] {
  const events: CapitalGainsEvent[] = [];
  const fxOn: (date: string) => number = typeof fxRate === "function" ? fxRate : () => fxRate || 1.08;
  const addSale = (position: Position, sale: FifoSale, source: CapitalGainsEvent['source']) => {
    const shareCount = sale.n || 0;
    if (shareCount <= 0 || !sale.date) return;
    const isUSD = position.cat === "USD";
    const toEur = (v: number, date: string | undefined) => (isUSD ? v / fxOn(date || '') : v);
    const fallbackBuyDate = position.transactions?.find((tx) => tx.type === "buy")?.date || position.entry;
    let weightedYears = 0,
      positiveGain = 0,
      taxPotential = 0;
    let positiveGainEur = 0,
      taxPotentialEur = 0,
      costEur = 0;
    const proceedsEur = toEur(sale.proceeds, sale.date);
    const lots = sale.lots || [];
    if (lots.length) {
      lots.forEach((lot) => {
        const years = calcHoldingYears(lot.date, sale.date) ?? 0;
        const rateY = cgRateForHoldingBase(years, taxRate);
        weightedYears += (lot.n / shareCount) * years;
        const lotProceeds = sale.proceeds * (lot.n / shareCount);
        const lotGain = lotProceeds - lot.n * lot.price;
        if (lotGain > 0) {
          positiveGain += lotGain;
          taxPotential += lotGain * rateY;
        }
        const lotCostEur = toEur(lot.n * lot.price, lot.date || fallbackBuyDate);
        costEur += lotCostEur;
        const lotGainEur = proceedsEur * (lot.n / shareCount) - lotCostEur;
        if (lotGainEur > 0) {
          positiveGainEur += lotGainEur;
          taxPotentialEur += lotGainEur * rateY;
        }
      });
    } else {
      weightedYears = calcHoldingYears(fallbackBuyDate, sale.date) ?? 0;
      positiveGain = Math.max(0, sale.realPL);
      taxPotential = positiveGain * cgRateForHoldingBase(weightedYears, taxRate);
      costEur = toEur(sale.costBasis, fallbackBuyDate);
      positiveGainEur = Math.max(0, proceedsEur - costEur);
      taxPotentialEur = positiveGainEur * cgRateForHoldingBase(weightedYears, taxRate);
    }
    const rate =
      positiveGainEur > 0
        ? taxPotentialEur / positiveGainEur
        : positiveGain > 0
          ? taxPotential / positiveGain
          : cgRateForHoldingBase(weightedYears, taxRate);
    events.push({
      ticker: position.t,
      name: position.name || position.t,
      date: sale.date,
      buyDate: lots.length > 1 ? "" : lots[0]?.date || fallbackBuyDate || "",
      n: shareCount,
      sellPrice: sale.price,
      avgBuyPrice: sale.costBasis / shareCount,
      proceeds: sale.proceeds,
      costBasis: sale.costBasis,
      pl: sale.realPL,
      proceedsEur,
      costEur,
      feeEur: toEur(sale.fee || 0, sale.date),
      fxSale: isUSD ? fxOn(sale.date) : 1,
      plEur: proceedsEur - costEur,
      positiveGainEur,
      taxPotentialEur,
      taxEur: 0,
      rate,
      yrs: weightedYears,
      sym: currencySymbol(position.cat),
      fee: sale.fee || 0,
      fifoLots: lots,
      source,
    });
  };
  (sold || []).forEach((position) => {
    if (position.transactions?.length) {
      fifoEngine(position.transactions).sells.forEach((sale) => addSale(position, sale, "sold"));
    } else if (position.exit) {
      const proceeds = (position.n || 0) * (position.sv || 0);
      const cost = (position.n || 0) * (position.av || 0);
      const sale: FifoSale = {
        date: position.exit,
        n: position.n || 0,
        price: position.sv || 0,
        fee: 0,
        proceeds,
        costBasis: cost,
        realPL: proceeds - cost,
        lots: [],
      };
      addSale(position, sale, "sold-legacy");
    }
  });
  (pos || []).forEach((position) => {
    if (!position.transactions?.length) return;
    fifoEngine(position.transactions).sells.forEach((sale) => addSale(position, sale, "active"));
  });
  return events;
}
export function applyAnnualCapitalGainsTax(events: CapitalGainsEvent[]): {
  events: CapitalGainsEvent[];
  taxByYear: Record<string, number>;
} {
  const byYear: Record<string, { pl: number; positiveGain: number; taxPotential: number }> = {};
  events.forEach((event) => {
    const year = String(event.date || "").slice(0, 4);
    if (!/^\d{4}$/.test(year)) return;
    if (!byYear[year]) byYear[year] = { pl: 0, positiveGain: 0, taxPotential: 0 };
    byYear[year].pl += event.plEur;
    byYear[year].positiveGain += event.positiveGainEur;
    byYear[year].taxPotential += event.taxPotentialEur;
  });
  const taxByYear: Record<string, number> = {};
  Object.entries(byYear).forEach(([year, totals]) => {
    const lossOffsetRatio =
      totals.positiveGain > 0 ? Math.min(1, Math.max(0, totals.pl) / totals.positiveGain) : 0;
    taxByYear[year] = totals.taxPotential * lossOffsetRatio;
  });
  const eventsWithTax = events.map((event) => {
    const year = String(event.date || "").slice(0, 4);
    const totals = byYear[year];
    const ratio = totals && totals.taxPotential > 0 ? taxByYear[year] / totals.taxPotential : 0;
    return { ...event, taxEur: event.taxPotentialEur * ratio };
  });
  return { events: eventsWithTax, taxByYear };
}
// Withholding tax rate for a country flag — treaty rate preferred over domestic.
// Single source of truth reading cfg.whtByCountry; was duplicated inline in 4 places.
export function whtRateForCountry(cfg: Pick<Config, 'whtByCountry'> | null | undefined, country: string | null | undefined): number {
  const w = country ? (cfg?.whtByCountry || {})[country] : undefined;
  return w?.treaty ?? w?.domestic ?? 0;
}
