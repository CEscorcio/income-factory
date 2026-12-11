import type { Config, Position, Wealth } from '../types';
import { AV_DAILY_LIMIT, RATE_LIMIT_MESSAGE, avCount } from './priceApi';

export interface PriceExchange {
  name: string;
  currency: string;
  mic: string | null;
  av: string;
}
export interface ParsedSymbol {
  base: string;
  code: string;
  exchange: PriceExchange;
}
// Where a price came from and its date (a position or a reference price).
export interface PriceStamp {
  cvSource?: string | null;
  cvAsOf?: string | null;
}
export interface Quote {
  price: number;
  date: string;
  currency: string | null;
}
export interface PriceProvider {
  name: string;
  site: string;
  delayMs: number;
  dailyLimit: number | null;
  note: string;
  exchanges?: string[];
  url: (s: ParsedSymbol, key: string) => string;
  parse: (json: any) => Quote;
}

// Exchanges, keyed by the Yahoo-style suffix used in tickers (NN.AS, COR.LS, ...).
// mic = ISO market code (Twelve Data), av = Alpha Vantage suffix.
// (EODHD was tried and left out: it does not allow requests from a browser.)
export const PRICE_EXCHANGES: Record<string, PriceExchange> = {
  US: { name: "EUA", currency: "USD", mic: null, av: "" },
  L: { name: "Londres", currency: "GBp", mic: "XLON", av: ".LON" },
  AS: { name: "Amesterdão", currency: "EUR", mic: "XAMS", av: ".AMS" },
  LS: { name: "Lisboa", currency: "EUR", mic: "XLIS", av: ".LIS" },
  MI: { name: "Milão", currency: "EUR", mic: "XMIL", av: ".MIL" },
  DE: { name: "Xetra", currency: "EUR", mic: "XETR", av: ".DEX" },
  F: { name: "Frankfurt", currency: "EUR", mic: "XFRA", av: ".FRK" },
  BE: { name: "Berlim", currency: "EUR", mic: "XBER", av: ".BER" },
  PA: { name: "Paris", currency: "EUR", mic: "XPAR", av: ".PAR" },
  MC: { name: "Madrid", currency: "EUR", mic: "XMAD", av: ".MAD" },
  CO: { name: "Copenhaga", currency: "DKK", mic: "XCSE", av: ".CPH" },
};
// Symbol used to ask for a price. Tickers without suffix are US listings, except
// non-USD British positions (e.g. LGEN), which trade in London.
export function defaultPriceSymbol(position: Pick<Position, 't' | 'cat' | 'country'>): string {
  const m = /\.([A-Z]{1,2})$/.exec(position.t);
  if (m && PRICE_EXCHANGES[m[1]]) return position.t;
  if (position.cat !== "USD" && position.country === "🇬🇧") return position.t + ".L";
  return position.t;
}
export function parsePriceSymbol(symbol: string): ParsedSymbol {
  const m = /^(.+)\.([A-Z]{1,2})$/.exec(symbol.trim());
  if (m && PRICE_EXCHANGES[m[2]]) return { base: m[1], code: m[2], exchange: PRICE_EXCHANGES[m[2]] };
  return { base: symbol.trim(), code: "US", exchange: PRICE_EXCHANGES.US };
}
export function positionCurrency(position: Pick<Position, 'cat'>): 'USD' | 'EUR' {
  return position.cat === "USD" ? "USD" : "EUR";
}
// Converts a price between currencies with EUR-based rates. Pence (GBp/GBX) become pounds first.
export function convertPrice(
  price: number,
  from: string | null | undefined,
  to: string,
  rates: Record<string, number> | null | undefined,
): number {
  let amount = price,
    currency = String(from || "").trim();
  if (/^(GBp|GBX|GBx)$/.test(currency)) {
    amount = amount / 100;
    currency = "GBP";
  }
  currency = currency.toUpperCase();
  if (currency === to) return amount;
  const rate = (code: string): number => {
    if (code === "EUR") return 1;
    if (!rates || !Number.isFinite(rates[code])) throw new Error(`Sem taxa de câmbio para ${code}.`);
    return rates[code];
  };
  return (amount / rate(currency)) * rate(to);
}
export const enc = encodeURIComponent;
export const PRICE_PROVIDERS: Record<string, PriceProvider> = {
  twelvedata: {
    name: "Twelve Data",
    site: "twelvedata.com",
    delayMs: 8000,
    dailyLimit: 800,
    note: "Grátis: 8 pedidos/minuto, 800/dia, só bolsas dos EUA. Devolve a moeda de cada cotação.",
    // Free plan is US-only: other exchanges are skipped without a request.
    exchanges: ["US"],
    url: (s: ParsedSymbol, key: string) =>
      `https://api.twelvedata.com/quote?symbol=${enc(s.base)}${s.exchange.mic ? "&mic_code=" + s.exchange.mic : ""}&apikey=${enc(key)}`,
    parse: (json: any): Quote => {
      if (json.status === "error" || json.code) {
        const m = json.message || "erro do fornecedor";
        throw new Error(/plan|upgrad/i.test(m) ? "Só disponível em plano pago deste fornecedor." : m);
      }
      return {
        price: parseFloat(json.close),
        date: String(json.datetime || "").slice(0, 10),
        currency: json.currency || null,
      };
    },
  },
  alphavantage: {
    name: "Alpha Vantage",
    site: "alphavantage.co",
    delayMs: 12500,
    dailyLimit: 25,
    note: "Grátis: 5 pedidos/minuto, 25/dia (~12 s por ticker). Usado só para bolsas europeias: Londres (.L), Xetra (.DE), Frankfurt (.F), Amesterdão (.AS) e Lisboa (.LS); Paris, Milão e Madrid não.",
    // US listings deliberately left out: Twelve Data and Finnhub price them, and the
    // free plan's 25 requests/day are kept for European tickers.
    exchanges: ["L", "DE", "F", "AS", "LS"],
    url: (s: ParsedSymbol, key: string) =>
      `https://www.alphavantage.co/query?function=GLOBAL_QUOTE&symbol=${enc(s.base + s.exchange.av)}&apikey=${enc(key)}`,
    parse: (json: any): Quote => {
      const info = json.Note || json.Information;
      if (info) {
        if (/premium/i.test(info)) throw new Error("Só disponível em plano pago deste fornecedor.");
        if (/rate limit|requests per|per day|per minute/i.test(info)) {
          avCount(AV_DAILY_LIMIT);
          throw new Error(RATE_LIMIT_MESSAGE);
        }
        throw new Error(String(info).slice(0, 100));
      }
      if (json["Error Message"]) throw new Error("Símbolo não encontrado.");
      const q = json["Global Quote"];
      if (!q || !q["05. price"]) throw new Error("Símbolo não encontrado.");
      return { price: parseFloat(q["05. price"]), date: q["07. latest trading day"] || "", currency: null };
    },
  },
  finnhub: {
    name: "Finnhub",
    site: "finnhub.io",
    delayMs: 1100,
    dailyLimit: null,
    note: "Grátis: 60 pedidos/minuto, mas só bolsas dos EUA no plano grátis.",
    url: (s: ParsedSymbol, key: string) =>
      `https://finnhub.io/api/v1/quote?symbol=${enc(s.code === "US" ? s.base : s.base + "." + s.code)}&token=${enc(key)}`,
    parse: (json: any): Quote => {
      if (json.error) throw new Error(json.error);
      if (!Number.isFinite(json.c) || json.c <= 0) throw new Error("Símbolo não encontrado ou sem acesso.");
      return {
        price: json.c,
        date: Number.isFinite(json.t) && json.t > 0 ? new Date(json.t * 1000).toISOString().slice(0, 10) : "",
        currency: null,
      };
    },
  },
};
export function providerCovers(providerId: string, symbol: string): boolean {
  const list = PRICE_PROVIDERS[providerId].exchanges;
  return !list || list.includes(parsePriceSymbol(symbol).code);
}
// A price counts as live when it came from an online provider and is at most
// LIVE_PRICE_MAX_DAYS old (covers weekends and holidays). Anything else is flagged.
export const LIVE_PRICE_MAX_DAYS = 4;
export function priceFreshness(position: PriceStamp): { live: boolean; title: string } {
  const online = Object.values(PRICE_PROVIDERS).some((p) => p.name === position.cvSource);
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(position.cvAsOf || "") ? position.cvAsOf : null;
  const age = asOf ? Math.floor((Date.now() - new Date(asOf + "T00:00:00Z").getTime()) / 86400000) : null;
  if (online && age !== null && age <= LIVE_PRICE_MAX_DAYS)
    return { live: true, title: `Cotação online (${position.cvSource}) de ${asOf}` };
  const source = online
    ? position.cvSource
    : position.cvSource === "manual"
      ? "introduzido à mão"
      : position.cvSource === "csv"
        ? "CSV do broker"
        : "origem desconhecida";
  const when = asOf ? `de ${asOf}${age !== null ? ` (${age} dia${age === 1 ? "" : "s"})` : ""}` : "sem data";
  return { live: false, title: `Preço não live: ${source}, ${when}.` };
}
// Current price for tickers held outside the portfolio (wealth.<owner>Investimentos
// sections): an active position's price if there is one, otherwise
// cfg.refPrices[ticker] (kept up to date by Config → Cotações online).
export function referencePrice(
  ticker: string,
  pos: Position[] | null | undefined,
  cfg: Config | null | undefined,
): { cv: number; cvAsOf: string | null; cvSource: string | null } | null {
  const p = (pos || []).find((x) => x.t === ticker && x.cv > 0);
  if (p) return { cv: p.cv, cvAsOf: p.cvAsOf || null, cvSource: p.cvSource || null };
  const r = cfg?.refPrices?.[ticker];
  return r && r.cv > 0 ? { cv: r.cv, cvAsOf: r.asOf || null, cvSource: r.source || null } : null;
}
// Tickers held in wealth sections (…Investimentos) that are not active positions.
export function referenceTickers(
  wealth: Wealth | null | undefined,
  pos: Position[] | null | undefined,
  cfg: Config | null | undefined,
): string[] {
  const held = new Set((pos || []).filter((p) => p.n == null || p.n > 0).map((p) => p.t));
  const out = new Set<string>(Object.keys(cfg?.refPrices || {}));
  Object.entries(wealth || {}).forEach(([key, value]) => {
    const section = value as { investimentos?: unknown } | null;
    if (/Investimentos$/.test(key) && section && Array.isArray(section.investimentos))
      (section.investimentos as { ticker?: string }[]).forEach((r) => {
        if (r && r.ticker) out.add(r.ticker);
      });
  });
  return [...out].filter((t) => !held.has(t));
}
