import { describe, expect, it } from 'vitest';
import { breakdown, type JournalEntry } from '../shared/journal';
import { lineValueAt } from '../shared/lines';

const e = (id: string, side: 'buy' | 'sell', points: number | undefined, trend1h: 'up' | 'down' | 'flat', inSession = true): JournalEntry => ({
  id, symbol: 'AUS200', side, volume: 1, entryTime: 1, entryPrice: 100, points, resultAtr: points === undefined ? undefined : points / 10,
  ctx: { trend15m: 'flat', trend1h, trendD: 'up', hour: 10, weekday: 'Mon', inSession, newsNearby: false, atr15m: 10 },
});

describe('bot trade journal', () => {
  it('breaks results down by the conditions at entry, counting only closed trades', () => {
    const b = breakdown([e('1', 'buy', 20, 'up'), e('2', 'buy', -10, 'down'), e('3', 'sell', -10, 'up'), e('4', 'sell', 30, 'down', false), e('5', 'buy', undefined, 'up')]);
    expect(b.closed).toBe(4); expect(b.open).toBe(1);
    expect(b.overall).toMatchObject({ trades: 4, wonPct: 50, avgPoints: 7.5 });
    const trend = b.groups.find((g) => g.group.includes('1-hour'))!.buckets;
    expect(trend.find((x) => x.name === 'with the trend')).toMatchObject({ trades: 2, wonPct: 100, avgPoints: 25 });
    expect(trend.find((x) => x.name === 'against the trend')).toMatchObject({ trades: 2, wonPct: 0, avgPoints: -10 });
    expect(b.groups.find((g) => g.group === 'Cash session')!.buckets.map((x) => x.trades)).toEqual([3, 1]);
  });
  it('gives nothing to break down when no trade has closed', () => {
    expect(breakdown([e('5', 'buy', undefined, 'up')])).toMatchObject({ closed: 0, open: 1, overall: null, groups: [] });
  });
  it('works out the price of a line at a moment in time', () => {
    const d: any = { type: 'ray', points: [{ time: 0, price: 100 }, { time: 100, price: 110 }] };
    expect(lineValueAt(d, 200)).toBe(120);
    expect(lineValueAt({ ...d, type: 'trend' }, 200)).toBeNull(); // a trend line ends at its second point
    expect(lineValueAt({ type: 'hline', points: [{ time: 0, price: 5 }] } as any, 999)).toBe(5);
  });
});
