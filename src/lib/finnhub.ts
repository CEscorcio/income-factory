import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { addDays, isIsoDay, isoDay } from './dates';
import { RATE_LIMIT_MESSAGE, maskKey, readPriceKey } from './priceApi';
import { PRICE_PROVIDERS, defaultPriceSymbol, enc, parsePriceSymbol } from './prices';
import type { Config, Position } from '../types';
import { errMessage } from './utils';
import { isBond } from './assets';

export interface EarningsItem {
  date: string;
  hour: string;
  eps: number | null;
  q: number | null;
  y: number | null;
}
export interface FhCache {
  earnings: Record<string, { at: number; items: EarningsItem[] }>;
}
export interface FeedStatus {
  busy?: boolean;
  done?: number;
  total?: number;
  error?: string;
}

// ── Dashboard: upcoming events ──────────────────────────────────────────────
// Earnings dates come from Finnhub (free plan: US listings only). They are a cache, not
// portfolio data, so they live in localStorage (if_fh) and never in the data file:
// { earnings:{TICKER:{at,items}} }, `at` in ms.
export const FH_CACHE_KEY = "if_fh";
export const FH_EARNINGS_TTL = 24 * 3600e3;
export const FEED_HORIZON_DAYS = 45;
export function readFhCache(): FhCache {
  try {
    const c = JSON.parse(localStorage.getItem(FH_CACHE_KEY) || "{}");
    return { earnings: c.earnings || {} };
  } catch (e) {
    return { earnings: {} };
  }
}
export function writeFhCache(c: FhCache): void {
  try {
    localStorage.setItem(FH_CACHE_KEY, JSON.stringify(c));
  } catch (e) {
    /* cache only */
  }
}
// Active positions listed in the US, with the symbol Finnhub knows them by.
export function finnhubTickers(
  pos: Position[] | null | undefined,
  cfg: Config | null | undefined,
): { t: string; symbol: string }[] {
  const seen = new Set<string>();
  return (pos || [])
    .filter((p) => p.t && p.n > 0 && !isBond(p))
    .map((p) => {
      const s = parsePriceSymbol((cfg?.priceSymbols || {})[p.t] || defaultPriceSymbol(p));
      return s.code === "US" ? { t: p.t, symbol: s.base } : null;
    })
    .filter((x): x is { t: string; symbol: string } => !!x && !seen.has(x.t) && !!seen.add(x.t));
}
export async function finnhubGet(path: string, key: string): Promise<any> {
  const res = await fetch("https://finnhub.io/api/v1/" + path + "&token=" + enc(key));
  if (res.status === 429) throw new Error(RATE_LIMIT_MESSAGE);
  if (res.status === 401 || res.status === 403) throw new Error("Chave do Finnhub inválida ou sem acesso.");
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  if (json && json.error) throw new Error(maskKey(String(json.error).slice(0, 100), key));
  return json;
}
export function parseEarnings(json: any): EarningsItem[] {
  return ((json?.earningsCalendar || []) as any[])
    .filter((e) => e && isIsoDay(e.date))
    .map((e): EarningsItem => ({
      date: e.date,
      hour: ["bmo", "amc", "dmh"].includes(e.hour) ? e.hour : "",
      eps: Number.isFinite(e.epsEstimate) ? e.epsEstimate : null,
      q: Number.isInteger(e.quarter) ? e.quarter : null,
      y: Number.isInteger(e.year) ? e.year : null,
    }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
// Loads earnings dates for the US positions whose cache is stale, one request
// at a time at Finnhub's pace. Leaving the page stops it; what was loaded is kept.
export function useFinnhubFeed(pos: Position[] | null | undefined, cfg: Config | null | undefined) {
  const [cache, setCache] = useState(readFhCache);
  const [status, setStatus] = useState<FeedStatus | null>(null);
  const list = finnhubTickers(pos, cfg);
  const sig = list.map((x) => x.t + ":" + x.symbol).join(",");
  const tickers = useMemo(() => list, [sig]);
  const run = useRef(0);
  const hasKey = !!readPriceKey("finnhub");
  const refresh = useCallback(
    async (force: boolean) => {
      const key = readPriceKey("finnhub");
      if (!key) return;
      const id = ++run.current;
      const c = readFhCache(),
        now = Date.now();
      const jobs: { t: string; symbol: string }[] = [];
      tickers.forEach((x) => {
        if (force || !(now - (c.earnings[x.t]?.at || 0) < FH_EARNINGS_TTL)) jobs.push(x);
      });
      if (!jobs.length) {
        setStatus(null);
        return;
      }
      const today = new Date();
      for (let i = 0; i < jobs.length; i++) {
        if (run.current !== id) return;
        setStatus({ busy: true, done: i, total: jobs.length });
        const j = jobs[i];
        try {
          const json = await finnhubGet(
            `calendar/earnings?from=${isoDay(today)}&to=${isoDay(addDays(today, FEED_HORIZON_DAYS + 30))}&symbol=${enc(j.symbol)}`,
            key,
          );
          c.earnings[j.t] = { at: Date.now(), items: parseEarnings(json) };
          writeFhCache(c);
          if (run.current === id) setCache({ earnings: { ...c.earnings } });
        } catch (e) {
          if (run.current === id)
            setStatus({ error: maskKey(errMessage(e) || "Erro ao contactar o Finnhub.", key) });
          return;
        }
        if (i < jobs.length - 1) await new Promise((r) => setTimeout(r, PRICE_PROVIDERS.finnhub.delayMs));
      }
      if (run.current === id) setStatus(null);
    },
    [tickers],
  );
  useEffect(() => {
    refresh(false);
    return () => {
      run.current++;
    };
  }, [refresh]);
  return { cache, status, hasKey, tickers, refresh };
}
