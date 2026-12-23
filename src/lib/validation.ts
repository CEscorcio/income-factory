import { normalizeThesis } from './thesisData';
import type { Config, IncomeMap, Position, QualityItem, Thesis, Theses, ValuationSnapshot, Wealth } from '../types';
import { DCFG } from './constants';
import { isInvestmentKey } from './wealth';

export function requireJsonRecord(value: any, label: string): Record<string, any> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`${label} deve ser um objecto JSON.`);
  return value;
}
export function validateImportedPositions(value: any, label: string): Position[] {
  if (!Array.isArray(value)) throw new Error(`${label} deve ser uma lista.`);
  value.forEach((position: any, index: number) => {
    requireJsonRecord(position, `${label}[${index}]`);
    if (typeof position.t !== "string" || !position.t.trim())
      throw new Error(`${label}[${index}] não tem ticker.`);
    ["n", "cv", "av", "sv", "div"].forEach((key) => {
      if (position[key] !== undefined && (!Number.isFinite(position[key]) || position[key] < 0)) {
        throw new Error(`${label}[${index}].${key} deve ser um número finito não negativo.`);
      }
    });
    if (position.kind !== undefined && position.kind !== "bond")
      throw new Error(`${label}[${index}].kind só pode ser "bond".`);
    if (position.kind === "bond" && position.cat !== "USD" && position.cat !== "EUR")
      throw new Error(`${position.t}: um bond tem de ter cat "USD" ou "EUR" (a moeda).`);
    if (
      position.maturity !== undefined &&
      (typeof position.maturity !== "string" ||
        !/^\d{4}-\d{2}-\d{2}$/.test(position.maturity) ||
        Number.isNaN(Date.parse(position.maturity)))
    )
      throw new Error(`${position.t}: data de vencimento inválida.`);
    if (position.ytm !== undefined && !Number.isFinite(position.ytm))
      throw new Error(`${position.t}: a yield (ytm) deve ser um número.`);
    if (position.coupon !== undefined && (!Number.isFinite(position.coupon) || position.coupon < 0))
      throw new Error(`${position.t}: o cupão deve ser um número ≥ 0.`);
    if (position.couponFreq !== undefined && ![1, 2, 4, 12].includes(position.couponFreq))
      throw new Error(`${position.t}: couponFreq deve ser 1, 2, 4 ou 12.`);
    if (
      position.couponDate !== undefined &&
      (typeof position.couponDate !== "string" || !/^(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(position.couponDate))
    )
      throw new Error(`${position.t}: couponDate deve ser MM-DD.`);
    if (position.interestByYear !== undefined) {
      if (!position.interestByYear || typeof position.interestByYear !== "object" || Array.isArray(position.interestByYear))
        throw new Error(`${position.t}: interestByYear deve ser um objecto ano → valor.`);
      Object.values(position.interestByYear).forEach((v) => {
        if (!Number.isFinite(v)) throw new Error(`${position.t}: interestByYear tem um valor que não é número.`);
      });
    }
    if (position.transactions !== undefined) {
      if (!Array.isArray(position.transactions)) throw new Error(`Transacções inválidas em ${position.t}.`);
      const historyError = validateTransactionHistory(position.transactions);
      if (historyError) throw new Error(`${position.t}: ${historyError}`);
    }
  });
  return value;
}
export function validateTransactionHistory(transactions: any): string | null {
  if (!Array.isArray(transactions)) return "A lista de transacções é inválida.";
  const ordered = (transactions || [])
    .map((transaction: any, index: number) => ({ transaction, index }))
    .sort(
      (a: { transaction: any; index: number }, b: { transaction: any; index: number }) =>
        String(a.transaction?.date ?? "").localeCompare(String(b.transaction?.date ?? "")) ||
        a.index - b.index,
    );
  let availableShares = 0;
  for (const { transaction: tx, index } of ordered) {
    if (
      !tx ||
      typeof tx !== "object" ||
      Array.isArray(tx) ||
      !["buy", "sell"].includes(tx.type) ||
      typeof tx.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(tx.date) ||
      Number.isNaN(Date.parse(tx.date)) ||
      new Date(tx.date + "T00:00:00Z").toISOString().slice(0, 10) !== tx.date ||
      !Number.isFinite(tx.n) ||
      tx.n <= 0 ||
      !Number.isFinite(tx.price) ||
      tx.price < 0 ||
      (tx.fee !== undefined && (!Number.isFinite(tx.fee) || tx.fee < 0)) ||
      (tx.broker !== undefined && typeof tx.broker !== "string")
    ) {
      return `A transacção ${index + 1} tem data ou valores inválidos.`;
    }
    if (tx.type === "buy") availableShares += tx.n;
    else {
      if (tx.n > availableShares + 0.000001) return `A venda de ${tx.date} excede as acções disponíveis.`;
      availableShares -= tx.n;
    }
  }
  return null;
}
export function validateImportedQuality(value: any): QualityItem[] {
  if (!Array.isArray(value)) throw new Error("quality deve ser uma lista.");
  const metrics = ["py", "dy", "buyback", "g3", "g5", "g10", "eps", "debt", "roic", "fcf", "revgr", "opmar"];
  value.forEach((item: any, index: number) => {
    requireJsonRecord(item, `quality[${index}]`);
    if (typeof item.t !== "string" || !item.t.trim()) throw new Error(`quality[${index}] não tem ticker.`);
    metrics.forEach((key) => {
      if (item[key] !== undefined && item[key] !== null && !Number.isFinite(item[key])) {
        throw new Error(`quality[${index}].${key} deve ser numérico.`);
      }
    });
  });
  return value;
}
export function validateImportedIncome(value: any): IncomeMap {
  requireJsonRecord(value, "income");
  Object.entries(value).forEach(([ticker, years]) => {
    if (!ticker.trim()) throw new Error("income contém um ticker vazio.");
    requireJsonRecord(years, `income.${ticker}`);
    Object.entries(years as Record<string, unknown>).forEach(([year, amount]) => {
      if (!/^\d{4}$/.test(year) || !Number.isFinite(amount)) {
        throw new Error(`income.${ticker}.${year} deve conter um ano e um valor numérico.`);
      }
    });
  });
  return value;
}
export function validateImportedConfig(value: any): Partial<Config> {
  requireJsonRecord(value, "config");
  Object.entries(DCFG).forEach(([key, defaultValue]) => {
    if (!Object.prototype.hasOwnProperty.call(value, key)) return;
    const imported = value[key];
    if (typeof defaultValue === "number" && !Number.isFinite(imported))
      throw new Error(`${key} deve ser numérico.`);
    if (typeof defaultValue === "string" && typeof imported !== "string")
      throw new Error(`${key} deve ser texto.`);
    if (Array.isArray(defaultValue) && !Array.isArray(imported))
      throw new Error(`${key} deve ser uma lista.`);
    if (
      defaultValue &&
      typeof defaultValue === "object" &&
      !Array.isArray(defaultValue) &&
      (!imported || typeof imported !== "object" || Array.isArray(imported))
    ) {
      throw new Error(`${key} deve ser um objecto.`);
    }
  });
  if (!Object.keys(DCFG).some((key) => Object.prototype.hasOwnProperty.call(value, key)))
    throw new Error("Não foram encontrados campos de configuração.");
  if (value.portfolioOwner !== undefined && typeof value.portfolioOwner !== "string")
    throw new Error("portfolioOwner deve ser texto.");
  ["snowGoal", "snowMonthly"].forEach((key) => {
    if (value[key] !== undefined && (!Number.isFinite(value[key]) || value[key] < 0))
      throw new Error(`${key} deve ser um número ≥ 0.`);
  });
  // Fetched fundamentals are a cache: malformed entries are dropped, never a reason to refuse the file.
  if (value.fetchedFundamentals !== undefined) {
    const ok = (v: any) => v && typeof v === "object" && !Array.isArray(v);
    const src = ok(value.fetchedFundamentals) ? value.fetchedFundamentals : {};
    const clean: Record<string, unknown> = {};
    for (const [t, e] of Object.entries(src) as [string, any][]) {
      if (!ok(e) || !ok(e.checked)) continue;
      if (e.fundamentals !== undefined && !ok(e.fundamentals)) continue;
      if (e.safety !== undefined && !ok(e.safety)) continue;
      clean[t] = e;
    }
    if (Object.keys(clean).length) value.fetchedFundamentals = clean;
    else delete value.fetchedFundamentals;
  }
  return value;
}
export function validateImportedWealth(value: any): Wealth {
  requireJsonRecord(value, "wealth");
  if (
    !["ppr", "aforro", "depositos", "juros"].some((key) =>
      Object.prototype.hasOwnProperty.call(value, key),
    ) &&
    !Object.keys(value).some(isInvestmentKey)
  )
    throw new Error("Não foram encontrados dados de património.");
  ["ppr", "aforro", "depositos", "juros"].forEach((key) => {
    if (value[key] !== undefined && !Array.isArray(value[key])) throw new Error(`${key} deve ser uma lista.`);
  });
  return value;
}
export function validateImportedTheses(value: any): Theses {
  requireJsonRecord(value, "teses");
  // exportTesesJSON writes `version` and `exportedAt` next to the tickers; they are not theses.
  const out: Theses = {};
  Object.entries(value).forEach(([ticker, thesis]) => {
    if (ticker === "version" || ticker === "exportedAt") return;
    requireJsonRecord(thesis, `tese de ${ticker}`);
    out[ticker] = normalizeThesis(thesis as Thesis);
  });
  return out;
}
export function validateValuationHistory(value: any): ValuationSnapshot[] {
  if (!Array.isArray(value)) throw new Error("O histórico de avaliações deve ser uma lista.");
  value.forEach((item: any, index: number) => {
    requireJsonRecord(item, `avaliação ${index + 1}`);
    if (
      typeof item.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(item.date) ||
      !Number.isFinite(item.totalValueEUR) ||
      !Number.isFinite(item.fxEurUsd) ||
      item.fxEurUsd <= 0
    ) {
      throw new Error(`A avaliação ${index + 1} tem dados inválidos.`);
    }
  });
  return value;
}
