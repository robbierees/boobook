import { describe, expect, it } from 'vitest';
import { askOf, bookOf, countAfter, justNow, momentsOf, sessionsOf, STEPS, tapeOf, type Ask } from '../shared/happened';
import { zonedToUnix } from '../shared/sessions';
import type { Candle } from '../shared/types';

// a made-up index that trades nearly round the clock, with the New York clock changes in it
const DAY = 86400, NY = 'America/New_York', from = Date.UTC(2021, 0, 3) / 1000, to = Date.UTC(2023, 5, 30) / 1000;
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) - 0.5;
const bars: Candle[] = [], daily: Candle[] = []; let last = 4000;
for (let d = from; d < to; d += DAY) {
  const z = new Date(d * 1000), a = zonedToUnix(NY, z.getUTCFullYear(), z.getUTCMonth() + 1, z.getUTCDate(), 18, 0), dow = z.getUTCDay(); if (dow > 4) continue; const holiday = z.getUTCMonth() === 6 && z.getUTCDate() === 3; let first: Candle | null = null;
  last *= 1 + rnd() * 0.012;
  for (let t = a; t < a + 23 * 3600; t += 900) { if (holiday && t >= a + 19 * 3600) break; const o = last, c = o * (1 + rnd() * 0.0022), b = { time: t, open: o, high: Math.max(o, c) * 1.0003, low: Math.min(o, c) * 0.9997, close: c, volume: 1 }; last = c; bars.push(b); if (!first) daily.push((first = { ...b })); else { first.high = Math.max(first.high, b.high); first.low = Math.min(first.low, b.low); first.close = c; } }
}
const book = bookOf('US500', '', tapeOf([bars.slice(0, 9000), bars.slice(8990)]), daily), fx = bookOf('AUDUSD', '', tapeOf([bars]), daily);
/** The same question answered the slow, obvious way: no shared code beyond the clock. */
function plain(ask: Ask) {
  const days: { open: number; close: number; o: number; c: number }[] = [], byTime = new Map(bars.map((b) => [b.time, b]));
  for (let d = from; d <= to; d += DAY) { const z = new Date(d * 1000), g = (h: number, m: number) => zonedToUnix(NY, z.getUTCFullYear(), z.getUTCMonth() + 1, z.getUTCDate(), h, m), open = g(9, 30), close = g(16, 0); if (z.getUTCDay() % 6 === 0) continue; const a = byTime.get(open), inside = bars.filter((b) => b.time >= open && b.time < close); if (a) days.push({ open, close: inside.length === 26 ? close : -close, o: a.open, c: inside[inside.length - 1].close }); }
  const end = (d: { close: number }) => Math.abs(d.close), far = days.map((d, i) => { if (!i) return 0; const w = bars.filter((b) => b.time >= end(days[i - 1]) && b.time < end(d)); return Math.max(days[i - 1].c, ...w.map((b) => b.high)) - Math.min(days[i - 1].c, ...w.map((b) => b.low)); });
  const out: { t: number; r: (number | null)[]; lo: (number | null)[] }[] = [];
  for (let i = 15; i < days.length; i++) {
    const d = days[i], unit = far.slice(i - 14, i).reduce((s, v) => s + v, 0) / 14; if (d.close < 0) continue; let t = 0, p = 0, v = 0;
    if (ask.kind === 'gap') { if (days[i - 1].close < 0) continue; t = d.open; p = d.o; v = (d.o - days[i - 1].c) / unit; } else if (ask.kind === 'day') { if (days[i - 1].close < 0) continue; t = d.close; p = d.c; v = (d.c - days[i - 1].c) / unit; } else { t = d.open + 3600; p = byTime.get(d.open + 2700)!.close; v = (p - d.o) / unit; }
    if (ask.dir === 'up' ? v < ask.size : v > -ask.size) continue;
    const k0 = ask.kind === 'day' ? i : i - 1, ends = STEPS.map((s) => (s === '1h' ? t + 3600 : s === '4h' ? t + 14400 : days[k0 + s] ? end(days[k0 + s]) : 0));
    const look = ends.map((e, k) => { const w = bars.filter((b) => b.time >= t && b.time < e); if (!e || !w.length || (k < 2 && w[w.length - 1].time !== e - 900)) return [null, null]; return [(100 * (w[w.length - 1].close - p)) / p, (100 * (Math.min(p, ...w.map((b) => b.low)) - p)) / p]; });
    out.push({ t, r: look.map((x) => x[0]), lo: look.map((x) => x[1]) });
  }
  return out;
}
describe('what happened after', () => {
  it('finds the same cases and the same paths as a slow, separate count', () => {
    for (const ask of [{ kind: 'gap', dir: 'down', size: 0.1 }, { kind: 'day', dir: 'up', size: 1 }, { kind: 'hour', dir: 'up', size: 0.25 }] as Ask[]) {
      const a = countAfter(book, ask), b = plain(ask); expect(b.length).toBeGreaterThan(8); expect(a.paths.map((x) => x.t).reverse()).toEqual(b.map((x) => x.t));
      [...a.paths].reverse().forEach((x, i) => STEPS.forEach((_, k) => { if (b[i].r[k] === null) expect(x.r[k]).toBeNull(); else { expect(x.r[k]!).toBeCloseTo(b[i].r[k]!, 2); expect(x.lo[k]!).toBeCloseTo(b[i].lo[k]!, 2); } }));
      const s = a.steps[2]!, v = b.map((x) => x.r[2]).filter((y): y is number => y !== null); expect(s.n).toBe(v.length); expect(s.up).toBe(v.filter((y) => y > 0).length);
    }
  }, 60000);
  it('never lets later candles change an earlier case', () => {
    const cut = bars[Math.floor(bars.length * 0.6)].time, b2 = bookOf('US500', '', tapeOf([bars.filter((b) => b.time < cut)]), daily.filter((d) => d.time < cut)), ask: Ask = { kind: 'day', dir: 'down', size: 0.75 }, a = momentsOf(book, ask).cases.filter((m) => m.t < cut - DAY), b = momentsOf(b2, ask).cases.filter((m) => m.t < cut - DAY); expect(a.length).toBeGreaterThan(5); expect(b).toEqual(a);
  });
  it('keeps half days out, and uses the share market\u2019s own hours whatever the clocks do', () => {
    const half = book.days.filter((d) => !d.whole); expect(half.length).toBeGreaterThan(0); for (const d of book.days.filter((x) => x.whole)) expect(d.close - d.open).toBe(6.5 * 3600);
    const times = new Set(momentsOf(book, { kind: 'gap', dir: 'any', size: 0 }).usual.map((m) => m.t)); for (const d of half) expect(times.has(d.open)).toBe(false);
  });
  it('compares news with ordinary days at the same time, and only counts the direction it is asked for', () => {
    const times = book.days.filter((d, i) => i > 20 && i % 21 === 0).map((d) => d.open - 3600), news = { tz: NY, times }, any = momentsOf(book, { kind: 'news', dir: 'any', size: 0 }, undefined, news), up = momentsOf(book, { kind: 'news', dir: 'up', size: 0 }, undefined, news), down = momentsOf(book, { kind: 'news', dir: 'down', size: 0 }, undefined, news);
    expect(any.cases.map((m) => m.t)).toEqual(times); expect(any.usual.length).toBeGreaterThan(300); expect(up.cases.length + down.cases.length).toBe(times.length); expect(up.cases.every((m) => m.move! > 0)).toBe(true); expect(up.cases[0].t % 1800).toBe(times[0] % 1800);
  });
  it('leaves out anything that runs across a bad day or a change of contract, and says when a market cannot be asked something', () => {
    const ask: Ask = { kind: 'day', dir: 'up', size: 0.75 }, clean = countAfter(book, ask), day = daily.find((d) => d.time > clean.paths[10].t + DAY)!.time, spoilt = countAfter({ ...book, bad: [day] }, ask); expect(spoilt.paths[10].r[11]).toBeNull(); expect(spoilt.steps[11]!.n).toBeLessThan(clean.steps[11]!.n);
    const roll = countAfter({ ...book, cuts: Float64Array.from([clean.paths[10].t + 7200]) }, ask); expect(roll.paths[10].r[0]).not.toBeNull(); expect(roll.paths[10].r[2]).toBeNull();
    expect(momentsOf(fx, { kind: 'gap', dir: 'up', size: 0.1 }).cases.length).toBeGreaterThanOrEqual(0); expect(fx.gaps).toBe(false); expect(fx.hour!.name).toBe('London'); expect(momentsOf(fx, { kind: 'hour', dir: 'up', size: 0.1 }).cases.length).toBeGreaterThan(20);
  });
  it('shows no percentage from a handful, and counts overlapping cases once', () => {
    const r = countAfter(book, { kind: 'day', dir: 'up', size: 0.75 }), s = r.steps[11]!; expect(s.apart).toBeLessThan(s.n); if (s.apart < 30) { expect(s.verdict).toBe('few'); expect(s.odds.pct).toBeUndefined(); }
  });
  it('knows what has just happened, and Tokyo\u2019s longer day', () => {
    const c = momentsOf(book, { kind: 'day', dir: 'up', size: 1 }).cases.at(-1)!; const till = (t: number) => bookOf('US500', '', tapeOf([bars.filter((b) => b.time < t)]), daily.filter((d) => d.time < t)); expect(justNow(till(c.t + 3600), [], [], c.t + 3600)).toContainEqual({ kind: 'day', dir: 'up', size: expect.any(Number) }); expect(justNow(till(c.t + 3600), [], [], c.t + 3 * DAY)).toEqual([]);
    const jp: Candle[] = []; for (let t = Date.UTC(2024, 9, 28) / 1000; t < Date.UTC(2024, 10, 9) / 1000; t += 900) jp.push({ time: t, open: 5, high: 6, low: 4, close: 5, volume: 1 }); const s = sessionsOf('JPN225', tapeOf([jp]), []); expect(s.filter((d) => d.whole).map((d) => (d.close - d.open) / 3600)).toEqual(expect.arrayContaining([6, 6.5])); expect(s.findIndex((d) => d.close - d.open === 6.5 * 3600)).toBeGreaterThan(3);
  });
  it('reads a question safely', () => { expect(askOf('gap', 'sideways', '9', 0)).toEqual({ kind: 'gap', dir: 'any', size: 0.25 }); expect(askOf('nope', 'up', 1, '')).toBeUndefined(); expect(askOf('news', 'up', undefined, 'fed')).toEqual({ kind: 'news', dir: 'up', size: 0, what: 'fed' }); });
});
