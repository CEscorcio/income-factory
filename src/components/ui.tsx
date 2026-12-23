import { useState, useRef, useEffect, memo, createContext, useContext, createElement } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, KeyboardEvent, ReactNode, SyntheticEvent } from 'react';

// Context providing the "open stock page" function to any ticker
// display anywhere in the tree, without prop-drilling setSelectedTicker
// through every intermediate page/table component. Default no-op so any
// ticker rendered outside the provider (shouldn't happen) fails silently
// instead of throwing.
export const TickerCtx = createContext<(t: string) => void>(() => {});
// ── Stock page link ──────────────────────────────────────────────────
// Click on any ticker to open its own page (#acao/<ticker>). Consolidates position, P&L, income,
// quality, fundamentals and tax data already held in app state into one view.
export function TickerLink({
  t,
  className,
  style,
  children,
}: {
  t: string;
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
}) {
  const openTicker = useContext(TickerCtx);
  return (
    <span
      className={className}
      style={{
        cursor: "pointer",
        textDecoration: "underline",
        textDecorationStyle: "dotted",
        textDecorationColor: "var(--muted)",
        ...style,
      }}
      onClick={(e) => {
        e.stopPropagation();
        openTicker(t);
      }}
    >
      {children != null ? children : t}
    </span>
  );
}
export function SectionHead(label: ReactNode) {
  return (
    <div
      data-kind="sec"
      style={{
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: ".06em",
        textTransform: "uppercase",
        color: "var(--muted)",
        borderBottom: "1px solid var(--border)",
        paddingBottom: 4,
        marginBottom: 8,
        marginTop: 14,
      }}
    >
      {label}
    </div>
  );
}
// Shared small uppercase stat label (e.g. "PADI", "Quality Score", "Avg Score")
// — was hand-styled ~24 times with slightly different fontSize/letterSpacing/
// marginBottom depending on who wrote that bit of code. tag defaults to 'div'
// since most callers were block-level; pass tag:'span' for inline contexts.
// Size and letter-spacing are fixed (.micro-label in styles.css) so every small
// label looks the same.
export interface MicroLabelOpts {
  tag?: string;
  weight?: number;
  mb?: number;
}
export function MicroLabel(text: ReactNode, opts?: MicroLabelOpts) {
  const o: MicroLabelOpts = opts || {};
  return createElement(
    o.tag || "div",
    {
      className: "micro-label",
      style: {
        ...(o.weight != null ? { fontWeight: o.weight } : {}),
        marginBottom: o.mb != null ? o.mb : 0,
      },
    },
    text,
  );
}
// Error boundaries: a render error in one page (or a stock page) shows a
// recoverable message instead of unmounting the whole app. The data in
// localStorage is untouched, so the user can still export it.
// Makes a non-button element (sortable <th>, clickable row) usable from the keyboard.
export function pressable<E extends object = object>(onPress: (e: SyntheticEvent) => void, extra?: E) {
  return {
    ...extra,
    onClick: onPress,
    role: "button",
    tabIndex: 0,
    onKeyDown: (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        onPress(e);
      }
    },
  };
}
export function errorText(error: unknown): string {
  return String((error && (error as { message?: string }).message) || error || "Erro desconhecido");
}
/* ── Reusable info tooltip: hover/tap a small (i) icon to reveal text ── */
// The popup is drawn in a portal with fixed position, so a table's nowrap cells or a scrolling
// container cannot squeeze or clip it; it stays inside the window.
const TIP_W = 260;
export const InfoTooltip = memo(function InfoTooltip({ text, side = "right" }: { text: ReactNode; side?: 'left' | 'right' }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const open = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const vw = window.innerWidth;
    const w = Math.min(TIP_W, vw - 16);
    let left = side === "right" ? r.right + 6 : r.left - 6 - w;
    if (left + w > vw - 8) left = vw - 8 - w;
    if (left < 8) left = 8;
    setPos({ left, top: r.top + r.height / 2 });
  };
  // A fixed popup would stay behind when the page scrolls (or the window resizes): close it.
  useEffect(() => {
    if (!pos) return;
    const close = () => setPos(null);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [pos]);
  return (
    <span
      ref={ref}
      style={{ position: "relative", display: "inline-flex", alignItems: "center", cursor: "help" }}
      onMouseEnter={open}
      onMouseLeave={() => setPos(null)}
      onClick={(e) => {
        e.stopPropagation();
        if (pos) setPos(null);
        else open();
      }}
    >
      {/* Vector icon: a text "i" in a CSS ring rendered blurry and off-centre at 14px. */}
      <svg className="info-ico" width={15} height={15} viewBox="0 0 16 16" aria-label="Informação" role="img">
        <circle cx="8" cy="8" r="6.75" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="8" cy="4.9" r="1.05" fill="currentColor" />
        <path d="M8 7.2v4.6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
      </svg>
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.top,
              transform: "translateY(-50%)",
              width: Math.min(TIP_W, window.innerWidth - 16),
              background: "var(--s2)",
              border: "1px solid var(--border)",
              borderRadius: 6,
              padding: "8px 10px",
              fontSize: 12,
              color: "var(--text)",
              lineHeight: 1.45,
              zIndex: 1000,
              boxShadow: "0 8px 24px rgba(0,0,0,.5)",
              textAlign: "left",
              fontWeight: 400,
              letterSpacing: "normal",
              textTransform: "none",
              whiteSpace: "normal",
              overflowWrap: "break-word",
              pointerEvents: "none",
            }}
          >
            {text}
          </div>,
          document.body,
        )}
    </span>
  );
});
export const Kpi = memo(function Kpi({ label, value, accent, sub }: { label: ReactNode; value: string; accent?: string; sub?: ReactNode }) {
  const vc = "kpi-val" + (value[0] === "+" ? " pos" : value[0] === "-" ? " neg" : accent === "go" ? " go" : "");
  // "$1 · €2" shows as two amounts that wrap instead of overflowing the card.
  return (
    <div className={"kpi kpi-" + accent}>
      <div className="kpi-label">{label}</div>
      <div className={vc}>
        {value.split(" · ").map((part, i) => (
          <span key={i}>{part}</span>
        ))}
      </div>
      {sub && <div className="kpi-sub">{sub}</div>}
    </div>
  );
});
export const Shdr = memo(function Shdr({ title, hint, noRule }: { title: ReactNode; hint?: ReactNode; noRule?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 mb-3.5">
      <h3 className="shdr-title whitespace-nowrap">
        {title}
      </h3>
      {!noRule && <div className="flex-1 h-px bg-[var(--border)]" />}
      {hint && <span className="shdr-hint">{hint}</span>}
    </div>
  );
});
// ── Shared slider control ──────────────────────────────────────────────────
export function Slider({
  label,
  value,
  set,
  min,
  max,
  step,
  color,
  fmt,
}: {
  label: ReactNode;
  value: number;
  set: (v: number) => void;
  min: number;
  max: number;
  step: number;
  color: string;
  fmt?: (v: number) => ReactNode;
}) {
  const display = fmt ? fmt(value) : value + "%";
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "nowrap" }}>
      <span style={{ fontSize: 11, color: "var(--muted)", width: 90, flexShrink: 0 }}>{label}</span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ flex: "1 1 110px", minWidth: 60, maxWidth: 220, accentColor: color }}
        onInput={(e) => set(parseFloat(e.currentTarget.value))}
      />
      <span style={{ fontSize: 13, color, fontWeight: 700, minWidth: 48, flexShrink: 0, whiteSpace: "nowrap" }}>{display}</span>
    </div>
  );
}
