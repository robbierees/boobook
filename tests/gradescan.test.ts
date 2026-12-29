import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The whole-account scan, driven directly on the fake-price feed: every market graded, the same answer as grading
// one market by itself, few requests to the broker once it is warm, and the watcher able to use any market from it.
let app: any, agent: any, scan: any, GradeScan: any, gradeMarket: any, calls: string[] = [], clock = 0;

beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-gscan-'));
  const { App } = await import('../server/app');
  const { Agent } = await import('../server/agent');
  ({ GradeScan } = await import('../server/gradescan'));
  ({ gradeMarket } = await import('../server/grade'));
  app = new App(); app.feed.stop();
  agent = new Agent(app, 0, () => {});
  const real = app.closedCandles.bind(app);
  app.closedCandles = (s: string, tf: string, n: number, asOf?: number) => { calls.push(`${s}|${tf}`); return real(s, tf, n, asOf); };
  clock = Date.now() / 1000;
  scan = new GradeScan(app, 0, async () => {}, () => clock, 2);
});

describe('the whole-account checklist scan', () => {
  it('grades every market the feed lists, favourites first, exactly as grading one market by itself does', async () => {
    const all: string[] = (await app.feed.symbols()).map((s: any) => s.name);
    expect(all.length).toBeGreaterThan(app.settings.watchlist.length); // there are markets beyond the favourites
    await scan.pass();
    const st = scan.status();
    expect([st.markets, st.passes, st.problem]).toEqual([all.length, 1, '']);
    expect(st.graded + st.ruledOut).toBe(all.length); expect(st.graded).toBeGreaterThan(0);
    expect(calls.filter((c) => c.startsWith(app.settings.watchlist[0] + '|')).length).toBeGreaterThanOrEqual(4);
    expect(calls.indexOf(`${app.settings.watchlist[0]}|W`)).toBeLessThan(2); // favourites go first
    expect(calls).toHaveLength(all.length * 4 + st.graded); // W, D, 4h and 1h once each; 15m only where a grade A is still possible
    for (const symbol of all) for (const direction of ['long', 'short']) {
      const alone = await gradeMarket(app, symbol, { direction, noReward: true, blockers: [] });
      const row = (scan as any).rows.get(symbol)?.[direction];
      if (!row) { expect((scan as any).kept.get(symbol).out, symbol).toBe(true); expect(alone.met, `${symbol} ${direction} was ruled out but would have been an A`).toBeLessThan(7); continue; }
      expect(row.checks, `${symbol} ${direction}`).toEqual(alone.checks);
      expect([row.grade, row.met, row.of]).toEqual([alone.grade, alone.met, 8]);
    }
    // sending from grade B lowers the bar, so fewer markets are ruled out
    app.settings.grade.sendFrom = 'B'; const strict = st.ruledOut; (scan as any).kept.clear(); await scan.pass();
    expect(scan.status().ruledOut).toBeLessThanOrEqual(strict); app.settings.grade.sendFrom = 'A';
    (scan as any).kept.clear(); (scan as any).rows.clear(); calls = []; await scan.pass();
  }, 120000);

  it('once warm it asks the broker only for the 15-minute candles, until a longer candle has closed', async () => {
    const live = () => scan.status().graded; calls = [];
    await scan.pass();
    expect(calls).toHaveLength(0); // no new candle has closed: nothing is asked for at all
    const before = Math.floor(clock / 3600); calls = []; clock += 900; await scan.pass(); // one 15-minute candle later
    if (Math.floor(clock / 3600) === before) { expect(calls.every((c) => c.endsWith('|15m'))).toBe(true); expect(calls).toHaveLength(live()); }
    expect(calls.length).toBeLessThanOrEqual(scan.status().markets * 5);
    clock = Date.now() / 1000;
  });

  it('remembers the weekly, daily and 4-hour results across a restart', async () => {
    (scan as any).kept.clear(); await scan.pass(); // a clean trip at the real time (earlier tests wound the clock forward and back)
    const n = scan.status().markets, again = new GradeScan(app, 0, async () => {}, () => clock, 2);
    calls = []; await again.pass();
    expect(calls.filter((c) => /\|(W|D|4h)$/.test(c))).toHaveLength(0);
    expect(calls.filter((c) => c.endsWith('|1h'))).toHaveLength(n);
    expect(again.status().graded).toBe(scan.status().graded);
  }, 120000);

  it('lists the best first, and the watcher can then look at any of them, not only favourites', async () => {
    (scan as any).kept.clear(); await scan.pass();
    const best = await scan.best(12), score = best.map((x: any) => x.grade.met / x.grade.of);
    expect(best.length).toBeGreaterThan(4); expect([...score].sort((a, b) => b - a)).toEqual(score);
    expect(best.every((x: any) => Array.isArray(x.grade.blockers))).toBe(true);
    const outside = (await app.feed.symbols()).map((s: any) => s.name).find((s: string) => !app.settings.watchlist.includes(s));
    const run = () => { (agent as any).run = { id: 'w', token: 't', child: null, allowMore: false, mode: 'live', watch: true, symbol: app.settings.watchlist[0], alias: new Map(), rev: new Map(), analyses: new Map(), n: 0 }; };
    run(); await expect(agent.callTool('watch_market', { symbol: outside })).rejects.toThrow(/favourites/);
    expect(((await agent.callTool('rank_setups', {})) as any).covers).toBe('the favourites only');
    agent.allMarkets = scan; run();
    expect(((await agent.callTool('watch_market', { symbol: outside })) as any).looking_at).toBe(outside);
    await expect(agent.callTool('watch_market', { symbol: 'NOT-A-MARKET' })).rejects.toThrow(/broker account/);
    const ranked: any = await agent.callTool('rank_setups', {});
    expect(ranked.covers).toMatch(/^every market on the broker account: \d+ of \d+ graded/);
    expect(ranked.best_first.map((x: any) => `${x.symbol} ${x.direction}`)).toEqual(best.map((x: any) => `${x.symbol} ${x.grade.direction}`));
    expect(((await agent.callTool('grade_setup', { direction: 'long' })) as any).checklist).toHaveLength(9); // graded on the market it moved to
    (agent as any).run = null;
  }, 120000);

  it('leaves out markets that are shut, and does nothing when switched off', async () => {
    clock = Math.floor((Date.now() / 1000 + 5 * 3600) / 3600) * 3600 + 60; (scan as any).kept.clear(); // the last candle is now more than three hours old
    await scan.pass();
    expect(scan.status().trading).toBe(0); expect(await scan.best()).toHaveLength(0);
    calls = []; clock += 600; await scan.pass(); expect(calls).toHaveLength(0); // a shut market is looked at again only after an hour
    clock = Date.now() / 1000; (scan as any).kept.clear(); await scan.pass(); expect(scan.status().trading).toBeGreaterThan(0);
    app.settings.grade.allMarkets = false; calls = [];
    await scan.pass(); expect(calls).toHaveLength(0); expect(scan.on).toBe(false);
    agent.allMarkets = scan; (agent as any).run = { id: 'w', token: 't', child: null, allowMore: false, mode: 'live', watch: true, symbol: app.settings.watchlist[0], alias: new Map(), rev: new Map(), analyses: new Map(), n: 0 };
    expect(((await agent.callTool('rank_setups', {})) as any).covers).toBe('the favourites only');
    app.settings.grade.allMarkets = true; (agent as any).run = null;
  }, 120000);
});
