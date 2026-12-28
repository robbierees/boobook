import type { Drawing } from './types';

/** Price of a line drawing at a moment in time (for line-touch alerts). */
export function lineValueAt(d: Drawing, time: number): number | null {
  if (d.type === 'hline') return d.points[0].price;
  if ((d.type === 'trend' || d.type === 'ray' || d.type === 'channel') && d.points.length >= 2) {
    const [a, b] = d.points;
    if (b.time === a.time) return null;
    if (time < Math.min(a.time, b.time)) return null;
    if (d.type === 'trend' && time > Math.max(a.time, b.time)) return null;
    return a.price + ((b.price - a.price) * (time - a.time)) / (b.time - a.time);
  }
  return null;
}
