// The deeper analytics, checked on made-up markets where the answer is known beforehand.
import { describe, expect, it } from 'vitest';
import { afterDays, marketBase, marketRow, matrix, partners, profile, ranked, sameThing, type MarketRow } from '../shared/profile';
import { MarketBook } from '../server/marketbook';
import type { Candle } from '../shared/types';

const D = 86400, T0 = Date.UTC(2024, 0, 1, 22) / 1000; // a Monday evening
const day = (i: number, close: number, half = 1, open = close): Candle => ({ time: T0 + i * D, open, high: Math.max(open, close) + half, low: Math.min(open, close) - half, close, volume: 1 });
let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };

describe('what follows certain days', () => {
  it('finds a market that always bounces after a fall, and leaves the last day out because its next day has not happened', () => {
    const d = Array.from({ length: 400 }, (_, i) => day(i, i % 4 === 3 ? 97 : 100 + (i % 4))); // 100, 101, 102, then a fall to 97, then up again
    const big = afterDays(d).find((a) => a.name.startsWith('A big down day'))!;
    expect(big.up).toMatchObject({ pct: 100 }); expect(big.differs).toBe(true); expect(big.now).toBe(true); expect(big.any).toBe(75);
    expect(big.up.n).toBe(d.filter((_, i) => i >= 21 && i < 399 && i % 4 === 3).length);
  });
  it('sees nothing special in a coin toss', () => {
    let p = 1000; const d = Array.from({ length: 2000 }, (_, i) => { p += rnd() < 0.5 ? -5 : 5; return day(i, p, 1); });
    const a = afterDays(d); expect(a).toHaveLength(6); expect(a.filter((x) => x.differs).length).toBeLessThanOrEqual(1);
  });
});

describe('the profile of one market', () => {
  const d = Array.from({ length: 300 }, (_, i) => day(i, 100 + (i % 2), i >= 280 ? 4 : 1)), hours: Candle[] = [];
  for (let i = 0; i < 300; i++) for (let h = 0; h < 24; h++) { const t = T0 + i * D + h * 3600, busy = new Date(t * 1000).getUTCHours() === 14; hours.push({ time: t, open: 100, high: 100 + (busy ? 3 : 1), low: 100, close: 100, volume: 1 }); }
  const p = profile(d, hours, 'UTC')!;
  it('knows days have become bigger than nearly all of the last year', () => { expect(p.vol.rank).toBe(100); expect(p.vol.now).toBeGreaterThan(2 * p.vol.usual); expect(p.vol.line).toHaveLength(250); });
  it('puts every daily change into exactly one column', () => { expect(p.moves.n).toBe(299); expect(p.moves.bins.reduce((s, b) => s + b.n, 0)).toBe(299); expect(p.moves.worst.pct).toBeCloseTo(100 * (100 / 101 - 1)); expect(p.moves.best.pct).toBeCloseTo(1); });
  it('finds the busy hour, three times an ordinary one', () => { const c = p.clock!, at = (h: number) => c.cells.find((x) => x.hour === h && x.day === 3)!; expect(c.busiest).toBe(14); expect(at(14).x / at(9).x).toBeCloseTo(3); expect(new Set(c.cells.map((x) => x.day)).size).toBe(7); });
  it('says nothing about a market with too little history', () => { expect(profile(d.slice(0, 80), hours, 'UTC')).toBeNull(); });
});

describe('markets side by side', () => {
  const row = (s: string, d: Candle[], today?: Candle) => marketRow(marketBase(s, 'Indices', d)!, today, d[d.length - 1].time + D);
  const steady = Array.from({ length: 300 }, (_, i) => day(i, 100 + i, 1));
  it('measures change, place in the year and size from the right days', () => {
    const r = row('A', steady, { ...day(300, 402, 0, 399), high: 404, low: 398 });
    expect(r.prev).toBe(399); expect(r.dayPct).toBeCloseTo(100 * (402 / 399 - 1)); expect(r.r5).toBeCloseTo(100 * (402 / 395 - 1)); expect(r.r20).toBeCloseTo(100 * (402 / 380 - 1)); expect(r.above50 && r.above200).toBe(true); expect(r.usedPct).toBe(300); expect(r.place).toBe(99);
    const shut = row('A', steady); expect(shut.prev).toBe(398); expect(shut.usedPct).toBeUndefined(); expect(shut.r5).toBeCloseTo(100 * (399 / 394 - 1)); // between days: the last finished day against the one before
  });
  it('strength is fair between a quiet market and one that swings ten times as far', () => {
    const wave = (k: number) => Array.from({ length: 200 }, (_, i) => day(i, 1000 + k * (Math.sin(i / 3) + i * 0.02), k)), a = row('Q', wave(1)), b = row('W', wave(10));
    expect(Math.abs(b.r20!)).toBeGreaterThan(5 * Math.abs(a.r20!)); expect(b.strength! / a.strength!).toBeGreaterThan(0.85); expect(b.strength! / a.strength!).toBeLessThan(1.15);
  });
  const f = (i: number) => 100 + 5 * Math.sin(i * 1.3), g = (i: number) => 100 + 5 * Math.cos(i * i), base = (s: string, h: (i: number) => number) => marketBase(s, 'x', Array.from({ length: 90 }, (_, i) => day(i, h(i))))!;
  it('finds what moves with a market and what moves against it, counts one thing traded two ways once, and never lists a weak match', () => {
    const all = [base('AAA', f), base('AAA-24', f), base('TWIN.US', f), base('TWIN.US-24', f), base('OPP', (i) => 1e4 / f(i)), base('ODD', g)], m = matrix(all.slice(4).concat(all[0])), p = partners(all[0], all);
    expect(p.alike).toEqual([{ symbol: 'TWIN.US', corr: 1 }]); expect(p.opposite).toEqual([{ symbol: 'OPP', corr: -1 }]); expect(m.m[0][2]).toBe(-1); expect(m.m[2][0]).toBe(-1); expect(m.m[1][1]).toBe(1); expect(sameThing('XAUUSD-F', 'XAUUSD')).toBe(true); expect(sameThing('XAUUSD', 'XAUEUR')).toBe(false);
  });
  it('ranks leave out a share split and a market that has stopped trading', () => {
    const r = (symbol: string, o: Partial<MarketRow>) => ({ symbol, trend: 1, move: 0.1, usedPct: 10, place: 50, sizeRank: 50, ...o }) as MarketRow, rows = [r('A', { trend: 2, agree: true }), r('SPLIT', { trend: 3, agree: true, jump: true }), r('DEAD', { trend: 3, agree: true, stale: true }), r('B', { trend: -3, agree: true, place: 0, move: -2 }), r('A-24', { trend: 2, agree: true }), r('MIXED', { trend: 2.5 })];
    expect(ranked(rows, 'strongest').map((x) => x.symbol)).toEqual(['A']); expect(ranked(rows, 'weakest')[0].symbol).toBe('B'); expect(ranked(rows, 'moving')[0].symbol).toBe('B'); expect(ranked(rows, 'low')[0].symbol).toBe('B');
    expect(marketBase('S', 'x', steady.map((c, i) => (i > 280 ? { ...c, open: c.open / 2, high: c.high / 2, low: c.low / 2, close: c.close / 2 } : c)))!.jump).toBe(true);
  });
  it('the book covers every market the broker lists, puts today on, and asks again when a day is missing', () => {
    const last = steady[steady.length - 1].time, now = last + D + 5 * 3600; const app: any = { addToday(d: Candle[], _w: Candle[], h: Candle[], n: number) { const start = Math.floor((n - T0) / D) * D + T0, p = h.filter((c) => c.time >= start); if (d[0].time < start && p.length) d.push({ ...p[0], close: p[p.length - 1].close }); } };
    const b = new MarketBook(app, false, () => now); b.names([{ name: 'EURUSD' }, { name: 'BHP.AU' }, { name: 'US500' }]); for (const s of ['EURUSD', 'BHP.AU', 'US500']) b.daily(s, steady);
    expect(b.rank('strongest').of).toBe(3); expect(b.rank('high', 'Shares and other').rows.map((r) => r.symbol)).toEqual(['BHP.AU']);
    expect(b.today('US500', [{ ...day(300, 420), time: last + D + 3600 }])).toBe(true); expect(b.rank('moving').rows[0]).toMatchObject({ symbol: 'US500', price: 420, prev: 399 });
    const later = new MarketBook(app, false, () => now + D); later.daily('US500', steady); expect(later.today('US500', [{ ...day(300, 420), time: last + D + 4 * 3600 }, { ...day(301, 430), time: last + 2 * D + 3600 }])).toBe(false); // yesterday is not in the daily candles yet
    b.names([{ name: 'EURUSD' }]); expect(b.has('US500')).toBe(false);
  });
});
