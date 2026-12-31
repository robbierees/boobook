// The buy/sell plan drawn on a chart: how it opens out, how it behaves when a line is dragged, and what price is doing to it.
// Plain sums. Nothing here talks to the broker.
import type { Candle, Drawing, Point } from './types';

export type Side = 'long' | 'short';
export type PlanPart = 'entry' | 'stop' | 'target' | 'all';
export const PARTS: PlanPart[] = ['entry', 'stop', 'target'];

const round = (v: number, digits: number) => Number(v.toFixed(digits));
/** The closest a stop or a target may be dragged to the entry: a line never crosses to the wrong side. */
const least = (digits: number) => 2 * 10 ** -digits;
const avgRange = (candles: Candle[], n = 15) => { const c = candles.slice(-n); return c.length ? c.reduce((a, x) => a + (x.high - x.low), 0) / c.length : 0; };

/** The ordinary distance for a first stop: one and a half average candles. */
export const usualGap = (candles: Candle[], price: number): number => Math.max(avgRange(candles) * 1.5, price * 0.0005);

/** A finished plan from one price: a usual stop, and a target at twice the risk. */
export function newPlan(side: Side, price: number, time: number, candles: Candle[], tfSeconds: number, digits: number): Point[] {
  const gap = Math.max(usualGap(candles, price), least(digits)), dir = side === 'long' ? 1 : -1, right = time + 25 * tfSeconds;
  return [{ time, price: round(price, digits) }, { time: right, price: round(price - dir * gap, digits) }, { time: right, price: round(price + dir * gap * 2, digits) }];
}

/**
 * Moves one line of a plan to a new price. Moving the stop or the entry keeps the target at the same multiple of the risk;
 * moving the target moves nothing else.
 */
export function movePart(side: Side, points: Point[], part: PlanPart, price: number, digits: number): Point[] {
  const [e, s, t] = points, dir = side === 'long' ? 1 : -1, min = least(digits), risk = (e.price - s.price) * dir, rr = risk > 0 ? Math.max(0, ((t.price - e.price) * dir) / risk) : 2;
  const at = (p: Point, v: number): Point => ({ ...p, price: round(v, digits) }), side1 = (v: number) => (dir > 0 ? Math.min(v, e.price - min) : Math.max(v, e.price + min));
  if (!(price > 0)) return points;
  if (part === 'stop') { const v = side1(price), r = (e.price - v) * dir; return [e, at(s, v), at(t, e.price + dir * Math.max(min, r * rr))]; }
  if (part === 'entry') { const v = dir > 0 ? Math.max(price, s.price + min) : Math.min(price, s.price - min), r = (v - s.price) * dir; return [at(e, v), s, at(t, v + dir * Math.max(min, r * rr))]; }
  if (part === 'target') return [e, s, at(t, dir > 0 ? Math.max(price, e.price + min) : Math.min(price, e.price - min))];
  const move = price - e.price; return [at(e, price), at(s, s.price + move), at(t, t.price + move)];
}
/** Puts the target at so many times the risk. */
export function setMultiple(side: Side, points: Point[], times: number, digits: number): Point[] {
  return movePart(side, points, 'target', points[0].price + (points[0].price - points[1].price) * times, digits);
}
/** Swaps a buy for a sell or back, keeping the same distances. */
export const flip = (d: Pick<Drawing, 'type' | 'points'>): Pick<Drawing, 'type' | 'points'> => ({ type: d.type === 'long' ? 'short' : 'long', points: d.points.map((p, i) => (i ? { ...p, price: 2 * d.points[0].price - p.price } : p)) });

/** The last turning low under a buy (or turning high over a sell), with a little room beyond it. Null when there is none on this side of the entry. */
export function swingStop(side: Side, entry: number, candles: Candle[], digits: number): number | null {
  const c = candles.slice(-80), room = avgRange(candles) * 0.1, dir = side === 'long' ? 1 : -1, v = (x: Candle) => (dir > 0 ? x.low : -x.high);
  for (let i = c.length - 3; i >= 2; i--) {
    if (!(v(c[i]) < v(c[i - 1]) && v(c[i]) <= v(c[i - 2]) && v(c[i]) < v(c[i + 1]) && v(c[i]) <= v(c[i + 2]))) continue;
    const level = dir > 0 ? c[i].low : c[i].high;
    if (c.slice(i + 1).some((x) => (dir > 0 ? x.low < level : x.high > level))) continue; // already broken since: it protects nothing
    const stop = round(level - dir * room, digits); if ((entry - stop) * dir >= least(digits)) return stop;
  }
  return null;
}

export type PlanNow = { kind: 'now' | 'waits' | 'past-stop' | 'past-target'; /** which way price has to go to reach the entry */ way?: 'rise' | 'fall'; away: number };
/** What the live price means for the plan. Near the entry (a twentieth of the risk) counts as there. */
export function planNow(side: Side, points: Point[], price: number): PlanNow {
  const [e, s, t] = points.map((p) => p.price), dir = side === 'long' ? 1 : -1, away = Math.abs(price - e), risk = Math.abs(e - s);
  if ((price - s) * dir <= 0) return { kind: 'past-stop', away }; if ((price - t) * dir >= 0) return { kind: 'past-target', way: dir > 0 ? 'fall' : 'rise', away };
  return away <= risk * 0.05 ? { kind: 'now', away } : { kind: 'waits', way: e > price ? 'rise' : 'fall', away };
}

/** A size in words: units, and lots when the broker says how big a lot is. */
export function sizeWords(size: number, lot?: number): string {
  const n = (x: number, d = 2) => x.toLocaleString('en-AU', { maximumFractionDigits: d }), units = `${n(size)} unit${size === 1 ? '' : 's'}`;
  return lot && lot > 0 && lot !== 1 ? `${n(size / lot, 3)} lot${size / lot === 1 ? '' : 's'} (${units})` : units;
}
