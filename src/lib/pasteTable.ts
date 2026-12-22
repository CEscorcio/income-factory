// Reads a yearly metrics table copied from a data site ("Income Statement | LTM | Dec '25 | Dec '24 …")
// into thesis metrics. Pure: returns what it understood; nothing is saved here.
import type { Thesis, ThesisDividendYear } from '../types';

export interface PastedRow {
  label: string;
  /** fundamentals.history key, or "dps" for the dividend per share; null when the label is not known. */
  key: string | null;
  title: string;
  isPct: boolean;
  years: Record<string, number>;
  ltm: number | null;
}
export interface PastedTable {
  rows: PastedRow[];
  years: number[];
  /** Month the columns end in (most common), e.g. 6 for "Jun '25". */
  fyEnd: number | null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const PERIOD = /^(LTM|TTM)$|^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s*'?\s*(\d{2}|\d{4})$/i;

/** Label → key and display title. Matched on lowercase text without punctuation. */
const LABELS: [RegExp, string, string][] = [
  [/^payout( ratio)?$/, "payout", "Payout ratio"],
  [/^buyback yield$/, "buybackYield", "Buyback yield"],
  [/^(basic |diluted )?eps (%? ?chg|growth|1y growth)$/, "epsGrowth", "Crescimento do EPS"],
  [/^net debt ?\/? ?ebitda$/, "netDebtEbitda", "Dívida líquida / EBITDA"],
  [/^(return on invested capital|roic)$/, "roic", "ROIC"],
  [/^(return on equity|roe)$/, "roe", "ROE"],
  [/^(return on assets|roa)$/, "roa", "ROA"],
  [/^(return on capital employed|roce)$/, "roce", "ROCE"],
  [/^fcf yield$|^free cash flow yield$/, "fcfYield", "FCF yield"],
  [/^revenue (1y )?growth$|^revenue %? ?chg$/, "revenueGrowth", "Crescimento da receita"],
  [/^(net income|earnings) (1y )?growth$/, "netIncomeGrowth", "Crescimento do lucro"],
  [/^operating margin$/, "operatingMargin", "Margem operacional"],
  [/^gross margin$/, "grossMargin", "Margem bruta"],
  [/^(net|profit) margin$/, "netMargin", "Margem líquida"],
  [/^dividend yield$/, "dividendYield", "Dividend yield"],
  [/^(dps|dividends? per share)$/, "dps", "Dividendo por acção"],
  [/^(p ?\/ ?e|pe ratio|price ?\/ ?earnings)( ratio)?$/, "pe", "P/E"],
  [/^ev ?\/ ?ebitda$/, "evEbitda", "EV/EBITDA"],
  [/^interest coverage$/, "interestCoverage", "Cobertura de juros"],
  [/^current ratio$/, "currentRatio", "Current ratio"],
  [/^(total )?debt ?\/ ?equity$/, "debtEquity", "Dívida / Equity"],
];
export function labelKey(label: string): { key: string | null; title: string } {
  const l = label.toLowerCase().replace(/[^a-z0-9%/ ]+/g, " ").replace(/\s+/g, " ").trim();
  for (const [re, key, title] of LABELS) if (re.test(l)) return { key, title };
  return { key: null, title: label };
}

/** "1,087.5%" → 1087.5 (isPct); "−3.29%" → −3.29; "—" → null. */
export function parseCell(raw: string): { v: number | null; isPct: boolean } {
  let t = raw.trim().replace(/[\u2212\u2013]/g, "-").replace(/\s/g, "");
  const isPct = t.endsWith("%");
  t = t.replace(/%$/, "").replace(/^[$€£]/, "");
  if (!t || /^-+$|^—$|^n\/?a$/i.test(t)) return { v: null, isPct };
  if (t.includes(",") && t.includes(".")) {
    // Both separators: the last one is the decimal mark ("1,234.56" or "1.234,56").
    t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  } else if (t.includes(",")) {
    // Comma only: thousands when grouped in threes and not starting with 0 ("1,087", "12,345,678");
    // otherwise a decimal comma ("0,125", "66,98", "1,5").
    t = /^-?[1-9]\d{0,2}(,\d{3})+$/.test(t) ? t.replace(/,/g, "") : t.replace(",", ".");
  } else if (/^-?\d{1,3}(\.\d{3}){2,}$/.test(t)) t = t.replace(/\./g, ""); // "1.234.567"
  const v = Number(t);
  return { v: Number.isFinite(v) ? v : null, isPct };
}

/** Column header → fiscal year; a year ending in January counts as the previous one. */
function periodYear(tok: string): { year: number | null; month: number | null } {
  const m = tok.trim().match(PERIOD);
  if (!m || m[1]) return { year: null, month: null };
  const month = MONTHS.indexOf(m[2].toLowerCase().slice(0, 3)) + 1;
  let y = Number(m[3]);
  if (y < 100) y += 2000;
  return { year: month === 1 ? y - 1 : y, month };
}
const isPeriod = (tok: string) => PERIOD.test(tok.trim());
const isValue = (tok: string) => parseCell(tok).v != null || /^[-—–]+$/.test(tok.trim());

export function parsePastedTable(text: string): PastedTable {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.replace(/[⠿⋮⁝⸽]/g, "").trim())
    .filter(Boolean);
  const split = (l: string) => l.split(/\t| {2,}/).map((x) => x.trim()).filter(Boolean);
  // Header: the first line with two or more period columns; else the period cells one per line.
  let periods: string[] = [];
  let start = 0;
  const hi = lines.findIndex((l) => split(l).filter(isPeriod).length >= 2);
  if (hi >= 0) {
    periods = split(lines[hi]).filter(isPeriod);
    start = hi + 1;
  } else {
    const first = lines.findIndex(isPeriod);
    if (first < 0) return { rows: [], years: [], fyEnd: null };
    let i = first;
    while (i < lines.length && isPeriod(lines[i])) periods.push(lines[i++]);
    start = i;
  }
  const cols = periods.map((p) => ({ ltm: /^(LTM|TTM)$/i.test(p.trim()), ...periodYear(p) }));
  const rows: PastedRow[] = [];
  const addRow = (label: string, cells: string[]) => {
    const { key, title } = labelKey(label);
    const years: Record<string, number> = {};
    let ltm: number | null = null;
    let isPct = false;
    cells.slice(0, cols.length).forEach((c, i) => {
      const { v, isPct: p } = parseCell(c);
      if (p) isPct = true;
      if (v == null) return;
      if (cols[i].ltm) ltm = v;
      else if (cols[i].year) years[String(cols[i].year)] = v;
    });
    const scale = (v: number) => (isPct ? Math.round((v / 100) * 1e6) / 1e6 : v);
    rows.push({
      label,
      key,
      title,
      isPct,
      years: Object.fromEntries(Object.entries(years).map(([y, v]) => [y, scale(v)])),
      ltm: ltm == null ? null : scale(ltm),
    });
  };
  for (let i = start; i < lines.length; i++) {
    const toks = split(lines[i]);
    if (!toks.length || isValue(toks[0])) continue;
    if (toks.length > 1 && toks.slice(1).every(isValue)) addRow(toks[0], toks.slice(1));
    else if (toks.length === 1) {
      // Cell-per-line copy: label, then one value per line.
      const cells: string[] = [];
      let j = i + 1;
      while (j < lines.length && cells.length < cols.length && isValue(lines[j])) cells.push(lines[j++]);
      if (cells.length) {
        addRow(toks[0], cells);
        i = j - 1;
      }
    }
  }
  const months = cols.map((c) => c.month).filter((m): m is number => m != null);
  const count = new Map<number, number>();
  months.forEach((m) => count.set(m === 1 ? 12 : m, (count.get(m === 1 ? 12 : m) || 0) + 1));
  const fyEnd = count.size ? [...count.entries()].sort((a, b) => b[1] - a[1])[0][0] : null;
  const years = [...new Set(cols.map((c) => c.year).filter((y): y is number => y != null))].sort((a, b) => b - a);
  return { rows, years, fyEnd };
}


/** Years where the pasted DPS differs from the thesis (by more than half a cent). */
export function dpsDiffs(th: Thesis | undefined, row: PastedRow): { year: number; old: number; new: number }[] {
  const H = new Map((th?.dividends?.history || []).map((h) => [h.year, h]));
  return Object.entries(row.years)
    .map(([y, v]) => ({ year: Number(y), old: H.get(Number(y))?.dps, new: v }))
    .filter((d): d is { year: number; old: number; new: number } => d.old != null && Math.abs(d.old - d.new) > 0.005);
}

/** Thesis with the chosen rows written in. Metrics replace the years given; DPS fills missing years
 *  (and replaces differing ones only when replaceDps). */
export function applyPasted(th: Thesis | undefined, rows: PastedRow[], fyEnd: number | null, replaceDps: boolean, today: string): Thesis {
  const out: Thesis = { ...(th || {}) };
  const f = { ...(out.fundamentals || {}) };
  const hist = { ...(f.history || {}) };
  const ltm = { ...(f.ltm || {}) };
  for (const r of rows) {
    if (!r.key || r.key === "dps") continue;
    hist[r.key] = { ...(hist[r.key] || {}), ...r.years };
    if (r.ltm != null) ltm[r.key] = r.ltm;
  }
  f.history = hist;
  f.ltm = ltm;
  f.asOf = today;
  if (fyEnd) f.fyEnd = fyEnd;
  if (!f.source) f.source = "Tabela colada";
  out.fundamentals = f;
  const dps = rows.find((r) => r.key === "dps");
  if (dps) {
    const d = { ...(out.dividends || {}) };
    const H: ThesisDividendYear[] = (d.history || []).map((h) => ({ ...h }));
    for (const [y, v] of Object.entries(dps.years)) {
      const h = H.find((x) => x.year === Number(y));
      if (!h) H.push({ year: Number(y), dps: v });
      else if (h.dps == null || replaceDps) h.dps = v;
    }
    d.history = H.sort((a, b) => a.year - b.year);
    out.dividends = d;
  }
  return out;
}
