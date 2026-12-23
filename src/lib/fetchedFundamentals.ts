// Fundamentals fetched from APIs (Finnhub, free plan) are kept apart from the thesis, in
// cfg.fetchedFundamentals (the data file's `cache` section), with the day each endpoint was
// last read. What the cards, the safety checks and the quality score see is the thesis
// (typed or captured by the user) laid over the fetched numbers: a value in the thesis always
// wins, field by field and year by year. Fetched numbers are replaced on each refresh.
import type { Config, FetchedFundamentals, Position, Thesis, Theses, ThesisFundamentals, ThesisSafety } from '../types';
import {
  fetchFinnhubEarnings,
  fetchFinnhubFundamentals,
  fetchFinnhubReported,
  finnhubSymbol,
  mergeFinnhubMetrics,
  mergeFinnhubReported,
} from './finnhubFundamentals';
import { isStock } from './assets';

export type { FetchedFundamentals };

/** Days between metric refreshes (TTM ratios move with each quarter). */
export const METRIC_TTL_DAYS = 30;
/** Days between tries while the latest annual report is still missing. */
export const REPORT_RETRY_DAYS = 7;

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const has = (v: unknown) => v !== undefined && v !== null && !(typeof v === "number" && !Number.isFinite(v));

/** `a` over `b`: a's values win; plain objects (histories, year maps) merge key by key. */
export function overlay<T>(a: T | undefined, b: T | undefined): T | undefined {
  if (!isObj(a)) return has(a) ? a : b;
  if (!isObj(b)) return a;
  const out: Record<string, unknown> = { ...b };
  for (const [k, v] of Object.entries(a)) {
    out[k] = isObj(v) && isObj(out[k]) ? overlay(v, out[k]) : has(v) ? v : out[k];
  }
  return out as T;
}

// Amount fields (in the fetched currency, USD); left out when the thesis keeps another currency.
const FUND_AMOUNTS = ["revenue", "netIncome", "revenueHistory", "netIncomeHistory", "ocf", "capex", "ocfHistory", "capexHistory", "totalDebt", "cash", "ebitda"];
const SAFETY_AMOUNTS = ["dividendsPaid", "longTermDebt", "equity", "epsHistory", "eps", "fcf", "fcfHistory", "marketCap", "dps"];
function dropAmounts<T extends object>(o: T | undefined, keys: string[]): T | undefined {
  if (!o) return o;
  const out = { ...o } as Record<string, unknown>;
  for (const k of keys) delete out[k];
  return out as T;
}

/** The thesis as the app reads it: the user's numbers over the fetched ones. */
export function effectiveThesis(th: Thesis | undefined, got: FetchedFundamentals | undefined): Thesis | undefined {
  if (!got || (!got.fundamentals && !got.safety)) return th;
  const cur = th?.fundamentals?.currency || th?.safety?.currency;
  const gotCur = got.fundamentals?.currency || got.safety?.currency || "USD";
  const sameCur = !cur || cur === gotCur;
  const gf = sameCur ? got.fundamentals : dropAmounts(got.fundamentals, FUND_AMOUNTS);
  const gs = sameCur ? got.safety : dropAmounts(got.safety, SAFETY_AMOUNTS);
  const f = overlay(th?.fundamentals, gf);
  const s = overlay(th?.safety, gs);
  if (f) {
    const own = th?.fundamentals?.source;
    f.source = own ? (/finnhub/i.test(own) ? own : own + " + Finnhub") : "Finnhub";
    f.asOf = th?.fundamentals?.asOf && got.fundamentals?.asOf
      ? (th.fundamentals.asOf > got.fundamentals.asOf ? th.fundamentals.asOf : got.fundamentals.asOf)
      : th?.fundamentals?.asOf || got.fundamentals?.asOf;
    if (!sameCur) f.currency = cur;
  }
  return { ...(th || {}), ...(f ? { fundamentals: f } : {}), ...(s ? { safety: s } : {}) };
}

/** All theses with the fetched numbers under them (for the quality score). */
export function effectiveTheses(teses: Theses | null, map: Record<string, FetchedFundamentals> | undefined): Theses | null {
  if (!map || !Object.keys(map).length) return teses;
  const out: Theses = { ...(teses || {}) };
  for (const t of Object.keys(map)) {
    const e = effectiveThesis(out[t], map[t]);
    if (e) out[t] = e;
  }
  return out;
}

const daysSince = (iso: string | undefined, today: string) =>
  iso ? Math.floor((Date.parse(today) - Date.parse(iso)) / 86400000) : Infinity;

/** Latest fiscal year whose 10-K should be out by `today` (most file by the end of March). */
export function expectedReportYear(today: string): number {
  const y = Number(today.slice(0, 4));
  return Number(today.slice(5, 7)) >= 4 ? y - 1 : y - 2;
}

/** Whether a ticker's fetched fundamentals are due for a refresh, and why (for the status line). */
export function fetchDue(got: FetchedFundamentals | undefined, today: string): false | "new" | "metric" | "report" {
  if (!got || !got.checked?.metric) return "new";
  if (daysSince(got.checked.metric, today) >= METRIC_TTL_DAYS) return "metric";
  const years = Object.keys(got.fundamentals?.revenueHistory || {}).map(Number);
  const latest = years.length ? Math.max(...years) : null;
  if (latest != null && latest < expectedReportYear(today) && daysSince(got.checked.reported, today) >= REPORT_RETRY_DAYS)
    return "report";
  return false;
}

/** Positions whose fundamentals Finnhub can fetch: open stocks listed in the US. */
export function fetchableTickers(pos: Position[] | null | undefined, cfg: Config | null | undefined): { t: string; symbol: string }[] {
  const seen = new Set<string>();
  const out: { t: string; symbol: string }[] = [];
  for (const p of pos || []) {
    if (!p.t || !(p.n > 0) || !isStock(p) || seen.has(p.t)) continue;
    const symbol = finnhubSymbol(p, cfg);
    if (!symbol) continue;
    seen.add(p.t);
    out.push({ t: p.t, symbol });
  }
  return out;
}

/** Builds a fresh FetchedFundamentals from the three responses (null = that request failed:
 *  the previous numbers of that kind are kept under the new ones). */
export function buildFetched(
  metric: any,
  reported: any,
  earnings: any,
  prev: FetchedFundamentals | undefined,
  today: string,
): FetchedFundamentals {
  let th: Thesis = {};
  if (metric) th = mergeFinnhubMetrics(th, metric, today).thesis;
  if (reported || earnings) th = mergeFinnhubReported(th, reported, earnings, today).thesis;
  const fresh: FetchedFundamentals = {
    ...(th.fundamentals ? { fundamentals: th.fundamentals } : {}),
    ...(th.safety ? { safety: th.safety } : {}),
    checked: {
      ...(prev?.checked || {}),
      ...(metric ? { metric: today } : {}),
      ...(reported ? { reported: today } : {}),
      ...(earnings ? { earnings: today } : {}),
    },
  };
  if (fresh.fundamentals) {
    fresh.fundamentals.source = "Finnhub";
    fresh.fundamentals.asOf = today;
  }
  // Keep older numbers only for the parts that failed this time.
  if (prev && (!metric || !reported || !earnings)) {
    fresh.fundamentals = overlay(fresh.fundamentals, prev.fundamentals);
    fresh.safety = overlay(fresh.safety, prev.safety);
  }
  return fresh;
}

/** Reads the three Finnhub endpoints for one symbol, one after the other, `gapMs` apart.
 *  A rate-limit or key error is thrown (stop the run); other errors leave that part null. */
export async function fetchFinnhubAll(
  symbol: string,
  key: string,
  gapMs: number,
  onStep?: (i: number) => void,
): Promise<{ metric: any; reported: any; earnings: any; errors: string[] }> {
  const errors: string[] = [];
  const wait = () => new Promise((r) => setTimeout(r, gapMs));
  const get = async (fn: () => Promise<any>) => {
    try {
      return await fn();
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/limite|429|chave|inválida/i.test(msg)) throw e;
      errors.push(msg);
      return null;
    }
  };
  onStep?.(0);
  const metric = await get(() => fetchFinnhubFundamentals(symbol, key));
  await wait();
  onStep?.(1);
  const reported = await get(() => fetchFinnhubReported(symbol, key));
  await wait();
  onStep?.(2);
  const earnings = await get(() => fetchFinnhubEarnings(symbol, key));
  return { metric, reported, earnings, errors };
}

const same = (a: unknown, b: unknown) => typeof a === "number" && typeof b === "number" && Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a));

/** Removes from a thesis the numbers that are identical to the fetched ones (values an earlier
 *  version of the app copied into the thesis from Finnhub), so they refresh from now on.
 *  Only for theses whose source mentions Finnhub; anything that differs stays. */
export function stripFetchedCopies(th: Thesis | undefined, got: FetchedFundamentals): Thesis | undefined {
  if (!th || !/finnhub/i.test(String(th.fundamentals?.source || ""))) return th;
  let changed = false;
  const strip = (own: Record<string, unknown> | undefined, ref: Record<string, unknown> | undefined): Record<string, unknown> | undefined => {
    if (!own || !ref) return own;
    const out: Record<string, unknown> = { ...own };
    for (const [k, v] of Object.entries(own)) {
      if (k === "asOf" || k === "source" || k === "currency") continue;
      const r = ref[k];
      if (isObj(v) && isObj(r)) {
        const inner = strip(v, r);
        if (!inner || !Object.keys(inner).length) {
          delete out[k];
          changed = true;
        } else out[k] = inner;
      } else if (same(v, r)) {
        delete out[k];
        changed = true;
      }
    }
    return out;
  };
  const f = strip(th.fundamentals as Record<string, unknown> | undefined, got.fundamentals as Record<string, unknown> | undefined) as ThesisFundamentals | undefined;
  const s = strip(th.safety as Record<string, unknown> | undefined, got.safety as Record<string, unknown> | undefined) as ThesisSafety | undefined;
  if (!changed) return th;
  if (f) {
    // The Finnhub part of the source now lives with the fetched numbers.
    const src = String(f.source || "").replace(/\s*\+\s*Finnhub/i, "").replace(/^Finnhub$/i, "").trim();
    if (src) f.source = src;
    else delete f.source;
  }
  const meaningful = (o: object | undefined) => !!o && Object.keys(o).some((k) => !["asOf", "source", "currency"].includes(k));
  const next: Thesis = { ...th };
  if (meaningful(f)) next.fundamentals = f;
  else delete next.fundamentals;
  if (meaningful(s)) next.safety = s;
  else if (s && Object.keys(s).length) next.safety = s;
  else delete next.safety;
  return next;
}
