// @ts-nocheck
import { fn } from './fifo';
import { positionCurrency } from './prices';
import { requireJsonRecord } from './validation';

// ── Análise: fair value of one stock with four methods ───────────────────────
// DCF (two stages), Gordon (dividends), forward P/E and Graham, each with a low–high range.
// A stock type turns on the methods that suit it; at least two stay on. The central value
// of the methods that are on is the forecast, saved per ticker in the data file's `analysis`
// section (localStorage if_fa) with the date. Money values are per share in the position's currency.
export const ANALYSIS_METHODS = { dcf: "DCF", gordon: "Gordon", pe: "P/E previsto", graham: "Graham" };
export const ANALYSIS_TYPES = {
  defensiva: {
    n: "Defensiva de dividendo",
    ex: "KO, PG, PEP, MCD",
    use: ["dcf", "gordon", "pe"],
    t: "Lucros e dividendos estáveis e previsíveis: DCF, Gordon e P/E funcionam. O Graham não, porque o valor da marca não está no balanço.",
  },
  crescimento: {
    n: "Crescimento",
    ex: "dividendo pequeno ou nenhum",
    use: ["dcf", "pe"],
    t: "O valor está nos fluxos de caixa futuros: DCF e P/E previsto. O Gordon não serve com dividendos pequenos e o Graham penaliza quem reinveste.",
  },
  banco: {
    n: "Banco ou seguradora",
    ex: "JPM, NN",
    use: ["pe", "gordon", "graham"],
    t: "Num banco o fluxo de caixa livre não tem significado (o dinheiro dos clientes passa pelas contas), por isso o DCF fica de fora. P/E, dividendo e valor contabilístico são as medidas certas.",
  },
  ciclica: {
    n: "Cíclica ou industrial",
    ex: "XOM, Corticeira",
    use: ["pe", "graham", "dcf"],
    t: "Os lucros sobem e descem com o ciclo: usa lucros e fluxos médios de 5 anos, não os do último ano. O Graham funciona porque os activos físicos estão no balanço. O Gordon engana quando o dividendo varia.",
  },
  rendimento: {
    n: "REIT ou utility",
    ex: "O, VICI, Iberdrola",
    use: ["gordon", "dcf"],
    t: "Pagam quase tudo em dividendos, que crescem devagar: Gordon e DCF. O P/E engana porque as amortizações deprimem o lucro contabilístico.",
  },
};
export const ANALYSIS_NUM_FIELDS = [
  "r",
  "nd",
  "fcf",
  "g1",
  "gt",
  "d0",
  "dg",
  "rd",
  "eps",
  "peL",
  "peM",
  "peH",
  "epsT",
  "bv",
];
export const analysisUseOf = (type) =>
  Object.fromEntries(Object.keys(ANALYSIS_METHODS).map((k) => [k, ANALYSIS_TYPES[type].use.includes(k)]));
export const clampNum = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const isNum = (v) => typeof v === "number" && Number.isFinite(v);
export function analysisTypeFor(q) {
  const sec = String(q?.sec || "");
  if (/financ/i.test(sec)) return "banco";
  if (/real estate|utilit/i.test(sec)) return "rendimento";
  if (/energy|materials|industrial/i.test(sec)) return "ciclica";
  if (isNum(q?.dy) && q.dy < 0.015) return "crescimento";
  return "defensiva";
}
// Thesis financials are strings like "$10,20B" or "€0,680"; only the position's currency is read.
export function parseThesisMoney(raw, currency) {
  const m = /^([$€])\s*(-?[\d.]*\d(?:,\d+)?)\s*([TBM])?$/i.exec(String(raw || "").trim());
  if (!m || m[1] !== (currency === "USD" ? "$" : "€")) return null;
  const v =
    parseFloat(m[2].replace(/\./g, "").replace(",", ".")) *
    ({ T: 1e12, B: 1e9, M: 1e6 }[(m[3] || "").toUpperCase()] || 1);
  return Number.isFinite(v) ? v : null;
}
export function thesisMetric(thesis, re, currency) {
  for (const row of thesis?.financials || []) {
    if (!re.test(String(row?.metric || "")) || !Array.isArray(row.values)) continue;
    const v = parseThesisMoney(row.values[row.values.length - 1], currency);
    if (v != null) return v;
  }
  return null;
}
// The thesis' bull scenario line reads "EPS €1,20 × P/E 21x = valor justo €25,2".
export function thesisBullCase(thesis, currency) {
  const sym = currency === "USD" ? "$" : "€";
  for (const s of thesis?.bullCase || []) {
    const pe = /P\/E\s*(\d+(?:,\d+)?)\s*x/i.exec(String(s));
    if (!pe) continue;
    const eps = /EPS\s*([$€])\s*(\d+(?:,\d+)?)/i.exec(String(s));
    return {
      pe: parseFloat(pe[1].replace(",", ".")),
      eps: eps && eps[1] === sym ? parseFloat(eps[2].replace(",", ".")) : null,
    };
  }
  return { pe: null, eps: null };
}
export const round1 = (v) => Math.round(v * 10) / 10;
// Suggested inputs from the quality data and the thesis (see app-guide.md 2.6f).
export function analysisDefaults(p, q, thesis) {
  const cur = positionCurrency(p);
  const price = p?.cv > 0 ? p.cv : null;
  const eps =
    thesisMetric(thesis, /^(adjusted diluted eps|eps ajustado|eps)\b/i, cur) ??
    thesisMetric(thesis, /\beps\b/i, cur);
  const netIncome = thesisMetric(thesis, /^(net income|adjusted net (profit|earnings)|net result)/i, cur);
  const shares = eps > 0 && netIncome > 0 ? netIncome / eps : null;
  const fcfTotal = thesisMetric(thesis, /^free cash flow/i, cur);
  const ffo = thesisMetric(thesis, /^(affo por a|affo per share|ffo per share)/i, cur);
  const netDebt = thesisMetric(thesis, /^(adjusted )?net debt$/i, cur);
  const bull = thesisBullCase(thesis, cur);
  const type = analysisTypeFor(q);
  // Cyclical earnings get a lower growth cap; the dividend growth cap keeps Gordon at least 4 p.p. under the 8% return.
  const g1 = clampNum(isNum(q?.g5) ? q.g5 : 0.04, 0, type === "ciclica" ? 0.04 : 0.07);
  const d0 = q?.dy > 0 && price ? q.dy * price : null;
  const peM = bull.pe ?? (eps > 0 && price ? clampNum(round1(price / eps), 8, 30) : 15);
  return {
    type,
    use: analysisUseOf(type),
    r: 0.08,
    nd: netDebt != null && shares ? netDebt / shares : null,
    fcf: ffo ?? (fcfTotal > 0 && shares ? fcfTotal / shares : null),
    g1,
    gt: 0.025,
    d0,
    dg: clampNum(isNum(q?.g5) ? q.g5 : 0.03, 0, 0.04),
    rd: 0.08,
    eps: eps > 0 ? eps * (1 + g1) : (bull.eps ?? (d0 && q?.py >= 0.15 ? d0 / q.py : null)),
    peL: round1(peM * 0.9),
    peM,
    peH: round1(peM * 1.1),
    epsT: eps > 0 ? eps : null,
    bv: thesisMetric(thesis, /(book value|valor contabil|NAV per share)/i, cur),
  };
}
export function analysisDcf(fcf, g1, gt, r, nd) {
  if (!(fcf > 0) || ![g1, gt, r].every(isNum) || r <= gt) return null;
  let pv = 0,
    f = fcf;
  for (let t = 1; t <= 10; t++) {
    f *= 1 + (t <= 5 ? g1 : g1 / 2);
    pv += f / Math.pow(1 + r, t);
  }
  const tv = (f * (1 + gt)) / (r - gt) / Math.pow(1 + r, 10);
  return { v: pv + tv - (nd || 0), pv, tv };
}
export function analysisGordon(d0, g, r) {
  return d0 > 0 && isNum(g) && isNum(r) && r - g > 0.002 ? (d0 * (1 + g)) / (r - g) : null;
}
// Growth in years 1–5 that makes the DCF equal today's price (reverse DCF).
export function analysisImpliedGrowth(S, price) {
  if (!(price > 0) || !(S.fcf > 0) || !(S.r > S.gt)) return null;
  const f = (g) => analysisDcf(S.fcf, g, S.gt, S.r, S.nd).v - price;
  let lo = -0.3,
    hi = 0.6;
  if (f(lo) > 0 || f(hi) < 0) return null;
  for (let i = 0; i < 60; i++) {
    const m = (lo + hi) / 2;
    if (f(m) > 0) hi = m;
    else lo = m;
  }
  return (lo + hi) / 2;
}
export function analysisCalc(S, price) {
  const range = (lo, c, hi, extra) =>
    [lo, c, hi].every((v) => isNum(v) && v > 0) ? { lo, c, hi, ...extra } : null;
  const D = analysisDcf(S.fcf, S.g1, S.gt, S.r, S.nd);
  const dcfAt = (r) => analysisDcf(S.fcf, S.g1, S.gt, r, S.nd)?.v;
  const graham = S.epsT > 0 && S.bv > 0 ? Math.sqrt(22.5 * S.epsT * S.bv) : null;
  const m = {
    dcf: D ? range(dcfAt(S.r + 0.005), D.v, dcfAt(Math.max(S.r - 0.005, S.gt + 0.001)), { D }) : null,
    gordon: range(
      analysisGordon(S.d0, S.dg - 0.005, S.rd),
      analysisGordon(S.d0, S.dg, S.rd),
      analysisGordon(S.d0, S.dg + 0.005, S.rd),
    ),
    pe: S.eps > 0 ? range(S.eps * S.peL, S.eps * S.peM, S.eps * S.peH) : null,
    graham: graham ? range(graham * 0.9, graham, graham * 1.1) : null,
  };
  const on = Object.keys(ANALYSIS_METHODS).filter((k) => S.use?.[k] && m[k]);
  const avg = (a) => a.reduce((s, v) => s + v, 0) / a.length;
  const tot = on.length
    ? { lo: avg(on.map((k) => m[k].lo)), c: avg(on.map((k) => m[k].c)), hi: avg(on.map((k) => m[k].hi)) }
    : null;
  return { m, on, tot, impl: analysisImpliedGrowth(S, price) };
}
export function analysisWarnings(S, R) {
  const w = [];
  const T = ANALYSIS_TYPES[S.type];
  const pct = (v) => fn(v * 100, 1) + "%";
  if (S.use.dcf && !(S.fcf > 0)) w.push("O DCF não tem leitura: preenche o fluxo de caixa livre por acção.");
  if (S.use.dcf && S.fcf > 0 && S.nd == null) w.push("Sem dívida líquida por acção: o DCF assume zero.");
  if (isNum(S.r) && isNum(S.gt) && S.r - S.gt < 0.03)
    w.push(
      "A taxa de desconto está a menos de 3 p.p. do crescimento perpétuo: o valor terminal domina e o DCF fica muito sensível.",
    );
  const D = R.m.dcf?.D;
  if (D && D.tv / (D.pv + D.tv) > 0.75)
    w.push(
      `O valor terminal é ${Math.round((D.tv / (D.pv + D.tv)) * 100)}% do DCF: quase tudo depende do que acontece depois do ano 10.`,
    );
  if (S.use.gordon && isNum(S.rd) && isNum(S.dg) && S.rd - S.dg < 0.02)
    w.push(
      "No Gordon, o retorno exigido está a menos de 2 p.p. do crescimento do dividendo: pequenas mudanças fazem o valor disparar.",
    );
  const fora = Object.keys(ANALYSIS_METHODS).filter((k) => S.use[k] && !T.use.includes(k));
  if (fora.length)
    w.push(
      `${fora.map((k) => ANALYSIS_METHODS[k]).join(" e ")} não ${fora.length > 1 ? "costumam" : "costuma"} servir para uma acção do tipo «${T.n}».`,
    );
  if (S.use.graham && !R.m.graham)
    w.push(
      "O Graham não tem leitura: falta o lucro ou o valor contabilístico por acção, ou um deles é negativo.",
    );
  if (R.on.length < 2)
    w.push(
      `Só ${R.on.length === 1 ? "um método dá" : "nenhum método dá"} valor com estes dados. Confirma as hipóteses: com menos de dois métodos não há com que comparar.`,
    );
  if (S.use.dcf && isNum(R.impl) && R.impl > S.g1 + 0.02)
    w.push(
      `Para justificar o preço, o fluxo de caixa teria de crescer ${pct(R.impl)} ao ano, acima dos ${pct(S.g1)} que assumes.`,
    );
  return w;
}
export const round6 = (v) => (isNum(v) ? Math.round(v * 1e6) / 1e6 : null);
export const round2 = (v) => (isNum(v) ? Math.round(v * 100) / 100 : null);
export function buildAnalysisEntry(p, S, today) {
  const R = analysisCalc(S, p.cv);
  return {
    forecast: round2(R.tot.c),
    low: round2(R.tot.lo),
    high: round2(R.tot.hi),
    currency: positionCurrency(p),
    date: today,
    priceAtAnalysis: p.cv > 0 ? p.cv : null,
    type: S.type,
    inputs: Object.fromEntries(ANALYSIS_NUM_FIELDS.map((k) => [k, round6(S[k])])),
    use: { ...S.use },
    values: Object.fromEntries(
      Object.keys(ANALYSIS_METHODS).map((k) => [
        k,
        R.m[k] ? { lo: round2(R.m[k].lo), c: round2(R.m[k].c), hi: round2(R.m[k].hi) } : null,
      ]),
    ),
  };
}
export function validateImportedAnalysis(value) {
  requireJsonRecord(value, "analysis");
  Object.entries(value).forEach(([ticker, entry]) => {
    requireJsonRecord(entry, `análise de ${ticker}`);
    if (
      !Number.isFinite(entry.forecast) ||
      entry.forecast <= 0 ||
      typeof entry.date !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(entry.date)
    ) {
      throw new Error(`A análise de ${ticker} tem dados inválidos (previsão e data).`);
    }
  });
  return value;
}
