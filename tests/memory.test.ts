import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Candle, Tf } from '../shared/types';
import { seeded } from '../shared/models';

let L: typeof import('../server/learn'), M: typeof import('../server/memory');
beforeAll(async () => { process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-')); L = await import('../server/learn'); M = await import('../server/memory'); });
const T0 = Date.UTC(2026, 0, 5) / 1000, bar = (i: number, o: number, h: number, l: number, c: number): Candle => ({ time: T0 + i * 900, open: o, high: h, low: l, close: c, volume: 10 });
const flat = (n: number) => Array.from({ length: n }, (_, i) => bar(i, 100, 100.1, 99.9, 100));
/** Two hundred days of made-up candles, with every slower timeframe built from the 15-minute ones. */
function world(seed = 5, days = 200) {
  const rnd = seeded(seed), m: Candle[] = []; let p = 100; for (let i = 0; i < days * 96; i++) { const o = p; p *= Math.exp((rnd() - 0.5) * 0.004); m.push(bar(i, o, Math.max(o, p) * 1.0004, Math.min(o, p) * 0.9996, p)); }
  const roll = (key: (t: number) => number) => { const out: Candle[] = []; for (const x of m) { const t = key(x.time), z = out[out.length - 1]; if (!z || z.time !== t) out.push({ ...x, time: t }); else { z.high = Math.max(z.high, x.high); z.low = Math.min(z.low, x.low); z.close = x.close; z.volume += x.volume; } } return out; };
  return { '15m': m, '1h': roll((t) => t - (t % 3600)), '4h': roll((t) => t - (t % 14400)), D: roll((t) => t - (t % 86400)), W: roll((t) => t - ((t + 3 * 86400) % (7 * 86400))) } as Record<Tf, Candle[]>;
}

describe('what the app learns from', () => {
  it('scores a trade honestly: spread, the stop first when both are touched, and a sell stopped by the higher buying price', () => {
    const c = flat(600); c[5] = bar(5, 100, 102.05, 100, 102); expect(L.outcome(c, 0, 1, 1, 0.1)).toEqual({ r: 1.9, bars: 5 });
    const both = flat(600); both[5] = bar(5, 100, 103, 98, 100); expect(L.outcome(both, 0, 1, 1, 0)!.r).toBe(-1); expect(L.outcome(both, 0, -1, 1, 0)!.r).toBe(-1);
    const near = flat(600); near[5] = bar(5, 100, 100.95, 99.9, 100); expect(L.outcome(near, 0, -1, 1, 0)!.bars).toBe(480); expect(L.outcome(near, 0, -1, 1, 0.1)!.bars).toBe(5); // only the spread reaches the stop
    const gap = flat(600); gap[5] = bar(5, 98.5, 98.6, 98, 98.2); expect(L.outcome(gap, 0, 1, 1, 0)!.r).toBeCloseTo(-1.5); // opened beyond the stop: the worse price is used
    expect(L.outcome(flat(400), 0, 1, 1, 0)).toBeNull(); // still running: not counted yet
  });
  it('never sees past the moment: changing every later candle leaves each grade as it was', () => {
    const w = world(), a = [...L.moments('EURUSD', w, 0.01, T0 + 150 * 86400)].slice(0, 24), at = a[11].at, twist = (c: Candle[], tf: number) => c.map((x) => (x.time + tf > at ? { ...x, open: x.open * 1.3, high: x.high * 1.5, low: x.low * 0.6, close: x.close * 0.8 } : x));
    const b = [...L.moments('EURUSD', { '15m': twist(w['15m'], 900), '1h': twist(w['1h'], 3600), '4h': twist(w['4h'], 14400), D: twist(w.D, 86400), W: twist(w.W, 604800) } as never, 0.01, T0 + 150 * 86400)].filter((m) => m.at <= at), strip = (x: typeof a) => x.filter((m) => m.at <= at).map(({ r: _r, bars: _b, ...m }) => m);
    expect(strip(a).length).toBeGreaterThan(8); expect(strip(b)).toEqual(strip(a));
    expect(Math.max(...[...L.moments('EURUSD', w, 0.01, T0 + 190 * 86400)].map((m) => m.at))).toBeLessThan(T0 + 195 * 86400); // the newest five days are left until they have had their full time
  }, 60000);
  it('remembers, tops up without repeats, and recalls how similar set-ups went', async () => {
    const db = (await M.MemoryDb.open(false))!; expect(db).not.toBeNull(); const rnd = seeded(3), list: any[] = [];
    for (let i = 0; i < 6000; i++) for (const dir of [1, -1]) { const good = i % 3 === 0, win = rnd() < (good && dir === 1 ? 0.55 : 0.33); list.push({ symbol: i % 2 ? 'EURUSD' : 'GBPUSD', section: 'Forex', at: T0 + i * 5000, dir, grade: 'B', met: 5, of: 8, kind: good ? 'retest' : 'bounce', flow: 'with', on: ['value'], r: win ? 1.95 : -1.05, bars: 20 }); }
    db.add(list); db.add(list.slice(-10)); expect(db.size().n).toBe(12000); expect(db.newest('EURUSD')).toBe(T0 + 5999 * 5000); expect(db.newest('NONE')).toBe(0); db.close();
    const m = new M.Memory(); await m.start(); const up = m.recall('EURUSD', 'Forex', 'long', 'retest')!, down = m.recall('EURUSD', 'Forex', 'short', 'retest')!;
    expect(up.verdict).toBe('better'); expect(up.like.n).toBe(2000); expect(up.here.n).toBe(1000); expect(up.text).toMatch(/5\d% of 2,000 buys like this in forex made money; at random it was [34]\d%\. Better/);
    expect(down.verdict).toBe('same'); expect(m.recall('EURUSD', 'Forex', 'long', 'wedge')).toBeNull(); expect(m.recall('XAUUSD', 'Metals', 'long', 'retest')).toBeNull(); expect(m.view().on).toBe(true); m.close();
  });
});
