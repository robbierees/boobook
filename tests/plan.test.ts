import { describe, expect, it } from 'vitest';
import { checkPlan, cleanPlan, DEFAULT_PLAN, localClock, losingRun, type TradingPlan } from '../shared/plan';

const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const plan = (over: Partial<TradingPlan> = {}): TradingPlan => ({ ...DEFAULT_PLAN, on: true, ...over });
const quiet = { tradesToday: 0, lossPct: 0, lossesInRow: 0 };

describe('trading plan', () => {
  it('a plan that is switched off checks nothing', () => {
    expect(checkPlan(DEFAULT_PLAN, at('2026-12-26T03:00:00Z'), { tradesToday: 99, lossPct: 50, lossesInRow: 9 })).toEqual({ on: false, enforce: false, breaches: [], passed: [] });
  });
  it('knows the local day and time, across daylight saving', () => {
    expect(localClock(at('2026-12-29T00:30:00Z'), 'Australia/Brisbane')).toEqual({ day: 2, minutes: 10 * 60 + 30, date: '2026-12-29' });
    expect(localClock(at('2026-07-01T13:30:00Z'), 'America/New_York').minutes).toBe(9 * 60 + 30);
    expect(localClock(at('2026-12-01T14:30:00Z'), 'America/New_York').minutes).toBe(9 * 60 + 30);
  });
  it('trading hours, days and markets', () => {
    const p = plan({ from: '09:00', to: '12:00', markets: ['US500', 'GER40'] });
    const ok = checkPlan(p, at('2026-12-29T00:30:00Z'), quiet, { symbol: 'us500' }); // Tuesday 10:30 Brisbane
    expect(ok.breaches).toEqual([]);
    expect(checkPlan(p, at('2026-12-29T03:00:00Z'), quiet).breaches.join()).toContain('Outside your trading hours'); // 13:00
    expect(checkPlan(p, at('2026-12-26T00:30:00Z'), quiet).breaches.join()).toContain('Saturday is not one of your trading days');
    expect(checkPlan(p, at('2026-12-29T00:30:00Z'), quiet, { symbol: 'XAUUSD' }).breaches.join()).toContain('XAUUSD is not on your list');
    const night = plan({ from: '22:00', to: '02:00', days: [1, 2, 3, 4, 5, 6, 7] }); // a window that runs past midnight
    expect(checkPlan(night, at('2026-12-29T13:30:00Z'), quiet).breaches).toEqual([]); // 23:30
    expect(checkPlan(night, at('2026-12-29T15:30:00Z'), quiet).breaches).toEqual([]); // 01:30
    expect(checkPlan(night, at('2026-12-29T17:00:00Z'), quiet).breaches.length).toBe(1); // 03:00
  });
  it('risk, reward, trade count, daily loss and losing runs', () => {
    const t = at('2026-12-29T00:30:00Z'), p = plan();
    expect(checkPlan(p, t, quiet, { riskPct: 1, rr: 1.5 }).breaches).toEqual([]);
    expect(checkPlan(p, t, quiet, { riskPct: 1.2 }).breaches[0]).toContain('more than your 1% a trade');
    expect(checkPlan(p, t, quiet, { rr: 1 }).breaches[0]).toContain('only 1.0 times the risk');
    expect(checkPlan(p, t, { ...quiet, tradesToday: 3 }).breaches[0]).toContain('already taken 3 trades');
    expect(checkPlan(p, t, { ...quiet, tradesToday: 2 }).breaches).toEqual([]);
    expect(checkPlan(p, t, { ...quiet, lossPct: 3 }).breaches[0]).toContain('daily loss limit');
    expect(checkPlan(p, t, { ...quiet, lossesInRow: 2 }).breaches[0]).toContain('stop after 2');
    expect(checkPlan(plan({ maxTradesPerDay: 0, maxDailyLossPct: 0, stopAfterLosses: 0, minRR: 0 }), t, { tradesToday: 40, lossPct: 20, lossesInRow: 9 }, { rr: 0.2 }).breaches).toEqual([]);
  });
  it('counts the losing run at the end of today only', () => {
    const tz = 'Australia/Brisbane', d = (iso: string, side: 'buy' | 'sell', entry: number, price: number) => ({ time: at(iso), side, entryPrice: entry, price });
    const deals = [d('2026-12-28T02:00:00Z', 'sell', 100, 90), d('2026-12-29T00:10:00Z', 'sell', 100, 110), d('2026-12-29T01:00:00Z', 'sell', 100, 95), d('2026-12-29T02:00:00Z', 'buy', 100, 104)];
    expect(losingRun(deals, '2026-12-29', tz)).toBe(2); // a long closed lower, then a short closed higher
    expect(losingRun([...deals, d('2026-12-29T03:00:00Z', 'buy', 100, 99)], '2026-12-29', tz)).toBe(0);
    expect(losingRun(deals, '2026-12-30', tz)).toBe(0);
  });
  it('cleans up whatever is saved', () => {
    const c = cleanPlan({ on: 1, riskPct: 999, from: '25:00', to: '10:00', tz: 'Mars/Olympus', days: [1, 1, 9, 'x'], markets: ['US500', '', 7], checklist: [] });
    expect([c.on, c.riskPct, c.from, c.to, c.tz, c.days, c.markets, c.checklist]).toEqual([true, 10, '', '', 'Australia/Brisbane', [1], ['US500'], []]);
    expect(cleanPlan(null)).toEqual(DEFAULT_PLAN);
  });
});

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
describe('trading plan on the server', () => {
  it('is saved clean, warns on the order check, and refuses the order when enforced', async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-plan-')); // never the real data folder
    const { App } = await import('../server/app');
    const app = new App();
    await app.useFeed('mock');
    app.setState('settings', { ...app.settings, trading: { enabled: true, maxRiskPct: 5, maxOpen: 5 } });
    app.setState('plan', { on: true, enforce: false, markets: ['GER40'], minRR: 3, maxTradesPerDay: 0, days: [1, 2, 3, 4, 5, 6, 7] });
    expect(app.plan.markets).toEqual(['GER40']);
    const q = await app.feed.quote('US500'), px = q.ask ?? q.bid!;
    const order = { symbol: 'US500', side: 'buy' as const, volume: 0.1, entry: px, stopLoss: px - 20, takeProfit: px + 20 };
    const dry = await app.order(order, false);
    expect(dry.ok, JSON.stringify(dry)).toBe(true);
    expect(dry.planCheck!.breaches.join(' ')).toContain('US500 is not on your list');
    expect(dry.planCheck!.breaches.join(' ')).toContain('times the risk');
    app.setState('plan', { ...app.plan, enforce: true });
    const sent = await app.order(order, true);
    expect(sent.ok).toBe(false);
    expect((sent as { error: string }).error).toContain('Your trading plan does not allow this trade');
    expect(() => app.setState('plan', [])).toThrow();
  });
});
