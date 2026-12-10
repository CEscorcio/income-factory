// @ts-nocheck

export const MONTH_ABBR_PT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
export const isoDay = (d) => d.toISOString().slice(0, 10);
export const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
export const isIsoDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v || "");
export const daysUntil = (iso, today) => Math.round((new Date(iso) - new Date(today)) / 86400000);
export function whenLabel(iso, today) {
  const d = daysUntil(iso, today);
  return d <= 0 ? "hoje" : d === 1 ? "amanhã" : "em " + d + " dias";
}
