// Free checks made by plain code before a paid AI look is spent.
//   1. One of the AI's own alerts: price touching the level is not enough. The 15-minute candle must have closed, and on the side the AI asked for.
//   2. A market that has just reached the grade: there must be clear room in front of it before the next level in the way.
import type { Candle } from './types';
import { atr } from './indicators/math';
import type { Ref } from './engine/grade';

/** How long an alert that was touched waits for its close before it is dropped, and the gap between two alert looks at one market. */
export const WAKE = { waitHours: 8, gapSeconds: 3600, roomAtr: 1 } as const;
export type Needs = 'close_above' | 'close_below' | 'candle_done';
interface WakeAlert { price?: number; note?: string; needs?: Needs; triggeredAt?: number }

/** What the AI said it is waiting for. Alerts made before it had to say are read from the first close their note names. */
export function needsOf(a: WakeAlert): Needs {
  if (a.needs) return a.needs;
  const m = /\bclos(?:e|es|ed|ing)\b(?:\s+(?:clearly|firmly|back))*\s+(above|up|below|down)\b/i.exec(a.note ?? '');
  return !m ? 'candle_done' : /above|up/i.test(m[1]) ? 'close_above' : 'close_below';
}
/** `closed` = finished 15-minute candles, oldest first. */
export function alertReady(a: WakeAlert, closed: Candle[], now: number): 'look' | 'wait' | 'drop' {
  const at = a.triggeredAt ?? 0;
  if (now - at > WAKE.waitHours * 3600) return 'drop';
  const last = closed[closed.length - 1];
  if (!last || last.time + 900 <= at) return 'wait'; // the candle that touched it has not finished
  const needs = needsOf(a), p = a.price;
  if (needs === 'candle_done' || p === undefined) return 'look';
  return (needs === 'close_above' ? last.close > p : last.close < p) ? 'look' : 'wait';
}

/** Distance from the last price to the first level in the way, in average hourly candles. Null when nothing is in the way or it cannot be measured. */
export function roomAhead(refs: Ref[], h1: Candle[], price: number, long: boolean): number | null {
  const a = atr(h1, 14), unit = a[a.length - 1]; if (!(unit > 0)) return null;
  let near = Infinity;
  for (const r of refs) {
    if (r.side !== (long ? 'resistance' : 'support') || (long ? r.top <= price : r.bottom >= price)) continue; // already through it
    near = Math.min(near, Math.max(0, long ? r.bottom - price : price - r.top) / unit);
  }
  return Number.isFinite(near) ? near : null;
}
export const hasRoom = (room: number | null | undefined) => room === null || room === undefined || room >= WAKE.roomAtr;
