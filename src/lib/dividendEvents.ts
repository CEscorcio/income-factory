// @ts-nocheck
import { RATE_LIMIT_MESSAGE, avCheck, avCount } from './priceApi';
import { defaultPriceSymbol, enc, parsePriceSymbol } from './prices';

// ── Dividend events (Alpha Vantage DIVIDENDS) ───────────────────────────────
// cfg.dividendEvents = { TICKER: { fetchedAt, events:[{ex,pay,amount}] } }, amount per share
// in the listing currency. Only US listings are covered by the free plan.
export const DIV_EVENTS_SINCE = "2019-01-01";
export async function fetchDividendEvents(symbol, key) {
  avCount();
  const res = await fetch(
    `https://www.alphavantage.co/query?function=DIVIDENDS&symbol=${enc(symbol)}&apikey=${enc(key)}`,
  );
  if (!res.ok) throw new Error("HTTP " + res.status);
  const json = await res.json();
  avCheck(json, key);
  const iso = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(v || "") ? v : null);
  return (json.data || [])
    .map((e) => ({ ex: iso(e.ex_dividend_date), pay: iso(e.payment_date), amount: parseFloat(e.amount) }))
    .filter((e) => e.ex && e.ex >= DIV_EVENTS_SINCE && Number.isFinite(e.amount) && e.amount > 0)
    .sort((a, b) => a.ex.localeCompare(b.ex));
}
export const payDate = (e) => e.pay || e.ex;
// Payment months seen in the 12 months up to `date`, from the events (or divMonths).
export function paymentMonthsFor(p, events, date) {
  if (events && events.length) {
    const from = String(parseInt(date.slice(0, 4)) - 1) + date.slice(4);
    const ms = [
      ...new Set(
        events
          .filter((e) => payDate(e) > from && payDate(e) <= date)
          .map((e) => parseInt(payDate(e).slice(5, 7))),
      ),
    ];
    if (ms.length) return ms.sort((a, b) => a - b);
  }
  return [...new Set((p.divMonths || []).filter((m) => Number.isInteger(m) && m >= 1 && m <= 12))].sort(
    (a, b) => a - b,
  );
}
// Active US tickers whose dividend dates are missing or older than 30 days: missing first,
// then the oldest. Only US listings are covered by Alpha Vantage's free plan.
export function dividendEventsToFetch(pos, cfg) {
  const today = new Date();
  const fetched = (t) => cfg?.dividendEvents?.[t]?.fetchedAt || "";
  const stale = (t) => {
    const f = fetched(t);
    return !f || (today - new Date(f)) / 86400000 > 30;
  };
  const isUS = (p) =>
    p.cat === "USD" &&
    parsePriceSymbol((cfg?.priceSymbols || {})[p.t] || defaultPriceSymbol(p)).code === "US";
  return [
    ...new Set((pos || []).filter((p) => (p.n == null || p.n > 0) && isUS(p) && stale(p.t)).map((p) => p.t)),
  ].sort((x, y) => fetched(x).localeCompare(fetched(y)) || x.localeCompare(y));
}
// Fetches the dividend dates of `list` one at a time (Alpha Vantage pace) and saves each one
// into cfg.dividendEvents as it arrives, so leaving the page keeps what was already fetched.
export async function fetchDividendEventsBatch(list, key, setCfg, { onProgress, cancelled }) {
  let done = 0,
    errorMsg = null;
  for (let i = 0; i < list.length && !cancelled(); i++) {
    const t = list[i];
    if (i > 0) await new Promise((r) => setTimeout(r, 13000));
    if (cancelled()) break;
    onProgress(t, i, list.length);
    try {
      const entry = {
        fetchedAt: new Date().toISOString().slice(0, 10),
        events: await fetchDividendEvents(t, key),
      };
      setCfg((c) => ({ ...c, dividendEvents: { ...(c?.dividendEvents || {}), [t]: entry } }));
      done++;
    } catch (e) {
      errorMsg = e.message;
      if (e.message === RATE_LIMIT_MESSAGE) break;
    }
  }
  return { done, errorMsg, limited: errorMsg === RATE_LIMIT_MESSAGE };
}
