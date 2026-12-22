// One place for each thesis number. Dividend yield and payout per year live only in
// fundamentals.history (dividendYield, payout); dividends.history keeps the dividend per share
// (and the yield/payout of a partial year, which is not a full-year figure).
import type { Theses, Thesis, ThesisDividendYear } from '../types';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** Moves yield/payout from dividends.history into fundamentals.history. A year already in
 *  fundamentals.history keeps its value there (newer data). Returns the same object when nothing moves. */
export function normalizeThesis(th: Thesis): Thesis {
  const rows = th?.dividends?.history;
  if (!Array.isArray(rows) || !rows.some((r) => r && !r.partial && ('yield' in r || 'payout' in r))) return th;
  const hist: Record<string, Record<string, number>> = { ...(th.fundamentals?.history || {}) };
  const put = (key: string, year: number, v: unknown) => {
    if (!isNum(v)) return;
    const m = { ...(hist[key] || {}) };
    if (m[String(year)] == null) m[String(year)] = v;
    hist[key] = m;
  };
  const clean = rows.map((r) => {
    // A partial year's yield/payout is not a full-year figure: it stays on its row.
    if (!r || typeof r !== 'object' || r.partial) return r;
    const { yield: y, payout: p, ...rest } = r;
    put('dividendYield', r.year, y);
    put('payout', r.year, p);
    return rest;
  });
  return {
    ...th,
    dividends: { ...th.dividends, history: clean },
    fundamentals: { ...(th.fundamentals || {}), history: hist },
  };
}
export function normalizeTheses(t: Theses | null | undefined): Theses | null {
  if (!t) return t ?? null;
  let changed = false;
  const out: Theses = {};
  for (const [k, v] of Object.entries(t)) {
    out[k] = normalizeThesis(v);
    if (out[k] !== v) changed = true;
  }
  return changed ? out : t;
}

/** Dividend table rows for display: DPS from dividends.history, yield and payout from
 *  fundamentals.history, oldest first. Years with only yield/payout are included. */
export function dividendRows(th: Thesis | undefined | null): ThesisDividendYear[] {
  const H = th?.fundamentals?.history || {};
  const map = new Map<number, ThesisDividendYear>();
  for (const r of th?.dividends?.history || []) if (r && isNum(r.year)) map.set(r.year, { ...r });
  const add = (key: string, field: 'yield' | 'payout') => {
    for (const [y, v] of Object.entries(H[key] || {})) {
      const year = Number(y);
      if (!isNum(v) || !Number.isFinite(year)) continue;
      const r = map.get(year) || { year };
      if (r.partial) continue;
      r[field] = v;
      map.set(year, r);
    }
  };
  if (map.size) {
    // Only for theses that have a dividend table at all.
    add('dividendYield', 'yield');
    add('payout', 'payout');
  }
  return [...map.values()].sort((a, b) => a.year - b.year);
}

/** "84 / 100": sum of the scorecard lines ("10 / 12"…); null when a line cannot be read. */
export function scorecardTotalText(items: { score?: unknown }[] | null | undefined): string | null {
  if (!items || !items.length) return null;
  let v = 0;
  let max = 0;
  for (const it of items) {
    const m = /^\s*(-?[\d.,]+)\s*\/\s*([\d.,]+)/.exec(String(it?.score ?? ""));
    if (!m) return null;
    v += parseFloat(m[1].replace(",", "."));
    max += parseFloat(m[2].replace(",", "."));
  }
  const r = (x: number) => String(Math.round(x * 100) / 100);
  return `${r(v)} / ${r(max)}`;
}
