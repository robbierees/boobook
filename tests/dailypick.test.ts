import { beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { callGroups, callLessons, pickProblem } from '../shared/aijournal';
import { pickDue } from '../shared/looks';

vi.setConfig({ testTimeout: 30000 });
const B = 'Australia/Brisbane', at = (s: string) => Date.parse(`${s}+10:00`) / 1000;

describe('when the daily paper pick is due', () => {
  it('once, on a weekday, from its time until four hours later', () => {
    const due = (s: string, last = 0) => pickDue('18:00', B, at(s), last);
    expect([due('2027-01-04T17:59'), due('2027-01-04T18:00'), due('2027-01-04T21:59'), due('2027-01-04T22:00')]).toEqual([false, true, true, false]);
    expect(due('2027-01-04T18:30', at('2027-01-04T18:00:20'))).toBe(false); expect(due('2027-01-05T18:00', at('2027-01-04T18:00:20'))).toBe(true); // once a day, then again the next
    expect([due('2027-01-02T18:00'), due('2027-01-03T18:00')]).toEqual([false, false]); // Saturday, Sunday
  });
  it('may run past midnight, and still belongs to the day it started', () => {
    expect(pickDue('22:30', B, at('2027-01-09T01:00'), 0)).toBe(true); // Friday's, early on Saturday
    expect(pickDue('22:30', B, at('2027-01-09T01:00'), at('2027-01-08T22:31'))).toBe(false); expect(pickDue('22:30', B, at('2027-01-11T01:00'), 0)).toBe(false); // Sunday's
    expect(pickDue('rubbish', B, at('2027-01-04T18:05'), 0)).toBe(true);
  });
});

describe('what may be picked', () => {
  it('needs a fair plan', () => {
    expect(pickProblem('long', 100, 100, 99, 102, 0.1)).toBe(''); expect(pickProblem('short', 100, 100, 101, 98)).toBe('');
    expect(pickProblem('long', 100, 100, 101, 102)).toMatch(/stop goes under/); expect(pickProblem('long', 100, 100, 99, 100.5)).toMatch(/closer than the stop/);
    expect(pickProblem('long', 100, 100, 99, 102, 0.3)).toMatch(/30% of the risk/); expect(pickProblem('long', 100, 96, 95, 99)).toMatch(/may never fill/); expect(pickProblem('long', 100, NaN, 99, 102)).not.toBe('');
  });
});

describe('the daily pick run', () => {
  let app: any, agent: any, j: any, sym = '', last = 0, text = '', rules = '';
  const pick = (o = {}) => agent.callTool('paper_pick', { direction: 'long', entry: last, invalidation: last * 0.97, target: last * 1.06, strategy: 'turtle-soup', how_good: 'fair', why: 'Yesterday\'s low was swept and price closed back above it.', ...o });
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-pick-'));
    const { App } = await import('../server/app'), { Agent } = await import('../server/agent'), { AiJournal } = await import('../server/aijournal'), { catalogue } = await import('../server/addons');
    app = new App(); app.feed.stop(); agent = new Agent(app, 0, () => undefined); j = agent.ownJournal = new AiJournal(app, undefined, 'pick-1'); sym = app.settings.watchlist[0];
    Object.assign(app.settings.grade, { trendHigh: true, trendMid: true, structure: true, value: true, reference: true, confluence: true, trigger: true, session: true, reward: true }); // a new copy starts with none ticked
    app.settings.ai.provider = 'other'; app.marketHours = async () => ({ open: true }); agent.startOther = (_r: any, _p: string, t: string, _u: number, extra: string) => { text = t; rules = extra; };
    last = (await app.closedCandles(sym, '15m', 3)).at(-1).close; expect((await catalogue()).filter((x: any) => x.kind === 'strategy').length).toBeGreaterThan(20);
    expect(await agent.start({ prompt: '', analyse: false, allowMore: false, watch: { daily: true } })).toMatchObject({ ok: true }); agent.run.symbol = sym;
  });
  it('is told to name one, counts apart from the timed looks, and sends nothing to the user', async () => {
    expect(text).toContain('Daily paper pick'); expect(rules).toContain('THIS LOOK IS THE DAILY PAPER PICK'); expect(agent.watchRunsSince(0)).toBe(0); expect(Date.now() / 1000 - agent.lastDailyPick()).toBeLessThan(60);
    await expect(agent.callTool('report_setup', { direction: 'long' })).rejects.toThrow(/paper_pick/); await expect(agent.callTool('set_alert', { price: 1, note: 'x' })).rejects.toThrow(/no alerts/);
  });
  it('wants the chart looked at, a real strategy name, an honest rating and an open market', async () => {
    await expect(pick()).rejects.toThrow(/see_chart/); agent.run.seen = new Set([`${sym}|15m`]);
    await expect(pick({ strategy: 'my-secret-system' })).rejects.toThrow(/strategy must be/); await expect(pick({ how_good: 'certain' })).rejects.toThrow(/how_good/); await expect(pick({ target: last * 1.01 })).rejects.toThrow(/closer than the stop/);
    app.marketHours = async () => ({ open: false }); await expect(pick()).rejects.toThrow(/not trading/); app.marketHours = async () => ({ open: true }); expect(j.all()).toHaveLength(0);
  });
  it('writes down one, with its strategy, and no more that day', async () => {
    const id = (await (await import('../server/addons')).catalogue()).find((x: any) => x.kind === 'strategy')!.id;
    expect(await pick({ strategy: id })).toMatchObject({ ok: true }); await expect(pick({ strategy: id, direction: 'short' })).rejects.toThrow(/already made/);
    expect(j.all()).toHaveLength(1); expect(j.all()[0]).toMatchObject({ daily: true, picked: true, strategy: id, sure: 'fair', own: { entry: last, status: 'open' } });
    expect(j.view().daily).toHaveLength(1);
    agent.run.daily = 'open'; await expect(pick({ strategy: id })).rejects.toThrow(/already have a daily pick running/); // the same idea again the next day
    agent.run = { ...agent.run, daily: undefined }; await expect(pick()).rejects.toThrow(/daily paper pick run/);
    const { AiJournal } = await import('../server/aijournal'); expect(new AiJournal(app, undefined, 'pick-1').all()[0]).toMatchObject({ daily: true, strategy: id, sure: 'fair' }); // kept over a restart
  });
  it('shows the AI how it went, by strategy and by how sure it was', () => {
    const c = j.all()[0], done = (status: string, r: number, sure: string, i: number) => ({ ...c, id: `x${i}`, sure, own: { ...c.own, status, r, closedAt: 9 } });
    const list = [done('win', 2, 'strong', 1), done('loss', -1, 'strong', 2), done('missed', 0, 'fair', 3), { ...c, id: 'x4' }], g = (k: string) => callGroups(list as any).find((x) => x.key === k)!;
    expect(g('daily')).toMatchObject({ all: 4, win: 1, loss: 1, missed: 1, open: 1, avgPct: 50 }); expect(g('sure:strong')).toMatchObject({ win: 1, loss: 1 }); expect(g(`strat:${c.strategy}`)).toMatchObject({ all: 4 });
    const said = callLessons(list as any)!; expect(said.record.join('\n')).toMatch(/Daily picks you called strong: 2 written down, 1 reached/); expect(said.record.join('\n')).toContain(`Daily picks using ${c.strategy}`); expect(said.latest[0]).toContain('your daily pick');
  });
  it('runs only when something it may trade is open', async () => {
    agent.run = null; app.feed.symbols = async () => [{ name: sym }]; app.settings.watchlist = [sym]; app.marketHours = async () => ({ open: false }); expect(await agent.pickCanRun()).toBe(false);
    app.marketHours = async () => ({ open: true }); expect(await agent.pickCanRun()).toBe(true); app.settings.ai.watchOnly = sym; expect(await agent.pickCanRun()).toBe(true);
    await agent.start({ prompt: '', analyse: false, allowMore: false, watch: { daily: true, symbol: sym } }); expect(agent.run.only).toBe(sym); expect(text).toContain(`${sym} and no other market`); expect(text).not.toContain('your alert');
  });
  it('has its own run for the Asian session, which starts from the US night', async () => {
    const before = agent.lastDailyPick(); agent.run = null; expect(agent.lastDailyPick(true)).toBe(0);
    app.beforeOpen = async () => ({ at: 0, day: '2027-01-05', state: 'trading', rows: [{ id: 'miners', name: 'Miners', us: 'PICK', usName: 'Global miners', move: 3, unit: 1, big: true, trend: 'up', nights: 900, inGap: 50, inAfter: 0, strong: [{ symbol: '$BHP.AX', month: 4 }] }], backdrop: [], problems: [] });
    expect(await agent.start({ prompt: '', analyse: false, allowMore: false, watch: { daily: true, asia: true } })).toMatchObject({ ok: true }); expect(agent.run.label).toBe('Asian session paper pick'); expect(rules).toContain('FOR THE ASIAN SESSION'); expect(agent.lastDailyPick(true)).toBeGreaterThan(0); expect(agent.lastDailyPick()).toBe(before);
    await expect(agent.callTool('watch_market', { symbol: '$BHP.AX' })).rejects.toThrow(); // not before it has been put forward
    const d = await agent.callTool('get_rates_and_dates', { part: 'before_open' }); expect(d.sectors[0]).toMatchObject({ asx_sector: 'Miners', us_move_pct: 3, with_or_against_trend: 'with' }); expect(await agent.callTool('watch_market', { symbol: '$BHP.AX' })).toMatchObject({ looking_at: '$BHP.AX' });
  });
});
