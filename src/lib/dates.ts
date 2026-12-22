
export const MONTH_ABBR_PT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
export const isoDay = (d: Date): string => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * 86400000);
export const isIsoDay = (v: unknown): v is string => /^\d{4}-\d{2}-\d{2}$/.test(typeof v === "string" ? v : "");
export const daysUntil = (iso: string, today: string): number => Math.round((new Date(iso).getTime() - new Date(today).getTime()) / 86400000);
export function whenLabel(iso: string, today: string): string {
  const d = daysUntil(iso, today);
  if (d < 0) return d === -1 ? "ontem" : "há " + -d + " dias";
  return d === 0 ? "hoje" : d === 1 ? "amanhã" : "em " + d + " dias";
}
