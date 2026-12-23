import type { Config, Position } from '../types';
import { useState, useMemo, memo } from 'react';
import type { ReactElement } from 'react';
import { cx, fn } from '../lib/fifo';
import { CHART_PALETTE } from '../lib/portfolio';

export const DonutChart = memo(function DonutChart({
  pos,
  compact = false,
  half = false,
}: {
  pos: Position[];
  cfg?: Config;
  compact?: boolean;
  half?: boolean;
}) {
  const SIZE = 340,
    CX = 170,
    CY = 170,
    RO = 130,
    RI = 82;
  const [hov, setHov] = useState<string | null>(null);
  const slices = useMemo(() => {
    const tv = pos.reduce((s, p) => s + cx(p).val, 0);
    const items = [...pos]
      .map((p) => ({ ...p, val: cx(p).val, pct: cx(p).val / (tv || 1) }))
      .sort((a, b) => b.val - a.val);
    // colour palette cycling
    const PAL = CHART_PALETTE;
    let angle = 0;
    return items.map((p, i) => {
      const a = p.pct * 360;
      const start = angle;
      angle += a;
      return { ...p, startAngle: start, sweepAngle: a, color: PAL[i % PAL.length] };
    });
  }, [pos]);
  // Uses shared top-level svgArc utility
  function labelPos(startDeg: number, sweepDeg: number, r: number) {
    const mid = ((startDeg + sweepDeg / 2) * Math.PI) / 180;
    return { x: CX_A + r * Math.cos(mid), y: CY_A + r * Math.sin(mid) };
  }
  const hovSlice = hov != null ? slices.find((s) => s.t === hov) : null;
  const SIZE_ACTUAL = compact ? 220 : half ? 290 : SIZE;
  const CX_A = compact ? 110 : half ? 145 : CX;
  const CY_A = compact ? 110 : half ? 145 : CY;
  const RO_A = compact ? 84 : half ? 109 : RO;
  const RI_A = compact ? 52 : half ? 69 : RI;
  // The Dashboard (half) donut sits in a centring box; elsewhere the svg is placed directly.
  const wrapHalf = (el: ReactElement) =>
    half ? <div style={{ display: "flex", justifyContent: "center", width: "100%" }}>{el}</div> : el;
  return (
    <div
      className={half ? "donut-half" : undefined}
      style={
        half
          ? { display: "flex", justifyContent: "center", alignItems: "center" }
          : compact
            ? { display: "flex", gap: 32, alignItems: "center", flexWrap: "wrap", flex: 1 }
            : { display: "flex", flexDirection: "column", alignItems: "center", gap: 20 }
      }
    >
      {wrapHalf(
        <svg
          viewBox={`0 0 ${SIZE_ACTUAL} ${SIZE_ACTUAL}`}
          overflow="visible"
          style={
            compact
              ? {
                  flexShrink: 0,
                  filter: "drop-shadow(0 4px 24px rgba(0,0,0,.4))",
                  width: SIZE_ACTUAL,
                  height: SIZE_ACTUAL,
                }
              : half
                ? // Dashboard donut: drawn at 290 units, shown up to 100px larger (scales with the column).
                  {
                    filter: "drop-shadow(0 4px 24px rgba(0,0,0,.4))",
                    width: "100%",
                    maxWidth: SIZE_ACTUAL + 100,
                    height: "auto",
                  }
                : {
                    filter: "drop-shadow(0 4px 24px rgba(0,0,0,.4))",
                    width: "100%",
                    maxWidth: SIZE_ACTUAL,
                    height: "auto",
                  }
          }
        >
          {
            // slices
            slices.map((s) => {
              const isHov = hov === s.t;
              const GAP = 0.6;
              const sweep = Math.max(s.sweepAngle - GAP, 0.1);
              const ro = isHov ? RO_A + 8 : RO_A;
              const ri = RI_A;
              // build donut path
              const sr = ((s.startAngle + GAP / 2) * Math.PI) / 180;
              const er = ((s.startAngle + GAP / 2 + sweep) * Math.PI) / 180;
              const large = sweep > 180 ? 1 : 0;
              const x1 = CX_A + ro * Math.cos(sr),
                y1 = CY_A + ro * Math.sin(sr);
              const x2 = CX_A + ro * Math.cos(er),
                y2 = CY_A + ro * Math.sin(er);
              const x3 = CX_A + ri * Math.cos(er),
                y3 = CY_A + ri * Math.sin(er);
              const x4 = CX_A + ri * Math.cos(sr),
                y4 = CY_A + ri * Math.sin(sr);
              const path = `M${x1} ${y1} A${ro} ${ro} 0 ${large} 1 ${x2} ${y2} L${x3} ${y3} A${ri} ${ri} 0 ${large} 0 ${x4} ${y4} Z`;
              return (
                <path
                  key={s.t}
                  d={path}
                  fill={s.color}
                  opacity={hov && hov !== s.t ? 0.45 : 1}
                  style={{ cursor: "pointer", transition: "opacity .15s, transform .15s" }}
                  onMouseEnter={() => setHov(s.t)}
                  onMouseLeave={() => setHov(null)}
                />
              );
            })
          }
          {
            // outer labels for bigger slices
            !compact &&
              slices
                .filter((s) => s.sweepAngle > 7)
                .map((s) => {
                  const lp = labelPos(s.startAngle, s.sweepAngle, RO_A + 22);
                  const anchor = lp.x > CX ? "start" : "end";
                  return (
                    <text
                      key={"l" + s.t}
                      x={lp.x}
                      y={lp.y}
                      textAnchor={anchor}
                      dominantBaseline="middle"
                      fontSize={11}
                      fill="var(--muted)"
                      fontWeight={600}
                    >
                      {s.t}
                    </text>
                  );
                })
          }
          <text
            x={CX_A}
            y={CY_A - 14}
            textAnchor="middle"
            fontSize={hovSlice ? 22 : 28}
            fontFamily="var(--sans)"
            fontWeight={800}
            fill={hovSlice ? hovSlice.color : "var(--text)"}
          >
            {hovSlice ? (hovSlice.pct * 100).toFixed(1).replace(".", ",") + "%" : pos.length}
          </text>
          <text x={CX_A} y={CY_A + 12} textAnchor="middle" fontSize={10} fill="var(--muted)">
            {hovSlice ? hovSlice.t : "posições"}
          </text>
          {hovSlice && (
            <text x={CX_A} y={CY_A + 28} textAnchor="middle" fontSize={9} fill="var(--muted)">
              {(hovSlice.cat === "USD" ? "$" : "€") + fn(hovSlice.val)}
            </text>
          )}
        </svg>,
      )}
      {
        // legend — compact: columns to the right; half (Dashboard): no legend, the donut labels are enough;
        // normal: 4 cols below
        !half && (
          <div
            style={
              compact
                ? {
                    display: "grid",
                    gridTemplateColumns: "repeat(auto-fill,minmax(140px,1fr))",
                    gap: "12px 20px",
                    flex: "1 1 260px",
                    minWidth: 0,
                    alignContent: "center",
                  }
                : half
                  ? {
                      display: "grid",
                      gridTemplateColumns: "repeat(2,1fr)",
                      gap: "6px 18px",
                      alignContent: "start",
                    }
                  : {
                      display: "grid",
                      gridTemplateColumns: "repeat(4,1fr)",
                      gap: "6px 24px",
                      width: "100%",
                      alignContent: "start",
                    }
            }
          >
            {slices.map((s) => (
              <div
                key={s.t}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 6,
                  cursor: "pointer",
                  opacity: hov && hov !== s.t ? 0.4 : 1,
                  transition: "opacity .15s",
                }}
                onMouseEnter={() => setHov(s.t)}
                onMouseLeave={() => setHov(null)}
              >
                <div style={{ width: 10, height: 10, borderRadius: 6, background: s.color, flexShrink: 0 }} />
                <span style={{ fontSize: 13, color: "var(--muted)", whiteSpace: "nowrap" }}>
                  {s.t}{" "}
                  <span style={{ color: s.color, fontWeight: 700 }}>{(s.pct * 100).toFixed(1).replace(".", ",") + "%"}</span>
                </span>
              </div>
            ))}
          </div>
        )
      }
    </div>
  );
});
