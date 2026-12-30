// The Analytics page: each sum is checked against made-up markets where the right answer is known beforehand.
import { describe, expect, it } from 'vitest';
import { dailyCorrelation, edge, elapsedOf, excursion, handling, levelOdds, marketTz, odds, openRisk, quantile, rangeLeft, sameClock, splitDays, unusual } from '../shared/analytics';
import type { BotPosition, Candle } from '../shared/types';

const D = 86400, H = 3600, T0 = Date.UTC(2026, 0, 5, 22) / 1000;
const bar = (time: number, open: number, high: number, low: number, close: number, volume = 10): Candle => ({ time, open, high, low, close, volume });
let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** A random market: every step is a coin toss, so no level can be special in it. */
function walk(days: number, step: number, tail = 0): { intra: Candle[]; daily: Candle[] } {
  const intra: Candle[] = [], daily: Candle[] = []; let p = 1000;
  for (let d = 0; d < days; d++) {
    const from = intra.length, bars = d === days - 1 && tail ? tail : D / step;
    for (let i = 0; i < bars; i++) { const o = p; let h = p, l = p; for (let k = 0; k < 12; k++) { p += rnd() < 0.5 ? -0.5 : 0.5; h = Math.max(h, p); l = Math.min(l, p); } intra.push(bar(T0 + d * D + i * step, o, h, l, p)); }
    const c = intra.slice(from); daily.push(bar(T0 + d * D, c[0].open, Math.max(...c.map((x) => x.high)), Math.min(...c.map((x) => x.low)), p));
  }
  return { intra, daily };
}

describe('shares and their honesty', () => {
  it('shows no percentage under 30 cases, and a sensible range above that', () => {
    expect(odds(20, 29)).toEqual({ k: 20, n: 29, trust: 'few' });
    expect(odds(30, 60)).toMatchObject({ pct: 50, lo: 38, hi: 62, trust: 'early' }); // the published Wilson range for 30 of 60 is 37.7 to 62.3
    expect(odds(0, 200)).toMatchObject({ pct: 0, lo: 0, hi: 2, trust: 'ok' });
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
  });
  it('knows which clock a market keeps', () => { expect([marketTz('AUS200'), marketTz('TWE.AU'), marketTz('HK50'), marketTz('GER40'), marketTz('US500'), marketTz('EURUSD')]).toEqual(['Australia/Sydney', 'Australia/Sydney', 'Asia/Hong_Kong', 'Europe/London', 'America/New_York', 'America/New_York']); });
});

describe('is today unusual', () => {
  const make = (todayRange: number) => { const intra: Candle[] = [], daily: Candle[] = []; for (let d = 0; d < 60; d++) { const n = d === 59 ? 20 : 96, r = d === 59 ? todayRange : 2; for (let i = 0; i < n; i++) intra.push(bar(T0 + d * D + i * 900, 100, 100 + r, 100, 100, r * 5)); daily.push(bar(T0 + d * D, 100, 102, 100, 100)); } return unusual(splitDays(intra, daily), 'UTC'); };
  it('three times the usual movement reads as 3.0, and today is never part of "usual"', () => { const u = make(6); expect(u.sessions).toBe(40); expect(u.last).toMatchObject({ range: 3, volume: 3, rank: 100 }); expect(u.slots).toHaveLength(96); expect(u.slots[0]).toMatchObject({ usual: 2, now: 6 }); expect(u.slots[20].now).toBeUndefined(); expect(u.day!.range).toBeCloseTo(3); });
  it('a normal day reads as 1', () => { expect(make(2).last!.range).toBe(1); });
  it('says nothing on 20 days of history', () => { const w = walk(21, 900, 40); expect(unusual(splitDays(w.intra, w.daily), 'UTC')).toMatchObject({ trust: 'few', slots: [] }); });
});

describe('the same time of day', () => {
  it('stays the same clock time where the market lives when daylight saving changes on different dates', () => {
    const mk = (iso: string) => ({ start: Date.parse(iso) / 1000, candles: [], atr: 1 }), days = [mk('2026-07-01T21:00:00Z'), mk('2026-10-20T21:00:00Z'), mk('2026-12-29T22:00:00Z')];
    expect(sameClock(days, 'Australia/Sydney').map((d) => (d.shift ?? 0) / 3600)).toEqual([2, 1, 0]); // the ASX opens at 10:00 Sydney: 3, 2 and 1 hours into the broker's day
    expect(sameClock(days, 'America/New_York').map((d) => d.shift ?? 0)).toEqual([0, 0, 0]); expect(sameClock(days, 'Asia/Hong_Kong').map((d) => (d.shift ?? 0) / 3600)).toEqual([1, 1, 0]);
  });
});

describe('how far, and what happens at a level', () => {
  const w = walk(330, H, 9), days = splitDays(w.intra, w.daily), gone = elapsedOf(days, H);
  it('splits days and measures each average day only from the days before it', () => {
    expect(gone).toBe(9 * H); expect(days[days.length - 1].candles).toHaveLength(9);
    const wild = w.daily.map((d, i) => (i === 200 ? { ...d, high: d.high + 5000 } : d)), other = splitDays(w.intra, wild), at = (list: typeof days) => list.find((d) => d.start === w.daily[200].time)!.atr;
    expect(at(other)).toBe(at(days)); // that day's own size does not change what it is measured against
  });
  it('a day at its high expects a new high far more than a day at its low does, and the band holds both sides 8 times in 10', () => {
    let up = 0, low = 0, held = 0, of = 0; for (let i = 150; i < days.length - 1; i++) { // each past day in turn is treated as today, seeing only what came before
      const r = rangeLeft([...days.slice(0, i), days[i]], gone); if (!r?.up || !r.down || r.inside === undefined) continue; if (r.place > 80) up += r.up.mid > r.down.mid ? 1 : -1; if (r.place < 20) low += r.down.mid > r.up.mid ? 1 : -1;
      const c = days[i].candles; of++; if (Math.max(...c.map((x) => x.high)) <= r.up.farAt + 1e-9 && Math.min(...c.map((x) => x.low)) >= r.down.farAt - 1e-9) held++;
    }
    expect(up).toBeGreaterThan(5); expect(low).toBeGreaterThan(5); expect(of).toBeGreaterThan(100); expect(held / of).toBeGreaterThan(0.7); expect(held / of).toBeLessThan(0.95);
  });
  it('only finished candles of today count, and the past never sees its own later hours when it is picked', () => {
    const r = rangeLeft(days, gone)!; expect(r.n).toBeGreaterThanOrEqual(30); expect(r.n).toBeLessThanOrEqual(60); expect(r.trust).toBe('early'); expect(r.up!.midAt).toBeGreaterThanOrEqual(r.high); expect(r.up!.far).toBeGreaterThanOrEqual(r.up!.mid); expect(r.down!.farAt).toBeLessThanOrEqual(r.low);
    const later = days.map((d, i) => (i < days.length - 1 ? { ...d, candles: d.candles.map((c) => (c.time >= d.start + gone ? { ...c, high: c.high + 3 * d.atr } : c)) } : d)), r2 = rangeLeft(later, gone)!;
    expect(r2.usedPct).toBe(r.usedPct); expect(r2.down!.mid).toBeCloseTo(r.down!.mid); expect(r2.up!.mid - r.up!.mid).toBeGreaterThan(1.5 * r.atr); // later hours change the answer, never which days are picked
  });
  it('in a random market a real level behaves just like a made-up one', () => {
    const weekly: Candle[] = []; for (let i = 0; i + 7 <= w.daily.length; i += 7) { const c = w.daily.slice(i, i + 7); weekly.push(bar(c[0].time, c[0].open, Math.max(...c.map((x) => x.high)), Math.min(...c.map((x) => x.low)), c[6].close)); }
    const l = levelOdds(days, w.daily, weekly, gone); expect(l.map((x) => x.name).sort()).toEqual(["Last week's high", "Last week's low", "Yesterday's high", "Yesterday's low"]);
    expect(l.find((x) => x.name === "Yesterday's high")!.price).toBe(w.daily[w.daily.length - 2].high);
    const seen = l.filter((x) => x.beyondPlain !== undefined); expect(seen.length).toBeGreaterThan(1);
    for (const x of seen) expect(Math.abs(x.beyond.pct! - x.beyondPlain!)).toBeLessThan(15);
    for (const x of l.filter((y) => y.reachPlain !== undefined)) { expect(x.touched).toBe(false); expect(Math.abs(x.reach!.pct! - x.reachPlain!)).toBeLessThan(18); }
  });
});

describe('open risk', () => {
  const pos = (o: Partial<BotPosition>): BotPosition => ({ id: 'p', kind: 'position', symbol: 'A', side: 'buy', volume: 1, price: 100, stopLoss: 90, openedAt: 1, rate: 1, ...o }) as BotPosition;
  const line = (f: (i: number) => number, shift = 0) => Array.from({ length: 70 }, (_, i) => bar(T0 + i * D + shift, 1, 1, 1, f(i)));
  const wave = (i: number) => 100 + 5 * Math.sin(i * 1.7) + i * 0.1, alone = (i: number) => 100 + 5 * Math.cos(i * i);
  it('adds up what every stop would cost, and counts trades that move together as one bet', () => {
    const daily = { A: line(wave), B: line((i) => 2 * wave(i), 5400) }; // B closes its days 90 minutes later
    expect(dailyCorrelation(daily.A, daily.B)).toBeCloseTo(1);
    const r = openRisk([pos({}), pos({ id: 'q', symbol: 'B', rate: 0.5 })], { A: 102, B: 100 }, daily, 1000);
    expect(r).toMatchObject({ allStops: 15, fromNow: 17, pct: 1.5, noStop: [], bets: 1 }); expect(r.pairs[0]).toMatchObject({ corr: 1, together: true });
    expect(openRisk([pos({}), pos({ id: 'q', symbol: 'B', side: 'sell', price: 100, stopLoss: 110 })], { A: 100, B: 100 }, daily).bets).toBe(2); // opposite sides of the same thing
    expect(openRisk([pos({}), pos({ id: 'q', symbol: 'C' })], { A: 100, C: 100 }, { A: daily.A, C: line(alone) }).bets).toBeGreaterThan(1.5);
  });
  it('a trade with no stop is never counted as no risk, and one with a locked-in profit says so', () => {
    const r = openRisk([pos({ stopLoss: undefined }), pos({ id: 'q', symbol: 'B', stopLoss: 105 }), pos({ id: 'z', symbol: 'Z', rate: undefined })], { A: 100, B: 110 }, {});
    expect(r).toMatchObject({ noStop: ['A'], unknown: ['Z'], allStops: -5 }); expect(r.bets).toBeUndefined();
  });
});

describe('my trades', () => {
  it('measures best and worst inside the trade only', () => {
    const c = [bar(0, 100, 150, 50, 100), bar(60, 100, 112, 96, 108), bar(120, 108, 118, 104, 110), bar(180, 110, 190, 20, 110)];
    expect(excursion(c, 60, { side: 'long', entry: 100, stop: 90, from: 30, to: 200, exit: 110 })).toEqual({ best: 1.8, worst: 0.4 }); // the first and last minutes also hold prices from before and after
    expect(excursion(c, 60, { side: 'short', entry: 100, stop: 110, from: 30, to: 200, exit: 110 })).toEqual({ best: 0.4, worst: 1.8 }); expect(excursion(c, 60, { side: 'long', entry: 100, stop: 110, from: 30, to: 200, exit: 110 })).toBeNull();
  });
  it('gives the same edge for the same trades, and stays quiet under 30', () => {
    const at = (rs: number[], perWeek = 3) => rs.map((r, i) => ({ r, at: T0 + Math.floor(i / perWeek) * 7 * D })), good = Array.from({ length: 120 }, (_, i) => (i % 2 ? 2 : -1)), flat = Array.from({ length: 60 }, (_, i) => (i % 3 ? -1 : 2));
    expect(edge(at(good.slice(0, 29)))).toEqual({ n: 29, trust: 'few', weeks: 10 }); expect(edge(at(good))).toMatchObject({ avg: 0.5, verdict: 'better', trust: 'ok' }); expect(edge(at(good))).toEqual(edge(at(good))); expect(edge(at(flat))).toMatchObject({ avg: 0, verdict: 'unclear' }); expect(edge(at(good.map((r) => -r))).verdict).toBe('worse');
    const f = edge(at(flat)); expect(f.run!.bad).toBeGreaterThanOrEqual(f.run!.mid); expect(f.fall!.mid).toBeGreaterThan(0);
  });
  it('fifty trades in one good week are not fifty separate wins', () => {
    const clump = Array.from({ length: 120 }, (_, i) => ({ r: i < 60 ? 2 : -0.9, at: T0 + Math.floor(i / 10) * 7 * D })); expect(edge(clump)).toMatchObject({ weeks: 12 }); // six good weeks, six bad
    expect(edge(clump).verdict).toBe('unclear'); expect(edge(clump.map((x) => ({ ...x, at: T0 }))).verdict).toBeUndefined();
  });
  it('counts trades that were well up and still lost', () => { const d = (r: number, best: number) => ({ id: 'x', symbol: 'A', side: 'long' as const, time: 0, r, best, worst: 0.5 }); expect(handling([d(-1, 1.5), d(2, 2), d(1, 0.5)])).toEqual({ n: 3, trust: 'few', ran: 2, gaveBack: 1, winners: 2 }); });
});
