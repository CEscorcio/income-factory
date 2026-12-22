import type { Config, Position } from '../types';

// ── App constants ────────────────────────────────────────────────────────────
export const CUR_YEAR = new Date().getFullYear();
// Dynamically built: current year down to 2020, so new years auto-appear
// and historical data from 2020 onward is never silently dropped.
export const YEARS = (() => {
  const cur = new Date().getFullYear(),
    start = 2020,
    ys: number[] = [];
  for (let y = cur; y >= start; y--) ys.push(y);
  return ys;
})();
// Years with juros / wealth data, newest first, as strings ('2026','2025',…,'2023'); grows each January.
export const DATA_YEARS = YEARS.filter((y) => y >= 2023).map(String);
// Note: the visible year range shown in Income/Dividendos tables is now computed
// per-component from actual transaction/income dates (see displayYears/DISP_YEARS
// inside Income and DividendosPage) instead of a hardcoded floor here.
export const SOLD_DEFAULTS: Position[] = [];
// ── Shared utility: holding period in fractional years between two date strings ──
// Returns null if either date is missing or invalid (callers must guard).
export function calcHoldingYears(entry: string | null | undefined, exit: string | null | undefined): number | null {
  if (!entry || !exit) return null;
  const e = new Date(entry),
    x = new Date(exit);
  if (isNaN(e.getTime()) || isNaN(x.getTime())) return null;
  return (x.getTime() - e.getTime()) / (365.25 * 24 * 3600 * 1000);
}
// Config defaults (overridden by config.json)
export const DCFG: Config = {
  taxRate: 0.28,
  monthlyCapital: 500,
  targetYield: 0.045,
  divGrowth: 0.03,
  portfolioGoal: 50000,
  // Owner of the main portfolio (stocks + ETFs) on Net Worth; set in Config.
  fxEurUsd: 1.08,
  despesasItems: [],
  benchmarkCache: {
    sp500: { byYear: { 2023: 0.2629, 2024: 0.2502, 2025: 0.1788, "2026 YTD": 0.0601 } },
    msciWorld: { byYear: { 2023: 0.2379, 2024: 0.1867, 2025: 0.2109, "2026 YTD": 0.052 } },
    asOf: "2026-11-25",
  },
  // Default WHT-by-country treaty table — previously this key had NO default
  // anywhere, so if it was ever missing (fresh install, data reset, or a
  // config.json import that predates this field), every country's WHT
  // silently computed as 0%, understating "retido" and the double-taxation
  // refund card without any warning. Now there's always a sane fallback.
  whtByCountry: {
    "🇺🇸": { name: "US", domestic: 0.3, treaty: 0.15, note: "Tratado PT-US (1994) · crédito IRS de 28%" },
    "🇬🇧": {
      name: "UK",
      domestic: 0.0,
      treaty: 0.0,
      note: "UK não retém na fonte dividendos a não-residentes · declarar em PT",
    },
    "🇳🇱": { name: "NL", domestic: 0.15, treaty: 0.15, note: "Retido na fonte (NL) · crédito fiscal em PT" },
    "🇵🇹": {
      name: "PT",
      domestic: 0.35,
      treaty: 0.0,
      note: "Sem retenção na fonte · tributado directamente em PT",
    },
    "🇫🇷": { name: "FR", domestic: 0.3, treaty: 0.15, note: "Tratado PT-FR · crédito fiscal em PT" },
    "🇩🇪": {
      name: "DE",
      domestic: 0.26375,
      treaty: 0.15,
      note: "Tratado PT-DE (reduz 26.4% → 15%) · crédito em PT",
    },
    "🇩🇰": { name: "DK", domestic: 0.27, treaty: 0.1, note: "Tratado PT-DK · crédito fiscal em PT" },
    "🇪🇸": { name: "ES", domestic: 0.19, treaty: 0.15, note: "Tratado PT-ES · crédito fiscal em PT" },
    "🇮🇪": {
      name: "IE",
      domestic: 0.0,
      treaty: 0.0,
      note: "ETFs domiciliados em Irlanda: 0% WHT na distribuição",
    },
    "🇱🇺": { name: "LU", domestic: 0.15, treaty: 0.15, note: "ETFs domiciliados no Luxemburgo · 15% treaty" },
    "🌐": {
      name: "—",
      domestic: 0.0,
      treaty: 0.0,
      note: "Global ETFs / não identificado · sem WHT registado",
    },
  },
};
export function monthlyExpensesTotal(cfg: Pick<Config, 'despesasItems'> | null | undefined): number {
  return (Array.isArray(cfg?.despesasItems) ? cfg!.despesasItems : []).reduce<number>((sum, item) => {
    const amount = Number(item?.amount);
    return sum + (Number.isFinite(amount) && amount > 0 ? amount : 0);
  }, 0);
}

/** Name of the main portfolio (stocks + ETFs) on Net Worth and the Dashboard. */
export const PORT_LABEL = "Carteira Principal";
/** Name the stock portfolio goes by in Net Worth: config.portfolioOwner (set in the data file,
 *  e.g. an owner from wealth.owners) or "Carteira Principal". */
export function portfolioLabel(cfg: { portfolioOwner?: string } | null | undefined): string {
  const o = typeof cfg?.portfolioOwner === "string" ? cfg.portfolioOwner.trim() : "";
  return o || PORT_LABEL;
}
