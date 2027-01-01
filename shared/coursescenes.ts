// The real charts behind each lesson: which market, which dates, and what is pointed out. Every number written on them is worked out here from the prices.
import { between, day, FRANC, joined, market, SHARES, type MarketId } from './coursedata';
import { atr, ema, rsi, sma } from './indicators/math';
import type { Candle } from './types';

export type Tone = 'good' | 'bad' | 'key';
export interface Mark { i: number; at: number; t: string; where?: 'above' | 'below' | 'right' | 'left'; tone?: Tone }
export interface Level { at: number; t: string; tone?: Tone; /** write the name at the right-hand end */ right?: boolean }
export interface Band { lo: number; hi: number; t: string; tone: Tone }
export interface Over { v: number[]; name: string; color: string; fill?: number[] }
export interface Pane { name: string; lines: { v: number[]; color: string; name: string }[]; bars?: number[]; guides?: number[]; lo?: number; hi?: number; digits?: number; /** shade where the first line is beyond the guides */ shade?: boolean }
export interface Scene { id: MarketId; k: Candle[]; marks?: Mark[]; lines?: Level[]; bands?: Band[]; over?: Over[]; pane?: Pane; bar?: string }

export const BLUE = '#4d8dff', GOLD = '#ffb020', VIOLET = '#c58bff';
export const pc = (a: number, b: number) => 100 * (b / a - 1);
export const pct = (n: number, d = 0) => `${n > 0 ? '+' : n < 0 ? '-' : ''}${Math.abs(n).toFixed(d)}%`;
const at = (k: Candle[], d: string) => k.findIndex((c) => c.time === day(d)), best = (k: Candle[], a: number, b: number, f: (c: Candle) => number) => { let m = a; for (let i = a; i <= b; i++) if (f(k[i]) > f(k[m])) m = i; return m; };
const top = (k: Candle[], a: number, b: number) => best(k, a, b, (c) => c.high), low = (k: Candle[], a: number, b: number) => best(k, a, b, (c) => -c.low);
/** A stretch of one market with an indicator already warmed up on the days before it. */
export function warm(id: MarketId, from: string, to: string, f: (k: Candle[]) => number[][]): { k: Candle[]; v: number[][] } {
  const all = market(id), a = all.findIndex((c) => c.time >= day(from)), z = all.findIndex((c) => c.time > day(to)), end = z < 0 ? all.length : z; return { k: all.slice(a, end), v: f(all.slice(0, end)).map((x) => x.slice(a)) };
}
export const closes = (k: Candle[]) => k.map((c) => c.close);
export function macdOf(c: number[]): { line: number[]; signal: number[]; bars: number[] } {
  const a = ema(c, 12), b = ema(c, 26), line = a.map((x, i) => x - b[i]), s = ema(line.slice(25), 9), signal = [...Array<number>(25).fill(NaN), ...s]; return { line, signal, bars: line.map((x, i) => x - signal[i]) };
}
export function bandsOf(c: number[], n = 20, w = 2): { mid: number[]; hi: number[]; lo: number[] } {
  const mid = sma(c, n), sd = mid.map((m, i) => (i < n - 1 ? NaN : Math.sqrt(c.slice(i - n + 1, i + 1).reduce((s, x) => s + (x - m) ** 2, 0) / n))); return { mid, hi: mid.map((m, i) => m + w * sd[i]), lo: mid.map((m, i) => m - w * sd[i]) };
}
/** The day's average price so far, counting each candle by how much traded in it. */
export function vwapOf(k: Candle[]): number[] { let p = 0, v = 0; return k.map((c) => { p += ((c.high + c.low + c.close) / 3) * c.volume; v += c.volume; return v ? p / v : c.close; }); }

const made = (f: () => Scene) => { let s: Scene | null = null; return () => (s ??= f()); };
export const SCENES = {
  deal: made(() => { const k = between('eur', '2022-10-28', '2023-02-06'), a = at(k, '2022-11-04'), z = top(k, a, k.length - 1), p = k[a].open, q = k[z].close; return { id: 'eur', k, lines: [{ at: p, t: '' }], marks: [{ i: a, at: k[a].low, t: `Start: ${p.toFixed(4)}`, where: 'below' }, { i: z, at: k[z].high, t: `Finish: ${q.toFixed(4)}, ${pct(pc(p, q), 1)}`, tone: 'good' }] }; }),
  feelings: made(() => { const k = between('btc', '2021-01-25', '2021-12-20'), a = top(k, 0, 110), b = low(k, a, 200), c = top(k, b, k.length - 1); return { id: 'btc', k, marks: [{ i: a, at: k[a].high, t: 'New record. Everyone is talking about it' }, { i: b, at: k[b].low, t: `${pct(pc(k[a].high, k[b].low))} in ${Math.round((k[b].time - k[a].time) / 604800)} weeks. Many gave up here`, where: 'below', tone: 'bad' }, { i: c, at: k[c].high, t: 'Another record', tone: 'good' }] }; }),
  winners: made(() => { const k = between('btc', '2020-09-20', '2021-01-08'), a = at(k, '2020-10-08'), p = k[a].close, s = k.findIndex((c, i) => i > a && c.close >= p * 1.1), z = k.length - 1; return { id: 'btc', k, marks: [{ i: a, at: k[a].low, t: 'Bought', where: 'below' }, { i: s, at: k[s].high, t: `Sold for a quick ${pct(pc(p, k[s].close))}` }, { i: z, at: k[z].high, t: `Left alone: ${pct(pc(p, k[z].close))}`, where: 'left', tone: 'good' }] }; }),
  up: made(() => ({ id: 'btc', k: between('btc', '2020-09-27', '2020-12-05') })), down: made(() => ({ id: 'eur', k: between('eur', '2023-07-19', '2023-09-26') })), side: made(() => ({ id: 'btc', k: between('btc', '2020-05-03', '2020-07-18') })),
  levels: made(() => { const k = between('btc', '2020-05-01', '2020-07-25'); return { id: 'btc', k, bands: [{ lo: 9900, hi: 10250, t: 'Resistance', tone: 'bad' }, { lo: 8600, hi: 8900, t: 'Support', tone: 'good' }] }; }),
  both: made(() => { const k = between('eur', '2022-09-12', '2023-03-10'), a = low(k, 0, 20), b = top(k, a, k.length - 1), c = low(k, b, k.length - 1); return { id: 'eur', k, marks: [{ i: a, at: k[a].low, t: 'Buy', where: 'below' }, { i: b, at: k[b].high, t: `Price rose ${pc(k[a].low, k[b].high).toFixed(1)}%: a buyer gains` }, { i: c, at: k[c].low, t: `Then fell ${Math.abs(pc(k[b].high, k[c].low)).toFixed(1)}%: a seller gains`, where: 'below' }] }; }),
  stop: made(() => { const k = between('btc', '2018-05-28', '2018-08-04'), a = at(k, '2018-07-02'); return { id: 'btc', k, bands: [{ lo: 5750, hi: 6150, t: 'Support', tone: 'good' }], lines: [{ at: 5600, t: 'Stop: below support, where the idea is wrong', tone: 'bad' }], marks: [{ i: a, at: k[a].high, t: 'Buy: support held' }] }; }),
  news: made(() => { const k = between('eurNews', '2022-11-10T08:00', '2022-11-10T18:00'), a = at(k, '2022-11-10T13:30'), z = k.slice(a, a + 4); return { id: 'eurNews', k, marks: [{ i: a, at: k[a].low, t: `US inflation is released. ${pct(pc(k[a].open, z[3].close), 1)} in an hour`, where: 'right', tone: 'key' }] }; }),
  join: made(() => { const w = warm('btc', '2020-09-20', '2021-06-30', (x) => [trail(x, 20)]), k = w.k, a = k.findIndex((c, i) => i > 15 && c.close > Math.max(...k.slice(i - 20 < 0 ? 0 : i - 20, i).map((x) => x.high))), z = k.findIndex((c, i) => i > a && c.low < w.v[0][i]), e = z < 0 ? k.length - 1 : z; return { id: 'btc', k: k.slice(0, e + 4), over: [{ v: w.v[0].slice(0, e + 1).map((x, i) => (i < a ? NaN : x)), name: 'Stop: lowest price of the last 20 days', color: '#ff5c6c' }], marks: [{ i: a, at: k[a].low, t: 'Buy: a new 20-day high', where: 'below' }, { i: e, at: k[e].high, t: z < 0 ? 'Still in' : `Out: ${pct(pc(k[a].close, Math.min(k[e].open, w.v[0][e])))}`, tone: 'good' }] }; }),
  five: made(() => { const k = between('eur', '2022-11-20', '2023-01-24'), b = at(k, '2023-01-06'), t = top(k, 0, b), l = low(k, t, b); return { id: 'eur', k: k.slice(0, b + 3), bands: [{ lo: k[l].low, hi: k[l].low * 1.006, t: '2  Support', tone: 'good' }], lines: [{ at: k[t].high, t: '4  Target: the last high', tone: 'good' }, { at: k[l].low * 0.995, t: '3  Stop: wrong below here', tone: 'bad' }], marks: [{ i: 16, at: k[16].high, t: '1  Going up' }] }; }),
  average: made(() => { const w = warm('btc', '2023-09-01', '2024-04-10', (x) => [sma(closes(x), 20), sma(closes(x), 50)]); return { id: 'btc', k: w.k, over: [{ v: w.v[0], name: '20-day average', color: BLUE }, { v: w.v[1], name: '50-day average', color: GOLD }] }; }),
  rsi: made(() => { const w = warm('btc', '2023-06-15', '2023-10-20', (x) => [rsi(closes(x), 14)]); return { id: 'btc', k: w.k, pane: { name: 'RSI 14', lines: [{ v: w.v[0], color: VIOLET, name: 'RSI' }], guides: [30, 70], lo: 10, hi: 90, digits: 0, shade: true } }; }),
  macd: made(() => { const w = warm('eur', '2024-04-01', '2024-10-31', (x) => { const m = macdOf(closes(x)); return [m.line, m.signal, m.bars]; }); return { id: 'eur', k: w.k, pane: { name: 'MACD 12, 26, 9', lines: [{ v: w.v[0], color: BLUE, name: 'MACD' }, { v: w.v[1], color: GOLD, name: 'Signal' }], bars: w.v[2], guides: [0], digits: 4 } }; }),
  bands: made(() => { const w = warm('btc', '2023-07-01', '2023-12-15', (x) => { const b = bandsOf(closes(x)); return [b.hi, b.lo, b.mid]; }); return { id: 'btc', k: w.k, over: [{ v: w.v[0], name: 'Bollinger Bands 20, 2', color: BLUE, fill: w.v[1] }, { v: w.v[1], name: '', color: BLUE }, { v: w.v[2], name: '', color: GOLD }] }; }),
  atr: made(() => { const w = warm('btc', '2020-01-15', '2020-06-30', (x) => [atr(x, 14).map((a, i) => (100 * a) / x[i].close)]); return { id: 'btc', k: w.k, pane: { name: 'ATR 14, as % of price', lines: [{ v: w.v[0], color: VIOLET, name: 'ATR' }], lo: 0, digits: 1 } }; }),
  volume: made(() => { const k = between('btc', '2022-10-01', '2022-12-20'); return { id: 'btc', k, pane: { name: 'Volume, bitcoin traded on Bitstamp', lines: [], bars: k.map((c) => c.volume), lo: 0, digits: 0 } }; }),
  vwap: made(() => { const k = market('btcDay'); return { id: 'btcDay', k, over: [{ v: vwapOf(k), name: 'VWAP', color: GOLD }], pane: { name: 'Volume', lines: [], bars: k.map((c) => c.volume), lo: 0, digits: 0 } }; }),
} satisfies Record<string, () => Scene>;
export type SceneId = keyof typeof SCENES;
/** The same two weeks at three speeds. */
export const ZOOM = () => { const h = market('btcHour'), end = day('2024-03-04T00:00'); return { day: joined(h, 86400), four: joined(h.filter((c) => c.time >= end - 6 * 86400), 14400), hour: h.filter((c) => c.time >= end - 86400 && c.time < end + 86400) }; };
/** Two real candles side by side: a day buyers won and a day sellers won. */
export const PAIR = () => { const k = between('btc', '2023-03-01', '2023-12-31'), nice = (c: Candle, up: boolean) => { const s = c.high - c.low, b = Math.abs(c.close - c.open), u = c.high - Math.max(c.open, c.close), d = Math.min(c.open, c.close) - c.low; return (c.close > c.open) === up && b > 0.35 * s && b < 0.6 * s && u > 0.16 * s && d > 0.16 * s; }; return [k.find((c) => nice(c, true))!, k.find((c) => nice(c, false))!]; };

/** The lowest price of the `n` days before each day, and it never moves down once it is used as a stop. */
export function trail(k: Candle[], n: number): number[] { return k.map((_, i) => (i < n ? NaN : Math.min(...k.slice(i - n, i).map((c) => c.low)))); }
/** A plain trend rule run on real days: buy a close above the last 20 days, leave when price trades below the last 10. One result in per cent for each try, before costs. */
export function trendTries(id: MarketId, inn = 20, out = 10): number[] {
  const k = market(id), r: number[] = []; let p = 0;
  for (let i = inn; i < k.length; i++) { if (p) { const s = Math.min(...k.slice(i - out, i).map((c) => c.low)); if (k[i].low < s) { r.push(pc(p, Math.min(k[i].open, s))); p = 0; } } else if (k[i].close > Math.max(...k.slice(i - inn, i).map((c) => c.high))) p = k[i].close; }
  return r;
}

// ---- the exercises ----
export type Way = 'up' | 'down' | 'side';
/** Real ten-week stretches that plainly go one way. tests/course.test.ts checks each answer by measurement. */
export const STRETCHES: { id: MarketId; from: string; way: Way }[] = [
  { id: 'btc', from: '2020-10-04', way: 'up' }, { id: 'eur', from: '2023-07-19', way: 'down' }, { id: 'btc', from: '2025-06-29', way: 'side' }, { id: 'eth', from: '2022-04-08', way: 'down' }, { id: 'eur', from: '2022-11-04', way: 'up' }, { id: 'eur', from: '2024-01-17', way: 'side' },
  { id: 'btc', from: '2017-04-09', way: 'up' }, { id: 'btc', from: '2021-11-14', way: 'down' }, { id: 'eth', from: '2024-05-03', way: 'side' }, { id: 'eur', from: '2021-09-06', way: 'down' }, { id: 'eth', from: '2023-10-13', way: 'up' }, { id: 'btc', from: '2018-04-01', way: 'side' },
  { id: 'eur', from: '2024-06-17', way: 'up' }, { id: 'eth', from: '2025-01-03', way: 'down' }, { id: 'eur', from: '2021-07-02', way: 'side' }, { id: 'btc', from: '2024-10-06', way: 'up' }, { id: 'btc', from: '2022-04-24', way: 'down' }, { id: 'eur', from: '2022-02-16', way: 'down' },
];
export const stretch = (s: (typeof STRETCHES)[number], days = 70) => { const a = day(s.from); return market(s.id).filter((c) => c.time >= a && c.time < a + days * 86400); };
/** Bitcoin in 2018: the same floor for months, and then the day it broke. */
export const FLOOR = { lo: 5750, hi: 6150 };
export const floorDays = () => ({ held: between('btc', '2018-01-20', '2018-11-12'), all: between('btc', '2018-01-20', '2018-12-16') });
/** Buying Bitcoin on the day of its 2021 record. */
export const TOP = { from: '2021-10-20', bought: '2021-11-10', to: '2022-06-18', stopPct: 8 };
export const topDays = () => between('btc', TOP.from, TOP.to);
export const ORDERS = { from: '2020-06-20', now: '2020-07-20', to: '2020-08-20' };
export type OrderKind = 'market' | 'limit' | 'stop';
/** When a buy order would have filled, on the days after it was placed, and at what price. A day that opens beyond the price fills at the open. */
export function fillOf(kind: OrderKind, price: number, next: Candle[]): { at: number; price: number } | null {
  if (kind === 'market') return { at: 0, price: next[0].open };
  const i = next.findIndex((c) => (kind === 'limit' ? c.low <= price : c.high >= price)); return i < 0 ? null : { at: i, price: kind === 'limit' ? Math.min(next[i].open, price) : Math.max(next[i].open, price) };
}
/** What happened after each time RSI went above 70 (or under 30), `n` days later. */
export function rsiAfter(id: MarketId, from: string, to: string, n = 20): { k: Candle[]; v: number[]; hits: { i: number; high: boolean; after: number }[] } {
  const all = market(id), v = rsi(closes(all), 14), a = all.findIndex((c) => c.time >= day(from)), z = all.findIndex((c) => c.time > day(to)), hits: { i: number; high: boolean; after: number }[] = [];
  for (let i = a + 1; i < z; i++) { const high = v[i] > 70 && v[i - 1] <= 70, lowly = v[i] < 30 && v[i - 1] >= 30; if ((high || lowly) && all[i + n]) hits.push({ i: i - a, high, after: pc(all[i].close, all[i + n].close) }); } return { k: all.slice(a, z), v: v.slice(a, z), hits };
}
/** Following every MACD cross in a stretch: in when it crosses above its signal, out when it crosses back. Results in per cent, before costs. */
export function macdTries(id: MarketId, from: string, to: string): { k: Candle[]; line: number[]; signal: number[]; bars: number[]; tries: { a: number; z: number; pct: number }[] } {
  const w = warm(id, from, to, (x) => { const m = macdOf(closes(x)); return [m.line, m.signal, m.bars]; }), [line, signal, bars] = w.v, tries: { a: number; z: number; pct: number }[] = []; let a = -1;
  for (let i = 1; i < w.k.length; i++) { if (a < 0 && bars[i] > 0 && bars[i - 1] <= 0) a = i; else if (a >= 0 && (bars[i] <= 0 || i === w.k.length - 1)) { tries.push({ a, z: i, pct: pc(w.k[a].close, w.k[i].close) }); a = -1; } } return { k: w.k, line, signal, bars, tries };
}
/** How many times price closed on the other side of its average. */
export const crossings = (k: Candle[], v: number[]) => k.reduce((n, c, i) => (i && Number.isFinite(v[i - 1]) && c.close > v[i] !== k[i - 1].close > v[i - 1] ? n + 1 : n), 0);
export const ROOM = { id: 'eur' as MarketId, from: '2022-11-01', bought: '2022-11-16', to: '2023-02-02' };
/** A real practice trade: 50 days seen, 60 to come, from any of the three daily markets. */
export function practice(seed: number): { id: MarketId; past: Candle[]; next: Candle[] } { const id = (['btc', 'eur', 'eth'] as const)[seed % 3], k = market(id), a = 20 + (Math.imul(seed, 2654435761) >>> 0) % (k.length - 140); return { id, past: k.slice(a, a + 50), next: k.slice(a + 50, a + 110) }; }

// ---- investing ----
const shareAt = (m: string) => SHARES.findIndex((x) => x.time === day(`${m}-01`));
/** Three big falls in Australian share prices, monthly average to monthly average. */
export const FALLS = [['1987', '1987-09', '1988-02'], ['2008', '2007-10', '2009-03'], ['2020', '2020-01', '2020-03']].map(([name, a, b]) => { const s = SHARES.slice(shareAt(a), shareAt(b) + 1); let hi = s[0], lo = s[0]; for (const x of s) if (x.v < lo.v) lo = x; for (const x of s) if (x.time < lo.time && x.v > hi.v) hi = x; return { name, pct: pc(hi.v, lo.v), from: hi.time, to: lo.time }; });
/** The same amount put into Australian shares each month, at real prices. Dividends, fees and tax are left out. */
export function regular(year: number, years: number, perMonth: number): { time: number; paid: number; worth: number }[] {
  const a = shareAt(`${year}-01`), out: { time: number; paid: number; worth: number }[] = []; let units = 0; for (let i = a; i < Math.min(SHARES.length, a + years * 12); i++) { units += perMonth / SHARES[i].v; out.push({ time: SHARES[i].time, paid: perMonth * (i - a + 1), worth: units * SHARES[i].v }); } return out;
}
export const francJump = () => { const i = FRANC.findIndex((x) => x.time === day('2015-01-15')); return { i, before: FRANC[i - 1].v, after: FRANC[i].v }; };
