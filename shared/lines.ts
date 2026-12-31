import type { Drawing, DrawingType } from './types';
import { TF_SECONDS } from './timeframes';
import { TOOL } from './drawtools';
import type { Tf } from './types';

/** Where a moment falls when candles are counted one by one, as a chart does: nights and weekends take no room. Between and beyond candles it goes by time. */
export function candleIndex(times: number[], tf: Tf, time: number): number | null {
  const n = times.length, s = TF_SECONDS[tf]; if (!n) return null;
  if (time <= times[0]) return (time - times[0]) / s;
  if (time >= times[n - 1]) return n - 1 + (time - times[n - 1]) / s;
  let lo = 0, hi = n - 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (times[m] <= time) lo = m; else hi = m - 1; }
  return lo + Math.min(1, (time - times[lo]) / (times[lo + 1] - times[lo]));
}

export interface LineView {
  /** the chart uses the per-cent (log) scale, on which a straight line is not a straight line in price */ log?: boolean;
  /** candle times of the timeframe the line was drawn on, and that timeframe. Without them the line is worked out by the clock. */ times?: number[]; tf?: Tf;
}
/** Tools an alert can be set on: price can touch them. */
export const TOUCHABLE: DrawingType[] = ['hline', 'trend', 'ray', 'channel', 'extended', 'info', 'angle', 'arrow', 'hray', 'cross', 'fib', 'fibext', 'fibchan'];
/** Channels and fibs have a "Carry on right" switch. A channel and a retracement carry on unless told not to; the other two stop unless told to. */
export const RUNS: Partial<Record<DrawingType, boolean>> = { channel: true, fib: true, fibext: false, fibchan: false };
export const runsOn = (d: Pick<Drawing, 'type' | 'run'>) => d.run ?? RUNS[d.type] ?? false;

/** A sloping line's height at a moment, with no thought for where it starts or stops. Heights are prices, or their logs on the per-cent scale, as on the chart. */
function slopeAt(d: Drawing, time: number, v: LineView): number | null {
  const [a, b] = d.points, h = (p: number) => (v.log && a.price > 0 && b.price > 0 ? Math.log(p) : p);
  if (b.time === a.time) return null;
  let part = (time - a.time) / (b.time - a.time);
  if (v.times?.length && v.tf) {
    const s = TF_SECONDS[v.tf], last = v.times[v.times.length - 1], at = (t: number) => candleIndex(v.times!, v.tf!, t)!;
    const now = time > last + 2 * s ? v.times.length : at(time), ia = at(a.time), ib = at(b.time); // the market has been shut: the next candle comes straight after the last one
    if (ib !== ia) part = (now - ia) / (ib - ia);
  }
  return h(a.price) + (h(b.price) - h(a.price)) * part;
}

/** Every price on a drawing that can be touched at a moment, for line-touch alerts: the same places the chart draws them. A channel has two sides, and a fib one for each level. */
export function linesAt(d: Drawing, time: number, v: LineView = {}): { price: number; name?: string }[] {
  const P = d.points, a = P[0], b = P[1], c = P[2], one = (price: number) => [{ price }];
  if (d.type === 'hline' || d.type === 'cross') return one(a.price);
  if (d.type === 'hray') return time >= a.time ? one(a.price) : [];
  if (!TOUCHABLE.includes(d.type) || P.length < 2) return [];
  const times = P.map((p) => p.time), pc = (f: number) => `${Number((f * 100).toFixed(1))}%`, levels = d.levels ?? TOOL[d.type]?.levels ?? [];
  if (d.type === 'fib') return time < Math.min(...times) || (!runsOn(d) && time > Math.max(...times)) ? [] : levels.map((f) => ({ price: b.price + (a.price - b.price) * f, name: pc(f) }));
  if (d.type === 'fibext') return !c || time < Math.min(b.time, c.time) || (!runsOn(d) && time > Math.max(b.time, c.time)) ? [] : levels.map((f) => ({ price: c.price + (b.price - a.price) * f, name: pc(f) }));
  const y = slopeAt(d, time, v); if (y === null) return [];
  const forever = d.type === 'extended', on = d.type === 'ray' || runsOn(d);
  if (!forever && time < Math.min(a.time, b.time)) return [];
  if (!forever && !on && time > Math.max(a.time, b.time)) return [];
  const log = !!v.log && a.price > 0 && b.price > 0, price = (h: number) => (log ? Math.exp(h) : h);
  if ((d.type !== 'channel' && d.type !== 'fibchan') || !c) return one(price(y));
  const under = slopeAt(d, c.time, v); if (under === null || (log && !(c.price > 0))) return one(price(y));
  const wide = (log ? Math.log(c.price) : c.price) - under;
  return d.type === 'channel' ? [{ price: price(y) }, { price: price(y + wide) }] : levels.map((f) => ({ price: price(y + wide * f), name: pc(f) }));
}
/** The first of those prices, or null when the drawing does not reach that moment. */
export function lineValueAt(d: Drawing, time: number, v: LineView = {}): number | null { return linesAt(d, time, v)[0]?.price ?? null; }
/** The first line price ran into on its way from one price to the next. */
export function touched<T extends { price: number }>(lines: T[], from: number, to: number): T | undefined {
  return lines.filter((l) => l.price === to || (from < l.price && to >= l.price) || (from > l.price && to <= l.price)).sort((x, y) => Math.abs(x.price - from) - Math.abs(y.price - from))[0];
}
