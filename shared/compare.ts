// Compare markets: several markets on one chart as per cent change from the same starting day, or one market divided by another.
import type { Candle } from './types';

export interface LinePoint { time: number; value: number }
/** The first time every market has a candle, so all the lines start together. Null if any market is empty. */
export function commonStart(list: Candle[][]): number | null {
  if (!list.length || list.some((c) => !c.length)) return null;
  return Math.max(...list.map((c) => c[0].time));
}
/** Per cent change of each close from the first close at or after `from`. */
export function percentSeries(candles: Candle[], from: number): LinePoint[] {
  const cut = candles.filter((c) => c.time >= from);
  if (!cut.length || !(cut[0].close > 0)) return [];
  const base = cut[0].close;
  return cut.map((c) => ({ time: c.time, value: Number((((c.close - base) / base) * 100).toFixed(3)) }));
}
/** a divided by b, on the candles both have. Rising = a is doing better than b. */
export function ratioSeries(a: Candle[], b: Candle[]): LinePoint[] {
  const other = new Map(b.map((c) => [c.time, c.close]));
  const out: LinePoint[] = [];
  for (const c of a) { const d = other.get(c.time); if (d && d > 0) out.push({ time: c.time, value: Number((c.close / d).toPrecision(8)) }); }
  return out;
}
/** Daily candles from different sources can be stamped at different hours of the same day; this lines them up by day (or by week for W). */
export function alignDays(candles: Candle[], tf: string): Candle[] {
  if (tf !== 'D' && tf !== 'W') return candles;
  const out = new Map<number, Candle>();
  for (const c of candles) { const d = new Date(c.time * 1000), day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000 + (d.getUTCHours() >= 20 ? 86400 : 0); const t = tf === 'W' ? day - ((new Date(day * 1000).getUTCDay() + 6) % 7) * 86400 : day; out.set(t, { ...c, time: t }); }
  return [...out.values()].sort((x, y) => x.time - y.time);
}
