import { errMessage } from './utils';
import type { Quote } from './prices';
import { isoDay } from './dates';
import { PRICE_PROVIDERS, parsePriceSymbol } from './prices';

// The API key is kept only in this browser: never in the data file, the config or the code.
export const PRICE_KEY_PREFIX = "if_pricekey_";
export function readPriceKey(provider: string): string {
  try {
    return localStorage.getItem(PRICE_KEY_PREFIX + provider) || "";
  } catch (e) {
    return "";
  }
}
export function writePriceKey(provider: string, key: string): void {
  try {
    if (key) localStorage.setItem(PRICE_KEY_PREFIX + provider, key);
    else localStorage.removeItem(PRICE_KEY_PREFIX + provider);
  } catch (e) {
    console.error("save price key failed", e);
  }
}
export const RATE_LIMIT_MESSAGE = "Limite de pedidos atingido.";
// Alpha Vantage requests made in this browser today (free plan: 25 a day for quotes, dividend
// dates and benchmarks together). Kept in localStorage if_avday = {day, n}; a rate-limit answer
// marks the day as used up. Lets the price update spend only what is left on dividend dates.
export const AV_DAILY_LIMIT = 25;
export function avUsedToday(): number {
  try {
    const v = JSON.parse(localStorage.getItem("if_avday") || "null");
    return v && v.day === isoDay(new Date()) ? v.n : 0;
  } catch (e) {
    return 0;
  }
}
export function avCount(n?: number): void {
  try {
    localStorage.setItem(
      "if_avday",
      JSON.stringify({ day: isoDay(new Date()), n: n == null ? avUsedToday() + 1 : n }),
    );
  } catch (e) {
    /* storage full or blocked: the counter is only a hint */
  }
}
export function avCheck(json: Record<string, unknown>, key: string): void {
  const info = json.Note || json.Information || json["Error Message"];
  if (!info) return;
  const limited = /rate limit|requests per/i.test(String(info));
  if (limited) avCount(AV_DAILY_LIMIT);
  throw new Error(maskKey(limited ? RATE_LIMIT_MESSAGE : String(info).slice(0, 100), key));
}
// Providers sometimes echo the API key in their messages; never show it.
export function maskKey(message: unknown, key: string): string {
  return key && key.length > 3 ? String(message).split(key).join("•••") : String(message);
}
export async function fetchQuote(providerId: string, symbol: string, key: string): Promise<Quote> {
  try {
    return await fetchQuoteRaw(providerId, symbol, key);
  } catch (error) {
    throw new Error(maskKey(errMessage(error), key));
  }
}
export async function fetchQuoteRaw(providerId: string, symbol: string, key: string): Promise<Quote> {
  const provider = PRICE_PROVIDERS[providerId];
  const s = parsePriceSymbol(symbol);
  let res: Response;
  if (providerId === "alphavantage") avCount();
  try {
    res = await fetch(provider.url(s, key));
  } catch (e) {
    throw new Error("Pedido bloqueado pelo browser ou sem rede.");
  }
  let json: Record<string, unknown> | null = null;
  try {
    json = await res.json();
  } catch (e) {
    if (res.ok) throw new Error("Resposta inválida do fornecedor.");
  }
  if (!res.ok) {
    const detail = json && ((json.message || json.error || json.Information || json.Note) as string | undefined);
    // Providers answer tickers outside the free plan with 403/404 plus an explanation.
    if (detail && /plan|upgrad|subscri|premium|access/i.test(detail))
      throw new Error("Só disponível em plano pago deste fornecedor.");
    if (res.status === 401 || res.status === 403)
      throw new Error("Sem acesso: chave inválida ou ticker fora do plano.");
    if (res.status === 404)
      throw new Error(detail ? "Não encontrado: " + String(detail).slice(0, 80) : "Símbolo não encontrado.");
    if (res.status === 429) throw new Error(RATE_LIMIT_MESSAGE);
    throw new Error("Erro HTTP " + res.status + (detail ? ": " + String(detail).slice(0, 80) : "."));
  }
  const quote = provider.parse(json || {});
  if (!Number.isFinite(quote.price) || quote.price <= 0) throw new Error("Preço inválido.");
  return { ...quote, currency: quote.currency || s.exchange.currency };
}
