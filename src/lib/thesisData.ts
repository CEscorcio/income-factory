// One place for each thesis number. The yearly dividend yield and payout belong in
// fundamentals.history (dividendYield, payout); dividends.history keeps the dividend per share.
// Older theses also have yield/payout on their dividend rows: normalizeThesis moves a year over
// only when that can't change the Quality Score (see below); the rest stays on its row and
// dividendRows shows it when fundamentals.history has no value for that year.
import type { Theses, Thesis, ThesisDividendYear } from '../types';

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const FIELDS = [['yield', 'dividendYield'], ['payout', 'payout']] as const;

/** Moves a full year's yield/payout from dividends.history into fundamentals.history when that
 *  metric is already there and the year is not after its latest year. The Quality Score reads the
 *  latest year of fundamentals.history, so it never changes; a metric deliberately left out of
 *  fundamentals.history (e.g. an insurer's payout) is not brought in. A year fundamentals.history
 *  already has keeps its value (newer data) and the row's copy is dropped. Same object when nothing moves. */
export function normalizeThesis(th: Thesis): Thesis {
  const rows = th?.dividends?.history;
  if (!Array.isArray(rows)) return th;
  const hist: Record<string, Record<string, number>> = { ...(th.fundamentals?.history || {}) };
  const latest: Record<string, number> = {};
  for (const [, key] of FIELDS) {
    const ys = Object.keys(hist[key] || {}).filter((y) => isNum(hist[key][y])).map(Number);
    if (ys.length) latest[key] = Math.max(...ys);
  }
  let moved = false;
  const clean = rows.map((r) => {
    // A partial year's yield/payout is not a full-year figure: it stays on its row.
    if (!r || typeof r !== 'object' || r.partial) return r;
    let out: ThesisDividendYear = r;
    for (const [field, key] of FIELDS) {
      if (!(field in out) || latest[key] == null || r.year > latest[key]) continue;
      const v = out[field];
      const { [field]: _drop, ...rest } = out;
      out = rest;
      moved = true;
      if (isNum(v) && hist[key][String(r.year)] == null) hist[key] = { ...hist[key], [String(r.year)]: v };
    }
    return out;
  });
  if (!moved) return th;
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
