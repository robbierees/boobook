import { describe, expect, it } from 'vitest';
import { ALLOWED_OUTGOING, BlockedMessageError, TRADING_OUTGOING, guardOutgoing } from '../server/feed/allowlist';
import { checkAmend, planOrder, type OrderRequest } from '../shared/orders';
import { MockFeed } from '../server/feed/mock';

const cfg = { enabled: true, maxRiskPct: 1, maxOpen: 3 };
const rules = { min: 0.1, max: 100, step: 0.1, digits: 1 };
const quote = { bid: 9000, ask: 9001 };
const base: OrderRequest = { symbol: 'AUS200', side: 'buy', volume: 1, entry: 9001, stopLoss: 8981, takeProfit: 9041 };
const plan = (r: Partial<OrderRequest>, o: Partial<{ cfg: typeof cfg; balance: number; openCount: number; rate: number | undefined }> = {}) => planOrder({ ...base, ...r }, quote, { cfg, rules, balance: 10000, rate: 1, openCount: 0, ...o });

describe('order messages are blocked unless trading is switched on', () => {
  it('every order message is refused by default', () => {
    for (const t of Object.keys(TRADING_OUTGOING)) expect(() => guardOutgoing({ payloadType: Number(t), payload: {} })).toThrow(BlockedMessageError);
  });
  it('with trading on, only place, cancel, close and change-stop are added', () => {
    let allowed = 0;
    for (let t = 0; t <= 5000; t++) { try { guardOutgoing({ payloadType: t, payload: {} }, true); allowed++; } catch { /* blocked */ } }
    expect(allowed).toBe(Object.keys(ALLOWED_OUTGOING).length + 5);
    expect(Object.keys(TRADING_OUTGOING).map(Number).sort()).toEqual([2106, 2108, 2109, 2110, 2111]);
  });
  it('token renewal and account messages stay blocked even with trading on', () => {
    for (const t of [2173, 2104, 2162, 2112, 2151]) expect(() => guardOutgoing({ payloadType: t, payload: {} }, true)).toThrow(BlockedMessageError);
  });
  it('a payload cannot smuggle an order type inside an allowed message', () => {
    expect(() => guardOutgoing({ payloadType: 2124, payload: { payloadType: 2106 } }, true)).toThrow(BlockedMessageError);
  });
});

describe('order checks', () => {
  it('refuses everything while trading is off', () => { const r = plan({}, { cfg: { ...cfg, enabled: false } }); expect(r.ok).toBe(false); });
  it('picks market, limit or stop from where the entry sits', () => {
    expect(plan({})).toMatchObject({ ok: true, type: 'market', entry: 9001 });
    expect(plan({ entry: 8990, stopLoss: 8975, takeProfit: 9030 })).toMatchObject({ ok: true, type: 'limit' });
    expect(plan({ entry: 9020, stopLoss: 9005, takeProfit: 9060 })).toMatchObject({ ok: true, type: 'stop' });
    expect(plan({ side: 'sell', entry: 9020, stopLoss: 9035, takeProfit: 8990 })).toMatchObject({ ok: true, type: 'limit' });
    expect(plan({ side: 'sell', entry: 8980, stopLoss: 8995, takeProfit: 8950 })).toMatchObject({ ok: true, type: 'stop' });
  });
  it('refuses a stop or target on the wrong side', () => {
    expect(plan({ stopLoss: 9010 }).ok).toBe(false);
    expect(plan({ takeProfit: 8990 }).ok).toBe(false);
    expect(plan({ side: 'sell', entry: 9000, stopLoss: 8990, takeProfit: 8950 }).ok).toBe(false);
  });
  it('refuses more risk than the limit, and an unknown balance', () => {
    expect(plan({ volume: 6 }).ok).toBe(false); // 6 x 20 = 120 = 1.2% of 10,000
    expect(plan({ volume: 5 })).toMatchObject({ ok: true, risk: 100 });
    expect(planOrder(base, quote, { cfg, rules, openCount: 0 }).ok).toBe(false);
  });
  it('refuses a bad size, too many open trades and impossible numbers', () => {
    expect(plan({ volume: 0.05 }).ok).toBe(false);
    expect(plan({ volume: 1.25 }).ok).toBe(false);
    expect(plan({ volume: 500 }).ok).toBe(false);
    expect(plan({}, { openCount: 3 }).ok).toBe(false);
    expect(plan({ volume: NaN }).ok).toBe(false);
    expect(plan({ entry: -1 }).ok).toBe(false);
  });
});

describe('pretend feed', () => {
  it('will not take an order while trading is off, and only closes its own', async () => {
    const f = new MockFeed();
    const p = plan({}); if (!p.ok) throw new Error('plan');
    await expect(f.placeOrder(p)).rejects.toThrow(/BLOCKED/);
    f.trading = true;
    const r = await f.placeOrder(p);
    expect((await f.trades()).positions.some((x) => x.id === r.positionId && x.label === 'Boobook')).toBe(true);
    await expect(f.closeOwn('p1')).rejects.toThrow(/placed outside Boobook/);
    await f.closeOwn(r.positionId!);
    expect((await f.trades()).positions.some((x) => x.id === r.positionId)).toBe(false);
  });
  it('trades placed somewhere else can be closed or changed only with that switch on as well', async () => {
    const f = new MockFeed(); f.trading = true;
    await expect(f.closeOwn('p1')).rejects.toThrow(/placed outside Boobook/);
    await expect(f.amendOwn('p1', { stopLoss: 1, takeProfit: 2 })).rejects.toThrow(/placed outside Boobook/);
    f.manageOthers = true;
    await f.amendOwn('p1', { stopLoss: 8000, takeProfit: 9000 });
    expect((await f.trades()).positions.find((x) => x.id === 'p1')).toMatchObject({ stopLoss: 8000, takeProfit: 9000, label: 'pretend trade' });
    expect(await f.closeOwn('p1')).toEqual({ status: 'closing' });
    expect(await f.closeOwn('o1')).toEqual({ status: 'cancelled' });
    expect((await f.trades()).positions.filter((x) => x.id === 'p1' || x.id === 'o1')).toHaveLength(0);
    await expect(f.closeOwn('p1')).rejects.toThrow(/placed outside Boobook/);     // already gone
    f.trading = false;
    await expect(f.closeOwn('o1')).rejects.toThrow(/BLOCKED/);                     // the main switch still rules
  });
  it('canManage: own trades always, others only with the switch', async () => {
    const { canManage } = await import('../shared/orders');
    expect(canManage('Boobook', { others: false })).toBe(true); expect(canManage('ChartView', undefined)).toBe(true);
    expect(canManage('some-bot', { others: false })).toBe(false); expect(canManage(undefined, {})).toBe(false);
    expect(canManage('some-bot', { others: true })).toBe(true); expect(canManage(undefined, { others: true })).toBe(true);
  });
});

describe('moving a stop and target', () => {
  const pos = { side: 'buy' as const, volume: 2, price: 9000, kind: 'position' as const }, q = { bid: 9010, ask: 9011 }, o = { cfg, digits: 1, balance: 10000, rate: 1 };
  it('accepts a sensible change and a stop that locks in profit', () => {
    expect(checkAmend(pos, 8980, 9060, q, o)).toMatchObject({ ok: true, risk: 40 });
    expect(checkAmend(pos, 9005, 9060, q, o)).toMatchObject({ ok: true, risk: 0 });
  });
  it('refuses the wrong side, too much risk, missing numbers and trading off', () => {
    expect(checkAmend(pos, 9020, 9060, q, o).ok).toBe(false);
    expect(checkAmend(pos, 8980, 9000, q, o).ok).toBe(false);
    expect(checkAmend(pos, 8900, 9060, q, o).ok).toBe(false); // 2 x 100 = 2% of balance
    expect(checkAmend(pos, NaN, 9060, q, o).ok).toBe(false);
    expect(checkAmend(pos, 8980, 9060, q, { ...o, cfg: { ...cfg, enabled: false } }).ok).toBe(false);
    expect(checkAmend({ ...pos, side: 'sell' }, 9030, 8950, q, o)).toMatchObject({ ok: true });
    expect(checkAmend({ ...pos, side: 'sell' }, 9005, 8950, q, o).ok).toBe(false);
  });
  it('a waiting order is checked against its own entry price', () => {
    expect(checkAmend({ ...pos, kind: 'order', price: 8950 }, 8930, 9000, q, o)).toMatchObject({ ok: true });
    expect(checkAmend({ ...pos, kind: 'order', price: 8950 }, 8960, 9000, q, o).ok).toBe(false);
  });
});

import { OWN_LABEL as LABEL_NOW, isOwn } from '../shared/orders';
describe('own-trade label after the rename', () => {
  it('new trades carry the new name, and trades placed under the old name are still ours', () => {
    expect(LABEL_NOW).toBe('Boobook');
    expect(isOwn('Boobook')).toBe(true); expect(isOwn('ChartView')).toBe(true);
    expect(isOwn('ict-bot')).toBe(false); expect(isOwn(undefined)).toBe(false); expect(isOwn('')).toBe(false);
  });
});
