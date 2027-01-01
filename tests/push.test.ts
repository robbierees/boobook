// Push, and Breaks and retests. Made-up candles only.
import { describe, expect, it } from 'vitest';
import push from '../shared/indicators/plugins/push';
import breaks from '../shared/indicators/plugins/breaks-retests';
import { defaultParams, drawnOnce } from '../shared/indicators/api';
import { breakReads, pushBase, pushRead } from '../shared/engine/boobook';
import { readableOutput } from '../shared/catalogue';
import { TF_SECONDS } from '../shared/timeframes';
import type { Candle, Tf } from '../shared/types';

const T0 = Date.UTC(2026, 0, 5) / 1000; let seed = 9; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
/** 15-minute candles, twice as big from 14:00 to 15:00 each day */
const m15: Candle[] = []; { let p = 100; for (let i = 0; i < 96 * 60; i++) { const k = i % 96 >= 56 && i % 96 < 60 ? 2 : 1, open = p; p += (rnd() - 0.5) * 0.2 * k; m15.push({ time: T0 + i * 900, open, close: p, high: Math.max(open, p) + 0.05 * k, low: Math.min(open, p) - 0.05 * k, volume: 1 }); } }
const build = (c: Candle[], s: number) => { const out: Candle[] = []; for (const x of c) { const t = Math.floor(x.time / s) * s, l = out[out.length - 1]; if (l?.time === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; } else out.push({ ...x, time: t }); } return out; };
const at = (tf: Tf, n: number) => { const c = build(m15.slice(0, n), TF_SECONDS[tf]); return pushRead(c, c, tf, 'UTC'); };

describe('Push', () => {
  it('measures a candle against the same time on earlier days, so a busy hour is not called big', () => {
    const r = at('15m', m15.length), hour = (x: { time: number }) => Math.floor((x.time % 86400) / 3600), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(r.filter((x) => hour(x) === 14).map((x) => x.usual)) / mean(r.filter((x) => hour(x) === 3).map((x) => x.usual))).toBeCloseTo(2, 0);
    expect(mean(r.filter((x) => hour(x) === 14).map((x) => x.size))).toBeCloseTo(mean(r.filter((x) => hour(x) === 3).map((x) => x.size)), 0);
  });
  it('the normal size is the middle one of the last ten at that time', () => {
    const r = at('15m', m15.length), i = 96 * 43 + 33, v = Array.from({ length: 10 }, (_, k) => m15[i - 96 * (k + 1)]).map((c) => c.high - c.low).sort((a, b) => a - b), x = r.find((q) => q.time === m15[i].time)!;
    expect(x.usual).toBeCloseTo((v[4] + v[5]) / 2, 9); expect(x.size).toBeCloseTo((Math.max(m15[i].high, m15[i - 1].close) - Math.min(m15[i].low, m15[i - 1].close)) / x.usual, 9);
  });
  it('never changes a finished bar when later candles arrive, on any timeframe', () => {
    for (const tf of ['15m', '1h', '4h', 'D'] as Tf[]) { const late = new Map(at(tf, m15.length).map((x) => [x.time, x])), now = at(tf, 96 * 45 + 7); expect(now.length).toBeGreaterThan(tf === 'D' ? 1 : 10); for (const x of now.slice(0, -1)) expect(late.get(x.time)).toEqual(x); }
  });
  it('a fast chart uses 15-minute candles for what is normal, never ones from later', () => {
    expect(pushBase('1m')).toBe('15m'); expect(pushBase('1h')).toBe('1h'); const end = 96 * 30, c: Candle[] = Array.from({ length: 120 }, (_, i) => ({ time: T0 + end * 900 + i * 60, open: 100, close: 100.02, high: 100.03, low: 99.99, volume: 1 }));
    const a = pushRead(c, m15.slice(0, end), '1m', 'UTC'), b = pushRead(c, m15, '1m', 'UTC'); expect(a.length).toBeGreaterThan(60); expect(b).toEqual(a);
  });
  it('rises for buyers, falls for sellers and stays inside 100', () => {
    const go = (d: number) => { const last = m15[m15.length - 1], c = [...m15, ...Array.from({ length: 12 }, (_, i) => ({ time: last.time + 900 * (i + 1), open: last.close + d * i, close: last.close + d * (i + 1), high: last.close + d * i + Math.max(0, d), low: last.close + d * i + Math.min(0, d), volume: 1 }))]; return pushRead(c, c, '15m', 'UTC').pop()!; };
    expect(go(0.6)).toMatchObject({ big: true }); expect(go(0.6).push).toBeGreaterThan(90); expect(go(-0.6).push).toBeLessThan(-90); expect(go(9).push).toBeLessThanOrEqual(100);
    for (const x of at('15m', m15.length)) expect(x.big).toBe(x.size >= 1.2);
  });
  it('one huge candle the other way shows as a tall bar, and a gap counts as a move', () => {
    const last = m15[m15.length - 1], run = Array.from({ length: 12 }, (_, i) => ({ time: last.time + 900 * (i + 1), open: last.close + 0.3 * i, close: last.close + 0.3 * (i + 1), high: last.close + 0.3 * (i + 1), low: last.close + 0.3 * i, volume: 1 })), end = run[11], t = end.time + 900;
    const read = (x: Candle) => { const c = [...m15, ...run, x]; return pushRead(c, c, '15m', 'UTC').pop()!; };
    const fall = read({ time: t, open: end.close, high: end.close, low: end.close - 4, close: end.close - 4, volume: 1 }), gap = read({ time: t, open: end.close - 4, high: end.close - 3.9, low: end.close - 4, close: end.close - 3.9, volume: 1 });
    for (const x of [fall, gap]) { expect(x.push).toBeLessThan(-80); expect(x.big).toBe(true); }
  });
  it('a weekend is measured against weekends once there are enough', () => {
    const c = m15.map((x) => { const d = new Date(x.time * 1000).getUTCDay(), q = d === 0 || d === 6 ? 0.25 : 1, mid = x.open; return { ...x, close: mid + (x.close - mid) * q, high: mid + (x.high - mid) * q, low: mid + (x.low - mid) * q }; });
    const r = pushRead(c, c, '15m', 'UTC').slice(-96 * 21), by = (w: boolean) => r.filter((x) => { const d = new Date(x.time * 1000).getUTCDay(); return (d === 0 || d === 6) === w; }), mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    expect(mean(by(true).map((x) => x.usual)) / mean(by(false).map((x) => x.usual))).toBeCloseTo(0.25, 1);
  });
  it('a market that trades a few hours a day, or a timeframe with too little past, is left blank and not guessed', () => { expect(at('15m', 96 * 6)).toEqual([]); expect(pushRead([], [], '1h', 'UTC')).toEqual([]); const flat = m15.slice(0, 2000).map((c) => ({ ...c, open: 1, high: 1, low: 1, close: 1 })); expect(pushRead(flat, flat, '15m', 'UTC')).toEqual([]); });
  it('draws coloured bars, and tells the AI what each one means', () => {
    const out = push.compute({ symbol: 'X', tf: '15m', candles: m15, params: defaultParams(push), session: { tz: 'UTC', open: '00:00', close: '23:59' }, other: () => m15 }), l = out.lines![0]; expect(l.bars).toEqual([-100, 100]); expect(new Set(l.points.map((p) => p.color)).size).toBe(4);
    expect(JSON.stringify(readableOutput(out, 5, (t) => t))).toMatch(/(buyers|sellers), candle \d\.\dx normal for this time/);
  });
});

describe('copies of the same indicator', () => {
  it('our own are drawn once; copies with other settings, and other indicators, are all drawn', () => {
    const i = (id: string, plugin: string, params = {}, visible = true) => ({ id, plugin, params, visible }), on = drawnOnce([i('a', 'push', { length: 8 }, false), i('b', 'push', { length: 8 }), i('c', 'push', { length: 8 }), i('d', 'push', { length: 20 }), i('e', 'ema', { period: 20 }), i('f', 'ema', { period: 20 }), i('g', 'support-resistance', { a: 1 }), i('h', 'support-resistance', { a: 2 })]);
    expect(on.map((x) => x.id)).toEqual(['b', 'd', 'e', 'f', 'g']);
  });
});
describe('Breaks and retests', () => {
  const path = (v: number[]): Candle[] => v.map((x, i) => ({ time: T0 + i * 900, open: i ? v[i - 1] : x, close: x, high: Math.max(x, i ? v[i - 1] : x) + 0.1, low: Math.min(x, i ? v[i - 1] : x) - 0.1, volume: 1 }));
  const wave = [...Array.from({ length: 20 }, (_, i) => 100 + (i % 2) * 0.5), ...[101, 102, 103, 104, 105], ...[104, 103, 102, 101, 100.5, 100, 100.5, 100, 100.5, 101]], go = (after: number[]) => breakReads(path([...wave, ...after])).filter((b) => b.high && Math.abs(b.price - 105.1) < 1e-9);
  const up = [102, 103, 104, 106];
  it('closed back inside is "Came back"', () => { expect(go([...up, 107, 104])).toMatchObject([{ end: 'Came back', price: 105.1 }]); });
  it('back to the line and away again is "Retest held", given only when the wait is over', () => { const t = [...up, 107, 108, 106, 105.4, 107]; expect(go(t)[0].end).toBeUndefined(); expect(go([...t, ...Array(14).fill(108)])).toMatchObject([{ end: 'Retest held' }]); });
  it('no retest is "Kept going"', () => { expect(go([...up, ...Array.from({ length: 18 }, (_, i) => 108 + i * 0.1)])).toMatchObject([{ end: 'Kept going' }]); });
  it('a bigger high stays until price closes through it, even after smaller ones', () => {
    const small = [102, 103, 102, 101, 100.5, 100, 100.5, 100, 100.5, 101, 100.5], r = breakReads(path([...wave, ...small, 101, 102, 103.5, 104.5, 106, 107])).filter((b) => b.high);
    expect(r.map((b) => b.price)).toEqual(expect.arrayContaining([103.1, 105.1]));
  });
  it('one candle through two highs at once is one break, of the further one', () => { const small = [102, 103, 102, 101, 100.5, 100, 100.5, 100, 100.5, 101, 100.5], r = breakReads(path([...wave, ...small, 107])).filter((b) => b.high && b.price > 103); expect(r.map((b) => b.price)).toEqual([105.1]); });
  it('a wick through the line is not a break', () => { const c = path([...wave, 102, 103, 104]); c[c.length - 1].high = 109; expect(breakReads(c).filter((b) => b.high && b.from > T0 + 20 * 900)).toEqual([]); });
  it('an answer never changes once given, and the candle still forming is not read', () => {
    const late = new Map(breakReads(m15).map((b) => [`${b.from}|${b.high}|${b.broke}`, b])); let n = 0;
    for (let k = 400; k < m15.length; k += 397) for (const b of breakReads(m15.slice(0, k))) if (b.end) { expect(late.get(`${b.from}|${b.high}|${b.broke}`)).toEqual(b); n++; } expect(n).toBeGreaterThan(50);
    const run = (c: Candle[]) => breaks.compute({ symbol: 'X', tf: '15m', candles: c, params: defaultParams(breaks), session: { tz: 'UTC', open: '00:00', close: '23:59' }, other: () => [] }), wild = m15.slice(0, 900).map((c) => ({ ...c })); const a = run(wild); wild[899] = { ...wild[899], close: 500, high: 500 }; expect(run(wild)).toEqual(a); expect(a.segments!.length).toBeLessThanOrEqual(6);
  });
  it('neither claims to predict', () => { for (const p of [push, breaks]) expect(p.about).toMatch(/does not predict/); });
});
