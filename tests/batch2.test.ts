// Break-even, half close, the typed ticket, 30m / 2h / monthly candles, alerts on any indicator, move alerts and the self-filling journal.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { canBreakEven, checkAmend, halfSize, planOrder } from '../shared/orders';
import { barEnd, bucketStart, closedOnly } from '../shared/timeframes';
import { alertText, indChoices, indHit, moveHit, moveIn, moveSince, type IndRule } from '../shared/alerts';
import { cleanEntry, fillJournal, type JournalEntry } from '../shared/myjournal';
import { spread } from '../web/src/draw';
import { MockFeed } from '../server/feed/mock';
import type { BotTrades, Candle } from '../shared/types';

const u = (s: string) => Date.parse(s) / 1000;

describe('trade buttons', () => {
  it('half of a trade in the broker\'s steps, or nothing when a half is too small', () => {
    expect(halfSize(2, { min: 0.1, step: 0.1 })).toBe(1); expect(halfSize(0.5, { min: 0.1, step: 0.1 })).toBe(0.2); expect(halfSize(0.3, { min: 0.1, step: 0.1 })).toBe(0.1);
    expect(halfSize(0.1, { min: 0.1, step: 0.1 })).toBeUndefined(); expect(halfSize(1, { min: 1, step: 1 })).toBeUndefined(); expect(halfSize(250, { min: 1, step: 1 })).toBe(125);
  });
  it('break-even only once the trade is ahead and the stop is not already there', () => {
    const t = { side: 'buy' as const, kind: 'position' as const, price: 100, stopLoss: 95 };
    expect(canBreakEven(t, 101)).toBe(true); expect(canBreakEven(t, 99)).toBe(false); expect(canBreakEven(t, undefined)).toBe(false);
    expect(canBreakEven({ ...t, stopLoss: 100 }, 105)).toBe(false); expect(canBreakEven({ ...t, stopLoss: undefined }, 105)).toBe(true); expect(canBreakEven({ ...t, kind: 'order' }, 105)).toBe(false);
    expect(canBreakEven({ side: 'sell', kind: 'position', price: 100, stopLoss: 105 }, 99)).toBe(true);
  });
  it('a trade with no target may keep none; one that has a target may not lose it by accident', () => {
    const o = { cfg: { enabled: true, maxRiskPct: 1, maxOpen: 3 }, digits: 1, balance: 10000, rate: 1 }, q = { bid: 9010, ask: 9011 }, t = { side: 'buy' as const, volume: 2, price: 9000, kind: 'position' as const };
    expect(checkAmend(t, 8990, undefined, q, o)).toMatchObject({ ok: true }); expect(checkAmend({ ...t, takeProfit: 9050 }, 8990, undefined, q, o).ok).toBe(false);
  });
  it('a market ticket fills at the live price whatever was typed, and is still risk checked', () => {
    const ctx = { cfg: { enabled: true, maxRiskPct: 1, maxOpen: 3 }, rules: { min: 0.1, max: 100, step: 0.1, digits: 1 }, balance: 10000, rate: 1, openCount: 0 }, q = { bid: 9000, ask: 9001 };
    const r = { symbol: 'AUS200', side: 'buy' as const, volume: 1, entry: 8500, stopLoss: 8981, takeProfit: 9041, market: true };
    expect(planOrder(r, q, ctx)).toMatchObject({ ok: true, type: 'market', entry: 9001, risk: 20 }); expect(planOrder({ ...r, side: 'sell', stopLoss: 9020, takeProfit: 8960 }, q, ctx)).toMatchObject({ ok: true, type: 'market', entry: 9000 });
    expect(planOrder({ ...r, volume: 6 }, q, ctx).ok).toBe(false); expect(planOrder({ ...r, stopLoss: 9005 }, q, ctx).ok).toBe(false);
  });
  it('the pretend feed closes half, then the rest, and remembers a trailing stop', async () => {
    const f = new MockFeed(); f.manageOthers = true;
    await expect(f.closeOwn('p1', 1)).rejects.toThrow(/BLOCKED/); f.trading = true;
    const at = async () => (await f.trades()).positions.find((x) => x.id === 'p1');
    const v = (await at())!.volume; await f.closeOwn('p1', v / 2); expect((await at())!.volume).toBe(v / 2);
    await f.amendOwn('p1', { stopLoss: 8000, trailing: true }); expect(await at()).toMatchObject({ stopLoss: 8000, trailing: true });
    await f.closeOwn('p1'); expect(await at()).toBeUndefined();
  });
  it('labels are moved apart, keep their order and stay on the chart', () => {
    expect(spread([50, 100, 200], 18)).toEqual([50, 100, 200]);
    const s = spread([100, 98, 99], 18); expect(s[1]).toBe(98); expect(s[2]).toBe(116); expect(s[0]).toBe(134);
    const e = spread([395, 398], 18, 400); expect(e[1]).toBeLessThanOrEqual(400); expect(e[1] - e[0]).toBeGreaterThanOrEqual(18);
  });
});

describe('30m, 2h and monthly candles', () => {
  it('2h candles line up with the 5pm New York day, summer and winter', () => {
    expect(bucketStart(u('2026-12-10T23:30:00Z'), '2h')).toBe(u('2026-12-10T22:00:00Z')); expect(bucketStart(u('2026-07-10T22:30:00Z'), '2h')).toBe(u('2026-07-10T21:00:00Z'));
    expect(bucketStart(u('2026-07-10T03:59:59Z'), '30m')).toBe(u('2026-07-10T03:30:00Z'));
  });
  it('a month starts and ends on the calendar, whatever its length', () => {
    for (const [t, from, to] of [['2026-02-14T00:00:00Z', '2026-01-31T22:00:00Z', '2026-02-28T22:00:00Z'], ['2026-07-31T20:00:00Z', '2026-06-30T21:00:00Z', '2026-07-31T21:00:00Z'], ['2028-02-29T12:00:00Z', '2028-01-31T22:00:00Z', '2028-02-29T22:00:00Z']] as const) {
      const s = bucketStart(u(t), 'M'); expect(s).toBe(u(from)); expect(barEnd(s, 'M')).toBeGreaterThanOrEqual(u(to)); expect(barEnd(s, 'M') - u(to)).toBeLessThanOrEqual(3 * 3600); // never early
    }
    expect(barEnd(u('2026-02-01T00:00:00Z'), 'M')).toBe(u('2026-03-01T00:00:00Z'));
  });
  it('no-future rule: a month is not finished until it has ended', () => {
    const c = [u('2026-01-31T22:00:00Z'), u('2026-02-28T22:00:00Z')].map((time) => ({ time, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
    expect(closedOnly(c, 'M', u('2026-03-30T00:00:00Z'))).toHaveLength(1); expect(closedOnly(c, 'M', u('2026-02-27T00:00:00Z'))).toHaveLength(0); expect(closedOnly(c, 'M', u('2026-04-02T00:00:00Z'))).toHaveLength(2);
  });
});

describe('alerts on any indicator', () => {
  const c = [1, 2, 3].map((i) => ({ time: i * 60, close: [0, 9, 9, 11][i] })), line = (name: string, v: number[], pane: 'main' | 'sub' = 'main') => ({ name, color: '#fff', pane, points: v.map((value, i) => ({ time: (i + 1) * 60, value })) });
  const rule = (o: Partial<IndRule>): IndRule => ({ plugin: 'x', name: 'X', params: {}, part: 'line', key: 'a', op: 'price_above', ...o });
  const none = {};
  it('price or a line crossing: only on the candle it happens', () => {
    const out = { lines: [line('a', [10, 10, 10]), line('b', [5, 11, 9])] };
    expect(indHit(rule({}), c, out, none)).toBe(true); expect(indHit(rule({}), c.slice(0, 2).concat({ time: 180, close: 9 }), out, none)).toBe(false); expect(indHit(rule({ op: 'price_below' }), c, out, none)).toBe(false);
    expect(indHit(rule({ op: 'under', key: 'b', other: 'a' }), c, out, none)).toBe(true); expect(indHit(rule({ op: 'over', key: 'b', other: 'a' }), c, out, none)).toBe(false);
    expect(indHit(rule({ op: 'below', key: 'b', value: 10 }), c, out, none)).toBe(true); expect(indHit(rule({ op: 'below', key: 'b' }), c, out, none)).toBe(false); expect(indHit(rule({ key: 'gone' }), c, out, none)).toBe(false);
  });
  it('levels, zones and signals', () => {
    const level = { levels: [{ price: 10, from: 0, label: 'PDH', color: '' }] }; expect(indHit(rule({ part: 'level', key: 'PDH' }), c, level, none)).toBe(true); expect(indHit(rule({ part: 'level', key: 'PDL' }), c, level, none)).toBe(false);
    const box = { boxes: [{ top: 12, bottom: 10, from: 60, label: 'FVG', color: '' }] }; expect(indHit(rule({ part: 'zone', key: '', op: 'enter' }), c, box, box)).toBe(true); expect(indHit(rule({ part: 'zone', key: '', op: 'new' }), c, box, box)).toBe(false); expect(indHit(rule({ part: 'zone', key: 'FVG', op: 'new' }), c, box, none)).toBe(true);
    const m = { marks: [{ time: 120, price: 1, text: 'BUY', color: '', above: true }] }; expect(indHit(rule({ part: 'signal', key: '', op: 'new' }), c, m, none)).toBe(true); expect(indHit(rule({ part: 'signal', key: '', op: 'new' }), c, m, m)).toBe(false); expect(indHit(rule({ part: 'signal', key: 'SELL', op: 'new' }), c, m, none)).toBe(false);
    expect(indChoices({ lines: [line('a', [1, 2, 3])], ...level, ...box, ...m })).toEqual({ lines: [{ name: 'a', title: 'a', onPrice: true, last: 3 }], levels: [{ name: 'PDH', price: 10 }], zones: ['FVG'], signals: ['BUY'] });
  });
  it('a line drawn in stretches is one line; two lines side by side are not', () => {
    const part = (name: string, from: number, v: number[]) => ({ name, title: 'Trail', color: '', pane: 'main' as const, points: v.map((value, i) => ({ time: (from + i) * 60, value })) });
    const flip = { lines: [part('Trail down from 60', 1, [10, 10]), part('Trail up from 180', 3, [8])] };
    expect(indChoices(flip).lines).toEqual([{ name: 'Trail', title: 'Trail', onPrice: true, last: 8 }]); expect(indHit(rule({ key: 'Trail' }), c, flip, none)).toBe(true); // below the old stretch, then above the new one
    const both = { lines: [part('upper', 1, [20, 20, 20]), part('lower', 1, [10, 10, 10])] }; expect(indChoices(both).lines.map((l) => l.name)).toEqual(['upper', 'lower']); expect(indHit(rule({ key: 'lower' }), c, both, none)).toBe(true); expect(indHit(rule({ key: 'upper' }), c, both, none)).toBe(false);
    expect(indChoices({ lines: [line('old', [1]), line('now', [1, 2, 3])] }).lines.map((l) => l.name)).toEqual(['now']);
  });
  it('levels that still run to the latest candle count, and named breaks and patterns are signals', () => {
    const last = c[c.length - 1].time, lv = { levels: [{ price: 5, label: 'old', color: '', to: last - 60 }, { price: 10, label: 'PDH', color: '', to: last }] } as never;
    expect(indChoices(lv, last).levels.map((l) => l.name)).toEqual(['PDH']);
    const seg = (t: number) => ({ segments: [{ from: { time: 60, value: 1 }, to: { time: t, value: 1 }, color: '', label: 'BOS' }] }) as never;
    expect(indChoices(seg(last)).signals).toEqual(['BOS']);
    expect(indHit(rule({ part: 'signal', key: 'BOS' }), c, seg(last), none)).toBe(true); expect(indHit(rule({ part: 'signal', key: 'BOS' }), c, seg(last), seg(last - 60))).toBe(false); // the same one, stretched
  });
  it('per cent moves over a day or a stretch of time', () => {
    const f = Array.from({ length: 70 }, (_, i) => ({ time: i * 60, open: 100, high: i === 69 ? 102 : 100, low: i === 5 ? 90 : 100, close: 100 }));
    expect(moveIn(f, 15)[0]).toMatchObject({ from: 100, to: 102 }); expect(moveIn(f, 15)[0].pct).toBeCloseTo(2); // a spike between two looks counts, and only the last 15 minutes are looked at
    expect(moveIn(f, 64)[0].from).toBe(90); expect(moveIn(f, 61)[0].from).toBe(100); expect(moveIn(f, 15, 69 * 60)).toEqual([]);
    const gap = [{ time: 0, open: 90, high: 90, low: 90, close: 90 }, ...f.slice(0, 3).map((c) => ({ ...c, time: c.time + 200000 }))]; expect(moveIn(gap, 240)[0].pct).toBe(0); // the jump over a weekend is not a move in 4 hours
    expect(moveSince(100, f.slice(-3)).map((m) => m.to)).toEqual([102, 100]);
    expect(moveHit({ pct: 1, mins: 0, dir: 'either' }, -1.2)).toBe(true); expect(moveHit({ pct: 1, mins: 0, dir: 'up' }, -1.2)).toBe(false); expect(moveHit({ pct: 2, mins: 0, dir: 'down' }, -1.2)).toBe(false);
    expect(alertText({ move: { pct: 1.5, mins: 60, dir: 'up' } })).toBe('moves up 1.5% in an hour'); expect(alertText({ tf: '1h', ind: rule({}) })).toBe('1h: closes above X: a');
  });
});

describe('the server checks them, and fires each once', () => {
  let app: any, watch: any, Journal: any; const sent: string[] = [];
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-b2-'));
    app = new (await import('../server/app')).App(); Journal = (await import('../server/myjournal')).MyJournal;
    watch = new (await import('../server/watch')).Watch(app, async (_: string, i: any) => { sent.push(String(i.body)); return { ok: true, status: 200 }; });
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, enabled: true } }); watch.ensureTopic();
  });
  const bars = (closes: number[], step = 3600, end = Math.floor(Date.now() / 1000) - 30): Candle[] => closes.map((close, i) => ({ time: end - (closes.length - i) * step, open: close, high: close + 1, low: close - 1, close, volume: 1 }));
  it('an average cross on a real indicator, with its own settings', async () => {
    let c = bars(Array(60).fill(100), 3600, Math.floor(Date.now() / 1000) - 3700); app.closedCandles = async () => c;
    app.setState('alerts', [{ id: 'i1', symbol: 'AUS200', kind: 'indicator', tf: '1h', active: true, ind: { plugin: 'sma', name: 'Simple average', params: {}, part: 'line', key: '', op: 'price_above' } }]);
    const { INDICATORS, loadAddons } = await import('../server/addons'); await loadAddons();
    const p = INDICATORS.get('sma')!, { defaultParams } = await import('../shared/indicators/api');
    const key = p.compute({ symbol: 'AUS200', tf: '1h', candles: c, params: defaultParams(p), other: () => [], session: { tz: 'UTC', open: '00:00', close: '01:00' } }).lines![0].name;
    app.setState('alerts', [{ ...app.alerts[0], ind: { ...app.alerts[0].ind, key } }]);
    await watch.alerts.checkIndicators(); expect(app.alerts[0].active).toBe(true); expect(sent).toHaveLength(0); // the first look only takes note
    c = [...c.slice(1), { time: c[59].time + 3600, open: 100, high: 121, low: 100, close: 120, volume: 1 }];
    await watch.alerts.checkIndicators(); await new Promise((r) => setTimeout(r, 20));
    expect(app.alerts[0].active).toBe(false); expect(sent).toHaveLength(1); expect(sent[0]).toContain('closes above Simple average');
    await watch.alerts.checkIndicators(); expect(sent).toHaveLength(1);
  });
  it('a move alert fires once a day, and stays quiet when a market is shut', async () => {
    const days = bars([99, 100], 86400), min = bars([102, 102], 60); app.closedCandles = async () => days; // made once: a day's candle keeps its time
    app.candles = async () => min;
    app.setState('alerts', [{ id: 'm1', symbol: 'AUS200', kind: 'move', active: true, move: { pct: 2, mins: 0, dir: 'either' } }]);
    await watch.alerts.checkMoves(); await new Promise((r) => setTimeout(r, 20));
    expect(app.alerts[0].active).toBe(false); expect(sent).toHaveLength(2); expect(sent[1]).toContain('AUS200 rose 3.00%');
    app.setState('alerts', [{ ...app.alerts[0], active: true }]); await watch.alerts.checkMoves(); expect(app.alerts[0].active).toBe(true); expect(sent).toHaveLength(2); // same day: quiet
    app.candles = async () => bars([...Array(20).fill(100), 110], 60, Math.floor(Date.now() / 1000) - 7200);
    app.setState('alerts', [{ id: 'm2', symbol: 'AUS200', kind: 'move', active: true, move: { pct: 2, mins: 60, dir: 'either' } }]);
    await watch.alerts.checkMoves(); expect(app.alerts[0].active).toBe(true); expect(sent).toHaveLength(2);
  });
  it('the journal on disk: fills once, keeps your words, and a deleted trade stays deleted', () => {
    const j = new Journal(), now = Math.floor(Date.now() / 1000); expect(j.fill({ ...T([P({ openedAt: now })], []), at: now })).toBe(1); expect(j.fill({ ...T([P({ openedAt: now })], []), at: now })).toBe(0);
    const e = j.list().entries[0]; j.put({ ...e, note: 'why', auto: { ...e.auto, profit: 999999 } }); expect(j.list().entries[0]).toMatchObject({ note: 'why' }); expect(j.list().entries[0].auto.profit).toBeUndefined();
    j.fill(T([], [D({ time: now + 60 })])); expect(j.list().entries[0]).toMatchObject({ result: 'win', note: 'why', r: 2 });
    j.remove(e.id); expect(j.fill(T([], [D({ time: now + 60 })]))).toBe(0); expect(new Journal().fill(T([], [D({ time: now + 60 })]))).toBe(0);
  });
});

const P = (o = {}): BotTrades['positions'][number] => ({ id: 'p1', kind: 'position', symbol: 'AUS200', side: 'buy', volume: 2, price: 100, stopLoss: 95, openedAt: 1000, ...o });
const D = (o = {}): BotTrades['deals'][number] => ({ id: 'd1', positionId: 'p1', symbol: 'AUS200', side: 'sell', volume: 2, price: 110, time: 2000, closing: true, entryPrice: 100, profit: 20, ...o });
const T = (positions: BotTrades['positions'], deals: BotTrades['deals']): BotTrades => ({ at: 1000, positions, deals, currency: 'AUD', accountKind: 'demo' });
describe('the journal that fills itself in', () => {
  const step = (have: JournalEntry[], t: BotTrades, since = 500, skip?: Set<string>) => { const ch = fillJournal(have, t, since, skip); return [...ch, ...have.filter((e) => !ch.some((x) => x.id === e.id))]; };
  it('opens, part closes and finishes one entry, with the money and the size of risk', () => {
    let j = step([], T([P()], [])); expect(j).toHaveLength(1); expect(j[0]).toMatchObject({ symbol: 'AUS200', side: 'long', result: 'open', r: null, auto: { entry: 100, size: 2, stop: 95 } });
    expect(cleanEntry(j[0], 1)).toEqual(j[0]); // survives being saved
    expect(fillJournal(j, T([P()], []), 500)).toHaveLength(0);
    j = step(j, T([P({ volume: 1, stopLoss: 100 })], [D({ volume: 1, price: 106, profit: 6 })])); expect(j[0]).toMatchObject({ result: 'open', auto: { size: 2, stop: 95, exit: 106, profit: 6 } }); // the first stop is what was risked
    j = step(j, T([], [D({ volume: 1, price: 106, profit: 6 }), D({ id: 'd2', volume: 1, price: 100, profit: 0 })])); expect(j[0]).toMatchObject({ result: 'win', r: 0.6, auto: { size: 2, exit: 103, profit: 6, currency: 'AUD', done: true } });
    expect(fillJournal(j, T([], []), 500)).toHaveLength(0);
  });
  it('on the pretend account: half closed, then closed, and the entry finishes by itself', async () => {
    const f = new MockFeed(); f.trading = true;
    const { positionId: id } = (await f.placeOrder({ symbol: 'US500', side: 'buy', type: 'market', volume: 2, entry: 1, stopLoss: 0.5 } as never)) as { positionId: string };
    let j = step([], await f.trades(), 0); await f.closeOwn(id, 1); j = step(j, await f.trades(), 0);
    expect(j.find((e) => e.auto!.pos === id)).toMatchObject({ result: 'open', auto: { size: 2 } });
    await f.closeOwn(id); j = step(j, await f.trades(), 0);
    expect(j.find((e) => e.auto!.pos === id)).toMatchObject({ result: 'win', auto: { size: 2, done: true } });
  });
  it('sells, losses, old trades and unknown exits', () => {
    expect(step([], T([], [D({ side: 'buy', price: 110 })]))[0]).toMatchObject({ side: 'short', result: 'loss', r: null });
    expect(step([], T([], [D()]), 5000)).toHaveLength(0); // finished before the journal was switched on
    expect(step(step([], T([P()], [])), T([], []))[0]).toMatchObject({ result: 'open', auto: { gone: true } }); // closed, price unknown: never guessed
    expect(step([], T([P({ kind: 'order' })], []))).toHaveLength(0); expect(step([], T([P()], []), 500, new Set(['t-demo-p1']))).toHaveLength(0);
  });
});
