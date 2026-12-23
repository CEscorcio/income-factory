import type { Position } from '../types';
import { CUR_YEAR } from './constants';

// Shared SVG donut-path builder used by all pie charts.
// a1/a2 in radians, ro=outer radius, ri=inner radius, cx/cy=centre.
// Shared SVG arc path helper — takes degrees, returns a path 'd' string
export function donutPath(cx: number, cy: number, ro: number, ri: number, a1: number, a2: number): string {
  const lg = a2 - a1 > Math.PI ? 1 : 0;
  const pt = (a: number, r: number) => [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  const [x1, y1] = pt(a1, ro),
    [x2, y2] = pt(a2, ro),
    [xi2, yi2] = pt(a2, ri),
    [xi1, yi1] = pt(a1, ri);
  return `M${x1},${y1} A${ro},${ro},0,${lg},1,${x2},${y2} L${xi2},${yi2} A${ri},${ri},0,${lg},0,${xi1},${yi1}Z`;
}
// Shared slice-angle math for every donut/pie component in the app. Was
// hand-copied with the exact same logic into 7+ separate components
// (CountryPie, SectorPie, StockEtfPie, AssetAllocationPie, DonutChart, etc.)
// — consolidated here so a future fix only has to happen once.
// items: array of objects with a numeric `val` field (plus whatever else the
// caller wants to keep, e.g. label/col/pl). Returns the same objects with
// pct/d (svg path)/mid added, in the given order (caller pre-sorts).
export function computeDonutSlices<T extends { val: number }>(
  items: T[],
  cx: number,
  cy: number,
  ro: number,
  ri: number,
): (T & { pct: number; mid: number; d: string })[] {
  const tot = items.reduce((s, x) => s + (x.val || 0), 0);
  let ang = -Math.PI / 2;
  return items.map((x) => {
    const sw = tot > 0 ? (x.val / tot) * Math.PI * 2 : 0,
      a1 = ang,
      a2 = ang + sw;
    ang = a2;
    return { ...x, pct: tot > 0 ? x.val / tot : 0, mid: (a1 + a2) / 2, d: donutPath(cx, cy, ro, ri, a1, a2) };
  });
}
// Aggregate sold positions dividends by year, split by currency.
// Returns {USD:{2023:n,...}, EUR:{2023:n,...}}
export function buildSoldByYear(sold: Position[] | null | undefined): { USD: Record<string, number>; EUR: Record<string, number> } {
  const acc: { USD: Record<string, number>; EUR: Record<string, number> } = { USD: {}, EUR: {} };
  (sold || []).forEach((p) => {
    const k = p.cat === "USD" ? "USD" : "EUR";
    if (p.divByYear && Object.keys(p.divByYear).length > 0) {
      // Has per-year breakdown — use directly
      Object.entries(p.divByYear).forEach(([yr, v]) => {
        if (v > 0) {
          acc[k][yr] = (acc[k][yr] || 0) + v;
        }
      });
    } else if (p.div && p.div > 0) {
      // C8 FIX: distribute flat lifetime p.div evenly across holding years
      // instead of dumping entire amount into exit year
      const y0 = parseInt((p.entry || p.exit || "2023").slice(0, 4));
      const y1 = parseInt((p.exit || String(CUR_YEAR)).slice(0, 4));
      const numYears = Math.max(1, y1 - y0 + 1);
      const perYear = p.div / numYears;
      for (let y = y0; y <= y1; y++) {
        acc[k][y] = (acc[k][y] || 0) + perYear;
      }
    }
  });
  return acc;
}
export function sy(cat: string): string {
  return cat === "USD" ? "$" : "€";
}
export function gc(v: number | null | undefined, thr: number[]): { bg: string; fg: string } {
  if (v == null) return { bg: "var(--s2)", fg: "var(--faint)" };
  const [t1, t2, t3, t4] = thr;
  if (v < t1) return { bg: "var(--bg-red)", fg: "var(--red)" };
  if (v < t2) return { bg: "var(--bg-warn)", fg: "var(--tier-warn)" };
  if (v < t3) return { bg: "var(--bg-ok)", fg: "var(--tier-ok)" };
  if (v < t4) return { bg: "var(--bg-green)", fg: "var(--green)" };
  return { bg: "var(--bg-green)", fg: "var(--green)" };
}
