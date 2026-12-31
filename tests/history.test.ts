import { afterAll, describe, expect, it } from 'vitest';
import { balanceCheck, historyStats, joinFills, type Fill } from '../shared/history';

const T = 1_800_000_000;
const open = (pos: string, side: 'buy' | 'sell', time: number, x: Partial<Fill> = {}): Fill => ({ id: `${pos}o`, pos, symbol: 'AUS200', side, volume: 2, price: 100, time, closing: false, own: true, ...x });
const shut = (pos: string, side: 'buy' | 'sell', time: number, price: number, gross: number, balance: number, x: Partial<Fill> = {}): Fill => ({ id: `${pos}c${time}`, pos, symbol: 'AUS200', side, volume: 2, price, time, closing: true, entry: 100, gross, swap: -1, commission: -2, balance, ...x });

describe('trade history sums', () => {
  it('takes costs off, and gives the result as per cent of the balance before it closed', () => {
    const [t] = joinFills([open('p1', 'buy', T), shut('p1', 'sell', T + 3600, 110, 23, 1020)]);
    expect(t).toMatchObject({ side: 'long', entry: 100, exit: 110, opened: T, closed: T + 3600, gross: 23, costs: -3, net: 20, own: true }); expect(t.pct).toBeCloseTo(2, 9);
  });
  it('shows commission on its own, apart from overnight charges and fees, and the parts add up', () => {
    const [t] = joinFills([open('p1', 'buy', T), shut('p1', 'sell', T + 60, 110, 10, 1020, { volume: 1, fee: -0.5 }), shut('p1', 'sell', T + 90, 110, 10, 1027, { volume: 1 })]);
    expect(t).toMatchObject({ gross: 20, commission: -4, other: -2.5, costs: -6.5, net: 13.5 });
    expect(historyStats([t, t])).toMatchObject({ commission: -8, other: -5, costs: -13 });
    expect(joinFills([{ ...shut('p2', 'sell', T, 110, 1, 1), gross: undefined }])[0].commission).toBeUndefined();
  });
  it('a trade closed in two pieces is one row; the same fill sent twice counts once', () => {
    const a = shut('p1', 'buy', T + 10, 90, 13, 1010, { volume: 1 }), b = shut('p1', 'buy', T + 20, 96, -7, 1000, { volume: 3 });
    const l = joinFills([open('p1', 'sell', T, { volume: 4 }), a, b, a], new Set(['p1'])); expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ side: 'short', volume: 4, exit: 94.5, net: 0, closed: T + 20, part: true });
  });
  it('a trade opened before the period says so instead of guessing, and an open trade is not history', () => {
    const l = joinFills([shut('p1', 'sell', T, 90, -20, 977), open('p2', 'buy', T)]); expect(l).toHaveLength(1); expect(l[0].opened).toBeUndefined(); expect(l[0].own).toBeUndefined();
  });
  it('adds a period up from the balance it began with', () => {
    const l = joinFills([shut('p1', 'sell', T, 110, 103, 1100), shut('p2', 'sell', T + 9, 95, -47, 1050)]), s = historyStats(l);
    expect(s).toMatchObject({ trades: 2, wins: 1, losses: 1, net: 50, costs: -6, avgWin: 100, avgLoss: -50 }); expect(s.pct).toBeCloseTo(5, 9); expect(s.best!.id).toBe('p1'); expect(historyStats([]).net).toBeUndefined();
  });
  it('checks the sums against the balance: right way round passes, wrong way round fails, one deposit is forgiven', () => {
    let b = 1000; const run = (sign: number, deposit = 0) => { b = 1000; return Array.from({ length: 10 }, (_, i) => { b += 10 - 1 - 2 + (i === 5 ? deposit : 0); return shut(`p${i}`, 'sell', T + i, 101, 10, b, { swap: -1 * sign, commission: -2 * sign }); }); };
    expect(balanceCheck(run(1))).toEqual({ steps: 9, agree: 9, ok: true }); expect(balanceCheck(run(1).map((f, i) => ({ ...f, id: `z${i % 2 ? i : 90 - i}`, time: i ? T + 5 : T })))).toEqual({ steps: 9, agree: 9, ok: true }); /* all closed at once, listed in another order */ expect(balanceCheck(run(-1)).ok).toBe(false); expect(balanceCheck(run(1, 500))).toEqual({ steps: 9, agree: 8, ok: true });
  });
  it('a win on price that costs turn into a loss is a loss', () => { expect(historyStats(joinFills([shut('p1', 'sell', T, 101, 2, 999)]))).toMatchObject({ wins: 0, losses: 1 }); });
});

describe('reading the history week by week', async () => {
  const { mkdtempSync } = await import('node:fs'), { tmpdir } = await import('node:os'), { join } = await import('node:path'); const was = process.env.MYCHARTS_DATA; process.env.MYCHARTS_DATA = mkdtempSync(join(tmpdir(), 'hist-'));
  const { TradeHistory } = await import('../server/history'); afterAll(() => { if (was === undefined) delete process.env.MYCHARTS_DATA; else process.env.MYCHARTS_DATA = was; });
  const make = (key: string, fail = false) => { const asked: [number, number][] = []; const all = Array.from({ length: 40 }, (_, i) => shut(`q${i}`, 'sell', T - i * 86400 - 60, 101, 5, 2000 - 2 * i));
    const feed = { accountKey: () => key, fills: async (a: number, b: number) => { asked.push([a, b]); if (fail) throw new Error('timeout'); const f = all.filter((x) => x.time >= a && x.time < b); return f.length > 4 ? { fills: f.slice(0, 4), more: true } : { fills: f, more: false }; } };
    return { asked, h: new TradeHistory({ feed, trades: async () => ({ positions: [], deals: [], at: T, currency: 'AUD' }) } as never, () => T, 0) }; };
  const whole = async (h: InstanceType<typeof TradeHistory>, days: number) => { let r = await h.list(days); for (let i = 0; i < 20 && r.loading; i++) r = await h.list(days); return r; };
  it('gets every trade even when the broker cuts a week short, and asks for a finished week only once', async () => {
    const a = make('one'), r = await whole(a.h, 30); expect(r.loading).toBe(0); expect(r.trades).toHaveLength(30); expect(new Set(r.trades.map((t) => t.id)).size).toBe(30);
    const n = a.asked.length; await whole(a.h, 30); expect(a.asked.length).toBe(n); expect((await whole(a.h, 365)).trades).toHaveLength(40);
  });
  it('never mixes two accounts, and says when the broker did not answer', async () => {
    const b = make('two', true), r = await whole(b.h, 30); expect(r.trades).toHaveLength(0); expect(r.error).toMatch(/did not give all/);
  });
});
