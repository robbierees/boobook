import { describe, expect, it } from 'vitest';
import { readdirSync } from 'node:fs';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { Candle } from '../shared/types';

// Every add-on that gets its maths from the trading-signals library: it must load, draw something sensible on
// ordinary candles, never draw on too few candles, and never change a closed candle's value when a new one arrives.
const files = readdirSync(new URL('../shared/indicators/plugins/', import.meta.url)).filter((f) => f.startsWith('ts-'));
let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
let p = 7000;
const candles: Candle[] = Array.from({ length: 400 }, (_, i) => { const o = p; p = Math.max(100, p + (rnd() - 0.48) * 40); const hi = Math.max(o, p) + rnd() * 15, lo = Math.min(o, p) - rnd() * 15; return { time: 1700000000 + i * 900, open: o, high: hi, low: lo, close: p, volume: 100 + Math.round(rnd() * 900) }; });
const run = (pl: IndicatorPlugin, c: Candle[]) => pl.compute({ symbol: 'TEST', tf: '15m', candles: c, params: defaultParams(pl), other: () => [], session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } });

describe('indicators from the trading-signals library', () => {
  it('there are plenty of them', () => expect(files.length).toBeGreaterThanOrEqual(50));
  for (const f of files) {
    it(f.replace('.ts', ''), async () => {
      const pl = (await import(`../shared/indicators/plugins/${f}`)).default as IndicatorPlugin;
      expect(pl.id).toBe(f.replace('.ts', ''));
      expect(pl.group && pl.about).toBeTruthy();
      const out = run(pl, candles);
      expect(out.lines!.length).toBeGreaterThan(0);
      for (const l of out.lines!) {
        expect(l.points.length).toBeGreaterThan(100);
        for (const pt of l.points) expect(Number.isFinite(pt.value)).toBe(true);
        if (l.pane === 'main') for (const pt of l.points.slice(-50)) { expect(pt.value).toBeGreaterThan(5000); expect(pt.value).toBeLessThan(11000); } // an overlay stays near price
      }
      expect(run(pl, candles.slice(0, 1)).lines!.every((l) => l.points.length <= 1)).toBe(true);
      // no repainting: the value at a closed candle is the same with or without the candles after it
      const early = run(pl, candles.slice(0, 300));
      for (const l of early.lines!) { const full = out.lines!.find((x) => x.name === l.name)!; const a = l.points[l.points.length - 1]; expect(full.points.find((x) => x.time === a.time)!.value).toBeCloseTo(a.value, 6); }
    });
  }
  it('the weighted average matches the sum done by hand', async () => {
    const pl = (await import('../shared/indicators/plugins/ts-wma')).default as IndicatorPlugin;
    const last = run(pl, candles).lines![0].points.at(-1)!.value, n = 20;
    let s = 0, w = 0; for (let k = 0; k < n; k++) { s += candles[candles.length - 1 - k].close * (n - k); w += n - k; }
    expect(last).toBeCloseTo(s / w, 6);
  });
});
