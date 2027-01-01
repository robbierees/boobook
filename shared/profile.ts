// The deeper analytics: what kind of market is this one, and how do all your markets compare right now.
// Finished candles only, plain arithmetic, no AI. The same honesty rule as shared/analytics.ts: nothing under 30 cases becomes a percentage.
import type { Candle } from './types';
import { atr, sma } from './indicators/math';
import { FEW, dailyCorrelation, odds, quantile, splitDays, type Odds } from './analytics';
import { exchangeOf } from './markets';
import type { HourBar } from './hours';
import { tzOffsetSeconds } from './sessions';

const pctMoves = (d: Candle[]) => d.slice(1).map((c, i) => ({ time: c.time, pct: d[i].close > 0 ? 100 * (c.close / d[i].close - 1) : NaN })).filter((x) => Number.isFinite(x.pct));
const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
const spread = (v: number[]) => { const m = mean(v); return Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / Math.max(1, v.length - 1)); };
/** The average day (14 days) as a per cent of price, day by day. */
const dayPct = (d: Candle[]) => { const a = atr(d, 14); return d.map((c, i) => ({ time: c.time, pct: Number.isFinite(a[i]) && c.close > 0 ? (100 * a[i]) / c.close : NaN })).filter((x) => Number.isFinite(x.pct)); };
/** Share of a list that is lower than its last value, 0 to 100. Missing under 60 days. */
const rankOfLast = (v: number[]) => (v.length < 60 ? undefined : Math.round((100 * v.slice(0, -1).filter((x) => x < v[v.length - 1]).length) / (v.length - 1)));

// ---------------- one market ----------------
export interface Profile {
  days: number; from: number;
  /** how big its days are, over the last year */ vol: { line: { time: number; pct: number }[]; now: number; rank?: number; usual: number };
  /** every day's change, close to close */ moves: { n: number; bins: { from: number; to: number; n: number }[]; bad: number; good: number; worst: { time: number; pct: number }; best: { time: number; pct: number }; last: { time: number; pct: number } };
  /** what the NEXT day did after days like these, beside any day at all */ after: { name: string; now: boolean; up: Odds; any: number; differs: boolean }[];
  /** movement by weekday (0 = Sunday) and hour on the market's own clock. 1 = an average hour. */ clock?: { tz: string; /** every weekday together, 1 = an average hour */ byHour: HourBar[]; /** an average hour as a share of an average day */ base: number; hours: number[]; cells: { day: number; hour: number; x: number; n: number }[]; busiest: number; quietest: number };
}
export function profile(daily: Candle[], hourly: Candle[], tz: string): Profile | null {
  const mv = pctMoves(daily), vols = dayPct(daily); if (mv.length < 100 || vols.length < 60) return null;
  const year = vols.slice(-250), all = mv.map((m) => m.pct), by = (f: (a: number, b: number) => boolean) => mv.reduce((b, m) => (f(m.pct, b.pct) ? m : b));
  // round-numbered columns; the outer two hold everything beyond the middle 98%
  const reach = Math.max(Math.abs(quantile(all, 0.01)), Math.abs(quantile(all, 0.99))), step = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5].find((s) => reach / s <= 12) ?? 10, half = Math.ceil(reach / step), bins = Array.from({ length: half * 2 }, (_, i) => ({ from: +((i - half) * step).toFixed(4), to: +((i - half + 1) * step).toFixed(4), n: 0 }));
  for (const p of all) bins[Math.max(0, Math.min(bins.length - 1, Math.floor(p / step) + half))].n++;
  return {
    days: daily.length, from: daily[0].time, vol: { line: year, now: year[year.length - 1].pct, rank: rankOfLast(year.map((x) => x.pct)), usual: quantile(year.map((x) => x.pct), 0.5) },
    moves: { n: all.length, bins, bad: quantile(all, 0.05), good: quantile(all, 0.95), worst: by((a, b) => a < b), best: by((a, b) => a > b), last: mv[mv.length - 1] }, after: afterDays(daily), clock: clock(hourly, daily, tz),
  };
}
/** Six common kinds of day, and how often the day after closed higher. The size of a day is judged by the average day BEFORE it. */
export function afterDays(d: Candle[]): Profile['after'] {
  const a = atr(d, 14), up = (i: number) => d[i].close > d[i - 1].close, down = (i: number) => d[i].close < d[i - 1].close, begin = 21;
  const hi = (i: number) => Math.max(...d.slice(i - 20, i).map((c) => c.close)), lo = (i: number) => Math.min(...d.slice(i - 20, i).map((c) => c.close));
  const kinds: [string, (i: number) => boolean][] = [
    ['A big up day (an average day or more)', (i) => d[i].close - d[i - 1].close >= a[i - 1]], ['A big down day (an average day or more)', (i) => d[i - 1].close - d[i].close >= a[i - 1]],
    ['Three days up in a row', (i) => up(i) && up(i - 1) && up(i - 2)], ['Three days down in a row', (i) => down(i) && down(i - 1) && down(i - 2)],
    ['The highest close in 20 days', (i) => d[i].close > hi(i)], ['The lowest close in 20 days', (i) => d[i].close < lo(i)],
  ];
  if (d.length < begin + 2) return [];
  let anyUp = 0; const total = d.length - 1 - begin; for (let i = begin; i < d.length - 1; i++) if (up(i + 1)) anyUp++;
  const any = Math.round((100 * anyUp) / total);
  return kinds.map(([name, is]) => { let k = 0, n = 0; for (let i = begin; i < d.length - 1; i++) if (is(i)) { n++; if (up(i + 1)) k++; } const o = odds(k, n), p = anyUp / total; return { name, now: is(d.length - 1), up: o, any, differs: o.pct !== undefined && Math.abs(k / n - p) > 2.64 * Math.sqrt((p * (1 - p)) / n) }; }); // six checks at once, so each has to clear a higher bar (99.2%, not 95%)
}
function clock(h1: Candle[], daily: Candle[], tz: string): Profile['clock'] {
  const cells = new Map<string, number[]>(), hours = new Map<number, number[]>(), offs = new Map<number, number>();
  for (const day of splitDays(h1, daily).slice(0, -1)) for (const c of day.candles) {
    const key = Math.floor(c.time / 86400); if (!offs.has(key)) offs.set(key, tzOffsetSeconds(tz, key * 86400 + 43200));
    const t = c.time + offs.get(key)!, hour = Math.floor((((t % 86400) + 86400) % 86400) / 3600), wd = new Date(t * 1000).getUTCDay(), size = (c.high - c.low) / day.atr, id = `${wd}|${hour}`;
    (cells.get(id) ?? cells.set(id, []).get(id)!).push(size); (hours.get(hour) ?? hours.set(hour, []).get(hour)!).push(size);
  }
  const base = mean([...hours.values()].flat()), keep = [...hours].filter(([, v]) => v.length >= FEW).map(([h, v]) => ({ h, x: mean(v) })); if (keep.length < 4 || !(base > 0)) return undefined;
  const sorted = [...keep].sort((x, y) => y.x - x.x);
  return { tz, hours: keep.map((k) => k.h).sort((x, y) => x - y), cells: [...cells].filter(([, v]) => v.length >= FEW).map(([k, v]) => { const [day, hour] = k.split('|').map(Number); return { day, hour, x: mean(v) / base, n: v.length }; }), byHour: keep.map((k) => ({ hour: k.h, x: k.x / base, n: hours.get(k.h)!.length })).sort((x, y) => x.hour - y.hour), base, busiest: sorted[0].h, quietest: sorted[sorted.length - 1].h };
}

// ---------------- every market side by side ----------------
/** What is kept about a market's finished days, small enough to hold for every market a broker lists. */
export interface MarketBase {
  symbol: string; section: string; /** the last finished day */ day: number; /** an average day in price, and as per cent of price */ atr: number; size: number; /** its days are bigger now than on this share of days in the last year */ sizeRank?: number;
  /** this market's own typical 20-day change, per cent */ usual?: number; avg50?: number; avg200?: number; hi?: number; lo?: number; /** a jump that looks like a share split: its longer changes cannot be trusted */ jump?: true; /** a real day of more than 40% in the last 60 */ big?: true;
  /** the last finished closes with their day number, enough for a year and the 60 days before it */ closes: [number, number][];
}
export interface MarketRow {
  symbol: string; section: string; /** when it was last looked at */ at: number; price: number; /** the close before */ prev: number; dayPct: number; /** today's change counted in average days */ move: number;
  /** today's high to low as a share of an average day */ usedPct?: number; size: number; sizeRank?: number; r5?: number; r20?: number; r60?: number;
  /** the 20-day change counted in this market's own typical 20-day changes, so quiet and wild markets can be compared */ strength?: number;
  above50?: boolean; above200?: boolean; /** where price sits between the year's low (0) and high (100) */ place?: number; jump?: true; big?: true;
  /** 1, 3 and 12 month change, each in this market's own typical size for that long (measured before it began), capped at 3 either way */ speeds?: [number, number, number]; /** the average of the three */ trend?: number; /** all three point the same way */ agree?: true; /** the trend passed 1 within the last 5 days */ fresh?: true; /** finished days in a row on this side of its 50-day average */ held?: number;
  /** what it moved today beyond what its own market explains */ own?: Own; /** the usual gap between buying and selling, as a share of an average day (per cent), and how many readings it rests on */ cost?: number; costN?: number; /** has not traded for five days or more */ stale?: true;
}
const dayNo = (t: number) => Math.floor((t + 43200) / 86400), sig = (v: number, d = 6) => +v.toPrecision(d);
/** An overnight jump of more than 25% that lands on the kind of ratio a share split or consolidation uses. A real discovery or a crash almost never lands on one. */
const RATIOS = [1.5, 2, 2.5, 3, 4, 5, 6, 7, 8, 10, 12, 15, 20, 25, 30, 40, 50, 100];
export const splitLike = (d: Candle[]): boolean => d.slice(1).some((c, i) => { const a = d[i].close, r = a > 0 && c.open > 0 ? Math.max(a / c.open, c.open / a) : 1; return r > 1.4 && RATIOS.some((x) => Math.abs(r / x - 1) < 0.03); });
export const KEEP = 320;
export function marketBase(symbol: string, section: string, daily: Candle[]): MarketBase | null {
  if (daily.length < 30) return null;
  const last = daily[daily.length - 1], size = dayPct(daily).slice(-250).map((x) => x.pct), a = atr(daily, 14), closes = daily.map((c) => c.close), avg = (n: number) => (closes.length >= n ? sig(sma(closes, n)[closes.length - 1], 8) : undefined), year = daily.slice(-250), moves = pctMoves(daily), recent = moves.slice(-80, -20).map((m) => m.pct); // the usual size is measured BEFORE the 20 days being judged, so a big move cannot hide itself
  if (!size.length || !(last.close > 0)) return null;
  return {
    symbol, section, day: last.time, atr: sig(a[a.length - 1]), size: sig(size[size.length - 1], 4), sizeRank: rankOfLast(size), usual: daily.length >= 81 ? sig(spread(recent) * Math.sqrt(20), 5) : undefined, avg50: avg(50), avg200: avg(200),
    ...(year.length >= 200 ? { hi: Math.max(...year.map((c) => c.high)), lo: Math.min(...year.map((c) => c.low)) } : {}), ...(splitLike(daily.slice(-81)) ? { jump: true as const } : {}), ...(moves.slice(-60).some((m) => Math.abs(m.pct) > 40) ? { big: true as const } : {}), closes: daily.slice(-KEEP).map((c) => [dayNo(c.time), c.close]),
  };
}
const daySpread = (c: [number, number][]) => spread(c.slice(1).map((x, i) => 100 * (x[1] / c[i][1] - 1)));
/** How strong the move is at three speeds, from finished closes plus the price now. Needs a year and the 60 days before it. */
export function speedsOf(c: [number, number][], price: number): [number, number, number] | undefined {
  const n = c.length; if (n < 311) return undefined;
  return [20, 60, 250].map((k) => { const from = n - k, size = daySpread(c.slice(from - 61, from)) * Math.sqrt(k), t = size > 0 ? (100 * (price / c[from][1] - 1)) / size : 0; return +Math.max(-3, Math.min(3, t)).toFixed(2); }) as [number, number, number];
}
export interface Own { /** what it is measured against */ against: string; /** how much it usually moves for each 1% of that */ beta: number; /** share of its daily movement that explains, per cent */ fit: number; /** today's move beyond that, per cent */ pct: number; /** and counted in its own usual size */ z: number }
type Returns = Map<number, number>;
export const returnsOf = (c: [number, number][]): Returns => new Map(c.slice(1).map((x, i) => [x[0], 100 * (x[1] / c[i][1] - 1)]));
/** The middle return of a group, day by day. A day needs at least five markets. */
export function middleReturns(all: Returns[]): Returns { const by = new Map<number, number[]>(); for (const m of all) for (const [d, v] of m) (by.get(d) ?? by.set(d, []).get(d)!).push(v); return new Map([...by].filter(([, v]) => v.length >= 5).map(([d, v]) => [d, quantile(v, 0.5)])); }
/** Its own move today: the change less what its market explains, judged on the last 120 finished shared days (at least 60). */
export function ownMove(mine: Returns, market: Returns, against: string, today: number, marketToday: number): Own | undefined {
  const p = [...mine].filter(([d]) => market.has(d)).sort((a, b) => a[0] - b[0]).slice(-120).map(([d, y]) => [market.get(d)!, y] as const); if (p.length < 60) return undefined;
  const mx = mean(p.map((x) => x[0])), my = mean(p.map((x) => x[1])); let xy = 0, xx = 0, yy = 0; for (const [x, y] of p) { xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; }
  if (!(xx > 0) || !(yy > 0)) return undefined; const beta = xy / xx, left = spread(p.map(([x, y]) => y - my - beta * (x - mx))), pct = today - beta * marketToday; if (!(left > 0)) return undefined;
  return { against, beta: +beta.toFixed(2), fit: Math.round((100 * xy * xy) / (xx * yy)), pct: +pct.toFixed(2), z: +(pct / left).toFixed(1) };
}
/** The index a share is measured against, by its exchange. */
const HOME: Record<string, string[]> = { AU: ['AUS200'], US: ['US500'], UK: ['UK100'], GB: ['UK100'], DE: ['GER40'], HK: ['HK50'], FR: ['FRA40'], NL: ['NETH25'], ES: ['SPA35'], CH: ['SWI20', 'EUSTX50'], NO: ['NOR25', 'EUSTX50'], JP: ['JPN225'], IT: ['ITA40', 'EUSTX50'] };
export const homeOf = (symbol: string, has: (s: string) => boolean): string | null => { const e = exchangeOf(symbol); return e ? (HOME[e] || []).find(has) ?? null : null; };
/** How unusual its own move has to be before it is listed. About one market in 80 passes this by luck alone on any day. */
export const OWN_Z = 2.5;
/** Each currency's average 20-day strength across every pair it is in, so EURUSD up and USDCHF down count once each way. */
export function currencies(rows: MarketRow[]): { name: string; strength: number; up: number; n: number }[] {
  const by = new Map<string, number[]>(); for (const r of rows) { if (r.section !== 'Forex' || r.strength === undefined || r.symbol.length !== 6) continue; const add = (c: string, v: number) => (by.get(c) ?? by.set(c, []).get(c)!).push(v); add(r.symbol.slice(0, 3), r.strength); add(r.symbol.slice(3), -r.strength); }
  return [...by].filter(([, v]) => v.length >= 4).map(([name, v]) => ({ name, strength: +mean(v).toFixed(2), up: v.filter((x) => x > 0).length, n: v.length })).sort((a, b) => b.strength - a.strength);
}
/** The row on the screen. `today` = the day that is running, if it has begun. */
export function marketRow(b: MarketBase, today: Candle | undefined, at: number): MarketRow {
  const n = b.closes.length, last = b.closes[n - 1][1], price = today?.close ?? last, prev = today ? last : b.closes[n - 2][1], back = (k: number) => { const c = b.closes[n - (today ? k : k + 1)]; return c && c[1] > 0 ? sig(100 * (price / c[1] - 1), 4) : undefined; };
  const speeds = speedsOf(b.closes, price), was = n > 316 ? speedsOf(b.closes.slice(0, -5), b.closes[n - 5][1]) : undefined, mid3 = (v: number[]) => mean(v), trend = speeds && +mid3(speeds).toFixed(2);
  let held = 0; if (n > 60) { const above = (i: number) => b.closes[i][1] > mean(b.closes.slice(i - 49, i + 1).map((x) => x[1])), side = above(n - 1); while (held < n - 51 && above(n - 1 - held) === side) held++; }
  const r20 = back(20), hi = Math.max(b.hi ?? NaN, today?.high ?? -Infinity), lo = Math.min(b.lo ?? NaN, today?.low ?? Infinity);
  return {
    symbol: b.symbol, section: b.section, at, price, prev, dayPct: sig(100 * (price / prev - 1), 4), move: b.atr > 0 ? sig((price - prev) / b.atr, 3) : 0, usedPct: today && b.atr > 0 ? Math.round((100 * (today.high - today.low)) / b.atr) : undefined, size: b.size, sizeRank: b.sizeRank, r5: back(5), r20, r60: back(60),
    strength: r20 !== undefined && b.usual ? sig(r20 / b.usual, 3) : undefined, above50: b.avg50 === undefined ? undefined : price > b.avg50, above200: b.avg200 === undefined ? undefined : price > b.avg200, place: hi > lo ? Math.round((100 * (price - lo)) / (hi - lo)) : undefined,
    ...(speeds ? { speeds, trend } : {}), ...(speeds && (speeds.every((x) => x > 0) || speeds.every((x) => x < 0)) ? { agree: true as const } : {}), ...(trend !== undefined && was && Math.abs(trend) >= 1 && (Math.abs(mid3(was)) < 1 || Math.sign(mid3(was)) !== Math.sign(trend)) ? { fresh: true as const } : {}), ...(held ? { held } : {}),
    ...(b.jump ? { jump: true as const } : {}), ...(b.big ? { big: true as const } : {}), ...(at - b.day > 6 * 86400 && !today ? { stale: true as const } : {}),
  };
}
/** 60-day correlation of two markets' daily changes, from the kept closes. Null under 40 shared days. */
export function alike(a: MarketBase, b: MarketBase): number | null {
  const as = (m: MarketBase) => m.closes.slice(-75).map(([d, close]) => ({ time: d * 86400, open: close, high: close, low: close, close, volume: 0 })), c = dailyCorrelation(as(a), as(b)); return c === null ? null : +c.toFixed(2);
}
/** AAPL.US-24 and AAPL.US, or XAUUSD-F and XAUUSD, are one thing traded two ways. */
export const sameThing = (a: string, b: string): boolean => { const k = (s: string) => s.toUpperCase().replace(/-(24|F|PERP)$/, ''); return k(a) === k(b); };
/** With hundreds of markets to compare, some pairs look alike by luck. Under half is never listed. */
export const ALIKE = 0.5;
export interface Partners { alike: { symbol: string; corr: number }[]; opposite: { symbol: string; corr: number }[]; compared: number }
export function partners(of: MarketBase, all: MarketBase[], keep = 8): Partners {
  const got = all.filter((b) => b.symbol !== of.symbol && !sameThing(b.symbol, of.symbol) && !b.jump).map((b) => ({ symbol: b.symbol, corr: alike(of, b) })).filter((x): x is { symbol: string; corr: number } => x.corr !== null);
  const once = (list: typeof got) => list.filter((x, i) => !list.slice(0, i).some((y) => sameThing(x.symbol, y.symbol))).slice(0, keep);
  return { compared: got.length, alike: once(got.filter((x) => x.corr >= ALIKE).sort((x, y) => y.corr - x.corr)), opposite: once(got.filter((x) => x.corr <= -ALIKE).sort((x, y) => x.corr - y.corr)) };
}
/** The different ways to rank a list. Markets with a suspicious jump or that are not trading are left out. */
export const RANKS = { strongest: 'Strongest trend, all speeds', weakest: 'Weakest trend, all speeds', own: 'Moving on its own today', moving: 'Moving most today', wild: 'Bigger days than usual', cheap: 'Cheapest to trade', high: 'Nearest its year high', low: 'Nearest its year low' } as const;
export type Rank = keyof typeof RANKS;
export function ranked(rows: MarketRow[], by: Rank, keep = 5): MarketRow[] {
  // what each list needs, and the figure it is sorted by (biggest first). A falling market is never called strong.
  const v = (r: MarketRow): number | undefined => {
    const live = r.usedPct !== undefined;
    if (by === 'strongest') return r.agree && r.trend! > 0 ? r.trend : undefined; if (by === 'weakest') return r.agree && r.trend! < 0 ? -r.trend! : undefined;
    if (by === 'own') return live && r.own && Math.abs(r.own.z) >= OWN_Z ? Math.abs(r.own.z) : undefined; if (by === 'moving') return live ? Math.abs(r.move) : undefined;
    if (by === 'wild') return (r.sizeRank ?? 0) >= 60 ? r.sizeRank : undefined; if (by === 'cheap') return r.cost !== undefined && (r.costN ?? 0) >= 3 ? -r.cost : undefined;
    if (by === 'high') return (r.place ?? 0) >= 80 ? r.place : undefined; return r.place !== undefined && r.place <= 20 ? -r.place : undefined;
  };
  const second = (r: MarketRow) => (by === 'low' || by === 'weakest' ? -1 : 1) * (r.trend ?? r.strength ?? 0), list = rows.filter((r) => !r.jump && !r.stale && v(r) !== undefined).sort((a, b) => v(b)! - v(a)! || second(b) - second(a));
  const out: MarketRow[] = []; for (const r of list) { if (out.length >= keep) break; if (!out.some((o) => sameThing(o.symbol, r.symbol))) out.push(r); } return out;
}
/** One row for each thing: AAPL.US and AAPL.US-24 count once when markets are counted. */
export function onceEach(rows: MarketRow[]): MarketRow[] { const seen = new Set<string>(); return rows.filter((r) => { const k = r.symbol.toUpperCase().replace(/-(24|F|PERP)$/, ''); if (seen.has(k)) return false; seen.add(k); return true; }); }
export interface MarketsView { at: number; rows: MarketRow[]; /** how many the broker lists, and how many of those have been read so far */ listed: number; scanning: boolean; note?: string }
export interface Matrix { symbols: string[]; m: (number | null)[][] }
export function matrix(sets: MarketBase[]): Matrix {
  const m: (number | null)[][] = sets.map(() => sets.map(() => null));
  sets.forEach((a, i) => { m[i][i] = 1; for (let j = 0; j < i; j++) m[i][j] = m[j][i] = alike(a, sets[j]); });
  return { symbols: sets.map((s) => s.symbol), m };
}
/** The close to measure today from. Straight after a restart the broker's daily history can stop at yesterday while today's candle is already running (`runningDay`): then yesterday is the last one in the list, not the one before it. */
export function closeBefore(daily: { time: number; close: number }[], runningDay?: number): number | undefined {
  const last = daily[daily.length - 1]; return !last ? undefined : runningDay !== undefined && runningDay > last.time ? last.close : daily[daily.length - 2]?.close;
}
/** A row read earlier, brought up to the price now, so one market never shows two different changes on one screen. */
export function atPrice(r: MarketRow, price?: number): MarketRow {
  if (r.usedPct === undefined || !price || !(r.prev > 0) || price === r.price) return r;
  const was = r.price - r.prev; return { ...r, price, dayPct: sig(100 * (price / r.prev - 1), 4), move: was ? sig((r.move * (price - r.prev)) / was, 3) : r.move };
}
