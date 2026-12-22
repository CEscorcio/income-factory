import { validateImportedAnalysis } from './analysis';
import { autoQualityItem } from './autoQuality';
import { moveBondInterest } from './assets';
import { DCFG } from './constants';
import { fifoEngine } from './fifo';
import { cleanQuality, incomeByYear, normalizeIncomeKeys } from './portfolio';
import { PRICE_PROVIDERS } from './prices';
import { downloadBlob } from './utils';
import { requireJsonRecord, validateImportedConfig, validateImportedIncome, validateImportedPositions, validateImportedQuality, validateImportedTheses, validateImportedWealth, validateValuationHistory } from './validation';
import { scorecardTotalText } from './thesisData';
import { isInvestmentKey } from './wealth';
import type { AnalysisMap, Config, IncomeMap, Position, QualityItem, Theses, ValuationSnapshot, Wealth } from '../types';

export interface Dataset {
  positions: Position[];
  sold: Position[];
  quality: QualityItem[];
  config: Config;
  wealth: Wealth | null;
  theses: Theses | null;
  analysis: AnalysisMap | null;
  valuations: ValuationSnapshot[];
  priceKeys?: Record<string, string>;
}
// Sections read from a file; old single-section files hold only some of them.
export interface PartialDataset {
  positions?: Position[];
  sold?: Position[];
  quality?: QualityItem[];
  config?: Partial<Config>;
  wealth?: Wealth | null;
  theses?: Theses | null;
  analysis?: AnalysisMap | null;
  valuations?: ValuationSnapshot[];
  priceKeys?: Record<string, string>;
  legacyIncome?: IncomeMap | null;
}
export type DataFileRead =
  | { kind: 'full'; data: PartialDataset; fileName?: undefined }
  | { kind: 'partial'; data: PartialDataset; fileName: string };

// ── Data file: income-factory.json ──────────────────────────────────────────
// All app data travels in one versioned file. To add a new kind of data:
//   1. add a key to emptyDataset() and to buildDataFile(),
//   2. read it in readDataFileV2() (and in any older reader if it has a default),
//   3. store it in the app's applyDataset().
// If the shape of an existing section changes, bump DATA_SCHEMA_VERSION and add
// a step to DATA_MIGRATIONS that converts the previous version, so old files keep importing.
export const DATA_FILE_APP = "income-factory";
export const DATA_SCHEMA_VERSION = 4;
export const DATA_MIGRATIONS: Record<number, (file: any) => any> = {
  // 4: fetched data moves out of config into its own `cache` section. The other schema-4
  // changes (values the app can compute are left out) need no step: the reader fills them in
  // whenever they are missing, and theses are normalised on every import (normalizeThesis).
  3: (file) => {
    const config = file.config && typeof file.config === "object" ? { ...file.config } : file.config;
    const cache: Record<string, unknown> = {};
    if (config) for (const k of CACHE_KEYS) if (k in config) { cache[k] = config[k]; delete config[k]; }
    return { ...file, schemaVersion: 4, config, ...(Object.keys(cache).length ? { cache } : {}) };
  },
  // 3: a bond's interest moves from divByYear/div to interestByYear, so it no longer counts as dividends.
  2: (file) => ({
    ...file,
    schemaVersion: 3,
    portfolio:
      file.portfolio && Array.isArray(file.portfolio.positions)
        ? { ...file.portfolio, positions: file.portfolio.positions.map(moveBondInterest) }
        : file.portfolio,
  }),
};
// Config keys holding data fetched from price/FX APIs; the file keeps them in `cache`.
export const CACHE_KEYS = ["fxHistory", "dividendEvents", "benchmarkCache", "benchmarkCheckedAt", "refPrices", "quotesImportedAt", "quotesSource"] as const;

// ── Values the app can compute are not written to the file ─────────────────
// Each one is left out only when the computed value is exactly the stored one, and the
// reader computes it again, so a round trip is lossless.
const r8 = (x: number) => Math.round(x * 1e8) / 1e8;
const r2 = (x: number) => Math.round(x * 100) / 100;
function derivedPosition(p: Position, sold: boolean): Partial<Position> {
  const tx = p.transactions || [];
  const out: Partial<Position> = {};
  if (p.divByYear) out.div = r2(Object.values(p.divByYear).reduce((a, v) => a + (Number(v) || 0), 0));
  if (!tx.length) return out;
  const buys = tx.filter((t) => t.type === "buy");
  const sells = tx.filter((t) => t.type === "sell");
  if (sold) {
    out.n = r8(buys.reduce((a, t) => a + t.n, 0));
    if (buys.length) out.entry = buys[0].date;
    if (sells.length) {
      out.exit = sells[sells.length - 1].date;
      out.sv = sells[sells.length - 1].price;
    }
  } else out.n = r8(buys.reduce((a, t) => a + t.n, 0) - sells.reduce((a, t) => a + t.n, 0));
  return out;
}
export function compactPosition(p: Position): Position {
  const d = derivedPosition(p, p.status === "sold");
  const out: Record<string, unknown> = { ...p };
  for (const [k, v] of Object.entries(d)) if (out[k] === v) delete out[k];
  return out as unknown as Position;
}
export function expandPosition(p: Position): Position {
  const d = derivedPosition(p, p.status === "sold");
  const out: Record<string, unknown> = { ...p };
  for (const [k, v] of Object.entries(d)) if (out[k] == null) out[k] = v;
  return out as unknown as Position;
}
function compactConfig(cfg: Config, positions: Position[]): { config: Record<string, unknown>; cache: Record<string, unknown> } {
  const config: Record<string, unknown> = { ...cfg };
  delete config.portfolioOwner;
  const cache: Record<string, unknown> = {};
  for (const k of CACHE_KEYS) if (config[k] !== undefined) { cache[k] = config[k]; delete config[k]; }
  // A country stored on the position is not repeated in posCountry.
  const own = new Map(positions.filter((p) => p.country).map((p) => [p.t, p.country]));
  if (cfg.posCountry) config.posCountry = Object.fromEntries(Object.entries(cfg.posCountry || {}).filter(([t, c]) => own.get(t) !== c));
  return { config, cache };
}
function compactTheses(teses: Theses | null): Theses | null {
  if (!teses) return null;
  return Object.fromEntries(
    Object.entries(teses).map(([t, th]) => {
      if (th.scorecardTotal == null) return [t, th];
      const sum = scorecardTotalText(th.scorecard);
      const same = sum != null && String(th.scorecardTotal).replace(/\s+/g, "") === sum.replace(/\s+/g, "");
      if (!same) return [t, th];
      const { scorecardTotal: _s, ...rest } = th;
      return [t, rest];
    }),
  );
}
// Quality values that the app computes from the thesis are not stored by hand.
function compactQuality(q: QualityItem, teses: Theses | null): QualityItem {
  const clean = cleanQuality(q);
  const auto = autoQualityItem(clean, teses?.[q.t]).auto || [];
  const out: Record<string, unknown> = { ...clean };
  auto.forEach((k) => delete out[k]);
  return out as unknown as QualityItem;
}

export function emptyDataset(): Dataset {
  return {
    positions: [],
    sold: [],
    quality: [],
    config: { ...DCFG },
    wealth: null,
    theses: null,
    analysis: null,
    valuations: [],
  };
}
// Active and closed positions are kept apart in the app and joined in the file;
// closed ones carry status:'sold' in the file only. Every other field is kept as is.
export function joinPortfolio(pos: Position[] | null | undefined, sold: Position[] | null | undefined): Position[] {
  return [...(pos || []).map((p) => ({ ...p })), ...(sold || []).map((p): Position => ({ ...p, status: "sold" }))];
}
export function splitPortfolio(positions: Position[]): { positions: Position[]; sold: Position[] } {
  return {
    positions: positions.filter((p) => p.status !== "sold"),
    sold: positions.filter((p) => p.status === "sold").map(({ status: _status, ...p }) => p),
  };
}
export function buildDataFile({
  pos,
  sold,
  qual,
  cfg,
  wealth,
  teses,
  analysis,
  valuations,
  priceKeys,
}: {
  pos: Position[];
  sold: Position[];
  qual: QualityItem[];
  cfg: Config | null;
  wealth: Wealth | null;
  teses: Theses | null;
  analysis: AnalysisMap | null;
  valuations: ValuationSnapshot[] | null;
  priceKeys?: Record<string, string> | null;
}) {
  const keys = Object.fromEntries(Object.entries(priceKeys || {}).filter(([, v]) => v));
  const positions = joinPortfolio(pos, sold);
  const { config, cache } = compactConfig(cfg || DCFG, positions);
  return {
    app: DATA_FILE_APP,
    schemaVersion: DATA_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    portfolio: { positions: positions.map(compactPosition) },
    quality: (qual || []).map((q) => compactQuality(q, teses)),
    config,
    wealth: wealth || null,
    theses: compactTheses(teses),
    // Saved forecasts per ticker from the Análise page (optional section).
    analysis: analysis || null,
    history: { valuations: valuations || [] },
    // Data fetched from price/FX APIs (exchange rates, dividend events, benchmark, reference prices).
    cache,
    // Only when "Incluir as chaves no ficheiro" is ticked in Config → Cotações online.
    ...(Object.keys(keys).length ? { secrets: { priceKeys: keys } } : {}),
  };
}
export function readPriceKeysSection(secrets: unknown): Record<string, string> | undefined {
  if (secrets == null) return undefined;
  const keys = requireJsonRecord(secrets, "secrets").priceKeys;
  if (keys == null) return undefined;
  requireJsonRecord(keys, "secrets.priceKeys");
  const out: Record<string, string> = {};
  Object.entries(keys).forEach(([id, key]) => {
    if (!PRICE_PROVIDERS[id]) return;
    if (typeof key !== "string") throw new Error(`secrets.priceKeys.${id} deve ser texto.`);
    if (key.trim()) out[id] = key.trim();
  });
  return out;
}
export function readDataFileV2(file: any): PartialDataset {
  const portfolio = requireJsonRecord(file.portfolio || { positions: [] }, "portfolio");
  const all: Position[] = Array.isArray(portfolio.positions)
    ? portfolio.positions.map((p: Position) => (p && typeof p === "object" ? expandPosition(p) : p))
    : [];
  const { positions, sold } = splitPortfolio(validateImportedPositions(all, "portfolio.positions"));
  // Countries live on the positions; posCountry only holds the others.
  const rawCfg = file.config ? { ...file.config, ...(file.cache || {}) } : null;
  if (rawCfg) {
    const fromPos = Object.fromEntries(all.filter((p) => p && p.t && p.country).map((p) => [p.t, p.country]));
    if (rawCfg.posCountry && typeof rawCfg.posCountry === "object") rawCfg.posCountry = { ...fromPos, ...rawCfg.posCountry };
  }
  return {
    positions,
    sold,
    quality: validateImportedQuality(file.quality || []),
    config: rawCfg ? validateImportedConfig(rawCfg) : { ...DCFG },
    wealth: file.wealth == null ? null : validateImportedWealth(file.wealth),
    theses: file.theses == null ? null : validateImportedTheses(file.theses),
    analysis: file.analysis == null ? null : validateImportedAnalysis(file.analysis),
    valuations: validateValuationHistory(file.history?.valuations || []),
    priceKeys: readPriceKeysSection(file.secrets),
  };
}
// Old "Backup completo" (type income-factory-full-backup, version 1).
export function readFullBackupV1(backup: any): PartialDataset {
  if (backup.version !== 1) throw new Error("Versão de backup não suportada.");
  return {
    positions: validateImportedPositions(backup.positions, "positions"),
    sold: validateImportedPositions(backup.sold, "sold"),
    quality: validateImportedQuality(backup.quality),
    config: validateImportedConfig(backup.config),
    wealth: backup.wealth === null ? null : validateImportedWealth(backup.wealth),
    theses: backup.teses === null ? null : validateImportedTheses(backup.teses),
    valuations: validateValuationHistory(backup.valuationHistory),
  };
}
// Old portfolio.json: positions[] (closed ones with status:'sold' or n:0) and/or sold[].
export function readLegacyPortfolio(data: any): { positions: Position[] | undefined; sold: Position[] | undefined } {
  if (data.positions !== undefined) validateImportedPositions(data.positions, "positions");
  if (data.sold !== undefined) validateImportedPositions(data.sold, "sold");
  if (!data.positions) return { positions: undefined, sold: data.sold };
  const allPos: Position[] = data.positions.map(({ dv: _dv, ...r }: Position & { dv?: unknown }) => r);
  const hasNewFormat = allPos.some((p) => p.status === "sold" || p.transactions);
  if (!hasNewFormat) return { positions: allPos, sold: data.sold || [] };
  const active = allPos.filter((p) => p.status !== "sold" && (p.n == null || p.n > 0));
  const closed = allPos.filter((p) => p.status === "sold" || p.n === 0);
  const soldBuilt = closed.map((p) => {
    const fi = fifoEngine(p.transactions || []);
    const lastSell = fi.sells.length ? fi.sells[fi.sells.length - 1] : null;
    const entry = p.transactions?.find((t) => t.type === "buy")?.date || "";
    const exit = lastSell?.date || "";
    const totalBought = p.transactions?.filter((t) => t.type === "buy").reduce((s, t) => s + t.n, 0) || 0;
    return {
      t: p.t,
      cat: p.cat,
      ...(p.kind ? { kind: p.kind } : {}),
      ...(p.maturity ? { maturity: p.maturity } : {}),
      ...(p.ytm != null ? { ytm: p.ytm } : {}),
      ...(p.coupon != null ? { coupon: p.coupon } : {}),
      ...(p.couponFreq != null ? { couponFreq: p.couponFreq } : {}),
      ...(p.couponDate ? { couponDate: p.couponDate } : {}),
      ...(p.interestByYear ? { interestByYear: p.interestByYear } : {}),
      sec: p.sec || "",
      name: p.name || p.t,
      country: p.country || "",
      n: totalBought,
      sv: lastSell?.price || p.sv || 0,
      div: p.div || 0,
      divByYear: p.divByYear || {},
      entry,
      exit,
      note: p.note || "",
      transactions: p.transactions || [],
    };
  });
  const explicitSold = ((data.sold || []) as Position[]).filter((s) => !soldBuilt.find((x) => x.t === s.t));
  // Closed positions have no current price (cv).
  return { positions: active, sold: [...(soldBuilt as Position[]), ...explicitSold] };
}
export const WEALTH_KEYS = ["ppr", "aforro", "depositos", "juros"];
// An old teses.json is an object of theses; each one has at least one of these sections
// ('business' is no longer shown but still identifies older files).
export const THESIS_FIELDS = [
  "name",
  "meta",
  "thesis",
  "business",
  "moat",
  "dividends",
  "financials",
  "keyPhrase",
  "finalDecision",
  "swot",
];
export function looksLikeThesis(entry: object): boolean {
  return hasAnyKey(entry, THESIS_FIELDS);
}
export function hasAnyKey(obj: object, keys: string[]): boolean {
  return keys.some((key) => Object.prototype.hasOwnProperty.call(obj, key));
}
// Reads any file the app has ever exported. Returns {kind, data} where data holds
// only the sections that file contains. kind 'full' replaces everything on import.
export function readDataFile(json: unknown, fileName: string): DataFileRead {
  const file = requireJsonRecord(json, fileName);
  if (file.app === DATA_FILE_APP) {
    let version = file.schemaVersion,
      current = file;
    if (!Number.isInteger(version)) throw new Error(`${fileName}: schemaVersion em falta.`);
    if (version > DATA_SCHEMA_VERSION)
      throw new Error(
        `${fileName} foi criado por uma versão mais recente da app. Actualiza a app e tenta de novo.`,
      );
    while (version < DATA_SCHEMA_VERSION) {
      const step = DATA_MIGRATIONS[version];
      if (!step) throw new Error(`${fileName}: não sei converter a versão ${version}.`);
      current = step(current);
      version = current.schemaVersion;
    }
    return { kind: "full", data: readDataFileV2(current) };
  }
  if (file.type === "income-factory-full-backup") return { kind: "full", data: readFullBackupV1(file) };
  // Old single-section files (portfolio / metrics / config / wealth / teses .json).
  const data: PartialDataset = {};
  if (file.positions !== undefined || file.sold !== undefined) {
    const p = readLegacyPortfolio(file);
    if (p.positions !== undefined) data.positions = p.positions;
    if (p.sold !== undefined) data.sold = p.sold;
  } else if (file.quality !== undefined || file.income !== undefined) {
    if (file.quality !== undefined) data.quality = validateImportedQuality(file.quality);
    if (file.income !== undefined)
      data.legacyIncome = normalizeIncomeKeys(validateImportedIncome(file.income));
  } else if (hasAnyKey(file, Object.keys(DCFG))) {
    const { version: _v, exportedAt: _e, ...cfg } = file;
    data.config = validateImportedConfig(cfg);
  } else if (hasAnyKey(file, WEALTH_KEYS) || Object.keys(file || {}).some(isInvestmentKey)) {
    const { version: _v, exportedAt: _e, ...w } = file;
    data.wealth = validateImportedWealth(w);
  } else {
    const theses = validateImportedTheses(file);
    const entries = Object.values(theses);
    if (!entries.length || !entries.every(looksLikeThesis))
      throw new Error(`${fileName}: não reconheço este ficheiro.`);
    data.theses = theses;
  }
  return { kind: "partial", data, fileName };
}
// Combines several files picked together. One full file can be combined with
// old single-section files; those then override its sections.
export function combineDataFiles(results: DataFileRead[]): { full: boolean; data: PartialDataset } {
  const fulls = results.filter((r) => r.kind === "full");
  if (fulls.length > 1) throw new Error("Escolhe só um ficheiro income-factory.json de cada vez.");
  const data: PartialDataset = fulls.length ? { ...fulls[0].data } : {};
  const seen: Record<string, string> = {};
  results
    .filter((r) => r.kind === "partial")
    .forEach((r) => {
      Object.keys(r.data).forEach((key) => {
        if (seen[key])
          throw new Error(`${seen[key]} e ${r.fileName} têm os mesmos dados (${key}). Escolhe só um deles.`);
        seen[key] = r.fileName;
      });
      Object.assign(data, r.data);
    });
  return { full: fulls.length > 0, data };
}
// Older metrics.json files carried dividends per ticker; they now live on each position's divByYear.
export function mergeLegacyIncome(positions: Position[], legacyIncome: IncomeMap | null | undefined): Position[] {
  return positions.map((p) => {
    if (p.divByYear) return p;
    const byYear = incomeByYear(legacyIncome, p.t);
    if (!byYear) return p;
    const filtered = Object.fromEntries(Object.entries(byYear).filter(([, v]) => v));
    if (!Object.keys(filtered).length) return p;
    return { ...p, divByYear: filtered, div: Object.values(filtered).reduce((s, v) => s + v, 0) };
  });
}
export function normalizeConfig(config: Partial<Config> | null | undefined): Config {
  const merged: Config = { ...DCFG, ...config };
  (["whtByCountry", "posCountry", "etfTer"] as const).forEach((k) => {
    const v = merged[k];
    if (!v || Object.keys(v).length === 0) (merged as unknown as Record<string, unknown>)[k] = DCFG[k];
  });
  return merged;
}
// In the installed app on iPhone/iPad a plain download is unreliable, so the
// file goes to the share sheet ("Guardar em Ficheiros"). Elsewhere it downloads.
// Must be called directly from a click: navigator.share needs the user gesture.
// JSON with short objects and lists on one line (a transaction, a year of history), so the
// file reads like a table; anything longer than LINE characters is broken over lines.
function inlineJson(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return "[" + value.map((v) => (v === undefined ? "null" : inlineJson(v))).join(", ") + "]";
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  return "{" + entries.map(([k, v]) => JSON.stringify(k) + ": " + inlineJson(v)).join(", ") + "}";
}
export function formatJson(value: unknown, indent = "", LINE = 110): string {
  const flat = inlineJson(value);
  if (value === null || typeof value !== "object" || indent.length + flat.length <= LINE) return flat;
  const inner = indent + "  ";
  if (Array.isArray(value)) {
    if (!value.length) return "[]";
    return "[\n" + value.map((v) => inner + formatJson(v === undefined ? null : v, inner, LINE)).join(",\n") + "\n" + indent + "]";
  }
  const entries = Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== undefined);
  return "{\n" + entries.map(([k, v]) => inner + JSON.stringify(k) + ": " + formatJson(v, inner, LINE)).join(",\n") + "\n" + indent + "}";
}
export function saveJsonFile(data: unknown, filename: string): Promise<'shared' | 'cancelled' | 'downloaded'> {
  const blob = new Blob([formatJson(data) + "\n"], { type: "application/json" });
  const standalone =
    (window.matchMedia && window.matchMedia("(display-mode: standalone)").matches) ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const ios =
    /iP(hone|ad|od)/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (standalone && ios && navigator.canShare && typeof File === "function") {
    const file = new File([blob], filename, { type: "application/json" });
    if (navigator.canShare({ files: [file] })) {
      return navigator.share({ files: [file], title: filename }).then(
        (): 'shared' => "shared",
        (error: unknown): 'cancelled' | 'downloaded' => {
          if (error instanceof Error && error.name === "AbortError") return "cancelled";
          downloadBlob(blob, filename);
          return "downloaded";
        },
      );
    }
  }
  downloadBlob(blob, filename);
  return Promise.resolve("downloaded");
}
export function openFilesPicker(accept: string, cb: (files: File[]) => void): void {
  const inp = document.createElement("input");
  inp.type = "file";
  inp.accept = accept;
  inp.multiple = true;
  inp.onchange = () => {
    const files = [...(inp.files || [])];
    if (files.length) cb(files);
  };
  inp.click();
}
