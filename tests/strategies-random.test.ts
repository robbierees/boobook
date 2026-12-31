// Every strategy in the library on prices with nothing in them: each candle is built from many small coin-toss steps. With no spread taken
// off, an honest back-tester must come out level. One that sees ahead, or quietly drops losing trades, shows a profit here.
import { readdirSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { SETUPS, backtest, registerStrategy } from '../shared/engine/backtest';
import { gaussian, seeded } from '../shared/models';
import type { Candle, Tf } from '../shared/types';

const mods = import.meta.glob('../shared/strategies/plugins/*.ts', { eager: true }) as Record<string, { default: any }>;
for (const m of Object.values(mods)) registerStrategy(m.default);
const walks: Candle[][] = [];
beforeAll(() => { const rnd = seeded(77); for (let m = 0; m < 6; m++) { let p = 1000; const c: Candle[] = []; for (let i = 0; i < 12000; i++) { const o = p, s = ((1 + 0.7 * Math.sin((i % 96) / 15)) * 0.7) / Math.sqrt(40); let h = p, l = p; for (let k = 0; k < 40; k++) { p += gaussian(rnd) * s; h = Math.max(h, p); l = Math.min(l, p); } c.push({ time: Date.UTC(2026, 0, 5) / 1000 + i * 900, open: o, high: h, low: l, close: p, volume: 50 + Math.round(rnd() * 50) }); } walks.push(c); } });
describe('no strategy makes money out of nothing', () => {
  it('covers the whole library', () => { expect(readdirSync('shared/strategies/plugins').filter((f) => f.endsWith('.ts')).length).toBe(Object.keys(mods).length); expect(SETUPS.length).toBeGreaterThanOrEqual(27); });
  for (const s of SETUPS) it(s.id, () => {
    // A candle that touches the stop and the target is counted as a loss on purpose. For this check only, it gets its true odds instead, or every rule with a tight stop would look worse than it is.
    const r = walks.flatMap((c) => { const at = new Map(c.map((x, i) => [x.time, i])); return backtest(c, '15m' as Tf, { setup: s.id, cost: 0 })!.trades.map((t) => { const x = c[at.get(t.exitTime)!], both = t.how === 'stop' && (t.long ? x.high >= t.target : x.low <= t.target); if (!both) return t.r; const good = Math.max(0, Math.min(1, (x.open - t.stop) / (t.target - t.stop))); return good * 2 - (1 - good); }); }), m = r.reduce((a, b) => a + b, 0) / r.length, sd = Math.sqrt(r.reduce((a, b) => a + (b - m) ** 2, 0) / r.length);
    expect(r.length, 'it takes trades').toBeGreaterThan(20); expect(Math.abs(m) / (sd / Math.sqrt(r.length)), `average ${m.toFixed(3)} over ${r.length} trades`).toBeLessThan(3.6);
  }, 60000);
});
