// Real prices for the beginners' course, kept with the app so every lesson looks the same for everyone. Made by scripts/course-data.mjs.
import raw from './coursedata.json';
import type { Candle } from './types';

interface Pack { from: number; step: number; scale: number; v: number[]; /** days after `from`, for a market that shuts at weekends */ at?: number[] }
export type MarketId = 'btc' | 'eth' | 'eur' | 'btcHour' | 'eurNews' | 'btcDay';
export const ABOUT: Record<MarketId, { name: string; bar: string; digits: number }> = {
  btc: { name: 'Bitcoin in US dollars', bar: 'Daily', digits: 0 }, eth: { name: 'Ether in US dollars', bar: 'Daily', digits: 1 }, eur: { name: 'EUR/USD', bar: 'Daily', digits: 4 },
  btcHour: { name: 'Bitcoin in US dollars', bar: '1 hour', digits: 0 }, eurNews: { name: 'EUR/USD', bar: '15 minutes', digits: 4 }, btcDay: { name: 'Bitcoin in US dollars', bar: '15 minutes', digits: 0 },
};
const read: Partial<Record<MarketId, Candle[]>> = {};
export function market(id: MarketId): Candle[] {
  return (read[id] ??= (() => { const p = raw[id] as Pack, n = (i: number) => p.v[i] / p.scale; return Array.from({ length: p.v.length / 5 }, (_, i) => ({ time: p.from + (p.at ? p.at[i] : i) * p.step, open: n(i * 5), high: n(i * 5 + 1), low: n(i * 5 + 2), close: n(i * 5 + 3), volume: p.v[i * 5 + 4] })); })());
}
export const day = (s: string) => Date.parse(`${s.length > 10 ? s : `${s}T00:00`}Z`) / 1000;
/** The candles from one date to another, both included. */
export const between = (id: MarketId, from: string, to: string) => { const a = day(from), b = day(to); return market(id).filter((c) => c.time >= a && c.time <= b); };
/** Smaller candles joined into bigger ones, lined up with the clock. */
export function joined(k: Candle[], step: number): Candle[] {
  const out: Candle[] = []; for (const c of k) { const t = Math.floor(c.time / step) * step, b = out[out.length - 1]; if (b && b.time === t) { b.high = Math.max(b.high, c.high); b.low = Math.min(b.low, c.low); b.close = c.close; b.volume += c.volume; } else out.push({ ...c, time: t }); } return out;
}
/** Swiss francs for one euro: the European Central Bank's official rate, set once each working day. */
export const FRANC = (raw.chf as [string, number][]).map(([d, v]) => ({ time: day(d), v }));
/** Australian share prices, one average for each month (OECD index, 2015 = 100). Dividends are not in it. */
export const SHARES = (raw.asx as [string, number][]).map(([d, v]) => ({ time: day(`${d}-01`), v }));
