import { describe, expect, it } from 'vitest';
import { backtest, SETUPS, type Setup } from '../shared/engine/backtest';
import { MockFeed } from '../server/feed/mock';
import type { Candle } from '../shared/types';

const NEW: Setup[] = ['donchian-breakout', 'donchian-pullback', 'london-breakout', 'ny-opening-range', 'dual-thrust', 'connors-rsi2', 'bb-rsi', 'supertrend-flip', 'macd-cross', 'ma-cross'];
const bar = (i: number, o: number, h: number, l: number, cl: number): Candle => ({ time: 1_700_000_100 + i * 900, open: o, high: h, low: l, close: cl, volume: 1 });

describe('strategy pack', () => {
  it('every new strategy is listed with a plain-English rule', () => {
    for (const id of NEW) expect(SETUPS.find((s) => s.id === id)?.rule.length, id).toBeGreaterThan(40);
    expect(new Set(SETUPS.map((s) => s.id)).size).toBe(SETUPS.length);
  });

  it('every new strategy runs on pretend prices, takes trades, and keeps the honesty rules', async () => {
    const c = await new MockFeed().history('US500', '15m', Math.floor(Date.now() / 1000), 1500);
    for (const setup of NEW) {
      const r = backtest(c, '15m', { setup, withTrend: false })!;
      expect(r, setup).toBeTruthy();
      expect(r.stats.trades, `${setup} took no trades`).toBeGreaterThan(0);
      let lastExit = 0;
      for (const t of r.trades) {
        expect(Number.isFinite(t.r) && Number.isFinite(t.entry) && Number.isFinite(t.stop), setup).toBe(true);
        expect(t.long ? t.stop < t.entry : t.stop > t.entry, `${setup}: stop on the wrong side`).toBe(true);
        expect(t.entryTime, `${setup}: two trades at once`).toBeGreaterThanOrEqual(lastExit);
        expect(t.exitTime).toBeGreaterThanOrEqual(t.entryTime);
        lastExit = t.exitTime;
      }
    }
  });

  it('never uses candles that have not happened yet', async () => {
    const c = await new MockFeed().history('US500', '15m', Math.floor(Date.now() / 1000), 1500);
    const cutTime = c[940].time; // a trade lasts at most 40 candles, so anything entered before here is unaffected by where the data stops
    for (const setup of NEW) {
      const full = backtest(c, '15m', { setup, withTrend: false })!.trades.filter((t) => t.entryTime < cutTime);
      const part = backtest(c.slice(0, 1000), '15m', { setup, withTrend: false })!.trades.filter((t) => t.entryTime < cutTime);
      expect(part.map((t) => [t.entryTime, t.entry, t.stop, t.long]), setup).toEqual(full.map((t) => [t.entryTime, t.entry, t.stop, t.long]));
    }
  });

  it('turtle breakout: buys the close above the 20-candle high with a 2 ATR stop', () => {
    const c: Candle[] = [];
    for (let i = 0; i < 260; i++) { const p = 100 + (i % 2 ? 0.4 : -0.4); c.push(bar(i, 100, 101, 99, p)); } // a dead range: high 101, low 99
    c.push(bar(260, 100, 103.2, 99.9, 103)); // closes above 101
    for (let i = 261; i < 330; i++) c.push(bar(i, 103, 104, 102.5, 103.5));
    const t = backtest(c, '15m', { setup: 'donchian-breakout', withTrend: false, targetR: 0.25 })!.trades[0];
    expect([t.long, t.entry, t.entryTime]).toEqual([true, 103, c[260].time]);
    expect(t.entry - t.stop).toBeGreaterThan(3); // 2 x ATR of about 2
    expect(t.entry - t.stop).toBeLessThan(5);
  });
});
