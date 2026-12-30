// Before a trade, trend at three speeds and a market's own move: each checked where the right answer is known beforehand.
import { describe, expect, it } from 'vitest';
import type { Day } from '../shared/analytics';
import { badDay, tripOdds, whatIf } from '../shared/before';
import { currencies, homeOf, middleReturns, onceEach, ownMove, returnsOf, speedsOf, type MarketRow } from '../shared/profile';
import { withToday } from '../shared/today';
import type { BotPosition, Candle } from '../shared/types';

const D = 86400, H = 3600, T0 = Date.UTC(2025, 0, 6, 22) / 1000;
const bar = (time: number, open: number, high: number, low: number, close: number): Candle => ({ time, open, high, low, close, volume: 1 });
let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, normal = () => Math.sqrt(-2 * Math.log(rnd() || 1e-9)) * Math.cos(2 * Math.PI * rnd());
/** Coin-toss days: 24 hours of many small steps. `drift` is added every hour. */
function coin(n: number, drift = 0): Day[] {
  let p = 1000; return Array.from({ length: n }, (_, d) => ({ start: T0 + d * D, atr: 12, candles: Array.from({ length: 24 }, (_, h) => { const o = p; let hi = p, lo = p; for (let k = 0; k < 60; k++) { p += (rnd() < 0.5 ? -0.25 : 0.25) + drift / 60; hi = Math.max(hi, p); lo = Math.min(lo, p); } return bar(T0 + d * D + h * H, o, hi, lo, p); }) }));
}

describe('would the stop or the target come first', () => {
  it('in a coin-toss market it matches chance, and costs are what is left', () => {
    let won = 0, dec = 0, sum = 0, n = 0, worse = 0; for (let k = 0; k < 8; k++) { const t = tripOdds(coin(260), 4 * H, k % 2 ? 'buy' : 'sell', 5, 10, 0.5, 'week')!; won += t.won!.k; dec += t.won!.n; sum += t.avg! * t.n; n += t.n; worse += t.lo! > 0 ? 1 : 0; expect(t.target!.k + t.stop!.k + t.neither!.k).toBe(t.n); }
    expect(Math.abs((100 * won) / dec - 33.3)).toBeLessThan(4); expect(Math.abs(sum / n + 0.1)).toBeLessThan(0.1); expect(worse).toBeLessThanOrEqual(1); // the spread is a tenth of the risk, so the average is about -0.1R
  });
  it('finds a market that climbs, for a buy and against a sell', () => { const up = coin(200, 0.6); expect(tripOdds(up, 2 * H, 'buy', 6, 6, 0)!.lo!).toBeGreaterThan(0); expect(tripOdds(up, 2 * H, 'sell', 6, 6, 0)!.hi!).toBeLessThan(0); });
  const flat = (d: number, at: Record<number, Candle>): Day => ({ start: T0 + d * D, atr: 10, candles: Array.from({ length: 24 }, (_, h) => at[h] ? { ...at[h], time: T0 + d * D + h * H } : bar(T0 + d * D + h * H, 100, 100.2, 99.8, 100)) }), many = (at: Record<number, Candle>) => Array.from({ length: 41 }, (_, d) => flat(d, at));
  it('an hour that touches both counts as the stop, and a gap past the stop is filled where it opened', () => {
    expect(tripOdds(many({ 10: bar(0, 100, 106, 94, 100) }), 5 * H, 'buy', 5, 5, 0)).toMatchObject({ n: 40, stop: { k: 40 }, target: { k: 0 }, avg: -1 });
    expect(tripOdds(many({ 10: bar(0, 90, 91, 89, 90) }), 5 * H, 'buy', 5, 5, 0)!.avg).toBe(-2);
  });
  it('hours already gone are never used', () => { expect(tripOdds(many({ 2: bar(0, 100, 106, 100, 100) }), 5 * H, 'buy', 5, 5, 0)).toMatchObject({ target: { k: 0 }, neither: { k: 40 } }); });
  it('while the market is shut it begins after the first hour of each day, whenever that is', () => {
    const late = many({ 10: bar(0, 100, 106, 100, 100) }).map((d, i) => ({ ...d, candles: d.candles.slice(i % 2 ? 3 : 2) })); expect(tripOdds(late, 0, 'buy', 5, 5, 0, 'day', 250, true)).toMatchObject({ n: 40, target: { k: 40 } });
  });
  it('takes the spread off, works out break-even, refuses a stop inside ordinary noise, and says nothing on few days', () => {
    expect(tripOdds(many({ 10: bar(0, 100, 111, 100, 100) }), 5 * H, 'buy', 5, 10, 1)).toMatchObject({ cost: 0.2, need: 40, chance: 33, avg: 1.8 }); // (1 + 0.2) / (1 + 2)
    expect(tripOdds(many({}), 5 * H, 'buy', 0.1, 1, 0)).toMatchObject({ n: 0 }); expect(tripOdds(many({}), 5 * H, 'buy', 0.1, 1, 0)!.tight).toBeCloseTo(0.4); expect(tripOdds(many({}).slice(0, 20), 5 * H, 'buy', 5, 5, 0)!.target).toBeUndefined();
  });
});

describe('the running day', () => {
  it('begins with the broker’s day in a market that starts trading an hour later, also after a weekend', () => {
    const done = [bar(T0, 1, 1, 1, 1)], h = (t: number) => bar(t, 5, 6, 4, 5);
    expect(withToday(done, 'D', [h(T0 + D + H), h(T0 + D + 2 * H)])[1].time).toBe(T0 + D); expect(withToday(done, 'D', [h(T0 + 3 * D + H)])[1].time).toBe(T0 + 3 * D); expect(withToday(done, 'D', [h(T0 + D)])[1].time).toBe(T0 + D);
  });
});

describe('the broker day when New York changes its clocks', () => {
  const at = (iso: string) => Date.parse(iso) / 1000, c = (iso: string) => bar(at(iso), 5, 6, 4, 5);
  it('Monday starts on Sunday evening, not on Saturday', () => {
    expect(withToday([c('2027-03-11T22:00:00Z')], 'D', [c('2027-03-14T21:00:00Z'), c('2027-03-14T22:00:00Z')])[1].time).toBe(at('2027-03-14T21:00:00Z')); // clocks forward
    expect(withToday([c('2027-03-11T22:00:00Z')], 'D', [c('2027-03-14T22:00:00Z')])[1].time).toBe(at('2027-03-14T21:00:00Z')); // a market that opens an hour late
    expect(withToday([c('2026-10-29T21:00:00Z')], 'D', [c('2026-11-01T22:00:00Z')])[1].time).toBe(at('2026-11-01T22:00:00Z')); // clocks back
    expect(withToday([c('2026-10-31T21:00:00Z')], 'D', [c('2026-11-01T21:00:00Z'), c('2026-11-01T22:00:00Z')])[1].time).toBe(at('2026-11-01T22:00:00Z')); // crypto: that day has 25 hours
  });
});

describe('what a trade does to the account', () => {
  const pos = (o: Partial<BotPosition>): BotPosition => ({ id: 'p', kind: 'position', symbol: 'A', side: 'buy', volume: 1, price: 100, stopLoss: 90, openedAt: 1, rate: 1, ...o }) as BotPosition;
  const path = (f: (i: number) => number, n = 200) => Array.from({ length: n }, (_, i) => bar(T0 + i * D, 1, 1, 1, f(i))), wave = (i: number) => 100 + 5 * Math.sin(i * 1.7), daily = { A: path(wave), B: path((i) => 3 * wave(i)) };
  it('doubling up is called doubling up', () => {
    const w = whatIf([pos({})], { symbol: 'B', side: 'buy', size: 1, entry: 300, stop: 280, rate: 1 }, { A: 100, B: 300 }, daily, 1000); expect(w).toMatchObject({ before: 10, after: 30, risk: 20, riskPct: 2, beforePct: 1, afterPct: 3, betsBefore: 1, betsAfter: 1 }); expect(w.same.map((x) => x.symbol)).toEqual(['A']);
    const o = whatIf([pos({})], { symbol: 'B', side: 'sell', size: 1, entry: 300, stop: 320, rate: 1 }, { A: 100, B: 300 }, daily, 1000); expect(o.same).toEqual([]); expect(o.offset.map((x) => x.symbol)).toEqual(['A']);
    expect(whatIf([], { symbol: 'A', side: 'buy', size: 2, entry: 100, stop: 95, rate: 1 }, { A: 100 }, daily, 1000)).toMatchObject({ before: 0, after: 10, betsBefore: 0, betsAfter: 1, trades: 0 }); expect(whatIf([], { symbol: 'A', side: 'buy', size: 2, entry: 100, stop: 95 }, { A: 100 }, daily).risk).toBeUndefined();
  });
  it('says so when a trade with no stop is the same bet, and when it cannot tell', () => {
    const add = { symbol: 'B', side: 'buy' as const, size: 1, entry: 300, stop: 280, rate: 1 }; expect(whatIf([pos({ stopLoss: undefined })], add, { A: 100, B: 300 }, daily, 1000)).toMatchObject({ same: [{ symbol: 'A' }], unsure: [], noStop: ['A'] });
    expect(whatIf([pos({})], add, { A: 100, B: 300 }, { B: daily.B }, 1000)).toMatchObject({ same: [], offset: [], unsure: ['A'] });
  });
  it('the bad-day replay puts a known crash on today’s size', () => {
    const c = path((i) => (i < 150 ? 100 : 80)); const b = badDay([pos({ volume: 10, rate: 0.5 })], { A: 200 }, { A: c }, { A: 4 }, 1000)!; expect(b.worst[0].v).toBeCloseTo(-200); expect(b.pct).toBeCloseTo(-20); expect(b.slip).toBe(10); expect(b.days).toBe(199); // 20% of 10 x 200 x 0.5
    expect(badDay([pos({ volume: 10, side: 'sell' })], { A: 200 }, { A: c }, {}, 1000)!.worst[0].v).toBeCloseTo(0); expect(badDay([pos({})], { A: 1 }, { A: c.slice(0, 100) }, {})).toBeNull(); expect(badDay([pos({}), pos({ symbol: 'Z' })], { A: 1 }, { A: c }, {})!.missing).toEqual(['Z']);
  });
});

describe('trend at three speeds, and its own move', () => {
  const closes = (f: (i: number) => number, n = 320) => Array.from({ length: n }, (_, i) => [i, f(i)] as [number, number]);
  it('a steady climb agrees at every speed, and a turn shows in the short one first', () => {
    const noise = (i: number) => 1 + 0.01 * Math.sin(i * 2.3), up = speedsOf(closes((i) => 100 * 1.003 ** i * noise(i)), 100 * 1.003 ** 320)!; expect(up.every((x) => x > 1)).toBe(true);
    const turn = speedsOf(closes((i) => 100 * 1.003 ** Math.min(i, 300) * 0.985 ** Math.max(0, i - 300) * noise(i)), 100 * 1.003 ** 300 * 0.985 ** 20)!; expect(turn[0]).toBeLessThan(-1); expect(turn[2]).toBeGreaterThan(0); expect(speedsOf(closes(() => 1, 300), 1)).toBeUndefined();
  });
  it('gets the link and the leftover right, and coin tosses are flagged about as often as luck says', () => {
    const m = new Map(Array.from({ length: 120 }, (_, i) => [i, normal()])), mk = (beta: number, own: number) => new Map([...m].map(([d, v]) => [d, beta * v + own * normal()]));
    const o = ownMove(mk(1.5, 0.5), m, 'US500', 5, 2)!; expect(o.beta).toBeCloseTo(1.5, 0); expect(o.pct).toBeCloseTo(2, 0); expect(o.z).toBeGreaterThan(3); expect(ownMove(new Map([...m].slice(0, 50)), m, 'x', 1, 1)).toBeUndefined();
    let hit = 0; for (let i = 0; i < 1500; i++) { const t = normal(); if (Math.abs(ownMove(mk(1, 1), m, 'x', t + normal(), t)!.z) >= 2.5) hit++; } expect(hit).toBeGreaterThan(5); expect(hit).toBeLessThan(45); // luck alone: about 1 in 80, so 19 or so
  });
  it('measures a share against its own exchange’s index, counts double listings once, and scores currencies not pairs', () => {
    const has = (s: string) => ['AUS200', 'US500'].includes(s); expect([homeOf('BHP.AU', has), homeOf('AAPL.US-24', has), homeOf('VOD.UK', has), homeOf('EURUSD', has)]).toEqual(['AUS200', 'US500', null, null]);
    const r = (symbol: string, strength: number) => ({ symbol, section: 'Forex', strength }) as MarketRow; expect(onceEach([r('AAPL.US', 1), r('AAPL.US-24', 1), r('X', 1)])).toHaveLength(2);
    const c = currencies([r('USDJPY', 2), r('EURUSD', -2), r('GBPUSD', -2), r('USDCHF', 2)]); expect(c).toEqual([{ name: 'USD', strength: 2, up: 4, n: 4 }]);
    expect(middleReturns([1, 2, 3, 4, 50].map((x) => new Map([[1, x]]))).get(1)).toBe(3); expect(returnsOf([[1, 100], [2, 110]]).get(2)).toBeCloseTo(10);
  });
});
