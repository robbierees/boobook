// What must never go wrong with a real order: two for one, a stop put back, a whole trade closed for half, a different order from the one shown.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OrderUnknown, amendOf, planOrder } from '../shared/orders';
import type { BotPosition } from '../shared/types';

let app: any, trades: BotPosition[], placed: any[], amended: any[], closed: any[], place: () => Promise<any>, quote = { bid: 9000, ask: 9001 };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const pos = (o: Partial<BotPosition> = {}): BotPosition => ({ id: 'p1', kind: 'position', symbol: 'AUS200', side: 'buy', volume: 2, price: 9000, stopLoss: 9080, takeProfit: 9300, openedAt: 1, label: 'Boobook', ...o });
beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-orders-'));
  const { App } = await import('../server/app'); app = new App(); app.feed.stop(); app.settings.trading = { enabled: true, maxRiskPct: 1, maxOpen: 5, others: false };
});
beforeEach(() => {
  trades = []; placed = []; amended = []; closed = []; quote = { bid: 9000, ask: 9001 }; place = async () => ({ status: 'filled', positionId: 'p9' });
  Object.assign(app.feed, {
    quote: async () => quote, volumeRules: async () => ({ min: 0.1, max: 500, step: 0.1, digits: 1 }), moneyRate: async () => ({ rate: 1 }),
    trades: async () => ({ positions: trades.map((x) => ({ ...x })), deals: [], at: 1, balance: 10000, currency: 'AUD', accountKind: 'demo' }),
    placeOrder: async (p: any) => { placed.push(p); return place(); },
    amendOwn: async (id: string, c: any) => { amended.push([id, c]); return { status: 'changed' }; },
    closeOwn: async (id: string, v?: number) => { await wait(15); closed.push([id, v]); trades = trades.map((t) => ({ ...t, volume: t.volume - (v ?? t.volume) })).filter((t) => t.volume > 0); return { status: 'closed' }; },
  });
  app.status = () => ({ stale: false });
});
const order = { symbol: 'AUS200', side: 'buy' as const, volume: 1, entry: 9001, stopLoss: 8980, takeProfit: 9041, market: true };

describe('one ticket, one order', () => {
  it('the same ticket sent twice, together or later, places one order', async () => {
    const [a, b] = await Promise.all([app.order(order, true, 'tick-1'), app.order(order, true, 'tick-1')]); const c = await app.order(order, true, 'tick-1');
    expect(placed).toHaveLength(1); expect(a.ok && b.ok && c.ok).toBe(true);
  });
  it('two different tickets at the same moment: the second waits its turn', async () => {
    const [a, b] = await Promise.all([app.order(order, true, 'tick-2'), app.order(order, true, 'tick-3')]); expect(placed).toHaveLength(1); expect([a.ok, b.ok]).toEqual([true, false]);
  });
  it('no answer: says so, counts it, then finds the trade on the account', async () => {
    const before = app.ordersToday(); place = async () => { throw new OrderUnknown('no answer'); };
    expect(await app.order(order, true, 'tick-4')).toMatchObject({ ok: false, unknown: true }); expect(app.ordersToday()).toBe(before + 1);
    expect(await app.orderResult('tick-4')).toMatchObject({ ok: false, unknown: true }); // too soon to say it is not there
    trades = [pos({ id: 'p77', volume: 1, price: 9001 })]; expect(await app.orderResult('tick-4')).toMatchObject({ ok: true, sent: { status: 'filled' } });
    expect(await app.order(order, true, 'tick-4')).toMatchObject({ ok: true }); expect(placed).toHaveLength(1);
  });
  it('a trade that was already there is not mistaken for the lost one', async () => {
    trades = [pos({ id: 'p50', volume: 1 })]; place = async () => { throw new OrderUnknown('no answer'); }; await app.order(order, true, 'tick-5');
    expect(await app.orderResult('tick-5')).toMatchObject({ unknown: true });
  });
  it('after a restart the server still knows the ticket was sent', async () => {
    place = async () => { throw new OrderUnknown('no answer'); }; await app.order(order, true, 'tick-6'); app.sends.clear();
    expect(await app.order(order, true, 'tick-6')).toMatchObject({ unknown: true }); expect(placed).toHaveLength(1); expect(await app.orderResult('never')).toMatchObject({ unseen: true });
  });
  it('nothing is sent while prices have stopped, or on an account that keeps one trade per market', async () => {
    app.status = () => ({ stale: true }); expect((await app.order(order, true, 'tick-7')).error).toMatch(/stopped arriving/); app.status = () => ({ stale: false });
    const t = app.feed.trades; app.feed.trades = async () => ({ ...(await t()), positions: [pos({ side: 'sell' })], netting: true }); app.tradesCache = null;
    expect((await app.order(order, true, 'tick-8')).error).toMatch(/only one trade per market/); expect(placed).toHaveLength(0);
  });
});

describe('the order sent is the order shown', () => {
  const ctx = { cfg: { enabled: true, maxRiskPct: 1, maxOpen: 3 }, rules: { min: 0.1, max: 500, step: 0.1, digits: 1 }, balance: 10000, rate: 1, openCount: 0 };
  const r = { symbol: 'AUS200', side: 'buy' as const, volume: 1, entry: 9000, stopLoss: 8950, takeProfit: 9100, type: 'limit' as const };
  it('a limit order that would have become another kind is refused', () => {
    expect(planOrder(r, { bid: 9010, ask: 9011 }, ctx)).toMatchObject({ ok: true, type: 'limit' });
    for (const q of [{ bid: 8989, ask: 8990 }, { bid: 8995, ask: 9010 }]) expect(planOrder(r, q, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(/Price has moved/) });
  });
  it('a stop inside the spread is refused, for a buy and a sell', () => {
    const q = { bid: 9000, ask: 9002 }, m = { ...r, type: undefined, market: true };
    expect(planOrder({ ...m, stopLoss: 9000.5 }, q, ctx)).toMatchObject({ ok: false, error: expect.stringMatching(/gap between/) }); expect(planOrder({ ...m, stopLoss: 8999 }, q, ctx).ok).toBe(true);
    expect(planOrder({ ...m, side: 'sell', stopLoss: 9001.5, takeProfit: 8900 }, q, ctx).ok).toBe(false);
  });
});

describe('changing a trade', () => {
  beforeEach(() => { trades = [pos()]; quote = { bid: 9100, ask: 9101 }; });
  it('only what was changed is sent, so a stop the broker has moved is never put back', async () => {
    await app.amendOwn('p1', { trailing: false }); await app.amendOwn('p1', { takeProfit: 9400 });
    expect(amended).toEqual([['p1', { trailing: false }], ['p1', { takeProfit: 9400 }]]);
  });
  it('a typed stop that would go behind one the screen had not seen yet is refused; one the owner saw is allowed', async () => {
    expect(await app.amendOwn('p1', { stopLoss: 9050 }, 9040)).toMatchObject({ ok: false, error: expect.stringMatching(/moved to 9080/) }); expect(amended).toHaveLength(0);
    expect((await app.amendOwn('p1', { stopLoss: 9050 }, 9080)).ok).toBe(true); expect((await app.amendOwn('p1', { stopLoss: 9090 }, 9040)).ok).toBe(true);
  });
  it('a price that is not a number is refused, not taken as "leave it"', async () => { expect(amendOf({ stopLoss: 'x', takeProfit: null })).toEqual({ stopLoss: NaN }); expect((await app.amendOwn('p1', amendOf({ stopLoss: 'x' }))).ok).toBe(false); });
  it('two half closes at once close one half; one from an old screen closes nothing', async () => {
    const [a, b] = await Promise.all([app.closeOwn('p1', true, 2), app.closeOwn('p1', true, 2)]); expect([a.ok, b.ok]).toEqual([true, false]); expect(closed).toEqual([['p1', 1]]); expect(trades[0].volume).toBe(1);
    expect(await app.closeOwn('p1', true, 2)).toMatchObject({ ok: false, error: expect.stringMatching(/now 1 in size/) }); expect(closed).toHaveLength(1);
    expect(await app.halfOf('p1')).toEqual({ ok: true, closed: 0.5, size: 1 }); expect(closed).toHaveLength(1);
  });
  it('no answer to a change is reported as unknown', async () => { app.feed.amendOwn = async () => { throw new OrderUnknown('quiet'); }; expect(await app.amendOwn('p1', { takeProfit: 9400 })).toMatchObject({ ok: false, unknown: true }); });
  it('the first stop is remembered after it has been moved', async () => {
    trades = [pos({ id: 'p3', stopLoss: 8950 })]; app.tradesCache = null; await app.trades(); trades[0].stopLoss = 9000; app.tradesCache = null; expect((await app.trades()).positions[0]).toMatchObject({ stopLoss: 9000, firstStop: 8950 });
  });
});
