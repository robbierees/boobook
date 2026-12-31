import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import type { IndicatorPlugin } from '../shared/indicators/api';
import { defaultParams } from '../shared/indicators/api';
import type { Candle } from '../shared/types';

// The second batch of indicators taken from the trading-signals library. The library does the maths; here each one
// is worked out again by hand from its textbook definition and compared, on made-up candles and (when the temporary
// scratch-real folder is there) on real prices. The last 150 candles are compared, after any start-up has washed out.
const mods = import.meta.glob('../shared/indicators/plugins/*.ts', { eager: true }) as Record<string, { default: IndicatorPlugin }>;
const P: Record<string, IndicatorPlugin> = {}; for (const m of Object.values(mods)) P[m.default.id] = m.default;

function madeUp(): Candle[] {
  let p = 5000, seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648), out: Candle[] = [];
  for (let i = 0; i < 900; i++) { const o = p + (rnd() - 0.5) * 3; p = o + (rnd() - 0.5 + 0.05 * Math.sin(i / 90)) * 14; out.push({ time: 1700000100 + i * 900, open: o, high: Math.max(o, p) + rnd() * 5, low: Math.min(o, p) - rnd() * 5, close: p, volume: 1 + Math.floor(rnd() * 400) }); }
  return out;
}
const sets: { name: string; c: Candle[] }[] = [{ name: 'made-up candles', c: madeUp() }];
if (existsSync('scratch-real')) for (const f of readdirSync('scratch-real').filter((x) => x.endsWith('.json'))) { const j = JSON.parse(readFileSync(`scratch-real/${f}`, 'utf8')); sets.push({ name: `real ${j.symbol} daily`, c: j.d }, { name: `real ${j.symbol} 15m`, c: (j.m15 as Candle[]).filter((k) => k.time % 900 === 0) }); }

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
const win = <T,>(v: T[], i: number, n: number) => v.slice(i - n + 1, i + 1);
/** Each indicator by hand: its value at candle i (default settings). */
const HAND: Record<string, (c: Candle[], i: number) => number> = {
  accelerator: (c, i) => { const mid = c.map((k) => (k.high + k.low) / 2), ao = (k: number) => mean(win(mid, k, 5)) - mean(win(mid, k, 34)); return ao(i) - mean([0, 1, 2, 3, 4].map((b) => ao(i - b))); },
  'ts-ibs': (c, i) => (c[i].high > c[i].low ? (c[i].close - c[i].low) / (c[i].high - c[i].low) : 0.5),
  'ts-imi': (c, i) => { const w = win(c, i, 14), up = w.reduce((a, k) => a + Math.max(0, k.close - k.open), 0), dn = w.reduce((a, k) => a + Math.max(0, k.open - k.close), 0); return up + dn ? (100 * up) / (up + dn) : 50; },
  'ts-psy-line': (c, i) => { let up = 0; for (let k = i - 11; k <= i; k++) if (c[k].close > c[k - 1].close) up++; return (100 * up) / 12; },
  'ts-mcginley': (c, i) => { let md = mean(c.slice(0, 14).map((k) => k.close)); for (let k = 14; k <= i; k++) md += (c[k].close - md) / (14 * (c[k].close / md) ** 4); return md; },
  'ts-chaikin-vol': (c, i) => { const a = 2 / 11; let e = c[0].high - c[0].low; const hist = [e]; for (let k = 1; k <= i; k++) { e += a * (c[k].high - c[k].low - e); hist.push(e); } return (100 * (hist[i] - hist[i - 10])) / hist[i - 10]; },
  'ts-williams-ad': (c, i) => { let t = 0; for (let k = 1; k <= i; k++) { const pc = c[k - 1].close; if (c[k].close > pc) t += c[k].close - Math.min(c[k].low, pc); else if (c[k].close < pc) t += c[k].close - Math.max(c[k].high, pc); } return t; },
  'ts-mad': (c, i) => { const w = win(c, i, 20).map((k) => k.close), m = mean(w); return mean(w.map((x) => Math.abs(x - m))); },
  'ts-rs-vol': (c, i) => Math.sqrt(mean(win(c, i, 14).map((k) => Math.log(k.high / k.close) * Math.log(k.high / k.open) + Math.log(k.low / k.close) * Math.log(k.low / k.open)))),
  'ts-rci': (c, i) => { // Spearman's rank correlation between "how recent" and "how high", times 100
    const w = win(c, i, 9).map((k) => k.close), n = 9; let d2 = 0;
    w.forEach((x, k) => { const timeRank = n - k, priceRank = w.filter((y) => y > x).length + (w.filter((y) => y === x).length + 1) / 2; d2 += (timeRank - priceRank) ** 2; });
    return (1 - (6 * d2) / (n * (n * n - 1))) * 100;
  },
  'ts-forecast-osc': (c, i) => { // straight line of best fit through the 14 closes before this one, read off one step further on
    const y = c.slice(i - 14, i).map((k) => k.close), n = 14, xm = (n - 1) / 2, ym = mean(y);
    let sxy = 0, sxx = 0; y.forEach((v, x) => { sxy += (x - xm) * (v - ym); sxx += (x - xm) ** 2; });
    const slope = sxy / sxx, forecast = ym + slope * (n - xm);
    return (100 * (c[i].close - forecast)) / c[i].close;
  },
  'ts-market-fi': (c, i) => (c[i].volume ? (c[i].high - c[i].low) / c[i].volume : 0),
  'ts-gopalakrishnan': (c, i) => { const w = win(c, i, 14), r = Math.max(...w.map((k) => k.high)) - Math.min(...w.map((k) => k.low)); return r ? Math.log(r) / Math.log(14) : 0; },
};

for (const S of sets) describe(`second library batch on ${S.name}`, () => {
  const c = S.c;
  for (const id of Object.keys(HAND)) it(`${id} matches the hand calculation`, () => {
    const p = P[id]; expect(p, id).toBeTruthy();
    const out = p.compute({ symbol: 'X', tf: '15m', candles: c, params: defaultParams(p), other: () => [], session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } });
    expect(out.lines!.length).toBe(1);
    const at = new Map(out.lines![0].points.map((q) => [q.time, q.value]));
    let checked = 0;
    for (let i = c.length - 150; i < c.length; i++) {
      const lib = at.get(c[i].time); expect(lib, `${id}: no value at candle ${i}`).toBeTypeOf('number');
      const mine = HAND[id](c, i), size = Math.max(1e-9, Math.abs(mine));
      expect(Math.abs(lib! - mine) / size, `${id} at candle ${i}: library ${lib}, by hand ${mine}`).toBeLessThan(Math.abs(mine) < 1e-6 ? 1e9 : 1e-6);
      if (Math.abs(mine) < 1e-6) expect(Math.abs(lib! - mine)).toBeLessThan(1e-6);
      checked++;
    }
    expect(checked).toBe(150);
  });
  it('the relative volatility index is an RSI of the spread of closes', () => {
    const p = P['ts-rel-vol-index'], out = p.compute({ symbol: 'X', tf: '15m', candles: c, params: defaultParams(p), other: () => [], session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } });
    const at = new Map(out.lines![0].points.map((q) => [q.time, q.value]));
    // spread on up closes against the rest, each smoothed exponentially (2 / 15), started from a plain average of the first 14
    const ups: number[] = [], dns: number[] = []; let u = NaN, d = NaN;
    for (let i = 9; i < c.length; i++) {
      const w = c.slice(i - 9, i + 1).map((k) => k.close), m = mean(w), sd = Math.sqrt(mean(w.map((x) => (x - m) ** 2)));
      const up = c[i].close > c[i - 1].close ? sd : 0, dn = c[i].close > c[i - 1].close ? 0 : sd;
      if (ups.length < 14) { ups.push(up); dns.push(dn); if (ups.length === 14) { u = mean(ups); d = mean(dns); } } else { u += (up - u) * (2 / 15); d += (dn - d) * (2 / 15); }
      if (i >= c.length - 150) expect(at.get(c[i].time)!).toBeCloseTo(u + d ? (100 * u) / (u + d) : 50, 6);
    }
  });
});

describe('second library batch', () => {
  it('every new file has a heading and a plain description', () => {
    for (const id of [...Object.keys(HAND), 'ts-rel-vol-index']) { expect(P[id].group!.length).toBeGreaterThan(3); expect(P[id].about!.length).toBeGreaterThan(60); if (id.startsWith('ts-') && id !== 'ts-mcginley') expect(readFileSync(`shared/indicators/plugins/${id}.ts`, 'utf8')).toMatch(/MIT licence/); }
  });
});
