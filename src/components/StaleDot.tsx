import type { Position } from '../types';
import { priceFreshness } from '../lib/prices';

// Amber dot next to a price that is not live.
export function StaleDot({ p }: { p: Pick<Position, 'cvSource' | 'cvAsOf'> }) {
  const f = priceFreshness(p);
  if (f.live) return null;
  return (
    <span
      title={f.title}
      aria-label={f.title}
      style={{ color: "var(--gold)", marginLeft: 4, cursor: "help", fontSize: 12 }}
    >
      ●
    </span>
  );
}
