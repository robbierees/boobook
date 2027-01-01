// The Analytics page: what usually happened from a moment like this one. Plain arithmetic on FINISHED candles, no AI.
// Nothing here is a forecast. Every share is shown with how many days it came from, and with fewer than 30 it is not shown at all.
import type { BotPosition, Candle } from './types';
import type { JournalEntry } from './myjournal';
import { atr } from './indicators/math';
import { exchangeOf } from './markets';
import { tzOffsetSeconds } from './sessions';

export const FEW = 30, EARLY = 100;
export type Trust = 'few' | 'early' | 'ok';
export const trustOf = (n: number): Trust => (n < FEW ? 'few' : n < EARLY ? 'early' : 'ok');
/** k out of n, with the range the true figure is likely to sit in (95% Wilson interval). No percentage at all under 30 cases. */
export interface Odds { k: number; n: number; trust: Trust; pct?: number; lo?: number; hi?: number }
export function odds(k: number, n: number): Odds {
  if (n < FEW) return { k, n, trust: 'few' };
  const z = 1.96, p = k / n, d = 1 + (z * z) / n, mid = (p + (z * z) / (2 * n)) / d, half = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return { k, n, trust: trustOf(n), pct: Math.round(100 * p), lo: Math.round(100 * Math.max(0, mid - half)), hi: Math.round(100 * Math.min(1, mid + half)) };
}
/** The value a given share of a list sits at or under. */
export function quantile(list: number[], q: number): number {
  if (!list.length) return NaN;
  const s = [...list].sort((a, b) => a - b), at = (s.length - 1) * q, i = Math.floor(at);
  return s[i] + (at - i) * ((s[i + 1] ?? s[i]) - s[i]);
}

/** The clock a market's day is best described on, so daylight saving does not slide its busy hours about. */
export function marketTz(symbol: string): string {
  const s = symbol.toUpperCase(), ex = exchangeOf(symbol);
  if (/^AUS200|^AU200/.test(s) || ex === 'AU' || ex === 'AX') return 'Australia/Sydney';
  if (/^(JPN|JP|NIK)/.test(s) || ex === 'JP') return 'Asia/Tokyo';
  if (/^(HK|CHINA|CN50)/.test(s) || ex === 'HK') return 'Asia/Hong_Kong';
  if (/^(UK100|GER|DE40|DE30|FRA|EUSTX|EU50|SPA|NETH|SWI|IT40)/.test(s) || (ex && /^(DE|UK|FR|NL|ES|CH|IT)$/.test(ex))) return 'Europe/London';
  return 'America/New_York';
}

// ---------------- days ----------------
export interface Day { start: number; candles: Candle[]; atr: number; /** seconds to add so that "this time of day" is the same clock time where the market lives. The broker's day follows New York, whose daylight saving changes on other dates */ shift?: number }
/** Marks each past day with how far its clock is out against today's. */
export function sameClock(days: Day[], tz: string): Day[] {
  const t = days[days.length - 1]; if (!t) return days; const clock = (d: Day) => d.start + tzOffsetSeconds(tz, d.start), want = ((clock(t) % 86400) + 86400) % 86400;
  return days.map((d) => { let s = want - (((clock(d) % 86400) + 86400) % 86400); if (s > 43200) s -= 86400; if (s < -43200) s += 86400; return s ? { ...d, shift: s } : d; });
}
/** Splits intraday candles into the broker's own days. `atr` is the average day (14 days) as it stood BEFORE that day began. The last one is today. Holidays and half days are left out. */
export function splitDays(intraday: Candle[], daily: Candle[]): Day[] {
  const a = atr(daily, 14), days: Day[] = daily.map((d, i) => ({ start: d.time, candles: [], atr: i ? a[i - 1] : NaN }));
  let i = 0;
  for (const c of intraday) { while (i + 1 < days.length && days[i + 1].start <= c.time) i++; if (days.length && c.time >= days[i].start && c.time < days[i].start + 86400 + 7200) days[i].candles.push(c); }
  const past = days.slice(0, -1).filter((d) => d.candles.length), usual = quantile(past.map((d) => d.candles.length), 0.5);
  return [...past.filter((d) => d.atr > 0 && d.candles.length >= 0.6 * usual), ...days.slice(-1)];
}
const high = (c: Candle[]) => c.reduce((m, x) => Math.max(m, x.high), -Infinity), low = (c: Candle[]) => c.reduce((m, x) => Math.min(m, x.low), Infinity);

// ---------------- is today unusual? ----------------
export interface UnusualSlot { time: number; usual: number; usualVol: number; now?: number; vol?: number }
export interface Unusual { sessions: number; trust: Trust; tz: string; slots: UnusualSlot[]; /** the last hour of finished candles against the same clock time on past days */ last?: { from: number; to: number; range: number; volume: number; /** busier than this share of past days */ rank: number }; day?: { range: number } }
/** 15-minute candles against the same clock time (the market's own clock) over the last 40 days, today left out. */
export function unusual(days: Day[], tz: string, sessions = 40): Unusual {
  const today = days[days.length - 1], past = days.slice(0, -1).slice(-sessions), slotOf = (d: Day) => { const off = tzOffsetSeconds(tz, d.start + 43200); return (c: Candle) => (((c.time + off) % 86400) + 86400) % 86400; };
  const maps = past.map((d) => { const f = slotOf(d); return new Map(d.candles.map((c) => [f(c), c])); }), out: Unusual = { sessions: past.length, trust: trustOf(past.length) === 'few' ? 'few' : 'ok', tz, slots: [] };
  if (!today || out.trust === 'few') return { ...out, trust: 'few' };
  const f = slotOf(today), off = tzOffsetSeconds(tz, today.start + 43200), begin = (((today.start + off) % 86400) + 86400) % 86400, mine = new Map(today.candles.map((c) => [f(c), c]));
  const all = [...new Set(maps.flatMap((m) => [...m.keys()]))].filter((s) => maps.filter((m) => m.has(s)).length >= FEW).sort((x, y) => ((x - begin + 86400) % 86400) - ((y - begin + 86400) % 86400));
  for (const s of all) {
    const had = maps.map((m) => m.get(s)).filter((c): c is Candle => !!c), c = mine.get(s);
    out.slots.push({ time: today.start + ((s - begin + 86400) % 86400), usual: quantile(had.map((x) => x.high - x.low), 0.5), usualVol: quantile(had.map((x) => x.volume), 0.5), ...(c ? { now: c.high - c.low, vol: c.volume } : {}) });
  }
  const recent = today.candles.slice(-4);
  if (recent.length === 4 && recent[3].time - recent[0].time === 2700) {
    const keys = recent.map(f), sum = (m: Map<number, Candle>, g: (c: Candle) => number) => (keys.every((k) => m.has(k)) ? keys.reduce((t, k) => t + g(m.get(k)!), 0) : null);
    const r = maps.map((m) => sum(m, (c) => c.high - c.low)).filter((v): v is number => v !== null), v = maps.map((m) => sum(m, (c) => c.volume)).filter((x): x is number => x !== null), rn = sum(mine, (c) => c.high - c.low)!, vn = sum(mine, (c) => c.volume)!;
    const mr = quantile(r, 0.5), mv = quantile(v, 0.5);
    if (r.length >= FEW && mr > 0) out.last = { from: recent[0].time, to: recent[3].time + 900, range: rn / mr, volume: mv > 0 ? vn / mv : 0, rank: Math.round((100 * r.filter((x) => x < rn).length) / r.length) };
  }
  const n = today.candles.length, so = past.filter((d) => d.candles.length > n).map((d) => (high(d.candles.slice(0, n)) - low(d.candles.slice(0, n))) / d.atr), usual = quantile(so, 0.5);
  if (n && so.length >= FEW && usual > 0) out.day = { range: (high(today.candles) - low(today.candles)) / today.atr / usual };
  return out;
}

// ---------------- the same point in past days ----------------
interface Moment { atr: number; open: number; price: number; hi: number; lo: number; laterHi: number; laterLo: number; close: number; start: number; used: number }
const momentOf = (d: Day, elapsed: number): Moment | null => {
  const cut = d.start + elapsed + (d.shift ?? 0), a = d.candles.filter((c) => c.time < cut), b = d.candles.filter((c) => c.time >= cut); if (!a.length || !(d.atr > 0) || (!b.length && (d.shift ?? 0) > 0 && cut >= d.start + 82800)) return null; // moved to the same clock time, that day was already over: it cannot say what came next
  const hi = high(a), lo = low(a), price = a[a.length - 1].close;
  return { atr: d.atr, open: d.candles[0].open, price, hi, lo, laterHi: b.length ? high(b) : price, laterLo: b.length ? low(b) : price, close: d.candles[d.candles.length - 1].close, start: d.start, used: (hi - lo) / d.atr };
};
/** Seconds of today that finished candles cover. */
export const elapsedOf = (days: Day[], step: number): number => { const t = days[days.length - 1]; return t?.candles.length ? t.candles[t.candles.length - 1].time + step - t.start : 0; };

// ---------------- how far might it go? ----------------
export interface Push { /** how often there was any further high (or low) */ any: Odds; /** the middle day's further distance, in price */ mid: number; /** the edge of the band that 8 days in 10 stayed inside on BOTH sides */ far: number; midAt: number; farAt: number }
export interface RangeLeft { n: number; trust: Trust; atr: number; high: number; low: number; price: number; /** share of an average day used so far */ usedPct: number; /** where price is in today's range so far: 0 the low, 100 the high */ place: number; up?: Push; down?: Push; neither?: Odds; /** share of these days that stayed inside the band on both sides */ inside?: number; days: number }
const placeOf = (m: Moment) => (m.hi > m.lo ? (m.price - m.lo) / (m.hi - m.lo) : 0.5);
/** Past days that stood in much the same spot at the same hour: about as much of an average day used AND price at about the same place in the day's range.
 *  Price near the high makes a new high far more likely than price near the low, so both have to match. A day too unlike today is never used to make up the numbers. */
export function rangeLeft(days: Day[], elapsed: number, nearest = 60, back = 400): RangeLeft | null {
  const t = days.length ? momentOf(days[days.length - 1], elapsed) : null; if (!t) return null;
  const all = days.slice(0, -1).slice(-back).map((d) => momentOf(d, elapsed)).filter((m): m is Moment => !!m), room = Math.max(0.12, 0.3 * t.used), here = placeOf(t);
  const near = all.map((m) => ({ m, u: Math.abs(m.used - t.used) / room, p: Math.abs(placeOf(m) - here) / 0.25 })).filter((x) => x.u <= 1 && x.p <= 1).sort((x, y) => Math.hypot(x.u, x.p) - Math.hypot(y.u, y.p)).slice(0, nearest).map((x) => x.m);
  const base = { n: near.length, trust: trustOf(near.length), atr: t.atr, high: t.hi, low: t.lo, price: t.price, usedPct: Math.round(100 * t.used), place: Math.round(100 * here), days: all.length };
  if (near.length < FEW) return base;
  const up = near.map((m) => Math.max(0, m.laterHi - m.hi) / m.atr), down = near.map((m) => Math.max(0, m.lo - m.laterLo) / m.atr);
  // one band for both sides together: widened evenly until 8 days in 10 stayed inside it at the top AND at the bottom
  let q = 0.8, inside = 0, fu = 0, fd = 0; for (; q <= 1.0001; q += 0.01) { fu = quantile(up, Math.min(1, q)); fd = quantile(down, Math.min(1, q)); inside = up.filter((x, i) => x <= fu && down[i] <= fd).length / near.length; if (inside >= 0.8) break; }
  const push = (v: number[], sign: 1 | -1, edge: number, f: number): Push => { const mid = quantile(v, 0.5) * t.atr, far = f * t.atr; return { any: odds(v.filter((x) => x > 0).length, v.length), mid, far, midAt: edge + sign * mid, farAt: edge + sign * far }; };
  return { ...base, inside: Math.round(100 * inside), up: push(up, 1, t.hi, fu), down: push(down, -1, t.lo, fd), neither: odds(up.filter((x, i) => x === 0 && down[i] === 0).length, up.length) };
}

// ---------------- what happens at the next level? ----------------
export const BUCKETS = [0.25, 0.5, 1, Infinity] as const;
export const bucketName = (b: number) => (b === 0 ? 'less than a quarter of' : b === 1 ? 'a quarter to half of' : b === 2 ? 'half to all of' : 'more than');
export interface LevelOdds {
  name: string; price: number; side: 'above' | 'below'; /** distance from the last finished price, in average days */ away: number; touched: boolean; bucket: number;
  /** still to be reached: how often it was from this far away at this hour, and how often a made-up level the same distance away was */ reach?: Odds; reachPlain?: number;
  /** once touched, how often the day finished beyond it, coming from this side, and the same for a made-up level */ beyond: Odds; beyondPlain?: number;
}
interface LevelSet { name: string; at: (i: number) => number | undefined }
/** Yesterday's and last week's high and low, all fixed before the day began. `weekly` = finished weeks. */
export function levelOdds(days: Day[], daily: Candle[], weekly: Candle[], elapsed: number): LevelOdds[] {
  const t = days.length ? momentOf(days[days.length - 1], elapsed) : null; if (!t) return [];
  const idx = new Map(daily.map((d, i) => [d.time, i])), weekBefore = (start: number) => { let w: Candle | undefined; for (const x of weekly) if (x.time + 7 * 86400 <= start + 43200) w = x; return w; };
  const sets: LevelSet[] = [
    { name: "Yesterday's high", at: (s) => daily[(idx.get(s) ?? 0) - 1]?.high }, { name: "Yesterday's low", at: (s) => daily[(idx.get(s) ?? 0) - 1]?.low },
    { name: "Last week's high", at: (s) => weekBefore(s)?.high }, { name: "Last week's low", at: (s) => weekBefore(s)?.low },
  ];
  const past = days.slice(0, -1).map((d) => momentOf(d, elapsed)).filter((m): m is Moment => !!m);
  const has = (hi: number, lo: number, L: number) => hi >= L && lo <= L, bucket = (x: number) => BUCKETS.findIndex((b) => x < b);
  const out: LevelOdds[] = [];
  for (const s of sets) {
    const L = s.at(t.start); if (L === undefined) continue;
    const touched = has(t.hi, t.lo, L), up = touched ? t.open < L : t.price < L, away = Math.abs(L - t.price) / t.atr, b = bucket(away);
    // still to be reached: past days when this level had not been touched by this hour and was in the same distance band on the same side
    let k = 0, n = 0; const plain: number[] = [];
    if (!touched) for (const m of past) {
      const l = s.at(m.start); if (l === undefined || has(m.hi, m.lo, l) || (m.price < l) !== up) continue;
      const x = Math.abs(l - m.price) / m.atr; if (bucket(x) !== b) continue;
      n++; if (up ? m.laterHi >= l : m.laterLo <= l) k++;
      let pk = 0, pn = 0; for (const o of past) { const y = o.price + (up ? 1 : -1) * x * o.atr; if (has(o.hi, o.lo, y)) continue; pn++; if (up ? o.laterHi >= y : o.laterLo <= y) pk++; }
      if (pn) plain.push(pk / pn);
    }
    // once touched: whole past days, coming from the same side of the open
    let bk = 0, bn = 0; const bp: number[] = [];
    for (const m of past) {
      const l = s.at(m.start); if (l === undefined || (m.open < l) !== up || !has(Math.max(m.hi, m.laterHi), Math.min(m.lo, m.laterLo), l)) continue;
      bn++; if (up ? m.close > l : m.close < l) bk++;
      const x = Math.abs(l - m.open) / m.atr; let pk = 0, pn = 0; for (const o of past) { const y = o.open + (up ? 1 : -1) * x * o.atr; if (up ? Math.max(o.hi, o.laterHi) < y : Math.min(o.lo, o.laterLo) > y) continue; pn++; if (up ? o.close > y : o.close < y) pk++; }
      if (pn) bp.push(pk / pn);
    }
    const mean = (v: number[]) => Math.round((100 * v.reduce((p, x) => p + x, 0)) / v.length);
    out.push({ name: s.name, price: L, side: up ? 'above' : 'below', away, touched, bucket: b, ...(touched ? {} : { reach: odds(k, n), ...(n >= FEW && plain.length ? { reachPlain: mean(plain) } : {}) }), beyond: odds(bk, bn), ...(bn >= FEW && bp.length ? { beyondPlain: mean(bp) } : {}) });
  }
  return out.sort((a, b) => b.price - a.price);
}

// ---------------- what am I already risking? ----------------
const dayKey = (t: number) => Math.floor((t + 43200) / 86400);
/** Day-to-day changes of two markets matched by calendar day, because markets close their days at different times. Null under 40 shared days. */
export function dailyCorrelation(a: Candle[], b: Candle[], days = 60): number | null {
  const mb = new Map(b.map((x) => [dayKey(x.time), x.close])), p = a.map((x) => [x.close, mb.get(dayKey(x.time))] as const).filter((x): x is readonly [number, number] => x[1] !== undefined).slice(-(days + 1));
  if (p.length < 41) return null;
  const ra = p.slice(1).map((x, i) => x[0] / p[i][0] - 1), rb = p.slice(1).map((x, i) => x[1] / p[i][1] - 1), m = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length, ma = m(ra), mc = m(rb);
  let ab = 0, aa = 0, bb = 0; ra.forEach((x, i) => { ab += (x - ma) * (rb[i] - mc); aa += (x - ma) ** 2; bb += (rb[i] - mc) ** 2; });
  return aa > 0 && bb > 0 ? ab / Math.sqrt(aa * bb) : null;
}
export interface RiskRow { id: string; symbol: string; side: 'buy' | 'sell'; size: number; /** money lost from the entry if the stop is hit (below zero = a profit is locked in); missing with no stop */ atStop?: number; /** money between the price now and the stop */ fromNow?: number; value?: number }
export interface OpenRisk {
  rows: RiskRow[]; /** result against the balance if every stop is hit */ allStops: number; fromNow: number; pct?: number; noStop: string[]; unknown: string[]; /** size of everything open against the balance */ value: number; leverage?: number;
  /** how many separate bets it really is, and the pairs that move together */ bets?: number; /** how many trades that figure counts */ betsOf?: number; pairs: { a: string; b: string; corr: number | null; /** same direction of risk */ together: boolean }[];
}
export function openRisk(positions: BotPosition[], prices: Record<string, number | undefined>, daily: Record<string, Candle[] | undefined>, balance?: number): OpenRisk {
  const rows: RiskRow[] = [], noStop: string[] = [], unknown: string[] = [];
  for (const p of positions.filter((x) => x.kind === 'position')) {
    const sign = p.side === 'buy' ? 1 : -1, px = prices[p.symbol], row: RiskRow = { id: p.id, symbol: p.symbol, side: p.side, size: p.volume };
    if (p.stopLoss === undefined) noStop.push(p.symbol);
    if (p.rate === undefined) unknown.push(p.symbol);
    else {
      if (px !== undefined) row.value = Math.abs(px * p.volume * p.rate);
      if (p.stopLoss !== undefined) { row.atStop = (p.price - p.stopLoss) * sign * p.volume * p.rate; if (px !== undefined) row.fromNow = Math.max(0, (px - p.stopLoss) * sign * p.volume * p.rate); }
    }
    rows.push(row);
  }
  const sum = (f: (r: RiskRow) => number | undefined) => rows.reduce((s, r) => s + (f(r) ?? 0), 0), risk = rows.filter((r) => (r.fromNow ?? 0) > 0), pairs: OpenRisk['pairs'] = [];
  let q = 0, tot = 0;
  for (const [i, a] of risk.entries()) { tot += a.fromNow!; for (const [j, b] of risk.entries()) {
    const real = a.symbol === b.symbol ? 1 : dailyCorrelation(daily[a.symbol] || [], daily[b.symbol] || []), dir = (a.side === 'buy' ? 1 : -1) * (b.side === 'buy' ? 1 : -1);
    q += a.fromNow! * b.fromNow! * (i === j ? 1 : real === null ? 1 : real * dir); // no shared history: treated as the same bet, the cautious way
    if (j > i) pairs.push({ a: a.symbol, b: b.symbol, corr: real === null ? null : +real.toFixed(2), together: real === null || real * dir > 0 });
  } }
  const value = sum((r) => r.value), all = sum((r) => r.atStop);
  return { rows, allStops: all, fromNow: sum((r) => r.fromNow), ...(balance ? { pct: (100 * all) / balance, leverage: value / balance } : {}), noStop, unknown, value, pairs, ...(risk.length > 1 && !noStop.length && !unknown.length ? { bets: +Math.max(1, Math.min(risk.length, q > 0 ? (tot * tot) / q : risk.length)).toFixed(1), betsOf: risk.length } : {}) };
}

// ---------------- how did I handle my trades? ----------------
export interface TradeDot { id: string; symbol: string; side: 'long' | 'short'; time: number; /** all in multiples of the risk */ r: number; best: number; worst: number }
/** The best and worst price between the way in and the way out, in multiples of the first risk. The candles the trade began and ended inside are left out: what they did before or after is not the trade's. */
export function excursion(candles: Candle[], step: number, t: { side: 'long' | 'short'; entry: number; stop: number; from: number; to: number; exit: number }): { best: number; worst: number } | null {
  const sign = t.side === 'long' ? 1 : -1, risk = (t.entry - t.stop) * sign; if (!(risk > 0)) return null;
  const mid = candles.filter((c) => c.time >= t.from && c.time + step <= t.to), r = (p: number) => ((p - t.entry) * sign) / risk; if (!mid.length && t.to - t.from > 2 * step) return null;
  const hi = Math.max(r(t.exit), 0, ...mid.map((c) => r(sign > 0 ? c.high : c.low))), lo = Math.min(r(t.exit), 0, ...mid.map((c) => r(sign > 0 ? c.low : c.high)));
  return { best: +hi.toFixed(2), worst: +(-lo).toFixed(2) };
}
export function dotsOf(entries: JournalEntry[]): TradeDot[] {
  return entries.filter((e) => e.auto?.done && e.r !== null && e.auto.best !== undefined && e.auto.worst !== undefined && e.side !== 'none').map((e) => ({ id: e.id, symbol: e.symbol, side: e.side as 'long' | 'short', time: e.time, r: e.r!, best: e.auto!.best!, worst: e.auto!.worst! }));
}
export interface Handling { n: number; trust: Trust; /** of trades that were once up by at least one risk: the middle share of the best that was kept, and how many still lost */ keptPct?: number; ran: number; gaveBack: number; /** winners: how far against you 8 in 10 of them went */ heat?: number; winners: number }
export function handling(dots: TradeDot[]): Handling {
  const ran = dots.filter((d) => d.best >= 1), win = dots.filter((d) => d.r > 0);
  return { n: dots.length, trust: trustOf(dots.length), ran: ran.length, gaveBack: ran.filter((d) => d.r <= 0).length, winners: win.length, ...(ran.length >= FEW ? { keptPct: Math.round(100 * quantile(ran.map((d) => Math.max(0, d.r) / d.best), 0.5)) } : {}), ...(win.length >= FEW ? { heat: +quantile(win.map((d) => d.worst), 0.8).toFixed(2) } : {}) };
}

// ---------------- is there an edge? ----------------
/** Trades open in the same week tend to win or lose together, so a verdict needs this many separate weeks, however many trades there are. */
export const WEEKS = 10;
export interface Edge { n: number; trust: Trust; /** separate weeks the trades finished in */ weeks: number; avg?: number; lo?: number; hi?: number; verdict?: 'better' | 'worse' | 'unclear'; /** over the next 100 trades like these: the middle case, and one in ten worse than */ run?: { mid: number; bad: number }; fall?: { mid: number; bad: number } }
/** Average result with the range it is likely to sit in, by drawing whole WEEKS of trades again thousands of times. The draw is seeded, so the same trades always give the same answer. */
export function edge(trades: { r: number; at: number }[], draws = 2000): Edge {
  const n = trades.length, by = new Map<number, number[]>(); for (const t of [...trades].sort((a, b) => a.at - b.at)) { const w = Math.floor((t.at + 3 * 86400) / (7 * 86400)); (by.get(w) ?? by.set(w, []).get(w)!).push(t.r); }
  const weeks = [...by.values()], W = weeks.length; if (n < FEW) return { n, trust: 'few', weeks: W };
  const avg = +(trades.reduce((s, x) => s + x.r, 0) / n).toFixed(2); if (W < WEEKS) return { n, trust: 'early', weeks: W, avg };
  let seed = 20261230; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pick = () => weeks[Math.floor(rnd() * W)], avgs: number[] = [], runs: number[] = [], falls: number[] = [];
  for (let k = 0; k < draws; k++) {
    let s = 0, m = 0; for (let i = 0; i < W; i++) { const w = pick(); m += w.length; for (const r of w) s += r; } avgs.push(s / m);
    let run = 0, worst = 0, sum = 0, peak = 0, fall = 0, left = 100; while (left > 0) for (const r of pick()) { if (left-- <= 0) break; run = r < 0 ? run + 1 : 0; worst = Math.max(worst, run); sum += r; peak = Math.max(peak, sum); fall = Math.max(fall, peak - sum); }
    runs.push(worst); falls.push(fall);
  }
  // with few weeks the plain redraw is a little too sure of itself: widened by the usual small-sample step
  const wide = Math.sqrt(W / (W - 1)) * (W < 30 ? 1 + 1.2 / W : 1), mid = quantile(avgs, 0.5), lo = mid + (quantile(avgs, 0.025) - mid) * wide, hi = mid + (quantile(avgs, 0.975) - mid) * wide;
  return { n, trust: trustOf(n), weeks: W, avg, lo: +lo.toFixed(2), hi: +hi.toFixed(2), verdict: lo > 0 ? 'better' : hi < 0 ? 'worse' : 'unclear', run: { mid: Math.round(quantile(runs, 0.5)), bad: Math.round(quantile(runs, 0.9)) }, fall: { mid: +quantile(falls, 0.5).toFixed(1), bad: +quantile(falls, 0.9).toFixed(1) } };
}

// ---------------- what the page asks for ----------------
export interface MarketAnalytics { symbol: string; /** last price and average day, there even while the market is shut */ price?: number; atr?: number; shut?: boolean; at: number; /** last finished 15-minute candle */ asOf: number; digits?: number; note?: string; unusual?: Unusual; range?: RangeLeft | null; /** the end of the last finished hour: today is compared with past days at this same point */ rangeTo?: number; levels?: LevelOdds[]; days?: number; from?: number }
export interface TradeSet { dots: TradeDot[]; handling: Handling; edge: Edge; closed: number }
export interface AccountAnalytics { at: number; currency?: string; balance?: number; risk?: OpenRisk; bad?: import('./before').BadDay | null; riskError?: string; mine: TradeSet; paper: TradeSet }

/** Everything open, for the line beside the trades: the result so far and what is left if every stop is hit, in money and as a share of the balance.
    A trade whose exchange rate or price is not known yet is counted in `unknown`, never as nought. */
export interface OpenNow { trades: number; result?: number; resultPct?: number; atStops?: number; atStopsPct?: number; noStop: string[]; unknown: string[] }
export function openNow(positions: BotPosition[], prices: Record<string, number | undefined>, balance?: number): OpenNow {
  const open = positions.filter((p) => p.kind === 'position'), r = openRisk(open, prices, {}, balance), known = open.filter((p) => p.rate !== undefined && prices[p.symbol] !== undefined);
  const result = known.reduce((s, p) => s + (prices[p.symbol]! - p.price) * (p.side === 'buy' ? 1 : -1) * p.volume * p.rate!, 0), stops = r.rows.some((x) => x.atStop !== undefined), pct = (v: number) => (balance ? { v: (100 * v) / balance } : {}) as { v?: number };
  const unknown = open.filter((p) => !known.includes(p)).map((p) => p.symbol);
  return { trades: open.length, ...(known.length ? { result, resultPct: pct(result).v } : {}), ...(stops ? { atStops: -r.allStops || 0, atStopsPct: pct(-r.allStops || 0).v } : {}), noStop: r.noStop, unknown };
}
