import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { correlation, lastMoveAtr, recentEvents, timeStats, trendOf } from '../shared/engine/scan';
import { currenciesFor } from '../shared/markets';

const mk = (n: number, f: (i: number) => number, step = 900, t0 = 1_700_000_000): Candle[] => {
  const out: Candle[] = []; let p = f(0);
  for (let i = 0; i < n; i++) { const c = f(i); out.push({ time: t0 + i * step, open: p, high: Math.max(p, c) + 1, low: Math.min(p, c) - 1, close: c, volume: 1 }); p = c; }
  return out;
};

describe('scan helpers', () => {
  it('reads the trend from the averages', () => {
    expect(trendOf(mk(120, (i) => 100 + i))).toBe('up');
    expect(trendOf(mk(120, (i) => 500 - i))).toBe('down');
    expect(trendOf(mk(30, (i) => 100 + i))).toBe('flat'); // too little data to say
  });
  it('measures how markets move together', () => {
    const a = mk(100, (i) => 100 + Math.sin(i / 3) * 5 + i * 0.1);
    expect(correlation(a, a.map((c) => ({ ...c, close: c.close * 2 })))).toBeCloseTo(1, 5);
    expect(correlation(a, a.map((c) => ({ ...c, close: 1000 - c.close })))!).toBeLessThan(-0.9);
    expect(correlation(a, a.slice(0, 5))).toBeNull();
    expect(lastMoveAtr(a)).not.toBeNull();
  });
  it('reports a close above the last swing high as a break, only from candles it was given', () => {
    const base = mk(120, (i) => 100 + Math.sin(i / 4) * 6);
    const top = Math.max(...base.map((c) => c.high));
    const last = base[base.length - 1];
    const brk = [...base, { time: last.time + 900, open: last.close, high: top + 9, low: last.close - 1, close: top + 8, volume: 1 }];
    expect(recentEvents(brk, '15m').some((e) => e.kind === 'break' && e.direction === 'up')).toBe(true);
    expect(recentEvents(base, '15m').some((e) => e.kind === 'break' && e.price >= top)).toBe(false);
  });
  it('works out time-of-day and first-hour figures', () => {
    // 60 days of hourly candles; the 10:00 Sydney hour is quiet and the next hour always breaks up
    const h1: Candle[] = [];
    for (let i = 0; i < 24 * 60; i++) {
      const t = Date.UTC(2026, 5, 1) / 1000 + i * 3600, hr = new Date(t * 1000).getUTCHours();
      const big = hr === 1 ? 10 : 2; // 01:00 UTC = 11:00 Sydney in June
      h1.push({ time: t, open: 100, high: 100 + big, low: 99, close: 100 + big / 2, volume: 1 });
    }
    const s = timeStats(h1, mk(100, (i) => 100 + i, 86400), 'Australia/Brisbane', 'AUS200', h1.flatMap((c) => [0, 1, 2, 3].map((q) => ({ ...c, time: c.time + q * 900 }))))!;
    expect(s.byHour).toHaveLength(24);
    expect(s.byHour[11].avgRange).toBeGreaterThan(s.byHour[10].avgRange); // 11:00 Brisbane is the busy hour
    expect(s.firstHour!.sessions).toBeGreaterThan(30);
    expect(s.firstHour!.upOnlyPct).toBe(100);
    expect(s.byWeekday.length).toBeGreaterThanOrEqual(5);
  });
  it('knows which currencies matter for a market', () => {
    expect(currenciesFor('AUS200')).toEqual(['AUD']);
    expect(currenciesFor('US500')).toEqual(['USD']);
    for (const s of ['$DGR.AX', '$DEG.AX', '$USL.AX', 'TWE.AU', 'TWE.AU-24']) expect(currenciesFor(s), s).toEqual(['AUD']);
    expect(currenciesFor('$AAPL')).toEqual(['USD']); expect(currenciesFor('AAPL.US')).toEqual(['USD']); expect(currenciesFor('$EURN')).toEqual(['USD']);
    expect(currenciesFor('AUDUSD')).toEqual(['AUD', 'USD']);
    expect(currenciesFor('XAUUSD')).toEqual(['USD']);
    expect(currenciesFor('JPN225')).toEqual(['JPY']);
  });
});
