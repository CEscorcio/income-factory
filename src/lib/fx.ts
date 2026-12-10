// @ts-nocheck

// ── Live prices and exchange rates ──────────────────────────────────────────
// EUR reference rates published by the European Central Bank (via Frankfurter:
// free, no key, allows browser requests).
export const ECB_FX_URLS = [
  "https://api.frankfurter.dev/v1/latest?base=EUR",
  "https://api.frankfurter.app/latest?from=EUR",
];
export async function fetchEcbRates() {
  let lastError = null;
  for (const url of ECB_FX_URLS) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      if (
        !json ||
        !json.rates ||
        !Number.isFinite(json.rates.USD) ||
        !/^\d{4}-\d{2}-\d{2}$/.test(json.date || "")
      )
        throw new Error("resposta inesperada");
      return { date: json.date, rates: { ...json.rates, EUR: 1 } };
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error("Não foi possível obter as taxas do BCE (" + (lastError?.message || "sem rede") + ").");
}
// Daily EUR/USD history (cfg.fxHistory.rates: { "YYYY-MM-DD": USD per 1 EUR }).
// on(date): rate of that day or the last one before it (weekends, holidays);
// avg('YYYY' | 'YYYY-MM'): average of the period. Falls back to cfg.fxEurUsd.
export function makeFxLookup(cfg) {
  const rates = cfg?.fxHistory?.rates || {};
  const dates = Object.keys(rates)
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && rates[d] > 0)
    .sort();
  const fallback = cfg?.fxEurUsd || 1.08;
  const on = (date) => {
    if (!date || !dates.length) return fallback;
    let lo = 0,
      hi = dates.length - 1,
      ans = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1;
      if (dates[m] <= date) {
        ans = m;
        lo = m + 1;
      } else hi = m - 1;
    }
    return ans >= 0 ? rates[dates[ans]] : rates[dates[0]];
  };
  const cache = {};
  const avg = (period) => {
    if (cache[period] != null) return cache[period];
    const vs = dates.filter((d) => d.startsWith(period)).map((d) => rates[d]);
    return (cache[period] = vs.length
      ? vs.reduce((a, b) => a + b, 0) / vs.length
      : on(period.length === 4 ? period + "-12-31" : period + "-31"));
  };
  return {
    on,
    avg,
    fallback,
    count: dates.length,
    from: dates[0] || null,
    to: dates[dates.length - 1] || null,
  };
}
// All ECB EUR/USD reference rates from `start` (YYYY-MM-DD) to today, as { date: rate }.
export async function fetchEcbHistory(start) {
  const urls = [
    `https://api.frankfurter.dev/v1/${start}..?base=EUR&symbols=USD`,
    `https://api.frankfurter.app/${start}..?from=EUR&to=USD`,
  ];
  let lastError = null;
  for (const url of urls) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const json = await res.json();
      const out = {};
      Object.entries(json?.rates || {}).forEach(([d, r]) => {
        if (/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(r?.USD)) out[d] = r.USD;
      });
      if (!Object.keys(out).length) throw new Error("sem dados");
      return out;
    } catch (error) {
      lastError = error;
    }
  }
  throw new Error("Não foi possível obter o histórico do BCE (" + (lastError?.message || "sem rede") + ").");
}
// First date the app needs a rate for: earliest transaction, or 2019-01-01.
export function earliestDataDate(pos, sold) {
  const ds = [...(pos || []), ...(sold || [])]
    .flatMap((p) => (p.transactions || []).map((t) => t.date))
    .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d || ""))
    .sort();
  return ds[0] || "2019-01-01";
}
