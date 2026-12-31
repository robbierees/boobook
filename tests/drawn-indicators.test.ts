// Twelve indicators that draw marks, boxes and lines and had no check under their own name. Each is worked out again here the long way
// round, from its published rule, and compared with what the indicator really hands to the chart.
import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import type { IndicatorPlugin } from '../shared/indicators/api';
import accelerator from '../shared/indicators/plugins/accelerator';
import dayRange from '../shared/indicators/plugins/day-range';
import fractals from '../shared/indicators/plugins/fractals';
import pivotHl from '../shared/indicators/plugins/pivot-hl';
import linreg from '../shared/indicators/plugins/linreg-channel';
import premium from '../shared/indicators/plugins/premium-discount';
import liquidity from '../shared/indicators/plugins/liquidity';
import td from '../shared/indicators/plugins/td-sequential';
import zigzag from '../shared/indicators/plugins/zigzag';
import harmonics from '../shared/indicators/plugins/harmonics';
import candlePatterns from '../shared/indicators/plugins/candle-patterns';
import trendlines from '../shared/indicators/plugins/trendlines';

const T0 = Date.parse('2026-01-05T00:00Z') / 1000;
/** Made-up candles from a fixed seed. */
function made(n: number, seed: number, step = 86400): Candle[] {
  let s = seed, p = 100; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647), out: Candle[] = [];
  for (let i = 0; i < n; i++) { const o = p, c = o + (r() - 0.5) * 3 + Math.sin(i / 17) * 0.4; out.push({ time: T0 + i * step, open: o, close: c, high: Math.max(o, c) + r(), low: Math.min(o, c) - r(), volume: 100 + Math.floor(r() * 50) }); p = c; }
  return out;
}
const run = (p: IndicatorPlugin, candles: Candle[], over: Record<string, unknown> = {}, tf = 'D', other: (t: string) => Candle[] | null = () => null) =>
  p.compute({ candles, tf, params: { ...Object.fromEntries(p.params.map((x) => [x.key, x.default])), ...over }, other } as never);
const SEEDS = [11, 222, 3333, 44444];

describe.each(SEEDS)('on made-up candles %i', (seed) => {
  const c = made(400, seed), done = c.slice(0, -1);
  const extreme = (n: number) => done.flatMap((k, i) => { if (i < n || i >= done.length - n) return []; const w = [...done.slice(i - n, i), ...done.slice(i + 1, i + n + 1)]; return [...(w.every((x) => x.high < k.high) ? [`${k.time} H ${k.high}`] : []), ...(w.every((x) => x.low > k.low) ? [`${k.time} L ${k.low}`] : [])]; });
  const said = (m: { time: number; price: number; above?: boolean }[]) => m.map((x) => `${x.time} ${x.above ? 'H' : 'L'} ${x.price}`).sort();

  it('Williams fractals: two lower highs, or two higher lows, on each side', () => { const e = extreme(2); expect(e.length).toBeGreaterThan(40); expect(said(run(fractals, c).marks!)).toEqual(e.sort()); });
  it('pivot highs and lows: the most extreme of ten each side', () => { const e = extreme(10); expect(e.length).toBeGreaterThan(5); expect(said(run(pivotHl, c).marks!)).toEqual(e.sort()); });

  it('accelerator: the awesome oscillator less its own five-candle average', () => {
    const mid = c.map((k) => (k.high + k.low) / 2), avg = (v: number[], i: number, n: number) => v.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n;
    const ao = mid.map((_, i) => (i >= 33 ? avg(mid, i, 5) - avg(mid, i, 34) : 0)), pts = run(accelerator, c).lines![0].points as { time: number; value?: number }[];
    for (let i = 60; i < c.length; i++) expect(pts.find((x) => x.time === c[i].time)!.value).toBeCloseTo(ao[i] - avg(ao, i, 5), 8);
  });

  it('average daily range: the plain average of high less low', () => {
    const pts = run(dayRange, c).lines![0].points as { time: number; value?: number }[];
    for (let i = 20; i < c.length; i++) expect(pts.find((x) => x.time === c[i].time)!.value).toBeCloseTo(c.slice(i - 13, i + 1).reduce((a, k) => a + k.high - k.low, 0) / 14, 8);
  });

  it('linear regression channel: least squares through the last 100 closes, two deviations each side', () => {
    const y = done.slice(-100).map((k) => k.close), n = 100, sx = (n * (n - 1)) / 2, sxx = ((n - 1) * n * (2 * n - 1)) / 6, sy = y.reduce((a, b) => a + b, 0), sxy = y.reduce((a, b, i) => a + b * i, 0);
    const m = (n * sxy - sx * sy) / (n * sxx - sx * sx), b = (sy - m * sx) / n, dev = Math.sqrt(y.reduce((a, v, i) => a + (v - b - m * i) ** 2, 0) / (n - 1)), s = run(linreg, c).segments!;
    [0, 2, -2].forEach((k, i) => { expect(s[i].from.price).toBeCloseTo(b + k * dev, 7); expect(s[i].to.price).toBeCloseTo(b + m * 99 + k * dev, 7); });
    expect([s[0].from.time, s[0].to.time]).toEqual([done.at(-100)!.time, done.at(-1)!.time]);
  });

  it('premium and discount: halves of a real high and low, entry zone at 62% to 79%', () => {
    const o = run(premium, c), [p, d, e] = o.boxes!, size = p.top - d.bottom; expect(done.some((k) => k.high === p.top)).toBe(true); expect(done.some((k) => k.low === d.bottom)).toBe(true);
    expect(p.bottom).toBeCloseTo((p.top + d.bottom) / 2, 9); expect(d.top).toBe(p.bottom); expect(o.levels![0].price).toBe(p.bottom); expect(done.at(-1)!.close).toBeLessThanOrEqual(p.top); expect(done.at(-1)!.close).toBeGreaterThanOrEqual(d.bottom);
    const up = done.findIndex((k) => k.low === d.bottom) < done.findIndex((k) => k.high === p.top), a = up ? p.top - 0.62 * size : d.bottom + 0.62 * size, z = up ? p.top - 0.79 * size : d.bottom + 0.79 * size;
    expect(e.top).toBeCloseTo(Math.max(a, z), 9); expect(e.bottom).toBeCloseTo(Math.min(a, z), 9);
  });

  it('liquidity: every pool sits on two or more real highs or lows at nearly one price, and is only "standing" if nothing has traded through it', () => {
    const o = run(liquidity, c, { max: 30 }); expect(o.levels!.length + o.segments!.length).toBeGreaterThan(0);
    for (const l of o.levels!) { const hi = l.label.startsWith('EQH'), after = done.filter((k) => k.time > l.from!); expect(after.filter((k) => (hi ? k.high > l.price * 1.02 : k.low < l.price * 0.98)).length, l.label).toBe(0); expect(done.filter((k) => Math.abs((hi ? k.high : k.low) - l.price) < 0.6).length).toBeGreaterThanOrEqual(2); }
    for (const s of o.segments!) { const k = done.find((x) => x.time === s.to.time)!, hi = s.label.includes('▼') === s.label.startsWith('Sweep') ? s.label.includes('▼') : s.label.includes('▼'); expect(hi ? k.high >= s.to.price : k.low <= s.to.price).toBe(true); if (s.label.startsWith('Sweep')) expect(hi ? k.close <= s.to.price : k.close >= s.to.price).toBe(true); }
  });

  it('TD Sequential: a 9 is the ninth close in a row beyond the close four candles before', () => {
    const nines: string[] = []; let b = 0, s = 0;
    done.forEach((k, i) => { if (i < 4) return; b = k.close < done[i - 4].close ? b + 1 : 0; s = k.close > done[i - 4].close ? s + 1 : 0; if (b === 9) nines.push(`${k.time} buy`); if (s === 9) nines.push(`${k.time} sell`); });
    const got = run(td, c, { countdown: false, max: 400 }).marks!; expect(got.every((m) => m.text === '9')).toBe(true); expect(got.map((m) => `${m.time} ${m.above ? 'sell' : 'buy'}`).sort()).toEqual(nines.sort());
  });

  it('TD Sequential: the 13 counts from the ninth, and waits until it goes past the eighth’s close', () => {
    const want: string[] = []; let run9 = { b: 0, s: 0 }, side = '', hits: number[] = [];
    done.forEach((k, i) => { if (i < 4) return; run9 = { b: k.close < done[i - 4].close ? run9.b + 1 : 0, s: k.close > done[i - 4].close ? run9.s + 1 : 0 }; if (run9.b === 9) { side = 'buy'; hits = []; } if (run9.s === 9) { side = 'sell'; hits = []; } if (!side) return;
      const beyond = side === 'buy' ? k.close <= done[i - 2].low : k.close >= done[i - 2].high; if (!beyond) return;
      if (hits.length === 12) { const e = done[hits[7]].close; if (side === 'buy' ? k.low > e : k.high < e) return; want.push(`${k.time} ${side}`); side = ''; } else hits.push(i); });
    expect(run(td, c, { max: 400 }).marks!.filter((m) => m.text === 'C13').map((m) => `${m.time} ${m.above ? 'sell' : 'buy'}`)).toEqual(want);
  });

  it('zigzag: turns alternate, each is the furthest price of its leg, and every settled leg is at least 5%', () => {
    const s = run(zigzag, c, { dev: 5 }).segments!; expect(s.length).toBeGreaterThan(2);
    s.forEach((g, i) => { const up = g.to.price > g.from.price, leg = done.filter((k) => k.time >= g.from.time && k.time <= g.to.time); if (i) { expect(g.from).toEqual(s[i - 1].to); expect(up).not.toBe(s[i - 1].to.price > s[i - 1].from.price); }
      expect(up ? Math.max(...leg.map((k) => k.high)) : Math.min(...leg.map((k) => k.low))).toBe(g.to.price); if (i < s.length - 1) expect(Math.abs(g.to.price / g.from.price - 1)).toBeGreaterThan(0.0499); });
  });

  it('candlestick marks sit on finished candles, at that candle’s own high or low', () => { const m = run(candlePatterns, c, { max: 300, continuation: true, indecision: true }).marks!; expect(m.length).toBeGreaterThan(20); for (const x of m) { const k = done.find((q) => q.time === x.time)!; expect(x.price).toBe(x.above ? k.high : k.low); } });

  it('trend lines join two real swing highs or two real swing lows, and no candle between them closes beyond', () => {
    const o = run(trendlines, c, {}, 'D', (t) => (t === 'D' ? c : [])).segments!; expect(o.length).toBeGreaterThan(0);
    for (const g of o) { const a = done.findIndex((k) => k.time === g.from.time), b = done.findIndex((k) => k.time === g.to.time), low = done[a].low === g.from.price && done[b].low === g.to.price, high = done[a].high === g.from.price && done[b].high === g.to.price;
      expect(low || high, g.label).toBe(true); for (let i = a; i <= b; i++) { const y = g.from.price + ((g.to.price - g.from.price) * (i - a)) / (b - a); expect(low ? done[i].close >= y - 1e-9 : done[i].close <= y + 1e-9, `${g.label} ${i}`).toBe(true); } }
  });
});

it('harmonics: every pattern found has the published ratios', () => {
  const near = (x: number, a: number, b = a, t = 0.0601) => x >= a - t * Math.max(1, a) && x <= b + t * Math.max(1, b); // the setting: 0.06, or 6% of a ratio above 1
  let seen = 0;
  for (let seed = 1; seed < 400; seed++) {
    const s = run(harmonics, made(400, seed * 7919), { max: 10 }).segments ?? [];
    for (let i = 0; i + 5 < s.length; i += 6) {
      const [X, A, B, C, D] = [s[i].from, s[i].to, s[i + 1].to, s[i + 2].to, s[i + 3].to].map((p) => p.price), xa = Math.abs(A - X), ab = Math.abs(B - A) / xa, bc = Math.abs(C - B) / Math.abs(B - A), ad = Math.abs(D - A) / xa, name = s[i + 3].label; seen++;
      expect(near(bc, 0.382, 0.886), `${name} BC ${bc}`).toBe(true);
      if (name.startsWith('Gartley')) expect(near(ab, 0.618) && near(ad, 0.786), `${name} ${ab} ${ad}`).toBe(true);
      else if (name.startsWith('Bat')) expect(near(ab, 0.382, 0.5) && near(ad, 0.886), `${name} ${ab} ${ad}`).toBe(true);
      else if (name.startsWith('Butterfly')) expect(near(ab, 0.786) && near(ad, 1.27), `${name} ${ab} ${ad}`).toBe(true);
      else if (name.startsWith('Crab')) expect(near(ab, 0.382, 0.618) && near(ad, 1.618), `${name} ${ab} ${ad}`).toBe(true);
      else throw new Error(name);
    }
  }
  expect(seen).toBeGreaterThan(5);
});
