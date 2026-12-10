import type { CSSProperties } from 'react';
import type { Config } from '../types';

// ── Corretoras: lista configurável (cfg.brokers) que alimenta os dropdowns das transacções ──
// Dropdown options for the transaction `broker` field. Built-in list (no Config card needed — the
// broker itself lives in each transaction in the JSON; unknown names still show up on their own rows).
export const DEFAULT_BROKERS = ["Trade Republic", "XTB", "Interactive Brokers", "DEGIRO", "Trading 212", "Amundi"];
export const brokerListOf = (cfg: Pick<Config, 'brokers'> | null | undefined): string[] => {
  const legacy = Array.isArray(cfg?.brokers)
    ? cfg!.brokers!.filter((b) => typeof b === "string" && b.trim()).map((b) => b.trim())
    : [];
  return [...new Set([...DEFAULT_BROKERS, ...legacy])];
};
export function BrokerSelect({
  value,
  list,
  onChange,
  style,
}: {
  value: string | null | undefined;
  list: string[];
  onChange: (v: string) => void;
  style?: CSSProperties;
}) {
  const known = !!value && list.includes(value);
  return (
    <select
      value={value || ""}
      onChange={(e) => onChange(e.target.value)}
      title="Corretora"
      style={{
        background: "var(--s2)",
        color: value ? "var(--text)" : "var(--muted)",
        border: "1px solid var(--border)",
        borderRadius: 6,
        fontSize: 12,
        padding: "3px 6px",
        maxWidth: 150,
        ...(style || {}),
      }}
    >
      <option value="">— Corretora —</option>
      {list.map((b) => (
        <option key={b} value={b}>
          {b}
        </option>
      ))}
      {value && !known && (
        <option key="__other" value={value}>
          {value + " (fora da lista)"}
        </option>
      )}
    </select>
  );
}
