import type { Drawing, DrawingType } from './types';
import { TF_SECONDS } from './timeframes';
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
export const TOUCHABLE: DrawingType[] = ['hline', 'trend', 'ray', 'channel', 'extended', 'info', 'angle', 'arrow', 'hray', 'cross'];
/** Price of a line drawing at a moment in time (for line-touch alerts): the same place the chart draws it. */
export function lineValueAt(d: Drawing, time: number, v: LineView = {}): number | null {
  if (d.type === 'hline' || d.type === 'cross') return d.points[0].price;
  if (d.type === 'hray') return time >= d.points[0].time ? d.points[0].price : null;
  const ends = d.type === 'trend' || d.type === 'info' || d.type === 'angle' || d.type === 'arrow'; // stops at its second point
  if ((ends || d.type === 'ray' || d.type === 'channel' || d.type === 'extended') && d.points.length >= 2) {
    const [a, b] = d.points;
    if (b.time === a.time) return null;
    if (d.type !== 'extended' && time < Math.min(a.time, b.time)) return null;
    if (ends && time > Math.max(a.time, b.time)) return null;
    let part = (time - a.time) / (b.time - a.time);
    if (v.times?.length && v.tf) {
      const s = TF_SECONDS[v.tf], last = v.times[v.times.length - 1], at = (t: number) => candleIndex(v.times!, v.tf!, t)!;
      const now = time > last + 2 * s ? v.times.length : at(time), ia = at(a.time), ib = at(b.time); // the market has been shut: the next candle comes straight after the last one
      if (ib !== ia) part = (now - ia) / (ib - ia);
    }
    if (v.log && a.price > 0 && b.price > 0) return a.price * (b.price / a.price) ** part;
    return a.price + (b.price - a.price) * part;
  }
  return null;
}
