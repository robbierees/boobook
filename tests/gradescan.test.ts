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
  scan = new GradeScan(app, 0, async () => {}, () => clock);
});

describe('the whole-account checklist scan', () => {
  it('grades every market the feed lists, favourites first, exactly as grading one market by itself does', async () => {
    const all: string[] = (await app.feed.symbols()).map((s: any) => s.name);
    expect(all.length).toBeGreaterThan(app.settings.watchlist.length); // there are markets beyond the favourites
    await scan.pass();
    const st = scan.status();
    expect([st.markets, st.graded, st.passes, st.problem]).toEqual([all.length, all.length, 1, '']);
    expect(calls.slice(0, 5).every((c) => c.startsWith(app.settings.watchlist[0] + '|'))).toBe(true);
    expect(calls).toHaveLength(all.length * 5); // W, D, 4h, 1h and 15m once each
    for (const symbol of all) for (const direction of ['long', 'short']) {
      const alone = await gradeMarket(app, symbol, { direction, noReward: true, blockers: [] });
      const row = (scan as any).rows.get(symbol)[direction];
      expect(row.checks, `${symbol} ${direction}`).toEqual(alone.checks);
      expect([row.grade, row.met, row.of]).toEqual([alone.grade, alone.met, 7]);
    }
  }, 120000);

  it('once warm it asks the broker only for the 15-minute candles, until a longer candle has closed', async () => {
    const n = scan.status().markets; calls = [];
    await scan.pass();
    expect(calls).toHaveLength(0); // no new candle has closed: nothing is asked for at all
    calls = []; clock += 900; await scan.pass(); // one 15-minute candle later (plus the 1-hour one, if the hour turned over)
    expect(calls.filter((c) => c.endsWith('|15m'))).toHaveLength(n); expect(calls.every((c) => /\|(15m|1h|4h|D|W)$/.test(c))).toBe(true); expect(calls.length).toBeLessThanOrEqual(n * 5);
    calls = []; clock += 3600; // an hour on: the 1-hour candle is asked for again, the 4-hour one at most once
    await scan.pass();
    expect(calls.filter((c) => c.endsWith('|1h'))).toHaveLength(n); expect(calls.filter((c) => c.endsWith('|W') || c.endsWith('|D'))).toHaveLength(calls.filter((c) => c.endsWith('|D')).length * 2);
    expect(calls.length).toBeLessThanOrEqual(n * 5);
    clock = Date.now() / 1000;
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
    expect(((await agent.callTool('grade_setup', { direction: 'long' })) as any).checklist).toHaveLength(8); // graded on the market it moved to
    (agent as any).run = null;
  }, 120000);

  it('leaves out markets that are shut, and does nothing when switched off', async () => {
    clock = Date.now() / 1000 + 5 * 3600; (scan as any).kept.clear(); // the last candle is now more than three hours old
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
