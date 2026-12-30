import { describe, expect, it } from 'vitest';
import type { Trend } from '../shared/engine/scan';
import { finished } from '../server/pastlosses';
import { pastLosses, trendSide, type PastTrade } from '../shared/pastlosses';

const DAY = 86400, now = 1000 * DAY;
const t = (symbol: string, won: boolean | null, daysAgo: number, trendD?: Trend, more: Partial<PastTrade> = {}): PastTrade => ({ symbol, section: 'Indices', side: 'long', at: now - daysAgo * DAY, won, trendD, ...more });
const ask = (more = {}) => ({ symbol: 'HK50', section: 'Indices', side: 'long' as const, trendD: 'down' as Trend, now, ...more });

describe('past losses', () => {
  it('says which side of the daily trend a trade is on', () => {
    expect([trendSide('long', 'down'), trendSide('short', 'down'), trendSide('long', 'flat'), trendSide('long', undefined)]).toEqual(['against', 'with', 'flat', undefined]);
  });
  it('finds a repeated mistake: every buy against a falling daily trend lost', () => {
    const past = [t('HK50', false, 9, 'down'), t('US500', false, 8, 'down'), t('XAUUSD', false, 7, 'down', { section: 'Metals' }), t('GER40', true, 6, 'flat'), t('US30', false, 5, 'down'), t('FRA40', true, 4, 'up')];
    const r = pastLosses(ask(), past), trend = r.groups.find((g) => g.key === 'trend')!;
    expect([trend.n, trend.lost, trend.warn]).toEqual([4, 4, true]);
    expect(r.warnings).toEqual(['Trades against the daily trend, like this one: lost all 4.']);
    expect(r.groups.find((g) => g.key === 'kind')).toMatchObject({ n: 5, lost: 3, warn: false });
    expect(r.losses[0].symbol).toBe('HK50'); expect(r.losses.every((x) => x.won === false)).toBe(true);
    expect(pastLosses(ask({ trendD: 'up' }), past).warnings).toEqual([]);
  });
  it('counts a losing run up to the latest trade, and lets an old one go', () => {
    const three = [t('A', true, 5), t('A', false, 4), t('B', false, 3), t('C', false, 2)];
    expect(pastLosses(ask(), three)).toMatchObject({ run: 3, runWarn: true });
    expect(pastLosses(ask(), [...three, t('D', true, 1)])).toMatchObject({ run: 0, runWarn: false });
    expect(pastLosses(ask(), [...three, t('D', null, 1)]).run).toBe(0);
    expect(pastLosses(ask({ now: now + 30 * DAY }), three)).toMatchObject({ run: 3, runWarn: false });
    expect(pastLosses(ask({ runLimit: 2 }), [t('A', false, 2), t('B', false, 1)]).runWarn).toBe(true);
  });
  it('does not warn on one or two trades, and never reads a trade that finished later', () => {
    expect(pastLosses(ask(), [t('HK50', false, 2, 'down'), t('HK50', false, 1, 'down')]).warnings).toEqual([]);
    expect(pastLosses(ask(), [t('HK50', false, -1, 'down')])).toMatchObject({ trades: 0, run: 0, losses: [] });
    expect(pastLosses(ask(), []).note).toMatch(/No finished trades/);
  });
  it('does not say the same trades twice in different words', () => {
    const r = pastLosses(ask(), [1, 2, 3].map((d) => t('HK50', false, d + 10, 'down')));
    expect(r.warnings).toEqual(['HK50 buys: lost all 3.']);
  });
  it('keeps buys and sells apart, and puts the bigger loss first among equals', () => {
    const past = [t('HK50', false, 3, 'down', { pct: -0.1 }), t('HK50', false, 2, 'down', { pct: -0.9 }), t('HK50', false, 1, 'down', { side: 'short' })];
    const r = pastLosses(ask(), past);
    expect(r.groups.find((g) => g.key === 'market')).toMatchObject({ n: 2, lost: 2 }); expect(r.losses.map((x) => x.pct)).toEqual([-0.9, -0.1]);
  });
  it('keeps paper trades out of your own count, and warns only on a large, poor record', () => {
    const paper = Array.from({ length: 20 }, (_, i) => t('GER40', i < 2, 1 + (i % 2)));
    const r = pastLosses(ask(), [], paper);
    expect(r.trades).toBe(0); expect(r.paper).toMatchObject({ n: 20, lost: 18, days: 2, warn: true }); expect(r.warnings[0]).toMatch(/^Paper trades, indices buys: lost 18 of 20, over 2 days/);
    expect(pastLosses(ask(), [], paper.slice(0, 19)).warnings).toEqual([]);
  });
});

describe('finished trades on the account', () => {
  const deal = (id: string, pos: string, price: number, profit: number | undefined, time: number, more = {}) => ({ id, positionId: pos, symbol: 'HK50', side: 'sell' as const, volume: 1, price, time, closing: true, entryPrice: 100, profit, ...more });
  const entry = (id: string, points: number, more = {}) => ({ id, symbol: 'HK50', side: 'buy' as const, volume: 1, entryTime: 1, entryPrice: 100, exitTime: 5, exitPrice: 100 + points, points, ctx: { trend15m: 'up', trend1h: 'up', trendD: 'down', hour: 1, weekday: 'Mon', inSession: true, newsNearby: null, atr15m: 1 } as any, ...more });
  it('adds up a trade closed in parts, leaves out one still open, and joins the trend to the money', () => {
    const t = { positions: [{ id: 'p2', kind: 'position' }], deals: [deal('a', 'p1', 90, -10, 3), deal('b', 'p1', 101, 1, 4), deal('c', 'p2', 90, -10, 4)], at: 9, balance: 1000 } as any;
    expect(finished([entry('p1', -9), entry('p3', 4)], [], t)).toEqual([
      { id: 'p1', opened: 1, symbol: 'HK50', section: 'Indices', side: 'long', at: 4, won: false, pct: -0.9, trendD: 'down' }, { id: 'p3', opened: 1, symbol: 'HK50', section: 'Indices', side: 'long', at: 5, won: true, trendD: 'down' }]);
  });
  it('reads a sell the right way round, and still works when the broker sends no fills', () => {
    expect(finished([], [], { positions: [], deals: [deal('a', 'p1', 90, undefined, 3, { side: 'buy' })], at: 9 } as any)[0]).toMatchObject({ side: 'short', won: true });
    expect(finished([entry('p1', -9)], [], null)).toHaveLength(1);
  });
  const own = (pos: string, time: number, result: string, more = {}) => ({ id: `t-demo-${pos}`, time, symbol: 'US500', tf: '', side: 'short', result, r: null, setup: '', note: '', shot: false, auto: { account: 'demo', pos, entry: 100, size: 1, exits: { x: { size: 1, price: 101, time: time + 5 } }, profit: -20, done: true }, ...more }) as any;
  it('knows trades placed from Boobook, which only the owner\'s journal keeps, and counts none twice', () => {
    const t = { positions: [], deals: [deal('a', 'p7', 101, -20, 105, { symbol: 'US500', side: 'buy' })], at: 200, balance: 1000, account: 'demo' } as any, r = finished([], [own('p7', 100, 'loss')], t);
    expect(r).toHaveLength(1); expect(r[0]).toMatchObject({ id: 'p7', side: 'short', won: false, pct: -2, at: 105, opened: 100 });
    expect(finished([], [own('p8', 100, 'open'), own('p9', 100, 'loss', { auto: { account: 'other', pos: 'p9', entry: 1, size: 1, exits: {} } })], t).map((x) => x.id)).toEqual(['p7']);
  });
  it('after a fresh start leaves out every trade opened before it, even one that finishes later', () => {
    const t = { positions: [], deals: [deal('o', 'p1', 100, undefined, 50, { closing: false }), deal('a', 'p1', 90, -10, 150), deal('b', 'p5', 90, -10, 160)], at: 200, balance: 1000 } as any;
    expect(finished([], [own('p7', 120, 'loss'), own('p6', 90, 'loss')], t, 100).map((x) => x.id)).toEqual(['p7']);
    expect(finished([], [own('p7', 120, 'loss'), own('p6', 90, 'loss')], t, 0)).toHaveLength(4);
  });
});
