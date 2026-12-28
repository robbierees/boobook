import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { backtest, SETUPS } from '../shared/engine/backtest';

function wander(n: number, seed = 7, drift = 0): Candle[] {
  let x = seed, p = 5000; const out: Candle[] = [];
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = 0; i < n; i++) {
    const jump = (rnd() < 0.06 ? (rnd() - 0.5) * 60 : (rnd() - 0.5) * 12) + drift;
    const o = p, c = p + jump, h = Math.max(o, c) + rnd() * 4, l = Math.min(o, c) - rnd() * 4;
    out.push({ time: 1_700_000_000 + i * 900, open: o, high: h, low: l, close: c, volume: 1 }); p = c;
  }
  return out;
}

describe('strategy back-tester', () => {
  const data = wander(3000);
  it('runs every built-in setup and keeps its books straight', () => {
    for (const s of SETUPS) {
      const r = backtest(data, '15m', { setup: s.id, withTrend: false })!;
      expect(r.stats.trades, s.id).toBeGreaterThan(5);
      expect(r.stats.wins).toBeLessThanOrEqual(r.stats.trades);
      expect(r.equity[r.equity.length - 1]).toBeCloseTo(r.stats.totalR, 6);
      for (let i = 0; i < r.trades.length; i++) {
        const t = r.trades[i];
        expect(t.long ? t.stop < t.entry && t.target > t.entry : t.stop > t.entry && t.target < t.entry).toBe(true);
        expect(t.exitTime).toBeGreaterThanOrEqual(t.entryTime);
        if (i) expect(t.entryTime).toBeGreaterThanOrEqual(r.trades[i - 1].exitTime); // one trade at a time
        if (t.how === 'stop') expect(t.r).toBeCloseTo(-1, 6);
        if (t.how === 'target') expect(t.r).toBeCloseTo(2, 6);
      }
    }
  });
  it('never uses future candles: trades that finished before a cut-off are identical with or without the later data', () => {
    const cut = 2000;
    for (const s of SETUPS) {
      const full = backtest(data, '15m', { setup: s.id, withTrend: true })!, part = backtest(data.slice(0, cut), '15m', { setup: s.id, withTrend: true })!;
      const cutTime = data[cut - 1].time;
      const early = full.trades.filter((t) => t.exitTime < cutTime - 900 * 80);
      expect(early.length, s.id).toBeGreaterThan(0);
      expect(part.trades.slice(0, early.length), s.id).toEqual(early);
    }
  });
  it('counts a candle that touches both stop and target as a loss, and takes the cost off every trade', () => {
    const r0 = backtest(data, '15m', { setup: 'ema-pullback', withTrend: false, cost: 0 })!, r1 = backtest(data, '15m', { setup: 'ema-pullback', withTrend: false, cost: 2 })!;
    expect(r1.stats.totalR).toBeLessThan(r0.stats.totalR);
    expect(r1.warnings.join(' ')).not.toMatch(/No trading cost/);
    expect(r0.warnings.join(' ')).toMatch(/No trading cost/);
  });
  it('on a random walk it does not claim an edge, and it gives the same answer every time', () => {
    const r = backtest(data, '15m', { setup: 'sweep', withTrend: false, cost: 1 })!;
    expect(r.random.runs).toBe(200);
    expect(r.verdict).not.toMatch(/nearly all random/);
    expect(backtest(data, '15m', { setup: 'sweep', withTrend: false, cost: 1 })).toEqual(r);
  });
  it('says so when there is too little data or too few trades', () => {
    expect(backtest(data.slice(0, 100), '15m')).toBeNull();
    expect(backtest(data.slice(0, 260), '15m', { setup: 'order-block' })!.verdict).toMatch(/Too few|No trades/);
  });
});
