import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { rsi, sma } from '../shared/indicators/math';
import { searchCatalogue } from '../shared/catalogue';

// The AI's library tools, driven directly (no AI model involved): the catalogue of every indicator and strategy,
// reading any indicator's numbers, and testing any strategy add-on.
let app: any, agent: any;
const fakeRun = (over: any = {}) => ({ id: 'run-1', token: 't', child: null, allowMore: false, mode: 'live', cursor: undefined, symbol: 'AUS200', alias: new Map(), rev: new Map(), analyses: new Map(), n: 0, ...over });
beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-lib-'));
  const { App } = await import('../server/app');
  const { Agent } = await import('../server/agent');
  app = new App(); app.feed.stop();
  agent = new Agent(app, 0, () => undefined);
  agent.run = fakeRun();
});

describe('the library the AI reads', () => {
  it('lists every indicator file and every strategy, built in and add-on', async () => {
    const all = await agent.callTool('list_library', {});
    const files = (dir: string) => fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).length;
    expect(all.in_library.indicators).toBe(files('shared/indicators/plugins'));
    expect(all.in_library.strategies).toBe(15 + files('shared/strategies/plugins'));
    expect(all.items.length).toBe(all.in_library.indicators + all.in_library.strategies);
    expect(new Set(all.items.map((x: any) => `${x.kind} ${x.id}`)).size).toBe(all.items.length);
    for (const x of all.items) { expect(x.name.length).toBeGreaterThan(1); expect(x.heading.length).toBeGreaterThan(1); }
  });
  it('narrows by words and by kind, and gives full cards once the list is short', async () => {
    const s = await agent.callTool('list_library', { kind: 'strategy', search: 'breakout' });
    expect(s.items.length).toBeGreaterThan(3); expect(s.items.length).toBeLessThanOrEqual(15);
    for (const x of s.items) { expect(x.kind).toBe('strategy'); expect(x.rule.length).toBeGreaterThan(60); }
    expect(s.items.map((x: any) => x.id)).toContain('inside-bar');
    const one = await agent.callTool('list_library', { id: 'rsi' });
    expect(one.items[0].settings.some((d: any) => d.key === 'period' || /length/i.test(d.label))).toBe(true);
    expect(one.items[0].about.length).toBeGreaterThan(10);
    expect((await agent.callTool('list_library', { search: 'zzzz nothing' })).items).toEqual([]);
    await expect(agent.callTool('list_library', { id: 'no-such' })).rejects.toThrow();
    expect(searchCatalogue([{ kind: 'indicator', id: 'a', name: 'Alpha', group: 'Trend', about: 'x' }], 'trend alpha').length).toBe(1);
  });
  it('every item has a description the AI can use', async () => {
    const all = await agent.callTool('list_library', {});
    const blank: string[] = [];
    for (const x of all.items) { const card = (await agent.callTool('list_library', { id: x.id })).items.find((k: any) => k.kind === x.kind); if (!(card.about.length > 15 || (card.rule || '').length > 60)) blank.push(`${x.kind} ${x.id}`); }
    expect(blank).toEqual([]);
  });
});

describe('reading any indicator', () => {
  it('gives the same numbers as working it out by hand from the finished candles', async () => {
    const c = await app.closedCandles('AUS200', '15m', 1500), cl = c.map((x: any) => x.close);
    const r = await agent.callTool('read_indicator', { plugin: 'rsi', timeframe: '15m', last: 3 });
    const mine = rsi(cl, 14);
    expect(r.lines[0].values.length).toBe(3);
    expect(r.lines[0].values[2].v).toBeCloseTo(mine[mine.length - 1], 3);
    expect(r.last_close).toBe(cl[cl.length - 1]);
    const s = await agent.callTool('read_indicator', { plugin: 'sma', timeframe: '15m', settings: { period: 50 }, last: 1 });
    expect(s.lines[0].values[0].v).toBeCloseTo(sma(cl, 50)[cl.length - 1], 1);
  });
  it('keeps settings inside their limits and ignores ones the indicator does not have', async () => {
    const r = await agent.callTool('read_indicator', { plugin: 'rsi', timeframe: '15m', settings: { period: 99999, madeUp: 5, color: 'red' } });
    expect(Object.values(r.settings).every((v) => typeof v !== 'number' || v <= 400)).toBe(true);
    expect(JSON.stringify(r.settings)).not.toMatch(/madeUp|red/);
    await expect(agent.callTool('read_indicator', { plugin: 'nope', timeframe: '15m' })).rejects.toThrow(/list_library/);
    await expect(agent.callTool('read_indicator', { plugin: 'rsi', timeframe: '7x' })).rejects.toThrow();
  });
  it('does not change what is on the user\'s screen', async () => {
    const before = JSON.stringify(app.workspace);
    await agent.callTool('read_indicator', { plugin: 'macd', timeframe: '1h' });
    expect(JSON.stringify(app.workspace)).toBe(before);
  });
  it('every indicator in the library can be read, on an intraday and a daily chart', async () => {
    const all = (await agent.callTool('list_library', { kind: 'indicator' })).items, failed: string[] = [];
    for (const x of all) for (const tf of ['15m', 'D']) {
      try { const r = await agent.callTool('read_indicator', { plugin: x.id, timeframe: tf }); if (!r.indicator) failed.push(`${x.id} ${tf}: no answer`); if (JSON.stringify(r).includes('NaN')) failed.push(`${x.id} ${tf}: not a number`); }
      catch (e) { failed.push(`${x.id} ${tf}: ${(e as Error).message}`); }
    }
    expect(failed).toEqual([]);
  }, 120000);
  it('in replay it sees nothing after the replay moment and no dates', async () => {
    const c = await app.closedCandles('AUS200', '15m', 600), cursor = c[300].time + 900;
    agent.run = fakeRun({ mode: 'replay', cursor });
    const r = await agent.callTool('read_indicator', { plugin: 'ema', timeframe: '15m', last: 5 });
    expect(r.last_close).toBe(c[300].close);
    for (const v of r.lines[0].values) { expect(typeof v.t).toBe('number'); expect(v.t).toBeLessThanOrEqual(0); }
    agent.run = fakeRun();
  });
});

describe('testing any strategy', () => {
  it('runs an add-on strategy by its id and reports its written rule', async () => {
    const r = await agent.callTool('run_backtest', { timeframe: '15m', setup: 'inside-bar', with_trend: false });
    expect(r.rule).toMatch(/mother/); expect(r.strategy.trades).toBeGreaterThan(0); expect(r.verdict.length).toBeGreaterThan(10);
    await expect(agent.callTool('run_backtest', { timeframe: '15m', setup: 'no-such-strategy' })).rejects.toThrow(/list_library/);
  });
});
