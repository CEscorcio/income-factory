// Checks before buying a dividend stock: four safety checks (is the dividend safe?) and a
// separate price test (is now a good moment?). Each check reports pass, fail, not applicable
// or no data, with the evidence as a sentence. Inputs come from the thesis (`safety` numbers
// and the dividend history), the quality metrics and the position's current price.
import { dividendRows } from './thesisData';
import type { Position, QualityItem, Thesis, ThesisSafety } from '../types';

export type CheckResult = 'pass' | 'fail' | 'na' | 'nodata';
export interface SafetyCheck {
  key: 'nocut' | 'payout' | 'debt' | 'growth';
  title: string;
  question: string;
  result: CheckResult;
  evidence: string;
}
export interface PriceTest {
  result: CheckResult;
  evidence: string;
}
export interface SafetyReport {
  checks: SafetyCheck[];
  passed: number;
  applicable: number;
  missing: number;
  price: PriceTest;
  source: string;
}

export const PAYOUT_MAX = 0.7;
export const DEBT_EQUITY_MAX = 0.7;
export const PE_MAX = 18;
export const FCF_YIELD_MIN = 0.06;
const CRISIS_YEARS = [2008, 2009, 2020];

export const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
export const pct = (v: number, d = 0) => (v * 100).toLocaleString("pt-PT", { maximumFractionDigits: d }) + "%";
export const dec = (v: number, d = 2) => v.toLocaleString("pt-PT", { minimumFractionDigits: d, maximumFractionDigits: d });

/** "€2,52", "$1,10", "52,3p" (pence), or "2,52 CHF". */
export function money(v: number, cur: string | undefined, d = 2): string {
  const c = (cur || "").trim();
  if (c === "GBp" || c === "GBX") return dec(v, 1) + "p";
  const sym: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };
  return sym[c] ? sym[c] + dec(v, d) : dec(v, d) + (c ? " " + c : "");
}
/** Large amounts: "€3,9 mil milhões", "€960 milhões". */
export function bigMoney(v: number, cur: string | undefined): string {
  const a = Math.abs(v);
  // Short scale, as the data sites show it: B = 10^9, M = 10^6.
  if (a >= 1e9) return money(v / 1e9, cur, a < 1e10 ? 2 : 1) + "B";
  if (a >= 1e6) return money(v / 1e6, cur, 0) + "M";
  return money(v, cur, 0);
}

const isFinancial = (sec: string) => /financ|bank|banc|insur|segur/i.test(sec);
const isReit = (sec: string) => /real estate|reit|imobili/i.test(sec);

/** Annual dividends from the thesis history, full years only, oldest first. */
function dividendYears(th: Thesis | undefined): { year: number; dps: number }[] {
  return (th?.dividends?.history || [])
    .filter((h) => !h.partial && num(h.year) != null && (num(h.dps) ?? 0) > 0)
    .map((h) => ({ year: h.year, dps: h.dps as number }))
    .sort((a, b) => a.year - b.year);
}

function noCutCheck(th: Thesis | undefined, q: Partial<QualityItem>, today: Date): SafetyCheck {
  const base = {
    key: "nocut" as const,
    title: "Sem cortes",
    question: "O dividendo manteve-se ou subiu em 2008–2009 e em 2020?",
  };
  const hist = dividendYears(th);
  const cur = th?.dividends?.currency;
  const byYear = new Map(hist.map((h) => [h.year, h.dps]));
  const cuts = hist.filter((h, i) => i > 0 && h.dps < hist[i - 1].dps * 0.999).map((h) => h.year);
  const crisisCuts = CRISIS_YEARS.filter((y) => cuts.includes(y));
  const covered = CRISIS_YEARS.every((y) => byYear.has(y) && byYear.has(y - 1));
  const streak = num(q.str);
  if (hist.length >= 2) {
    const first = hist[0];
    const last = hist[hist.length - 1];
    const lastCut = cuts.length ? cuts[cuts.length - 1] : null;
    const sinceTxt = lastCut
      ? `Último corte em ${lastCut}; ${last.year - lastCut} anos sem cortar desde então.`
      : `Sem cortes desde ${first.year} (${last.year - first.year + 1} anos no histórico).`;
    const pathTxt = ` ${money(first.dps, cur)} por acção em ${first.year}, ${money(last.dps, cur)} em ${last.year}.`;
    if (crisisCuts.length)
      return { ...base, result: "fail", evidence: `Cortou em ${crisisCuts.join(" e ")}. ` + sinceTxt + pathTxt };
    if (covered) return { ...base, result: "pass", evidence: sinceTxt + pathTxt };
  }
  // History too short: a streak of increases that reaches back to 2008 settles it.
  if (streak != null && streak >= today.getFullYear() - 2008)
    return {
      ...base,
      result: "pass",
      evidence: `${streak} anos seguidos a aumentar o dividendo, o que inclui 2008–2009 e 2020.`,
    };
  if (byYear.has(2020) && byYear.has(2019) && !cuts.includes(2020))
    return {
      ...base,
      result: "nodata",
      evidence: `Manteve ou subiu em 2020, mas o histórico só começa em ${hist[0].year}: falta 2008–2009.`,
    };
  return {
    ...base,
    result: "nodata",
    evidence: hist.length
      ? `O histórico de dividendos na tese só começa em ${hist[0].year}.`
      : "Sem histórico de dividendos na tese.",
  };
}

function payoutCheck(s: ThesisSafety, q: Partial<QualityItem>, th: Thesis | undefined, sec: string): SafetyCheck {
  const base = {
    key: "payout" as const,
    title: "Payout",
    question: `O dividendo está abaixo de ~${pct(PAYOUT_MAX)} dos lucros e coberto pelo fluxo de caixa livre?`,
  };
  const cur = s.currency;
  const dps = num(s.dps);
  const eps = num(s.eps);
  const lastHist = dividendRows(th).filter((h) => !h.partial && num(h.payout) != null).slice(-1)[0];
  let earn: number | null = null;
  let earnTxt = "";
  if (dps != null && eps != null && eps > 0) {
    earn = dps / eps;
    earnTxt = `Dividendo de ${money(dps, cur)} para ${money(eps, cur)} de lucro por acção: ${pct(earn)}.`;
  } else if (dps != null && eps != null && eps <= 0) {
    earn = Infinity;
    earnTxt = `Lucro por acção de ${money(eps, cur)}: o dividendo não é pago pelos lucros.`;
  } else if (num(q.py) != null) {
    earn = q.py as number;
    earnTxt = `Payout de ${pct(earn)} dos lucros.`;
  } else if (lastHist) {
    earn = lastHist.payout as number;
    earnTxt = `Payout de ${pct(earn)} dos lucros em ${lastHist.year}.`;
  }
  const paid = num(s.dividendsPaid);
  const fcf = num(s.fcf);
  let cover: number | null = null;
  let coverTxt = "";
  if (paid != null && fcf != null) {
    cover = fcf > 0 ? paid / fcf : Infinity;
    coverTxt =
      fcf > 0
        ? ` Os dividendos pagos levaram ${pct(cover)} do fluxo de caixa livre${s.fcfYear ? " de " + s.fcfYear : ""}.`
        : ` Fluxo de caixa livre negativo (${bigMoney(fcf, cur)}): os dividendos não estão cobertos.`;
  }
  // REITs pay out most of their earnings by law; only the cash-flow cover means something.
  if (isReit(sec)) {
    if (cover == null)
      return {
        ...base,
        result: "na",
        evidence: "REIT: o payout sobre lucros engana (amortizações). Conta a cobertura por FFO/AFFO ou fluxo de caixa livre, ainda sem dados.",
      };
    return { ...base, result: cover < 1 ? "pass" : "fail", evidence: "REIT: só conta a cobertura por caixa." + coverTxt };
  }
  if (earn == null && cover == null) return { ...base, result: "nodata", evidence: "Sem payout nem fluxo de caixa livre." };
  const earnOk = earn == null ? null : earn < PAYOUT_MAX;
  const coverOk = cover == null ? null : cover < 1;
  const fail = earnOk === false || coverOk === false;
  let evidence = (earnTxt + coverTxt).trim();
  if (!fail && coverOk == null) evidence += " Cobertura pelo fluxo de caixa livre: sem dados.";
  if (!fail && earnOk == null) evidence += " Payout sobre os lucros: sem dados.";
  // What is known decides; the missing half is named in the evidence.
  return { ...base, result: fail ? "fail" : "pass", evidence };
}

function debtCheck(s: ThesisSafety, q: Partial<QualityItem>, sec: string): SafetyCheck {
  const base = {
    key: "debt" as const,
    title: "Dívida",
    question: `A dívida de longo prazo está abaixo de ${pct(DEBT_EQUITY_MAX)} do capital próprio? Bancos e seguradoras têm medidas próprias.`,
  };
  if (isFinancial(sec))
    return { ...base, result: "na", evidence: "Banco ou seguradora: mede-se pelo capital regulamentar (CET1, Solvência II), não por dívida/capital." };
  const cur = s.currency;
  const ltd = num(s.longTermDebt);
  const eq = num(s.equity);
  const nde = num(q.debt);
  const ctx = nde != null ? ` Para contexto: dívida líquida/EBITDA de ${dec(nde, 1)}x.` : "";
  if (ltd == null || eq == null)
    return { ...base, result: "nodata", evidence: "Sem dívida de longo prazo e capital próprio." + ctx };
  if (eq <= 0)
    return {
      ...base,
      result: "fail",
      evidence: `${bigMoney(ltd, cur)} de dívida de longo prazo com capital próprio negativo (${bigMoney(eq, cur)}). Recompras podem levar a isto.` + ctx,
    };
  const r = ltd / eq;
  return {
    ...base,
    result: r < DEBT_EQUITY_MAX ? "pass" : "fail",
    evidence:
      `${bigMoney(ltd, cur)} de dívida de longo prazo para ${bigMoney(eq, cur)} de capital próprio: ${pct(r)}.` +
      (r >= DEBT_EQUITY_MAX && num(q.buyback) != null && (q.buyback as number) > 0
        ? " As recompras encolhem o capital próprio, o que faz subir este rácio."
        : "") +
      ctx,
  };
}

/** Value change between the latest year and the one five years before (or the oldest within 4–5 years). */
function fiveYearChange(h: Record<string, number> | undefined): { from: number; to: number; y0: string; y1: string } | null {
  const rows = Object.entries(h || {})
    .filter(([y, v]) => /^\d{4}$/.test(y) && num(v) != null)
    .sort((a, b) => Number(a[0]) - Number(b[0]));
  if (rows.length < 2) return null;
  const [y1, to] = rows[rows.length - 1];
  const start = rows.find(([y]) => Number(y1) - Number(y) <= 5 && Number(y1) - Number(y) >= 4);
  if (!start) return null;
  return { from: start[1], to, y0: start[0], y1 };
}

function growthCheck(s: ThesisSafety): SafetyCheck {
  const base = {
    key: "growth" as const,
    title: "Crescimento",
    question: "O lucro e o fluxo de caixa livre cresceram nos últimos 5 anos?",
  };
  const cur = s.currency;
  const f = fiveYearChange(s.fcfHistory);
  const e = fiveYearChange(s.epsHistory);
  if (!f && !e) return { ...base, result: "nodata", evidence: "Sem histórico de 5 anos do fluxo de caixa livre nem do lucro por acção." };
  const parts: string[] = [];
  let fail = false;
  const describe = (c: NonNullable<typeof f>, label: string, fmt: (v: number) => string) => {
    const up = c.to > c.from;
    if (!up) fail = true;
    const chg = c.from > 0 ? ` (${c.to >= c.from ? "+" : "−"}${pct(Math.abs(c.to / c.from - 1))})` : "";
    parts.push(`${label} ${up ? "subiu" : "desceu"} de ${fmt(c.from)} em ${c.y0} para ${fmt(c.to)} em ${c.y1}${chg}.`);
  };
  if (f) describe(f, "O fluxo de caixa livre", (v) => bigMoney(v, cur));
  if (e) describe(e, "O lucro por acção", (v) => money(v, cur));
  if (!fail && (!f || !e)) parts.push(!f ? "Fluxo de caixa livre: sem dados." : "Lucro por acção: sem dados.");
  return { ...base, result: fail ? "fail" : "pass", evidence: parts.join(" ") };
}

function priceTest(s: ThesisSafety, p: Position): PriceTest {
  const cur = s.currency;
  const eps = num(s.eps);
  const price = num(p.cv);
  const posCur = p.cat === "USD" ? "USD" : "EUR";
  const fcf = num(s.fcf);
  const mcap = num(s.marketCap);
  const parts: string[] = [];
  let pe: number | null = null;
  if (eps != null && price != null && price > 0 && (!cur || cur === posCur)) {
    pe = eps > 0 ? price / eps : Infinity;
    parts.push(
      eps > 0
        ? `P/E ${dec(pe, 1)} (${money(price, posCur)} ÷ ${money(eps, cur || posCur)} de lucro por acção): ${pe < PE_MAX ? "passa" : "não passa"}.`
        : "Lucro por acção negativo: P/E sem sentido, não passa.",
    );
  } else if (eps != null && cur && cur !== posCur) parts.push(`P/E: o lucro por acção está em ${cur} e a cotação em ${posCur}.`);
  let fy: number | null = null;
  if (fcf != null && mcap != null && mcap > 0) {
    fy = fcf / mcap;
    parts.push(
      `Rendimento do fluxo de caixa livre ${pct(fy, 1)} (${bigMoney(fcf, cur)} ÷ ${bigMoney(mcap, cur)} de capitalização): ${fy > FCF_YIELD_MIN ? "passa" : "não passa"}.`,
    );
  }
  const peOk = pe == null ? null : pe < PE_MAX;
  const fyOk = fy == null ? null : fy > FCF_YIELD_MIN;
  if (peOk == null && fyOk == null) return { result: "nodata", evidence: "Sem lucro por acção nem fluxo de caixa livre e capitalização." };
  if (peOk === false || fyOk === false) return { result: "fail", evidence: parts.join(" ") };
  if (peOk && fyOk) return { result: "pass", evidence: parts.join(" ") + " Depois, perceber porque está barata." };
  return { result: "nodata", evidence: parts.join(" ") + (peOk == null ? " P/E: sem dados." : " Rendimento do fluxo de caixa livre: sem dados.") };
}

export function safetyReport(
  p: Position,
  q: Partial<QualityItem>,
  th: Thesis | undefined,
  today = new Date(),
): SafetyReport {
  const s: ThesisSafety = (th?.safety && typeof th.safety === "object" ? th.safety : {}) as ThesisSafety;
  const sec = String(p.sec || q.sec || "");
  const checks = [noCutCheck(th, q, today), payoutCheck(s, q, th, sec), debtCheck(s, q, sec), growthCheck(s)];
  const applicable = checks.filter((c) => c.result !== "na");
  const src = [s.source, s.asOf].filter(Boolean).join(", ");
  return {
    checks,
    passed: checks.filter((c) => c.result === "pass").length,
    applicable: applicable.length,
    missing: checks.filter((c) => c.result === "nodata").length,
    price: priceTest(s, p),
    source: src,
  };
}
