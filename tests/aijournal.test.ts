import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callGroups, callLessons, ownPlan, settleOwn, verdict, type AiCall } from '../shared/aijournal';

const T = 1_798_000_200, bar = (i: number, open: number, high: number, low: number, close: number) => ({ time: T + i * 900, open, high, low, close, volume: 1 }) as any;

describe('the AI at its own prices', () => {
  it('needs an entry, a stop and a target on the right sides', () => {
    expect(ownPlan('long', 100, 100, 99, 102)).toMatchObject({ now: true, status: 'open' });
    expect(ownPlan('long', 100, 98, 97, 102)).toMatchObject({ now: false, status: 'waiting' });
    expect(ownPlan('long', 100, 100, 101, 102)).toBeUndefined(); expect(ownPlan('short', 100, 100, 99, 98)).toBeUndefined(); expect(ownPlan('long', 100, 100, 99)).toBeUndefined();
  });
  it('waits for the entry, and says missed when price goes without it or never comes', () => {
    const p = ownPlan('long', 100, 98, 97, 102)!;
    expect(settleOwn(p, 'long', T, 100, 0, [bar(0, 100, 101, 99, 100)])).toMatchObject({ status: 'waiting' });
    expect(settleOwn(p, 'long', T, 100, 0, [bar(0, 100, 103, 99, 102)])).toMatchObject({ status: 'missed' });
    expect(settleOwn(p, 'long', T, 100, 0, Array.from({ length: 96 }, (_, i) => bar(i, 100, 101, 99, 100)))).toMatchObject({ status: 'missed' });
    expect(settleOwn(p, 'long', T, 100, 0.1, [bar(0, 100, 101, 97.9, 98.5), bar(1, 98.5, 102, 98.4, 102)])).toMatchObject({ status: 'win', r: 3.9 }); // 4 to 1, less the spread
  });
  it('takes the worse case: stop first, no win on the candle that fills it, and a jump past the stop costs more', () => {
    const p = ownPlan('long', 100, 98, 97, 102)!, now = ownPlan('short', 100, 100, 101, 98)!;
    expect(settleOwn(p, 'long', T, 100, 0, [bar(0, 100, 103, 97.5, 102)])).toMatchObject({ status: 'open' });
    expect(settleOwn(p, 'long', T, 100, 0, [bar(0, 100, 103, 96, 102)])).toMatchObject({ status: 'loss', r: -1 });
    expect(settleOwn(now, 'short', T, 100, 0, [bar(0, 100, 101, 97, 98)])).toMatchObject({ status: 'loss', r: -1 });
    expect(settleOwn(now, 'short', T, 100, 0, [bar(0, 100, 100.5, 99.5, 100), bar(1, 103, 103, 102, 102)])).toMatchObject({ status: 'loss', r: -3 });
  });
  it('never uses a candle from before the decision', () => {
    const p = ownPlan('short', 100, 100, 101, 98)!;
    expect(settleOwn(p, 'short', T, 100, 0, [bar(-2, 100, 105, 90, 100), bar(-1, 100, 105, 90, 100)])).toEqual(p);
  });
});

describe('what the record says', () => {
  const call = (picked: boolean, status: string, i = 0): AiCall => ({ id: `${picked}${status}${i}`, runId: 'r', at: T, symbol: 'AUS200', direction: 'long', picked, ...(picked ? {} : { reason: 'messy' as const }), note: 'Choppy.', same: { status, r: status === 'win' ? 2 : -1, closedAt: T + i } as any });
  const many = (picked: boolean, win: number, loss: number) => [...Array.from({ length: win }, (_, i) => call(picked, 'win', i)), ...Array.from({ length: loss }, (_, i) => call(picked, 'loss', i))];
  it('says nothing until something finishes, and that a few prove nothing', () => {
    expect(callLessons([call(false, 'open')])).toBeNull(); expect(verdict(callGroups([call(false, 'open')]))).toMatch(/Nothing has finished/);
    expect(verdict(callGroups(many(false, 2, 1)))).toMatch(/2 of 3 would have won.*Too few to judge/);
    expect(callLessons(many(false, 2, 1))!.record.join()).toMatch(/small sample/);
  });
  it('is plain about being too fussy, or right, once there are enough', () => {
    expect(verdict(callGroups(many(false, 20, 20)))).toMatch(/turning down too many good ones/);
    expect(verdict(callGroups(many(false, 8, 30)))).toMatch(/right to turn them down/);
    expect(verdict(callGroups([...many(true, 18, 20), ...many(false, 8, 30)]))).toMatch(/picks do better/);
    expect(verdict(callGroups([...many(true, 5, 30), ...many(false, 15, 20)]))).toMatch(/no better/);
    expect(callGroups(many(false, 1, 1)).find((g) => g.key === 'passed')).toMatchObject({ rate: 0.5, avgPct: 50 });
  });
});

describe('the AI writing in it', () => {
  let app: any, agent: any, AiJournal: any, j: any, sym = '', dir: 'long' | 'short' = 'long';
  const run = (extra = {}) => (agent.run = { id: 'run1', token: 't', child: null, allowMore: false, mode: 'live', watch: true, symbol: sym, alias: new Map(), rev: new Map(), analyses: new Map(), n: 0, ...extra });
  const settle = () => new Promise((r) => setTimeout(r, 300));
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-aij-'));
    const { App } = await import('../server/app'); const { Agent } = await import('../server/agent'); ({ AiJournal } = await import('../server/aijournal'));
    app = new App(); app.feed.stop(); agent = new Agent(app, 0, () => {});
    Object.assign(app.settings.grade, { trendHigh: false, trendMid: false, structure: false, value: false, reference: false, confluence: false, trigger: false, reward: false, session: true });
    sym = app.settings.watchlist[0];
    const { gradeMarket } = await import('../server/grade'); // one condition left on: use it if it is met now, otherwise count the one that is met either way
    if ((await gradeMarket(app, sym, { direction: 'long', noReward: true, blockers: [] })).grade === 'C') {
      Object.assign(app.settings.grade, { session: false, trendMid: true });
      for (const s of (await app.feed.symbols()).map((x: any) => x.name)) for (const d of ['long', 'short'] as const) if ((await gradeMarket(app, s, { direction: d, noReward: true, blockers: [] })).grade === 'A') { sym = s; dir = d; }
    }
    j = agent.ownJournal = new AiJournal(app, undefined, 'aij-1');
  });
  it('keeps a rejection with its reason and prices, once, and only in a watch run', async () => {
    run({ watch: false }); await expect(agent.callTool('pass_on_setup', { direction: dir, reason: 'messy', note: 'x' })).rejects.toThrow(/watch run/);
    run(); await expect(agent.callTool('pass_on_setup', { direction: dir, reason: 'nope', note: 'x' })).rejects.toThrow(/reason must be/);
    await expect(agent.callTool('pass_on_setup', { direction: dir, reason: 'messy' })).rejects.toThrow(/note is required/);
    const px = (await app.closedCandles(sym, '15m', 5)).pop().close, s = dir === 'long' ? 1 : -1;
    await agent.callTool('grade_setup', { direction: dir, entry: px, invalidation: px - s * px * 0.001, target: px + s * px * 0.003 });
    expect(await agent.callTool('pass_on_setup', { direction: dir, reason: 'messy', note: 'Whippy candles.' })).toMatchObject({ ok: true, written_down: true });
    expect(j.all()).toHaveLength(1);
    expect(j.all()[0]).toMatchObject({ symbol: sym, direction: dir, picked: false, reason: 'messy', note: 'Whippy candles.', own: { status: 'open', now: true }, same: { status: 'open' } });
    expect(j.all()[0].same.from).toBeGreaterThanOrEqual((await app.closedCandles(sym, '15m', 5)).pop().time); // scored only from the candle after the decision
    expect(await agent.callTool('pass_on_setup', { direction: dir, reason: 'messy', note: 'Again.' })).toMatchObject({ written_down: false });
    agent.ended(agent.run, 'Nothing reported.'); await settle(); expect(j.all()).toHaveLength(1); // already explained: not written twice
    expect(new AiJournal(app, undefined, 'aij-1').all()).toHaveLength(1); // survives a restart
  });
  it('a look that says nothing is still written down, a look that was cut off is not', async () => {
    j = agent.ownJournal = new AiJournal(app, undefined, 'aij-2');
    run({ asked: { symbol: sym, direction: dir } }); agent.ended(agent.run, ''); await settle(); expect(j.all()).toHaveLength(0);
    agent.ended(agent.run, 'Not reported.'); await settle(); expect(j.all()).toMatchObject([{ symbol: sym, picked: false, reason: 'unsaid' }]);
  });
  it('writes down what it reports as picked', async () => {
    j = agent.ownJournal = new AiJournal(app, undefined, 'aij-3');
    const px = (await app.closedCandles(sym, '15m', 5)).pop().close, s = (dir === 'long' ? 1 : -1) * px * 0.001; // in proportion, so it works for a currency pair too
    run({ asked: { symbol: sym, direction: dir }, pending: [{ id: 'x', time: 1, symbol: sym, direction: dir, title: 'Retest', summary: 'Clean.', entry: px, invalidation: px - s, target: px + 3 * s, grade: 'B', met: 6, of: 8, checks: [] }] });
    agent.ended(agent.run, 'Reported.'); agent.flushSetups(agent.run); await settle();
    expect(j.all()).toMatchObject([{ picked: true, note: 'Retest. Clean.', own: { entry: px } }]); expect(j.view().groups[0]).toMatchObject({ key: 'picked', all: 1, open: 1 });
  });
  it('scores from later candles, shows the AI the result, and rebuilds old looks without looking ahead', async () => {
    const all = await app.closedCandles(sym, '15m', 700), old = all[all.length - 500], when = old.time + 900 + 60;
    j = new AiJournal(app, undefined, 'aij-4');
    await j.seed([{ id: 'l1', time: when, what: `Straight away: ${sym} ${dir} reached 8 of 8`, reported: [], said: 'Choppy.' }, { id: 'l2', time: when + 9000, what: 'Timed look', reported: [], said: 'x' }, { id: 'l3', time: when + 20000, what: `Straight away: ${sym} ${dir} reached 8 of 8`, reported: [], said: 'The AI stopped without saying anything.' }]);
    expect(j.all()).toHaveLength(1); const c = j.all()[0];
    expect(c).toMatchObject({ rebuilt: true, reason: 'before', same: { entry: Number(old.close.toFixed(6)), from: old.time + 900 } });
    expect(c.same.status).not.toBe('open'); expect(c.same.closedAt).toBeGreaterThan(when);
    expect(j.forAi().latest[0]).toContain('Choppy.'); expect(j.forAi().how_to_use_it).toMatch(/Never report/);
    await j.seed([{ id: 'l9', time: when, what: `Straight away: ${sym} ${dir} reached 8 of 8`, reported: [], said: 'x' }]); expect(j.all()).toHaveLength(1); // once only
    const b = new AiJournal(app, undefined, 'aij-5'); b.restore([...j.all(), { id: 'bad' }, null]); expect(b.all()).toHaveLength(1);
  });
});
