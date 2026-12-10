import type { AforroRow } from '../types';

// ── Certificados de Aforro: maturidade (anos após a constituição) por série ──
export const AFORRO_MATURITY_YEARS: Record<string, number> = { E: 10, F: 15, CTPV: 7 };
// End Date = `endDate` explícita no JSON, ou `dataConstituicao` + anos da série. Devolve YYYY-MM-DD ou null.
export function aforroEndDate(r: Pick<AforroRow, 'endDate' | 'serie' | 'dataConstituicao'> | null | undefined): string | null {
  if (r && typeof r.endDate === "string" && r.endDate) return r.endDate;
  const yrs =
    AFORRO_MATURITY_YEARS[
      String(r?.serie || "")
        .trim()
        .toUpperCase()
    ];
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(r?.dataConstituicao || "");
  if (!yrs || !m) return null;
  const y = +m[1] + yrs,
    mo = +m[2],
    d = +m[3];
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate(); // 29 Fev -> 28 Fev em anos não bissextos
  return y + "-" + String(mo).padStart(2, "0") + "-" + String(Math.min(d, last)).padStart(2, "0");
}
