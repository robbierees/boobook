// Faults an independent check found on 1 January 2027: small volumes rounded up, decimal lengths that drew nothing, and marks on a candle that had not closed.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { cleanParams, defaultParams, isWhole, wholeParams, type IndicatorPlugin } from '../shared/indicators/api';
import { adLine, cmf, mfi, obv, vwma } from '../shared/indicators/extra';
import type { Candle } from '../shared/types';

const at = (i: number, close: number, volume: number, high = close, low = close): Candle => ({ time: 1_700_000_000 + i * 3600, open: close, high, low, close, volume });
const dir = path.join(__dirname, '../shared/indicators/plugins');
const load = async () => Promise.all(fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).map(async (f) => (await import(`../shared/indicators/plugins/${f.slice(0, -3)}.ts`)).default as IndicatorPlugin));
const session = { tz: 'Australia/Sydney', open: '10:00', close: '16:00' };
const wavy = Array.from({ length: 700 }, (_, i) => { const c = 100 + 12 * Math.sin(i / 23) + 4 * Math.sin(i / 5) + i / 60; return { time: 1_700_006_400 + i * 3600, open: c - 0.3, high: c + 1, low: c - 1.2, close: c, volume: 0.2 + Math.abs(Math.sin(i)) * 3 }; });

describe('volume under one', () => {
  it('counts as what it is', () => {
    const c = [at(0, 100, 0.9), at(1, 200, 0.1)];
    expect(vwma(c, 2)[1]).toBeCloseTo(110, 9); expect(obv(c)[1]).toBeCloseTo(0.1, 9);
    const d = [at(0, 10, 0.5, 11, 9), at(1, 11, 0.5, 11, 9), at(2, 9, 0.25, 11, 9)];
    expect(cmf(d, 3)[2]).toBeCloseTo((0.5 - 0.25) / 1.25, 9); expect(adLine(d)[2]).toBeCloseTo(0.25, 9);
    const t = d.map((x) => (x.high + x.low + x.close) / 3); expect(mfi(d, 2)[2]).toBeCloseTo(100 - 100 / (1 + (t[1] * 0.5) / (t[2] * 0.25)), 9);
  });
  it('gives the same answers whatever unit the volume is counted in', () => {
    const big = wavy.map((x) => ({ ...x, volume: x.volume * 1e6 })), last = wavy.length - 1;
    for (const f of [vwma, mfi, cmf] as const) expect(f(wavy, 20)[last]).toBeCloseTo(f(big, 20)[last], 8);
  });
  it('does not fall over when nothing was traded', () => {
    const none = [at(0, 100, 0), at(1, 110, 0), at(2, 120, 0)];
    expect(vwma(none, 3)[2]).toBe(110); expect(cmf(none, 3)[2]).toBe(0); expect(obv(none)[2]).toBe(0);
  });
  it('is right in the session VWAP too', async () => {
    const vwap = (await load()).find((p) => p.id === 'vwap')!, day = 1_700_006_400, c = [{ ...at(0, 100, 0.9), time: day }, { ...at(1, 200, 0.1), time: day + 3600 }];
    const pts = vwap.compute({ symbol: 'BTCUSD', tf: '1h', candles: c, params: defaultParams(vwap), other: () => [], session }).lines!.flatMap((l) => l.points);
    expect(pts[pts.length - 1].value).toBeCloseTo(110, 9);
  });
});

describe('a decimal length', () => {
  it('draws the same as the nearest whole one, on every indicator', async () => {
    const bad: string[] = [];
    for (const p of await load()) {
      const run = (params: Record<string, number | string | boolean>) => { try { return (p.compute({ symbol: 'BTCUSD', tf: '1h', candles: wavy, params, other: () => wavy.filter((_, i) => i % 24 === 0), session }).lines ?? []).reduce((n, l) => n + l.points.filter((x) => Number.isFinite(x.value)).length, 0); } catch { return -1; } };
      const normal = run(defaultParams(p)); if (normal <= 0) continue;
      for (const d of p.params) {
        if (d.type !== 'number' || !Number.isInteger(d.default)) continue;
        const half = Number(d.default) + 0.5; if (half > (d.max ?? 1e9)) continue;
        if (run(wholeParams(p, { ...defaultParams(p), [d.key]: half })) < normal / 2) bad.push(`${p.id} ${d.key} (${d.label})`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('is rounded for alerts and the AI as well, and widths keep their decimals', async () => {
    const all = await load(), by = (id: string) => all.find((p) => p.id === id)!;
    expect(cleanParams(by('rsi'), { [by('rsi').params.find(isWhole)!.key]: 14.5 })[by('rsi').params.find(isWhole)!.key]).toBe(15);
    const wide = all.flatMap((p) => p.params.filter((d) => d.type === 'number' && /width|distance|multipl|spreads/i.test(d.label)).map((d) => `${p.id}:${d.label}:${isWhole(d)}`));
    expect(wide.length).toBeGreaterThan(3); expect(wide.filter((x) => x.endsWith('true'))).toEqual([]);
  });
});

describe('marks', () => {
  it('never sit on the candle that is still open', async () => {
    const all = await load();
    for (const id of ['trend-filter', 'band-breakout', 'ma-cross']) {
      const p = all.find((x) => x.id === id)!;
      for (const kick of [0.7, 1.4]) for (let n = 420; n < 700; n += 20) {
        const c = wavy.slice(0, n), last = c[c.length - 1], price = last.close * kick; c[c.length - 1] = { ...last, close: price, high: Math.max(last.high, price), low: Math.min(last.low, price) };
        expect(p.compute({ symbol: 'X', tf: '1h', candles: c, params: defaultParams(p), other: () => [], session }).marks!.every((m) => m.time < last.time), id).toBe(true);
      }
    }
  });
});
